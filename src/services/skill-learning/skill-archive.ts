import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { log } from "../logger.js";
import {
  ARCHIVED_FOLDER_NAME,
  ARCHIVED_META_FILE,
  ARCHIVED_SKILL_FILE,
  isArchivedFolder,
} from "./archive-rule.js";
import {
  countTree,
  displayWithRealHome,
  findLinksTo,
  isUnder,
  makeArchiveId,
  moveDirectory,
  pickUniqueTarget,
  writeJsonAtomic,
} from "./skill-archive-fs.js";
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

export type ArchiveBlockCode =
  | "not-indexed"
  | "not-found"
  | "folder-root"
  | "nested-skills"
  | "outside-watched"
  | "archive-folder-taken";

export type ArchiveOpCode =
  ArchiveBlockCode | "target-exists" | "parent-missing" | "confirm-mismatch";

export interface SkillArchivePreview {
  name: string;
  indexedPath: string;
  realPath: string;
  display: string;
  homeFolder: string | null;
  homeDisplay: string | null;
  targetDisplay: string | null;
  files: number;
  bytes: number;
  links: string[];
  linkDisplays: string[];
  blocked: ArchiveBlockCode | null;
  blockedMessage: string | null;
}

export interface ArchivedSkillEntry {
  id: string;
  name: string;
  originalPath: string;
  originalDisplay: string;
  archivePath: string;
  archiveDisplay: string;
  homeFolder: string;
  homeDisplay: string;
  archivedAt: number | null;
  files: number;
  bytes: number;
  links: string[];
  linkDisplays: string[];
  byHand: boolean;
}

export interface ArchiveOptions {
  home?: string;
  now?: number;
  renameDir?: (from: string, to: string) => void;
}

interface ArchiveSidecar {
  version: 1;
  name: string;
  originalPath: string;
  indexedPath: string;
  archivedAt: number;
  files: number;
  links: string[];
}

export function blockReasonMessage(code: ArchiveOpCode, name?: string): string {
  switch (code) {
    case "not-indexed":
      return "This path is not a skill in the current skill index.";
    case "not-found":
      return "The skill folder could not be found.";
    case "folder-root":
      return "SKILL.md sits directly in a watched folder, so the skill folder is the watched folder itself.";
    case "nested-skills":
      return "Another indexed skill sits inside this skill's folder.";
    case "outside-watched":
      return "The real skill folder sits outside every watched folder. Remove the link by hand instead.";
    case "archive-folder-taken":
      return "A skill named archived already uses this folder. Rename that skill, then archive again.";
    case "target-exists":
      return "A folder already exists at the original location.";
    case "parent-missing":
      return "The parent folder for this skill no longer exists.";
    case "confirm-mismatch":
      return name
        ? `Confirm the skill name by passing "${name}" exactly.`
        : "The confirmation text does not match the skill name.";
  }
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

  const realSkillFile = realPathOrSelf(entry.path);
  const realDir = dirname(realSkillFile);
  const watchedReal = folders.map((folder) => ({ folder, real: realPathOrSelf(folder) }));

  if (watchedReal.some((w) => w.real === realDir)) {
    return { entry, realDir, homeFolder: null, blocked: "folder-root" };
  }
  const host = watchedReal.find((w) => isUnder(realDir, w.real));
  if (!host) {
    return { entry, realDir, homeFolder: null, blocked: "outside-watched" };
  }
  const hasNested = index.entries.some((other) => {
    if (other.path === entry.path) return false;
    const otherRealDir = dirname(realPathOrSelf(other.path));
    return otherRealDir !== realDir && isUnder(otherRealDir, realDir);
  });
  if (hasNested) {
    return { entry, realDir, homeFolder: host.folder, blocked: "nested-skills" };
  }
  if (forArchive && existsSync(join(host.folder, ARCHIVED_FOLDER_NAME, "SKILL.md"))) {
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

/** Moves an indexed skill's real folder to `<watched>/archived/<name>` and renames `SKILL.md`. */
export function archiveSkill(
  skillPath: string,
  folders: readonly string[],
  index: SkillIndex,
  options: ArchiveOptions = {}
): { ok: true; entry: ArchivedSkillEntry } | { ok: false; code: ArchiveOpCode; message: string } {
  const home = options.home ?? homedir();
  const now = options.now ?? Date.now();
  const inspected = previewSkillArchive(skillPath, folders, index, home, true);
  if (!inspected.ok) return inspected;
  const { preview } = inspected;
  if (preview.blocked || !preview.homeFolder) {
    const code = preview.blocked ?? "outside-watched";
    return { ok: false, code, message: blockReasonMessage(code) };
  }

  const archivedRoot = join(preview.homeFolder, ARCHIVED_FOLDER_NAME);
  mkdirSync(archivedRoot, { recursive: true });
  const chosen = pickUniqueTarget(archivedRoot, basename(preview.realPath));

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
    throw error;
  }
  clearSkillIndexCache();
  log("skills archive: archived", {
    code: "archived",
    files: preview.files,
    links: preview.links.length,
  });

  const id = makeArchiveId(preview.homeFolder, chosen.name, home);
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
    },
  };
}

function readArchivedName(dir: string, fallback: string): string {
  for (const file of [ARCHIVED_SKILL_FILE, "SKILL.md"]) {
    const full = join(dir, file);
    if (!existsSync(full)) continue;
    try {
      const fm = readFrontMatter(readFileSync(full, "utf8"));
      if (fm.name) return fm.name;
    } catch {
      // Fall back to folder name.
    }
  }
  return fallback;
}

/** Lists every archived skill across all watched folders' `archived/` directories. */
export function listArchivedSkills(
  folders: readonly string[],
  home: string = homedir()
): ArchivedSkillEntry[] {
  const entries: ArchivedSkillEntry[] = [];
  for (const folder of folders) {
    const archivedRoot = join(folder, ARCHIVED_FOLDER_NAME);
    if (!isArchivedFolder(archivedRoot, folder) || !existsSync(archivedRoot)) continue;
    let names: string[];
    try {
      names = readdirSync(archivedRoot);
    } catch {
      continue;
    }
    for (const entryName of names) {
      if (entryName.startsWith(".")) continue;
      const archivePath = join(archivedRoot, entryName);
      try {
        if (!lstatSync(archivePath).isDirectory()) continue;
      } catch {
        continue;
      }
      const metaPath = join(archivePath, ARCHIVED_META_FILE);
      let sidecar: Partial<ArchiveSidecar> | null = null;
      if (existsSync(metaPath)) {
        try {
          sidecar = JSON.parse(readFileSync(metaPath, "utf8")) as Partial<ArchiveSidecar>;
        } catch {
          sidecar = null;
        }
      }
      const counts = countTree(archivePath);
      const byHand = sidecar === null;
      const originalPath =
        typeof sidecar?.originalPath === "string" ? sidecar.originalPath : join(folder, entryName);
      const links = Array.isArray(sidecar?.links)
        ? sidecar.links.filter((l): l is string => typeof l === "string")
        : [];
      const name =
        typeof sidecar?.name === "string" && sidecar.name
          ? sidecar.name
          : readArchivedName(archivePath, entryName);
      const archivedAt = typeof sidecar?.archivedAt === "number" ? sidecar.archivedAt : null;
      const files = typeof sidecar?.files === "number" ? sidecar.files : counts.files;
      entries.push({
        id: makeArchiveId(folder, entryName, home),
        name,
        originalPath,
        originalDisplay: displayWithRealHome(originalPath, home),
        archivePath,
        archiveDisplay: displayWithRealHome(archivePath, home),
        homeFolder: folder,
        homeDisplay: displayWithRealHome(folder, home),
        archivedAt,
        files,
        bytes: counts.bytes,
        links,
        linkDisplays: links.map((l) => displayWithRealHome(l, home)),
        byHand,
      });
    }
  }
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

/** Restores an archived skill back to its original path and renames `SKILL.md.archived` to `SKILL.md`. */
export function restoreArchivedSkill(
  id: string,
  folders: readonly string[],
  options: ArchiveOptions = {}
): { ok: true; entry: ArchivedSkillEntry } | { ok: false; code: ArchiveOpCode; message: string } {
  const home = options.home ?? homedir();
  const entry = findArchivedSkill(id, folders, home);
  if (!entry) return { ok: false, code: "not-found", message: blockReasonMessage("not-found") };

  const parent = dirname(entry.originalPath);
  if (!existsSync(parent)) {
    return { ok: false, code: "parent-missing", message: blockReasonMessage("parent-missing") };
  }
  const realParent = realPathOrSelf(parent);
  const insideWatched = folders.some((folder) => {
    const realFolder = realPathOrSelf(folder);
    return realParent === realFolder || isUnder(realParent, realFolder);
  });
  if (!insideWatched) {
    return { ok: false, code: "outside-watched", message: blockReasonMessage("outside-watched") };
  }
  if (existsSync(entry.originalPath)) {
    return { ok: false, code: "target-exists", message: blockReasonMessage("target-exists") };
  }

  moveDirectory(entry.archivePath, entry.originalPath, options.renameDir);
  const archivedFile = join(entry.originalPath, ARCHIVED_SKILL_FILE);
  const liveFile = join(entry.originalPath, "SKILL.md");
  if (existsSync(archivedFile) && !existsSync(liveFile)) {
    renameSync(archivedFile, liveFile);
  }
  rmSync(join(entry.originalPath, ARCHIVED_META_FILE), { force: true });
  clearSkillIndexCache();
  log("skills archive: restored", { code: "restored", files: entry.files });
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
  if (confirm !== preview.name) {
    return {
      ok: false,
      code: "confirm-mismatch",
      message: blockReasonMessage("confirm-mismatch", preview.name),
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
  const realArchive = realPathOrSelf(entry.archivePath);
  const realExpectedParent = realPathOrSelf(join(entry.homeFolder, ARCHIVED_FOLDER_NAME));
  if (resolve(dirname(realArchive)) !== resolve(realExpectedParent)) {
    return { ok: false, code: "outside-watched", message: blockReasonMessage("outside-watched") };
  }
  rmSync(entry.archivePath, { recursive: true });
  clearSkillIndexCache();
  log("skills archive: deleted-archived", { code: "deleted", files: entry.files });
  return { ok: true, entry };
}
