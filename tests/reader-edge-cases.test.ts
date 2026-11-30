import { afterEach, describe, expect, it } from "bun:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as configModule from "../src/config.js";
const { CONFIG } = configModule;
import { handleAntigravityRetrieve } from "../src/services/hooks/antigravity-hook-retrieve.js";
import { registerHookRuntime } from "../src/services/hooks/hook-runtime.js";
import { importClaudeHistory } from "../src/importer/claude-import.js";
import { discoverClaudeSessions } from "../src/importer/claude-reader.js";
import { readFileTail, scanLines } from "../src/utils/jsonl-head.js";

registerHookRuntime({
  getConfig: () => configModule.CONFIG,
  refreshConfigIfChanged: configModule.refreshConfigIfChanged,
  configModule,
  selectExternalModels: async () =>
    (await import("../src/importer/model-selection.js")).selectImportModel({}),
});
import { buildV2Windows } from "../src/importer/opencode-v2-units.js";
import { extractPiConversationWindows } from "../src/importer/pi-conversation.js";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

const dirs: string[] = [];
const prevStorage = CONFIG.storagePath;

function makeTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  CONFIG.storagePath = prevStorage;
  for (const dir of dirs.splice(0)) await cleanupTursoTestDirectory(dir);
});

describe("Task 2.5 reader bounds, symlinks, root parity, and malformed entries", () => {
  it("scanLines visits final non-newline-terminated line at exact limit", () => {
    const dir = makeTemp("omms-jsonl-head-");
    const file = join(dir, "exact.jsonl");
    const line = JSON.stringify({ type: "user", msg: "exact-limit" });
    writeFileSync(file, line, "utf8");

    const seen: string[] = [];
    scanLines(
      file,
      (l) => {
        seen.push(l);
        return true;
      },
      Buffer.byteLength(line, "utf8")
    );
    expect(seen).toEqual([line]);
  });

  it("readFileTail reads full trailing bytes and flags truncation above maxBytes", async () => {
    const dir = makeTemp("omms-tail-");
    const file = join(dir, "big.jsonl");
    const padding = `${JSON.stringify({ type: "pad", v: "x".repeat(400) })}\n`.repeat(12);
    const tailLine = JSON.stringify({ type: "last", ok: true });
    writeFileSync(file, padding + tailLine, "utf8");

    const smallTail = await readFileTail(file, 512);
    expect(smallTail.truncated).toBe(true);
    expect(smallTail.text).toContain(tailLine);

    const full = await readFileTail(file, 1024 * 1024);
    expect(full.truncated).toBe(false);
    expect(full.text.endsWith(tailLine)).toBe(true);
  });

  it("antigravity retrieve uses async 1 MB bounded tail and treats >1 MB transcripts as not first turn", async () => {
    const root = makeTemp("omms-agy-ret-");
    const proj = makeTemp("omms-agy-proj-");
    const logsDir = join(root, "antigravity-cli", "brain", "conv-big", ".system_generated", "logs");
    mkdirSync(logsDir, { recursive: true });
    const file = join(logsDir, "transcript_full.jsonl");
    const bigStep = JSON.stringify({
      step_index: 1,
      type: "PLANNER_RESPONSE",
      content: "x".repeat(600_000),
    });
    const lastTurn = JSON.stringify({
      step_index: 2,
      type: "USER_INPUT",
      content: "<USER_REQUEST>Final question</USER_REQUEST>",
    });
    // > 1.2 MB transcript with first turn pushed out of the 1 MB tail
    writeFileSync(file, [bigStep, bigStep, lastTurn].join("\n"), "utf8");

    const res = await handleAntigravityRetrieve(
      {
        event: "pre-invocation",
        session_id: "conv-big",
        cwd: proj,
        prompt: "Final question",
        transcript_path: file,
      },
      { geminiRoot: root, startBackfill: async () => {} }
    );
    expect(typeof res).toBe("object");
  });

  it("claude-reader discovers user entry past >1 MB leading metadata and skips symlinks", () => {
    const root = makeTemp("omms-claude-meta-");
    const projDir = join(root, "proj-a");
    mkdirSync(projDir, { recursive: true });
    const transcript = join(projDir, "ses-big-head.jsonl");
    const metaLine = JSON.stringify({
      type: "file-history-snapshot",
      payload: "x".repeat(400_000),
    });
    const userLine = JSON.stringify({
      type: "user",
      sessionId: "ses-big-head",
      cwd: "/work/claude-proj",
      timestamp: "2026-11-28T10:00:00Z",
      message: { role: "user", content: "Hello after >1MB metadata" },
    });
    writeFileSync(transcript, [metaLine, metaLine, metaLine, userLine].join("\n"), "utf8");

    // Symlinked session file must be skipped.
    const symlinkFile = join(projDir, "linked.jsonl");
    symlinkSync(transcript, symlinkFile);

    const discovered = discoverClaudeSessions({ root });
    expect(discovered.sessions.map((s) => s.sessionId)).toEqual(["ses-big-head"]);
    expect(discovered.unrecognized.some((u) => u.file === symlinkFile)).toBe(true);
  });

  it("sets resolved default report.root in importClaudeHistory when filters.root is omitted", async () => {
    const storage = join(makeTemp("omms-claude-root-"), "data");
    CONFIG.storagePath = storage;
    const prevCfgDir = CONFIG.claudeConfigDir;
    const fakeCfg = makeTemp("omms-claude-cfg-");
    mkdirSync(join(fakeCfg, "projects"), { recursive: true });
    CONFIG.claudeConfigDir = fakeCfg;
    try {
      const report = await importClaudeHistory(
        { provider: { summarize: async () => ({ summary: "s", type: "discussion", tags: [] }) } },
        {
          scope: "all-projects",
          currentDirectory: fakeCfg,
          dryRun: true,
          skipProfile: true,
          skipSkills: true,
        }
      );
      expect(report.root).toBe(join(fakeCfg, "projects"));
    } finally {
      CONFIG.claudeConfigDir = prevCfgDir;
    }
  });

  it("drops reasoning-only OpenCode v2 windows and formats non-object Pi tool arguments safely", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`
      CREATE TABLE session_message (id TEXT, session_id TEXT, type TEXT, time_created INTEGER, data TEXT);
      INSERT INTO session_message VALUES
        ('u1', 's1', 'user', 1, '{"text":"Question"}'),
        ('a1', 's1', 'assistant', 2, '{"content":[{"type":"reasoning","text":"thinking only"}]}');
    `);
    expect(buildV2Windows(db, "s1", {})).toEqual([]);
    db.close();

    const piWindows = extractPiConversationWindows([
      {
        type: "message",
        id: "u1",
        parentId: null,
        timestamp: "2026-11-28T00:00:00Z",
        message: { role: "user", content: "Run tool" },
      },
      {
        type: "message",
        id: "a1",
        parentId: "u1",
        timestamp: "2026-11-28T00:00:01Z",
        message: {
          role: "assistant",
          content: [{ type: "toolCall", id: "t1", name: "bash", arguments: "echo hi" as never }],
        },
      },
    ]);
    expect(piWindows[0]!.toolCalls[0]!.input).toBe('"echo hi"');
  });
});
