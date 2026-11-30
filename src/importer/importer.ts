import { existsSync, realpathSync } from "node:fs";
import * as configModule from "../config.js";
import { handleFinishedTurn } from "../core/turn-outputs.js";
import type { CaptureSummaryProvider, ImportWindow } from "../core/host.js";
export type { ImportWindow };
import type { ModelPort } from "../core/profile-analysis.js";
import type { ProfileImportReport } from "./profile-import.js";
import { memoryClient } from "../services/client.js";
import { findLiveCapturedEntryIds } from "../services/live-captured-entries.js";
import { extractScopeFromContainerTag } from "../services/memory-scope.js";
import { getTags } from "../services/tags.js";
import { hasMemoryRegistry, listMemoryShards } from "../services/storage/memory/shards.js";
import { memoryIdByImportId } from "../services/storage/memory/rows.js";
import { handledLookupFor } from "./handled-lookup.js";
import {
  importSkillTurnOutput,
  importWorkUnit,
  type ImportSkillTurnCounts,
} from "./import-turn-outputs.js";
import { PiImportLedger, importLedgerDbPath } from "../services/storage/import-ledger.js";
import type { LoadedPiSession } from "./session-loader.js";
import type { MemoryHost } from "../types/index.js";

/**
 * Historical-session import orchestration for both hosts.
 *
 * The shared source pipeline handles capture and ledger reconciliation.
 * The Pi adapter discovers sessions and selects conversation windows.
 */

export interface ImportPathMap {
  from: string;
  to: string;
}

export interface ImportFilters {
  scope: "current-project" | "all-projects";
  currentDirectory: string;
  session?: string;
  /** Inclusive lower bound on the work unit's user-entry timestamp (epoch ms). */
  since?: number;
  /** Inclusive upper bound on the work unit's user-entry timestamp (epoch ms). */
  until?: number;
  maxSessions?: number;
  force?: boolean;
  dryRun?: boolean;
  /** Record profile prompts only; leave memory work units untouched. */
  skipMemories?: boolean;
  /** Record no skill turns (design decision 11). */
  skipSkills?: boolean;
  pathMaps?: ImportPathMap[];
  root?: string;
  /**
   * Web selection: only these discovery keys (paths relative to `root`).
   * Never combined with `session` or `maxSessions`.
   */
  selectionKeys?: string[];
  /** Web selection: user turns after this epoch ms are held back for a later run. */
  cutoff?: number;
}

export type ImportUnitStatus =
  "imported" | "would-import" | "skipped" | "failed" | "already-handled";

export interface ImportUnitReport {
  key: string;
  sessionId: string;
  userEntryId: string;
  promptPreview: string;
  status: ImportUnitStatus;
  reason?: string;
  memoryId?: string;
}

export interface ImportProjectReport {
  tag: string;
  hash: string;
  directory: string;
  sessions: number;
  units: number;
}

export interface ImportReport extends ImportSkillTurnCounts {
  dryRun: boolean;
  root: string;
  sessionsDiscovered: number;
  sessionsLoaded: number;
  sessionsFilteredOut: number;
  sessionsUnrecognized: number;
  unresolvableSessions: Array<{ file: string; cwd: string | null }>;
  loadErrors: Array<{ file: string; error: string }>;
  unitsTotal: number;
  unitsImported: number;
  unitsWouldImport: number;
  unitsSkipped: number;
  unitsFailed: number;
  unitsAlreadyHandled: number;
  skipReasons: Record<string, number>;
  projects: ImportProjectReport[];
  units: ImportUnitReport[];
  profile?: ProfileImportReport;
  /** Turns newer than the web listing time, left for a later run. */
  unitsHeldBack?: number;
  /** Turns without a timestamp; date limits cannot exclude them. */
  unitsUntimed?: number;
}

export interface ImporterDeps {
  loadSession: (file: string) => LoadedPiSession;
  provider: CaptureSummaryProvider;
  /** `alreadyHandled`: units found already done so far, which need no model call. */
  onProgress?: (
    processed: number,
    total: number,
    promptPreview: string,
    alreadyHandled?: number
  ) => void;
  signal?: AbortSignal;
  ledger?: PiImportLedger;
  profile?: {
    model?: ModelPort;
    batchSize?: number;
    onProgress?: (done: number, total: number) => void;
    onEligiblePrompt?: (identity: string) => void;
  };
}

export interface ImportSourceSession {
  sessionId: string;
  directory: string;
  sourceFile: string;
  units: ImportWindow[];
}

export function buildImportKey(
  sessionId: string,
  window: ImportWindow,
  host = "pi"
): string | null {
  const terminalEntryId = window.sourceEntryIds?.[window.sourceEntryIds.length - 1];
  if (!terminalEntryId) return null;
  return `${host}:${sessionId}:${window.userEntryId}:${terminalEntryId}`;
}

/**
 * Find a stored memory by its deterministic import identity. Used to
 * reconcile crash windows: the memory insert landed but the ledger update did
 * not commit.
 */
export async function findMemoryIdByImportId(
  projectHash: string,
  importId: string
): Promise<string | null> {
  for (const shard of await listMemoryShards("project", projectHash)) {
    const id = await memoryIdByImportId(shard, importId);
    if (id !== null) return id;
  }
  return null;
}

/**
 * Project tag for scope filtering only. Symlinked paths (macOS /var vs
 * /private/var) name one project, so compare through the real path.
 */
export function projectFilterTag(directory: string): string {
  let real = directory;
  try {
    real = realpathSync.native(directory);
  } catch {
    // A missing directory keeps its recorded path.
  }
  return getTags(real).project.tag;
}

function preview(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  return trimmed.length > 60 ? `${trimmed.slice(0, 60)}...` : trimmed;
}

function windowWithinDateRange(
  window: ImportWindow,
  filters: Pick<ImportFilters, "since" | "until">
): boolean {
  if (window.userTimestamp === undefined) return true;
  if (filters.since !== undefined && window.userTimestamp < filters.since) return false;
  if (filters.until !== undefined && window.userTimestamp > filters.until) return false;
  return true;
}

/**
 * Keep the windows a run would import: inside the date range and not newer
 * than the web listing cutoff. Held-back windows are only counted; they never
 * reach the ledger, so a later run imports them under the same keys.
 */
export function selectImportWindows<T extends ImportWindow>(
  windows: T[],
  filters: Pick<ImportFilters, "since" | "until" | "cutoff">
): { kept: T[]; heldBack: number; untimed: number } {
  const kept: T[] = [];
  let heldBack = 0;
  let untimed = 0;
  for (const window of windows) {
    if (!windowWithinDateRange(window, filters)) continue;
    if (
      filters.cutoff !== undefined &&
      window.userTimestamp !== undefined &&
      window.userTimestamp > filters.cutoff
    ) {
      heldBack++;
      continue;
    }
    if (window.userTimestamp === undefined) untimed++;
    kept.push(window);
  }
  return { kept, heldBack, untimed };
}

/** Units of one session that `importHistorySource` would consider, for a counting pass. */
export function countImportableUnits(
  session: ImportSourceSession,
  host: MemoryHost,
  filters: Pick<ImportFilters, "since" | "until">
): number {
  return session.units.filter(
    (window) =>
      windowWithinDateRange(window, filters) &&
      buildImportKey(session.sessionId, window, host) !== null
  ).length;
}

/** Sessions produced on demand, so a large source never holds every turn at once. */
export interface LazyImportSource {
  /** Units that pass the date and key filters, counted in an earlier pass. */
  total: number;
  open: () => AsyncIterable<ImportSourceSession>;
}

function isLazySource(source: unknown): source is LazyImportSource {
  return typeof (source as LazyImportSource).open === "function";
}

async function lookupExistingMemory(
  projectHash: string,
  key: string,
  options: { storageAccessible: boolean }
): Promise<string | null> {
  if (!options.storageAccessible) return null;
  try {
    return await findMemoryIdByImportId(projectHash, key);
  } catch {
    return null;
  }
}

/** Process host-labelled work units through the shared capture and ledger pipeline. */
export async function importHistorySource(
  source: AsyncIterable<ImportSourceSession> | Iterable<ImportSourceSession> | LazyImportSource,
  host: MemoryHost,
  deps: Pick<ImporterDeps, "provider" | "ledger" | "onProgress" | "signal">,
  filters: Pick<
    ImportFilters,
    "dryRun" | "force" | "since" | "until" | "skipMemories" | "skipSkills"
  >,
  report: ImportReport
): Promise<void> {
  const dryRun = Boolean(filters.dryRun);
  const memories = !filters.skipMemories;
  const recordSkills = importSkillTurnOutput(filters, report);
  const ledger = deps.ledger ?? new PiImportLedger();
  const ledgerFileExists = existsSync(importLedgerDbPath());
  const ledgerAccessible = !dryRun || ledgerFileExists;
  const lookupHandled = handledLookupFor(host);
  if (!dryRun && memories) {
    // A dry run only reads the ledger (peek), so it never writes its schema.
    await ledger.get("__warmup__");
    const embeddingInitError = memoryClient.getEmbeddingInitError?.();
    if (embeddingInitError) {
      throw new Error(
        `Memory system is not ready for import: ${embeddingInitError}. Start the extension and retry.`
      );
    }
  }

  type Candidate = ImportSourceSession & { hash: string; window: ImportWindow };
  const sessionCandidates = (session: ImportSourceSession): Candidate[] => {
    const { hash } = extractScopeFromContainerTag(getTags(session.directory).project.tag);
    return session.units
      .filter(
        (window) =>
          windowWithinDateRange(window, filters) &&
          buildImportKey(session.sessionId, window, host) !== null
      )
      .map((window) => ({ ...session, hash, window }));
  };
  // A lazy source is read session by session; an eager one is buffered as before.
  let candidates: AsyncIterable<Candidate> | Candidate[];
  if (isLazySource(source)) {
    report.unitsTotal = source.total;
    candidates = (async function* () {
      for await (const session of source.open()) yield* sessionCandidates(session);
    })();
  } else {
    const all: Candidate[] = [];
    for await (const session of source) all.push(...sessionCandidates(session));
    report.unitsTotal = all.length;
    candidates = all;
  }

  const storageAccessible = hasMemoryRegistry();
  const liveEntryIdsCache = new Map<string, Promise<Set<string>>>();
  const cachedLiveEntryIds = (hash: string, sessionId: string) => {
    const cacheKey = `${hash}\0${host}\0${sessionId}`;
    let pending = liveEntryIdsCache.get(cacheKey);
    if (!pending) {
      pending = findLiveCapturedEntryIds(hash, host, sessionId);
      liveEntryIdsCache.set(cacheKey, pending);
    }
    return pending;
  };
  let processed = 0;

  for await (const candidate of candidates) {
    if (deps.signal?.aborted) break;
    const { sessionId, sourceFile, hash, window } = candidate;
    const key = buildImportKey(sessionId, window, host)!;
    processed++;
    deps.onProgress?.(
      processed,
      report.unitsTotal,
      preview(window.userPrompt),
      report.unitsAlreadyHandled
    );

    const unit: ImportUnitReport = {
      key,
      sessionId: sessionId,
      userEntryId: window.userEntryId,
      promptPreview: preview(window.userPrompt),
      status: "would-import",
    };
    const workUnit = importWorkUnit(host, candidate, key);
    await recordSkills?.(workUnit);
    // A skills-only unit leaves the memory ledger untouched.
    if (!memories) continue;

    if (!filters.force) {
      const existing = !ledgerAccessible
        ? null
        : await lookupHandled(ledger, { key, sessionId, window, readOnly: dryRun });

      const terminalHandled =
        existing && (existing.status === "imported" || existing.status === "skipped");

      if (terminalHandled) {
        unit.status = "already-handled";
        unit.reason = existing.status;
        report.unitsAlreadyHandled++;
        report.units.push(unit);
        continue;
      }

      const liveEntryIds = await cachedLiveEntryIds(hash, sessionId);
      if (liveEntryIds.has(window.userEntryId)) {
        if (!dryRun) {
          await ledger.begin({ key, sessionId, sourceFile, projectHash: hash });
          await ledger.skip(key, "live-captured");
        }
        unit.status = "skipped";
        unit.reason = "live-captured";
        report.unitsSkipped++;
        report.skipReasons["live-captured"] = (report.skipReasons["live-captured"] ?? 0) + 1;
        report.units.push(unit);
        continue;
      }

      // Crash reconciliation: the memory landed but the ledger never committed.
      const storedMemoryId = await lookupExistingMemory(hash, key, { storageAccessible });
      if (storedMemoryId) {
        if (!dryRun) {
          await ledger.begin({ key, sessionId, sourceFile, projectHash: hash });
          await ledger.complete(key, storedMemoryId);
        }
        unit.status = "already-handled";
        unit.reason = "reconciled";
        unit.memoryId = storedMemoryId;
        report.unitsAlreadyHandled++;
        report.units.push(unit);
        continue;
      }
    }

    if (dryRun) {
      report.unitsWouldImport++;
      report.units.push(unit);
      continue;
    }

    await ledger.begin({ key, sessionId, sourceFile, projectHash: hash });

    try {
      const result = await handleFinishedTurn(
        workUnit,
        { memories: true, skills: false },
        { provider: deps.provider, configModule }
      );

      if (result.status === "skipped") {
        const reason = result.reason ?? `extractor-skip:${result.type ?? "unknown"}`;
        await ledger.skip(key, reason);
        unit.status = "skipped";
        unit.reason = reason;
        report.unitsSkipped++;
        report.skipReasons[reason] = (report.skipReasons[reason] ?? 0) + 1;
      } else {
        await ledger.complete(key, result.memoryId);
        unit.status = "imported";
        unit.memoryId = result.memoryId;
        report.unitsImported++;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await ledger.fail(key, message);
      unit.status = "failed";
      unit.reason = message;
      report.unitsFailed++;
    } finally {
      // A live capture may land while this turn runs, so refresh on the next turn.
      liveEntryIdsCache.delete(`${hash}\0${host}\0${sessionId}`);
    }

    report.units.push(unit);
  }
}

export { importPiHistory } from "./pi-import.js";
