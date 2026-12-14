/**
 * Active-space `<user-preferences>` injection service and bounded per-session
 * fingerprint tracker for context-based hosts (D9).
 */

import { selectForInjection } from "../../core/user-preferences/block.js";
import type { MemoryHost } from "../../shared/hosts.js";
import {
  resolveUserPreferencesPaths,
  type ResolveUserPreferencesPathsOptions,
  type UserPreferencesPaths,
} from "./paths.js";
import { effectiveUserPreferencesSettings } from "./settings.js";
import { readUserPreferencesSnapshot } from "./store.js";

export const MAX_SESSION_FINGERPRINTS = 500;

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
}

const sessionFingerprints = new SessionPreferenceFingerprintMap(MAX_SESSION_FINGERPRINTS);

function contextSessionKey(sessionId: string, host?: MemoryHost): string {
  return host ? `${host}:${sessionId}` : sessionId;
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

    const selected = selectForInjection(snapshot.file, settings.userPreferencesTokenBudget);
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
 * changed, or when `compacted` / `force` is set.
 */
export function resolveContextPreferenceInjection(
  options: ResolveContextPreferenceInjectionOptions
): PreferenceInjectionResult | null {
  const key = contextSessionKey(options.sessionId, options.host);
  const current = readPreferenceInjection(options);
  const commit = options.commit ?? true;

  if (!current) {
    if (commit) {
      sessionFingerprints.delete(key);
    }
    return null;
  }

  const shouldSend =
    Boolean(options.compacted) ||
    Boolean(options.force) ||
    !sessionFingerprints.hasSame(key, current.fingerprint);

  if (!shouldSend) {
    return null;
  }

  if (commit) {
    sessionFingerprints.record(key, current.fingerprint);
  }
  return current;
}
