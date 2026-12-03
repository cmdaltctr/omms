import {
  cpSync,
  existsSync,
  lstatSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, sep } from "node:path";
import { ARCHIVED_FOLDER_NAME } from "./archive-rule.js";
import { homeRelative } from "./home-path.js";
import { realPathOrSelf } from "./skill-folders.js";

/** Filesystem helpers for `skill-archive.ts`. Never imports `CONFIG`. */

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
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  renameSync(tmp, path);
}
