import { openAntigravityHistorySource, type AntigravityHistoryDeps } from "./antigravity-reader.js";
import { defaultAntigravityRoot } from "../utils/antigravity-paths.js";
import {
  importHistorySource,
  type ImportFilters,
  type ImporterDeps,
  type ImportReport,
} from "./importer.js";
import { importSkillTurnsOn, skillTurnsOnly } from "./import-turn-outputs.js";

const HOST = "antigravity";

export interface AntigravityImportReport extends ImportReport {
  /** Transcript lines that were not JSON steps. */
  unreadableLines: number;
  /** Steps of a type the reader does not know. */
  unknownTypes: number;
  /** Conversations skipped because their folder holds no transcript file. */
  noTranscript: number;
}

export type AntigravityImportDeps = Pick<
  ImporterDeps,
  "provider" | "ledger" | "onProgress" | "signal" | "profile"
> &
  AntigravityHistoryDeps;

/**
 * Import Antigravity history through the shared capture, ledger and profile
 * steps, with host `antigravity` and source type `history-import`. Mirrors
 * `importClaudeHistory`: the same filters, report and dry-run rules.
 */
export async function importAntigravityHistory(
  deps: AntigravityImportDeps,
  filters: ImportFilters
): Promise<AntigravityImportReport> {
  const root = filters.root ?? defaultAntigravityRoot();
  const source = await openAntigravityHistorySource(
    {
      root,
      ...(filters.since !== undefined ? { since: filters.since } : {}),
      ...(filters.until !== undefined ? { until: filters.until } : {}),
      ...(filters.cutoff !== undefined ? { cutoff: filters.cutoff } : {}),
      ...(filters.session ? { session: filters.session } : {}),
      ...(filters.selectionKeys ? { selectionKeys: filters.selectionKeys } : {}),
      ...(filters.maxSessions !== undefined ? { maxSessions: filters.maxSessions } : {}),
      ...(filters.pathMaps ? { pathMaps: filters.pathMaps } : {}),
      ...(filters.scope === "current-project" ? { project: filters.currentDirectory } : {}),
      keepMissingFolders: skillTurnsOnly(filters, Boolean(deps.profile)),
      ...(deps.signal ? { signal: deps.signal } : {}),
    },
    deps.loadSession ? { loadSession: deps.loadSession } : {}
  );

  const report: AntigravityImportReport = {
    dryRun: Boolean(filters.dryRun),
    root,
    sessionsDiscovered: source.sessionsDiscovered,
    sessionsLoaded: source.sessionsLoaded,
    sessionsFilteredOut: source.sessionsFilteredOut,
    sessionsUnrecognized: source.unrecognized.length,
    unresolvableSessions: source.unresolvableSessions,
    // Shared with the source, so a conversation that fails in `open()` is reported too.
    loadErrors: source.loadErrors,
    unitsTotal: 0,
    unitsImported: 0,
    unitsWouldImport: 0,
    unitsSkipped: 0,
    unitsFailed: 0,
    unitsAlreadyHandled: 0,
    skipReasons: {},
    projects: source.projects,
    units: [],
    unitsHeldBack: source.unitsHeldBack,
    unitsUntimed: source.unitsUntimed,
    unreadableLines: source.unreadableLines,
    unknownTypes: source.unknownTypes,
    noTranscript: source.noTranscript,
  };

  if (filters.skipMemories && !importSkillTurnsOn(filters)) {
    report.unitsTotal = source.unitsKept;
  } else {
    await importHistorySource(source, HOST, deps, filters, report);
  }

  if (deps.profile && !deps.signal?.aborted) {
    const { importProfileFromHistory } = await import("./profile-import.js");
    report.profile = await importProfileFromHistory(source.open(), {
      host: HOST,
      signal: deps.signal,
      dryRun: Boolean(filters.dryRun),
      force: Boolean(filters.force),
      model: deps.profile.model,
      batchSize: deps.profile.batchSize,
      ...(deps.profile.onProgress ? { onProgress: deps.profile.onProgress } : {}),
      ...(deps.profile.onEligiblePrompt ? { onEligiblePrompt: deps.profile.onEligiblePrompt } : {}),
    });
  }

  return report;
}
