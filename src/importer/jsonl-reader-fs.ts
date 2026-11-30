import { lstatSync, readdirSync, type Dirent } from "node:fs";

/** Read directory entries; a missing directory is empty, while other errors are recorded. */
export function readDirectoryEntries(
  dir: string,
  unrecognized: { push(item: { file: string; reason: string }): unknown }
): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") {
      unrecognized.push({ file: dir, reason: `unreadable: ${code ?? "error"}` });
    }
    return [];
  }
}

/** True when `path` is a real non-symlink directory. */
export function isRealDirectory(path: string): boolean {
  try {
    const stat = lstatSync(path);
    return !stat.isSymbolicLink() && stat.isDirectory();
  } catch {
    return false;
  }
}

/** True when `path` is a real non-symlink regular file. */
export function isRegularNonSymlinkFile(path: string): boolean {
  try {
    const stat = lstatSync(path);
    return !stat.isSymbolicLink() && stat.isFile();
  } catch {
    return false;
  }
}
