import { afterEach, describe, expect, it } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  RESTORED_SESSION_HEADING,
  antigravityTranscriptFile,
  extractAntigravityWindows,
  extractAntigravityWindowsAfter,
  latestUnrestoredCheckpoint,
  parseAntigravityTranscript,
  readAntigravityTranscript,
  readAntigravityUnitsAfter,
  type AntigravityStep,
} from "../src/core/antigravity-conversation.js";

const FIXTURES = join(import.meta.dir, "fixtures", "antigravity");
const FULL = join(FIXTURES, "transcript_full.jsonl");
const SHORT = join(FIXTURES, "transcript.jsonl");
const ID = "c1";

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempLogs(): string {
  const dir = mkdtempSync(join(tmpdir(), "antigravity-logs-"));
  tempDirs.push(dir);
  return dir;
}

function fullWindows() {
  return extractAntigravityWindows(
    parseAntigravityTranscript(readFileSync(FULL, "utf8")).steps,
    ID
  );
}

const step = (value: Record<string, unknown>) => JSON.stringify(value);

describe("Antigravity transcript parsing", () => {
  it("builds one unit per user turn, oldest first, with the user text, reply, tools, ids and time", () => {
    const windows = fullWindows();
    expect(windows).toHaveLength(2);
    const [first, second] = windows;
    expect(first!.userEntryId).toBe("c1:0");
    expect(first!.userPrompt).toBe("List the folder, then show notes.txt.");
    expect(first!.textResponses).toEqual(["The folder holds notes.txt, which says hello probe."]);
    expect(first!.toolCalls.map((call) => call.name)).toEqual(["run_command", "view_file"]);
    expect(first!.toolCalls.map((call) => call.input)).toEqual([
      'CommandLine: "ls -la", Cwd: "/work/app", WaitMsBeforeAsync: 5000, toolSummary: "List folder"',
      'AbsolutePath: "/work/app/notes.txt"',
    ]);
    expect(first!.sourceEntryIds).toEqual(["c1:0", "c1:1", "c1:3", "c1:5"]);
    expect(first!.userTimestamp).toBe(Date.parse("2026-11-28T23:59:45Z"));
    expect(first!.stepIndex).toBe(0);

    expect(second!.userEntryId).toBe("c1:8");
    expect(second!.userPrompt).toBe("Now reply with the word ok.");
    expect(second!.textResponses).toEqual(["ok"]);
    expect(second!.toolCalls).toEqual([]);
    expect(second!.sourceEntryIds).toEqual(["c1:8", "c1:9"]);
    expect(second!.userTimestamp).toBe(Date.parse("2026-11-29T00:01:00Z"));
  });

  it("leaves out tool output, system and error messages, checkpoints, thinking and unknown steps", () => {
    const text = JSON.stringify(fullWindows());
    for (const marker of [
      "TOOL-OUTPUT-SHOULD-NOT-APPEAR",
      "THINKING-SHOULD-NOT-APPEAR",
      "SYSTEM-SHOULD-NOT-APPEAR",
      "CHECKPOINT-SHOULD-NOT-APPEAR",
      "UNKNOWN-SHOULD-NOT-APPEAR",
      "model overloaded",
      "The user wants a listing first.",
      "USER_REQUEST",
      "ADDITIONAL_METADATA",
      "The user's workspace is",
    ]) {
      expect(text).not.toContain(marker);
    }
  });

  it("counts the broken line and the unknown step type, and keeps reading", () => {
    const parsed = parseAntigravityTranscript(readFileSync(FULL, "utf8"));
    expect(parsed.unreadableLines).toBe(1);
    expect(parsed.unknownTypes).toBe(1);
    expect(parsed.steps.map((entry) => entry.step_index)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
  });

  it("bounds a long tool input the same way the other hosts do", () => {
    const long = "x".repeat(300);
    const text = [
      step({
        step_index: 0,
        type: "USER_INPUT",
        content: "<USER_REQUEST>\nrun it\n</USER_REQUEST>",
      }),
      step({
        step_index: 1,
        type: "PLANNER_RESPONSE",
        tool_calls: [{ name: "run_command", args: { CommandLine: long } }],
      }),
    ].join("\n");
    const [window] = extractAntigravityWindows(parseAntigravityTranscript(text).steps, ID);
    expect(window!.toolCalls[0]!.input).toHaveLength(103);
    expect(window!.toolCalls[0]!.input.endsWith("...")).toBe(true);
  });

  it("keeps user text without the wrapper, and skips a prompt that got no reply or tool work", () => {
    const text = [
      step({ step_index: 0, type: "USER_INPUT", content: "plain prompt" }),
      step({ step_index: 1, type: "PLANNER_RESPONSE", content: "done" }),
      step({
        step_index: 2,
        type: "USER_INPUT",
        content: "<USER_REQUEST>\nunanswered\n</USER_REQUEST>",
      }),
      step({ step_index: 3, type: "GENERIC", content: "output" }),
    ].join("\n");
    const windows = extractAntigravityWindows(parseAntigravityTranscript(text).steps, ID);
    expect(windows.map((window) => window.userPrompt)).toEqual(["plain prompt"]);
  });
});

describe("Antigravity short transcript", () => {
  it("decodes JSON-encoded tool inputs to the same units as the full transcript", () => {
    const short = parseAntigravityTranscript(readFileSync(SHORT, "utf8"), { encodedArgs: true });
    const [window] = extractAntigravityWindows(short.steps, ID);
    expect(window!.toolCalls).toEqual(fullWindows()[0]!.toolCalls);
    expect(window!.toolCalls[0]!.input).toStartWith('CommandLine: "ls -la"');
  });

  it("keeps a raw string input that is not JSON", () => {
    const text = [
      step({ step_index: 0, type: "USER_INPUT", content: "go" }),
      step({
        step_index: 1,
        type: "PLANNER_RESPONSE",
        tool_calls: [{ name: "run_command", args: { CommandLine: "ls -la" } }],
      }),
    ].join("\n");
    const parsed = parseAntigravityTranscript(text, { encodedArgs: true });
    const [window] = extractAntigravityWindows(parsed.steps, ID);
    expect(window!.toolCalls[0]!.input).toBe('CommandLine: "ls -la"');
  });

  it("prefers transcript_full.jsonl, falls back to transcript.jsonl, and finds none in an empty folder", () => {
    const logs = tempLogs();
    expect(antigravityTranscriptFile(logs)).toBeNull();
    copyFileSync(SHORT, join(logs, "transcript.jsonl"));
    expect(antigravityTranscriptFile(logs)).toBe(join(logs, "transcript.jsonl"));
    copyFileSync(FULL, join(logs, "transcript_full.jsonl"));
    expect(antigravityTranscriptFile(logs)).toBe(join(logs, "transcript_full.jsonl"));
  });

  it("reads a short transcript file with its inputs decoded", () => {
    const logs = tempLogs();
    copyFileSync(SHORT, join(logs, "transcript.jsonl"));
    const read = readAntigravityTranscript(join(logs, "transcript.jsonl"));
    const [window] = extractAntigravityWindows(read.steps, ID);
    expect(window!.toolCalls[0]!.input).toStartWith('CommandLine: "ls -la"');
  });

  it("does not decode string inputs of the full transcript", () => {
    const logs = tempLogs();
    const file = join(logs, "transcript_full.jsonl");
    writeFileSync(
      file,
      [
        step({ step_index: 0, type: "USER_INPUT", content: "go" }),
        step({
          step_index: 1,
          type: "PLANNER_RESPONSE",
          tool_calls: [{ name: "run_command", args: { CommandLine: '"quoted"' } }],
        }),
      ].join("\n")
    );
    const [window] = extractAntigravityWindows(readAntigravityTranscript(file).steps, ID);
    expect(window!.toolCalls[0]!.input).toBe('CommandLine: "\\"quoted\\""');
  });
});

describe("Antigravity units after a step index", () => {
  it("returns only the turns whose user step comes after the given index", () => {
    const steps = parseAntigravityTranscript(readFileSync(FULL, "utf8")).steps;
    expect(extractAntigravityWindowsAfter(steps, ID, 0).map((w) => w.userEntryId)).toEqual([
      "c1:8",
    ]);
    expect(extractAntigravityWindowsAfter(steps, ID, 8)).toEqual([]);
    expect(extractAntigravityWindowsAfter(steps, ID, -1).map((w) => w.userEntryId)).toEqual([
      "c1:0",
      "c1:8",
    ]);
  });

  it("returns only the last turn when no step index is known", () => {
    const steps = parseAntigravityTranscript(readFileSync(FULL, "utf8")).steps;
    expect(extractAntigravityWindowsAfter(steps, ID, null).map((w) => w.userEntryId)).toEqual([
      "c1:8",
    ]);
  });

  it("reads the units of one transcript file after a step index", () => {
    const logs = join(tempLogs(), "brain", "c9", ".system_generated", "logs");
    mkdirSync(logs, { recursive: true });
    copyFileSync(FULL, join(logs, "transcript_full.jsonl"));
    const read = readAntigravityUnitsAfter(join(logs, "transcript_full.jsonl"), "c9", 0);
    expect(read.windows.map((window) => window.userEntryId)).toEqual(["c9:8"]);
    expect(read.unreadableLines).toBe(1);
    expect(read.unknownTypes).toBe(1);
  });
});

describe("memorisation saved through run_command", () => {
  const step = (index: number, type: string, extra: Record<string, unknown>) => ({
    step_index: index,
    source: type === "USER_INPUT" ? "USER_EXPLICIT" : "MODEL",
    type,
    status: "DONE",
    created_at: "2026-11-28T23:59:45Z",
    ...extra,
  });
  const turn = (output: string) => [
    step(0, "USER_INPUT", { content: "<USER_REQUEST>\nsave a snapshot\n</USER_REQUEST>" }),
    step(1, "PLANNER_RESPONSE", {
      tool_calls: [
        { name: "view_file", args: { AbsolutePath: "/work/app/notes.txt" } },
        {
          name: "run_command",
          args: { CommandLine: 'om-memory-system memory memorise --topic "Auth"' },
        },
      ],
    }),
    step(2, "GENERIC", { content: "hello" }),
    step(3, "GENERIC", { content: output }),
    step(4, "PLANNER_RESPONSE", { content: "Saved." }),
  ];
  const memoriseState = (output: string) =>
    extractAntigravityWindows(turn(output) as never, ID)[0]!.toolCalls[1]!.memorise;

  it("marks the call saved when the command printed a success reply", () => {
    const ok = 'Command exited with code 0.\n\nCommand output:\n{"success":true,"id":"ms-1"}\r\n';
    expect(memoriseState(ok)).toBe("saved");
  });

  it("marks the call failed on a non-zero exit or a success false reply", () => {
    expect(memoriseState("Command exited with code 1.\n\nCommand output:\nboom")).toBe("failed");
    const refused = 'Command exited with code 0.\n\nCommand output:\n{"success":false}';
    expect(memoriseState(refused)).toBe("failed");
  });

  it("keeps the output text out of the unit", () => {
    const ok = 'Command exited with code 0.\n\nCommand output:\n{"success":true,"id":"ms-1"}';
    const window = extractAntigravityWindows(turn(ok) as never, ID)[0]!;
    expect(JSON.stringify(window)).not.toContain("ms-1");
  });
});

describe("latestUnrestoredCheckpoint", () => {
  const mk = (step_index: number, type: string, content?: unknown): AntigravityStep => ({
    step_index,
    type,
    ...(content === undefined ? {} : { content }),
  });

  it("returns null when there is no checkpoint", () => {
    expect(latestUnrestoredCheckpoint([])).toBeNull();
    expect(
      latestUnrestoredCheckpoint([
        mk(0, "USER_INPUT", "hello"),
        mk(1, "PLANNER_RESPONSE", "hi"),
        mk(2, "SYSTEM_MESSAGE", `${RESTORED_SESSION_HEADING}\n...`),
      ])
    ).toBeNull();
  });

  it("returns the checkpoint step_index when no restored system message exists (including index 0)", () => {
    expect(latestUnrestoredCheckpoint([mk(0, "CHECKPOINT")])).toBe(0);
    expect(
      latestUnrestoredCheckpoint([
        mk(0, "USER_INPUT", "hello"),
        mk(4, "CHECKPOINT"),
        mk(5, "USER_INPUT", "after compact"),
      ])
    ).toBe(4);
  });

  it("returns null when a restored session memory system message is at or after the checkpoint", () => {
    expect(
      latestUnrestoredCheckpoint([
        mk(3, "CHECKPOINT"),
        mk(3, "SYSTEM_MESSAGE", `${RESTORED_SESSION_HEADING}\n### Memory 1`),
      ])
    ).toBeNull();
    expect(
      latestUnrestoredCheckpoint([
        mk(3, "CHECKPOINT"),
        mk(4, "SYSTEM_MESSAGE", `Intro\n${RESTORED_SESSION_HEADING}\n### Memory 1`),
      ])
    ).toBeNull();
  });

  it("returns the newer checkpoint step_index after an earlier restored message", () => {
    expect(
      latestUnrestoredCheckpoint([
        mk(2, "CHECKPOINT"),
        mk(3, "SYSTEM_MESSAGE", `${RESTORED_SESSION_HEADING}\n### Memory 1`),
        mk(7, "CHECKPOINT"),
        mk(8, "USER_INPUT", "next prompt"),
      ])
    ).toBe(7);
  });

  it("still returns the checkpoint step_index when a non-restored SYSTEM_MESSAGE follows it", () => {
    expect(
      latestUnrestoredCheckpoint([
        mk(5, "CHECKPOINT"),
        mk(6, "SYSTEM_MESSAGE", "Normal system instructions"),
        mk(7, "SYSTEM_MESSAGE", { not: "a string" }),
      ])
    ).toBe(5);
  });
});
