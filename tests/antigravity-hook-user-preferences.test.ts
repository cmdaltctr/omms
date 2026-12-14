import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { PassThrough } from "node:stream";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runAntigravityHook } from "../src/adapters/antigravity/hook-client.js";

/**
 * Antigravity hook integration for learned user preferences (Group 6).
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

const NO_FIRST_RUN = { autoBackfill: false, embeddingApiUrl: "http://embed.invalid" };

interface Harness {
  home: string;
  storeDir: string;
  projectDir: string;
  run: (code: string) => Promise<any>;
}

function createHarness(config: Record<string, unknown> = EXTERNAL_API): Harness {
  const home = mkdtempSync(join(tmpdir(), "omms-agy-pref-home-"));
  const projectDir = mkdtempSync(join(tmpdir(), "omms-agy-pref-project-"));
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
      ...NO_FIRST_RUN,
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
const { writeFileSync, appendFileSync, mkdirSync, existsSync } = fs;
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
const api = await import(${JSON.stringify(moduleUrl("src/services/hooks/antigravity-hook-api.js"))});

const geminiRoot = join(HOME, ".gemini");
const prefPaths = userPreferencesPathsForFolder(storeDir);
async function seedPreferences(items) {
  await updateUserPreferencesStore(prefPaths, () => ({
    file: { items },
    result: null,
  }));
}

function logsDir(app, id) {
  const dir = join(geminiRoot, app, "brain", id, ".system_generated", "logs");
  mkdirSync(dir, { recursive: true });
  return dir;
}
function emptyTranscript(app, id) {
  const file = join(logsDir(app, id), "transcript_full.jsonl");
  writeFileSync(file, "");
  return file;
}
let nextStep = 1;
function step(type, extra = {}) {
  const at = new Date(Date.UTC(2026, 10, 29, 1, 0, nextStep)).toISOString();
  return JSON.stringify({
    step_index: nextStep++,
    source: "MODEL",
    type,
    status: "DONE",
    created_at: at,
    ...extra,
  }) + "\\n";
}
function turn(file, prompt, reply) {
  const index = nextStep;
  appendFileSync(
    file,
    step("USER_INPUT", {
      source: "USER_EXPLICIT",
      content:
        "<USER_REQUEST>\\n" +
        prompt +
        "\\n</USER_REQUEST>\\n<ADDITIONAL_METADATA>\\nThe user's workspace is " +
        projectDir +
        ".\\n</ADDITIONAL_METADATA>",
    })
  );
  if (reply !== null) {
    appendFileSync(file, step("PLANNER_RESPONSE", { content: reply }));
  }
  return index;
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

function stdinOf(text: string): PassThrough {
  const stream = new PassThrough();
  stream.end(text);
  return stream;
}

describe("Task 6.4: Antigravity PreInvocation user preferences", () => {
  it("puts <user-preferences> first on Turn 1, suppresses repeat on Turn 2 and tool loops, and resends on change or restart", async () => {
    const { run } = createHarness({ ...EXTERNAL_API, similarityThreshold: 0 });
    const scenario = await run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
  { id: "p2", text: "Keep modules under 500 lines.", state: "confirmed", support: 2 },
]);
const tag = getTags(projectDir).project.tag;
await memoryClient.addMemory("Saved workspace memory about Turso", tag, {
  sessionID: "old-conv",
  host: "antigravity",
});
const file = emptyTranscript("antigravity-cli", "conv-1");
const ask = (prompt) =>
  api.handleAntigravityRetrieve(
    {
      event: "pre-invocation",
      session_id: "conv-1",
      cwd: projectDir,
      prompt,
      transcript_path: file,
      notices: true,
    },
    { geminiRoot }
  );

const turn1 = await ask("Explain Turso setup");
const toolLoop = await ask("Explain Turso setup");
const turn2Unchanged = await ask("Second question about Turso");

await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
  { id: "p2", text: "Keep modules under 500 lines.", state: "confirmed", support: 2 },
  { id: "p3", text: "Add regression tests.", state: "confirmed", support: 2 },
]);
const turn3Changed = await ask("Third question about Turso");

api.resetAntigravityRetrieveState();
const afterRestart = await ask("Question after restart");

scenario = { turn1, toolLoop, turn2Unchanged, turn3Changed, afterRestart };
`);

    expect(scenario.turn1.systemMessage.indexOf("<user-preferences>")).toBe(0);
    expect(scenario.turn1.systemMessage).toContain("- Use British spelling in docs.");
    expect(scenario.turn1.systemMessage).toContain("- Keep modules under 500 lines.");
    expect(scenario.turn1.systemMessage.indexOf("<omms-retrieval>")).toBeGreaterThan(
      scenario.turn1.systemMessage.indexOf("</user-preferences>")
    );
    expect(scenario.toolLoop).toEqual({});
    expect(scenario.turn2Unchanged.systemMessage).not.toContain("<user-preferences>");
    expect(scenario.turn2Unchanged.systemMessage).toContain("<omms-retrieval>");
    expect(scenario.turn3Changed.systemMessage.indexOf("<user-preferences>")).toBe(0);
    expect(scenario.turn3Changed.systemMessage).toContain("- Add regression tests.");
    expect(scenario.afterRestart.systemMessage.indexOf("<user-preferences>")).toBe(0);
  });

  it("delivers updated or revoked preferences when the user repeats the exact same prompt without a checkpoint, without repeating memory search", async () => {
    const { run } = createHarness({ ...EXTERNAL_API, similarityThreshold: 0 });
    const scenario = await run(`
await seedPreferences([
  { id: "p1", text: "Print detailed test summaries.", state: "confirmed", support: 2 },
]);
const tag = getTags(projectDir).project.tag;
await memoryClient.addMemory("Saved workspace memory about runner", tag, {
  sessionID: "old-conv",
  host: "antigravity",
});
const file = emptyTranscript("antigravity-cli", "conv-repeat");
const ask = (prompt) =>
  api.handleAntigravityRetrieve(
    {
      event: "pre-invocation",
      session_id: "conv-repeat",
      cwd: projectDir,
      prompt,
      transcript_path: file,
      notices: true,
    },
    { geminiRoot }
  );

const first = await ask("Continue working on the tests");
await seedPreferences([
  { id: "p1", text: "Keep test summaries brief.", state: "confirmed", support: 2 },
]);
const repeatedAfterEdit = await ask("Continue working on the tests");
const toolLoopAfterEdit = await ask("Continue working on the tests");

// Retire final rule and submit the same prompt again -> one-time revocation delivered, then {}.
await seedPreferences([
  { id: "p1", text: "Keep test summaries brief.", state: "retired", support: 2 },
]);
const repeatedAfterFinalRetire = await ask("Continue working on the tests");
const toolLoopAfterRetire = await ask("Continue working on the tests");
const differentPromptAfterRetire = await ask("Now check lint");

scenario = {
  first,
  repeatedAfterEdit,
  toolLoopAfterEdit,
  repeatedAfterFinalRetire,
  toolLoopAfterRetire,
  differentPromptAfterRetire,
};
`);

    expect(scenario.first.systemMessage).toContain("- Print detailed test summaries.");
    expect(scenario.first.systemMessage).toContain("<omms-retrieval>");

    expect(scenario.repeatedAfterEdit.systemMessage).toContain("<user-preferences>");
    expect(scenario.repeatedAfterEdit.systemMessage).toContain("- Keep test summaries brief.");
    expect(scenario.repeatedAfterEdit.systemMessage).toMatch(/replace/i);
    // Memory search was NOT repeated on samePrompt when only preferences changed.
    expect(scenario.repeatedAfterEdit.systemMessage).not.toContain("<omms-retrieval>");
    expect(scenario.toolLoopAfterEdit).toEqual({});

    expect(scenario.repeatedAfterFinalRetire.systemMessage).toContain("<user-preferences>");
    expect(scenario.repeatedAfterFinalRetire.systemMessage).not.toContain(
      "Keep test summaries brief."
    );
    expect(scenario.repeatedAfterFinalRetire.systemMessage).toMatch(/retired/i);
    expect(scenario.toolLoopAfterRetire).toEqual({});
    expect(scenario.differentPromptAfterRetire.systemMessage).not.toContain("<user-preferences>");
    expect(scenario.differentPromptAfterRetire.systemMessage).toContain("<omms-retrieval>");
  });

  it("resends once after each CHECKPOINT with compaction.enabled: false, with zero session memories, and on mid-turn compaction with the same prompt", async () => {
    // 1. compaction.enabled: false
    const compactionDisabled = await createHarness({
      ...EXTERNAL_API,
      compaction: { enabled: false },
    }).run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
]);
const file = emptyTranscript("antigravity-cli", "conv-nocompact");
const ask = (prompt) =>
  api.handleAntigravityRetrieve(
    {
      event: "pre-invocation",
      session_id: "conv-nocompact",
      cwd: projectDir,
      prompt,
      transcript_path: file,
      notices: true,
    },
    { geminiRoot }
  );

const turn1 = await ask("First prompt");
const turn2 = await ask("Second prompt");
appendFileSync(file, step("CHECKPOINT", { content: "Compacted" }));
const afterCheckpoint = await ask("Third prompt after checkpoint");
const turn4NoNewCheckpoint = await ask("Fourth prompt without new checkpoint");

scenario = { turn1, turn2, afterCheckpoint, turn4NoNewCheckpoint };
`);
    expect(compactionDisabled.turn1.systemMessage).toContain("<user-preferences>");
    expect(compactionDisabled.turn2).toEqual({});
    expect(compactionDisabled.afterCheckpoint.systemMessage).toContain("<user-preferences>");
    expect(compactionDisabled.afterCheckpoint.systemMessage).not.toContain(
      "Restored Session Memory"
    );
    expect(compactionDisabled.turn4NoNewCheckpoint).toEqual({});

    // 2. compaction.enabled: true with zero session memories + mid-turn compaction with same prompt
    const zeroMemoriesAndMidTurn = await createHarness(EXTERNAL_API).run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
]);
const file = emptyTranscript("antigravity-cli", "conv-mid");
const ask = (prompt) =>
  api.handleAntigravityRetrieve(
    {
      event: "pre-invocation",
      session_id: "conv-mid",
      cwd: projectDir,
      prompt,
      transcript_path: file,
      notices: true,
    },
    { geminiRoot }
  );

const turn1 = await ask("Long multi-tool refactoring request");
// Mid-turn tool call before compaction -> {}
const midTurnBeforeCompact = await ask("Long multi-tool refactoring request");
// Mid-turn compaction happens while prompt is still the same and session has zero memories!
appendFileSync(file, step("CHECKPOINT", { content: "Mid-turn compaction 1" }));
const midTurnAfterCompact = await ask("Long multi-tool refactoring request");
// Next tool call in same turn without a new checkpoint -> {}
const midTurnRepeat = await ask("Long multi-tool refactoring request");
// Next user turn with no new checkpoint -> {}
const nextTurnNoNewCheckpoint = await ask("Follow-up prompt");
// Second checkpoint on a new turn with zero session memories
appendFileSync(file, step("CHECKPOINT", { content: "Compaction 2" }));
const afterSecondCheckpoint = await ask("After second checkpoint");

scenario = {
  turn1,
  midTurnBeforeCompact,
  midTurnAfterCompact,
  midTurnRepeat,
  nextTurnNoNewCheckpoint,
  afterSecondCheckpoint,
};
`);
    expect(zeroMemoriesAndMidTurn.turn1.systemMessage).toContain("<user-preferences>");
    expect(zeroMemoriesAndMidTurn.midTurnBeforeCompact).toEqual({});
    expect(zeroMemoriesAndMidTurn.midTurnAfterCompact.systemMessage).toContain(
      "<user-preferences>"
    );
    expect(zeroMemoriesAndMidTurn.midTurnRepeat).toEqual({});
    expect(zeroMemoriesAndMidTurn.nextTurnNoNewCheckpoint).toEqual({});
    expect(zeroMemoriesAndMidTurn.afterSecondCheckpoint.systemMessage).toContain(
      "<user-preferences>"
    );
  });

  it("bypasses chatMessage.enabled: false and private prompts, and prints {} when nothing is due", async () => {
    const scenario = await createHarness({
      ...EXTERNAL_API,
      chatMessage: { enabled: false },
    }).run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
]);
const file = emptyTranscript("antigravity-cli", "conv-gates");
const ask = (sessionId, prompt) =>
  api.handleAntigravityRetrieve(
    {
      event: "pre-invocation",
      session_id: sessionId,
      cwd: projectDir,
      prompt,
      transcript_path: file,
      notices: true,
    },
    { geminiRoot }
  );

const retrievalOffFirst = await ask("conv-off", "Normal question");
const retrievalOffSecond = await ask("conv-off", "Second question with nothing to add");
const privateFirst = await ask("conv-priv", "<private>secret prompt</private>");

scenario = { retrievalOffFirst, retrievalOffSecond, privateFirst };
`);

    expect(scenario.retrievalOffFirst.systemMessage).toContain("<user-preferences>");
    expect(scenario.retrievalOffFirst.userMarkdown).toBeUndefined();
    expect(scenario.retrievalOffSecond).toEqual({});
    expect(scenario.privateFirst.systemMessage).toContain("<user-preferences>");

    // Also verify hook-client prints "{}\n" when retrieve answers {}
    const out: string[] = [];
    const res = await runAntigravityHook("pre-invocation", {
      stdin: stdinOf(
        JSON.stringify({
          hookEventName: "PreInvocation",
          conversationId: "conv-off",
          workspacePaths: ["/work/app"],
          cwd: "/work/app",
          lastUserInput: "Second question with nothing to add",
        })
      ),
      writeStdout: (text) => out.push(text),
      loadSettings: async () => ({ enabled: true, baseUrl: "http://127.0.0.1:4747" }),
      readToken: async () => "tok",
      log: () => undefined,
      fetch: (async (url: string | URL | Request) => {
        if (String(url).endsWith("/api/health")) {
          return Response.json({ success: true, status: "ok" });
        }
        return Response.json(scenario.retrievalOffSecond);
      }) as typeof fetch,
    });
    expect(res.code).toBe("ok");
    expect(out).toEqual(["{}\n"]);
  });
});

describe("Task 6.5: Antigravity PreToolUse (invoke_subagent) user preferences", () => {
  it("always prepends <user-preferences> on subagent-start without reading or updating parent conversation fingerprint", async () => {
    const { run } = createHarness({ ...EXTERNAL_API, similarityThreshold: 0 });
    const scenario = await run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
]);
const tag = getTags(projectDir).project.tag;
await memoryClient.addMemory("Saved workspace memory about auth", tag, {
  sessionID: "old-conv",
  host: "antigravity",
});
const file = emptyTranscript("antigravity-cli", "conv-parent");

// Turn 1 injects on parent conversation
const parentTurn1 = await api.handleAntigravityRetrieve(
  {
    event: "pre-invocation",
    session_id: "conv-parent",
    cwd: projectDir,
    prompt: "Start auth investigation",
    transcript_path: file,
    notices: true,
  },
  { geminiRoot }
);

// Subagent launched with parent's conversationId still gets <user-preferences> first
const subagent1 = await api.handleAntigravityRetrieve(
  {
    event: "subagent-start",
    session_id: "conv-parent",
    cwd: projectDir,
    prompt: "Inspect auth flow",
  },
  { geminiRoot }
);

// Mid-session rule confirmation: subagent launches BEFORE parent's Turn 2
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
  { id: "p2", text: "Always run focused isolated tests.", state: "confirmed", support: 2 },
]);
const subagent2 = await api.handleAntigravityRetrieve(
  {
    event: "subagent-start",
    session_id: "conv-parent",
    cwd: projectDir,
    prompt: "Check isolated test runner",
  },
  { geminiRoot }
);

// Parent Turn 2 still detects the changed fingerprint because subagent2 did not touch the parent map!
const parentTurn2 = await api.handleAntigravityRetrieve(
  {
    event: "pre-invocation",
    session_id: "conv-parent",
    cwd: projectDir,
    prompt: "Continue auth work",
    transcript_path: file,
    notices: true,
  },
  { geminiRoot }
);

scenario = { parentTurn1, subagent1, subagent2, parentTurn2 };
`);

    expect(scenario.parentTurn1.systemMessage.indexOf("<user-preferences>")).toBe(0);
    expect(scenario.subagent1.systemMessage.indexOf("<user-preferences>")).toBe(0);
    expect(scenario.subagent1.systemMessage).toContain("<omms-retrieval>\n<!--omms:rows-off-->\n");
    expect(scenario.subagent1.systemMessage.indexOf("<omms-retrieval>")).toBeGreaterThan(
      scenario.subagent1.systemMessage.indexOf("</user-preferences>")
    );
    expect(scenario.subagent1.userMarkdown).toBeUndefined();
    expect(scenario.subagent2.systemMessage).toContain("- Always run focused isolated tests.");
    expect(scenario.parentTurn2.systemMessage.indexOf("<user-preferences>")).toBe(0);
    expect(scenario.parentTurn2.systemMessage).toContain("- Always run focused isolated tests.");
  });

  it("bypasses chatMessage.enabled: false and private prompts, respects subagentMemory: false, and skips Prompt already holding <user-preferences> in hook-client", async () => {
    const retrievalOff = await createHarness({
      ...EXTERNAL_API,
      chatMessage: { enabled: false },
    }).run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
]);
const subOff = await api.handleAntigravityRetrieve({
  event: "subagent-start",
  session_id: "conv-1",
  cwd: projectDir,
  prompt: "Audit modules with no matching memory",
});
const subPrivate = await api.handleAntigravityRetrieve({
  event: "subagent-start",
  session_id: "conv-1",
  cwd: projectDir,
  prompt: "<private>private subagent instructions</private>",
});
const subEmpty = await api.handleAntigravityRetrieve({
  event: "subagent-start",
  session_id: "conv-1",
  cwd: projectDir,
  prompt: "   ",
});
scenario = { subOff, subPrivate, subEmpty };
`);
    expect(retrievalOff.subOff.systemMessage).toContain("<user-preferences>");
    expect(retrievalOff.subOff.systemMessage).not.toContain("<omms-retrieval>");
    expect(retrievalOff.subPrivate.systemMessage).toContain("<user-preferences>");
    expect(retrievalOff.subPrivate.systemMessage).not.toContain("<omms-retrieval>");
    expect(retrievalOff.subEmpty).toEqual({});

    const subagentOff = await createHarness({
      ...EXTERNAL_API,
      subagentMemory: false,
    }).run(`
await seedPreferences([
  { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
]);
scenario = await api.handleAntigravityRetrieve({
  event: "subagent-start",
  session_id: "conv-1",
  cwd: projectDir,
  prompt: "Audit modules",
});
`);
    expect(subagentOff).toEqual({});

    // Hook client: rewrites Prompt when fresh, and skips web app call when Prompt already holds <user-preferences>
    const rewrittenOut: string[] = [];
    await runAntigravityHook("pre-tool-use", {
      stdin: stdinOf(
        JSON.stringify({
          hookEventName: "PreToolUse",
          conversationId: "conv-1",
          workspacePaths: ["/work/app"],
          cwd: "/work/app",
          toolCall: {
            name: "invoke_subagent",
            args: { Prompt: "Audit modules with no matching memory" },
          },
        })
      ),
      writeStdout: (text) => rewrittenOut.push(text),
      loadSettings: async () => ({ enabled: true, baseUrl: "http://127.0.0.1:4747" }),
      readToken: async () => "tok",
      log: () => undefined,
      fetch: (async (url: string | URL | Request) => {
        if (String(url).endsWith("/api/health")) {
          return Response.json({ success: true, status: "ok" });
        }
        return Response.json(retrievalOff.subOff);
      }) as typeof fetch,
    });
    const parsedRewrite = JSON.parse(rewrittenOut[0]!);
    expect(parsedRewrite.overwrite.Prompt.indexOf("<user-preferences>")).toBe(0);
    expect(parsedRewrite.overwrite.Prompt).toEndWith("\n\nAudit modules with no matching memory");

    let fetchCalls = 0;
    const alreadyInjectedOut: string[] = [];
    const skippedRes = await runAntigravityHook("pre-tool-use", {
      stdin: stdinOf(
        JSON.stringify({
          hookEventName: "PreToolUse",
          conversationId: "conv-1",
          workspacePaths: ["/work/app"],
          cwd: "/work/app",
          toolCall: {
            name: "invoke_subagent",
            args: { Prompt: parsedRewrite.overwrite.Prompt },
          },
        })
      ),
      writeStdout: (text) => alreadyInjectedOut.push(text),
      loadSettings: async () => ({ enabled: true, baseUrl: "http://127.0.0.1:4747" }),
      readToken: async () => "tok",
      log: () => undefined,
      fetch: (async () => {
        fetchCalls++;
        return Response.json({ success: true, status: "ok" });
      }) as typeof fetch,
    });
    expect(skippedRes.code).toBe("ok");
    expect(fetchCalls).toBe(0);
    expect(alreadyInjectedOut).toEqual(["{}\n"]);
  });
});

describe("Task 6.6: Antigravity baseline and capture-queue preference learning", () => {
  it("records baselines on SessionStart and lazily before Turn 1 only when userPreferences && autoCaptureEnabled", async () => {
    const prefsOff = await createHarness({ ...EXTERNAL_API, userPreferences: false }).run(`
await api.handleAntigravityRetrieve({ event: "session-start", session_id: "conv-off-1", cwd: projectDir });
await api.handleAntigravityRetrieve({ event: "pre-invocation", session_id: "conv-off-2", cwd: projectDir, prompt: "hello" });
scenario = existsSync(prefPaths.statePath);
`);
    expect(prefsOff).toBe(false);

    const captureOff = await createHarness({ ...EXTERNAL_API, autoCaptureEnabled: false }).run(`
await api.handleAntigravityRetrieve({ event: "session-start", session_id: "conv-capoff-1", cwd: projectDir });
await api.handleAntigravityRetrieve({ event: "pre-invocation", session_id: "conv-capoff-2", cwd: projectDir, prompt: "hello" });
scenario = existsSync(prefPaths.statePath);
`);
    expect(captureOff).toBe(false);

    const enabled = await createHarness(EXTERNAL_API).run(`
const { execFileSync } = await import("node:child_process");
execFileSync("git", ["init"], { cwd: projectDir });
writeFileSync(join(projectDir, "dirty-before.ts"), "dirty\\n");

await api.handleAntigravityRetrieve({ event: "session-start", session_id: "conv-start", cwd: projectDir });
await api.handleAntigravityRetrieve({ event: "pre-invocation", session_id: "conv-lazy", cwd: projectDir, prompt: "First turn without session-start" });

const state = readUserPreferencesSnapshot(prefPaths).state;
const startBaseline = getSessionBaseline(state, "antigravity:conv-start");
const lazyBaseline = getSessionBaseline(state, "antigravity:conv-lazy");
scenario = {
  hasStart: Boolean(startBaseline),
  hasLazy: Boolean(lazyBaseline),
  dirtyTracked: Object.keys(startBaseline?.dirtyFiles ?? {}),
};
`);
    expect(enabled.hasStart).toBe(true);
    expect(enabled.hasLazy).toBe(true);
    expect(enabled.dirtyTracked).toEqual(["dirty-before.ts"]);
  });

  it("learns preferences from full settled Antigravity windows, retries after timeout past capture cursor, runs despite embedding errors, and skips when external API is missing", async () => {
    const retryScenario = await createHarness({
      ...EXTERNAL_API,
      autoCaptureIterationTimeout: 35,
    }).run(`
const { readAntigravityCaptureCursor } = await import(${JSON.stringify(
      moduleUrl("src/services/storage/antigravity-capture-cursors.js")
    )});
const file = emptyTranscript("antigravity-cli", "conv-learn");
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
      throw new Error("antigravity preference failure");
    }
    return JSON.stringify({
      items: [{ new: "Always add a Tested with line to commit messages." }],
    });
  },
};

// Turn 1: capture moves cursor to step1, while preference learning times out!
const step1 = turn(file, "Please always add a Tested with line to commit messages.", "Done.");
const firstAnswer = api.handleAntigravityCapture(
  { session_id: "conv-learn", cwd: projectDir, transcript_path: file },
  { geminiRoot, captureProvider: () => provider, preferenceModel: () => preferenceModel }
);
await api.whenAntigravityCaptureIdle();
const cursorAfterFirst = await readAntigravityCaptureCursor("conv-learn", config.CONFIG);
const itemsAfterTimeout = readUserPreferencesSnapshot(prefPaths).file.items;

// Turn 2: private prompt (counts.captured + counts.skipped === 0), yet Stop retries step1!
const step2 = turn(file, "<private>secret turn</private>", "Secret reply.");
const secondAnswer = api.handleAntigravityCapture(
  { session_id: "conv-learn", cwd: projectDir, transcript_path: file },
  { geminiRoot, captureProvider: () => provider, preferenceModel: () => preferenceModel }
);
await api.whenAntigravityCaptureIdle();
const cursorAfterSecond = await readAntigravityCaptureCursor("conv-learn", config.CONFIG);
const itemsAfterRetry = readUserPreferencesSnapshot(prefPaths).file.items;

// Turn 3: preference model throws, hook answer unchanged and capture still finishes
turn(file, "Also keep PR descriptions short.", "Okay.");
const thirdAnswer = api.handleAntigravityCapture(
  { session_id: "conv-learn", cwd: projectDir, transcript_path: file },
  { geminiRoot, captureProvider: () => provider, preferenceModel: () => preferenceModel }
);
await api.whenAntigravityCaptureIdle();

scenario = {
  firstAnswer,
  secondAnswer,
  thirdAnswer,
  step1,
  step2,
  cursorAfterFirst,
  cursorAfterSecond,
  itemsAfterTimeout,
  itemsAfterRetry,
  retriedFirstPrompt: prefPrompts[1]?.includes("Please always add a Tested with line to commit messages."),
  prefAttempts,
};
`);

    expect(retryScenario.firstAnswer).toEqual({ queued: true });
    expect(retryScenario.secondAnswer).toEqual({ queued: true });
    expect(retryScenario.thirdAnswer).toEqual({ queued: true });
    expect(retryScenario.cursorAfterFirst).toBe(retryScenario.step1);
    expect(retryScenario.cursorAfterSecond).toBe(retryScenario.step2);
    expect(retryScenario.itemsAfterTimeout).toEqual([]);
    expect(retryScenario.retriedFirstPrompt).toBe(true);
    expect(retryScenario.itemsAfterRetry).toEqual([
      {
        id: "p1",
        text: "Always add a Tested with line to commit messages.",
        state: "candidate",
        support: 1,
      },
    ]);
    expect(retryScenario.prefAttempts).toBe(3);

    // Independent of embedding init error using real external API path (local loopback stub)
    const withEmbeddingError = await createHarness(EXTERNAL_API).run(`
const apiRequests = [];
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    apiRequests.push(await req.json());
    return Response.json({
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_ag_1",
                type: "function",
                function: {
                  name: "record_user_preferences",
                  arguments: JSON.stringify({
                    items: [{ new: "Use British English in comments and docs." }],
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

  const file = emptyTranscript("antigravity-cli", "conv-embed");
  turn(file, "Please use British English in comments and docs.", "Noted.");
  api.handleAntigravityCapture(
    { session_id: "conv-embed", cwd: projectDir, transcript_path: file },
    { geminiRoot }
  );
  await api.whenAntigravityCaptureIdle();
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
        text: "Use British English in comments and docs.",
        state: "candidate",
        support: 1,
      },
    ]);

    // Missing external API makes no call
    const missingExternal = await createHarness({}).run(`
let modelCalled = false;
globalThis.fetch = async () => {
  modelCalled = true;
  throw new Error("fetch must not be called when external API is missing");
};
const file = emptyTranscript("antigravity-cli", "conv-nomodel");
turn(file, "Always use British English in docs.", "Sure.");
api.handleAntigravityCapture(
  { session_id: "conv-nomodel", cwd: projectDir, transcript_path: file },
  { geminiRoot }
);
await api.whenAntigravityCaptureIdle();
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
    expect(missingExternal.logDump).not.toContain("British English");
  });
});
