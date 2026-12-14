import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Claude Code hook integration for learned user preferences (Group 6).
 * Each scenario runs in an isolated subprocess with its own HOME and store.
 */

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const moduleUrl = (path: string) => pathToFileURL(join(import.meta.dir, "..", path)).href;

const EXTERNAL_API = {
  memoryModel: "test-model",
  memoryApiUrl: "https://api.invalid/v1",
  memoryApiKey: "test-key-value",
};

interface Harness {
  home: string;
  storeDir: string;
  projectDir: string;
  run: (code: string) => Promise<any>;
}

function createHarness(config: Record<string, unknown> = EXTERNAL_API): Harness {
  const home = mkdtempSync(join(tmpdir(), "omms-claude-pref-home-"));
  const projectDir = mkdtempSync(join(tmpdir(), "omms-claude-pref-project-"));
  const storeDir = join(home, "store");
  tempDirs.push(home, projectDir);
  mkdirSync(join(home, ".config", "omms"), { recursive: true });
  mkdirSync(storeDir, { recursive: true });
  writeFileSync(
    join(home, ".config", "omms", "omms.jsonc"),
    JSON.stringify({
      storagePath: storeDir,
      embeddingDimensions: 4,
      userEmailOverride: "dev@example.com",
      autoCaptureMaxRetries: 1,
      userProfileAnalysisInterval: 0,
      injectProfile: false,
      autoBackfill: false,
      ...config,
    })
  );

  const run = async (code: string): Promise<any> => {
    const script = `
const { mock } = await import("bun:test");
const embeddingStub = {
  embedWithTimeout: async () => new Float32Array([0.25, 0.5, 0.75, 1]),
  embed: async () => new Float32Array([0.25, 0.5, 0.75, 1]),
  warmup: async () => {},
  isWarmedUp: true,
};
mock.module(${JSON.stringify(moduleUrl("src/services/embedding.js"))}, () => ({
  embeddingService: embeddingStub,
  EmbeddingService: class { static getInstance() { return embeddingStub; } },
  applyEmbeddingTaskPrefix: (_model, text) => text,
  loadLocalTransformersBackend: async () => null,
}));
mock.module(${JSON.stringify(moduleUrl("src/services/turso/ready.js"))}, () => ({
  ensureTursoReady: async () => {},
  resetTursoReady: () => {},
}));
const logs = [];
mock.module(${JSON.stringify(moduleUrl("src/services/logger.js"))}, () => ({
  log: (message, data) => logs.push({ message, data: data ?? null }),
}));

const fs = await import("node:fs");
const { writeFileSync, appendFileSync, mkdirSync, existsSync, readFileSync } = fs;
const { join } = await import("node:path");
const config = await import(${JSON.stringify(moduleUrl("src/config.js"))});
const HOME = ${JSON.stringify(home)};
const storeDir = ${JSON.stringify(storeDir)};
const projectDir = ${JSON.stringify(projectDir)};
config.initConfig(projectDir);
const { registerHookRuntime } = await import(${JSON.stringify(moduleUrl("src/services/hooks/hook-runtime.js"))});
registerHookRuntime({
  getConfig: () => config.CONFIG,
  refreshConfigIfChanged: config.refreshConfigIfChanged,
  configModule: config,
  selectExternalModels: async () => (await import(${JSON.stringify(moduleUrl("src/importer/model-selection.js"))})).selectImportModel({}),
});
const { memoryClient } = await import(${JSON.stringify(moduleUrl("src/services/client.js"))});
const { getTags } = await import(${JSON.stringify(moduleUrl("src/services/tags.js"))});
const { userPreferencesPathsForFolder } = await import(${JSON.stringify(moduleUrl("src/services/user-preferences/paths.js"))});
const { updateUserPreferencesStore, readUserPreferencesSnapshot, getSessionBaseline } = await import(${JSON.stringify(moduleUrl("src/services/user-preferences/store.js"))});
const { resetContextPreferenceFingerprints } = await import(${JSON.stringify(moduleUrl("src/services/user-preferences/injection.js"))});
const api = await import(${JSON.stringify(moduleUrl("src/services/hooks/claude-hook-api.js"))});

const prefPaths = userPreferencesPathsForFolder(storeDir);
async function seedPreferences(items) {
  await updateUserPreferencesStore(prefPaths, () => ({
    file: { items },
    result: null,
  }));
}

let line = 0;
const projectsRoot = join(HOME, ".claude", "projects");
const transcriptDir = join(projectsRoot, "-proj");
mkdirSync(transcriptDir, { recursive: true });
const transcript = join(transcriptDir, "ses-1.jsonl");
writeFileSync(transcript, "");
function entry(type, uuid, content, extra = {}) {
  line++;
  return JSON.stringify({
    type, uuid, parentUuid: null, isSidechain: false,
    timestamp: new Date(Date.UTC(2026, 8, 29, 10, 0, line)).toISOString(),
    cwd: projectDir, sessionId: "ses-1",
    message: { role: type, content },
    ...extra,
  }) + "\\n";
}

let scenario;
${code}

await memoryClient.close();
console.log("RESULT:" + JSON.stringify(scenario ?? null));
`;
    const scriptPath = join(
      home,
      `scenario-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`
    );
    writeFileSync(scriptPath, script);
    const proc = Bun.spawn(["bun", "run", scriptPath], {
      cwd: home,
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        OMMS_SKIP_LEGACY_MIGRATION: "1",
        OMMS_DISABLE_AUTO_BACKFILL: "1",
      },
    });
    const stdout = await new Response(proc.stdout).text();
    const stderr = await new Response(proc.stderr).text();
    const match = stdout.match(/RESULT:(.*)$/m);
    if (!match) throw new Error(`scenario produced no result: ${stdout}\n${stderr}`);
    return JSON.parse(match[1]!);
  };

  return { home, storeDir, projectDir, run };
}

describe("Task 6.1: Claude Code SessionStart and UserPromptSubmit user preferences", () => {
  it("returns <user-preferences> first on SessionStart for startup, clear, compact (before restored memories) and resume", async () => {
    const { run } = createHarness();
    const scenario = await run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
  { id: "p2", text: "Add a regression test for every bug fix.", state: "confirmed", support: 3 },
  { id: "p3", text: "Candidate rule not injected.", state: "candidate", support: 1 },
]);
const tag = getTags(projectDir).project.tag;
await memoryClient.addMemory("Claude session memory about the parser", tag, {
  sessionID: "ses-1",
  host: "claude-code",
});
const ask = (sessionId, source) =>
  api.handleClaudeRetrieve({ event: "session-start", session_id: sessionId, cwd: projectDir, source });
scenario = {
  startup: (await ask("ses-startup", "startup")).additionalContext,
  clear: (await ask("ses-1", "clear")).additionalContext,
  compact: (await ask("ses-1", "compact")).additionalContext,
  resume: (await ask("ses-1", "resume")).additionalContext,
};
`);

    for (const ctx of [scenario.startup, scenario.clear]) {
      expect(ctx).toContain("<user-preferences>");
      expect(ctx).toContain("- Use British spelling in docs.");
      expect(ctx).toContain("- Add a regression test for every bug fix.");
      expect(ctx).not.toContain("Candidate rule not injected.");
      expect(ctx).not.toContain("<omms-retrieval>");
    }

    for (const ctx of [scenario.compact, scenario.resume]) {
      const prefIdx = ctx.indexOf("<user-preferences>");
      const prefEndIdx = ctx.indexOf("</user-preferences>");
      const retIdx = ctx.indexOf("<omms-retrieval>");
      expect(prefIdx).toBe(0);
      expect(prefEndIdx).toBeGreaterThan(prefIdx);
      expect(retIdx).toBeGreaterThan(prefEndIdx);
      expect(ctx).toContain("## Restored Session Memory");
      expect(ctx).toContain("Claude session memory about the parser");
    }
  });

  it("suppresses unchanged set on UserPromptSubmit, resends on mid-session confirmation and after web app restart", async () => {
    const { run } = createHarness({ ...EXTERNAL_API, similarityThreshold: 0 });
    const scenario = await run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
]);
const tag = getTags(projectDir).project.tag;
await memoryClient.addMemory("Saved project memory about storage", tag, {
  sessionID: "ses-old",
  host: "claude-code",
});

const start = (await api.handleClaudeRetrieve({
  event: "session-start",
  session_id: "ses-1",
  cwd: projectDir,
  source: "startup",
})).additionalContext;

const unchangedPrompt = (await api.handleClaudeRetrieve({
  event: "user-prompt-submit",
  session_id: "ses-1",
  cwd: projectDir,
  prompt: "How is storage wired?",
})).additionalContext;

await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
  { id: "p2", text: "Keep files at or under 500 lines.", state: "confirmed", support: 2 },
]);

const changedPrompt = (await api.handleClaudeRetrieve({
  event: "user-prompt-submit",
  session_id: "ses-1",
  cwd: projectDir,
  prompt: "How is storage wired?",
})).additionalContext;

const afterChangedPrompt = (await api.handleClaudeRetrieve({
  event: "user-prompt-submit",
  session_id: "ses-1",
  cwd: projectDir,
  prompt: "Another question about storage",
})).additionalContext;

// Simulate web app restart clearing in-memory fingerprints
resetContextPreferenceFingerprints();
const afterRestartPrompt = (await api.handleClaudeRetrieve({
  event: "user-prompt-submit",
  session_id: "ses-1",
  cwd: projectDir,
  prompt: "Question after web app restart",
})).additionalContext;

const afterRestartSecond = (await api.handleClaudeRetrieve({
  event: "user-prompt-submit",
  session_id: "ses-1",
  cwd: projectDir,
  prompt: "Second question after web app restart",
})).additionalContext;

scenario = {
  start,
  unchangedPrompt,
  changedPrompt,
  afterChangedPrompt,
  afterRestartPrompt,
  afterRestartSecond,
};
`);

    expect(scenario.start).toContain("<user-preferences>");
    expect(scenario.unchangedPrompt).not.toContain("<user-preferences>");
    expect(scenario.unchangedPrompt).toContain("<omms-retrieval>");

    expect(scenario.changedPrompt.indexOf("<user-preferences>")).toBe(0);
    expect(scenario.changedPrompt).toContain("- Keep files at or under 500 lines.");
    expect(scenario.changedPrompt.indexOf("<omms-retrieval>")).toBeGreaterThan(
      scenario.changedPrompt.indexOf("</user-preferences>")
    );

    expect(scenario.afterChangedPrompt).not.toContain("<user-preferences>");
    expect(scenario.afterRestartPrompt.indexOf("<user-preferences>")).toBe(0);
    expect(scenario.afterRestartSecond).not.toContain("<user-preferences>");
  });

  it("emits a one-time revocation block when the final confirmed rule is retired, and adds nothing after /clear when empty", async () => {
    const { run } = createHarness({ ...EXTERNAL_API, chatMessage: { enabled: false } });
    const scenario = await run(`
await seedPreferences([
  { id: "p1", text: "Always show verbose test logs.", state: "confirmed", support: 2 },
]);
const start = (await api.handleClaudeRetrieve({
  event: "session-start",
  session_id: "ses-retire",
  cwd: projectDir,
  source: "startup",
})).additionalContext;

await seedPreferences([
  { id: "p1", text: "Always show verbose test logs.", state: "retired", support: 2 },
]);
const afterFinalRetire = (await api.handleClaudeRetrieve({
  event: "user-prompt-submit",
  session_id: "ses-retire",
  cwd: projectDir,
  prompt: "Run the test suite",
})).additionalContext;

const nextAfterRevoke = (await api.handleClaudeRetrieve({
  event: "user-prompt-submit",
  session_id: "ses-retire",
  cwd: projectDir,
  prompt: "Run another check",
})).additionalContext;

// Session that had rules and then ran /clear while rules are empty gets no added context on clear.
await seedPreferences([
  { id: "p2", text: "Use strict mode.", state: "confirmed", support: 2 },
]);
await api.handleClaudeRetrieve({
  event: "session-start",
  session_id: "ses-clear",
  cwd: projectDir,
  source: "startup",
});
await seedPreferences([
  { id: "p2", text: "Use strict mode.", state: "retired", support: 2 },
]);
const afterClearEmpty = (await api.handleClaudeRetrieve({
  event: "session-start",
  session_id: "ses-clear",
  cwd: projectDir,
  source: "clear",
})).additionalContext;

// Resumed session whose rule was edited while paused receives replacement wording on SessionStart(resume).
await seedPreferences([
  { id: "p3", text: "Always show verbose test output.", state: "confirmed", support: 2 },
]);
await api.handleClaudeRetrieve({
  event: "session-start",
  session_id: "ses-resume-edited",
  cwd: projectDir,
  source: "startup",
});
await seedPreferences([
  { id: "p3", text: "Show only failed tests.", state: "confirmed", support: 2 },
]);
const afterEditedResume = (await api.handleClaudeRetrieve({
  event: "session-start",
  session_id: "ses-resume-edited",
  cwd: projectDir,
  source: "resume",
})).additionalContext;
const afterEditedResumePrompt = (await api.handleClaudeRetrieve({
  event: "user-prompt-submit",
  session_id: "ses-resume-edited",
  cwd: projectDir,
  prompt: "Run tests now",
})).additionalContext;

scenario = {
  start,
  afterFinalRetire,
  nextAfterRevoke,
  afterClearEmpty,
  afterEditedResume,
  afterEditedResumePrompt,
};
`);

    expect(scenario.start).toContain("- Always show verbose test logs.");
    expect(scenario.afterFinalRetire).toContain("<user-preferences>");
    expect(scenario.afterFinalRetire).not.toContain("Always show verbose test logs.");
    expect(scenario.afterFinalRetire).toMatch(/retired/i);
    expect(scenario.nextAfterRevoke).toBe("");
    expect(scenario.afterClearEmpty).toBe("");
    expect(scenario.afterEditedResume).toContain(
      "These updated standing preferences replace any earlier <user-preferences> block."
    );
    expect(scenario.afterEditedResume).toContain("- Show only failed tests.");
    expect(scenario.afterEditedResumePrompt).toBe("");
  });

  it("bypasses chatMessage.enabled: false and fully private prompts on UserPromptSubmit", async () => {
    const retrievalOff = await createHarness({
      ...EXTERNAL_API,
      chatMessage: { enabled: false },
    }).run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
]);
const first = (await api.handleClaudeRetrieve({
  event: "user-prompt-submit",
  session_id: "ses-off",
  cwd: projectDir,
  prompt: "Normal prompt with retrieval disabled",
})).additionalContext;
const second = (await api.handleClaudeRetrieve({
  event: "user-prompt-submit",
  session_id: "ses-off",
  cwd: projectDir,
  prompt: "Second prompt with retrieval disabled",
})).additionalContext;
scenario = { first, second };
`);
    expect(retrievalOff.first).toContain("<user-preferences>");
    expect(retrievalOff.first).not.toContain("<omms-retrieval>");
    expect(retrievalOff.second).toBe("");

    const privatePrompt = await createHarness({
      ...EXTERNAL_API,
      similarityThreshold: 0,
    }).run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
]);
const tag = getTags(projectDir).project.tag;
await memoryClient.addMemory("Saved project memory", tag, { sessionID: "ses-old", host: "claude-code" });
const first = (await api.handleClaudeRetrieve({
  event: "user-prompt-submit",
  session_id: "ses-priv",
  cwd: projectDir,
  prompt: "<private>completely private question</private>",
})).additionalContext;
scenario = { first };
`);
    expect(privatePrompt.first).toContain("<user-preferences>");
    expect(privatePrompt.first).not.toContain("<omms-retrieval>");
  });
});

describe("Task 6.2: Claude Code SubagentStart user preferences", () => {
  it("prepends <user-preferences> on matched parent Agent/Task call even after parent SessionStart, without touching parent fingerprint map", async () => {
    const { run } = createHarness({ ...EXTERNAL_API, similarityThreshold: 0 });
    const scenario = await run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
]);
const tag = getTags(projectDir).project.tag;
await memoryClient.addMemory("Saved memory about auth middleware", tag, {
  sessionID: "ses-old",
  host: "claude-code",
});

// Parent already injected on SessionStart
const parentStart = (await api.handleClaudeRetrieve({
  event: "session-start",
  session_id: "ses-1",
  cwd: projectDir,
  source: "startup",
})).additionalContext;

// Parent spawns an Agent subagent
appendFileSync(
  transcript,
  entry("assistant", "a-call-1", [
    {
      type: "tool_use",
      id: "call-1",
      name: "Agent",
      input: { subagent_type: "Explore", prompt: "Inspect auth middleware" },
    },
  ])
);

const subagentWithMemories = (await api.handleClaudeRetrieve({
  event: "subagent-start",
  session_id: "ses-1",
  cwd: projectDir,
  transcript_path: transcript,
  agent_type: "Explore",
})).additionalContext;

// No second unanswered call -> returns nothing
const subagentUnmatched = (await api.handleClaudeRetrieve({
  event: "subagent-start",
  session_id: "ses-1",
  cwd: projectDir,
  transcript_path: transcript,
  agent_type: "Explore",
})).additionalContext;

// Confirm a second preference mid-session, run a subagent BEFORE parent UserPromptSubmit,
// and verify parent still detects the fingerprint change on its own next prompt!
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
  { id: "p2", text: "Always run focused tests.", state: "confirmed", support: 2 },
]);
appendFileSync(
  transcript,
  entry("assistant", "a-call-2", [
    {
      type: "tool_use",
      id: "call-2",
      name: "Task",
      input: { subagent_type: "general-purpose", prompt: "Check tests" },
    },
  ])
);
const secondSubagent = (await api.handleClaudeRetrieve({
  event: "subagent-start",
  session_id: "ses-1",
  cwd: projectDir,
  transcript_path: transcript,
  agent_type: "general-purpose",
})).additionalContext;

const parentNextPrompt = (await api.handleClaudeRetrieve({
  event: "user-prompt-submit",
  session_id: "ses-1",
  cwd: projectDir,
  prompt: "Continue parent work",
})).additionalContext;

scenario = {
  parentStart,
  subagentWithMemories,
  subagentUnmatched,
  secondSubagent,
  parentNextPrompt,
};
`);

    expect(scenario.parentStart).toContain("<user-preferences>");
    expect(scenario.subagentWithMemories.indexOf("<user-preferences>")).toBe(0);
    expect(scenario.subagentWithMemories).toContain("<omms-retrieval>\n<!--omms:rows-off-->\n");
    expect(scenario.subagentWithMemories.indexOf("<omms-retrieval>")).toBeGreaterThan(
      scenario.subagentWithMemories.indexOf("</user-preferences>")
    );
    expect(scenario.subagentUnmatched).toBe("");
    expect(scenario.secondSubagent).toContain("- Always run focused tests.");
    // Parent fingerprint map was NOT updated by SubagentStart, so parent still gets the updated block!
    expect(scenario.parentNextPrompt.indexOf("<user-preferences>")).toBe(0);
    expect(scenario.parentNextPrompt).toContain("- Always run focused tests.");
  });

  it("injects <user-preferences> in a repository with no memories, when chatMessage.enabled is false, and on private tasks; returns nothing when off", async () => {
    const retrievalOff = await createHarness({
      ...EXTERNAL_API,
      chatMessage: { enabled: false },
    }).run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
]);
appendFileSync(
  transcript,
  entry("assistant", "a-1", [
    {
      type: "tool_use",
      id: "call-off",
      name: "Agent",
      input: { subagent_type: "Explore", prompt: "Audit codebase" },
    },
    {
      type: "tool_use",
      id: "call-priv",
      name: "Agent",
      input: { subagent_type: "Explore", prompt: "<private>secret subagent task</private>" },
    },
  ])
);
const subOff = (await api.handleClaudeRetrieve({
  event: "subagent-start",
  session_id: "ses-1",
  cwd: projectDir,
  transcript_path: transcript,
  agent_type: "Explore",
})).additionalContext;
const subPriv = (await api.handleClaudeRetrieve({
  event: "subagent-start",
  session_id: "ses-1",
  cwd: projectDir,
  transcript_path: transcript,
  agent_type: "Explore",
})).additionalContext;
scenario = { subOff, subPriv };
`);
    expect(retrievalOff.subOff).toContain("<user-preferences>");
    expect(retrievalOff.subOff).not.toContain("<omms-retrieval>");
    expect(retrievalOff.subPriv).toContain("<user-preferences>");
    expect(retrievalOff.subPriv).not.toContain("<omms-retrieval>");

    const subagentOff = await createHarness({
      ...EXTERNAL_API,
      subagentMemory: false,
    }).run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
]);
appendFileSync(
  transcript,
  entry("assistant", "a-1", [
    {
      type: "tool_use",
      id: "call-1",
      name: "Agent",
      input: { subagent_type: "Explore", prompt: "Audit codebase" },
    },
  ])
);
scenario = (await api.handleClaudeRetrieve({
  event: "subagent-start",
  session_id: "ses-1",
  cwd: projectDir,
  transcript_path: transcript,
  agent_type: "Explore",
})).additionalContext;
`);
    expect(subagentOff).toBe("");

    const prefsOff = await createHarness({
      ...EXTERNAL_API,
      userPreferences: false,
    }).run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
]);
appendFileSync(
  transcript,
  entry("assistant", "a-1", [
    {
      type: "tool_use",
      id: "call-1",
      name: "Agent",
      input: { subagent_type: "Explore", prompt: "Audit codebase" },
    },
  ])
);
scenario = (await api.handleClaudeRetrieve({
  event: "subagent-start",
  session_id: "ses-1",
  cwd: projectDir,
  transcript_path: transcript,
  agent_type: "Explore",
})).additionalContext;
`);
    expect(prefsOff).toBe("");
  });
});

describe("Task 6.3: Claude Code baseline and capture-queue preference learning", () => {
  it("records baselines on SessionStart and lazily before Turn 1 only when userPreferences && autoCaptureEnabled", async () => {
    const prefsOff = await createHarness({ ...EXTERNAL_API, userPreferences: false }).run(`
await api.handleClaudeRetrieve({ event: "session-start", session_id: "ses-off-1", cwd: projectDir, source: "startup" });
await api.handleClaudeRetrieve({ event: "user-prompt-submit", session_id: "ses-off-2", cwd: projectDir, prompt: "hello" });
scenario = existsSync(prefPaths.statePath);
`);
    expect(prefsOff).toBe(false);

    const captureOff = await createHarness({ ...EXTERNAL_API, autoCaptureEnabled: false }).run(`
await api.handleClaudeRetrieve({ event: "session-start", session_id: "ses-capoff-1", cwd: projectDir, source: "startup" });
await api.handleClaudeRetrieve({ event: "user-prompt-submit", session_id: "ses-capoff-2", cwd: projectDir, prompt: "hello" });
scenario = existsSync(prefPaths.statePath);
`);
    expect(captureOff).toBe(false);

    const enabled = await createHarness(EXTERNAL_API).run(`
const { execFileSync } = await import("node:child_process");
execFileSync("git", ["init"], { cwd: projectDir });
writeFileSync(join(projectDir, "pre-existing.ts"), "dirty before session\\n");

await api.handleClaudeRetrieve({ event: "session-start", session_id: "ses-start", cwd: projectDir, source: "startup" });
await api.handleClaudeRetrieve({ event: "user-prompt-submit", session_id: "ses-lazy", cwd: projectDir, prompt: "First turn without session-start" });

const state = readUserPreferencesSnapshot(prefPaths).state;
const startBaseline = getSessionBaseline(state, "claude-code:ses-start");
const lazyBaseline = getSessionBaseline(state, "claude-code:ses-lazy");
scenario = {
  hasStart: Boolean(startBaseline),
  hasLazy: Boolean(lazyBaseline),
  dirtyTracked: Object.keys(startBaseline?.dirtyFiles ?? {}),
};
`);
    expect(enabled.hasStart).toBe(true);
    expect(enabled.hasLazy).toBe(true);
    expect(enabled.dirtyTracked).toEqual(["pre-existing.ts"]);
  });

  it("retries a timed-out learning turn on the next Stop after the capture cursor moved, and leaves hook answers unchanged on failure", async () => {
    const { run } = createHarness({
      ...EXTERNAL_API,
      autoCaptureIterationTimeout: 35,
    });
    const scenario = await run(`
const { readClaudeCaptureCursor } = await import(${JSON.stringify(
      moduleUrl("src/services/storage/claude-capture-cursors.js")
    )});
const captureCalls = [];
const provider = {
  async summarize(req) {
    captureCalls.push(req.userPrompt);
    return { summary: "Captured " + captureCalls.length, type: "feature", tags: [] };
  },
};

let prefAttempts = 0;
const prefPrompts = [];
const preferenceModel = {
  provider: "stub-external",
  modelId: "stub-model",
  async complete(_sys, userPrompt) {
    prefAttempts++;
    prefPrompts.push(userPrompt);
    if (prefAttempts === 1) {
      await new Promise((done) => setTimeout(done, 150));
    }
    if (prefAttempts === 3) {
      throw new Error("preference provider boom");
    }
    return JSON.stringify({
      items: [{ new: "Always use British spelling in documentation." }],
    });
  },
};

// Turn 1: capture succeeds and moves cursor to u-1, while preference learning times out!
appendFileSync(
  transcript,
  entry("user", "u-1", "Please always use British spelling in documentation.")
);
appendFileSync(
  transcript,
  entry("assistant", "a-1", [{ type: "text", text: "Understood, updated docs." }])
);

const firstAnswer = api.handleClaudeCapture(
  { session_id: "ses-1", transcript_path: transcript, cwd: projectDir },
  { captureProvider: () => provider, preferenceModel: () => preferenceModel }
);
await api.whenClaudeCaptureIdle();
const cursorAfterFirst = await readClaudeCaptureCursor("ses-1", config.CONFIG);
const itemsAfterTimeout = readUserPreferencesSnapshot(prefPaths).file.items;

// Turn 2: private prompt so counts.captured + counts.skipped === 0, yet Stop retries u-1!
appendFileSync(
  transcript,
  entry("user", "u-2", "<private>private follow-up turn</private>")
);
appendFileSync(
  transcript,
  entry("assistant", "a-2", [{ type: "text", text: "Private reply." }])
);

const secondAnswer = api.handleClaudeCapture(
  { session_id: "ses-1", transcript_path: transcript, cwd: projectDir },
  { captureProvider: () => provider, preferenceModel: () => preferenceModel }
);
await api.whenClaudeCaptureIdle();
const cursorAfterSecond = await readClaudeCaptureCursor("ses-1", config.CONFIG);
const itemsAfterRetry = readUserPreferencesSnapshot(prefPaths).file.items;

// Turn 3: preferenceModel throws; hook answer is still { queued: true } and capture still saves!
appendFileSync(
  transcript,
  entry("user", "u-3", "Also prefer concise commit subjects under 72 chars.")
);
appendFileSync(
  transcript,
  entry("assistant", "a-3", [{ type: "text", text: "Noted." }])
);
const thirdAnswer = api.handleClaudeCapture(
  { session_id: "ses-1", transcript_path: transcript, cwd: projectDir },
  { captureProvider: () => provider, preferenceModel: () => preferenceModel }
);
await api.whenClaudeCaptureIdle();
const memoriesCount = (await memoryClient.listMemories(getTags(projectDir).project.tag, 20)).memories.length;

scenario = {
  firstAnswer,
  secondAnswer,
  thirdAnswer,
  cursorAfterFirst,
  cursorAfterSecond,
  itemsAfterTimeout,
  itemsAfterRetry,
  prefAttempts,
  retriedFirstPrompt: prefPrompts[1]?.includes("Please always use British spelling in documentation."),
  memoriesCount,
};
`);

    expect(scenario.firstAnswer).toEqual({ queued: true });
    expect(scenario.secondAnswer).toEqual({ queued: true });
    expect(scenario.thirdAnswer).toEqual({ queued: true });
    expect(scenario.cursorAfterFirst).toBe("u-1");
    expect(scenario.cursorAfterSecond).toBe("u-2");
    expect(scenario.itemsAfterTimeout).toEqual([]);
    expect(scenario.retriedFirstPrompt).toBe(true);
    expect(scenario.itemsAfterRetry).toEqual([
      {
        id: "p1",
        text: "Always use British spelling in documentation.",
        state: "candidate",
        support: 1,
      },
    ]);
    expect(scenario.prefAttempts).toBe(3);
    expect(scenario.memoriesCount).toBe(2);
  });

  it("runs independently of embedding init errors via the external API, and makes no call when external API is missing", async () => {
    const withEmbeddingError = await createHarness(EXTERNAL_API).run(`
// Start a local loopback OpenAI-compatible stub server for external API calls
const apiRequests = [];
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    const body = await req.json();
    apiRequests.push(body);
    return Response.json({
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_pref_1",
                type: "function",
                function: {
                  name: "record_user_preferences",
                  arguments: JSON.stringify({
                    items: [{ new: "Always run Prettier on changed Markdown files." }],
                  }),
                },
              },
            ],
          },
        },
      ],
    });
  },
});

try {
  config.CONFIG.memoryApiUrl = "http://127.0.0.1:" + server.port + "/v1";
  const origEmbedErr = memoryClient.getEmbeddingInitError;
  memoryClient.getEmbeddingInitError = () => new Error("embeddings offline");

  appendFileSync(
    transcript,
    entry("user", "u-1", "Please always run Prettier on changed Markdown files.")
  );
  appendFileSync(
    transcript,
    entry("assistant", "a-1", [{ type: "text", text: "Will do." }])
  );

  api.handleClaudeCapture({
    session_id: "ses-1",
    transcript_path: transcript,
    cwd: projectDir,
  });
  await api.whenClaudeCaptureIdle();
  memoryClient.getEmbeddingInitError = origEmbedErr;

  scenario = {
    apiCalls: apiRequests.length,
    items: readUserPreferencesSnapshot(prefPaths).file.items,
  };
} finally {
  server.stop(true);
}
`);
    expect(withEmbeddingError.apiCalls).toBe(1);
    expect(withEmbeddingError.items).toEqual([
      {
        id: "p1",
        text: "Always run Prettier on changed Markdown files.",
        state: "candidate",
        support: 1,
      },
    ]);

    const missingExternal = await createHarness({}).run(`
let modelCalled = false;
globalThis.fetch = async () => {
  modelCalled = true;
  throw new Error("fetch must not be called when external API is unconfigured");
};

appendFileSync(
  transcript,
  entry("user", "u-1", "Always use British spelling in documentation.")
);
appendFileSync(
  transcript,
  entry("assistant", "a-1", [{ type: "text", text: "Sure." }])
);

api.handleClaudeCapture({
  session_id: "ses-1",
  transcript_path: transcript,
  cwd: projectDir,
});
await api.whenClaudeCaptureIdle();

const noModelLogs = logs.filter(
  (l) => l.message === "user-preferences: learning skipped" && l.data?.code === "no_model"
);
scenario = {
  modelCalled,
  fileExists: existsSync(prefPaths.preferencesPath),
  noModelLogs,
  logDump: JSON.stringify(logs),
};
`);
    expect(missingExternal.modelCalled).toBe(false);
    expect(missingExternal.fileExists).toBe(false);
    expect(missingExternal.noModelLogs).toHaveLength(1);
    expect(missingExternal.logDump).not.toContain("British spelling");
  });

  it("marks messages processed on HTTP 200 non-tool or malformed-JSON replies without resending or asking for save_memories, while retrying HTTP 500 errors (UP-REV-02)", async () => {
    const anthropicPlainText = await createHarness({
      ...EXTERNAL_API,
      memoryProvider: "anthropic",
    }).run(`
const anthropicRequests = [];
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    anthropicRequests.push(await req.json());
    return Response.json({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-test",
      stop_reason: "end_turn",
      content: [{ type: "text", text: "I found no standing preferences." }],
    });
  },
});

try {
  config.CONFIG.memoryApiUrl = "http://127.0.0.1:" + server.port + "/v1";
  const origEmbedErr = memoryClient.getEmbeddingInitError;
  memoryClient.getEmbeddingInitError = () => new Error("embeddings offline");

  appendFileSync(
    transcript,
    entry("user", "u-anth-plain", "Please always write clear commit messages.")
  );
  appendFileSync(
    transcript,
    entry("assistant", "a-anth-plain", [{ type: "text", text: "Done." }])
  );

  api.handleClaudeCapture({
    session_id: "ses-1",
    transcript_path: transcript,
    cwd: projectDir,
  });
  await api.whenClaudeCaptureIdle();

  // Second Stop with no new user message must NOT resend u-anth-plain.
  api.handleClaudeCapture({
    session_id: "ses-1",
    transcript_path: transcript,
    cwd: projectDir,
  });
  await api.whenClaudeCaptureIdle();
  memoryClient.getEmbeddingInitError = origEmbedErr;

  const snap = readUserPreferencesSnapshot(prefPaths);
  const allBodies = JSON.stringify(anthropicRequests);
  scenario = {
    requestCount: anthropicRequests.length,
    mentionsSaveMemories: allBodies.includes("save_memories"),
    items: snap.file.items,
    processed: snap.state.processed,
  };
} finally {
  server.stop(true);
}
`);
    expect(anthropicPlainText.mentionsSaveMemories).toBe(false);
    expect(anthropicPlainText.requestCount).toBe(1);
    expect(anthropicPlainText.items).toEqual([]);
    expect(anthropicPlainText.processed).toEqual(["claude-code:ses-1:u-anth-plain"]);

    const openaiMalformedAndHttp500 = await createHarness(EXTERNAL_API).run(`
const apiRequests = [];
let mode = "malformed";
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    apiRequests.push(await req.json());
    if (mode === "malformed") {
      return Response.json({
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "call_bad_json",
                  type: "function",
                  function: {
                    name: "record_user_preferences",
                    arguments: "{not valid json",
                  },
                },
              ],
            },
          },
        ],
      });
    }
    if (mode === "http500") {
      return new Response("upstream overloaded", { status: 500 });
    }
    return Response.json({
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_good",
                type: "function",
                function: {
                  name: "record_user_preferences",
                  arguments: JSON.stringify({
                    items: [{ new: "Always run focused tests first." }],
                  }),
                },
              },
            ],
          },
        },
      ],
    });
  },
});

try {
  config.CONFIG.memoryApiUrl = "http://127.0.0.1:" + server.port + "/v1";
  const origEmbedErr = memoryClient.getEmbeddingInitError;
  memoryClient.getEmbeddingInitError = () => new Error("embeddings offline");

  // 1. Malformed tool-call JSON -> rejected_reply, marked processed, never resent.
  appendFileSync(
    transcript,
    entry("user", "u-bad-json", "UNIQUE_MALFORMED_TURN_TEXT always format files.")
  );
  appendFileSync(
    transcript,
    entry("assistant", "a-bad-json", [{ type: "text", text: "Okay." }])
  );
  api.handleClaudeCapture({
    session_id: "ses-1",
    transcript_path: transcript,
    cwd: projectDir,
  });
  await api.whenClaudeCaptureIdle();
  const processedAfterMalformed = [...readUserPreferencesSnapshot(prefPaths).state.processed];

  // 2. HTTP 500 on new message -> failed (model_error), NOT marked processed.
  mode = "http500";
  appendFileSync(
    transcript,
    entry("user", "u-retry-500", "Always run focused tests first.")
  );
  appendFileSync(
    transcript,
    entry("assistant", "a-retry-500", [{ type: "text", text: "Okay." }])
  );
  api.handleClaudeCapture({
    session_id: "ses-1",
    transcript_path: transcript,
    cwd: projectDir,
  });
  await api.whenClaudeCaptureIdle();
  const processedAfter500 = [...readUserPreferencesSnapshot(prefPaths).state.processed];

  // 3. Next Stop succeeds -> retries u-retry-500 without resending u-bad-json!
  mode = "good";
  api.handleClaudeCapture({
    session_id: "ses-1",
    transcript_path: transcript,
    cwd: projectDir,
  });
  await api.whenClaudeCaptureIdle();
  memoryClient.getEmbeddingInitError = origEmbedErr;

  const lastRequestText = JSON.stringify(apiRequests[apiRequests.length - 1]);
  const snap = readUserPreferencesSnapshot(prefPaths);
  scenario = {
    requestCount: apiRequests.length,
    processedAfterMalformed,
    processedAfter500,
    lastResentMalformed: lastRequestText.includes("UNIQUE_MALFORMED_TURN_TEXT"),
    lastRetried500: lastRequestText.includes("Always run focused tests first."),
    items: snap.file.items,
    finalProcessed: snap.state.processed,
  };
} finally {
  server.stop(true);
}
`);
    expect(openaiMalformedAndHttp500.processedAfterMalformed).toEqual([
      "claude-code:ses-1:u-bad-json",
    ]);
    expect(openaiMalformedAndHttp500.processedAfter500).toEqual(["claude-code:ses-1:u-bad-json"]);
    expect(openaiMalformedAndHttp500.requestCount).toBe(3);
    expect(openaiMalformedAndHttp500.lastResentMalformed).toBe(false);
    expect(openaiMalformedAndHttp500.lastRetried500).toBe(true);
    expect(openaiMalformedAndHttp500.items).toEqual([
      {
        id: "p1",
        text: "Always run focused tests first.",
        state: "candidate",
        support: 1,
      },
    ]);
    expect(openaiMalformedAndHttp500.finalProcessed).toEqual([
      "claude-code:ses-1:u-bad-json",
      "claude-code:ses-1:u-retry-500",
    ]);
  });
});

describe("Task 6.7: Claude Code size cut preserves <user-preferences> and cuts memories first", () => {
  it("keeps the full <user-preferences> block intact and trims <omms-retrieval> memories first when exceeding CLAUDE_CONTEXT_LIMIT", async () => {
    const { run } = createHarness({
      ...EXTERNAL_API,
      similarityThreshold: 0,
      retrievalMaxTokens: 4000,
    });
    const scenario = await run(`
const { PassThrough } = await import("node:stream");
const {
  CLAUDE_CONTEXT_LIMIT,
  runClaudeHook,
  truncateContext,
} = await import(${JSON.stringify(moduleUrl("src/adapters/claude-code/hook-client.js"))});

await seedPreferences([
  { id: "p1", text: "Use British spelling in docs and comments.", state: "confirmed", support: 3 },
  { id: "p2", text: "Always run isolated focused tests before ticking tasks.", state: "confirmed", support: 2 },
  { id: "p3", text: "Keep every TypeScript source file at 500 lines or fewer.", state: "confirmed", support: 4 },
]);

const tag = getTags(projectDir).project.tag;
const largeMemoryBody = "Detailed architectural memory payload about Turso sharding ".repeat(220);
await memoryClient.addMemory(largeMemoryBody + "TAIL_MARKER_MEMORY_1", tag, {
  sessionID: "ses-seed-1",
  host: "claude-code",
});
await memoryClient.addMemory(largeMemoryBody + "TAIL_MARKER_MEMORY_2", tag, {
  sessionID: "ses-seed-2",
  host: "claude-code",
});

const rawReply = await api.handleClaudeRetrieve({
  event: "user-prompt-submit",
  session_id: "ses-oversized",
  cwd: projectDir,
  prompt: "Explain Turso sharding architecture",
});

const out = [];
const stdin = new PassThrough();
stdin.end(
  JSON.stringify({
    session_id: "ses-oversized",
    cwd: projectDir,
    prompt: "Explain Turso sharding architecture",
  })
);
await runClaudeHook("user-prompt-submit", {
  stdin,
  writeStdout: (text) => out.push(text),
  loadSettings: async () => ({ enabled: true, baseUrl: "http://127.0.0.1:4747" }),
  readToken: async () => "tok",
  log: () => undefined,
  fetch: async (url) => {
    if (String(url).endsWith("/api/health")) {
      return Response.json({ success: true, status: "ok" });
    }
    return Response.json(rawReply);
  },
});
const hookOutput = JSON.parse(out[0]).hookSpecificOutput.additionalContext;

// Also verify capture strips closed <user-preferences> blocks from captured summaries and stored prompts
const capturedPrompts = [];
appendFileSync(
  transcript,
  entry(
    "user",
    "u-strip",
    "<user-preferences>\\n- Use British spelling in docs and comments.\\n</user-preferences>\\nImplement the parser fix."
  )
);
appendFileSync(
  transcript,
  entry("assistant", "a-strip", [{ type: "text", text: "Implemented parser fix." }])
);
api.handleClaudeCapture(
  { session_id: "ses-1", transcript_path: transcript, cwd: projectDir },
  {
    captureProvider: () => ({
      async summarize(req) {
        capturedPrompts.push(req.userPrompt);
        return { summary: "Parser fix", type: "bug-fix", tags: [] };
      },
    }),
    preferenceModel: () => null,
  }
);
await api.whenClaudeCaptureIdle();

scenario = {
  limit: CLAUDE_CONTEXT_LIMIT,
  rawLength: rawReply.additionalContext.length,
  cutDirect: truncateContext(rawReply.additionalContext),
  hookOutput,
  capturedPrompts,
};
`);

    expect(scenario.rawLength).toBeGreaterThan(scenario.limit);
    expect(scenario.hookOutput).toBe(scenario.cutDirect);
    expect(scenario.hookOutput.length).toBeLessThanOrEqual(scenario.limit);

    // Entire <user-preferences> block is preserved intact at the beginning
    expect(scenario.hookOutput.indexOf("<user-preferences>")).toBe(0);
    expect(scenario.hookOutput).toContain("- Use British spelling in docs and comments.");
    expect(scenario.hookOutput).toContain(
      "- Always run isolated focused tests before ticking tasks."
    );
    expect(scenario.hookOutput).toContain(
      "- Keep every TypeScript source file at 500 lines or fewer."
    );
    expect(scenario.hookOutput).toContain("</user-preferences>\n<omms-retrieval>");

    // Memories at the tail were cut, while closing </omms-retrieval> tag was preserved
    expect(scenario.hookOutput.endsWith("</omms-retrieval>")).toBe(true);
    expect(scenario.hookOutput).not.toContain("TAIL_MARKER_MEMORY_2");

    // Injected <user-preferences> block is stripped before capture
    expect(scenario.capturedPrompts).toEqual(["Implement the parser fix."]);
  });
});
