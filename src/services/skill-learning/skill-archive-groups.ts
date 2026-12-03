import { existsSync, lstatSync, readFileSync, readdirSync, rmdirSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  ARCHIVED_FOLDER_NAME,
  ARCHIVED_META_FILE,
  ARCHIVED_SKILL_FILE,
  isArchivedFolder,
  isSkillEntryDir,
  walkArchivedEntries,
} from "./archive-rule.js";
import {
  blockReasonMessage,
  countTree,
  displayWithRealHome,
  isSymlinkPath,
  makeArchiveId,
  type ArchiveOpCode,
  type ArchivedSkillEntry,
  type GroupRefusalCode,
} from "./skill-archive-fs.js";
import { readFrontMatter } from "./skill-index.js";

/**
 * Grouped archive layout: `<watched>/archived/<group>/<name>/` (ADR-064). The entry-or-group
 * walk itself lives in `archive-rule.ts` beside the other archive rules; this module holds
 * group names, the archived-entry reader and group folder upkeep. Never imports `CONFIG`.
 */
export { isSkillEntryDir, walkArchivedEntries } from "./archive-rule.js";
export type { ArchivedEntryRef } from "./archive-rule.js";

export const GROUP_NAME_MAX = 40;
const GROUP_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export type GroupNameCheck = { ok: true } | { ok: false; code: GroupRefusalCode; message: string };

const refuse = (code: GroupRefusalCode): GroupNameCheck => ({
  ok: false,
  code,
  message: blockReasonMessage(code),
});

/** A group name is lowercase kebab-case, at most 40 characters, and never `archived`. */
export function validateGroupName(name: string): GroupNameCheck {
  if (!name) return refuse("group-empty");
  if (name.length > GROUP_NAME_MAX) return refuse("group-too-long");
  if (name === ARCHIVED_FOLDER_NAME) return refuse("group-reserved");
  if (!/^[a-z0-9-]+$/.test(name)) return refuse("group-bad-characters");
  if (!GROUP_NAME.test(name)) return refuse("group-bad-dashes");
  return { ok: true };
}

/**
 * Turns a free label into a group name: lowercase, spaces and underscores become dashes,
 * other characters outside `[a-z0-9-]` go, dashes collapse and trim, 40 characters at most.
 * Returns "" when nothing usable is left. The result may still be `archived`; validate it.
 */
export function sanitiseGroupName(label: string): string {
  return label
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-+/, "")
    .slice(0, GROUP_NAME_MAX)
    .replace(/-+$/, "");
}

const isDirectory = (path: string): boolean => lstatSync(path).isDirectory();

/**
 * Checks that `archived/<group>` can take skills. A folder that already holds a skill entry,
 * a plain file, or a link is refused so a move never merges into an existing entry or fails
 * halfway. A missing folder or an existing group folder passes.
 */
export function checkGroupTarget(
  archivedRoot: string,
  group: string
): { ok: true } | { ok: false; code: ArchiveOpCode; message: string } {
  const groupDir = join(archivedRoot, group);
  if (isSymlinkPath(groupDir)) {
    return { ok: false, code: "outside-watched", message: blockReasonMessage("outside-watched") };
  }
  if (existsSync(groupDir) && (!isDirectory(groupDir) || isSkillEntryDir(groupDir))) {
    return { ok: false, code: "group-is-skill", message: blockReasonMessage("group-is-skill") };
  }
  return { ok: true };
}

/** Removes the group folder that held `archivePath` when nothing is left in it. */
export function removeEmptyGroupFolder(archivePath: string, group: string | undefined): void {
  if (!group) return;
  const groupDir = dirname(archivePath);
  try {
    if (isSymlinkPath(groupDir) || readdirSync(groupDir).length > 0) return;
    rmdirSync(groupDir);
  } catch {
    // A group folder that is gone or busy is left alone.
  }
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

interface ArchiveSidecarFields {
  name?: unknown;
  originalPath?: unknown;
  archivedAt?: unknown;
  files?: unknown;
  links?: unknown;
}

/** Reads every archived skill below one watched folder's `archived/` directory, flat and grouped. */
export function readArchivedEntries(folder: string, home: string): ArchivedSkillEntry[] {
  const archivedRoot = join(folder, ARCHIVED_FOLDER_NAME);
  if (!isArchivedFolder(archivedRoot, folder) || !existsSync(archivedRoot)) return [];
  try {
    const rootStat = lstatSync(archivedRoot);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return [];
  } catch {
    return [];
  }
  const entries: ArchivedSkillEntry[] = [];
  for (const ref of walkArchivedEntries(archivedRoot)) {
    if (ref.name.startsWith(".") || ref.group?.startsWith(".")) continue;
    const metaPath = join(ref.dir, ARCHIVED_META_FILE);
    let sidecar: ArchiveSidecarFields | null = null;
    if (existsSync(metaPath)) {
      try {
        sidecar = JSON.parse(readFileSync(metaPath, "utf8")) as ArchiveSidecarFields;
      } catch {
        sidecar = null;
      }
    }
    const counts = countTree(ref.dir);
    const originalPath =
      typeof sidecar?.originalPath === "string" ? sidecar.originalPath : join(folder, ref.name);
    const links = Array.isArray(sidecar?.links)
      ? sidecar.links.filter((l): l is string => typeof l === "string")
      : [];
    const name =
      typeof sidecar?.name === "string" && sidecar.name
        ? sidecar.name
        : readArchivedName(ref.dir, ref.name);
    entries.push({
      id: makeArchiveId(folder, ref.name, home, ref.group),
      name,
      originalPath,
      originalDisplay: displayWithRealHome(originalPath, home),
      archivePath: ref.dir,
      archiveDisplay: displayWithRealHome(ref.dir, home),
      homeFolder: folder,
      homeDisplay: displayWithRealHome(folder, home),
      archivedAt: typeof sidecar?.archivedAt === "number" ? sidecar.archivedAt : null,
      files: typeof sidecar?.files === "number" ? sidecar.files : counts.files,
      bytes: counts.bytes,
      links,
      linkDisplays: links.map((l) => displayWithRealHome(l, home)),
      byHand: sidecar === null,
      ...(ref.group ? { group: ref.group } : {}),
    });
  }
  return entries;
}
