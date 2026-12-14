/**
 * Active-space path resolution for `user-preferences.md`, its evidence log and
 * its state file (D4).
 *
 * Delegates to `resolveActiveSpace(ommsDir, storagePathFrom(globalConfig), false)`
 * and never imports `CONFIG`, so a project `storagePath` can never move the rules
 * file into a project folder.
 */

import { join } from "node:path";
import { resolveActiveSpace } from "../spaces/active-space.js";
import { ommsHomeDir, storagePathFrom } from "../spaces/storage-resolution.js";
import { resettable } from "../spaces/store-handles.js";

export const USER_PREFERENCES_FILENAME = "user-preferences.md";
export const USER_PREFERENCES_EVIDENCE_FILENAME = "user-preferences-evidence.jsonl";
export const USER_PREFERENCES_STATE_FILENAME = "user-preferences-state.json";
export const USER_PREFERENCES_PATHS_HANDLE = "user-preferences-paths";

export interface UserPreferencesPaths {
  spaceId: string;
  folder: string;
  preferencesPath: string;
  evidencePath: string;
  statePath: string;
  lockPath: string;
}

export interface ResolveUserPreferencesPathsOptions {
  /** Home folder used for `~` expansion and default storage resolution. Defaults to `homedir()`. */
  home?: string;
  /** OMMS root folder (normally `~/.omms`). Defaults to `ommsHomeDir()`. */
  ommsDir?: string;
  /** The global config file object (never the merged project config). */
  globalConfig?: { storagePath?: string };
}

interface PathsCache {
  entry: { key: string; paths: UserPreferencesPaths } | null;
  reset(): void;
}

const cache = resettable<PathsCache>(USER_PREFERENCES_PATHS_HANDLE, {
  entry: null,
  reset() {
    this.entry = null;
  },
});

/** Build the four file paths inside a known space folder. */
export function userPreferencesPathsForFolder(
  folder: string,
  spaceId = "default"
): UserPreferencesPaths {
  return {
    spaceId,
    folder,
    preferencesPath: join(folder, USER_PREFERENCES_FILENAME),
    evidencePath: join(folder, USER_PREFERENCES_EVIDENCE_FILENAME),
    statePath: join(folder, USER_PREFERENCES_STATE_FILENAME),
    lockPath: join(folder, ".write-locks", "user-preferences.lock"),
  };
}

/**
 * Resolve and cache the active memory space's preference paths.
 * `resetStoreHandles()` clears the cache whenever the active space changes.
 */
export function resolveUserPreferencesPaths(
  options: ResolveUserPreferencesPathsOptions = {}
): UserPreferencesPaths {
  const ommsDir = options.ommsDir ?? (options.home ? join(options.home, ".omms") : ommsHomeDir());
  const globalStoragePath = storagePathFrom(options.globalConfig ?? {}, options.home);
  const key = `${ommsDir}\0${globalStoragePath}`;
  if (cache.entry && cache.entry.key === key) {
    return cache.entry.paths;
  }

  const active = resolveActiveSpace(ommsDir, globalStoragePath, false);
  const folder = active.storagePath ?? globalStoragePath;
  const paths = userPreferencesPathsForFolder(folder, active.id);
  cache.entry = { key, paths };
  return paths;
}
