import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import type { ImportPathMap } from "./importer.js";

const PROJECT_MARKERS = [".git", "package.json", "pyproject.toml", "Cargo.toml", "go.mod"];
/** Max subdirectories collected per search root when scanning depth 2. */
const MAX_NESTED_PER_ROOT = 200;

/** Common worktree branch/task prefixes after a repository name hyphen. */
const WORKTREE_MARKER =
  /^(feat|fix|chore|refactor|docs|test|deps|exp\d*|v\d+|worktree|branch|pr|wip|hotfix|release|cleanup|worker)(-|$)/i;

export type LocalIgnoreReason = "temporary" | "node_modules" | "app-data" | "skills";

export function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

export function isProject(path: string, projects?: Map<string, boolean>): boolean {
  const cached = projects?.get(path);
  if (cached !== undefined) return cached;
  const found = PROJECT_MARKERS.some((marker) => existsSync(join(path, marker)));
  projects?.set(path, found);
  return found;
}

/** Windows paths can mix `\` and `/`, so both count as a separator here. */
export function isInside(path: string, folder: string): boolean {
  const slashes = (value: string) => value.replace(/\\/g, "/").replace(/\/+$/, "");
  const inner = slashes(path);
  const outer = slashes(folder);
  return inner === outer || inner.startsWith(`${outer}/`);
}

/**
 * The main working tree of a linked Git worktree, from the `gitdir:` line of
 * its `.git` file; the folder itself otherwise. Null when a linked worktree's
 * main tree is gone. Reads one file and starts no `git` process.
 */
export function projectRoot(path: string): string | null {
  let gitFile: string;
  try {
    if (!statSync(join(path, ".git")).isFile()) return path;
    gitFile = readFileSync(join(path, ".git"), "utf8");
  } catch {
    return path;
  }
  const gitdir = /^gitdir:\s*(.+)$/m.exec(gitFile)?.[1]?.trim();
  if (!gitdir) return path;
  const marker = `${sep}.git${sep}worktrees${sep}`;
  const at = resolve(path, gitdir).indexOf(marker);
  if (at < 0) return path;
  const main = resolve(path, gitdir).slice(0, at);
  return isDirectory(main) && isProject(main) ? main : null;
}

/** `remote.origin.url` from a repository's `.git/config`, read without starting `git`. */
export function originUrl(root: string): string | null {
  try {
    const config = readFileSync(join(root, ".git", "config"), "utf8");
    const origin = /\[remote "origin"\]([^[]*)/.exec(config)?.[1] ?? "";
    return /^\s*url\s*=\s*(.+?)\s*$/m.exec(origin)?.[1] ?? null;
  } catch {
    return null;
  }
}

export function childDirectories(parent: string, cache?: Map<string, string[]>): string[] {
  const cached = cache?.get(parent);
  if (cached) return cached;
  let children: string[];
  try {
    children = readdirSync(parent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(parent, entry.name));
  } catch {
    children = [];
  }
  cache?.set(parent, children);
  return children;
}

/** `app` is a leading part of `app`, `app-feat-x`, and `app-feat-x-2`, not of `apple`. */
export function isLeadingPart(candidate: string, name: string): boolean {
  return name === candidate || name.startsWith(`${candidate}-`);
}

function nameParts(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[-_.]+/)
    .filter(Boolean);
}

/**
 * True when every part of `candidate` matches, in order, one part of
 * `missing` or the initials of two or more consecutive parts, and at least two
 * parts match exactly: `om-pi-subagents` for `opinionated-modular-pi-subagents-system`.
 */
export function isRenameOf(candidate: string, missing: string): boolean {
  const want = nameParts(missing);
  let next = 0;
  let exact = 0;
  for (const part of nameParts(candidate)) {
    let matched = false;
    for (let at = next; at < want.length && !matched; at++) {
      if (want[at] === part) {
        exact++;
        next = at + 1;
        matched = true;
        continue;
      }
      for (let end = at + 2; end <= want.length; end++) {
        const initials = want
          .slice(at, end)
          .map((word) => word[0])
          .join("");
        if (initials !== part) continue;
        next = end;
        matched = true;
        break;
      }
    }
    if (!matched) return false;
  }
  return exact >= 2;
}

/** Folders that never hold a project worth mapping. Pure path checks. */
export function notProjectReason(
  missing: string,
  home: string,
  claudeFolder = join(home, ".claude"),
  tempFolder = tmpdir()
): LocalIgnoreReason | null {
  if (missing.split(/[\\/]/).includes("node_modules")) return "node_modules";
  if (isInside(missing, join(home, "Library", "Application Support"))) return "app-data";
  const skills = [join(home, ".agents", "skills"), join(claudeFolder, "skills")];
  if (skills.some((folder) => isInside(missing, folder))) return "skills";
  const temporary = ["/tmp", "/private/tmp", "/private/var/folders", tempFolder];
  // A test home sits inside a temporary folder, so projects under it are not temporary;
  // a temporary folder inside the home folder (Windows, or nested TMPDIR under /tmp) still is.
  const inTemporary = temporary.some(
    (folder) => isInside(missing, folder) && !(isInside(home, folder) && isInside(missing, home))
  );
  return inTemporary ? "temporary" : null;
}

/**
 * Shared hyphen-delimited repository prefix for two sibling directory names.
 * Qualifies when at least two segments match (for example `rag-mcp` from
 * `rag-mcp-feat-a` and `rag-mcp-deps`), or when one segment matches and every
 * non-empty remainder starts with a common worktree marker.
 */
export function commonRepoPrefix(a: string, b: string): string | null {
  const segA = a.split("-").filter(Boolean);
  const segB = b.split("-").filter(Boolean);
  let shared = 0;
  while (shared < segA.length && shared < segB.length && segA[shared] === segB[shared]) {
    shared++;
  }
  if (shared === 0) return null;
  const prefix = segA.slice(0, shared).join("-");
  if (shared >= 2) return prefix;
  const remA = segA.slice(shared).join("-");
  const remB = segB.slice(shared).join("-");
  if ((!remA || WORKTREE_MARKER.test(remA)) && (!remB || WORKTREE_MARKER.test(remB))) {
    return prefix;
  }
  return null;
}

function sharesSavedWorktreeFamily(missingName: string, fromName: string): boolean {
  if (!missingName || !fromName) return false;
  if (missingName === fromName || missingName.startsWith(`${fromName}-`)) return true;
  if (fromName.startsWith(`${missingName}-`)) {
    const rest = fromName.slice(missingName.length + 1);
    return missingName.includes("-") || WORKTREE_MARKER.test(rest);
  }
  return commonRepoPrefix(missingName, fromName) !== null;
}

/**
 * Rule 4: inherit an existing target when a saved map in the same parent folder
 * covers the same repository or a sibling deleted worktree, and all matching
 * saved maps agree on one existing target.
 */
export function savedMapSiblingTarget(
  missing: string,
  savedMaps: readonly ImportPathMap[],
  resolveTarget: (target: string) => string | null
): string | null {
  if (!savedMaps.length) return null;
  const resolvedMissing = resolve(missing);
  const parent = dirname(resolvedMissing);
  const missingName = basename(resolvedMissing);
  const targets = new Set<string>();
  for (const map of savedMaps) {
    const resolvedFrom = resolve(map.from);
    if (dirname(resolvedFrom) !== parent) continue;
    if (!sharesSavedWorktreeFamily(missingName, basename(resolvedFrom))) continue;
    const target = resolveTarget(map.to);
    if (target) targets.add(target);
  }
  return targets.size === 1 ? [...targets][0]! : null;
}

function listNonIgnoredChildren(parent: string): string[] {
  try {
    return readdirSync(parent, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules"
      )
      .map((entry) => join(parent, entry.name));
  } catch {
    return [];
  }
}

/**
 * Depth-1 and bounded depth-2 subdirectories under `parent`. Skips hidden
 * folders and `node_modules`, and does not descend inside Git repositories.
 */
export function nestedCandidateDirectories(
  parent: string,
  cache?: Map<string, string[]>,
  maxDirs = MAX_NESTED_PER_ROOT
): string[] {
  const key = `nested:${parent}`;
  const cached = cache?.get(key);
  if (cached) return cached;
  const result: string[] = [];
  const depth1 = listNonIgnoredChildren(parent);
  for (const dir of depth1) {
    if (result.length >= maxDirs) break;
    result.push(dir);
  }
  for (const dir of depth1) {
    if (result.length >= maxDirs) break;
    if (existsSync(join(dir, ".git"))) continue;
    for (const child of listNonIgnoredChildren(dir)) {
      if (result.length >= maxDirs) break;
      result.push(child);
    }
  }
  cache?.set(key, result);
  return result;
}

export interface KnownProjectMeta {
  path: string;
  remote: string | null;
}

/**
 * Unique existing project directories gathered from known projects and bounded
 * depth-2 folders under their parent directories. Sorted by path.
 */
export function collectExistingKnownProjects(
  known: readonly { path: string; candidates?: readonly string[]; remote?: string | null }[],
  searchRoots: ReadonlySet<string>,
  blocked: ReadonlySet<string>,
  cache?: Map<string, string[]>,
  projects?: Map<string, boolean>
): KnownProjectMeta[] {
  const byPath = new Map<string, string | null>();
  const add = (candidate: string, remote?: string | null) => {
    if (!isDirectory(candidate)) return;
    const root = projectRoot(candidate);
    if (!root) return;
    if (!byPath.has(root) || (!byPath.get(root) && remote)) {
      byPath.set(root, remote ?? originUrl(root));
    }
  };
  for (const project of known) {
    add(project.path, project.remote);
    for (const candidate of project.candidates ?? []) add(candidate, project.remote);
  }
  for (const root of searchRoots) {
    if (blocked.has(root)) continue;
    for (const candidate of nestedCandidateDirectories(root, cache)) {
      if (isProject(candidate, projects)) add(candidate);
    }
  }
  return [...byPath.entries()]
    .map(([path, remote]) => ({ path, remote }))
    .sort((a, b) => a.path.localeCompare(b.path));
}
