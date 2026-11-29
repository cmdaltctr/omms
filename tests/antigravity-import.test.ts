import { afterEach, describe, expect, it, setDefaultTimeout } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Each scenario spawns a fresh Bun process and runs imports against a real
// temp database, which takes longer than Bun's 5 s default on slow runners.
setDefaultTimeout(30_000);

const FIXTURES = join(import.meta.dir, "fixtures", "antigravity");

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const url = (path: string) => pathToFileURL(join(import.meta.dir, path)).href;

/**
 * Engine-level Antigravity import: real storage (temp libSQL), real project
 * identity, the fixture transcript under a temp Gemini folder, and
 * `runHistoryImport` as the CLI and web app call it. Only the embedding
 * service, the ready gate and the logger are stubbed; the capture provider is
 * a scripted stub.
 */
function runScenario(body: string): any {
  const base = mkdtempSync(join(tmpdir(), "antigravity-import-"));
  tempDirs.push(base);
  const root = join(base, "gemini");
  const project = join(base, "project");
  mkdirSync(project);
  const logs = join(root, "antigravity-cli", "brain", "c1", ".system_generated", "logs");
  mkdirSync(logs, { recursive: true });
  copyFileSync(join(FIXTURES, "transcript_full.jsonl"), join(logs, "transcript_full.jsonl"));
  writeFileSync(
    join(root, "antigravity-cli", "history.jsonl"),
    JSON.stringify({ display: "x", timestamp: 1, workspace: project, conversationId: "c1" }) + "\n"
  );
  // A conversation whose folder no record names, and one with no transcript.
  const unknownLogs = join(root, "antigravity", "brain", "c2", ".system_generated", "logs");
  mkdirSync(unknownLogs, { recursive: true });
  copyFileSync(join(FIXTURES, "transcript.jsonl"), join(unknownLogs, "transcript.jsonl"));
  mkdirSync(join(root, "antigravity", "brain", "c3"), { recursive: true });

  const script = `
import { mock } from "bun:test";
import { existsSync } from "node:fs";
const embeddingStub = {
  embedWithTimeout: async () => new Float32Array([0.25, 0.5, 0.75, 1]),
  warmup: async () => {},
  isWarmedUp: true,
};
mock.module(${JSON.stringify(url("../src/services/embedding.js"))}, () => ({
  embeddingService: embeddingStub,
  EmbeddingService: class { static getInstance() { return embeddingStub; } },
  applyEmbeddingTaskPrefix: (_model, text) => text,
  loadLocalTransformersBackend: async () => null,
}));
mock.module(${JSON.stringify(url("../src/services/turso/ready.js"))}, () => ({
  ensureTursoReady: async () => {},
  resetTursoReady: () => {},
}));
mock.module(${JSON.stringify(url("../src/services/logger.js"))}, () => ({ log: () => {} }));

const { CONFIG } = await import(${JSON.stringify(url("../src/config.js"))});
const base = ${JSON.stringify(base)};
const root = ${JSON.stringify(root)};
const project = ${JSON.stringify(project)};
CONFIG.storagePath = base + "/data";
CONFIG.embeddingDimensions = 4;
CONFIG.autoCaptureMaxContextBytes = 131072;
CONFIG.autoCaptureEnabled = true;
CONFIG.injectProfile = false;

const { memoryClient } = await import(${JSON.stringify(url("../src/services/client.js"))});
const { importLedgerDbPath } = await import(${JSON.stringify(url("../src/services/storage/import-ledger.js"))});
const { parseHistoryImportArgs } = await import(${JSON.stringify(url("../src/importer/import-args.js"))});
const { runHistoryImport } = await import(${JSON.stringify(url("../src/importer/run-import.js"))});
const { loadAntigravityConversation } = await import(${JSON.stringify(url("../src/importer/antigravity-reader.js"))});
const { captureConversation } = await import(${JSON.stringify(url("../src/core/capture.js"))});

const providerCalls = [];
const provider = {
  summarize: async (request) => {
    providerCalls.push(request.userPrompt);
    return {
      summary: "## Request\\n" + request.userPrompt + "\\n\\n## Outcome\\nImported fixture outcome.",
      type: "technical-decision",
      tags: ["antigravity-fixture"],
    };
  },
};

function argsFor(extra = []) {
  const args = parseHistoryImportArgs(
    ["--scope", "all-projects", "--root", root, "--skip-profile", ...extra],
    { host: "antigravity", surface: "cli" }
  );
  if (args.errors.length) throw new Error(args.errors.join("; "));
  return args;
}

async function runImport(extra = [], capture) {
  return runHistoryImport("antigravity", argsFor(extra), {
    cwd: base,
    models: capture ? { capture } : {},
    savedPathMaps: [],
  });
}

async function storedMemories() {
  const list = await memoryClient.listMemories(null, 1000, "all-projects");
  return list.success ? list.memories : [];
}

function counts(report) {
  return {
    total: report.unitsTotal,
    wouldImport: report.unitsWouldImport,
    imported: report.unitsImported,
    skipped: report.unitsSkipped,
    failed: report.unitsFailed,
    alreadyHandled: report.unitsAlreadyHandled,
    reasons: report.skipReasons,
  };
}

let scenario;
${body}

await memoryClient.close();
console.log("RESULT:" + JSON.stringify(scenario ?? null));
`;
  const scriptPath = join(base, "scenario.mjs");
  writeFileSync(scriptPath, script);
  const proc = Bun.spawnSync(["bun", "run", scriptPath], { cwd: base });
  const match = proc.stdout.toString().match(/RESULT:(.*)$/m);
  if (!match) throw new Error(`no result: ${proc.stdout}\n${proc.stderr}`);
  return JSON.parse(match[1]!);
}

describe("Antigravity history import", () => {
  it("lists conversations on the page with a known folder, and one without a folder as unresolved", () => {
    const out = runScenario(`
const { listImportSessions } = await import(${JSON.stringify(url("../src/importer/import-sessions.js"))});
const { validateImportSource } = await import(${JSON.stringify(url("../src/importer/import-sources.js"))});
const source = validateImportSource("antigravity", root);
const page = await listImportSessions(
  { sourceToken: source.sourceToken, refresh: true },
  { host: "antigravity", scope: "all-projects", pathMaps: [], cwd: base }
);
scenario = {
  kind: source.kind,
  total: page.total,
  unresolved: page.unresolvedCount,
  keys: page.rows.filter((row) => row.selectable).map((row) => [row.key, row.directory]),
  needFolder: page.rows
    .filter((row) => !row.selectable)
    .map((row) => [row.key, row.recordedDirectory, row.via]),
  project,
};
`);
    expect(out.kind).toBe("antigravity-folder");
    expect(out.total).toBe(2);
    expect(out.unresolved).toBe(1);
    expect(out.keys).toEqual([["antigravity-cli/brain/c1", out.project]]);
    expect(out.needFolder).toEqual([["antigravity/brain/c2", null, "unresolved"]]);
  });

  it("imports one memory per turn, then makes no model calls on a rerun", () => {
    const out = runScenario(`
const dry = await runImport(["--dry-run"]);
const afterDry = { memories: (await storedMemories()).length, ledger: existsSync(importLedgerDbPath()) };
const real = await runImport([], provider);
const memories = await storedMemories();
const callsAfterReal = providerCalls.length;
const rerun = await runImport([], provider);
scenario = {
  dry: counts(dry),
  dryReport: {
    discovered: dry.sessionsDiscovered,
    unresolvable: dry.unresolvableSessions.map((item) => item.cwd),
    noTranscript: dry.noTranscript,
    unreadableLines: dry.unreadableLines,
    unknownTypes: dry.unknownTypes,
  },
  afterDry,
  real: counts(real),
  callsAfterReal,
  memories: memories.map((memory) => ({
    host: memory.metadata?.host,
    sourceType: memory.metadata?.sourceType,
    hostSessionId: memory.metadata?.hostSessionId,
    importId: memory.metadata?.importId,
  })),
  rerun: counts(rerun),
  callsAfterRerun: providerCalls.length,
};
`);
    expect(out.dry).toMatchObject({ total: 2, wouldImport: 2, imported: 0 });
    expect(out.dryReport).toEqual({
      discovered: 2,
      unresolvable: [null],
      noTranscript: 1,
      unreadableLines: 1,
      unknownTypes: 1,
    });
    expect(out.afterDry).toEqual({ memories: 0, ledger: false });

    expect(out.real).toMatchObject({ total: 2, imported: 2, skipped: 0, failed: 0 });
    expect(out.callsAfterReal).toBe(2);
    expect(out.memories.map((memory: any) => memory.importId).sort()).toEqual([
      "antigravity:c1:c1:0:c1:5",
      "antigravity:c1:c1:8:c1:9",
    ]);
    for (const memory of out.memories) {
      expect(memory).toMatchObject({
        host: "antigravity",
        sourceType: "history-import",
        hostSessionId: "c1",
      });
    }

    expect(out.rerun).toMatchObject({ total: 2, imported: 0, alreadyHandled: 2, failed: 0 });
    expect(out.callsAfterRerun).toBe(2);
  });

  it("skips a turn that live capture already saved, by its step id", () => {
    const out = runScenario(`
const session = loadAntigravityConversation(
  root + "/antigravity-cli/brain/c1/.system_generated/logs/transcript_full.jsonl",
  "c1"
);
const window = session.windows[1];
const live = await captureConversation(
  {
    host: "antigravity",
    hostSessionId: "c1",
    sourceType: "live-capture",
    projectDirectory: project,
    userPrompt: window.userPrompt,
    promptId: window.userEntryId,
    textResponses: window.textResponses,
    toolCalls: window.toolCalls,
    sourceEntryIds: window.sourceEntryIds,
    sourceTimestamp: window.sourceTimestamp,
  },
  provider,
  await import(${JSON.stringify(url("../src/config.js"))})
);
const callsAfterLive = providerCalls.length;
const real = await runImport([], provider);
scenario = {
  live: live.status,
  liveEntry: window.userEntryId,
  callsAfterLive,
  real: counts(real),
  units: real.units.map((unit) => [unit.userEntryId, unit.status, unit.reason ?? null]),
  providerCalls: providerCalls.length,
};
`);
    expect(out.live).toBe("captured");
    expect(out.liveEntry).toBe("c1:8");
    expect(out.callsAfterLive).toBe(1);
    expect(out.real).toMatchObject({ imported: 1, skipped: 1, reasons: { "live-captured": 1 } });
    expect(out.units).toContainEqual(["c1:8", "skipped", "live-captured"]);
    expect(out.providerCalls).toBe(2);
  });
});
