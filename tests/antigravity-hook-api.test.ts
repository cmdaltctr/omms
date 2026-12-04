import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * The web app's Antigravity hook handlers: retrieval for `SessionStart` and
 * `PreInvocation`, the capture worker for `Stop`, the transcript path rule, the
 * routes with their token check, and the first-run notice. Each scenario runs in
 * its own process with a temporary HOME and store. Only embeddings, the storage
 * ready gate and the logger are stubbed; the capture model is a stub
 * `CaptureSummaryProvider` passed to the handler.
 */

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const moduleUrl = (path: string) => pathToFileURL(join(import.meta.dir, "..", path)).href;
const FIXTURES = join(import.meta.dir, "fixtures", "antigravity");

interface Harness {
  home: string;
  projectDir: string;
  run: (code: string) => Promise<any>;
}

const EXTERNAL_API = {
  memoryModel: "test-model",
  memoryApiUrl: "https://api.invalid/v1",
  memoryApiKey: "test-key-value",
};

// Every first-run part off, so no first-run line is in the way.
const NO_FIRST_RUN = { autoBackfill: false, embeddingApiUrl: "http://embed.invalid" };

function writeProjectConfig(projectDir: string, config: Record<string, unknown>): void {
  mkdirSync(join(projectDir, ".opencode"), { recursive: true });
  writeFileSync(join(projectDir, ".opencode", "omms.jsonc"), JSON.stringify(config));
}

function createHarness(config: Record<string, unknown> = EXTERNAL_API): Harness {
  const home = mkdtempSync(join(tmpdir(), "omms-agy-hook-home-"));
  const projectDir = mkdtempSync(join(tmpdir(), "omms-agy-hook-project-"));
  tempDirs.push(home, projectDir);
  mkdirSync(join(home, ".config", "omms"), { recursive: true });
  writeFileSync(
    join(home, ".config", "omms", "omms.jsonc"),
    JSON.stringify({
      storagePath: join(home, "store"),
      embeddingDimensions: 4,
      userEmailOverride: "dev@example.com",
      autoCaptureMaxRetries: 1,
      userProfileAnalysisInterval: 0,
      injectProfile: false,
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
const { writeFileSync, appendFileSync, mkdirSync, symlinkSync, copyFileSync, readdirSync, readFileSync } = fs;
const { join, relative } = await import("node:path");
const config = await import(${JSON.stringify(moduleUrl("src/config.js"))});
const HOME = ${JSON.stringify(home)};
const FIXTURES = ${JSON.stringify(FIXTURES)};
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
const { countCaptureRetries } = await import(${JSON.stringify(moduleUrl("src/services/storage/capture-retry-queue.js"))});
const { readAntigravityCaptureCursor } = await import(${JSON.stringify(moduleUrl("src/services/storage/antigravity-capture-cursors.js"))});
const { lookupAntigravityWorkspaces } = await import(${JSON.stringify(moduleUrl("src/services/storage/antigravity-workspaces.js"))});
const api = await import(${JSON.stringify(moduleUrl("src/services/hooks/antigravity-hook-api.js"))});

const geminiRoot = join(HOME, ".gemini");
const calls = [];
let failWith = null;
const provider = {
  async summarize(request) {
    calls.push({ userPrompt: request.userPrompt, context: request.context });
    if (failWith) throw failWith;
    return { summary: "Summary " + calls.length, type: "feature", tags: [] };
  },
};

// Antigravity keeps <app folder>/brain/<conversationId>/.system_generated/logs/.
function logsDir(app, id) {
  const dir = join(geminiRoot, app, "brain", id, ".system_generated", "logs");
  mkdirSync(dir, { recursive: true });
  return dir;
}
function install(app, id, name = "transcript_full.jsonl") {
  const dest = join(logsDir(app, id), name);
  copyFileSync(join(FIXTURES, name), dest);
  return dest;
}
let nextStep = 100;
function step(type, extra) {
  const at = new Date(Date.UTC(2026, 10, 29, 1, 0, nextStep)).toISOString();
  return JSON.stringify({ step_index: nextStep++, source: "MODEL", type, status: "DONE", created_at: at, ...extra }) + "\\n";
}
// Appends one turn and returns the step_index of its USER_INPUT step.
function turn(file, prompt, reply) {
  const index = nextStep;
  appendFileSync(file, step("USER_INPUT", { source: "USER_EXPLICIT", content: "<USER_REQUEST>\\n" + prompt + "\\n</USER_REQUEST>\\n<ADDITIONAL_METADATA>\\nThe user's workspace is /work/app.\\n</ADDITIONAL_METADATA>" }));
  if (reply !== null) appendFileSync(file, step("PLANNER_RESPONSE", { content: reply }));
  return index;
}
function emptyTranscript(app, id) {
  const file = join(logsDir(app, id), "transcript_full.jsonl");
  writeFileSync(file, "");
  return file;
}

const conv = "c1";
const transcript = install("antigravity-cli", conv);
const handlerDeps = (more = {}) => ({ captureProvider: () => provider, geminiRoot, ...more });
async function capture(extra = {}, more = {}) {
  const reply = api.handleAntigravityCapture(
    { session_id: conv, cwd: projectDir, transcript_path: transcript, ...extra }, handlerDeps(more));
  await api.whenAntigravityCaptureIdle();
  return reply;
}
async function captureAt(id, file, more = {}) {
  api.handleAntigravityCapture({ session_id: id, cwd: projectDir, transcript_path: file }, handlerDeps(more));
  await api.whenAntigravityCaptureIdle();
}
// The HTTP status a capture body gets: 202 when queued, else the error status.
async function statusOf(body) {
  try {
    api.handleAntigravityCapture(body, handlerDeps());
    await api.whenAntigravityCaptureIdle();
    return 202;
  } catch (error) { return error.status; }
}
async function stored() {
  const listed = await memoryClient.listMemories(getTags(projectDir).project.tag, 50);
  return listed.memories.map((m) => ({ summary: m.summary, metadata: m.metadata }));
}
// Every file under HOME that holds the text. The Antigravity folder, the scenario script and
// Bun's own cache (a copy of that script) are left out.
function filesHolding(needle) {
  const hits = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if ([".gemini", "Library", ".cache", ".bun"].includes(entry.name) || entry.name.startsWith("scenario-")) continue;
      const path = join(dir, entry.name);
      try {
        if (entry.isDirectory()) walk(path);
        else if (readFileSync(path).includes(needle)) hits.push(relative(HOME, path));
      } catch {}
    }
  };
  walk(HOME);
  return hits;
}

let scenario;
${code}

await memoryClient.close();
console.log("RESULT:" + JSON.stringify(scenario ?? null));
`;
    const scriptPath = join(home, `scenario-${Date.now()}.mjs`);
    writeFileSync(scriptPath, script);
    const proc = Bun.spawn(["bun", "run", scriptPath], {
      cwd: home,
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        OMMS_SKIP_LEGACY_MIGRATION: "1",
        OMMS_DISABLE_AUTO_BACKFILL: "",
        // The capture trace goes next to the log, so keep it inside the scenario's home.
        OMMS_LOG_FILE: join(home, ".omms", "omms.log"),
      },
    });
    const stdout = await new Response(proc.stdout).text();
    const stderr = await new Response(proc.stderr).text();
    const match = stdout.match(/RESULT:(.*)$/m);
    if (!match) throw new Error(`scenario produced no result: ${stdout}\n${stderr}`);
    return JSON.parse(match[1]!);
  };

  return { home, projectDir, run };
}

// Two searches with distinct answers: the prompt's, and the opening query's. The opening
// result repeats the prompt's memory, which the opening section must leave out.
const RETRIEVE_SETUP = `
const PROMPT = "How do we store memories?";
const searched = [];
const rowsFor = {
  [PROMPT]: [{ id: "mem_prompt", similarity: 0.9, memory: "Prompt memory about libSQL storage" }],
  [config.CONFIG.openingContextQuery]: [
    { id: "mem_prompt", similarity: 0.8, memory: "Prompt memory about libSQL storage" },
    { id: "mem_open", similarity: 0.7, memory: "Opening memory about conventions" },
  ],
};
memoryClient.searchMemories = async (query) => {
  searched.push(query);
  return { success: true, results: rowsFor[query] ?? [] };
};
const ask = (prompt, extra = {}) => api.handleAntigravityRetrieve({
  event: "pre-invocation", session_id: "conv-r", cwd: projectDir, prompt, ...extra,
});
`;
const OPENING_ON = { ...EXTERNAL_API, openingContext: true, openingContextQuery: "project setup" };
const OPEN_MARKER = '<!--omms:opening query="project setup"-->\n';

describe("Antigravity retrieval", () => {
  it("answers a prompt that matches saved memories with one retrieval section", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`${RETRIEVE_SETUP}
scenario = await ask(PROMPT);
`);
    expect(Object.keys(scenario)).toEqual(["systemMessage", "userMarkdown"]);
    const text = scenario.systemMessage as string;
    expect(text.startsWith("<omms-retrieval>\n<memory_context>")).toBe(true);
    expect(text.endsWith("</omms-retrieval>")).toBe(true);
    expect(text.split("<omms-retrieval>")).toHaveLength(2);
    expect(text).toContain("Prompt memory about libSQL storage");
  });

  it("answers {} for the model calls of a tool loop in the same turn", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`${RETRIEVE_SETUP}
const first = await ask(PROMPT);
const loop = [await ask(PROMPT), await ask(PROMPT), await ask(PROMPT)];
scenario = { first, loop, searches: searched.length };
`);
    expect(scenario.first.systemMessage).toContain("Prompt memory about libSQL storage");
    expect(scenario.loop).toEqual([{}, {}, {}]);
    expect(scenario.searches).toBe(1);
  });

  it("searches again for a new prompt, and again when the old prompt comes back", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`${RETRIEVE_SETUP}
rowsFor["Second question"] = [{ id: "mem_two", similarity: 0.9, memory: "Second memory about parsing" }];
const a = await ask(PROMPT);
const b = await ask("Second question");
const c = await ask(PROMPT);
scenario = { a, b, c, searches: searched.length };
`);
    expect(scenario.b.systemMessage).toContain("Second memory about parsing");
    expect(scenario.c.systemMessage).toContain("Prompt memory about libSQL storage");
    expect(scenario.searches).toBe(3);
  });

  it("answers {} when nothing matches and openingContext is off", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`${RETRIEVE_SETUP}
scenario = await ask("Nothing matches this");
`);
    expect(scenario).toEqual({});
  });

  it("adds the opening section after the prompt's section on the first turn only", async () => {
    const scenario = await createHarness(OPENING_ON).run(`${RETRIEVE_SETUP}
rowsFor["Second question"] = [{ id: "mem_prompt", similarity: 0.9, memory: "Prompt memory about libSQL storage" }];
scenario = { first: (await ask(PROMPT)).systemMessage, second: (await ask("Second question")).systemMessage };
`);
    const { first, second } = scenario;
    expect(first.split("<omms-retrieval>")).toHaveLength(3);
    const at = first.indexOf(`<omms-retrieval>\n${OPEN_MARKER}<memory_context>`);
    expect(at).toBeGreaterThan(0);
    expect(first.slice(0, at)).toContain("Prompt memory about libSQL storage");
    expect(first.slice(0, at)).not.toContain("Opening memory");
    expect(first.slice(at)).toContain("Opening memory about conventions");
    expect(second.split("<omms-retrieval>")).toHaveLength(2);
    expect(second).not.toContain("omms:opening");
    expect(second).toContain("Prompt memory about libSQL storage");
  });

  it("gives each conversation its own first turn", async () => {
    const scenario = await createHarness(OPENING_ON).run(`${RETRIEVE_SETUP}
const one = await ask(PROMPT, { session_id: "conv-1" });
const two = await ask(PROMPT, { session_id: "conv-2" });
scenario = { one: one.systemMessage, two: two.systemMessage };
`);
    expect(scenario.one).toContain(OPEN_MARKER);
    expect(scenario.two).toContain(OPEN_MARKER);
  });

  it("removes <private> text from the query and answers {} for a fully private prompt", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`${RETRIEVE_SETUP}
rowsFor["How do we store [REDACTED] memories?"] = rowsFor[PROMPT];
const mixed = await ask("How do we store <private>secret-token-9</private> memories?");
const hidden = await ask("<private>secret question</private>");
scenario = { mixed, hidden, searched };
`);
    expect(scenario.hidden).toEqual({});
    expect(scenario.searched).toHaveLength(1);
    expect(scenario.searched[0]).not.toContain("secret-token-9");
    expect(scenario.searched[0]).toContain("How do we store");
    expect(scenario.mixed.userMarkdown).not.toContain("secret-token-9");
    expect(scenario.mixed.userMarkdown).toContain("[REDACTED]");
  });

  it("asks the agent once per conversation to tell the user that capture needs the external API", async () => {
    const scenario = await createHarness({ ...NO_FIRST_RUN }).run(`${RETRIEVE_SETUP}
const first = await ask("Nothing matches this");
const second = await ask("Another question");
const withMemory = await ask(PROMPT);
const otherConversation = await ask("Nothing matches this", { session_id: "conv-2" });
scenario = { first, second, withMemory, otherConversation };
`);
    const line = scenario.first.systemMessage as string;
    expect(line).toContain("capture is off");
    expect(line).toContain("tell the user");
    expect(line).toContain("http://127.0.0.1:4747/settings#settings-section-external-api");
    expect(scenario.second).toEqual({});
    expect(scenario.withMemory.systemMessage).not.toContain("capture is off");
    expect(scenario.withMemory.systemMessage).toContain("Prompt memory about libSQL storage");
    expect(scenario.otherConversation.systemMessage).toContain("capture is off");
  });

  it("keeps the closing retrieval tag when the setup line and the section share one message", async () => {
    const scenario = await createHarness({ ...NO_FIRST_RUN }).run(`${RETRIEVE_SETUP}
scenario = (await ask(PROMPT)).systemMessage;
`);
    expect(scenario.startsWith("OMMS asks you to tell the user")).toBe(true);
    expect(scenario.endsWith("</omms-retrieval>")).toBe(true);
  });

  it("adds no setup line when the external API is ready or capture is off on purpose", async () => {
    const ready = await createHarness({ ...EXTERNAL_API }).run(`${RETRIEVE_SETUP}
scenario = await ask("Nothing matches this");
`);
    const off = await createHarness({ ...NO_FIRST_RUN, autoCaptureEnabled: false }).run(
      `${RETRIEVE_SETUP}
scenario = await ask("Nothing matches this");
`
    );
    expect(ready).toEqual({});
    expect(off).toEqual({});
  });

  // A web app restart empties the in-memory state. The transcript path the hook sends lets the
  // web app tell a first turn from a later one (design decision 2).
  describe("after a web app restart", () => {
    const TRANSCRIPT_SETUP = `${RETRIEVE_SETUP}
const askAt = (file, prompt = PROMPT, id = conv) =>
  ask(prompt, { session_id: id, transcript_path: file });
// A transcript that holds one user turn, like the first model call of a conversation.
const oneTurn = (id) => {
  const file = emptyTranscript("antigravity-cli", id);
  turn(file, PROMPT, null);
  return file;
};
`;

    it("adds no opening section to a later turn: the transcript holds two user turns", async () => {
      const scenario = await createHarness(OPENING_ON).run(`${TRANSCRIPT_SETUP}
api.resetAntigravityRetrieveState();
scenario = await askAt(transcript);
`);
      expect(scenario.systemMessage).toContain("Prompt memory about libSQL storage");
      expect(scenario.systemMessage).not.toContain("omms:opening");
      expect(scenario.systemMessage.split("<omms-retrieval>")).toHaveLength(2);
    });

    it("still adds the opening section when the transcript holds one user turn, or no file", async () => {
      const scenario = await createHarness(OPENING_ON).run(`${TRANSCRIPT_SETUP}
const one = oneTurn("c-one");
const missing = join(logsDir("antigravity-cli", "c-none"), "transcript_full.jsonl");
const unreadable = join(logsDir("antigravity-cli", "c-dir"), "transcript_full.jsonl");
mkdirSync(unreadable);
scenario = {
  one: (await askAt(one, PROMPT, "c-one")).systemMessage,
  missing: (await askAt(missing, PROMPT, "c-none")).systemMessage,
  unreadable: (await askAt(unreadable, PROMPT, "c-dir")).systemMessage,
};
`);
      for (const text of Object.values(scenario) as string[]) expect(text).toContain(OPEN_MARKER);
    });

    it("keeps the in-memory state as the fast path and does not read the file again", async () => {
      const scenario = await createHarness(OPENING_ON).run(`${TRANSCRIPT_SETUP}
rowsFor["Second question"] = [{ id: "mem_prompt", similarity: 0.9, memory: "Prompt memory about libSQL storage" }];
const file = oneTurn("c-fast");
const first = await askAt(file, PROMPT, "c-fast");
const second = await askAt(file, "Second question", "c-fast");
scenario = { first: first.systemMessage, second: second.systemMessage };
`);
      expect(scenario.first).toContain(OPEN_MARKER);
      expect(scenario.second).not.toContain("omms:opening");
    });

    it("never reads a path that fails the capture path rule, and falls back to the in-memory state", async () => {
      const scenario = await createHarness(OPENING_ON).run(`${TRANSCRIPT_SETUP}
// A decoy with two user turns. If it were read, the opening section would be left out.
const decoy = join(HOME, "decoy", "transcript_full.jsonl");
mkdirSync(join(HOME, "decoy"), { recursive: true });
copyFileSync(join(FIXTURES, "transcript_full.jsonl"), decoy);
install("antigravity-cli", "c-other");
const outside = join(HOME, "outside");
mkdirSync(join(outside, ".system_generated", "logs"), { recursive: true });
copyFileSync(join(FIXTURES, "transcript_full.jsonl"), join(outside, ".system_generated", "logs", "transcript_full.jsonl"));
mkdirSync(join(geminiRoot, "antigravity-cli", "brain"), { recursive: true });
symlinkSync(outside, join(geminiRoot, "antigravity-cli", "brain", "c-link"));
const paths = {
  decoy,
  passwd: "/etc/passwd",
  relative: "brain/c1/transcript_full.jsonl",
  otherConversation: join(logsDir("antigravity-cli", "c-other"), "transcript_full.jsonl"),
  unknownApp: join(geminiRoot, "antigravity-evil", "brain", "c-x", ".system_generated", "logs", "transcript_full.jsonl"),
  symlink: join(geminiRoot, "antigravity-cli", "brain", "c-link", ".system_generated", "logs", "transcript_full.jsonl"),
  notAString: 42,
};
const answers = {};
for (const [name, path] of Object.entries(paths)) {
  api.resetAntigravityRetrieveState();
  const id = name === "otherConversation" ? "c1" : name === "symlink" ? "c-link" : "c-x";
  answers[name] = (await askAt(path, PROMPT, id)).systemMessage;
}
scenario = answers;
`);
      for (const [name, text] of Object.entries(scenario) as [string, string][]) {
        expect([name, text.includes(OPEN_MARKER)]).toEqual([name, true]);
      }
    });

    it("does not repeat the setup line that the transcript already holds", async () => {
      const scenario = await createHarness({ ...NO_FIRST_RUN }).run(`${TRANSCRIPT_SETUP}
const injected = (await ask("Nothing matches this", { session_id: "c-source" })).systemMessage;
const file = emptyTranscript("antigravity-cli", "c-setup");
turn(file, "First question", "First answer");
appendFileSync(file, step("SYSTEM_MESSAGE", { source: "SYSTEM", content: injected }));
turn(file, "Nothing matches this", null);
api.resetAntigravityRetrieveState();
const afterRestart = await askAt(file, "Nothing matches this", "c-setup");
const next = await askAt(file, "Another question", "c-setup");
// A transcript with a system message that is not the setup line gets the line.
const plain = emptyTranscript("antigravity-cli", "c-plain");
turn(plain, "First question", "First answer");
appendFileSync(plain, step("SYSTEM_MESSAGE", { source: "SYSTEM", content: "Some other system message" }));
turn(plain, "Nothing matches this", null);
const control = await askAt(plain, "Nothing matches this", "c-plain");
scenario = { injected, afterRestart, next, control };
`);
      expect(scenario.injected).toContain("capture is off");
      expect(scenario.afterRestart).toEqual({});
      expect(scenario.next).toEqual({});
      expect(scenario.control.systemMessage).toContain("capture is off");
    });

    it("adds the setup line once when the transcript has none", async () => {
      const scenario = await createHarness({ ...NO_FIRST_RUN }).run(`${TRANSCRIPT_SETUP}
const first = await askAt(transcript, "Nothing matches this");
const second = await askAt(transcript, "Another question");
scenario = { first, second };
`);
      expect(scenario.first.systemMessage).toContain("capture is off");
      expect(scenario.second).toEqual({});
    });
  });

  it("forgets the oldest conversation after 500", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`${RETRIEVE_SETUP}
await ask(PROMPT, { session_id: "old" });
for (let i = 0; i < 500; i++) await ask(PROMPT, { session_id: "other-" + i });
const searchesBefore = searched.length;
const again = await ask(PROMPT, { session_id: "old" });
const newest = await ask(PROMPT, { session_id: "other-499" });
scenario = { again, newest, extra: searched.length - searchesBefore };
`);
    expect(scenario.again.systemMessage).toContain("Prompt memory about libSQL storage");
    expect(scenario.newest).toEqual({});
    expect(scenario.extra).toBe(1);
  }, 180_000);

  it("adds no memories at session-start, and starts the backfill once", async () => {
    const scenario = await createHarness({ ...EXTERNAL_API, openingContext: true })
      .run(`${RETRIEVE_SETUP}
let started = 0;
const start = () => api.handleAntigravityRetrieve(
  { event: "session-start", session_id: "conv-r", cwd: projectDir },
  { startBackfill: async () => { started++; } });
scenario = { first: await start(), second: await start(), started, searches: searched.length };
`);
    expect(scenario.first).toEqual({});
    expect(scenario.second).toEqual({});
    expect(scenario.started).toBe(1);
    expect(scenario.searches).toBe(0);
  });

  it("starts a retry pass at session-start, not at pre-invocation", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`${RETRIEVE_SETUP}
const { registerCaptureRetryDrain } = await import(${JSON.stringify(moduleUrl("src/services/capture-retry-drain.js"))});
let passes = 0;
registerCaptureRetryDrain("antigravity", async () => { passes++; return { retried: 0 }; });
await ask(PROMPT);
const afterPrompt = passes;
await api.handleAntigravityRetrieve({ event: "session-start", session_id: "conv-r", cwd: projectDir });
scenario = { afterPrompt, afterStart: passes };
`);
    expect(scenario).toEqual({ afterPrompt: 0, afterStart: 1 });
  });

  it("does not start the backfill when autoBackfill is off", async () => {
    const scenario = await createHarness({ ...EXTERNAL_API, autoBackfill: false }).run(`
let started = 0;
await api.handleAntigravityRetrieve(
  { event: "session-start", session_id: "c", cwd: projectDir },
  { startBackfill: async () => { started++; } });
scenario = started;
`);
    expect(scenario).toBe(0);
  });

  it("rejects a request with a bad event, no conversation id or a relative folder", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`
const status = async (body) => { try { await api.handleAntigravityRetrieve(body); return 200; } catch (e) { return e.status; } };
scenario = [
  await status({ event: "stop", session_id: "c", cwd: projectDir }),
  await status({ event: "pre-invocation", cwd: projectDir }),
  await status({ event: "pre-invocation", session_id: "c", cwd: "relative/dir" }),
  await status(null),
];
`);
    expect(scenario).toEqual([400, 400, 400, 400]);
  });
});

describe("Antigravity visibleRecall userMarkdown", () => {
  it("returns userMarkdown with mode=search alongside systemMessage on pre-invocation", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`${RETRIEVE_SETUP}
scenario = await ask(PROMPT);
`);
    expect(scenario.systemMessage).toContain("Prompt memory about libSQL storage");
    expect(scenario.systemMessage).not.toContain("● **memory**");
    expect(scenario.userMarkdown).toBe(
      '● **memory** `[mode=search, query="How do we store memories?", limit=1]`\n\n1. 90% `mem_prompt` Prompt memory about libSQL storage'
    );
  });

  it("renders search and opening sections in order on the first turn when openingContext is on", async () => {
    const scenario = await createHarness(OPENING_ON).run(`${RETRIEVE_SETUP}
rowsFor["Second question"] = [{ id: "mem_prompt", similarity: 0.9, memory: "Prompt memory about libSQL storage" }];
scenario = {
  first: await ask(PROMPT),
  second: await ask("Second question"),
};
`);
    const firstMd = scenario.first.userMarkdown as string;
    const searchPos = firstMd.indexOf('[mode=search, query="How do we store memories?", limit=1]');
    const openingPos = firstMd.indexOf('[mode=opening, query="project setup", limit=1]');
    expect(searchPos).toBeGreaterThanOrEqual(0);
    expect(openingPos).toBeGreaterThan(searchPos);
    expect(firstMd).toContain("1. 90% `mem_prompt` Prompt memory about libSQL storage");
    expect(firstMd).toContain("1. 70% `mem_open` Opening memory about conventions");

    const secondMd = scenario.second.userMarkdown as string;
    expect(secondMd).toContain('[mode=search, query="Second question", limit=1]');
    expect(secondMd).not.toContain("mode=opening");
  });

  it("omits userMarkdown when visibleRecall is false globally or per project, and ignores project true under global false", async () => {
    const code = `${RETRIEVE_SETUP}
scenario = await ask(PROMPT);
`;
    const globalOff = await createHarness({ ...EXTERNAL_API, visibleRecall: false }).run(code);
    expect(globalOff.systemMessage).toContain("Prompt memory about libSQL storage");
    expect(globalOff.userMarkdown).toBeUndefined();

    const projectOffHarness = createHarness(EXTERNAL_API);
    writeProjectConfig(projectOffHarness.projectDir, { visibleRecall: false });
    const projectOff = await projectOffHarness.run(code);
    expect(projectOff.systemMessage).toContain("Prompt memory about libSQL storage");
    expect(projectOff.userMarkdown).toBeUndefined();

    const overrideHarness = createHarness({ ...EXTERNAL_API, visibleRecall: false });
    writeProjectConfig(overrideHarness.projectDir, { visibleRecall: true });
    const override = await overrideHarness.run(code);
    expect(override.systemMessage).toContain("Prompt memory about libSQL storage");
    expect(override.userMarkdown).toBeUndefined();
  });

  it("omits userMarkdown when only profile context is returned with no memories", async () => {
    const scenario = await createHarness({ ...EXTERNAL_API, injectProfile: true })
      .run(`${RETRIEVE_SETUP}
const { userProfileManager } = await import(${JSON.stringify(moduleUrl("src/services/user-profile/user-profile-manager.js"))});
await userProfileManager.createProfile("dev@example.com", "Dev", "dev", "dev@example.com", {
  preferences: [{ category: "Style", description: "Prefers concise replies", confidence: 0.9, frequency: 3, evidence: ["e"], lastSeen: Date.now() }],
  patterns: [],
  workflows: [],
}, 3);
rowsFor[PROMPT] = [{ id: "mem_empty", similarity: 0.9, memory: "" }];
scenario = await ask(PROMPT);
`);
    expect(scenario.systemMessage).toContain("<user_profile>");
    expect(scenario.systemMessage).toContain("Prefers concise replies");
    expect(scenario.userMarkdown).toBeUndefined();
  });
});

describe("Antigravity compaction restore", () => {
  const COMPACT_SETUP = `
const tag = getTags(projectDir).project.tag;
await memoryClient.addMemory("## Request\\nAntigravity session memory one\\n\\n## Outcome\\nDone", tag, { sessionID: conv, host: "antigravity" });
await memoryClient.addMemory("## Request\\nAntigravity session memory two\\n\\n## Outcome\\nDone", tag, { sessionID: conv, host: "antigravity" });
await memoryClient.addMemory("OpenCode memory sharing conversation id", tag, { sessionID: conv, host: "opencode" });
const searched = [];
memoryClient.searchMemories = async (query) => {
  searched.push(query);
  return {
    success: true,
    results: [{ id: "mem_search", similarity: 0.85, memory: "Search match for prompt" }],
  };
};
const file = emptyTranscript("antigravity-cli", conv);
turn(file, "First question", "First answer");
const askFile = (prompt) => api.handleAntigravityRetrieve({
  event: "pre-invocation", session_id: conv, cwd: projectDir, prompt, transcript_path: file,
});
`;

  it("restores host=antigravity memories once per CHECKPOINT with mode=restore in userMarkdown", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`${COMPACT_SETUP}
const beforeCompact = await askFile("First question");
appendFileSync(file, step("CHECKPOINT", { content: "Compacted" }));
const afterCompact1 = await askFile("After compact 1");
const afterCompact2 = await askFile("After compact 2");
appendFileSync(file, step("CHECKPOINT", { content: "Compacted again" }));
const afterSecondCompact = await askFile("After second compact");
scenario = { beforeCompact, afterCompact1, afterCompact2, afterSecondCompact };
`);
    expect(scenario.beforeCompact.systemMessage).not.toContain("Restored Session Memory");
    expect(scenario.beforeCompact.userMarkdown).not.toContain("mode=restore");

    const msg1 = scenario.afterCompact1.systemMessage as string;
    const restoreIdx = msg1.indexOf("## Restored Session Memory");
    const searchIdx = msg1.indexOf("<memory_context>");
    expect(restoreIdx).toBeGreaterThan(0);
    expect(searchIdx).toBeGreaterThan(restoreIdx);
    expect(msg1).toContain("Antigravity session memory one");
    expect(msg1).toContain("Antigravity session memory two");
    expect(msg1).not.toContain("OpenCode memory sharing conversation id");

    const md1 = scenario.afterCompact1.userMarkdown as string;
    const mdRestoreIdx = md1.indexOf("`[mode=restore, limit=2]`");
    const mdSearchIdx = md1.indexOf('`[mode=search, query="After compact 1", limit=1]`');
    expect(mdRestoreIdx).toBeGreaterThan(0);
    expect(mdSearchIdx).toBeGreaterThan(mdRestoreIdx);
    expect(md1).toContain("Antigravity session memory one");
    expect(md1).toContain("Antigravity session memory two");

    expect(scenario.afterCompact2.systemMessage).not.toContain("Restored Session Memory");
    expect(scenario.afterCompact2.userMarkdown).not.toContain("mode=restore");
    expect(scenario.afterSecondCompact.systemMessage).toContain("## Restored Session Memory");
    expect(scenario.afterSecondCompact.userMarkdown).toContain("`[mode=restore, limit=2]`");
  });

  it("skips restore when the transcript already holds a newer Restored Session Memory system message", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`${COMPACT_SETUP}
appendFileSync(file, step("CHECKPOINT", { content: "Compacted" }));
appendFileSync(file, step("SYSTEM_MESSAGE", { source: "SYSTEM", content: "## Restored Session Memory\\nAlready restored" }));
api.resetAntigravityRetrieveState();
scenario = await askFile("After restart");
`);
    expect(scenario.systemMessage).not.toContain("Restored Session Memory");
    expect(scenario.userMarkdown).not.toContain("mode=restore");
  });

  it("skips restore when compaction.enabled is false", async () => {
    const scenario = await createHarness({ ...EXTERNAL_API, compaction: { enabled: false } })
      .run(`${COMPACT_SETUP}
appendFileSync(file, step("CHECKPOINT", { content: "Compacted" }));
scenario = await askFile("After compact with disabled compaction");
`);
    expect(scenario.systemMessage).not.toContain("Restored Session Memory");
    expect(scenario.userMarkdown).not.toContain("mode=restore");
  });

  it("retries compaction restore on the next prompt after searchMemoriesBySessionID fails or throws", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`${COMPACT_SETUP}
appendFileSync(file, step("CHECKPOINT", { content: "Compacted" }));
const realSearch = memoryClient.searchMemoriesBySessionID.bind(memoryClient);
let callCount = 0;
memoryClient.searchMemoriesBySessionID = async (...args) => {
  callCount++;
  if (callCount === 1) throw new Error("transient lookup failure");
  if (callCount === 2) return { success: false, results: [] };
  return realSearch(...args);
};
try {
  const failedThrow = await askFile("Retry after throw");
  const failedFlag = await askFile("Retry after success false");
  const recovered = await askFile("Retry succeeds");
  scenario = { failedThrow, failedFlag, recovered };
} finally {
  memoryClient.searchMemoriesBySessionID = realSearch;
}
`);
    expect(scenario.failedThrow.systemMessage ?? "").not.toContain("Restored Session Memory");
    expect(scenario.failedFlag.systemMessage ?? "").not.toContain("Restored Session Memory");
    expect(scenario.recovered.systemMessage).toContain("## Restored Session Memory");
    expect(scenario.recovered.systemMessage).toContain("Antigravity session memory one");
    expect(scenario.recovered.userMarkdown).toContain("`[mode=restore, limit=2]`");
  });

  it("restores pending CHECKPOINT even when the prompt text matches the previous answered prompt", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`${COMPACT_SETUP}
const firstContinue = await askFile("continue");
appendFileSync(file, step("CHECKPOINT", { content: "Compacted" }));

const realSearch = memoryClient.searchMemoriesBySessionID.bind(memoryClient);
let attempts = 0;
memoryClient.searchMemoriesBySessionID = async (...args) => {
  attempts++;
  if (attempts === 1) return { success: false, results: [] };
  return realSearch(...args);
};

try {
  const failedContinue = await askFile("continue");
  const restoredContinue = await askFile("continue");
  const repeatAfterRestore = await askFile("continue");
  scenario = { firstContinue, failedContinue, restoredContinue, repeatAfterRestore };
} finally {
  memoryClient.searchMemoriesBySessionID = realSearch;
}
`);
    expect(scenario.firstContinue.systemMessage).not.toContain("Restored Session Memory");
    expect(scenario.failedContinue.systemMessage ?? "").not.toContain("Restored Session Memory");
    expect(scenario.restoredContinue.systemMessage).toContain("## Restored Session Memory");
    expect(scenario.restoredContinue.systemMessage).toContain("Antigravity session memory one");
    expect(scenario.restoredContinue.userMarkdown).toContain("`[mode=restore, limit=2]`");
    expect(scenario.repeatAfterRestore).toEqual({});
  });
});

describe("Antigravity notices and confirm", () => {
  const SERVER = `
const { WebServer } = await import(${JSON.stringify(moduleUrl("src/services/web-server.js"))});
const { getOrCreateAuthToken } = await import(${JSON.stringify(moduleUrl("src/services/auth-token.js"))});
const token = getOrCreateAuthToken();
const server = new WebServer({ enabled: true, host: "127.0.0.1", port: 4747, directory: projectDir });
const send = (method, path, body, headers = {}) => server.handleRequest(new Request("http://127.0.0.1:4747" + path, {
  method, headers: { "content-type": "application/json", ...headers },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
const authed = { "x-omms-token": token };
const record = () => { try { return JSON.parse(readFileSync(join(config.CONFIG.storagePath, "first-run-notices.json"), "utf8")); } catch { return null; } };
`;

  it("delivers first-run and capture-setup notices on session-start with notices: true until confirmed", async () => {
    const scenario = await createHarness({}).run(`${SERVER}
const start = (extra = {}) => api.handleAntigravityRetrieve({ event: "session-start", session_id: "s-1", cwd: projectDir, ...extra });
const legacy = await start();
const recordAfterLegacy = record();
const first = await start({ notices: true });
const recordBeforeConfirm = record();
const unconfirmed = await start({ notices: true });
const deniedConfirm = await send("POST", "/api/antigravity/notices/confirm", { keys: first.noticeKeys });
const stillUnconfirmed = await start({ notices: true });
const confirmed = await send("POST", "/api/antigravity/notices/confirm", { keys: first.noticeKeys }, authed);
const confirmedJson = await confirmed.json();
const afterConfirm = await start({ notices: true });
scenario = {
  legacy, recordAfterLegacy, first, recordBeforeConfirm, unconfirmed,
  deniedStatus: deniedConfirm.status, stillUnconfirmed,
  confirmedStatus: confirmed.status, confirmedJson, afterConfirm,
  record: record(),
};
`);
    expect(scenario.legacy).toEqual({});
    expect(scenario.recordAfterLegacy).toBeNull();
    expect(scenario.first.noticeKeys).toEqual(["antigravity", "antigravity-capture-setup"]);
    expect(scenario.first.userNotice).toContain("OMMS does these things on its own:");
    expect(scenario.first.userNotice).toContain("capture is off");
    expect(scenario.first.userNotice).not.toContain("Login item");
    expect(scenario.recordBeforeConfirm).toBeNull();
    expect(scenario.unconfirmed).toEqual(scenario.first);
    expect(scenario.deniedStatus).toBe(401);
    expect(scenario.stillUnconfirmed).toEqual(scenario.first);
    expect(scenario.confirmedStatus).toBe(200);
    expect(scenario.confirmedJson).toEqual({ ok: true });
    expect(scenario.afterConfirm).toEqual({});
    expect(scenario.record).toEqual({ antigravity: true, "antigravity-capture-setup": true });
  });

  it("appends config problems to userNotice on session-start when notices: true", async () => {
    const scenario = await createHarness({
      ...EXTERNAL_API,
      ...NO_FIRST_RUN,
      autoCleanupRetentionDays: 0,
    }).run(`
const asked = await api.handleAntigravityRetrieve({ event: "session-start", session_id: "s-1", cwd: projectDir, notices: true });
const legacy = await api.handleAntigravityRetrieve({ event: "session-start", session_id: "s-1", cwd: projectDir });
scenario = { asked, legacy };
`);
    expect(scenario.asked.userNotice).toContain("autoCleanupRetentionDays");
    expect(scenario.asked.userNotice).toContain("omms.jsonc");
    expect(scenario.asked.noticeKeys).toBeUndefined();
    expect(scenario.legacy).toEqual({});
  });

  it("clears capture-setup when ready and re-shows it if settings are lost, while claiming nothing when capture is off", async () => {
    const offScenario = await createHarness({ ...NO_FIRST_RUN, autoCaptureEnabled: false })
      .run(`${SERVER}
const reply = await api.handleAntigravityRetrieve({ event: "session-start", session_id: "s-1", cwd: projectDir, notices: true });
scenario = { reply, record: record() };
`);
    expect(offScenario).toEqual({ reply: {}, record: null });

    const scenario = await createHarness({ ...NO_FIRST_RUN }).run(`${SERVER}
const first = await api.handleAntigravityRetrieve({ event: "session-start", session_id: "s-1", cwd: projectDir, notices: true });
api.handleAntigravityNoticesShown({ keys: first.noticeKeys });
Object.assign(config.CONFIG, ${JSON.stringify(EXTERNAL_API)});
const ready = await api.handleAntigravityRetrieve({ event: "session-start", session_id: "s-1", cwd: projectDir, notices: true });
const recordWhenReady = record();
config.CONFIG.memoryApiKey = "";
const lost = await api.handleAntigravityRetrieve({ event: "session-start", session_id: "s-1", cwd: projectDir, notices: true });
scenario = { first, ready, recordWhenReady, lost };
`);
    expect(scenario.first.noticeKeys).toEqual(["antigravity-capture-setup"]);
    expect(scenario.ready).toEqual({});
    expect(scenario.recordWhenReady["antigravity-capture-setup"]).toBeUndefined();
    expect(scenario.lost.userNotice).toContain("capture is off");
    expect(scenario.lost.noticeKeys).toEqual(["antigravity-capture-setup"]);
  });

  it("queues a profile notice from learnAntigravityProfile and delivers it on pre-invocation until confirmed", async () => {
    const scenario = await createHarness({
      ...EXTERNAL_API,
      ...NO_FIRST_RUN,
      showUserProfileToasts: true,
      userProfileAnalysisInterval: 2,
    }).run(`${RETRIEVE_SETUP}
const profileModel = {
  provider: "stub",
  modelId: "stub",
  async complete() {
    return JSON.stringify({ preferences: [], patterns: [], workflows: [] });
  },
};
await capture({}, { profileModel: () => profileModel });
turn(transcript, "Prompt two for the profile", "Reply");
await capture({}, { profileModel: () => profileModel });
const legacyBefore = await ask("Nothing matches", { notices: false });
const withNotice = await ask("Another prompt", { notices: true });
const unconfirmed = await ask("Third prompt", { notices: true });
api.handleAntigravityNoticesShown({ keys: ["antigravity-profile-updated#0"] });
const afterStaleKey = await ask("Third prompt b", { notices: true });
api.handleAntigravityNoticesShown({ keys: withNotice.noticeKeys });
const afterConfirm = await ask("Fourth prompt", { notices: true });
scenario = { legacyBefore, withNotice, unconfirmed, afterStaleKey, afterConfirm };
`);
    expect(scenario.legacyBefore).toEqual({});
    expect(scenario.withNotice.userNotice).toBe(
      "OMMS: User profile updated. Analysed 2 prompts and updated your profile"
    );
    expect(scenario.withNotice.noticeKeys).toEqual(["antigravity-profile-updated#1"]);
    expect(scenario.withNotice.systemMessage).toBeUndefined();
    expect(scenario.unconfirmed.userNotice).toBe(scenario.withNotice.userNotice);
    expect(scenario.afterStaleKey.userNotice).toBe(scenario.withNotice.userNotice);
    expect(scenario.afterConfirm).toEqual({});
  });

  it("preserves legacy SETUP_LINE_LEAD without notices: true and claims nothing", async () => {
    const scenario = await createHarness({ ...NO_FIRST_RUN }).run(`${SERVER}
const withNotices = await api.handleAntigravityRetrieve({ event: "pre-invocation", session_id: "s-notices", cwd: projectDir, prompt: "hello", notices: true });
const first = await api.handleAntigravityRetrieve({ event: "pre-invocation", session_id: "s-legacy", cwd: projectDir, prompt: "hello" });
const second = await api.handleAntigravityRetrieve({ event: "pre-invocation", session_id: "s-legacy", cwd: projectDir, prompt: "another" });
scenario = { withNotices, first, second, record: record() };
`);
    expect(scenario.withNotices).toEqual({});
    expect(scenario.first.systemMessage).toContain(
      "OMMS asks you to tell the user this once, in your own words:"
    );
    expect(scenario.first.userNotice).toBeUndefined();
    expect(scenario.first.noticeKeys).toBeUndefined();
    expect(scenario.second).toEqual({});
    expect(scenario.record).toBeNull();
  });
});

describe("Antigravity subagent-start", () => {
  it("returns rows-off systemMessage with no opening section, userMarkdown, or notices", async () => {
    const scenario = await createHarness({
      ...OPENING_ON,
      ...NO_FIRST_RUN,
      showUserProfileToasts: true,
      userProfileAnalysisInterval: 2,
    }).run(`${RETRIEVE_SETUP}
const profileModel = {
  provider: "stub",
  modelId: "stub",
  async complete() {
    return JSON.stringify({ preferences: [], patterns: [], workflows: [] });
  },
};
await capture({}, { profileModel: () => profileModel });
turn(transcript, "Prompt two for the profile", "Reply");
await capture({}, { profileModel: () => profileModel });
scenario = await api.handleAntigravityRetrieve({
  event: "subagent-start", session_id: "conv-sub", cwd: projectDir, prompt: PROMPT, notices: true,
});
`);
    expect(Object.keys(scenario)).toEqual(["systemMessage"]);
    expect(
      scenario.systemMessage.startsWith("<omms-retrieval>\n<!--omms:rows-off-->\n<memory_context>")
    ).toBe(true);
    expect(scenario.systemMessage).toContain("Prompt memory about libSQL storage");
    expect(scenario.systemMessage).not.toContain("omms:opening");
    expect(scenario.systemMessage).not.toContain("Opening memory");
    expect(scenario.userMarkdown).toBeUndefined();
    expect(scenario.userNotice).toBeUndefined();
    expect(scenario.noticeKeys).toBeUndefined();
  });

  it("returns {} when subagentMemory is false globally or per project, or chatMessage.enabled is false", async () => {
    const code = `${RETRIEVE_SETUP}
const reply = await api.handleAntigravityRetrieve({
  event: "subagent-start", session_id: "conv-sub", cwd: projectDir, prompt: PROMPT,
});
scenario = { reply, searched };
`;
    expect(await createHarness({ ...EXTERNAL_API, subagentMemory: false }).run(code)).toEqual({
      reply: {},
      searched: [],
    });
    const projectOff = createHarness(EXTERNAL_API);
    writeProjectConfig(projectOff.projectDir, { subagentMemory: false });
    expect(await projectOff.run(code)).toEqual({ reply: {}, searched: [] });

    expect(
      await createHarness({ ...EXTERNAL_API, chatMessage: { enabled: false } }).run(code)
    ).toEqual({ reply: {}, searched: [] });
  });

  it("skips empty or fully private prompts and strips <private> text before searching", async () => {
    const scenario = await createHarness(EXTERNAL_API).run(`${RETRIEVE_SETUP}
const empty = await api.handleAntigravityRetrieve({
  event: "subagent-start", session_id: "conv-sub", cwd: projectDir, prompt: "   ",
});
const hidden = await api.handleAntigravityRetrieve({
  event: "subagent-start", session_id: "conv-sub", cwd: projectDir, prompt: "<private>secret task</private>",
});
rowsFor["How do we store [REDACTED] memories?"] = rowsFor[PROMPT];
const mixed = await api.handleAntigravityRetrieve({
  event: "subagent-start", session_id: "conv-sub", cwd: projectDir, prompt: "How do we store <private>secret-9</private> memories?",
});
scenario = { empty, hidden, mixed, searched };
`);
    expect(scenario.empty).toEqual({});
    expect(scenario.hidden).toEqual({});
    expect(scenario.mixed.systemMessage).toContain("Prompt memory about libSQL storage");
    expect(scenario.searched).toEqual(["How do we store [REDACTED] memories?"]);
  });
});

describe("Antigravity capture", () => {
  it("captures only the last turn without a cursor, with host and source entry ids", async () => {
    const scenario = await createHarness().run(`
const reply = await capture();
scenario = { reply, calls, rows: await stored(), cursor: await readAntigravityCaptureCursor(conv, config.CONFIG) };
`);
    expect(scenario.reply).toEqual({ queued: true });
    expect(scenario.calls.map((c: any) => c.userPrompt)).toEqual(["Now reply with the word ok."]);
    expect(scenario.rows).toHaveLength(1);
    const { metadata } = scenario.rows[0];
    expect(metadata.host).toBe("antigravity");
    expect(metadata.hostSessionId).toBe("c1");
    expect(metadata.sourceType).toBe("live-capture");
    expect(metadata.promptId).toBe("c1:8");
    expect(metadata.sourceEntryIds).toEqual(["c1:8", "c1:9"]);
    expect(scenario.cursor).toBe(8);
  });

  it("keeps only turn text and bounded tool inputs: no tool output, thinking or system steps", async () => {
    const scenario = await createHarness().run(`
const { writeAntigravityCaptureCursor } = await import(${JSON.stringify(moduleUrl("src/services/storage/antigravity-capture-cursors.js"))});
await writeAntigravityCaptureCursor(conv, -1, config.CONFIG);
await capture();
scenario = calls;
`);
    expect(scenario.map((c: any) => c.userPrompt)).toEqual([
      "List the folder, then show notes.txt.",
      "Now reply with the word ok.",
    ]);
    const first = scenario[0].context as string;
    expect(first).toContain("run_command");
    expect(first).toContain("ls -la");
    expect(first).toContain("The folder holds notes.txt");
    expect(JSON.stringify(scenario)).not.toContain("ADDITIONAL_METADATA");
    for (const leak of [
      "TOOL-OUTPUT-SHOULD-NOT-APPEAR",
      "THINKING-SHOULD-NOT-APPEAR",
      "SYSTEM-SHOULD-NOT-APPEAR",
      "CHECKPOINT-SHOULD-NOT-APPEAR",
    ]) {
      expect(JSON.stringify(scenario)).not.toContain(leak);
    }
  });

  it("saves nothing for a repeat Stop, and captures only the turns after the cursor", async () => {
    const scenario = await createHarness().run(`
await capture();
const afterFirst = calls.length;
await capture();
const afterRepeat = calls.length;
const index = turn(transcript, "A new question", "A new answer");
await capture();
await capture();
scenario = { afterFirst, afterRepeat, calls, rows: (await stored()).length, index,
  cursor: await readAntigravityCaptureCursor(conv, config.CONFIG) };
`);
    expect(scenario.afterFirst).toBe(1);
    expect(scenario.afterRepeat).toBe(1);
    expect(scenario.calls.map((c: any) => c.userPrompt)).toEqual([
      "Now reply with the word ok.",
      "A new question",
    ]);
    expect(scenario.rows).toBe(2);
    expect(scenario.cursor).toBe(scenario.index);
  });

  it("accepts a CLI, an App and an IDE transcript, and the short transcript file", async () => {
    const scenario = await createHarness().run(`
const paths = {
  "c-cli": install("antigravity-cli", "c-cli"),
  "c-app": install("antigravity", "c-app"),
  "c-ide": install("antigravity-ide", "c-ide"),
  "c-short": install("antigravity-cli", "c-short", "transcript.jsonl"),
};
const statuses = {};
for (const [id, path] of Object.entries(paths)) {
  statuses[id] = await statusOf({ session_id: id, cwd: projectDir, transcript_path: path });
}
scenario = { statuses, calls: calls.map((c) => c.userPrompt) };
`);
    expect(scenario.statuses).toEqual({ "c-cli": 202, "c-app": 202, "c-ide": 202, "c-short": 202 });
    // Each transcript was read: the three full files end on "ok", the short file on its one turn.
    expect(scenario.calls).toHaveLength(4);
    expect(scenario.calls.filter((p: string) => p === "Now reply with the word ok.")).toHaveLength(
      3
    );
  });

  it("decodes the tool inputs of the short transcript file", async () => {
    const scenario = await createHarness().run(`
const { writeAntigravityCaptureCursor } = await import(${JSON.stringify(moduleUrl("src/services/storage/antigravity-capture-cursors.js"))});
const short = install("antigravity-cli", "c-short", "transcript.jsonl");
await writeAntigravityCaptureCursor("c-short", -1, config.CONFIG);
await captureAt("c-short", short);
scenario = calls[0];
`);
    expect(scenario.userPrompt).toBe("List the folder, then show notes.txt.");
    expect(scenario.context).toContain("notes.txt");
    // An undecoded argument would keep its JSON quotes, shown as \" in the input.
    expect(scenario.context).not.toContain('\\"');
  });

  it("rejects /etc/passwd, a transcript outside the brain folder, and a wrong conversation id, without reading them", async () => {
    const scenario = await createHarness().run(`
const decoy = join(HOME, "decoy", "transcript_full.jsonl");
mkdirSync(join(HOME, "decoy"), { recursive: true });
copyFileSync(join(FIXTURES, "transcript_full.jsonl"), decoy);
install("antigravity-cli", "c2");
const base = { cwd: projectDir };
const statuses = {
  passwd: await statusOf({ ...base, session_id: conv, transcript_path: "/etc/passwd" }),
  decoy: await statusOf({ ...base, session_id: conv, transcript_path: decoy }),
  mismatch: await statusOf({ ...base, session_id: "c2", transcript_path: transcript }),
  unknownApp: await statusOf({ ...base, session_id: conv, transcript_path: join(geminiRoot, "antigravity-evil", "brain", conv, ".system_generated", "logs", "transcript_full.jsonl") }),
  otherApp: await statusOf({ ...base, session_id: conv, transcript_path: join(geminiRoot, "antigravity-other", "brain", conv, ".system_generated", "logs", "transcript_full.jsonl") }),
  wrongName: await statusOf({ ...base, session_id: conv, transcript_path: join(logsDir("antigravity-cli", conv), "notes.jsonl") }),
  wrongFolder: await statusOf({ ...base, session_id: conv, transcript_path: join(geminiRoot, "antigravity-cli", "brain", conv, "transcript_full.jsonl") }),
  badId: await statusOf({ ...base, session_id: "../c1", transcript_path: join(geminiRoot, "antigravity-cli", "brain", "..", "c1", ".system_generated", "logs", "transcript_full.jsonl") }),
  relative: await statusOf({ ...base, session_id: conv, transcript_path: "brain/c1/transcript_full.jsonl" }),
  missing: await statusOf({ ...base, session_id: conv }),
  noCwd: await statusOf({ session_id: conv, transcript_path: transcript }),
};
scenario = { statuses, calls: calls.length, reads: logs.filter((l) => /capture (skipped|finished|idle)/.test(l.message)).length };
`);
    for (const [name, status] of Object.entries(scenario.statuses)) {
      expect([name, status]).toEqual([name, 400]);
    }
    expect(scenario.calls).toBe(0);
    expect(scenario.reads).toBe(0);
  });

  // Windows runners cannot make symlinks without admin rights.
  it.skipIf(process.platform === "win32")(
    "refuses a symlink that leaves the brain folder",
    async () => {
      const scenario = await createHarness().run(`
// A brain folder that is a link to a folder outside Antigravity's data.
const outside = join(HOME, "outside");
mkdirSync(join(outside, ".system_generated", "logs"), { recursive: true });
copyFileSync(join(FIXTURES, "transcript_full.jsonl"), join(outside, ".system_generated", "logs", "transcript_full.jsonl"));
mkdirSync(join(geminiRoot, "antigravity-cli", "brain"), { recursive: true });
symlinkSync(outside, join(geminiRoot, "antigravity-cli", "brain", "c-link"));
const viaFolder = await statusOf({ session_id: "c-link", cwd: projectDir,
  transcript_path: join(geminiRoot, "antigravity-cli", "brain", "c-link", ".system_generated", "logs", "transcript_full.jsonl") });
// A transcript file that is a link to a file elsewhere.
const dir = logsDir("antigravity-cli", "c-file");
symlinkSync("/etc/passwd", join(dir, "transcript_full.jsonl"));
const viaFile = await statusOf({ session_id: "c-file", cwd: projectDir, transcript_path: join(dir, "transcript_full.jsonl") });
// A file link to a decoy that is itself named like a transcript, in another folder.
const decoyDir = join(HOME, "decoy2");
mkdirSync(decoyDir, { recursive: true });
copyFileSync(join(FIXTURES, "transcript_full.jsonl"), join(decoyDir, "transcript_full.jsonl"));
const dir2 = logsDir("antigravity-cli", "c-file2");
symlinkSync(join(decoyDir, "transcript_full.jsonl"), join(dir2, "transcript_full.jsonl"));
const viaNamedFile = await statusOf({ session_id: "c-file2", cwd: projectDir, transcript_path: join(dir2, "transcript_full.jsonl") });
scenario = { viaFolder, viaFile, viaNamedFile, calls: calls.length };
`);
      expect(scenario).toEqual({ viaFolder: 400, viaFile: 400, viaNamedFile: 400, calls: 0 });
    }
  );

  it("accepts a Gemini folder that is itself a symlink", async () => {
    const scenario = await createHarness().run(`
const real = join(HOME, "real-gemini");
const logs2 = join(real, "antigravity-cli", "brain", "c-sym", ".system_generated", "logs");
mkdirSync(logs2, { recursive: true });
copyFileSync(join(FIXTURES, "transcript_full.jsonl"), join(logs2, "transcript_full.jsonl"));
const linked = join(HOME, "linked-gemini");
symlinkSync(real, linked);
const status = (root, path) => {
  try { api.handleAntigravityCapture({ session_id: "c-sym", cwd: projectDir, transcript_path: path }, { captureProvider: () => provider, geminiRoot: root }); return 202; }
  catch (error) { return error.status; }
};
const file = join(logs2, "transcript_full.jsonl");
scenario = {
  rootIsLink: status(linked, file),
  pathThroughLink: status(real, join(linked, "antigravity-cli", "brain", "c-sym", ".system_generated", "logs", "transcript_full.jsonl")),
  outsideRoot: status(join(HOME, "elsewhere"), file),
};
await api.whenAntigravityCaptureIdle();
`);
    expect(scenario).toEqual({ rootIsLink: 202, pathThroughLink: 202, outsideRoot: 400 });
  });

  it("queues a retryable failure such as a model timeout, and moves the cursor on", async () => {
    const scenario = await createHarness().run(`
failWith = new Error("fetch failed");
await capture();
const queued = await countCaptureRetries(config.CONFIG);
failWith = null;
await capture();
scenario = { queued, calls: calls.length, cursor: await readAntigravityCaptureCursor(conv, config.CONFIG) };
`);
    expect(scenario.queued["antigravity"]).toBe(1);
    expect(scenario.calls).toBe(1);
    expect(scenario.cursor).toBe(8);
  });

  it("retries a queued turn through the drain once a later capture succeeds", async () => {
    const scenario = await createHarness().run(`
// The drain asks for the external capture model; hand it the stub provider.
mock.module(${JSON.stringify(moduleUrl("src/importer/model-selection.js"))}, () => ({
  selectImportModel: () => ({ capture: provider, profile: { provider: "stub", modelId: "stub", async complete() { throw new Error("profile model down"); } } }),
}));
const { makeCaptureRetriesDue } = await import(${JSON.stringify(moduleUrl("src/services/storage/capture-retry-queue.js"))});
api.startAntigravityWorker();
failWith = new Error("fetch failed");
await capture();
const queued = (await countCaptureRetries(config.CONFIG))["antigravity"];
failWith = null;
// A queued turn waits a minute; make it due now instead of sleeping.
await makeCaptureRetriesDue("antigravity", config.CONFIG);
turn(transcript, "A question after the outage", "An answer");
await capture();
// The drain runs in the background after the successful capture.
for (let i = 0; i < 100 && (await countCaptureRetries(config.CONFIG))["antigravity"] > 0; i++) {
  await new Promise((resolve) => setTimeout(resolve, 50));
}
scenario = {
  queued,
  remaining: (await countCaptureRetries(config.CONFIG))["antigravity"],
  prompts: calls.map((c) => c.userPrompt),
  rows: (await stored()).map((row) => row.metadata.sourceEntryIds),
};
`);
    expect(scenario.queued).toBe(1);
    // The failed attempt, the new turn, then the queued turn again through the drain.
    expect(scenario.prompts).toEqual([
      "Now reply with the word ok.",
      "A question after the outage",
      "Now reply with the word ok.",
    ]);
    expect(scenario.remaining).toBe(0);
    expect(scenario.rows).toHaveLength(2);
  });

  it("never stores <private> text in a memory, the trace, the retry queue or the log", async () => {
    const scenario = await createHarness({ ...EXTERNAL_API, captureTrace: true }).run(`
const { writeAntigravityCaptureCursor } = await import(${JSON.stringify(moduleUrl("src/services/storage/antigravity-capture-cursors.js"))});
const file = emptyTranscript("antigravity-cli", "c-priv");
await writeAntigravityCaptureCursor("c-priv", -1, config.CONFIG);
turn(file, "<private>whole secret prompt 77</private>", "Reply to the secret");
turn(file, "Use key <private>token 123</private> now", "Done <private>hidden reply 55</private>");
await captureAt("c-priv", file);
const afterFirst = calls.length;
// The model times out for the next turn, so its cleaned unit goes into the retry queue.
failWith = new Error("fetch failed");
turn(file, "Second key <private>token 123</private> again", "Fine");
await captureAt("c-priv", file);
scenario = {
  afterFirst, calls, queued: await countCaptureRetries(config.CONFIG), rows: await stored(),
  token: filesHolding("token 123"), hidden: filesHolding("hidden reply 55"), whole: filesHolding("whole secret prompt 77"),
  traced: filesHolding("antigravity"), logText: JSON.stringify(logs),
};
`);
    // The fully private prompt never reaches the model; the other two turns do, cleaned.
    expect(scenario.afterFirst).toBe(1);
    expect(scenario.calls).toHaveLength(2);
    expect(scenario.calls[0].userPrompt).toContain("Use key");
    expect(scenario.calls[1].userPrompt).toContain("Second key");
    for (const text of ["token 123", "hidden reply 55", "whole secret prompt 77"]) {
      expect(JSON.stringify(scenario.calls)).not.toContain(text);
      expect(JSON.stringify(scenario.rows)).not.toContain(text);
      expect(scenario.logText).not.toContain(text);
    }
    expect(scenario.rows).toHaveLength(1);
    expect(scenario.queued["antigravity"]).toBe(1);
    expect(scenario.token).toEqual([]);
    expect(scenario.hidden).toEqual([]);
    expect(scenario.whole).toEqual([]);
    // The trace was on and holds a record of these captures, so the file check looked in the right place.
    expect(scenario.traced.some((path: string) => path.includes("traces"))).toBe(true);
  });

  it("records each prompt and runs profile learning at the interval with the external model", async () => {
    const scenario = await createHarness({ ...EXTERNAL_API, userProfileAnalysisInterval: 2 }).run(`
const profileCalls = [];
const profileModel = { provider: "stub", modelId: "stub", async complete(_system, prompt) { profileCalls.push(prompt); throw new Error("profile model down"); } };
const send = async () => {
  api.handleAntigravityCapture({ session_id: conv, cwd: projectDir, transcript_path: transcript }, handlerDeps({ profileModel: () => profileModel }));
  await api.whenAntigravityCaptureIdle();
};
await send();
const afterOne = profileCalls.length;
turn(transcript, "Prompt two for the profile", "Reply");
await send();
const { userPromptManager } = await import(${JSON.stringify(moduleUrl("src/services/user-prompt/user-prompt-manager.js"))});
const recorded = (await userPromptManager.getCapturedPrompts()).map((p) => p.content).sort();
scenario = { afterOne, profileCalls, recorded, failures: logs.filter((l) => l.message === "Antigravity profile learning failed") };
`);
    expect(scenario.afterOne).toBe(0);
    expect(scenario.profileCalls).toHaveLength(1);
    expect(scenario.profileCalls[0]).toContain("Now reply with the word ok.");
    expect(scenario.profileCalls[0]).toContain("Prompt two for the profile");
    expect(scenario.recorded).toEqual([
      "Now reply with the word ok.",
      "Prompt two for the profile",
    ]);
    expect(scenario.failures.map((l: any) => l.data)).toEqual([
      { host: "antigravity", reason: "error" },
    ]);
  });

  it("records the workspace for the history import, also when capture is off", async () => {
    const scenario = await createHarness({ autoCaptureEnabled: false }).run(`
await capture();
scenario = {
  workspaces: [...(await lookupAntigravityWorkspaces([conv])).entries()],
  calls: calls.length,
  rows: (await stored()).length,
};
`);
    expect(scenario.calls).toBe(0);
    expect(scenario.rows).toBe(0);
    expect(scenario.workspaces).toEqual([["c1", expect.any(String)]]);
  });

  it("makes no model call and logs the missing setting once when the external API is not set", async () => {
    const scenario = await createHarness({}).run(`
await capture();
turn(transcript, "Another question", "Another answer");
await capture();
scenario = { calls: calls.length, rows: (await stored()).length,
  off: logs.filter((l) => l.message === "Antigravity capture is off") };
`);
    expect(scenario.calls).toBe(0);
    expect(scenario.rows).toBe(0);
    expect(scenario.off).toHaveLength(1);
    expect(scenario.off[0].data.issues.join(" ")).toContain("memoryApiKey");
  });

  it("logs one metadata record and skips a missing or unreadable transcript", async () => {
    const scenario = await createHarness().run(`
const missing = join(logsDir("antigravity-cli", "c-gone"), "transcript_full.jsonl");
api.handleAntigravityCapture({ session_id: "c-gone", cwd: projectDir, transcript_path: missing }, handlerDeps());
await api.whenAntigravityCaptureIdle();
const bad = emptyTranscript("antigravity-cli", "c-bad");
writeFileSync(bad, "not json at all\\n");
api.handleAntigravityCapture({ session_id: "c-bad", cwd: projectDir, transcript_path: bad }, handlerDeps());
await api.whenAntigravityCaptureIdle();
scenario = { calls: calls.length, skips: logs.filter((l) => l.message === "Antigravity capture skipped").map((l) => l.data.code) };
`);
    expect(scenario.calls).toBe(0);
    expect(scenario.skips).toEqual(["transcript-missing", "transcript-unreadable"]);
  });
});

describe("Antigravity routes and notice", () => {
  const SERVER = `
const { WebServer } = await import(${JSON.stringify(moduleUrl("src/services/web-server.js"))});
const { getOrCreateAuthToken } = await import(${JSON.stringify(moduleUrl("src/services/auth-token.js"))});
const token = getOrCreateAuthToken();
const server = new WebServer({ enabled: true, host: "127.0.0.1", port: 4747, directory: projectDir });
const send = (method, path, body, headers = {}) => server.handleRequest(new Request("http://127.0.0.1:4747" + path, {
  method, headers: { "content-type": "application/json", ...headers },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
const authed = { "x-omms-token": token };
`;

  it("serves retrieve, capture and the notice with the token and rejects them without it", async () => {
    const scenario = await createHarness({ ...EXTERNAL_API, ...NO_FIRST_RUN }).run(`${SERVER}
// A transcript path the rule accepts, with no file behind it: a read logs "transcript-missing".
const missing = join(logsDir("antigravity-cli", "c-route"), "transcript_full.jsonl");
const captureBody = { session_id: "c-route", cwd: projectDir, transcript_path: missing };
const deniedCapture = await send("POST", "/api/antigravity/capture", captureBody);
const deniedRetrieve = await send("POST", "/api/antigravity/retrieve", { event: "session-start", session_id: "s", cwd: projectDir });
const deniedNotices = await send("GET", "/api/antigravity/notices");
const deniedDismiss = await send("POST", "/api/antigravity/notices/dismiss");
await api.whenAntigravityCaptureIdle();
const readsWhileDenied = logs.filter((l) => l.message === "Antigravity capture skipped").length;
const retrieve = await send("POST", "/api/antigravity/retrieve", { event: "pre-invocation", session_id: "s", cwd: projectDir, prompt: "hello" }, authed);
const captured = await send("POST", "/api/antigravity/capture", captureBody, authed);
await api.whenAntigravityCaptureIdle();
const badBody = await send("POST", "/api/antigravity/capture", { session_id: "s" }, authed);
const passwd = await send("POST", "/api/antigravity/capture", { session_id: "c-route", cwd: projectDir, transcript_path: "/etc/passwd" }, authed);
scenario = {
  denied: [deniedCapture.status, deniedRetrieve.status, deniedNotices.status, deniedDismiss.status],
  readsWhileDenied,
  retrieve: [retrieve.status, await retrieve.json()],
  captured: [captured.status, await captured.json()],
  readsAfter: logs.filter((l) => l.message === "Antigravity capture skipped").length,
  badBody: badBody.status, passwd: passwd.status,
};
`);
    expect(scenario.denied).toEqual([401, 401, 401, 401]);
    expect(scenario.readsWhileDenied).toBe(0);
    expect(scenario.retrieve[0]).toBe(200);
    expect(scenario.captured).toEqual([202, { queued: true }]);
    expect(scenario.readsAfter).toBe(1);
    expect(scenario.badBody).toBe(400);
    expect(scenario.passwd).toBe(400);
  });

  it("answers the first-run notice, takes the dismissal, then answers null", async () => {
    const scenario = await createHarness({ ...EXTERNAL_API }).run(`${SERVER}
const read = async (headers = authed) => { const r = await send("GET", "/api/antigravity/notices", undefined, headers); return [r.status, await r.json()]; };
const before = await read();
const unauthorised = await send("POST", "/api/antigravity/notices/dismiss");
const stillBefore = await read();
const dismissed = await send("POST", "/api/antigravity/notices/dismiss", undefined, authed);
const dismissedBody = await dismissed.json();
const after = await read();
const record = JSON.parse(fs.readFileSync(join(config.CONFIG.storagePath, "first-run-notices.json"), "utf8"));
scenario = { before, unauthorised: unauthorised.status, stillBefore, dismissed: [dismissed.status, dismissedBody], after, record };
`);
    expect(scenario.before[0]).toBe(200);
    const lines = scenario.before[1].firstRun as string[];
    expect(lines[0]).toBe("OMMS does these things on its own:");
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join("\n")).not.toContain("Login item");
    expect(scenario.unauthorised).toBe(401);
    expect(scenario.stillBefore[1]).toEqual(scenario.before[1]);
    expect(scenario.dismissed).toEqual([200, { ok: true }]);
    expect(scenario.after).toEqual([200, { firstRun: null }]);
    expect(scenario.record).toEqual({ antigravity: true });
  });

  it("answers null when every first-run part is off", async () => {
    const scenario = await createHarness({ ...EXTERNAL_API, ...NO_FIRST_RUN }).run(`${SERVER}
const r = await send("GET", "/api/antigravity/notices", undefined, authed);
scenario = await r.json();
`);
    expect(scenario).toEqual({ firstRun: null });
  });
});
