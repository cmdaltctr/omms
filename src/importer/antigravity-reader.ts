import { existsSync, readFileSync, readdirSync } from "node:fs";
import type { Dirent } from "node:fs";
import { join } from "node:path";
import { extractScopeFromContainerTag } from "../services/memory-scope.js";
import { lookupAntigravityWorkspaces } from "../services/storage/antigravity-workspaces.js";
import { getTags } from "../services/tags.js";
import {
  antigravityTranscriptFile,
  extractAntigravityWindows,
  parseAntigravityTranscriptLine,
  readAntigravityTranscript,
  type AntigravityConversationWindow,
} from "./antigravity-conversation.js";
import { ANTIGRAVITY_APP_FOLDERS, defaultAntigravityRoot } from "./antigravity-paths.js";
import type { UnrecognizedFile } from "./discovery.js";
import { importDirectory } from "./import-project.js";
import {
  countImportableUnits,
  projectFilterTag,
  selectImportWindows,
  type ImportPathMap,
  type ImportProjectReport,
  type ImportSourceSession,
  type LazyImportSource,
} from "./importer.js";
import { scanLines } from "./jsonl-head.js";

/**
 * Discovery and loading of Antigravity conversations for the history import.
 * Read-only: OMMS never writes to an Antigravity folder.
 *
 * The root (default `~/.gemini`) holds one app data folder per surface
 * (`antigravity`, `antigravity-cli`, `antigravity-ide`). Each keeps one
 * `brain/<conversationId>/` folder per conversation, with the transcript in
 * `.system_generated/logs/`. The transcript does not name the project folder,
 * so it comes from a live hook record, then from the surface's `history.jsonl`.
 */

const HEAD_READ_LIMIT = 1024 * 1024;
const LOGS = join(".system_generated", "logs");

export interface DiscoveredAntigravityConversation {
  file: string;
  /** `<app data folder>/brain/<conversationId>`, with `/` separators. */
  key: string;
  sessionId: string;
  /** The project folder from a hook record or `history.jsonl`, or null when unknown. */
  cwd: string | null;
  /** First user step's time in epoch ms, when present. */
  timestamp: number | null;
}

export interface AntigravityDiscoveryResult {
  sessions: DiscoveredAntigravityConversation[];
  unrecognized: UnrecognizedFile[];
  /** Brain folders with neither transcript file. */
  noTranscript: number;
}

export interface LoadedAntigravityConversation {
  sessionId: string;
  sourceFile: string;
  windows: AntigravityConversationWindow[];
  unreadableLines: number;
  unknownTypes: number;
}

/** A missing folder is empty. Any other read error is reported, not hidden. */
function readEntries(dir: string, unrecognized: UnrecognizedFile[]): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT")
      unrecognized.push({ file: dir, reason: `unreadable: ${code ?? "error"}` });
    return [];
  }
}

/**
 * The workspace of each conversation that a `history.jsonl` line names. A later
 * line wins. Lines without a `conversationId` cannot name a conversation.
 */
export function readAntigravityHistoryWorkspaces(appDir: string): Map<string, string> {
  const workspaces = new Map<string, string>();
  let text: string;
  try {
    text = readFileSync(join(appDir, "history.jsonl"), "utf8");
  } catch {
    return workspaces;
  }
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const value = JSON.parse(line) as { conversationId?: unknown; workspace?: unknown };
      if (typeof value.conversationId === "string" && typeof value.workspace === "string") {
        if (value.conversationId && value.workspace) {
          workspaces.set(value.conversationId, value.workspace);
        }
      }
    } catch {
      // A broken line names no conversation.
    }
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

/** List the conversations under a Gemini folder, oldest first, with their project folders. */
export async function discoverAntigravityConversations(
  options: AntigravityDiscoveryOptions = {}
): Promise<AntigravityDiscoveryResult> {
  const root = options.root ?? defaultAntigravityRoot();
  const result: AntigravityDiscoveryResult = { sessions: [], unrecognized: [], noTranscript: 0 };
  if (!existsSync(root)) return result;
  const found: Array<Omit<DiscoveredAntigravityConversation, "cwd"> & { history: string | null }> =
    [];
  const apps = readEntries(root, result.unrecognized)
    .filter((entry) => entry.isDirectory() && ANTIGRAVITY_APP_FOLDERS.includes(entry.name))
    .map((entry) => entry.name)
    .sort();
  for (const app of apps) {
    const appDir = join(root, app);
    const history = readAntigravityHistoryWorkspaces(appDir);
    const brain = join(appDir, "brain");
    for (const entry of readEntries(brain, result.unrecognized)) {
      if (!entry.isDirectory()) continue;
      const file = antigravityTranscriptFile(join(brain, entry.name, LOGS));
      if (!file) {
        result.noTranscript++;
        result.unrecognized.push({ file: join(brain, entry.name), reason: "no transcript" });
        continue;
      }
      let timestamp: number | null;
      try {
        timestamp = firstUserTimestamp(file);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? "error";
        result.unrecognized.push({ file, reason: `unreadable: ${code}` });
        continue;
      }
      found.push({
        file,
        key: `${app}/brain/${entry.name}`,
        sessionId: entry.name,
        timestamp,
        history: history.get(entry.name) ?? null,
      });
    }
  }
  const hooked = await lookupAntigravityWorkspaces(found.map((item) => item.sessionId));
  result.sessions = found
    .map(({ history, ...item }) => ({ ...item, cwd: hooked.get(item.sessionId) ?? history }))
    .sort((a, b) => (a.timestamp ?? Infinity) - (b.timestamp ?? Infinity));
  if (options.maxSessions !== undefined && options.maxSessions >= 0) {
    result.sessions = result.sessions.slice(0, options.maxSessions);
  }
  return result;
}

/** Parse one conversation into capture windows. Throws when the file cannot be read. */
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
  /** One conversation, by id or transcript path. */
  session?: string;
  selectionKeys?: string[];
  maxSessions?: number;
  pathMaps?: ImportPathMap[];
  /** Keep only conversations of this project directory (current-project scope). */
  project?: string;
  /** A skills-only run keeps a conversation whose folder is gone, under its recorded path. */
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Discover conversations and return them as a `LazyImportSource`, the same
 * shape as the Claude Code reader: a counting pass for the totals, then
 * `open()` loads each conversation again, one at a time.
 */
export async function openAntigravityHistorySource(
  options: AntigravityHistoryOptions = {},
  deps: AntigravityHistoryDeps = {}
): Promise<AntigravityHistorySource> {
  const loadSession = deps.loadSession ?? loadAntigravityConversation;
  const discovery = await discoverAntigravityConversations({
    ...(options.root !== undefined ? { root: options.root } : {}),
    ...(options.maxSessions !== undefined ? { maxSessions: options.maxSessions } : {}),
  });
  const selectedKeys = options.selectionKeys ? new Set(options.selectionKeys) : null;
  const projectTag = options.project ? projectFilterTag(options.project) : null;
  const source: AntigravityHistorySource = {
    total: 0,
    open: () => sessions(),
    sessionsDiscovered: discovery.sessions.length,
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

  const selected: Array<{ file: string; sessionId: string; directory: string }> = [];
  for (const found of discovery.sessions) {
    const wanted =
      (!selectedKeys || selectedKeys.has(found.key)) &&
      (!options.session || options.session === found.sessionId || options.session === found.file);
    if (!wanted) {
      source.sessionsFilteredOut++;
      continue;
    }
    const directory = importDirectory(
      found.cwd,
      options.pathMaps ?? [],
      options.keepMissingFolders === true
    );
    if (!directory) {
      source.unresolvableSessions.push({ file: found.file, cwd: found.cwd });
      continue;
    }
    if (projectTag && projectFilterTag(directory) !== projectTag) {
      source.sessionsFilteredOut++;
      continue;
    }
    selected.push({ file: found.file, sessionId: found.sessionId, directory });
  }

  const build = (session: LoadedAntigravityConversation, directory: string) => {
    const windows = selectImportWindows(session.windows, options);
    const built: ImportSourceSession = {
      sessionId: session.sessionId,
      directory,
      sourceFile: session.sourceFile,
      units: windows.kept,
    };
    return { built, windows };
  };

  const projects = new Map<string, ImportProjectReport>();
  const counted: typeof selected = [];
  for (const item of selected) {
    if (options.signal?.aborted) break;
    let session: LoadedAntigravityConversation;
    try {
      session = loadSession(item.file, item.sessionId);
    } catch (error) {
      source.loadErrors.push({ file: item.file, error: errorMessage(error) });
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
    // Each conversation id appears once, so a plain count is the session count.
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
        session = loadSession(item.file, item.sessionId);
      } catch (error) {
        // The file changed or vanished after the counting pass.
        source.loadErrors.push({ file: item.file, error: errorMessage(error) });
        continue;
      }
      yield build(session, item.directory).built;
    }
  }

  return source;
}
