import { afterEach, describe, expect, it, mock } from "bun:test";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

mock.module("../src/services/tags.js", () => ({
  getTags: () => ({
    project: { tag: "omms_project_test", displayName: "test" },
    user: { tag: "omms_user_test", displayName: "test" },
  }),
}));
mock.module("../src/services/capture-attempt-store.js", () => ({
  saveCaptureAttempt: async () => {},
}));

const { runAntigravityHookCommand } = await import("../src/adapters/antigravity/hook-command.js");
const { runClaudeHookCommand } = await import("../src/adapters/claude-code/hook-command.js");
const configModule = await import("../src/config.js");
const { CONFIG } = configModule;
const { createHookCaptureQueue, MAX_PENDING_CAPTURES } =
  await import("../src/services/hooks/hook-capture-queue.js");
const { registerHookRuntime } = await import("../src/services/hooks/hook-runtime.js");

registerHookRuntime({
  getConfig: () => configModule.CONFIG,
  refreshConfigIfChanged: configModule.refreshConfigIfChanged,
  configModule,
  selectExternalModels: async () =>
    (await import("../src/importer/model-selection.js")).selectImportModel({}),
});
const { memoryClient } = await import("../src/services/client.js");
const { userPromptManager } = await import("../src/services/user-prompt/user-prompt-manager.js");
const { resetStoreHandles } = await import("../src/services/spaces/store-handles.js");

const tempDirs: string[] = [];

function makeTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

describe("Task 4.1 hook stdout cleanliness and capture queue hardening", () => {
  afterEach(async () => {
    await resetStoreHandles();
    for (const dir of tempDirs.splice(0)) {
      await cleanupTursoTestDirectory(dir);
    }
  });

  it("produces clean single-line JSON on fresh-HOME config creation in subprocesses", async () => {
    const freshHome = makeTemp("omms-fresh-home-");
    const repoRoot = resolve(import.meta.dir, "..");
    const script = `
      import "./src/config.js";
      import { runClaudeHookCommand } from "./src/adapters/claude-code/hook-command.js";
      import { runAntigravityHookCommand } from "./src/adapters/antigravity/hook-command.js";
      const lines = [];
      await runClaudeHookCommand(["unknown"], { writeStdout: (s) => lines.push(s), skipSelfUpdate: true });
      await runAntigravityHookCommand(["unknown"], { writeStdout: (s) => lines.push(s), skipSelfUpdate: true });
      process.stdout.write(JSON.stringify(lines));
    `;
    const result = await new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
      const child = spawn(process.execPath, ["-e", script], {
        cwd: repoRoot,
        env: { ...process.env, HOME: freshHome, USERPROFILE: freshHome },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (c) => (stdout += String(c)));
      child.stderr.on("data", (c) => (stderr += String(c)));
      child.on("close", (code) => done({ code: code ?? 1, stdout, stderr }));
    });
    expect(result.code).toBe(0);
    // Notice no "Created config template" polluted stdout before our JSON write.
    expect(() => JSON.parse(result.stdout)).not.toThrow();
    expect(JSON.parse(result.stdout)).toEqual(["{}\n"]);

    // Verify runClaudeHookCommand / runAntigravityHookCommand redirect console.log during execution.
    const claudeOut: string[] = [];
    await runClaudeHookCommand(["session-start"], {
      stdin: Readable.from(["bad-json"]),
      writeStdout: (s) => claudeOut.push(s),
      skipSelfUpdate: true,
    });
    expect(() => JSON.parse(claudeOut.join("") || "{}")).not.toThrow();

    const agOut: string[] = [];
    await runAntigravityHookCommand(["unknown"], {
      writeStdout: (s) => agOut.push(s),
      skipSelfUpdate: true,
    });
    expect(JSON.parse(agOut.join(""))).toEqual({});
  });

  it("coalesces per-(host, sessionId), bounds pending queue depth, and passes canonical directory", async () => {
    const dir = makeTemp("omms-queue-cap-");
    const storage = makeTemp("omms-queue-store-");
    CONFIG.storagePath = storage;
    CONFIG.autoCaptureEnabled = true;
    await resetStoreHandles();

    const transcript = join(dir, "session.jsonl");
    writeFileSync(transcript, "line1\n");
    const canonicalDir = join(dir, "canonical-repo");
    mkdirSync(canonicalDir, { recursive: true });

    const seenProfileDirs: string[] = [];
    const seenPromptDirs: string[] = [];
    const origSave = userPromptManager.savePrompt.bind(userPromptManager);
    const origMark = userPromptManager.markAsCaptured.bind(userPromptManager);
    const origLink = userPromptManager.linkMemoryToPrompt.bind(userPromptManager);
    const origAdd = memoryClient.addMemory.bind(memoryClient);
    const origList = memoryClient.listMemories.bind(memoryClient);
    userPromptManager.savePrompt = async (_s, _m, directory) => {
      seenPromptDirs.push(directory ?? "");
      return "prompt-id-1";
    };
    userPromptManager.markAsCaptured = async () => {};
    userPromptManager.linkMemoryToPrompt = async () => {};
    memoryClient.addMemory = async () => ({ success: true as const, id: "mem-stub" });
    memoryClient.listMemories = async () => ({
      success: true as const,
      memories: [],
      total: 0,
    });

    let markFirstEntered!: () => void;
    const firstEntered = new Promise<void>((r) => (markFirstEntered = r));
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => (releaseFirst = r));
    const processedSessions: string[] = [];
    let blockedFirst = false;

    const queue = createHookCaptureQueue<
      { sessionId: string; cwd: string; transcriptPath: string },
      string,
      { id: string }
    >({
      host: "claude-code",
      label: "Claude Code",
      parseRequest: (body) => body as { sessionId: string; cwd: string; transcriptPath: string },
      parseTranscript: (text) => ({
        entries: text.trim().split("\n"),
        unreadableLines: 0,
        unknownTypes: 0,
      }),
      liveModel: () => ({ ready: true, issues: [] }),
      readCursor: async () => null,
      writeCursor: async () => {},
      windowsAfter: (_entries, _cursor, req) => [{ id: req.sessionId }],
      cursorOf: (w) => w.id,
      sessionDirectory: () => canonicalDir,
      workUnitOf: (sessionId, w, directory) => ({
        host: "claude-code",
        hostSessionId: sessionId,
        sourceType: "prompt",
        projectDirectory: directory,
        userPrompt: `prompt ${w.id}`,
        promptId: `msg-${w.id}`,
        textResponses: ["ok"],
        toolCalls: [],
      }),
      skillUnitOf: () => ({}) as never,
      recordSkillTurns: async () => {},
      learnProfile: async (directory) => {
        seenProfileDirs.push(directory);
      },
    });

    try {
      const deps = {
        captureProvider: () => ({
          summarize: async (req: { userPrompt: string }) => {
            if (!blockedFirst) {
              blockedFirst = true;
              markFirstEntered();
              await firstGate;
            }
            processedSessions.push(req.userPrompt);
            return { summary: "Done", type: "note", tags: ["test"] };
          },
        }),
        profileModel: () => ({ complete: async () => "{}" }),
      };

      // Start blocking first item and wait deterministically until summarize holds the gate.
      queue.handleCapture({ sessionId: "first", cwd: dir, transcriptPath: transcript }, deps);
      await firstEntered;

      // Queue duplicate turns for the same session -> coalesced into one entry.
      queue.handleCapture({ sessionId: "dup", cwd: dir, transcriptPath: transcript }, deps);
      queue.handleCapture({ sessionId: "dup", cwd: dir, transcriptPath: transcript }, deps);

      // Push MAX_PENDING_CAPTURES distinct extra sessions -> queue drops oldest pending safely.
      for (let i = 0; i < MAX_PENDING_CAPTURES; i++) {
        queue.handleCapture({ sessionId: `s-${i}`, cwd: dir, transcriptPath: transcript }, deps);
      }

      releaseFirst();
      await queue.whenIdle();

      // The oldest pending ("dup") was evicted when overflowing MAX_PENDING_CAPTURES.
      expect(processedSessions.filter((p) => p === "prompt dup")).toHaveLength(0);
      expect(processedSessions.length).toBeLessThanOrEqual(MAX_PENDING_CAPTURES + 1);
      // Canonical directory (not raw request.cwd) reached both recordPrompt and learnProfile.
      expect(seenPromptDirs.length).toBeGreaterThan(0);
      expect(seenPromptDirs.every((d) => d === canonicalDir)).toBe(true);
      expect(seenProfileDirs.every((d) => d === canonicalDir)).toBe(true);
    } finally {
      userPromptManager.savePrompt = origSave;
      userPromptManager.markAsCaptured = origMark;
      userPromptManager.linkMemoryToPrompt = origLink;
      memoryClient.addMemory = origAdd;
      memoryClient.listMemories = origList;
    }
  });
});
