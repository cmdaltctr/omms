/**
 * Active-space `<user-preferences>` injection service and bounded per-session
 * fingerprint tracker for context-based hosts (D9).
 */

import {
  USER_PREFERENCES_INTRO,
  USER_PREFERENCES_TAG,
  fingerprintPreferenceBlock,
  selectForInjection,
} from "../../core/user-preferences/block.js";
import type { MemoryHost } from "../../shared/hosts.js";
import { isFullyPrivate, stripPrivateContent } from "../privacy.js";
import { resettable } from "../spaces/store-handles.js";
import {
  resolveUserPreferencesPaths,
  type ResolveUserPreferencesPathsOptions,
  type UserPreferencesPaths,
} from "./paths.js";
import { effectiveUserPreferencesSettings } from "./settings.js";
import { readUserPreferencesSnapshot } from "./store.js";

export const MAX_SESSION_FINGERPRINTS = 500;
export const USER_PREFERENCES_FINGERPRINTS_HANDLE = "user-preferences-fingerprints";
export const USER_PREFERENCES_UPDATED_INTRO =
  "These updated standing preferences replace any earlier <user-preferences> block. Follow them unless told otherwise.";
export const USER_PREFERENCES_REVOKED_BLOCK = [
  `<${USER_PREFERENCES_TAG}>`,
  "All earlier standing preferences in <user-preferences> have been retired. Do not apply them.",
  `</${USER_PREFERENCES_TAG}>`,
].join("\n");
const USER_PREFERENCES_REVOKED_FINGERPRINT = fingerprintPreferenceBlock(
  USER_PREFERENCES_REVOKED_BLOCK
);

export interface PreferenceInjectionConfig {
  userPreferences?: boolean;
  userPreferencesTokenBudget?: number;
  subagentMemory?: boolean;
}

export interface PreferenceInjectionResult {
  text: string;
  ids: string[];
  fingerprint: string;
}

export interface ReadPreferenceInjectionOptions {
  config: PreferenceInjectionConfig;
  /** True when building context for a subagent session (`subagentMemory` must also be on). */
  isSubagent?: boolean;
  paths?: UserPreferencesPaths;
  pathsOptions?: ResolveUserPreferencesPathsOptions;
}

export interface ResolveContextPreferenceInjectionOptions extends ReadPreferenceInjectionOptions {
  sessionId: string;
  host?: MemoryHost;
  /** Force a resend after context compaction (e.g. Claude `compact` or Antigravity `CHECKPOINT`). */
  compacted?: boolean;
  /** Force a resend (e.g. Claude `SessionStart` on `startup` or `clear`) and record its fingerprint. */
  force?: boolean;
  /** True when the conversation context was just reset (`startup` or `clear`) with no prior block. */
  cleared?: boolean;
  /** When false, checks whether injection is due without updating the fingerprint map. Defaults to true. */
  commit?: boolean;
}

/**
 * Bounded per-session fingerprint tracker (at most `maxSessions`, oldest dropped).
 */
export class SessionPreferenceFingerprintMap {
  private readonly entries = new Map<string, string>();

  constructor(private readonly maxSessions = MAX_SESSION_FINGERPRINTS) {}

  get size(): number {
    return this.entries.size;
  }

  has(sessionKey: string): boolean {
    return this.entries.has(sessionKey);
  }

  hasSame(sessionKey: string, fingerprint: string): boolean {
    return this.entries.get(sessionKey) === fingerprint;
  }

  record(sessionKey: string, fingerprint: string): void {
    if (!this.entries.has(sessionKey) && this.entries.size >= this.maxSessions) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(sessionKey, fingerprint);
  }

  delete(sessionKey: string): void {
    this.entries.delete(sessionKey);
  }

  clear(): void {
    this.entries.clear();
  }

  reset(): void {
    this.clear();
  }
}

const sessionFingerprints = resettable(
  USER_PREFERENCES_FINGERPRINTS_HANDLE,
  new SessionPreferenceFingerprintMap(MAX_SESSION_FINGERPRINTS)
);

function contextSessionKey(
  sessionId: string,
  host: MemoryHost | undefined,
  folder: string
): string {
  return `${host ?? ""}\0${folder}\0${sessionId}`;
}

/** Clear all remembered per-session fingerprints (for tests). */
export function resetContextPreferenceFingerprints(): void {
  sessionFingerprints.clear();
}

/**
 * Read and format the `<user-preferences>` block for the active memory space.
 * Returns `null` when disabled, gated off for subagents, missing, or empty.
 * Never touches the per-session fingerprint map.
 */
export function readPreferenceInjection(
  options: ReadPreferenceInjectionOptions
): PreferenceInjectionResult | null {
  try {
    const settings = effectiveUserPreferencesSettings(options.config);
    if (!settings.userPreferences) return null;
    if (options.isSubagent && options.config.subagentMemory === false) return null;

    const paths = options.paths ?? resolveUserPreferencesPaths(options.pathsOptions);
    const snapshot = readUserPreferencesSnapshot(paths);
    if (snapshot.file.items.length === 0) return null;

    const sanitisedItems = snapshot.file.items.flatMap((item) => {
      if (item.state !== "confirmed") return [item];
      if (isFullyPrivate(item.text)) return [];
      const text = stripPrivateContent(item.text).trim();
      return text && !isFullyPrivate(text) ? [{ ...item, text }] : [];
    });

    const selected = selectForInjection(
      { ...snapshot.file, items: sanitisedItems },
      settings.userPreferencesTokenBudget
    );
    if (selected.ids.length === 0 || !selected.text) return null;

    return {
      text: selected.text,
      ids: selected.ids,
      fingerprint: selected.fingerprint,
    };
  } catch {
    return null;
  }
}

/**
 * Resolve `<user-preferences>` injection for a context-based host session.
 * Sends the block when the session is unknown, when the block's fingerprint
 * changed (including a one-time revocation when the last rule is retired), or
 * when `compacted` / `force` is set.
 */
export function resolveContextPreferenceInjection(
  options: ResolveContextPreferenceInjectionOptions
): PreferenceInjectionResult | null {
  let paths: UserPreferencesPaths;
  try {
    paths = options.paths ?? resolveUserPreferencesPaths(options.pathsOptions);
  } catch {
    return null;
  }
  const key = contextSessionKey(options.sessionId, options.host, paths.folder);
  const commit = options.commit ?? true;

  if (options.cleared && commit) {
    sessionFingerprints.delete(key);
  }

  let enabled: boolean;
  try {
    const settings = effectiveUserPreferencesSettings(options.config);
    enabled =
      settings.userPreferences && !(options.isSubagent && options.config.subagentMemory === false);
  } catch {
    enabled = false;
  }

  if (!enabled) {
    if (commit) {
      sessionFingerprints.delete(key);
    }
    return null;
  }

  const hadPrevious = !options.cleared && sessionFingerprints.has(key);
  const current = readPreferenceInjection({ ...options, paths });

  if (!current) {
    if (!hadPrevious) {
      return null;
    }
    if (commit) {
      sessionFingerprints.delete(key);
    }
    return {
      text: USER_PREFERENCES_REVOKED_BLOCK,
      ids: [],
      fingerprint: USER_PREFERENCES_REVOKED_FINGERPRINT,
    };
  }

  const fingerprintChanged = !sessionFingerprints.hasSame(key, current.fingerprint);
  const shouldSend = Boolean(options.compacted) || Boolean(options.force) || fingerprintChanged;

  if (!shouldSend) {
    return null;
  }

  if (commit) {
    sessionFingerprints.record(key, current.fingerprint);
  }

  if (hadPrevious && fingerprintChanged && !options.compacted) {
    return {
      ...current,
      text: current.text.replace(USER_PREFERENCES_INTRO, USER_PREFERENCES_UPDATED_INTRO),
    };
  }
  return current;
}
