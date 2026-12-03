import { randomBytes } from "node:crypto";
import {
  closeSync,
  constants,
  cpSync,
  existsSync,
  lstatSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { join, sep } from "node:path";
import { ARCHIVED_FOLDER_NAME } from "./archive-rule.js";
import { homeRelative } from "./home-path.js";
import { realPathOrSelf } from "./skill-folders.js";

/** Filesystem helpers for `skill-archive.ts`. Never imports `CONFIG`. */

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

export function isSymlinkPath(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

export const isUnder = (child: string, parent: string): boolean =>
  child.startsWith(parent.endsWith(sep) ? parent : parent + sep);

export function displayWithRealHome(path: string, home: string): string {
  const direct = homeRelative(path, home);
  if (direct !== path) return direct;
  const realHome = realPathOrSelf(home);
  return realHome !== home ? homeRelative(path, realHome) : path;
}

export function makeArchiveId(homeFolder: string, entryName: string, home: string): string {
  const display = displayWithRealHome(homeFolder, home).replace(/[\\/]+$/, "");
  return `${display}/${ARCHIVED_FOLDER_NAME}/${entryName}`;
}

export function countTree(root: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  const walk = (dir: string) => {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      const full = join(dir, name);
      try {
        const stat = lstatSync(full);
        if (stat.isSymbolicLink() || stat.isFile()) {
          files += 1;
          bytes += stat.size;
        } else if (stat.isDirectory()) {
          walk(full);
        }
      } catch {
        // Skip unreadable entries while counting.
      }
    }
  };
  walk(root);
  return { files, bytes };
}

/** Symlinks in watched folders' top levels (plus the indexed skill dir if linked) pointing at `realDir`. */
export function findLinksTo(
  realDir: string,
  indexedDir: string,
  folders: readonly string[]
): string[] {
  const found = new Set<string>();
  const check = (candidate: string) => {
    try {
      if (!lstatSync(candidate).isSymbolicLink()) return;
      if (realPathOrSelf(candidate) === realDir) found.add(candidate);
    } catch {
      // Ignore broken or missing links.
    }
  };
  check(indexedDir);
  for (const folder of folders) {
    let names: string[];
    try {
      names = readdirSync(folder);
    } catch {
      continue;
    }
    for (const name of names) {
      if (name === ARCHIVED_FOLDER_NAME) continue;
      check(join(folder, name));
    }
  }
  return [...found].sort();
}

export function moveDirectory(
  from: string,
  to: string,
  renameDir: (src: string, dst: string) => void = renameSync
): void {
  try {
    renameDir(from, to);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code !== "EXDEV") throw error;
    try {
      cpSync(from, to, {
        recursive: true,
        verbatimSymlinks: true,
        force: false,
        errorOnExist: true,
      });
    } catch (copyError) {
      const cpCode = (copyError as NodeJS.ErrnoException | null)?.code;
      if (cpCode !== "ERR_FS_CP_EEXIST") {
        rmSync(to, { recursive: true, force: true });
      }
      throw copyError;
    }
    rmSync(from, { recursive: true, force: true });
  }
}

export function pickUniqueTarget(
  archivedRoot: string,
  baseName: string
): { dir: string; name: string } {
  let candidate = baseName;
  let suffix = 2;
  while (existsSync(join(archivedRoot, candidate))) {
    candidate = `${baseName}-${suffix++}`;
  }
  return { dir: join(archivedRoot, candidate), name: candidate };
}

export function writeJsonAtomic(path: string, data: unknown): void {
  const token = randomBytes(6).toString("hex");
  const tmp = `${path}.${process.pid}.${token}.tmp`;
  const flags =
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);
  const body = `${JSON.stringify(data, null, 2)}\n`;
  let fd: number | null = null;
  try {
    fd = openSync(tmp, flags, 0o600);
    writeSync(fd, body, undefined, "utf8");
    closeSync(fd);
    fd = null;
    if (isSymlinkPath(path)) unlinkSync(path);
    renameSync(tmp, path);
  } catch (error) {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // Best-effort close on failure.
      }
    }
    try {
      unlinkSync(tmp);
    } catch {
      // Best-effort temp cleanup.
    }
    throw error;
  }
}
