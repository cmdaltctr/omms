import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { realPathOrSelf } from "./skill-folders.js";

/** Fixed subfolder name for archived skills inside each watched folder. */
export const ARCHIVED_FOLDER_NAME = "archived";
/** Renamed skill file inside an archived skill folder so no host loader discovers it. */
export const ARCHIVED_SKILL_FILE = "SKILL.md.archived";
/** Sidecar metadata written beside `SKILL.md.archived`. */
export const ARCHIVED_META_FILE = ".omms-archived.json";

/**
 * True when `dir` is the direct `archived` child of `watchedFolder` and does
 * not itself hold a `SKILL.md` (which would make it a real skill named `archived`).
 */
export function isArchivedFolder(
  dir: string,
  watchedFolder: string,
  exists: (path: string) => boolean = existsSync
): boolean {
  const target = resolve(watchedFolder, ARCHIVED_FOLDER_NAME);
  if (resolve(dir) !== target) return false;
  return !exists(join(target, "SKILL.md"));
}

/** True when `filePath` sits inside the active `archived/` subfolder of `watchedFolder`. */
export function isInsideArchivedFolder(
  filePath: string,
  watchedFolder: string,
  exists: (path: string) => boolean = existsSync
): boolean {
  const archivedDir = resolve(watchedFolder, ARCHIVED_FOLDER_NAME);
  if (!isArchivedFolder(archivedDir, watchedFolder, exists)) return false;
  const resolved = resolve(filePath);
  const real = realPathOrSelf(resolved);
  const realArchived = realPathOrSelf(archivedDir);
  const prefix = archivedDir.endsWith(sep) ? archivedDir : archivedDir + sep;
  const realPrefix = realArchived.endsWith(sep) ? realArchived : realArchived + sep;
  return resolved.startsWith(prefix) || real.startsWith(realPrefix);
}

/** Path prefixes (`<watched>/archived/` and its real path) for every watched folder that can archive. */
export function archivedPrefixes(
  folders: readonly string[],
  exists: (path: string) => boolean = existsSync
): string[] {
  const prefixes = new Set<string>();
  for (const folder of folders) {
    const archivedDir = resolve(folder, ARCHIVED_FOLDER_NAME);
    if (!isArchivedFolder(archivedDir, folder, exists)) continue;
    prefixes.add(archivedDir.endsWith(sep) ? archivedDir : archivedDir + sep);
    const real = realPathOrSelf(archivedDir);
    prefixes.add(real.endsWith(sep) ? real : real + sep);
  }
  return [...prefixes];
}

/** One archived skill folder: a direct child of `archived/`, or a child of a group folder. */
export interface ArchivedEntryRef {
  dir: string;
  /** Folder name of the skill entry itself (never includes the group). */
  name: string;
  /** Folder name of the group, when the entry sits in `archived/<group>/`. */
  group?: string;
}

/** True when `dir` is a skill entry: it holds `SKILL.md.archived`, `SKILL.md` or the sidecar. */
export function isSkillEntryDir(
  dir: string,
  exists: (path: string) => boolean = existsSync
): boolean {
  return [ARCHIVED_SKILL_FILE, "SKILL.md", ARCHIVED_META_FILE].some((file) =>
    exists(join(dir, file))
  );
}

function realSubfolders(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((name) => {
    try {
      const stat = lstatSync(join(dir, name));
      return stat.isDirectory() && !stat.isSymbolicLink();
    } catch {
      return false;
    }
  });
}

/**
 * Entry-or-group walk of `archivedDir`. A direct child is a skill entry when
 * `isSkillEntryDir` holds; otherwise it is a group folder whose direct children that are
 * skill entries count as entries too. Never reads deeper. Symlinked folders are skipped.
 */
export function walkArchivedEntries(
  archivedDir: string,
  exists: (path: string) => boolean = existsSync
): ArchivedEntryRef[] {
  const refs: ArchivedEntryRef[] = [];
  for (const child of realSubfolders(archivedDir)) {
    const childDir = join(archivedDir, child);
    if (isSkillEntryDir(childDir, exists)) {
      refs.push({ dir: childDir, name: child });
      continue;
    }
    for (const inner of realSubfolders(childDir)) {
      const innerDir = join(childDir, inner);
      if (isSkillEntryDir(innerDir, exists))
        refs.push({ dir: innerDir, name: inner, group: child });
    }
  }
  return refs;
}

/**
 * Paths and names belonging to currently archived skills, read from each watched
 * folder's `archived/` directory (sidecars + by-hand entries). Excluding these
 * in `USES_CTES` keeps an archived skill's past uses out of ranking and activity
 * until the skill is restored (ADR-057).
 */
export function archivedExclusions(
  folders: readonly string[],
  activeNames: ReadonlySet<string>,
  exists: (path: string) => boolean = existsSync
): { paths: string[]; names: string[] } {
  const paths = new Set<string>();
  const names = new Set<string>();
  const addSkillDir = (dir: string) => {
    const resolved = resolve(dir);
    paths.add(join(resolved, "SKILL.md"));
    paths.add(join(realPathOrSelf(resolved), "SKILL.md"));
  };
  for (const folder of folders) {
    const archivedDir = resolve(folder, ARCHIVED_FOLDER_NAME);
    if (!isArchivedFolder(archivedDir, folder, exists) || !exists(archivedDir)) continue;
    try {
      const dirStat = lstatSync(archivedDir);
      if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) continue;
    } catch {
      continue;
    }
    for (const { dir: entryDir, name: child } of walkArchivedEntries(archivedDir, exists)) {
      type ArchivedSidecar = {
        name?: unknown;
        originalPath?: unknown;
        indexedPath?: unknown;
        links?: unknown;
      };
      let sidecar: ArchivedSidecar | null = null;
      const metaFile = join(entryDir, ARCHIVED_META_FILE);
      if (exists(metaFile)) {
        try {
          const parsed: unknown = JSON.parse(readFileSync(metaFile, "utf8"));
          sidecar = parsed && typeof parsed === "object" ? (parsed as ArchivedSidecar) : null;
        } catch {
          sidecar = null;
        }
      }
      if (sidecar) {
        if (typeof sidecar.originalPath === "string" && sidecar.originalPath) {
          addSkillDir(sidecar.originalPath);
        }
        if (typeof sidecar.indexedPath === "string" && sidecar.indexedPath) {
          paths.add(resolve(sidecar.indexedPath));
        }
        if (Array.isArray(sidecar.links)) {
          for (const link of sidecar.links) {
            if (typeof link === "string" && link) addSkillDir(link);
          }
        }
        if (typeof sidecar.name === "string" && sidecar.name && !activeNames.has(sidecar.name)) {
          names.add(sidecar.name);
        }
      } else {
        addSkillDir(join(resolve(folder), child));
        if (!activeNames.has(child)) names.add(child);
      }
    }
  }
  return { paths: [...paths], names: [...names] };
}

/**
 * Encodes the skill index, the watched folders' `archived/` prefixes, and the
 * original paths/names of currently archived skills for `USES_CTES`. Keeping
 * all of them in the one JSON argument leaves every query's signature unchanged.
 */
export function indexPayloadJson(index: {
  folders: readonly string[];
  entries: ReadonlyArray<{ name: string; path: string }>;
}): string {
  const items: Array<
    | { name: string; path: string }
    | { archived: string }
    | { excluded: string }
    | { excludedName: string }
  > = index.entries.map((e) => ({ name: e.name, path: e.path }));
  for (const prefix of archivedPrefixes(index.folders)) {
    items.push({ archived: prefix });
  }
  const activeNames = new Set(index.entries.map((e) => e.name));
  const excluded = archivedExclusions(index.folders, activeNames);
  for (const path of excluded.paths) items.push({ excluded: path });
  for (const name of excluded.names) items.push({ excludedName: name });
  return JSON.stringify(items);
}
