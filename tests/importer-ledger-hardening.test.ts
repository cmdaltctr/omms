import { afterEach, describe, expect, it, mock } from "bun:test";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

let liveLookupCalls = 0;
const liveIds = new Set<string>(["u1"]);
let reconciledRowKey: string | null = "pi:ses-1:u1:a1";
let reconcileLookupCalls = 0;
let shardExists = true;

mock.module("../src/services/live-captured-entries.js", () => ({
  findLiveCapturedEntryIds: async () => {
    liveLookupCalls++;
    return liveIds;
  },
}));

const actualShards = await import("../src/services/storage/memory/shards.js");
mock.module("../src/services/storage/memory/shards.js", () => ({
  ...actualShards,
  hasMemoryRegistry: () => shardExists,
  listMemoryShards: async () => (shardExists ? [{ id: "shard-1" }] : []),
}));

const actualRows = await import("../src/services/storage/memory/rows.js");
mock.module("../src/services/storage/memory/rows.js", () => ({
  ...actualRows,
  memoryIdByImportId: async (_shard: unknown, importId: string) => {
    reconcileLookupCalls++;
    return importId === reconciledRowKey ? "mem-reconciled" : null;
  },
}));

mock.module("../src/core/turn-outputs.js", () => ({
  handleFinishedTurn: async () => ({ status: "captured", memoryId: "mem-new" }),
}));

const { CONFIG } = await import("../src/config.js");
const { resetStoreHandles } = await import("../src/services/spaces/store-handles.js");
const { ImportLedger } = await import("../src/services/storage/import-ledger.js");
const { importHistorySource } = await import("../src/importer/importer.js");
const { SettingsImportJobs } = await import("../src/importer/web-import-jobs.js");
const { scheduleAutoBackfill } = await import("../src/importer/auto-backfill.js");

const prevStorage = CONFIG.storagePath;
const tempDirs: string[] = [];

function freshStorage() {
  const dir = mkdtempSync(join(tmpdir(), "omms-ledger-hard-"));
  mkdirSync(dir, { recursive: true });
  tempDirs.push(dir);
  CONFIG.storagePath = dir;
  resetStoreHandles();
  return dir;
}

afterEach(async () => {
  liveLookupCalls = 0;
  reconcileLookupCalls = 0;
  shardExists = true;
  reconciledRowKey = "pi:ses-1:u1:a1";
  CONFIG.storagePath = prevStorage;
  await resetStoreHandles();
  for (const dir of tempDirs.splice(0)) await cleanupTursoTestDirectory(dir);
});

function makeEmptyReport() {
  return {
    dryRun: false,
    root: "/tmp/sessions",
    sessionsDiscovered: 1,
    sessionsLoaded: 1,
    sessionsFilteredOut: 0,
    sessionsUnrecognized: 0,
    unresolvableSessions: [],
    loadErrors: [],
    unitsTotal: 0,
    unitsImported: 0,
    unitsWouldImport: 0,
    unitsSkipped: 0,
    unitsFailed: 0,
    unitsAlreadyHandled: 0,
    skipReasons: {},
    projects: [],
    units: [],
    skillTurnsRecorded: 0,
    skillTurnsAlreadyPresent: 0,
    skillTurnsWouldRecord: 0,
    skillTurnsAlreadyRecorded: 0,
  };
}

describe("Task 2.4 import-ledger, auto-backfill, and SettingsImportJobs hardening", () => {
  it("caches findLiveCapturedEntryIds per session and records full metadata on crash reconciliation", async () => {
    freshStorage();
    const report = makeEmptyReport();
    const proj = mkdtempSync(join(tmpdir(), "omms-proj-"));
    tempDirs.push(proj);
    reconciledRowKey = "pi:ses-1:u2:a2";
    liveIds.clear(); // No live-captured match, force fallthrough to crash reconciliation on all 3 turns.

    await importHistorySource(
      [
        {
          sessionId: "ses-1",
          directory: proj,
          sourceFile: join(proj, "ses-1.jsonl"),
          units: [
            {
              userEntryId: "u1",
              userPrompt: "first",
              textResponses: ["ok"],
              toolCalls: [],
              sourceEntryIds: ["u1", "a1"],
            },
            {
              userEntryId: "u2",
              userPrompt: "second",
              textResponses: ["ok"],
              toolCalls: [],
              sourceEntryIds: ["u2", "a2"],
            },
            {
              userEntryId: "u3",
              userPrompt: "third",
              textResponses: ["ok"],
              toolCalls: [],
              sourceEntryIds: ["u3", "a3"],
            },
          ],
        },
      ],
      "pi",
      { provider: { summarize: async () => ({ summary: "s", type: "discussion", tags: [] }) } },
      { dryRun: false, force: false, skipSkills: true },
      report as never
    );

    // u1 captures (invalidating cache once), then u2 reconciles (cache miss) and u3 reuses u2's cache -> 2 total lookups instead of 3.
    expect(liveLookupCalls).toBe(2);
    const ledger = new ImportLedger();
    const row = await ledger.get("pi:ses-1:u2:a2");
    expect(row).toMatchObject({
      status: "imported",
      memoryId: "mem-reconciled",
      sessionId: "ses-1",
      sourceFile: join(proj, "ses-1.jsonl"),
    });
    expect(row?.projectHash.length).toBeGreaterThan(0);
  });

  it("bypasses findLiveCapturedEntryIds and crash reconciliation when force is true", async () => {
    freshStorage();
    const report = makeEmptyReport();
    const proj = mkdtempSync(join(tmpdir(), "omms-proj-"));
    tempDirs.push(proj);
    liveIds.add("u1");
    reconciledRowKey = "pi:ses-1:u1:a1";

    await importHistorySource(
      [
        {
          sessionId: "ses-1",
          directory: proj,
          sourceFile: join(proj, "ses-1.jsonl"),
          units: [
            {
              userEntryId: "u1",
              userPrompt: "forced",
              textResponses: ["ok"],
              toolCalls: [],
              sourceEntryIds: ["u1", "a1"],
            },
          ],
        },
      ],
      "pi",
      { provider: { summarize: async () => ({ summary: "s", type: "discussion", tags: [] }) } },
      { dryRun: false, force: true, skipSkills: true },
      report as never
    );

    expect(liveLookupCalls).toBe(0);
    expect(reconcileLookupCalls).toBe(0);
    expect(report.unitsImported).toBe(1);
  });

  it("scopes handledSessionIds by host and requires all expected discovered units", async () => {
    freshStorage();
    const ledger = new ImportLedger();
    await ledger.begin({
      key: "pi:shared-ses:u1:a1",
      sessionId: "shared-ses",
      sourceFile: "s.jsonl",
      projectHash: "h1",
    });
    await ledger.complete("pi:shared-ses:u1:a1", "m1");

    // Host scoping: Claude Code sees nothing for a Pi-prefixed ledger key.
    expect([
      ...(await ledger.handledSessionIds(
        ["shared-ses"],
        { memories: true, profile: false },
        { host: "claude-code" }
      )),
    ]).toEqual([]);

    // Host match without higher expectedUnits sees handled.
    expect([
      ...(await ledger.handledSessionIds(
        ["shared-ses"],
        { memories: true, profile: false },
        { host: "pi" }
      )),
    ]).toEqual(["shared-ses"]);

    // When 2 units were discovered for the session, only 1 finished unit is NOT handled.
    expect([
      ...(await ledger.handledSessionIds(
        ["shared-ses"],
        { memories: true, profile: false },
        {
          host: "pi",
          expectedUnits: new Map([["shared-ses", 2]]),
        }
      )),
    ]).toEqual([]);
  });

  it("counts profile.promptsWouldRecord in auto-backfill pending work", async () => {
    freshStorage();
    let realCalled = false;
    await scheduleAutoBackfill({
      host: "pi",
      cwd: "/tmp/proj",
      wait: async () => {},
      enabled: () => true,
      userStarted: true,
      notify: () => {},
      resolveModels: async () => ({
        model: "stub/model",
        models: {
          capture: { summarize: async () => ({ summary: "s", type: "discussion", tags: [] }) },
        },
      }),
      run: async (_host, args) => {
        if (!args.dryRun) realCalled = true;
        return {
          ...makeEmptyReport(),
          dryRun: args.dryRun,
          unitsWouldImport: 0,
          profile: {
            promptsRecorded: 0,
            promptsWouldRecord: args.dryRun ? 3 : 0,
            promptsAlreadyHandled: 0,
            batchesBuilt: 0,
            failed: false,
          },
        } as never;
      },
    });
    expect(realCalled).toBe(true);
  });

  it("forwards all selection options and sets error state on failed single-host import jobs", async () => {
    const prevModel = CONFIG.memoryModel;
    const prevKey = CONFIG.memoryApiKey;
    const prevUrl = CONFIG.memoryApiUrl;
    CONFIG.memoryModel = "gpt-4o-mini";
    CONFIG.memoryApiKey = "sk-test-key";
    CONFIG.memoryApiUrl = "https://api.example.invalid/v1";
    let seenMatchOptions: Record<string, unknown> | undefined;
    try {
      const jobs = new SettingsImportJobs({
        readiness: async () => ({
          external: { state: "ready", provider: "openai-chat", model: "m" },
          opencode: { available: false, models: [] },
          piReader: { available: true },
        }),
        resolveSelection: async (_src, _sel, match) => {
          seenMatchOptions = match as unknown as Record<string, unknown>;
          return {
            identity: { host: "pi", kind: "pi-folder", realPath: "/tmp/sessions", dev: 1, ino: 2 },
            keys: ["a.jsonl"],
            cutoff: 1000,
          };
        },
        runner: async () =>
          ({
            ...makeEmptyReport(),
            unitsFailed: 2,
          }) as never,
      });

      await jobs.start(
        {
          host: "pi",
          source: "token",
          selection: { mode: "all", excludedKeys: [], revision: "r1", listedAt: 1000 },
          options: { dryRun: true, force: true, skipMemories: true, skipProfile: false },
          modelChoice: "external",
        },
        "/tmp/proj"
      );
      await new Promise((r) => setTimeout(r, 20));
      expect(seenMatchOptions?.force).toBe(true);
      expect(seenMatchOptions?.outputs).toEqual({ memories: false, profile: true });
      expect(jobs.current()).toMatchObject({
        state: "failed",
        error: "Some memory units failed. Completed work is saved.",
      });
    } finally {
      CONFIG.memoryModel = prevModel;
      CONFIG.memoryApiKey = prevKey;
      CONFIG.memoryApiUrl = prevUrl;
    }
  });
});
