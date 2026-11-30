import { existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { extractScopeFromContainerTag } from "../services/memory-scope.js";
import { readAntigravitySummaries } from "../services/storage/antigravity-summaries-reader.js";
import { lookupAntigravityWorkspaces } from "../services/storage/antigravity-workspaces.js";
import { getTags } from "../services/tags.js";
import {
  buildAntigravityFtsWindows,
  listBrainArtefactFiles,
  loadAntigravityArtefactWindows,
  mergeDuplicateAntigravityCandidate,
  type AntigravityCandidateRecord,
  type AntigravitySourceTier,
} from "./antigravity-artefacts.js";
import {
  ANTIGRAVITY_FULL_TRANSCRIPT,
  antigravityTranscriptFile,
  extractAntigravityWindows,
  parseAntigravityTranscriptLine,
  readAntigravityTranscript,
  type AntigravityConversationWindow,
} from "../core/antigravity-conversation.js";
import { ANTIGRAVITY_APP_FOLDERS, defaultAntigravityRoot } from "../utils/antigravity-paths.js";
import type { UnrecognizedFile } from "./discovery.js";
import { importDirectory } from "./import-project.js";
import {
  countImportableUnits,
  projectFilterTag,
  selectImportWindows,
  type ImportPathMap,
  type ImportProjectReport,
  type ImportSourceSession,
  type ImportWindow,
  type LazyImportSource,
} from "./importer.js";
import { isRealDirectory, readDirectoryEntries } from "./jsonl-reader-fs.js";
import { scanLines } from "../utils/jsonl-head.js";

export type { AntigravitySourceTier };

const HEAD_READ_LIMIT = 1024 * 1024;
const LOGS = join(".system_generated", "logs");

export interface DiscoveredAntigravityConversation {
  file: string;
  key: string;
  sessionId: string;
  cwd: string | null;
  timestamp: number | null;
  tier?: AntigravitySourceTier;
}

export interface AntigravityDiscoveryResult {
  sessions: DiscoveredAntigravityConversation[];
  unrecognized: UnrecognizedFile[];
  noTranscript: number;
}

export interface LoadedAntigravityConversation {
  sessionId: string;
  sourceFile: string;
  windows: Array<AntigravityConversationWindow | ImportWindow>;
  unreadableLines: number;
  unknownTypes: number;
}

export function readAntigravityHistoryWorkspaces(appDir: string): Map<string, string> {
  const workspaces = new Map<string, string>();
  const historyPath = join(appDir, "history.jsonl");
  try {
    const stat = lstatSync(historyPath);
    if (stat.isSymbolicLink() || !stat.isFile()) return workspaces;
    const text = readFileSync(historyPath, "utf8");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const value = JSON.parse(line) as { conversationId?: unknown; workspace?: unknown };
        if (typeof value.conversationId === "string" && typeof value.workspace === "string") {
          if (value.conversationId && value.workspace)
            workspaces.set(value.conversationId, value.workspace);
        }
      } catch {
        // Ignore broken line.
      }
    }
  } catch {
    return workspaces;
  }
  return workspaces;
}

function firstUserTimestamp(file: string): number | null {
  let timestamp: number | null = null;
  scanLines(
    file,
    (line) => {
      const parsed = parseAntigravityTranscriptLine(line);
      if (parsed.status !== "step" || parsed.step.type !== "USER_INPUT") return false;
      const time = Date.parse(parsed.step.created_at ?? "");
      timestamp = Number.isNaN(time) ? null : time;
      return true;
    },
    HEAD_READ_LIMIT
  );
  return timestamp;
}

export interface AntigravityDiscoveryOptions {
  root?: string;
  maxSessions?: number;
}

async function discoverCandidates(options: AntigravityDiscoveryOptions = {}): Promise<{
  candidates: AntigravityCandidateRecord[];
  hooked: Map<string, string>;
  unrecognized: UnrecognizedFile[];
  noTranscript: number;
}> {
  const root = options.root ?? defaultAntigravityRoot();
  const unrecognized: UnrecognizedFile[] = [];
  let noTranscript = 0;
  if (!existsSync(root)) return { candidates: [], hooked: new Map(), unrecognized, noTranscript };

  const deduped = new Map<string, AntigravityCandidateRecord>();
  const add = (candidate: AntigravityCandidateRecord) => {
    const existing = deduped.get(candidate.sessionId);
    deduped.set(
      candidate.sessionId,
      existing ? mergeDuplicateAntigravityCandidate(existing, candidate) : candidate
    );
  };

  const apps = readDirectoryEntries(root, unrecognized)
    .filter((e) => ANTIGRAVITY_APP_FOLDERS.includes(e.name) && isRealDirectory(join(root, e.name)))
    .map((e) => e.name)
    .sort();

  for (const app of apps) {
    const appDir = join(root, app);
    const history = readAntigravityHistoryWorkspaces(appDir);
    const summaries = await readAntigravitySummaries(appDir);
    const seenIds = new Set<string>();
    const brain = join(appDir, "brain");

    for (const entry of readDirectoryEntries(brain, unrecognized)) {
      const convDir = join(brain, entry.name);
      if (!isRealDirectory(convDir)) continue;
      const convId = entry.name;
      seenIds.add(convId);
      const summary = summaries.get(convId) ?? null;
      const summaryWorkspace = summary?.workspaces[0] ?? null;
      const file = antigravityTranscriptFile(join(convDir, LOGS));

      if (file) {
        try {
          const timestamp = firstUserTimestamp(file) ?? summary?.lastModifiedTime ?? null;
          const size = statSync(file).size;
          const isFull = basename(file) === ANTIGRAVITY_FULL_TRANSCRIPT;
          add({
            file,
            key: `${app}/brain/${convId}`,
            sessionId: convId,
            timestamp,
            tierRank: 1,
            tier: "transcript",
            richnessScore: (isFull ? 1_000_000_000 : 0) + size,
            history: history.get(convId) ?? null,
            summaryWorkspace,
            summary,
          });
        } catch (error) {
          unrecognized.push({
            file,
            reason: `unreadable: ${(error as NodeJS.ErrnoException).code ?? "error"}`,
          });
        }
        continue;
      }

      const artefacts = listBrainArtefactFiles(convDir);
      if (artefacts.length > 0) {
        const earliestTs = artefacts.reduce<number | null>(
          (min, item) =>
            item.timestamp === null
              ? min
              : min === null
                ? item.timestamp
                : Math.min(min, item.timestamp),
          null
        );
        add({
          file: convDir,
          key: `${app}/brain/${convId}`,
          sessionId: convId,
          timestamp: earliestTs ?? summary?.lastModifiedTime ?? null,
          tierRank: 2,
          tier: "artefacts",
          richnessScore: artefacts.length,
          history: history.get(convId) ?? null,
          summaryWorkspace,
          summary,
        });
        continue;
      }

      if (summary && summary.ftsChunks.length > 0) {
        add({
          file: join(appDir, "conversation_summaries.db"),
          key: `${app}/summaries/${convId}`,
          sessionId: convId,
          timestamp: summary.lastModifiedTime,
          tierRank: 3,
          tier: "fts",
          richnessScore: summary.ftsChunks.length,
          history: history.get(convId) ?? null,
          summaryWorkspace,
          summary,
        });
        continue;
      }

      noTranscript++;
      unrecognized.push({ file: convDir, reason: "no transcript" });
    }

    for (const [convId, summary] of summaries) {
      if (seenIds.has(convId) || summary.ftsChunks.length === 0) continue;
      add({
        file: join(appDir, "conversation_summaries.db"),
        key: `${app}/summaries/${convId}`,
        sessionId: convId,
        timestamp: summary.lastModifiedTime,
        tierRank: 3,
        tier: "fts",
        richnessScore: summary.ftsChunks.length,
        history: history.get(convId) ?? null,
        summaryWorkspace: summary.workspaces[0] ?? null,
        summary,
      });
    }
  }

  const candidates = [...deduped.values()].sort(
    (a, b) => (a.timestamp ?? Infinity) - (b.timestamp ?? Infinity)
  );
  const hooked = await lookupAntigravityWorkspaces(candidates.map((item) => item.sessionId));
  return { candidates, hooked, unrecognized, noTranscript };
}

export async function discoverAntigravityConversations(
  options: AntigravityDiscoveryOptions = {}
): Promise<AntigravityDiscoveryResult> {
  const { candidates, hooked, unrecognized, noTranscript } = await discoverCandidates(options);
  let sessions: DiscoveredAntigravityConversation[] = candidates.map((item) => ({
    file: item.file,
    key: item.key,
    sessionId: item.sessionId,
    cwd: hooked.get(item.sessionId) ?? item.history ?? item.summaryWorkspace ?? null,
    timestamp: item.timestamp,
    ...(item.tier && item.tier !== "transcript" ? { tier: item.tier } : {}),
  }));
  if (options.maxSessions !== undefined && options.maxSessions >= 0) {
    sessions = sessions.slice(0, options.maxSessions);
  }
  return { sessions, unrecognized, noTranscript };
}

export function loadAntigravityConversation(
  file: string,
  conversationId: string
): LoadedAntigravityConversation {
  const parsed = readAntigravityTranscript(file);
  return {
    sessionId: conversationId,
    sourceFile: file,
    windows: extractAntigravityWindows(parsed.steps, conversationId),
    unreadableLines: parsed.unreadableLines,
    unknownTypes: parsed.unknownTypes,
  };
}

export interface AntigravityHistoryOptions {
  root?: string;
  since?: number;
  until?: number;
  cutoff?: number;
  session?: string;
  selectionKeys?: string[];
  maxSessions?: number;
  pathMaps?: ImportPathMap[];
  project?: string;
  keepMissingFolders?: boolean;
  signal?: AbortSignal;
}

export interface AntigravityHistoryDeps {
  loadSession?: (file: string, conversationId: string) => LoadedAntigravityConversation;
}

export interface AntigravityHistorySource extends LazyImportSource {
  sessionsDiscovered: number;
  sessionsLoaded: number;
  sessionsFilteredOut: number;
  unrecognized: UnrecognizedFile[];
  unresolvableSessions: Array<{ file: string; cwd: string | null }>;
  loadErrors: Array<{ file: string; error: string }>;
  projects: ImportProjectReport[];
  unitsKept: number;
  unitsHeldBack: number;
  unitsUntimed: number;
  unreadableLines: number;
  unknownTypes: number;
  noTranscript: number;
}

const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

function loadCandidateSession(
  candidate: AntigravityCandidateRecord,
  loadTranscript: (file: string, conversationId: string) => LoadedAntigravityConversation
): LoadedAntigravityConversation {
  if (candidate.tier === "transcript") return loadTranscript(candidate.file, candidate.sessionId);
  if (candidate.tier === "artefacts") {
    return {
      sessionId: candidate.sessionId,
      sourceFile: candidate.file,
      windows: loadAntigravityArtefactWindows(
        candidate.file,
        candidate.sessionId,
        candidate.summary?.title
      ),
      unreadableLines: 0,
      unknownTypes: 0,
    };
  }
  const summary = candidate.summary!;
  return {
    sessionId: candidate.sessionId,
    sourceFile: candidate.file,
    windows: buildAntigravityFtsWindows(
      summary.ftsChunks,
      candidate.sessionId,
      summary.title,
      summary.lastModifiedTime
    ),
    unreadableLines: 0,
    unknownTypes: 0,
  };
}

export async function openAntigravityHistorySource(
  options: AntigravityHistoryOptions = {},
  deps: AntigravityHistoryDeps = {}
): Promise<AntigravityHistorySource> {
  const loadSession = deps.loadSession ?? loadAntigravityConversation;
  const discovery = await discoverCandidates(
    options.root !== undefined ? { root: options.root } : {}
  );
  const candidates =
    options.maxSessions !== undefined && options.maxSessions >= 0
      ? discovery.candidates.slice(0, options.maxSessions)
      : discovery.candidates;
  const selectedKeys = options.selectionKeys ? new Set(options.selectionKeys) : null;
  const projectTag = options.project ? projectFilterTag(options.project) : null;
  const source: AntigravityHistorySource = {
    total: 0,
    open: () => sessions(),
    sessionsDiscovered: candidates.length,
    sessionsLoaded: 0,
    sessionsFilteredOut: 0,
    unrecognized: discovery.unrecognized,
    unresolvableSessions: [],
    loadErrors: [],
    projects: [],
    unitsKept: 0,
    unitsHeldBack: 0,
    unitsUntimed: 0,
    unreadableLines: 0,
    unknownTypes: 0,
    noTranscript: discovery.noTranscript,
  };

  const selected: Array<{ candidate: AntigravityCandidateRecord; directory: string }> = [];
  for (const found of candidates) {
    const cwd =
      discovery.hooked.get(found.sessionId) ?? found.history ?? found.summaryWorkspace ?? null;
    const wanted =
      (!selectedKeys || selectedKeys.has(found.key)) &&
      (!options.session || options.session === found.sessionId || options.session === found.file);
    if (!wanted) {
      source.sessionsFilteredOut++;
      continue;
    }
    const directory = importDirectory(
      cwd,
      options.pathMaps ?? [],
      options.keepMissingFolders === true
    );
    if (!directory) {
      source.unresolvableSessions.push({ file: found.file, cwd });
      continue;
    }
    if (projectTag && projectFilterTag(directory) !== projectTag) {
      source.sessionsFilteredOut++;
      continue;
    }
    selected.push({ candidate: found, directory });
  }

  const build = (session: LoadedAntigravityConversation, directory: string) => {
    const windows = selectImportWindows(session.windows, options);
    return {
      built: {
        sessionId: session.sessionId,
        directory,
        sourceFile: session.sourceFile,
        units: windows.kept,
      } satisfies ImportSourceSession,
      windows,
    };
  };

  const projects = new Map<string, ImportProjectReport>();
  const counted: typeof selected = [];
  for (const item of selected) {
    if (options.signal?.aborted) break;
    let session: LoadedAntigravityConversation;
    try {
      session = loadCandidateSession(item.candidate, loadSession);
    } catch (error) {
      source.loadErrors.push({ file: item.candidate.file, error: errorMessage(error) });
      continue;
    }
    const { built, windows } = build(session, item.directory);
    const tag = getTags(item.directory).project.tag;
    const project = projects.get(tag) ?? {
      tag,
      hash: extractScopeFromContainerTag(tag).hash,
      directory: item.directory,
      sessions: 0,
      units: 0,
    };
    project.sessions++;
    project.units += windows.kept.length;
    projects.set(tag, project);
    source.total += countImportableUnits(built, "antigravity", options);
    source.unitsKept += windows.kept.length;
    source.unitsHeldBack += windows.heldBack;
    source.unitsUntimed += windows.untimed;
    source.unreadableLines += session.unreadableLines;
    source.unknownTypes += session.unknownTypes;
    source.sessionsLoaded++;
    counted.push(item);
    await yieldToEventLoop();
  }
  source.projects = [...projects.values()];

  async function* sessions(): AsyncGenerator<ImportSourceSession> {
    for (const item of counted) {
      if (options.signal?.aborted) return;
      await yieldToEventLoop();
      let session: LoadedAntigravityConversation;
      try {
        session = loadCandidateSession(item.candidate, loadSession);
      } catch (error) {
        source.loadErrors.push({ file: item.candidate.file, error: errorMessage(error) });
        continue;
      }
      yield build(session, item.directory).built;
    }
  }

  return source;
}
