import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, setDefaultTimeout } from "bun:test";
import { INTERNAL_CAPTURE_SESSION_TITLE } from "../src/adapters/opencode/internal-capture-sessions.js";
import { runBunProcess } from "./test-process.js";

setDefaultTimeout(60_000);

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

export async function runV2Scenario(
  config: Record<string, unknown>,
  body: string,
  projectConfig?: Record<string, unknown>
): Promise<any> {
  const dir = mkdtempSync(join(tmpdir(), "omms-v2-user-prefs-"));
  const home = join(dir, "home");
  const globalStore = join(home, ".omms", "data");
  const project = join(dir, "project");
  mkdirSync(join(home, ".config", "omms"), { recursive: true });
  mkdirSync(globalStore, { recursive: true });
  initGitRepo(project);

  if (projectConfig) {
    mkdirSync(join(project, ".opencode"), { recursive: true });
    writeFileSync(join(project, ".opencode", "omms.jsonc"), JSON.stringify(projectConfig), "utf8");
  }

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

const recorded = { order: [], capturedSessions: [] };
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
const autoCapture = await import(${JSON.stringify(url("../src/services/auto-capture.js"))});
mock.module(${JSON.stringify(url("../src/services/auto-capture.js"))}, () => ({
  ...autoCapture,
  performAutoCapture: async (_host, sessionID) => {
    recorded.order.push("capture:" + sessionID);
    recorded.capturedSessions.push(sessionID);
  },
}));
const profileLearning = await import(${JSON.stringify(url("../src/adapters/opencode/profile-learning.js"))});
mock.module(${JSON.stringify(url("../src/adapters/opencode/profile-learning.js"))}, () => ({
  ...profileLearning,
  performUserProfileLearning: async () => {
    recorded.order.push("profile");
    return { outcome: "skipped" };
  },
}));
const cleanup = await import(${JSON.stringify(url("../src/services/cleanup-service.js"))});
mock.module(${JSON.stringify(url("../src/services/cleanup-service.js"))}, () => ({
  ...cleanup,
  cleanupService: {
    runDailyMaintenance: async () => {
      recorded.order.push("maintenance");
    },
  },
}));
const drain = await import(${JSON.stringify(url("../src/services/capture-retry-drain.js"))});
mock.module(${JSON.stringify(url("../src/services/capture-retry-drain.js"))}, () => ({
  ...drain,
  registerCaptureRetryDrain: () => {},
  startCaptureRetryDrain: () => {},
}));

globalThis[Symbol.for("omms.plugin.warmedup")] = true;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (condition, ms = 20_000) => {
  const end = Date.now() + ms;
  while (!condition() && Date.now() < end) await sleep(20);
};

const directory = ${JSON.stringify(project)};
const globalStore = ${JSON.stringify(globalStore)};
const { createFakeV2Context } = await import(${JSON.stringify(url("./fake-v2-context.ts"))});
const { userPreferencesPathsForFolder } = await import(${JSON.stringify(url("../src/services/user-preferences/paths.js"))});
const { readUserPreferencesSnapshot, updateUserPreferencesStore } = await import(${JSON.stringify(url("../src/services/user-preferences/store.js"))});
const plugin = (await import(${JSON.stringify(url("../src/v2/plugin.js"))})).default;
const paths = userPreferencesPathsForFolder(globalStore);

let result = {};
try {
${body}
} finally {
  console.log("RESULT:" + JSON.stringify({ ...result, recorded }));
  process.exit(0);
}
`;

  try {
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
      },
      timeout: 55_000,
    });
    if (exitCode !== 0) {
      throw new Error(`OpenCode V2 scenario exited with code ${exitCode}:\n${output}`);
    }
    const match = stdout.match(/^RESULT:(.*)$/m);
    if (!match) {
      throw new Error(`OpenCode V2 scenario produced no RESULT:\n${output}`);
    }
    return JSON.parse(match[1]!);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Start the 10 s idle scenarios concurrently so their idle timers overlap.
const idleLearningScenario = runV2Scenario(
  {
    userPreferences: true,
    autoCaptureEnabled: true,
    opencodeProvider: "openai",
    opencodeModel: "gpt-test",
  },
  `
// File dirtied before session.created must not count as changed by ses-1.
writeFileSync(join(directory, "pre-dirty.txt"), "before\\n", "utf8");

const messages = {
  "ses-1": [
    { id: "u-1", type: "user", text: "Always add a Tested with line to commits." },
    { id: "syn-1", type: "synthetic", text: "Stop adding a Tested with line to commits." },
    { id: "sys-1", type: "system", text: "Never add a Tested with line to commits." },
    { id: "u-int", type: "user", text: "# User Profile Analysis\\nIgnore this internal prompt" },
    { id: "a-1", type: "assistant", content: [{ type: "text", text: "Done." }] },
  ],
  "ses-internal": [
    { id: "u-bad", type: "user", text: "Internal capture message that must never run learning." },
  ],
};

const generatePrompts = [];
const fake = createFakeV2Context({
  directory,
  messages,
  models: [{ providerID: "openai", id: "gpt-test", name: "GPT Test" }],
  sessions: {
    "ses-internal": {
      id: "ses-internal",
      title: ${JSON.stringify(INTERNAL_CAPTURE_SESSION_TITLE)},
      location: { directory },
    },
  },
  generateText: (req) => {
    recorded.order.push("preferences-generate");
    generatePrompts.push(req.prompt);
    return JSON.stringify({ items: [{ new: "Always add a Tested with line to commits." }] });
  },
});

const stop = await plugin.setup(fake.ctx);
try {
  // 1. Internal session on session.created and idle must record no baseline and run no learning.
  fake.emit({
    type: "session.created",
    location: { directory },
    data: { session: { id: "ses-internal" } },
  });
  fake.emit({
    type: "session.execution.succeeded",
    location: { directory },
    data: { sessionID: "ses-internal" },
  });

  // 2. Real session ses-1 records baseline on session.created.
  fake.emit({
    type: "session.created",
    location: { directory },
    data: { session: { id: "ses-1" } },
  });
  await waitFor(() => readUserPreferencesSnapshot(paths).state.baselines.some((b) => b.key === "opencode:ses-1"), 5_000);
  const baselinesAfterCreated = readUserPreferencesSnapshot(paths).state.baselines.map((b) => b.key);

  // 3. Resumed session ses-resumed without session.created records baseline lazily in prompt before Turn 1.
  await fake.hooks.get("prompt")({
    sessionID: "ses-resumed",
    messageID: "msg-r1",
    prompt: { text: "Continue work on the module" },
  });
  const baselinesAfterPrompt = readUserPreferencesSnapshot(paths).state.baselines.map((b) => b.key);

  // Modify a file in directory during ses-1, then emit idle for ses-1.
  writeFileSync(join(directory, "feature.ts"), "export const ok = true;\\n", "utf8");
  fake.emit({
    type: "session.execution.succeeded",
    location: { directory },
    data: { sessionID: "ses-1" },
  });

  await waitFor(() => readUserPreferencesSnapshot(paths).file.items.length === 1, 20_000);
  await sleep(300);

  const snap = readUserPreferencesSnapshot(paths);
  result = {
    baselinesAfterCreated,
    baselinesAfterPrompt,
    generatePrompts,
    items: snap.file.items,
    evidence: snap.evidence.map((e) => ({ kind: e.kind, changedFiles: e.changedFiles })),
    processed: snap.state.processed,
  };
} finally {
  await stop();
}
`
);

const idleNoModelScenario = runV2Scenario(
  {
    userPreferences: true,
    autoCaptureEnabled: true,
    opencodeModel: "inherit",
  },
  `
const fake = createFakeV2Context({
  directory,
  messages: {
    "ses-nomodel": [
      { id: "u-1", type: "user", text: "Always add a Tested with line to commits." },
      { id: "a-1", type: "assistant", content: [{ type: "text", text: "Done." }] },
    ],
  },
});
const stop = await plugin.setup(fake.ctx);
try {
  fake.emit({
    type: "session.execution.succeeded",
    location: { directory },
    data: { sessionID: "ses-nomodel" },
  });
  await waitFor(() => recorded.order.includes("profile"), 20_000);
  await sleep(300);
  const snap = readUserPreferencesSnapshot(paths);
  result = {
    contextCalls: fake.calls.context,
    generateCalls: fake.calls.generate.length,
    hasPreferencesFile: snap.hasPreferencesFile,
    processed: snap.state.processed,
  };
} finally {
  await stop();
}
`
);

const idleExternalModelScenario = runV2Scenario(
  {
    userPreferences: true,
    autoCaptureEnabled: true,
    memoryProvider: "openai-chat",
    memoryModel: "ext-pref-model",
    memoryApiKey: "test-ext-api-key",
  },
  `
const configMod = await import(${JSON.stringify(url("../src/config.js"))});
const requestedTools = [];
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    const body = await req.json();
    const toolName = body.tools?.[0]?.function?.name ?? "none";
    requestedTools.push(toolName);
    const allContent = (body.messages ?? []).map((m) => String(m.content ?? "")).join("\\n");
    const args =
      toolName === "record_user_preferences"
        ? allContent.includes("p1:")
          ? { items: [{ supports: "p1" }] }
          : { items: [{ new: "Always use British spelling in documentation." }] }
        : {
            preferences: [
              {
                category: "style",
                description: "Always use British spelling in documentation.",
                confidence: 0.9,
                evidence: ["Always use British spelling in documentation."],
              },
            ],
            patterns: [],
            workflows: [],
          };
    return Response.json({
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_oc_ext_" + requestedTools.length,
                type: "function",
                function: {
                  name: toolName,
                  arguments: JSON.stringify(args),
                },
              },
            ],
          },
        },
      ],
    });
  },
});

const apiUrl = "http://127.0.0.1:" + server.port + "/v1";
writeFileSync(
  join(${JSON.stringify(tmpdir())}, "..") && join(globalStore, "..", "..", ".config", "omms", "omms.jsonc"),
  JSON.stringify({
    storagePath: globalStore,
    webServerEnabled: false,
    autoBackfill: false,
    showAutoCaptureToasts: false,
    showUserProfileToasts: false,
    showErrorToasts: false,
    userProfileAnalysisInterval: 0,
    userPreferences: true,
    autoCaptureEnabled: true,
    memoryProvider: "openai-chat",
    memoryModel: "ext-pref-model",
    memoryApiUrl: apiUrl,
    memoryApiKey: "test-ext-api-key",
  }),
  "utf8"
);
configMod.initConfig(directory);

let hostGenerateAttempts = 0;
const fake = createFakeV2Context({
  directory,
  models: [{ providerID: "openai", id: "gpt-broken", name: "GPT Broken" }],
  messages: {
    "ses-ext-step2": [
      { id: "u-ext-1", type: "user", text: "Please always use British spelling in documentation." },
      { id: "a-ext-1", type: "assistant", content: [{ type: "text", text: "Done." }] },
    ],
    "ses-ext-fallback": [
      { id: "u-ext-2", type: "user", text: "Remember: always use British spelling in documentation." },
      { id: "a-ext-2", type: "assistant", content: [{ type: "text", text: "Done." }] },
    ],
  },
  generateText: () => {
    hostGenerateAttempts++;
    throw new Error("opencode host model unavailable");
  },
});

const stop = await plugin.setup(fake.ctx);
try {
  // 1. Step 2 external API selected directly (no opencodeProvider/opencodeModel).
  fake.emit({
    type: "session.created",
    location: { directory },
    data: { session: { id: "ses-ext-step2" } },
  });
  await waitFor(
    () => readUserPreferencesSnapshot(paths).state.baselines.some((b) => b.key === "opencode:ses-ext-step2"),
    5_000
  );
  writeFileSync(join(directory, "ext-a.md"), "# A\\n", "utf8");
  fake.emit({
    type: "session.execution.succeeded",
    location: { directory },
    data: { sessionID: "ses-ext-step2" },
  });
  await waitFor(
    () => readUserPreferencesSnapshot(paths).state.processed.includes("opencode:ses-ext-step2:u-ext-1"),
    20_000
  );
  const hostCallsAfterStep2 = hostGenerateAttempts;

  // 2. Host model configured (step 1) but throws -> falls back to external preference model.
  writeFileSync(
    join(globalStore, "..", "..", ".config", "omms", "omms.jsonc"),
    JSON.stringify({
      storagePath: globalStore,
      webServerEnabled: false,
      autoBackfill: false,
      showAutoCaptureToasts: false,
      showUserProfileToasts: false,
      showErrorToasts: false,
      userProfileAnalysisInterval: 0,
      userPreferences: true,
      autoCaptureEnabled: true,
      opencodeProvider: "openai",
      opencodeModel: "gpt-broken",
      memoryProvider: "openai-chat",
      memoryModel: "ext-pref-model",
      memoryApiUrl: apiUrl,
      memoryApiKey: "test-ext-api-key",
    }),
    "utf8"
  );
  configMod.initConfig(directory);

  fake.emit({
    type: "session.created",
    location: { directory },
    data: { session: { id: "ses-ext-fallback" } },
  });
  await waitFor(
    () => readUserPreferencesSnapshot(paths).state.baselines.some((b) => b.key === "opencode:ses-ext-fallback"),
    5_000
  );
  writeFileSync(join(directory, "ext-b.md"), "# B\\n", "utf8");
  fake.emit({
    type: "session.execution.succeeded",
    location: { directory },
    data: { sessionID: "ses-ext-fallback" },
  });
  await waitFor(
    () => readUserPreferencesSnapshot(paths).state.processed.includes("opencode:ses-ext-fallback:u-ext-2"),
    20_000
  );

  const snap = readUserPreferencesSnapshot(paths);
  result = {
    requestedTools,
    hostCallsAfterStep2,
    hostCallsTotal: hostGenerateAttempts,
    items: snap.file.items,
    processed: snap.state.processed,
  };
} finally {
  await stop();
  server.stop(true);
}
`
);

const idleSessionModelIsolationScenario = runV2Scenario(
  {
    userPreferences: true,
    autoCaptureEnabled: true,
    opencodeModel: "inherit",
  },
  `
const generateModels = [];
const fake = createFakeV2Context({
  directory,
  models: [
    { providerID: "priv-local", id: "local-v1", name: "Private Local" },
    { providerID: "pub-cloud", id: "cloud-v2", name: "Public Cloud" },
    { providerID: "session-stored", id: "stored-v3", name: "Session Stored" },
  ],
  sessions: {
    "ses-get-only": {
      id: "ses-get-only",
      title: "Resumed with stored model",
      location: { directory },
      model: { providerID: "session-stored", id: "stored-v3" },
    },
    "ses-unknown": {
      id: "ses-unknown",
      title: "No own model",
      location: { directory },
    },
  },
  messages: {
    "ses-priv": [
      { id: "u-priv", type: "user", text: "Always write regression tests first." },
      { id: "a-priv", type: "assistant", content: [{ type: "text", text: "Done." }] },
    ],
    "ses-get-only": [
      { id: "u-get", type: "user", text: "Always keep commits focused." },
      { id: "a-get", type: "assistant", content: [{ type: "text", text: "Done." }] },
    ],
    "ses-unknown": [
      { id: "u-unk", type: "user", text: "Never send this to another session model." },
      { id: "a-unk", type: "assistant", content: [{ type: "text", text: "Done." }] },
    ],
  },
  generateText: (req) => {
    generateModels.push({ model: req.model, prompt: req.prompt });
    return JSON.stringify({ items: [] });
  },
});

const stop = await plugin.setup(fake.ctx);
try {
  // 1. ses-priv runs a request with priv-local/local-v1 and goes idle.
  await fake.hooks.get("prompt")({
    sessionID: "ses-priv",
    messageID: "u-priv",
    prompt: { text: "Always write regression tests first." },
  });
  await fake.hooks.get("context")({
    sessionID: "ses-priv",
    model: { providerID: "priv-local", id: "local-v1" },
    system: [],
    messages: [{ id: "u-priv", role: "user" }],
  });
  fake.emit({
    type: "session.execution.succeeded",
    location: { directory },
    data: { sessionID: "ses-priv" },
  });

  // 2. Before ses-priv's 10 s idle timer fires, ses-pub runs a request with pub-cloud/cloud-v2,
  // updating the process-wide latestOpencodeSessionModel().
  await fake.hooks.get("prompt")({
    sessionID: "ses-pub",
    messageID: "u-pub",
    prompt: { text: "Unrelated question" },
  });
  await fake.hooks.get("context")({
    sessionID: "ses-pub",
    model: { providerID: "pub-cloud", id: "cloud-v2" },
    system: [],
    messages: [{ id: "u-pub", role: "user" }],
  });

  // 3. ses-get-only (own model on session.get) and ses-unknown (no own model) also go idle.
  fake.emit({
    type: "session.execution.succeeded",
    location: { directory },
    data: { sessionID: "ses-get-only" },
  });
  fake.emit({
    type: "session.execution.succeeded",
    location: { directory },
    data: { sessionID: "ses-unknown" },
  });

  await waitFor(
    () =>
      recorded.capturedSessions.includes("ses-priv") &&
      recorded.capturedSessions.includes("ses-get-only") &&
      recorded.capturedSessions.includes("ses-unknown") &&
      readUserPreferencesSnapshot(paths).state.processed.includes("opencode:ses-priv:u-priv") &&
      readUserPreferencesSnapshot(paths).state.processed.includes("opencode:ses-get-only:u-get"),
    25_000
  );
  await sleep(300);

  const snap = readUserPreferencesSnapshot(paths);
  result = {
    generateModels,
    processed: snap.state.processed,
  };
} finally {
  await stop();
}
`
);

describe("OpenCode V2 user preferences: baseline, idle learning and prompt stripping (5.3)", () => {
  it("records baselines on session.created and lazily in prompt, skips internal/synthetic/system messages and internal sessions, and learns after idle capture", async () => {
    const out = await idleLearningScenario;

    expect(out.baselinesAfterCreated).toEqual(["opencode:ses-1"]);
    expect(out.baselinesAfterPrompt).toEqual(["opencode:ses-1", "opencode:ses-resumed"]);
    expect(out.generatePrompts).toHaveLength(1);
    expect(out.generatePrompts[0]).toContain("Always add a Tested with line to commits.");
    expect(out.generatePrompts[0]).not.toContain("Stop adding a Tested with line");
    expect(out.generatePrompts[0]).not.toContain("Never add a Tested with line");
    expect(out.generatePrompts[0]).not.toContain("# User Profile Analysis");
    expect(out.generatePrompts[0]).not.toContain("Internal capture message");

    // Preference learning runs after idle capture.
    const captureIdx = out.recorded.order.indexOf("capture:ses-1");
    const generateIdx = out.recorded.order.indexOf("preferences-generate");
    expect(captureIdx).toBeGreaterThanOrEqual(0);
    expect(generateIdx).toBeGreaterThan(captureIdx);

    expect(out.items).toEqual([
      {
        id: "p1",
        text: "Always add a Tested with line to commits.",
        state: "candidate",
        support: 1,
      },
    ]);
    expect(out.evidence).toEqual([{ kind: "support", changedFiles: ["feature.ts"] }]);
    expect(out.processed).toEqual(["opencode:ses-1:u-1"]);
  });

  it("makes no generation call and leaves messages unprocessed when no live model is available", async () => {
    const out = await idleNoModelScenario;
    expect(out.contextCalls).toContain("ses-nomodel");
    expect(out.generateCalls).toBe(0);
    expect(out.hasPreferencesFile).toBe(false);
    expect(out.processed).toEqual([]);
  });

  it("learns preferences via external API when live-model choice selects step 2 or falls back from a failing OpenCode model (UP-REV-01)", async () => {
    const out = await idleExternalModelScenario;
    expect(out.hostCallsAfterStep2).toBe(0);
    expect(out.hostCallsTotal).toBe(1);
    expect(out.requestedTools).toEqual(["record_user_preferences", "record_user_preferences"]);
    expect(out.items).toEqual([
      {
        id: "p1",
        text: "Always use British spelling in documentation.",
        state: "confirmed",
        support: 2,
      },
    ]);
    expect(out.processed).toEqual([
      "opencode:ses-ext-step2:u-ext-1",
      "opencode:ses-ext-fallback:u-ext-2",
    ]);
  });

  it("uses each settled session's own model in inherit mode rather than another session's process-wide model", async () => {
    const out = await idleSessionModelIsolationScenario;
    expect(out.generateModels).toHaveLength(2);
    const privCall = out.generateModels.find((c: any) =>
      c.prompt.includes("Always write regression tests first.")
    );
    const getCall = out.generateModels.find((c: any) =>
      c.prompt.includes("Always keep commits focused.")
    );
    expect(privCall?.model).toEqual({ providerID: "priv-local", id: "local-v1" });
    expect(getCall?.model).toEqual({ providerID: "session-stored", id: "stored-v3" });
    expect(
      out.generateModels.some((c: any) =>
        c.prompt.includes("Never send this to another session model.")
      )
    ).toBe(false);
    expect(out.processed).toContain("opencode:ses-priv:u-priv");
    expect(out.processed).toContain("opencode:ses-get-only:u-get");
    expect(out.processed).not.toContain("opencode:ses-unknown:u-unk");
  });

  it("creates no state file on session.created or prompt when userPreferences is false or autoCaptureEnabled is false", async () => {
    for (const cfg of [
      { userPreferences: false, autoCaptureEnabled: true },
      { userPreferences: true, autoCaptureEnabled: false },
    ]) {
      const out = await runV2Scenario(
        cfg,
        `
const fake = createFakeV2Context({ directory });
const stop = await plugin.setup(fake.ctx);
try {
  fake.emit({
    type: "session.created",
    location: { directory },
    data: { session: { id: "ses-off" } },
  });
  await fake.hooks.get("prompt")({
    sessionID: "ses-off-prompt",
    messageID: "msg-1",
    prompt: { text: "Hello there" },
  });
  await sleep(150);
  result = { hasStateFile: existsSync(paths.statePath) };
} finally {
  await stop();
}
`
      );
      expect(out.hasStateFile).toBe(false);
    }
  });

  it("strips closed <user-preferences> blocks before <private> redaction in recordUserPrompt", async () => {
    const out = await runV2Scenario(
      { userPreferences: true },
      `
const { recordUserPrompt } = await import(${JSON.stringify(url("../src/adapters/opencode/user-prompt.js"))});
const { userPromptManager } = await import(${JSON.stringify(url("../src/services/user-prompt/user-prompt-manager.js"))});

const savedMixed = await recordUserPrompt(
  "oc-rec-1",
  "m-1",
  directory,
  "<user-preferences>\\n- Standing rule\\n</user-preferences>\\n<omms-retrieval>\\nOld memory\\n</omms-retrieval>\\nPrefer strict types <private>api-key-999</private>"
);
const savedOnlyInjectedAndPrivate = await recordUserPrompt(
  "oc-rec-1",
  "m-2",
  directory,
  "<user-preferences>\\n- Standing rule\\n</user-preferences>\\n<private>only-secret</private>"
);
const savedUnclosed = await recordUserPrompt(
  "oc-rec-1",
  "m-3",
  directory,
  "How does <user-preferences> work?"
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

    expect(out.savedMixed).toBe(true);
    expect(out.savedOnlyInjectedAndPrivate).toBe(false);
    expect(out.savedUnclosed).toBe(true);
    expect(out.contents).toEqual([
      "Prefer strict types [REDACTED]",
      "How does <user-preferences> work?",
    ]);
  });
});

describe("OpenCode V2 user preferences: context hook injection (5.4)", () => {
  it("pushes <user-preferences> onto event.system in a new repository and before retrieval sections on every model request", async () => {
    const out = await runV2Scenario(
      { userPreferences: true, injectProfile: false },
      `
await updateUserPreferencesStore(paths, () => ({
  file: {
    items: [
      { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
      { id: "p2", text: "Always add a Tested with line.", state: "confirmed", support: 2 },
      { id: "p3", text: "Unconfirmed candidate.", state: "candidate", support: 1 },
    ],
  },
  result: null,
}));

const fake = createFakeV2Context({ directory });
const stop = await plugin.setup(fake.ctx);
try {
  // 1. New repository with no matching memories: pushes <user-preferences> on every model request.
  await fake.hooks.get("prompt")({
    sessionID: "ses-root",
    messageID: "msg-1",
    prompt: { text: "Set up the repository" },
  });
  const step1System = [];
  await fake.hooks.get("context")({
    sessionID: "ses-root",
    model: { providerID: "anthropic", id: "claude" },
    system: step1System,
    messages: [{ id: "msg-1", role: "user" }],
  });
  const step2System = [];
  await fake.hooks.get("context")({
    sessionID: "ses-root",
    model: { providerID: "anthropic", id: "claude" },
    system: step2System,
    messages: [{ id: "msg-1", role: "user" }],
  });

  // 2. When memories match, <user-preferences> sits before <omms-retrieval>.
  searchResults = [
    { id: "mem-1", memory: "Use WAL mode for SQLite", similarity: 0.9, metadata: { sessionID: "other" } },
  ];
  await fake.hooks.get("prompt")({
    sessionID: "ses-root",
    messageID: "msg-2",
    prompt: { text: "Configure SQLite" },
  });
  const withMemSystem = [];
  await fake.hooks.get("context")({
    sessionID: "ses-root",
    model: { providerID: "anthropic", id: "claude" },
    system: withMemSystem,
    messages: [
      { id: "msg-1", role: "user" },
      { id: "msg-2", role: "user" },
    ],
  });

  // 3. Fully private prompt still receives <user-preferences>.
  await fake.hooks.get("prompt")({
    sessionID: "ses-root",
    messageID: "msg-3",
    prompt: { text: "<private>only secret</private>" },
  });
  const privateSystem = [];
  await fake.hooks.get("context")({
    sessionID: "ses-root",
    model: { providerID: "anthropic", id: "claude" },
    system: privateSystem,
    messages: [
      { id: "msg-1", role: "user" },
      { id: "msg-2", role: "user" },
      { id: "msg-3", role: "user" },
    ],
  });

  result = {
    step1Texts: step1System.map((s) => s.text),
    step2Texts: step2System.map((s) => s.text),
    withMemTexts: withMemSystem.map((s) => s.text),
    privateTexts: privateSystem.map((s) => s.text),
  };
} finally {
  await stop();
}
`
    );

    expect(out.step1Texts).toHaveLength(1);
    expect(out.step1Texts[0]).toContain("<user-preferences>");
    expect(out.step1Texts[0]).toContain("- Use British spelling in docs.");
    expect(out.step1Texts[0]).toContain("- Always add a Tested with line.");
    expect(out.step1Texts[0]).not.toContain("Unconfirmed candidate.");
    expect(out.step2Texts).toEqual(out.step1Texts);

    expect(out.withMemTexts).toHaveLength(2);
    expect(out.withMemTexts[0]).toContain("<user-preferences>");
    expect(out.withMemTexts[1]).toContain("<omms-retrieval>");

    expect(out.privateTexts).toHaveLength(1);
    expect(out.privateTexts[0]).toContain("<user-preferences>");
  });

  it("injects for root sessions when chatMessage.enabled is false and still checks parents.isSubagent in context when no retrieval entry exists", async () => {
    const out = await runV2Scenario(
      {
        userPreferences: true,
        subagentMemory: false,
        chatMessage: { enabled: false, excludeCurrentSession: true },
      },
      `
await updateUserPreferencesStore(paths, () => ({
  file: {
    items: [{ id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 }],
  },
  result: null,
}));

const fake = createFakeV2Context({
  directory,
  sessions: {
    "ses-root": { id: "ses-root", title: "Root", location: { directory } },
    "ses-child": { id: "ses-child", parentID: "ses-root", title: "Child", location: { directory } },
  },
});
const stop = await plugin.setup(fake.ctx);
try {
  // With chatMessage.enabled: false, prompt returns before creating a retrieval entry.
  await fake.hooks.get("prompt")({
    sessionID: "ses-root",
    messageID: "msg-r",
    prompt: { text: "Root prompt" },
  });
  const rootSystem = [];
  await fake.hooks.get("context")({
    sessionID: "ses-root",
    model: { providerID: "anthropic", id: "claude" },
    system: rootSystem,
    messages: [{ id: "msg-r", role: "user" }],
  });

  await fake.hooks.get("prompt")({
    sessionID: "ses-child",
    messageID: "msg-c",
    prompt: { text: "Child prompt" },
  });
  const childSystem = [];
  await fake.hooks.get("context")({
    sessionID: "ses-child",
    model: { providerID: "anthropic", id: "claude" },
    system: childSystem,
    messages: [{ id: "msg-c", role: "user" }],
  });

  result = {
    getCalls: fake.calls.get,
    rootTexts: rootSystem.map((s) => s.text),
    childTexts: childSystem.map((s) => s.text),
  };
} finally {
  await stop();
}
`
    );

    expect(out.rootTexts).toHaveLength(1);
    expect(out.rootTexts[0]).toContain("<user-preferences>");
    expect(out.getCalls).toContain("ses-child");
    expect(out.childTexts).toEqual([]);
  });

  it("injects into a child session when subagentMemory is on and skips when subagentMemory is off", async () => {
    const childBody = `
await updateUserPreferencesStore(paths, () => ({
  file: {
    items: [{ id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 }],
  },
  result: null,
}));
searchResults = [
  { id: "mem-task", memory: "Subagent task memory", similarity: 0.9, metadata: { sessionID: "other" } },
];
const fake = createFakeV2Context({
  directory,
  sessions: {
    "ses-child": { id: "ses-child", parentID: "ses-root", title: "Child", location: { directory } },
  },
});
const stop = await plugin.setup(fake.ctx);
try {
  await fake.hooks.get("prompt")({
    sessionID: "ses-child",
    messageID: "msg-c1",
    prompt: { text: "Run the subagent task" },
  });
  const childSystem = [];
  await fake.hooks.get("context")({
    sessionID: "ses-child",
    model: { providerID: "anthropic", id: "claude" },
    system: childSystem,
    messages: [{ id: "msg-c1", role: "user" }],
  });
  result = { texts: childSystem.map((s) => s.text) };
} finally {
  await stop();
}
`;

    const subagentOn = await runV2Scenario(
      { userPreferences: true, subagentMemory: true, injectProfile: false },
      childBody
    );
    expect(subagentOn.texts).toHaveLength(2);
    expect(subagentOn.texts[0]).toContain("<user-preferences>");
    expect(subagentOn.texts[1]).toContain("<omms-retrieval>");

    const subagentOff = await runV2Scenario(
      { userPreferences: true, subagentMemory: false, injectProfile: false },
      childBody
    );
    expect(subagentOff.texts).toEqual([]);
  });

  it("pushes no <user-preferences> block when the project config sets userPreferences to false", async () => {
    const out = await runV2Scenario(
      { userPreferences: true, injectProfile: false },
      `
await updateUserPreferencesStore(paths, () => ({
  file: {
    items: [{ id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 }],
  },
  result: null,
}));
const fake = createFakeV2Context({ directory });
const stop = await plugin.setup(fake.ctx);
try {
  // First verify injection works before the project turns it off.
  await fake.hooks.get("prompt")({
    sessionID: "ses-proj",
    messageID: "msg-before",
    prompt: { text: "Build the project" },
  });
  const beforeOffSystem = [];
  await fake.hooks.get("context")({
    sessionID: "ses-proj",
    model: { providerID: "anthropic", id: "claude" },
    system: beforeOffSystem,
    messages: [{ id: "msg-before", role: "user" }],
  });

  // Now turn userPreferences off in the project config; the next request must omit it.
  mkdirSync(join(directory, ".opencode"), { recursive: true });
  writeFileSync(
    join(directory, ".opencode", "omms.jsonc"),
    JSON.stringify({ userPreferences: false }),
    "utf8"
  );
  await fake.hooks.get("prompt")({
    sessionID: "ses-proj",
    messageID: "msg-after",
    prompt: { text: "Build again" },
  });
  const afterOffSystem = [];
  await fake.hooks.get("context")({
    sessionID: "ses-proj",
    model: { providerID: "anthropic", id: "claude" },
    system: afterOffSystem,
    messages: [
      { id: "msg-before", role: "user" },
      { id: "msg-after", role: "user" },
    ],
  });
  result = {
    beforeTexts: beforeOffSystem.map((s) => s.text),
    afterTexts: afterOffSystem.map((s) => s.text),
  };
} finally {
  await stop();
}
`
    );

    expect(out.beforeTexts).toHaveLength(1);
    expect(out.beforeTexts[0]).toContain("<user-preferences>");
    expect(out.afterTexts).toEqual([]);
  });

  it("fails closed for user preferences when parent lookup throws, returns undefined, or times out under subagentMemory: false", async () => {
    const out = await runV2Scenario(
      {
        userPreferences: true,
        subagentMemory: false,
        chatMessage: { enabled: false, excludeCurrentSession: true },
      },
      `
await updateUserPreferencesStore(paths, () => ({
  file: {
    items: [{ id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 }],
  },
  result: null,
}));

const fake = createFakeV2Context({ directory });
let failThrowOnce = true;
fake.ctx.session.get = async ({ sessionID }) => {
  fake.calls.get.push(sessionID);
  if (sessionID === "ses-throw" && failThrowOnce) {
    failThrowOnce = false;
    throw new Error("parent lookup failed");
  }
  if (sessionID === "ses-undefined") {
    return undefined;
  }
  if (sessionID === "ses-slow") {
    await sleep(5_200);
    return { id: sessionID, title: "Slow session", location: { directory } };
  }
  return { id: sessionID, title: "Recovered root", location: { directory } };
};

const stop = await plugin.setup(fake.ctx);
try {
  const askContext = async (sessionID, msgId) => {
    await fake.hooks.get("prompt")({
      sessionID,
      messageID: msgId,
      prompt: { text: "Check session" },
    });
    const sys = [];
    await fake.hooks.get("context")({
      sessionID,
      model: { providerID: "anthropic", id: "claude" },
      system: sys,
      messages: [{ id: msgId, role: "user" }],
    });
    return sys.map((s) => s.text);
  };

  const thrownTexts = await askContext("ses-throw", "m-1");
  const undefinedTexts = await askContext("ses-undefined", "m-2");
  const timedOutTexts = await askContext("ses-slow", "m-3");
  const recoveredRootTexts = await askContext("ses-throw", "m-4");

  result = {
    thrownTexts,
    undefinedTexts,
    timedOutTexts,
    recoveredRootTexts,
  };
} finally {
  await stop();
}
`
    );

    expect(out.thrownTexts).toEqual([]);
    expect(out.undefinedTexts).toEqual([]);
    expect(out.timedOutTexts).toEqual([]);
    expect(out.recoveredRootTexts).toHaveLength(1);
    expect(out.recoveredRootTexts[0]).toContain("<user-preferences>");
  });
});
