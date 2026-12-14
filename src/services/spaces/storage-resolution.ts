import { homedir } from "node:os";
import { join } from "node:path";
import { resolveDefaultStoragePath } from "../legacy-migration.js";

/** The OMMS folder, normally `~/.omms`. It holds `spaces.json`, `spaces/` and `backups/`. */
export function ommsHomeDir(): string {
  return join(homedir(), ".omms");
}

/** Expands a leading `~`, `~/` or `~\` to the home folder. */
export function expandPath(
  path: string,
  home: string = homedir(),
  joinPath: (...paths: string[]) => string = join
): string {
  if (path.startsWith("~/") || path.startsWith("~\\")) {
    return joinPath(home, path.slice(2));
  }
  if (path === "~") {
    return home;
  }
  return path;
}

/** The global store folder: the config's `storagePath`, or the default `~/.omms/data`. */
export function storagePathFrom(
  fileConfig: { storagePath?: string },
  home: string = homedir(),
  joinPath: (...paths: string[]) => string = join
): string {
  const trimmed = fileConfig.storagePath?.trim();
  return trimmed ? expandPath(trimmed, home, joinPath) : resolveDefaultStoragePath(home);
}

/**
 * Keeps skills.db and the embedding model cache in the global storage path when a
 * project config or the active space moves `storagePath` (ADR-036, ADR-041).
 */
export function withSkillStorage<T extends { storagePath: string }>(
  config: T,
  global: { storagePath?: string }
): T {
  const path = storagePathFrom(global);
  return { ...config, skillStoragePath: path === config.storagePath ? undefined : path };
}
