import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { log } from "../logger.js";
import { ARCHIVED_FOLDER_NAME, ARCHIVED_META_FILE, ARCHIVED_SKILL_FILE } from "./archive-rule.js";
import {
  checkGroupTarget,
  readArchivedEntries,
  removeEmptyGroupFolder,
  validateGroupName,
} from "./skill-archive-groups.js";
import {
  blockReasonMessage,
  countTree,
  displayWithRealHome,
  findLinksTo,
  isSymlinkPath,
  isUnder,
  makeArchiveId,
  moveDirectory,
  pickUniqueTarget,
  writeJsonAtomic,
  type ArchiveBlockCode,
  type ArchivedSkillEntry,
  type ArchiveOpCode,
  type ArchiveOptions,
  type SkillArchivePreview,
} from "./skill-archive-fs.js";
export {
  blockReasonMessage,
  type ArchiveBlockCode,
  type ArchivedSkillEntry,
  type ArchiveOpCode,
  type ArchiveOptions,
  type SkillArchivePreview,
};
import { realPathOrSelf } from "./skill-folders.js";
import {
  clearSkillIndexCache,
  readFrontMatter,
  type SkillIndex,
  type SkillIndexEntry,
} from "./skill-index.js";

/**
 * Archive, restore and delete skills inside watched folders (ADR-057, design.md
 * decision 12). Never imports `CONFIG`: callers pass the watched folders and
 * skill index. Logs reason codes and counts only.
 */

interface ArchiveSidecar {
  version: 1;
  name: string;
  originalPath: string;
  indexedPath: string;
  archivedAt: number;
  files: number;
  links: string[];
  group?: string;
}

interface ResolvedTarget {
  entry: SkillIndexEntry;
  realDir: string;
  homeFolder: string | null;
  blocked: ArchiveBlockCode | null;
}

function resolveTarget(
  skillPath: string,
  folders: readonly string[],
  index: SkillIndex,
  forArchive: boolean
): ResolvedTarget | { error: ArchiveBlockCode } {
  const entry = index.entries.find((e) => e.path === skillPath);
  if (!entry) return { error: "not-indexed" };
  const indexedDir = dirname(entry.path);
  if (!existsSync(entry.path) || !existsSync(indexedDir)) return { error: "not-found" };

  const realDir = realPathOrSelf(indexedDir);
  const realSkillFile = realPathOrSelf(entry.path);
  const watchedReal = folders.map((folder) => ({ folder, real: realPathOrSelf(folder) }));

  // Refuse file-level SKILL.md symlinks that escape the skill's own folder.
  if (resolve(dirname(realSkillFile)) !== resolve(realDir)) {
    return { entry, realDir, homeFolder: null, blocked: "outside-watched" };
  }
  if (watchedReal.some((w) => w.real === realDir)) {
    return { entry, realDir, homeFolder: null, blocked: "folder-root" };
  }
  const host = watchedReal.find((w) => isUnder(realDir, w.real));
  if (!host) {
    return { entry, realDir, homeFolder: null, blocked: "outside-watched" };
  }
  const hasNested = index.entries.some((other) => {
    if (other.path === entry.path) return false;
    const otherRealDir = realPathOrSelf(dirname(other.path));
    const otherFileDir = dirname(realPathOrSelf(other.path));
    return (
      (otherRealDir !== realDir && isUnder(otherRealDir, realDir)) ||
      (otherFileDir !== realDir && isUnder(otherFileDir, realDir))
    );
  });
  if (hasNested) {
    return { entry, realDir, homeFolder: host.folder, blocked: "nested-skills" };
  }
  const archivedDir = join(host.folder, ARCHIVED_FOLDER_NAME);
  if (forArchive && isSymlinkPath(archivedDir)) {
    return { entry, realDir, homeFolder: host.folder, blocked: "outside-watched" };
  }
  if (forArchive && existsSync(join(archivedDir, "SKILL.md"))) {
    return { entry, realDir, homeFolder: host.folder, blocked: "archive-folder-taken" };
  }
  return { entry, realDir, homeFolder: host.folder, blocked: null };
}

/**
 * Inspects an indexed skill before archiving or deleting it.
 * Pass `forArchive = false` when previewing a delete (so `archive-folder-taken` does not block delete).
 */
export function previewSkillArchive(
  skillPath: string,
  folders: readonly string[],
  index: SkillIndex,
  home: string = homedir(),
  forArchive = true
):
  { ok: true; preview: SkillArchivePreview } | { ok: false; code: ArchiveOpCode; message: string } {
  const target = resolveTarget(skillPath, folders, index, forArchive);
  if ("error" in target) {
    return { ok: false, code: target.error, message: blockReasonMessage(target.error) };
  }
  const { entry, realDir, homeFolder, blocked } = target;
  const { files, bytes } = countTree(realDir);
  const links = findLinksTo(realDir, dirname(entry.path), folders);
  const homeDisplay = homeFolder ? displayWithRealHome(homeFolder, home) : null;
  const targetDisplay = homeFolder
    ? `${displayWithRealHome(homeFolder, home).replace(/[\\/]+$/, "")}/${ARCHIVED_FOLDER_NAME}/${basename(realDir)}`
    : null;
  return {
    ok: true,
    preview: {
      name: entry.name,
      indexedPath: entry.path,
      realPath: realDir,
      display: displayWithRealHome(realDir, home),
      homeFolder,
      homeDisplay,
      targetDisplay,
      files,
      bytes,
      links,
      linkDisplays: links.map((l) => displayWithRealHome(l, home)),
      blocked,
      blockedMessage: blocked ? blockReasonMessage(blocked) : null,
    },
  };
}

/**
 * Moves an indexed skill's real folder to `<watched>/archived/<name>` and renames `SKILL.md`.
 * With `options.group` it goes to `<watched>/archived/<group>/<name>` instead.
 */
export function archiveSkill(
  skillPath: string,
  folders: readonly string[],
  index: SkillIndex,
  options: ArchiveOptions = {}
): { ok: true; entry: ArchivedSkillEntry } | { ok: false; code: ArchiveOpCode; message: string } {
  const home = options.home ?? homedir();
  const now = options.now ?? Date.now();
  const { group } = options;
  if (group !== undefined) {
    const named = validateGroupName(group);
    if (!named.ok) return named;
  }
  const inspected = previewSkillArchive(skillPath, folders, index, home, true);
  if (!inspected.ok) return inspected;
  const { preview } = inspected;
  if (preview.blocked || !preview.homeFolder) {
    const code = preview.blocked ?? "outside-watched";
    return { ok: false, code, message: blockReasonMessage(code) };
  }

  const archivedRoot = join(preview.homeFolder, ARCHIVED_FOLDER_NAME);
  if (group !== undefined) {
    const target = checkGroupTarget(archivedRoot, group);
    if (!target.ok) return target;
  }
  const targetRoot = group === undefined ? archivedRoot : join(archivedRoot, group);
  mkdirSync(targetRoot, { recursive: true });
  const chosen = pickUniqueTarget(targetRoot, basename(preview.realPath));

  moveDirectory(preview.realPath, chosen.dir, options.renameDir);
  const movedSkillFile = join(chosen.dir, "SKILL.md");
  const renamedSkillFile = join(chosen.dir, ARCHIVED_SKILL_FILE);
  let renamed = false;
  try {
    if (existsSync(movedSkillFile)) {
      renameSync(movedSkillFile, renamedSkillFile);
      renamed = true;
    }
    const sidecar: ArchiveSidecar = {
      version: 1,
      name: preview.name,
      originalPath: preview.realPath,
      indexedPath: preview.indexedPath,
      archivedAt: now,
      files: preview.files,
      links: preview.links,
      ...(group === undefined ? {} : { group }),
    };
    writeJsonAtomic(join(chosen.dir, ARCHIVED_META_FILE), sidecar);
  } catch (error) {
    try {
      if (renamed && existsSync(renamedSkillFile) && !existsSync(movedSkillFile)) {
        renameSync(renamedSkillFile, movedSkillFile);
      }
      moveDirectory(chosen.dir, preview.realPath, options.renameDir);
    } catch {
      // Best-effort rollback before surfacing the original write error.
    }
    removeEmptyGroupFolder(chosen.dir, group);
    throw error;
  }
  clearSkillIndexCache();
  log("skills archive: archived", {
    code: "archived",
    files: preview.files,
    links: preview.links.length,
  });

  const id = makeArchiveId(preview.homeFolder, chosen.name, home, group);
  return {
    ok: true,
    entry: {
      id,
      name: preview.name,
      originalPath: preview.realPath,
      originalDisplay: displayWithRealHome(preview.realPath, home),
      archivePath: chosen.dir,
      archiveDisplay: displayWithRealHome(chosen.dir, home),
      homeFolder: preview.homeFolder,
      homeDisplay: displayWithRealHome(preview.homeFolder, home),
      archivedAt: now,
      files: preview.files,
      bytes: preview.bytes,
      links: preview.links,
      linkDisplays: preview.linkDisplays,
      byHand: false,
      ...(group === undefined ? {} : { group }),
    },
  };
}

/** Lists every archived skill across all watched folders' `archived/` directories, flat and grouped. */
export function listArchivedSkills(
  folders: readonly string[],
  home: string = homedir()
): ArchivedSkillEntry[] {
  const entries = folders.flatMap((folder) => readArchivedEntries(folder, home));
  return entries.sort((a, b) => {
    if (a.archivedAt !== null && b.archivedAt !== null) {
      return b.archivedAt - a.archivedAt || a.name.localeCompare(b.name);
    }
    if (a.archivedAt !== null) return -1;
    if (b.archivedAt !== null) return 1;
    return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });
}

/**
 * Finds an archived entry strictly among direct non-symlink children of watched
 * `archived/` folders. Accepts either the `~/...` display id or a shell-expanded
 * absolute path pointing at the same archive directory.
 */
export function findArchivedSkill(
  id: string,
  folders: readonly string[],
  home: string = homedir()
): ArchivedSkillEntry | null {
  const entries = listArchivedSkills(folders, home);
  const exact = entries.find((e) => e.id === id);
  if (exact) return exact;
  const expanded = id.startsWith("~/") ? join(home, id.slice(2)) : id;
  const candidate = resolve(expanded);
  const candidateReal = realPathOrSelf(candidate);
  return (
    entries.find(
      (e) => resolve(e.archivePath) === candidate || realPathOrSelf(e.archivePath) === candidateReal
    ) ?? null
  );
}

/** Why an archived skill cannot go back to its original folder now, or null when it can. */
export function restoreBlock(
  entry: ArchivedSkillEntry,
  folders: readonly string[]
): "parent-missing" | "outside-watched" | "target-exists" | null {
  const parent = dirname(entry.originalPath);
  if (!existsSync(parent)) return "parent-missing";
  const realParent = realPathOrSelf(parent);
  const insideWatched = folders.some((folder) => {
    const realFolder = realPathOrSelf(folder);
    return realParent === realFolder || isUnder(realParent, realFolder);
  });
  if (!insideWatched) return "outside-watched";
  if (existsSync(entry.originalPath)) return "target-exists";
  return null;
}

/** Restores an archived skill back to its original path and renames `SKILL.md.archived` to `SKILL.md`. */
export function restoreArchivedSkill(
  id: string,
  folders: readonly string[],
  options: ArchiveOptions = {}
): { ok: true; entry: ArchivedSkillEntry } | { ok: false; code: ArchiveOpCode; message: string } {
  const home = options.home ?? homedir();
  const entry = findArchivedSkill(id, folders, home);
  if (!entry) return { ok: false, code: "not-found", message: blockReasonMessage("not-found") };
  return restoreArchivedEntry(entry, folders, options);
}

/**
 * Restores one entry from `listArchivedSkills`, with the same live checks as
 * `restoreArchivedSkill`. Restore all lists the archive once and calls this for each.
 */
export function restoreArchivedEntry(
  entry: ArchivedSkillEntry,
  folders: readonly string[],
  options: ArchiveOptions = {}
): { ok: true; entry: ArchivedSkillEntry } | { ok: false; code: ArchiveOpCode; message: string } {
  const blocked = restoreBlock(entry, folders);
  if (blocked) return { ok: false, code: blocked, message: blockReasonMessage(blocked) };

  moveDirectory(entry.archivePath, entry.originalPath, options.renameDir);
  const archivedFile = join(entry.originalPath, ARCHIVED_SKILL_FILE);
  const liveFile = join(entry.originalPath, "SKILL.md");
  if (existsSync(archivedFile) && !existsSync(liveFile)) {
    renameSync(archivedFile, liveFile);
  }
  rmSync(join(entry.originalPath, ARCHIVED_META_FILE), { force: true });
  removeEmptyGroupFolder(entry.archivePath, entry.group);
  clearSkillIndexCache();
  try {
    log("skills archive: restored", { code: "restored", files: entry.files });
  } catch {
    // The skill is back; a log that cannot be written must not report it as failed.
  }
  return { ok: true, entry };
}

/** Deletes an indexed skill folder permanently after verifying the exact skill name. */
export function deleteIndexedSkill(
  skillPath: string,
  confirm: string,
  folders: readonly string[],
  index: SkillIndex,
  options: ArchiveOptions = {}
):
  { ok: true; preview: SkillArchivePreview } | { ok: false; code: ArchiveOpCode; message: string } {
  const home = options.home ?? homedir();
  const inspected = previewSkillArchive(skillPath, folders, index, home, false);
  if (!inspected.ok) return inspected;
  const { preview } = inspected;
  if (preview.blocked) {
    return { ok: false, code: preview.blocked, message: blockReasonMessage(preview.blocked) };
  }
  const liveSkillFile = join(preview.realPath, "SKILL.md");
  if (!existsSync(liveSkillFile)) {
    return { ok: false, code: "not-found", message: blockReasonMessage("not-found") };
  }
  let liveName = basename(dirname(preview.indexedPath));
  try {
    const fm = readFrontMatter(readFileSync(liveSkillFile, "utf8"));
    if (fm.name) liveName = fm.name;
  } catch {
    return { ok: false, code: "not-found", message: blockReasonMessage("not-found") };
  }
  if (confirm !== liveName || confirm !== preview.name) {
    return {
      ok: false,
      code: "confirm-mismatch",
      message: blockReasonMessage("confirm-mismatch", liveName),
    };
  }
  rmSync(preview.realPath, { recursive: true });
  clearSkillIndexCache();
  log("skills archive: deleted", { code: "deleted", files: preview.files });
  return { ok: true, preview };
}

/** Deletes an archived skill folder permanently after verifying the exact skill name. */
export function deleteArchivedSkill(
  id: string,
  confirm: string,
  folders: readonly string[],
  options: ArchiveOptions = {}
): { ok: true; entry: ArchivedSkillEntry } | { ok: false; code: ArchiveOpCode; message: string } {
  const home = options.home ?? homedir();
  const entry = findArchivedSkill(id, folders, home);
  if (!entry) return { ok: false, code: "not-found", message: blockReasonMessage("not-found") };
  if (confirm !== entry.name) {
    return {
      ok: false,
      code: "confirm-mismatch",
      message: blockReasonMessage("confirm-mismatch", entry.name),
    };
  }
  const archivedRoot = join(entry.homeFolder, ARCHIVED_FOLDER_NAME);
  const expectedParent = entry.group ? join(archivedRoot, entry.group) : archivedRoot;
  if (
    isSymlinkPath(archivedRoot) ||
    isSymlinkPath(expectedParent) ||
    isSymlinkPath(entry.archivePath)
  ) {
    return { ok: false, code: "outside-watched", message: blockReasonMessage("outside-watched") };
  }
  const realArchive = realPathOrSelf(entry.archivePath);
  const realExpectedParent = realPathOrSelf(expectedParent);
  const realWatched = realPathOrSelf(entry.homeFolder);
  if (
    resolve(dirname(realArchive)) !== resolve(realExpectedParent) ||
    !isUnder(realArchive, realWatched)
  ) {
    return { ok: false, code: "outside-watched", message: blockReasonMessage("outside-watched") };
  }
  rmSync(entry.archivePath, { recursive: true });
  removeEmptyGroupFolder(entry.archivePath, entry.group);
  clearSkillIndexCache();
  log("skills archive: deleted-archived", { code: "deleted", files: entry.files });
  return { ok: true, entry };
}
