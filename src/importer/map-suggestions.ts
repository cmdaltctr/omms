import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, parse, resolve } from "node:path";
import type { UnresolvedDirectory } from "../services/storage/backfill-state.js";
import { HOSTS, type MemoryHost } from "../shared/hosts.js";
import type { ImportPathMap } from "./importer.js";
import {
  childDirectories,
  collectExistingKnownProjects,
  isDirectory,
  isLeadingPart,
  isProject,
  isRenameOf,
  nestedCandidateDirectories,
  notProjectReason,
  originUrl,
  projectRoot,
  savedMapSiblingTarget,
  type KnownProjectMeta,
  type LocalIgnoreReason,
} from "./map-suggestion-rules.js";

export type MapConfidence = "exact" | "name" | "guess";
export type IgnoreReason = LocalIgnoreReason | "ai";
export type MapSuggestion =
  | {
      kind: "map";
      target: string;
      confidence: MapConfidence;
      source?: "local" | "ai";
      reason?: string;
    }
  | { kind: "ignore"; reason: IgnoreReason; source?: "local" | "ai"; detail?: string };
export { isDirectory, projectRoot, type KnownProjectMeta };

/** A project the user has history for. Store projects carry their recorded paths and remote. */
export interface KnownProject {
  path: string;
  /** Other directories the memory store recorded for the same project. */
  candidates?: readonly string[];
  /** The git remote the memory store recorded for the project. */
  remote?: string | null;
}

export interface MapSuggestionContext {
  /** Existing project directories the user has history for; their parents are searched too. */
  knownProjects?: readonly KnownProject[];
  /** Saved directory maps; used to inherit targets for sibling deleted worktrees. */
  savedMaps?: readonly ImportPathMap[];
  /** OpenCode's recorded project worktree for a session directory, read without writing. */
  opencodeWorktree?: (directory: string) => string | null | undefined;
  /** The user's home folder; the search never climbs above it. Defaults to `homedir()`. */
  home?: string;
  /** Claude Code's folder, from `resolveClaudeFolder`. Defaults to `<home>/.claude`. */
  claudeFolder?: string;
  /** Folder listings already read in this request. */
  cache?: Map<string, string[]>;
  /** Project-marker checks already made in this request. */
  projects?: Map<string, boolean>;
  /** Parent folders of the known projects, worked out once per request. */
  searchRoots?: ReadonlySet<string>;
}

/** The one distinct target in `targets`, after resolving linked worktrees; null otherwise. */
function onlyTarget(targets: Iterable<string>, missing: string): string | null {
  const found = new Set<string>();
  for (const target of targets) {
    if (target === missing || !isDirectory(target)) continue;
    const root = projectRoot(target);
    if (root) found.add(root);
  }
  return found.size === 1 ? [...found][0]! : null;
}

/** Rule 2: the one existing project with the git remote the store recorded for `missing`. */
function sameRemote(recorded: string, known: readonly KnownProject[]): string | null {
  // Store paths are resolved; a recorded path may carry a trailing separator.
  const missing = resolve(recorded);
  const remotes = new Set(
    known
      .filter((project) => project.path === missing || project.candidates?.includes(missing))
      .map((project) => project.remote)
      .filter((remote): remote is string => Boolean(remote))
  );
  if (!remotes.size) return null;
  const matches = known.filter((project) => project.remote && remotes.has(project.remote));
  return onlyTarget(
    matches.flatMap((project) => [
      project.path,
      // An older recorded folder may now hold another project, so it must still have the remote.
      ...(project.candidates ?? []).filter((path) => {
        const root = isDirectory(path) ? projectRoot(path) : null;
        return root !== null && originUrl(root) === project.remote;
      }),
    ]),
    missing
  );
}

/**
 * Rule 5: the main repository of a deleted worktree, by the longest leading
 * part of the directory's name or one of its parents' names.
 */
function deletedWorktree(
  missing: string,
  searchRoots: ReadonlySet<string>,
  blocked: ReadonlySet<string>,
  home: string,
  cache?: Map<string, string[]>,
  projects?: Map<string, boolean>
): string | null {
  let ancestor = missing;
  while (dirname(ancestor) !== ancestor && ancestor !== home) {
    const name = basename(ancestor);
    const parents = new Set([dirname(ancestor), ...searchRoots]);
    let best: { name: string; root: string } | null = null;
    for (const parent of parents) {
      if (blocked.has(parent)) continue;
      const candidates =
        parent === home
          ? childDirectories(parent, cache)
          : nestedCandidateDirectories(parent, cache);
      for (const candidate of candidates) {
        if (candidate === ancestor || !isLeadingPart(basename(candidate), name)) continue;
        if (!isProject(candidate, projects)) continue;
        const root = projectRoot(candidate);
        if (!root) continue;
        if (!best || basename(candidate).length > best.name.length) {
          best = { name: basename(candidate), root };
        }
      }
    }
    if (best) return best.root;
    ancestor = dirname(ancestor);
  }
  return null;
}

/** Rule 6: the one project beside `missing` or beside a known project whose name is a rename of it. */
function renameGuess(
  missing: string,
  searchRoots: ReadonlySet<string>,
  blocked: ReadonlySet<string>,
  cache?: Map<string, string[]>,
  projects?: Map<string, boolean>
): string | null {
  const name = basename(missing);
  const candidates: string[] = [];
  for (const parent of new Set([dirname(missing), ...searchRoots])) {
    if (blocked.has(parent)) continue;
    for (const candidate of childDirectories(parent, cache)) {
      if (isRenameOf(basename(candidate), name) && isProject(candidate, projects)) {
        candidates.push(candidate);
      }
    }
  }
  return onlyTarget(candidates, missing);
}

type MapResult = Extract<MapSuggestion, { kind: "map" }>;

/**
 * The parent folders of existing known projects, searched for siblings. The
 * home folder and folders that are not projects (temporary, `node_modules`,
 * app data, skills) are left out: their other children are rarely related.
 */
function searchRootsOf(
  known: readonly KnownProject[],
  home: string,
  claudeFolder?: string
): Set<string> {
  const roots = new Set<string>();
  for (const project of known) {
    if (!isDirectory(project.path)) continue;
    const parent = dirname(project.path);
    if (parent === home || notProjectReason(parent, home, claudeFolder)) continue;
    roots.add(parent);
  }
  return roots;
}

/** Rules 4 to 7 for one missing directory, first result wins. */
function suggestByName(
  missing: string,
  context: MapSuggestionContext,
  home: string
): MapResult | null {
  const savedSibling = savedMapSiblingTarget(missing, context.savedMaps ?? [], (target) =>
    isDirectory(target) ? projectRoot(target) : null
  );
  if (savedSibling) return { kind: "map", target: savedSibling, confidence: "name" };
  const known = context.knownProjects ?? [];
  const searchRoots = context.searchRoots ?? searchRootsOf(known, home, context.claudeFolder);
  // Never list the filesystem root or the folder that holds every home folder,
  // and stop at the home folder itself: broad scans suggest unrelated folders.
  const blocked = new Set([parse(missing).root, dirname(home)]);
  const worktree = deletedWorktree(
    missing,
    searchRoots,
    blocked,
    home,
    context.cache,
    context.projects
  );
  if (worktree) return { kind: "map", target: worktree, confidence: "name" };
  const nestedMatches: string[] = [];
  for (const parent of searchRoots) {
    if (blocked.has(parent)) continue;
    for (const candidate of nestedCandidateDirectories(parent, context.cache)) {
      if (basename(candidate) === basename(missing) && isProject(candidate, context.projects)) {
        nestedMatches.push(candidate);
      }
    }
  }
  const moved = onlyTarget(
    [
      ...known
        .flatMap((project) => [project.path, ...(project.candidates ?? [])])
        .filter((path) => basename(path) === basename(missing)),
      ...nestedMatches,
    ],
    missing
  );
  if (moved) return { kind: "map", target: moved, confidence: "name" };
  const renamed = renameGuess(missing, searchRoots, blocked, context.cache, context.projects);
  if (renamed) return { kind: "map", target: renamed, confidence: "guess" };
  return null;
}

/**
 * Suggest what to do with a directory that no longer exists. Rules run in
 * order and the first result wins: (1) ignore a folder that is not a project,
 * (2) the project with the same stored git remote, (3) OpenCode's recorded
 * project folder, or rules 2 and 4 to 6 on it when it is gone too, (4) the
 * main repository of a deleted worktree, (5) the one known project with the
 * same folder name, (6) a rename guess by name parts and initials. Returns
 * null when no rule gives a result. Reads folders and `.git` files only.
 */
export function suggestMapTarget(
  missing: string,
  context: MapSuggestionContext = {}
): MapSuggestion | null {
  const home = context.home ?? homedir();
  const reason = notProjectReason(missing, home, context.claudeFolder);
  if (reason) return { kind: "ignore", reason };
  const known = context.knownProjects ?? [];
  const byRemote = (path: string): MapResult | null => {
    const target = sameRemote(path, known);
    return target ? { kind: "map", target, confidence: "exact" } : null;
  };
  const remote = byRemote(missing);
  if (remote) return remote;
  const recorded = context.opencodeWorktree?.(missing);
  if (recorded && recorded !== "/" && recorded !== missing) {
    if (isDirectory(recorded)) return { kind: "map", target: recorded, confidence: "exact" };
    // One level deep: the recorded folder is gone too.
    const followed = byRemote(recorded) ?? suggestByName(recorded, context, home);
    if (followed) return followed;
  }
  return suggestByName(missing, context, home);
}

export interface SuggestedDirectory extends UnresolvedDirectory {
  suggestion: MapSuggestion | null;
}

export function suggestMapTargets(
  directories: readonly UnresolvedDirectory[],
  context: MapSuggestionContext = {}
): SuggestedDirectory[] {
  const withCache = {
    ...context,
    cache: context.cache ?? new Map<string, string[]>(),
    projects: context.projects ?? new Map<string, boolean>(),
    searchRoots:
      context.searchRoots ??
      searchRootsOf(context.knownProjects ?? [], context.home ?? homedir(), context.claudeFolder),
  };
  return directories.map((item) => ({
    ...item,
    // Sessions with no recorded directory have nothing to map.
    suggestion: item.directory ? suggestMapTarget(item.directory, withCache) : null,
  }));
}

/**
 * OpenCode's recorded project worktree for each session directory, through
 * the importer's read-only reader. OpenCode's database is never written.
 */
export async function readOpencodeWorktrees(dbPath: string): Promise<Map<string, string>> {
  const { openOpencodeHistory } = await import("./opencode-reader.js");
  const history = await openOpencodeHistory(dbPath);
  try {
    const worktrees = new Map<string, string>();
    for (const session of history.sessions) {
      if (session.recordedDirectory && session.projectWorktree) {
        worktrees.set(session.recordedDirectory, session.projectWorktree);
      }
    }
    return worktrees;
  } finally {
    await history.close();
  }
}

/**
 * The memory store's projects with their recorded paths and git remote, read
 * once through the shard inventory. Empty when there is no store or the read
 * fails, so the other sources still give suggestions. Never creates a store.
 */
export async function readStoreProjects(currentDirectory: string): Promise<KnownProject[]> {
  try {
    const { CONFIG } = await import("../config.js");
    if (!existsSync(join(CONFIG.storagePath, "metadata.db"))) return [];
    const { shardInventoryService } =
      await import("../services/storage/maintenance/shard-inventory-service.js");
    const inventory = await shardInventoryService.listShards(currentDirectory);
    return inventory.shards.flatMap((group) => {
      const candidates = group.projectPathCandidates.map((candidate) => resolve(candidate.path));
      const path = group.projectPath ? resolve(group.projectPath) : candidates[0];
      return path ? [{ path, candidates, remote: group.gitRepoUrl }] : [];
    });
  } catch {
    return [];
  }
}

/**
 * The Directory maps list: saved maps, ignored directories, and each host's
 * unresolved directories from its latest run, with suggestions. Paths and
 * counts only.
 */
export async function directoryMapsView(
  options: {
    opencodeDbPath?: string;
    knownProjects?: readonly KnownProject[];
    home?: string;
  } = {}
) {
  const { CONFIG } = await import("../config.js");
  const { readUnresolvedDirectories } = await import("../services/storage/backfill-state.js");
  const { DEFAULT_OPENCODE_DB } = await import("./opencode-reader.js");
  const { resolveClaudeFolder } = await import("../services/claude-folder.js");
  const claudeFolder = resolveClaudeFolder(CONFIG.claudeConfigDir).folder;
  const saved = new Set(CONFIG.importPathMaps.map((map) => map.from));
  // Older config stubs in tests have no list.
  const ignored = CONFIG.importIgnoredDirectories ?? [];
  const hidden = new Set([...saved, ...ignored].map((path) => resolve(path)));
  let worktrees = new Map<string, string>();
  const dbPath = options.opencodeDbPath ?? DEFAULT_OPENCODE_DB;
  if (existsSync(dbPath)) {
    worktrees = await readOpencodeWorktrees(dbPath).catch(() => new Map<string, string>());
  }
  const knownProjects = [
    ...(options.knownProjects ?? []),
    ...CONFIG.importPathMaps.map((map) => ({ path: map.to })),
    ...[...worktrees.values()].map((path) => ({ path })),
  ];
  const home = options.home ?? homedir();
  const cache = new Map<string, string[]>();
  const projects = new Map<string, boolean>();
  const searchRoots = searchRootsOf(knownProjects, home, claudeFolder);
  const blocked = new Set([parse(home).root, dirname(home)]);
  const { HOST_IMPORTERS } = await import("./host-importers.js");
  const host = async (name: MemoryHost) => {
    const pending = (await readUnresolvedDirectories(name)).filter(
      // Config paths are resolved; a recorded path may carry a trailing separator.
      (item) => !item.directory || !hidden.has(resolve(item.directory))
    );
    return suggestMapTargets(pending, {
      knownProjects,
      savedMaps: CONFIG.importPathMaps,
      home,
      claudeFolder,
      cache,
      projects,
      searchRoots,
      ...(HOST_IMPORTERS[name].worktreeHints
        ? { opencodeWorktree: (dir: string) => worktrees.get(dir) }
        : {}),
    });
  };
  // One host at a time, in registry order, as before.
  const hosts = {} as Record<MemoryHost, Awaited<ReturnType<typeof host>>>;
  for (const name of HOSTS) hosts[name] = await host(name);
  const existingProjects = collectExistingKnownProjects(
    knownProjects,
    searchRoots,
    blocked,
    cache,
    projects
  );
  return {
    saved: CONFIG.importPathMaps,
    ignored,
    knownProjects: existingProjects.map((item) => item.path),
    ...hosts,
  };
}

/** Existing known projects (with git remote URLs) for on-demand Smart resolve. */
export function existingKnownProjectsMeta(
  knownProjects: readonly KnownProject[],
  options: { home?: string; claudeFolder?: string } = {}
): KnownProjectMeta[] {
  const home = options.home ?? homedir();
  const cache = new Map<string, string[]>();
  const projects = new Map<string, boolean>();
  const searchRoots = searchRootsOf(knownProjects, home, options.claudeFolder);
  const blocked = new Set([parse(home).root, dirname(home)]);
  return collectExistingKnownProjects(knownProjects, searchRoots, blocked, cache, projects);
}
