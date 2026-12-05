import { statSync } from "node:fs";
import { basename, dirname, isAbsolute, relative } from "node:path";
import {
  recordedSkillPaths,
  relinkSkillPaths,
  type SkillPathMove,
} from "../storage/skills/relink.js";
import type { SkillStore } from "../storage/skills/store.js";
import { log } from "../logger.js";
import { archivedExclusions, archivedPrefixes } from "./archive-rule.js";
import { realPathOrSelf } from "./skill-folders.js";
import { freshSkillIndex, getSkillIndex, type SkillIndex } from "./skill-index.js";

/*
 * A skill folder moved inside a watched folder, for example into a vendor
 * subfolder, keeps its recorded uses, proposals, versions, mode and lock.
 * Every query matches a recorded path to the index exactly, so the recorded
 * paths move with the skill instead.
 */

const isInside = (folder: string, path: string): boolean => {
  const rel = relative(folder, path);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
};

const folderName = (skillPath: string): string => basename(dirname(skillPath));

/**
 * Whether a path may still exist. Only a definite "not found" counts as gone:
 * a permission or disk error keeps the recorded history where it is.
 */
export function mayExist(path: string): boolean {
  try {
    statSync(path);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    return code !== "ENOENT" && code !== "ENOTDIR";
  }
}

/**
 * The recorded paths that moved, each with its new path. A path moved when
 * its file is gone, it sat inside a watched folder that still exists, it is
 * not an archived skill, and exactly one watched skill has its folder name.
 * A path recorded through a folder's real path (as an apply saves it) moves
 * to the new skill's real path, so each table keeps the form it stored.
 */
export function movedSkillPaths(
  index: SkillIndex,
  recorded: readonly string[],
  exists: (path: string) => boolean = mayExist
): SkillPathMove[] {
  const indexed = new Set(index.entries.map((e) => e.path));
  const byFolderName = new Map<string, string[]>();
  for (const { path } of index.entries) {
    const name = folderName(path);
    byFolderName.set(name, [...(byFolderName.get(name) ?? []), path]);
  }
  const folders = index.folders.filter(exists);
  const realFolders = folders.map(realPathOrSelf);
  const archived = archivedPrefixes(index.folders, exists);
  const activeNames = new Set(index.entries.map((e) => e.name));
  const excluded = new Set(archivedExclusions(index.folders, activeNames, exists).paths);
  const moves: SkillPathMove[] = [];
  for (const from of recorded) {
    if (indexed.has(from) || excluded.has(from) || exists(from)) continue;
    if (archived.some((prefix) => from.startsWith(prefix))) continue;
    const lexical = folders.some((folder) => isInside(folder, from));
    if (!lexical && !realFolders.some((folder) => isInside(folder, from))) continue;
    const targets = byFolderName.get(folderName(from)) ?? [];
    if (targets.length !== 1) continue;
    moves.push({ from, to: lexical ? targets[0]! : realPathOrSelf(targets[0]!) });
  }
  return moves;
}

/** Runs one at a time in this process, so two relinks never write at once. */
let queue: Promise<unknown> = Promise.resolve();
/** Runs queued and not started yet, by store file and folders. A new caller joins one. */
const waiting = new Map<string, Promise<boolean>>();
/** Indexes a successful relink walked, with its store file and the time it finished. */
const relinkedAt = new WeakMap<object, { file: string; at: number }>();
/**
 * A caller given an index that a relink walked this recently skips another walk:
 * the dispatcher relinks first, then hands the same index to the reads.
 */
const JUST_RELINKED_MS = 1000;

async function relinkOnce(store: SkillStore, folders: readonly string[]): Promise<boolean> {
  try {
    // A fresh walk, never the cached index: a move inside the cache minute must count.
    // It also replaces the cached index, so later reads match the relinked paths.
    const index = freshSkillIndex(folders);
    await relinkSkillPaths(store, movedSkillPaths(index, await recordedSkillPaths(store)));
    relinkedAt.set(index, { file: store.filePath(), at: Date.now() });
    return true;
  } catch (error) {
    // The read goes on with the paths as stored; the next call tries again.
    try {
      log("Skill path relink failed", { error: (error as Error)?.name ?? "error" }, "warn");
    } catch {
      // A log that cannot be written (a full disk) must not break the queue.
    }
    return false;
  }
}

/**
 * Moves the recorded paths of moved skills to their new paths, checked against
 * the folders as they are now. Call before work that matches recorded paths.
 * Never rejects; gives false when the run failed, so a caller can skip work
 * that needs it, such as pruning stale locks.
 */
export function relinkMovedSkills(
  store: SkillStore,
  index: { readonly folders: readonly string[] }
): Promise<boolean> {
  const seen = relinkedAt.get(index);
  if (seen?.file === store.filePath() && Date.now() - seen.at < JUST_RELINKED_MS) {
    return Promise.resolve(true);
  }
  const key = JSON.stringify([store.filePath(), index.folders]);
  const queued = waiting.get(key);
  if (queued) return queued;
  const run = queue.then(() => {
    waiting.delete(key);
    return relinkOnce(store, index.folders);
  });
  waiting.set(key, run);
  queue = run;
  return run;
}

/**
 * The skill index for `folders`, after the recorded paths of moved skills
 * follow them. The operation and web route dispatchers call this once per
 * request, so every mode and route reads moved paths.
 */
export async function relinkedSkillIndex(
  store: SkillStore,
  folders: readonly string[],
  now = Date.now()
): Promise<SkillIndex> {
  await relinkMovedSkills(store, { folders });
  return getSkillIndex(folders, now);
}
