import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "bun:test";
import { runBunProcess, TEST_PARENT_TIMEOUT_MS } from "./test-process.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const url = (relative: string) => new URL(relative, import.meta.url).href;

function initGitRepo(repoDir: string): void {
  mkdirSync(repoDir, { recursive: true });
  execFileSync("git", ["init"], { cwd: repoDir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@example.com"], {
    cwd: repoDir,
    stdio: "ignore",
  });
  execFileSync("git", ["config", "user.name", "Test User"], { cwd: repoDir, stdio: "ignore" });
  writeFileSync(join(repoDir, "README.md"), "# repo\n", "utf8");
  execFileSync("git", ["add", "README.md"], { cwd: repoDir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "initial"], { cwd: repoDir, stdio: "ignore" });
}

async function runPiScenario(
  config: Record<string, unknown>,
  body: string,
  extraEnv: Record<string, string> = {}
): Promise<any> {
  const dir = mkdtempSync(join(tmpdir(), "omms-pi-user-prefs-"));
  tempDirs.push(dir);
  const home = join(dir, "home");
  const globalStore = join(home, ".omms", "data");
  const repoA = join(dir, "repo-a");
  const repoB = join(dir, "repo-b");
  mkdirSync(join(home, ".config", "omms"), { recursive: true });
  mkdirSync(globalStore, { recursive: true });
  initGitRepo(repoA);
  initGitRepo(repoB);

  writeFileSync(
    join(home, ".config", "omms", "omms.jsonc"),
    JSON.stringify({
      storagePath: globalStore,
      webServerEnabled: false,
      autoBackfill: false,
      showAutoCaptureToasts: false,
      showUserProfileToasts: false,
      showErrorToasts: false,
      userProfileAnalysisInterval: 0,
      chatMessage: { enabled: true, excludeCurrentSession: true },
      ...config,
    }),
    "utf8"
  );

  const scriptPath = join(dir, "scenario.mjs");
  const script = `
import { mock } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

let searchResults = [];
mock.module(${JSON.stringify(url("../src/services/client.js"))}, () => ({
  memoryClient: {
    warmup: async () => {},
    ensureStorageReady: async () => {},
    searchMemories: async () => ({
      success: true,
      results: searchResults,
      total: searchResults.length,
      timing: 0,
    }),
    searchMemoriesBySessionID: async () => ({ success: true, results: [], total: 0, timing: 0 }),
    addMemory: async () => ({ success: true, id: "mem-1" }),
    deleteMemory: async () => ({ success: true }),
    listMemories: async () => ({ success: true, memories: [] }),
    getEmbeddingInitError: () => "embeddings disabled in unit test",
    close: async () => {},
  },
}));
mock.module(${JSON.stringify(url("../src/services/web-autostart.js"))}, () => ({
  reconcileWebAutostart: () => {},
}));
mock.module(${JSON.stringify(url("../src/services/web-ensure.js"))}, () => ({
  ensureWebApp: async () => "disabled",
}));
mock.module(${JSON.stringify(url("../src/services/runtime-handoff.js"))}, () => ({
  registerOwnCopy: () => "written",
  hostReplaceOlder: async () => undefined,
}));
mock.module(${JSON.stringify(url("../src/adapters/pi/self-update.js"))}, () => ({
  createPiSelfUpdate: () => ({
    start: async () => {},
    suffix: () => "",
    stop: () => {},
  }),
}));
mock.module(${JSON.stringify(url("../src/services/cleanup-service.js"))}, () => ({
  cleanupService: {
    runDailyMaintenance: async () => {},
  },
}));

const { default: ommsPiExtension } = await import(${JSON.stringify(url("../src/adapters/pi/extension.js"))});
const { userPreferencesPathsForFolder } = await import(${JSON.stringify(url("../src/services/user-preferences/paths.js"))});
const { readUserPreferencesSnapshot, updateUserPreferencesStore } = await import(${JSON.stringify(url("../src/services/user-preferences/store.js"))});

const home = ${JSON.stringify(home)};
const globalStore = ${JSON.stringify(globalStore)};
const repoA = ${JSON.stringify(repoA)};
const repoB = ${JSON.stringify(repoB)};
const paths = userPreferencesPathsForFolder(globalStore);

const handlers = {};
const pi = {
  on: (event, handler) => {
    handlers[event] = handler;
  },
  registerTool: () => {},
  registerCommand: () => {},
};
ommsPiExtension(pi);

function makeCtx({
  cwd = repoA,
  sessionId = "pi-sess-1",
  branch = [],
  model = { provider: "pi-test", id: "pi-model" },
  complete = null,
} = {}) {
  return {
    cwd,
    hasUI: false,
    mode: "tui",
    ui: { notify: () => {}, setStatus: () => {}, setWidget: () => {} },
    sessionManager: {
      getSessionId: () => sessionId,
      getBranch: () => branch,
    },
    model,
    modelRegistry: complete
      ? {
          find: (provider, id) => (model && model.provider === provider && model.id === id ? model : null),
          complete,
        }
      : null,
  };
}

function userEntry(id, content) {
  return {
    type: "message",
    id,
    parentId: null,
    timestamp: "2026-12-14T00:00:00.000Z",
    message: { role: "user", content },
  };
}

function assistantEntry(id, text = "Done.") {
  return {
    type: "message",
    id,
    parentId: null,
    timestamp: "2026-12-14T00:00:01.000Z",
    message: { role: "assistant", content: [{ type: "text", text }] },
  };
}

let result = {};
${body}
console.log("RESULT:" + JSON.stringify(result));
`;

  writeFileSync(scriptPath, script, "utf8");
  const { exitCode, stdout, output } = await runBunProcess(["run", scriptPath], {
    cwd: dir,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      OMMS_DISABLE_WEB_AUTOSTART: "1",
      OMMS_DISABLE_AUTO_BACKFILL: "1",
      OMMS_DISABLE_UPDATE_CHECK: "1",
      ...extraEnv,
    },
  });
  if (exitCode !== 0) {
    throw new Error(`Pi scenario exited with code ${exitCode}:\n${output}`);
  }
  const match = stdout.match(/^RESULT:(.*)$/m);
  if (!match) {
    throw new Error(`Pi scenario produced no RESULT:\n${output}`);
  }
  return JSON.parse(match[1]!);
}

describe("Pi user preferences: baseline and learning (5.1)", () => {
  it(
    "creates no state file and runs no learning when userPreferences is false or autoCaptureEnabled is false",
    async () => {
      const offPref = await runPiScenario(
        { userPreferences: false, autoCaptureEnabled: true },
        `
let modelCalls = 0;
const branch = [userEntry("u-1", "Always add a Tested with line to commits."), assistantEntry("a-1")];
const ctx = makeCtx({
  branch,
  complete: async () => {
    modelCalls++;
    return { content: [{ type: "text", text: JSON.stringify({ items: [{ new: "Add Tested with line." }] }) }], stopReason: "stop" };
  },
});
await handlers["session_start"]({ reason: "new" }, ctx);
await handlers["before_agent_start"]({ prompt: "Always add a Tested with line to commits.", systemPrompt: "BASE" }, ctx);
await handlers["agent_settled"]({}, ctx);
result = {
  hasStateFile: existsSync(paths.statePath),
  hasPreferencesFile: existsSync(paths.preferencesPath),
  modelCalls,
};
`
      );
      expect(offPref).toEqual({
        hasStateFile: false,
        hasPreferencesFile: false,
        modelCalls: 0,
      });

      const offCapture = await runPiScenario(
        { userPreferences: true, autoCaptureEnabled: false },
        `
let modelCalls = 0;
const branch = [userEntry("u-1", "Always add a Tested with line to commits."), assistantEntry("a-1")];
const ctx = makeCtx({
  branch,
  complete: async () => {
    modelCalls++;
    return { content: [{ type: "text", text: JSON.stringify({ items: [{ new: "Add Tested with line." }] }) }], stopReason: "stop" };
  },
});
await handlers["session_start"]({ reason: "new" }, ctx);
await handlers["before_agent_start"]({ prompt: "Always add a Tested with line to commits.", systemPrompt: "BASE" }, ctx);
await handlers["agent_settled"]({}, ctx);
result = {
  hasStateFile: existsSync(paths.statePath),
  hasPreferencesFile: existsSync(paths.preferencesPath),
  modelCalls,
};
`
      );
      expect(offCapture).toEqual({
        hasStateFile: false,
        hasPreferencesFile: false,
        modelCalls: 0,
      });
    },
    TEST_PARENT_TIMEOUT_MS
  );

  it(
    "records baseline on session_start (and lazily in before_agent_start if missing) and learns rules on agent_settled",
    async () => {
      const output = await runPiScenario(
        { userPreferences: true, autoCaptureEnabled: true },
        `
// Pre-dirty a file in repoA before session_start: must NOT count as changed by session 1.
writeFileSync(join(repoA, "pre-dirty.txt"), "before session\\n", "utf8");

const modelPrompts = [];
const complete = async (req) => {
  const userText = req.messages?.[0]?.content ?? "";
  modelPrompts.push(userText);
  if (userText.includes("p1:")) {
    return {
      content: [{ type: "text", text: JSON.stringify({ items: [{ supports: "p1" }] }) }],
      stopReason: "stop",
    };
  }
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify({ items: [{ new: "Always add a Tested with line to commits." }] }),
      },
    ],
    stopReason: "stop",
  };
};

// Session 1: starts via session_start, modifies a new file during the turn, then settles.
const branch1 = [];
const ctx1 = makeCtx({ cwd: repoA, sessionId: "pi-s1", branch: branch1, complete });
await handlers["session_start"]({ reason: "new" }, ctx1);
const baselineAfterStart = readUserPreferencesSnapshot(paths).state.baselines.map((b) => b.key);

writeFileSync(join(repoA, "session-change.ts"), "export const x = 1;\\n", "utf8");
branch1.push(userEntry("u-1", "Please always add a Tested with line to commits."), assistantEntry("a-1"));
await handlers["agent_settled"]({}, ctx1);
// Re-settling with no new user messages makes no duplicate model call.
await handlers["agent_settled"]({}, ctx1);

// Session 2 in repoA WITHOUT session_start: before_agent_start lazily records baseline before Turn 1.
writeFileSync(join(repoA, "pre-dirty-2.txt"), "before s2\\n", "utf8");
const branch2 = [];
const ctx2 = makeCtx({ cwd: repoA, sessionId: "pi-s2", branch: branch2, complete });
await handlers["before_agent_start"]({ prompt: "Remember: always add a Tested with line to commits.", systemPrompt: "BASE" }, ctx2);
const baselineAfterLazy = readUserPreferencesSnapshot(paths).state.baselines.map((b) => b.key);

// Modify a disjoint file in repoA during session 2 so D6 confirms p1!
writeFileSync(join(repoA, "other-file.ts"), "export const y = 2;\\n", "utf8");
branch2.push(userEntry("u-2", "Remember: always add a Tested with line to commits."), assistantEntry("a-2"));
await handlers["agent_settled"]({}, ctx2);

const snap = readUserPreferencesSnapshot(paths);
result = {
  baselineAfterStart,
  baselineAfterLazy,
  modelCallCount: modelPrompts.length,
  items: snap.file.items,
  evidenceFiles: snap.evidence.map((e) => ({ kind: e.kind, changedFiles: e.changedFiles })),
};
`
      );

      expect(output.baselineAfterStart).toEqual(["pi:pi-s1"]);
      expect(output.baselineAfterLazy).toEqual(["pi:pi-s1", "pi:pi-s2"]);
      expect(output.modelCallCount).toBe(2);
      expect(output.items).toEqual([
        {
          id: "p1",
          text: "Always add a Tested with line to commits.",
          state: "confirmed",
          support: 2,
        },
      ]);
      expect(output.evidenceFiles).toEqual([
        { kind: "support", changedFiles: ["session-change.ts"] },
        { kind: "support", changedFiles: ["other-file.ts"] },
        { kind: "confirm", changedFiles: ["other-file.ts"] },
      ]);
    },
    TEST_PARENT_TIMEOUT_MS
  );

  it(
    "makes no model call and settles cleanly when Pi has no model available",
    async () => {
      const output = await runPiScenario(
        { userPreferences: true, autoCaptureEnabled: true },
        `
let modelCalls = 0;
const branch = [userEntry("u-1", "Always add a Tested with line to commits."), assistantEntry("a-1")];
const ctx = makeCtx({
  branch,
  model: null,
  complete: null,
});
await handlers["session_start"]({ reason: "new" }, ctx);
await handlers["agent_settled"]({}, ctx);
const snap = readUserPreferencesSnapshot(paths);
result = {
  modelCalls,
  baselines: snap.state.baselines.map((b) => b.key),
  hasPreferencesFile: snap.hasPreferencesFile,
  processed: snap.state.processed,
};
`
      );

      expect(output).toEqual({
        modelCalls: 0,
        baselines: ["pi:pi-sess-1"],
        hasPreferencesFile: false,
        processed: [],
      });
    },
    TEST_PARENT_TIMEOUT_MS
  );
});

describe("Pi user preferences: injection, prompt stripping and ceiling (5.2)", () => {
  it(
    "injects <user-preferences> in a new repository, places it before <omms-retrieval>, and draws no recall row",
    async () => {
      const output = await runPiScenario(
        { userPreferences: true, injectProfile: false },
        `
await updateUserPreferencesStore(paths, () => ({
  file: {
    items: [
      { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
      { id: "p2", text: "Always add a Tested with line.", state: "confirmed", support: 2 },
      { id: "p3", text: "Candidate rule not yet confirmed.", state: "candidate", support: 1 },
    ],
  },
  result: null,
}));

const widgets = [];
const ctx = {
  ...makeCtx({ cwd: repoA }),
  hasUI: true,
  ui: {
    notify: () => {},
    setStatus: () => {},
    setWidget: (key, content) => {
      widgets.push([key, content ? content({}, { fg: (_c, t) => t }).render(200) : null]);
    },
  },
};
await handlers["session_start"]({ reason: "new" }, ctx);

// 1. New repository with no saved memories: gets <user-preferences> and draws no recall row.
const emptyRepoReply = await handlers["before_agent_start"](
  { prompt: "Set up the new service", systemPrompt: "BASE PROMPT" },
  ctx
);
const nonNullWidgets = widgets.filter(([, lines]) => lines !== null);

// 2. When memories match, <user-preferences> comes BEFORE <omms-retrieval>.
searchResults = [
  { id: "mem-1", memory: "Use WAL mode for SQLite", similarity: 0.9, metadata: { sessionID: "other" } },
];
const withMemoryReply = await handlers["before_agent_start"](
  { prompt: "Configure SQLite", systemPrompt: "BASE PROMPT" },
  ctx
);

result = {
  emptyRepoPrompt: emptyRepoReply?.systemPrompt ?? null,
  nonNullWidgets,
  withMemoryPrompt: withMemoryReply?.systemPrompt ?? null,
};
`
      );

      expect(output.emptyRepoPrompt).toContain("BASE PROMPT\n\n<user-preferences>");
      expect(output.emptyRepoPrompt).toContain("- Use British spelling in docs.");
      expect(output.emptyRepoPrompt).toContain("- Always add a Tested with line.");
      expect(output.emptyRepoPrompt).not.toContain("Candidate rule not yet confirmed.");
      expect(output.emptyRepoPrompt).not.toContain("<omms-retrieval>");
      expect(output.nonNullWidgets).toEqual([]);

      const prefIndex = output.withMemoryPrompt.indexOf("<user-preferences>");
      const retrievalIndex = output.withMemoryPrompt.indexOf("<omms-retrieval>");
      expect(prefIndex).toBeGreaterThan(0);
      expect(retrievalIndex).toBeGreaterThan(prefIndex);
    },
    TEST_PARENT_TIMEOUT_MS
  );

  it(
    "injects when retrieval and compaction are off or the prompt is private, and respects project userPreferences: false",
    async () => {
      const output = await runPiScenario(
        {
          userPreferences: true,
          chatMessage: { enabled: false, excludeCurrentSession: true },
          compaction: { enabled: false, memoryLimit: 10 },
        },
        `
await updateUserPreferencesStore(paths, () => ({
  file: {
    items: [{ id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 }],
  },
  result: null,
}));

const ctxA = makeCtx({ cwd: repoA });
await handlers["session_start"]({ reason: "new" }, ctxA);
const retrievalOffReply = await handlers["before_agent_start"](
  { prompt: "Hello", systemPrompt: "BASE" },
  ctxA
);
const privatePromptReply = await handlers["before_agent_start"](
  { prompt: "<private>only secret credentials</private>", systemPrompt: "BASE" },
  ctxA
);

// Project repoB turns userPreferences off via .opencode/omms.jsonc.
mkdirSync(join(repoB, ".opencode"), { recursive: true });
writeFileSync(
  join(repoB, ".opencode", "omms.jsonc"),
  JSON.stringify({ userPreferences: false }),
  "utf8"
);
const ctxB = makeCtx({ cwd: repoB, sessionId: "pi-s-off" });
const projectOffReply = await handlers["before_agent_start"](
  { prompt: "Hello", systemPrompt: "BASE" },
  ctxB
);

result = {
  retrievalOffPrompt: retrievalOffReply?.systemPrompt ?? null,
  privatePrompt: privatePromptReply?.systemPrompt ?? null,
  projectOffReply: projectOffReply ?? null,
};
`
      );

      expect(output.retrievalOffPrompt).toContain("<user-preferences>");
      expect(output.retrievalOffPrompt).toContain("- Use British spelling in docs.");
      expect(output.privatePrompt).toContain("<user-preferences>");
      expect(output.projectOffReply).toBeNull();
    },
    TEST_PARENT_TIMEOUT_MS
  );

  it(
    "includes a rule confirmed mid-session on the next before_agent_start of that session",
    async () => {
      const output = await runPiScenario(
        { userPreferences: true, autoCaptureEnabled: true, injectProfile: false },
        `
await updateUserPreferencesStore(paths, () => ({
  file: {
    items: [{ id: "p1", text: "Use British spelling in docs.", state: "candidate", support: 1 }],
  },
  appendEvidence: [
    {
      at: "2026-12-13T00:00:00.000Z",
      itemId: "p1",
      kind: "support",
      sessionId: "earlier-session",
      projectPath: repoB,
      changedFiles: ["docs.md"],
      text: "Use British spelling in docs.",
    },
  ],
  result: null,
}));

const branch = [];
const ctx = makeCtx({
  cwd: repoA,
  sessionId: "pi-mid-sess",
  branch,
  complete: async () => ({
    content: [{ type: "text", text: JSON.stringify({ items: [{ supports: "p1" }] }) }],
    stopReason: "stop",
  }),
});

await handlers["session_start"]({ reason: "new" }, ctx);
const turn1Before = await handlers["before_agent_start"](
  { prompt: "Use British spelling in docs.", systemPrompt: "BASE" },
  ctx
);

writeFileSync(join(repoA, "guide.md"), "# Guide\\n", "utf8");
branch.push(userEntry("u-1", "Use British spelling in docs."), assistantEntry("a-1"));
await handlers["agent_settled"]({}, ctx);

const turn2Before = await handlers["before_agent_start"](
  { prompt: "Write the next section", systemPrompt: "BASE" },
  ctx
);

result = {
  turn1Before: turn1Before ?? null,
  turn2Prompt: turn2Before?.systemPrompt ?? null,
};
`
      );

      expect(output.turn1Before).toBeNull();
      expect(output.turn2Prompt).toContain("<user-preferences>");
      expect(output.turn2Prompt).toContain("- Use British spelling in docs.");
    },
    TEST_PARENT_TIMEOUT_MS
  );

  it(
    "gates child sessions (OMPS_CHILD=1) on subagentMemory",
    async () => {
      const seedBody = `
await updateUserPreferencesStore(paths, () => ({
  file: {
    items: [{ id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 }],
  },
  result: null,
}));
const ctx = makeCtx({ cwd: repoA });
await handlers["session_start"]({ reason: "new" }, ctx);
const reply = await handlers["before_agent_start"](
  { prompt: "Subagent task", systemPrompt: "CHILD BASE" },
  ctx
);
result = { prompt: reply?.systemPrompt ?? null };
`;

      const childOff = await runPiScenario(
        { userPreferences: true, subagentMemory: false },
        seedBody,
        { OMPS_CHILD: "1" }
      );
      expect(childOff.prompt).toBeNull();

      const childOn = await runPiScenario(
        {
          userPreferences: true,
          subagentMemory: true,
          chatMessage: { enabled: false, excludeCurrentSession: true },
        },
        seedBody,
        { OMPS_CHILD: "1" }
      );
      expect(childOn.prompt).toContain("CHILD BASE\n\n<user-preferences>");
      expect(childOn.prompt).toContain("- Use British spelling in docs.");
    },
    TEST_PARENT_TIMEOUT_MS
  );

  it(
    "strips closed <user-preferences> blocks before <private> redaction in recordPiPrompt",
    async () => {
      const output = await runPiScenario(
        { userPreferences: true },
        `
const { recordPiPrompt } = await import(${JSON.stringify(url("../src/adapters/pi/user-prompt.js"))});
const { userPromptManager } = await import(${JSON.stringify(url("../src/services/user-prompt/user-prompt-manager.js"))});

const savedMixed = await recordPiPrompt(
  "pi-rec-1",
  "u-1",
  repoA,
  "<user-preferences>\\n- Standing rule\\n</user-preferences>\\n<omms-retrieval>\\nOld memory\\n</omms-retrieval>\\nKeep answers concise <private>secret-123</private>"
);
const savedOnlyInjectedAndPrivate = await recordPiPrompt(
  "pi-rec-1",
  "u-2",
  repoA,
  "<user-preferences>\\n- Standing rule\\n</user-preferences>\\n<private>only-secret</private>"
);
const savedUnclosed = await recordPiPrompt(
  "pi-rec-1",
  "u-3",
  repoA,
  "Explain the <user-preferences> tag format"
);

const prompts = await userPromptManager.getPromptsForUserLearning(10);
result = {
  savedMixed,
  savedOnlyInjectedAndPrivate,
  savedUnclosed,
  contents: prompts.map((p) => p.content),
};
`
      );

      expect(output.savedMixed).toBe(true);
      expect(output.savedOnlyInjectedAndPrivate).toBe(false);
      expect(output.savedUnclosed).toBe(true);
      expect(output.contents).toEqual([
        "Keep answers concise [REDACTED]",
        "Explain the <user-preferences> tag format",
      ]);
    },
    TEST_PARENT_TIMEOUT_MS
  );

  it("keeps src/adapters/pi/extension.ts at or under 500 lines", () => {
    const extensionPath = join(import.meta.dir, "../src/adapters/pi/extension.ts");
    const lines = readFileSync(extensionPath, "utf8").split("\n").length;
    expect(lines).toBeLessThanOrEqual(500);
  });
});
