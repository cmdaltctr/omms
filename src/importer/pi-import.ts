import { extractScopeFromContainerTag } from "../services/memory-scope.js";
import { getTags } from "../services/tags.js";
import { discoverPiSessions } from "./discovery.js";
import { importDirectory } from "./import-project.js";
import { importSkillTurnsOn, skillTurnsOnly } from "./import-turn-outputs.js";
import {
  buildImportKey,
  importHistorySource,
  projectFilterTag,
  selectImportWindows,
  type ImportFilters,
  type ImportReport,
  type ImportSourceSession,
  type ImporterDeps,
} from "./importer.js";
import {
  extractPiConversationWindows,
  type PiConversationWindow,
  type PiSessionEntry,
} from "./pi-conversation.js";
import type { LoadedPiSession } from "./session-loader.js";

/** Run historical import across Pi sessions under `filters.root`. */
export async function importPiHistory(
  deps: ImporterDeps,
  filters: ImportFilters
): Promise<ImportReport> {
  const dryRun = Boolean(filters.dryRun);
  const pathMaps = filters.pathMaps ?? [];

  const currentTag =
    filters.scope === "current-project" ? projectFilterTag(filters.currentDirectory) : null;

  const discovery = discoverPiSessions({ root: filters.root, maxSessions: filters.maxSessions });

  const report: ImportReport = {
    dryRun,
    root: filters.root ?? "",
    sessionsDiscovered: discovery.sessions.length,
    sessionsLoaded: 0,
    sessionsFilteredOut: 0,
    sessionsUnrecognized: discovery.unrecognized.length,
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
    unitsHeldBack: 0,
    unitsUntimed: 0,
  };
  const selected = filters.selectionKeys ? new Set(filters.selectionKeys) : null;

  const projectAggregates = new Map<
    string,
    { tag: string; hash: string; directory: string; sessions: Set<string>; units: number }
  >();

  interface CandidateUnit {
    session: LoadedPiSession;
    directory: string;
    tag: string;
    hash: string;
    window: PiConversationWindow;
  }
  const candidates: CandidateUnit[] = [];
  const keepMissing = skillTurnsOnly(filters, Boolean(deps.profile));

  for (const discovered of discovery.sessions) {
    if (deps.signal?.aborted) break;
    if (selected && !selected.has(discovered.key)) {
      report.sessionsFilteredOut++;
      continue;
    }
    if (filters.session) {
      const wanted = filters.session;
      if (discovered.sessionId !== wanted && discovered.file !== wanted) {
        report.sessionsFilteredOut++;
        continue;
      }
    }

    let session: LoadedPiSession;
    try {
      session = deps.loadSession(discovered.file);
    } catch (error) {
      report.loadErrors.push({
        file: discovered.file,
        error: error instanceof Error ? error.message : String(error),
      });
      continue;
    }

    // The header ID names the session in the page's list; a file that loads as
    // another session would be imported under keys the user never saw.
    if (discovered.sessionId && discovered.sessionId !== session.sessionId) {
      report.loadErrors.push({
        file: discovered.file,
        error: "Loaded session ID does not match the file header",
      });
      continue;
    }

    const directory = importDirectory(session.cwd, pathMaps, keepMissing);
    if (!directory) {
      report.unresolvableSessions.push({ file: session.sourceFile, cwd: session.cwd });
      continue;
    }

    const tags = getTags(directory);
    if (currentTag && projectFilterTag(directory) !== currentTag) {
      report.sessionsFilteredOut++;
      continue;
    }

    const { hash } = extractScopeFromContainerTag(tags.project.tag);
    report.sessionsLoaded++;

    let aggregate = projectAggregates.get(tags.project.tag);
    if (!aggregate) {
      aggregate = {
        tag: tags.project.tag,
        hash,
        directory,
        sessions: new Set(),
        units: 0,
      };
      projectAggregates.set(tags.project.tag, aggregate);
    }
    aggregate.sessions.add(session.sessionId);

    const windows = selectImportWindows(
      extractPiConversationWindows(session.branch as PiSessionEntry[]),
      filters
    );
    report.unitsHeldBack! += windows.heldBack;
    report.unitsUntimed! += windows.untimed;
    for (const window of windows.kept) {
      const key = buildImportKey(session.sessionId, window);
      if (!key) continue;
      candidates.push({ session, directory, tag: tags.project.tag, hash, window });
      aggregate.units++;
    }
  }

  // One source session per Pi session, so tags resolve once rather than per window.
  const grouped = new Map<string, ImportSourceSession>();
  for (const { session, directory, window } of candidates) {
    const key = `${session.sessionId}\0${session.sourceFile}`;
    const entry = grouped.get(key);
    if (entry) {
      entry.units.push(window);
    } else {
      grouped.set(key, {
        sessionId: session.sessionId,
        directory,
        sourceFile: session.sourceFile,
        units: [window],
      });
    }
  }
  const sourceSessions = [...grouped.values()];

  if (filters.skipMemories && !importSkillTurnsOn(filters)) {
    report.unitsTotal = candidates.length;
  } else {
    await importHistorySource(sourceSessions, "pi", deps, filters, report);
  }

  report.projects = [...projectAggregates.values()].map((aggregate) => ({
    tag: aggregate.tag,
    hash: aggregate.hash,
    directory: aggregate.directory,
    sessions: aggregate.sessions.size,
    units: aggregate.units,
  }));

  if (deps.profile && !deps.signal?.aborted) {
    const { importProfileFromHistory } = await import("./profile-import.js");
    report.profile = await importProfileFromHistory(sourceSessions, {
      host: "pi",
      signal: deps.signal,
      dryRun,
      force: Boolean(filters.force),
      model: deps.profile.model,
      batchSize: deps.profile.batchSize,
      ...(deps.profile.onProgress ? { onProgress: deps.profile.onProgress } : {}),
      ...(deps.profile.onEligiblePrompt ? { onEligiblePrompt: deps.profile.onEligiblePrompt } : {}),
    });
  }

  return report;
}
