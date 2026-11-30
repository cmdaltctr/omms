import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { CONFIG } from "../src/config.js";
import { errorHttpStatus, errorRetryAfterMs } from "../src/core/capture-retry-policy.js";
import { resolvePiBackfillModels } from "../src/adapters/pi/backfill-models.js";
import {
  createPiCaptureProvider,
  PI_CAPTURE_TIMEOUT_MS,
  resolveModelFromContext,
} from "../src/adapters/pi/provider.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const extensionUrl = pathToFileURL(join(import.meta.dir, "../src/adapters/pi/extension.js")).href;
const configUrl = pathToFileURL(join(import.meta.dir, "../src/config.js")).href;
const clientUrl = pathToFileURL(join(import.meta.dir, "../src/services/client.js")).href;
const tagsUrl = pathToFileURL(join(import.meta.dir, "../src/services/tags.js")).href;
const loggerUrl = pathToFileURL(join(import.meta.dir, "../src/services/logger.js")).href;
const cleanupUrl = pathToFileURL(join(import.meta.dir, "../src/services/cleanup-service.js")).href;
const userPromptUrl = pathToFileURL(
  join(import.meta.dir, "../src/adapters/pi/user-prompt.js")
).href;
const profileManagerUrl = pathToFileURL(
  join(import.meta.dir, "../src/services/user-profile/user-profile-manager.js")
).href;
const profileModelUrl = pathToFileURL(
  join(import.meta.dir, "../src/services/user-profile/profile-model.js")
).href;
const selfUpdateUrl = pathToFileURL(
  join(import.meta.dir, "../src/adapters/pi/self-update.js")
).href;
const skillOperationsUrl = pathToFileURL(
  join(import.meta.dir, "../src/core/skill-operations.js")
).href;
const skillDepsUrl = pathToFileURL(
  join(import.meta.dir, "../src/services/skill-learning/operations-deps.js")
).href;

function runPiExtensionScenario(body: string): any {
  const dir = mkdtempSync(join(tmpdir(), "omms-pi-parity-"));
  tempDirs.push(dir);
  const scriptPath = join(dir, "scenario.mjs");

  const script = `
import { mock } from "bun:test";

const registeredTools = [];
const handlers = {};
const recordedPrompts = [];
const cleanupConfigs = [];
let maintenanceCalls = 0;

const stubConfig = {
  autoCaptureEnabled: false,
  autoCaptureLanguage: "en",
  autoDeleteOldMemories: false,
  chatMessage: { enabled: false, excludeCurrentSession: true },
  compaction: { enabled: false },
  showAutoCaptureToasts: false,
  showUserProfileToasts: false,
  showErrorToasts: false,
  memory: { defaultScope: "project" },
  injectProfile: false,
  userProfileAnalysisInterval: 1,
  storagePath: process.cwd(),
  piProvider: "",
  piModel: "",
  memoryModel: "",
  memoryApiUrl: "",
  memoryApiKey: "",
};

let initOverride = null;

mock.module(${JSON.stringify(configUrl)}, () => ({
  CONFIG: stubConfig,
  isConfigured: () => true,
  initConfig: () => {},
  initConfigWithLegacyMigration: () => {
    if (initOverride) Object.assign(stubConfig, initOverride);
  },
  refreshConfigIfChanged: () => {},
}));

mock.module(${JSON.stringify(clientUrl)}, () => ({
  memoryClient: {
    warmup: async () => {},
    ensureStorageReady: async () => {},
    addMemory: async () => ({ success: true, id: "mem-1" }),
    getEmbeddingInitError: () => null,
    close: async () => {},
  },
}));

mock.module(${JSON.stringify(tagsUrl)}, () => ({
  getTags: () => ({
    project: {
      tag: "omms_project_test",
      displayName: "Test Project",
      projectPath: "/workspace",
      projectName: "workspace",
    },
    user: { userEmail: "test@example.com", userName: "Test User" },
  }),
}));

mock.module(${JSON.stringify(loggerUrl)}, () => ({ log: () => {} }));
mock.module(${JSON.stringify(cleanupUrl)}, () => ({
  cleanupService: {
    runDailyMaintenance: async (_allowDelete, cfg) => {
      maintenanceCalls += 1;
      cleanupConfigs.push({ ...cfg });
    },
  },
}));
mock.module(${JSON.stringify(userPromptUrl)}, () => ({
  lastSettledPiPrompt: () => ({ entryId: "user-1", text: "Always use Bun test runner here" }),
  recordPiPrompt: async (sessionId, entryId, directory, text) => {
    recordedPrompts.push({ sessionId, entryId, directory, text });
  },
}));
mock.module(${JSON.stringify(profileManagerUrl)}, () => ({
  userProfileManager: {
    getProfile: async () => null,
    countUnanalyzedPrompts: async () => 0,
  },
}));
mock.module(${JSON.stringify(selfUpdateUrl)}, () => ({
  createPiSelfUpdate: () => ({
    start: async () => {},
    suffix: () => "",
    stop: () => {},
  }),
}));
mock.module(${JSON.stringify(skillOperationsUrl)}, () => ({
  executeSkillOperation: async () => ({ success: true }),
}));
mock.module(${JSON.stringify(skillDepsUrl)}, () => ({
  createSkillOperationDeps: () => ({}),
}));

const { default: extension } = await import(${JSON.stringify(extensionUrl)});
const { resolveHostProfileModel } = await import(${JSON.stringify(profileModelUrl)});

const pi = {
  on: (name, fn) => { handlers[name] = fn; },
  registerTool: (def) => { registeredTools.push(def); },
  registerCommand: () => {},
};

extension(pi);

function makeCtx(model = { provider: "anthropic", id: "claude-sonnet" }) {
  return {
    cwd: process.cwd(),
    hasUI: false,
    model,
    modelRegistry: {
      find: (provider, id) => ({ provider, id }),
      complete: async () => ({ content: [{ type: "text", text: "ok" }], stopReason: "stop" }),
    },
    sessionManager: {
      getSessionId: () => "pi-session-1",
      getBranch: () => [
        { type: "message", id: "user-1", message: { role: "user", content: "Always use Bun test runner here" } },
        { type: "message", id: "asst-1", message: { role: "assistant", content: "Done." } },
      ],
    },
  };
}

let output;
${body}

console.log("RESULT:" + JSON.stringify({
  output,
  toolDescriptions: registeredTools.filter((t) => t.name === "memory").map((t) => t.description),
  recordedPrompts,
  cleanupConfigs,
  maintenanceCalls,
}));
`;

  writeFileSync(scriptPath, script);
  const proc = Bun.spawnSync(["bun", "run", scriptPath], {
    cwd: dir,
    env: {
      ...process.env,
      OMMS_DISABLE_WEB_AUTOSTART: "1",
      OMMS_DISABLE_AUTO_BACKFILL: "1",
    },
  });
  const stdout = proc.stdout.toString();
  const match = stdout.match(/RESULT:(.*)$/m);
  if (!match) {
    throw new Error(`scenario failed: ${stdout}\n${proc.stderr.toString()}`);
  }
  return JSON.parse(match[1]);
}

describe("Task 4.3 Pi parity", () => {
  it("registers the host profile model at session_start and clears it on session_shutdown", async () => {
    const res = runPiExtensionScenario(`
const beforeStart = await resolveHostProfileModel();
const ctx = makeCtx({ provider: "zai", id: "glm-5" });
await handlers["session_start"]({ reason: "new" }, ctx);
const duringSession = await resolveHostProfileModel();
stubConfig.piModel = "external";
const whenExternal = await resolveHostProfileModel();
await handlers["session_shutdown"]({}, ctx);
const afterShutdown = await resolveHostProfileModel();
output = {
  beforeStart: beforeStart ? beforeStart.provider : null,
  duringSession: duringSession ? { provider: duringSession.provider, modelId: duringSession.modelId } : null,
  whenExternal: whenExternal ? whenExternal.provider : null,
  afterShutdown: afterShutdown ? afterShutdown.provider : null,
};
`);
    expect(res.output).toEqual({
      beforeStart: null,
      duringSession: { provider: "zai", modelId: "glm-5" },
      whenExternal: null,
      afterShutdown: null,
    });
  });

  it("gates settled prompt recording and profile learning on CONFIG.autoCaptureEnabled", () => {
    const res = runPiExtensionScenario(`
const ctx = makeCtx();
await handlers["session_start"]({ reason: "new" }, ctx);
await handlers["agent_settled"]({}, ctx);
stubConfig.autoCaptureEnabled = true;
await new Promise((r) => setTimeout(r, 10));
output = { done: true };
`);
    expect(res.recordedPrompts).toEqual([]);
    expect(res.maintenanceCalls).toBe(1);
    expect(res.cleanupConfigs[0].autoCaptureEnabled).toBe(false);
  });

  it("refreshes the memory tool language after session_start loads config", () => {
    const res = runPiExtensionScenario(`
initOverride = { autoCaptureLanguage: "fr" };
await handlers["session_start"]({ reason: "new" }, makeCtx());
output = { ok: true };
`);
    expect(res.toolDescriptions).toHaveLength(2);
    expect(res.toolDescriptions[0]).toContain("English");
    expect(res.toolDescriptions[1]).toContain("French");
  });

  it("uses 90s capture timeout, aborts slow calls, and preserves HTTP retry metadata", async () => {
    expect(PI_CAPTURE_TIMEOUT_MS).toBe(90_000);

    let aborted = false;
    const slowProvider = createPiCaptureProvider(
      () => ({
        provider: "zai",
        modelId: "glm-slow",
        complete: (ctx) =>
          new Promise((_resolve, reject) => {
            ctx.signal?.addEventListener("abort", () => {
              aborted = true;
              reject(new Error("aborted"));
            });
          }),
      }),
      { timeoutMs: 25 }
    );

    await expect(
      slowProvider.summarize({
        userPrompt: "test",
        context: "test context",
      })
    ).rejects.toThrow("timed out after 25ms");
    expect(aborted).toBe(true);

    const rateLimitProvider = createPiCaptureProvider(() => ({
      provider: "openai",
      modelId: "gpt-4.1",
      complete: async () => {
        const err = Object.assign(new Error("too many requests"), {
          status: 429,
          headers: new Headers({ "retry-after": "15" }),
        });
        throw err;
      },
    }));

    let thrown: unknown;
    try {
      await rateLimitProvider.summarize({ userPrompt: "test", context: "test context" });
    } catch (error) {
      thrown = error;
    }
    expect(errorHttpStatus(thrown)).toBe(429);
    expect(errorRetryAfterMs(thrown)).toBe(15_000);
  });

  it("routes default resolveModelFromContext through live-model-choice and displays external backfill model", async () => {
    const prev = {
      piProvider: CONFIG.piProvider,
      piModel: CONFIG.piModel,
      memoryProvider: CONFIG.memoryProvider,
      memoryModel: CONFIG.memoryModel,
      memoryApiUrl: CONFIG.memoryApiUrl,
      memoryApiKey: CONFIG.memoryApiKey,
    };
    try {
      CONFIG.piProvider = "zai";
      CONFIG.piModel = "inherit";
      const ctx = {
        model: { provider: "anthropic", id: "session-model" },
        modelRegistry: {
          find: (provider: string, id: string) => ({ provider, id }),
        },
      };
      const resolvedDefault = resolveModelFromContext(ctx);
      expect(resolvedDefault?.provider).toBe("anthropic");
      expect(resolvedDefault?.modelId).toBe("session-model");

      CONFIG.piProvider = "";
      CONFIG.piModel = "external";
      CONFIG.memoryProvider = "openai-chat";
      CONFIG.memoryModel = "gpt-4.1-mini";
      CONFIG.memoryApiUrl = "https://api.example.invalid/v1";
      CONFIG.memoryApiKey = "sk-test-key";

      const backfill = await resolvePiBackfillModels(ctx, {
        piBackfillModel: "inherit",
        memoryModel: "gpt-4.1-mini",
        memoryApiUrl: "https://api.example.invalid/v1",
        memoryApiKey: "sk-test-key",
      });
      expect(backfill.model).toBe("external/gpt-4.1-mini");
      expect(backfill.models.profile?.modelId).toBe("gpt-4.1-mini");
    } finally {
      Object.assign(CONFIG, prev);
    }
  });
});
