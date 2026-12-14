/**
 * Locked read-modify-write store for `user-preferences.md`, its append-only
 * evidence log and its bounded state file (D4).
 *
 * Uses `.write-locks/user-preferences.lock` with the `registry-store.ts`
 * `wx` + stale-PID-reclaim + atomic `*.tmp` rename pattern. Readers never lock.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import {
  parsePreferences,
  renderPreferences,
  type PreferencesFile,
} from "../../core/user-preferences/format.js";
import type { EvidenceEvent } from "../../core/user-preferences/lifecycle.js";
import { isPidLockStale, reclaimStaleLock } from "../../utils/stale-lock.js";
import { log } from "../logger.js";
import { stripPrivateContent } from "../privacy.js";
import type { UserPreferencesPaths } from "./paths.js";

export const LOCK_TIMEOUT_MS = 5000;
const LOCK_POLL_MS = 15;

export const MAX_PROCESSED_MESSAGE_KEYS = 5000;
export const MAX_SESSION_BASELINES = 200;

export interface DirtyFileMarker {
  exists: boolean;
  size: number;
  mtimeMs: number;
}

export interface SessionBaseline {
  repoRoot: string;
  head: string | null;
  dirtyFiles: Record<string, DirtyFileMarker>;
  recordedAt: string;
}

export interface SessionBaselineEntry {
  key: string;
  baseline: SessionBaseline;
}

export interface UserPreferencesState {
  processed: string[];
  baselines: SessionBaselineEntry[];
}

export interface UserPreferencesSnapshot {
  file: PreferencesFile;
  evidence: EvidenceEvent[];
  state: UserPreferencesState;
  hasPreferencesFile: boolean;
  hasStateFile: boolean;
}

export interface UserPreferencesStoreMutation<T> {
  file?: PreferencesFile;
  appendEvidence?: EvidenceEvent[];
  replaceEvidence?: EvidenceEvent[];
  state?: UserPreferencesState;
  result: T;
}

export class UserPreferencesLockError extends Error {
  readonly code = "lock_timeout";

  constructor() {
    super("Timed out waiting for the user preferences write lock.");
    this.name = "UserPreferencesLockError";
  }
}

let tmpSeq = 0;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export function processedMessageKey(host: string, sessionId: string, messageId: string): string {
  return `${host}:${sessionId}:${messageId}`;
}

export function sessionBaselineKey(host: string, sessionId: string): string {
  return `${host}:${sessionId}`;
}

export function appendProcessedKeys(
  existing: readonly string[],
  added: readonly string[],
  limit = MAX_PROCESSED_MESSAGE_KEYS
): string[] {
  const seen = new Set(existing);
  const next = [...existing];
  for (const key of added) {
    if (!seen.has(key)) {
      seen.add(key);
      next.push(key);
    }
  }
  return next.length > limit ? next.slice(next.length - limit) : next;
}

export function upsertSessionBaseline(
  existing: readonly SessionBaselineEntry[],
  key: string,
  baseline: SessionBaseline,
  limit = MAX_SESSION_BASELINES
): SessionBaselineEntry[] {
  const filtered = existing.filter((entry) => entry.key !== key);
  filtered.push({ key, baseline });
  return filtered.length > limit ? filtered.slice(filtered.length - limit) : filtered;
}

export function getSessionBaseline(
  state: UserPreferencesState,
  key: string
): SessionBaseline | undefined {
  return state.baselines.find((entry) => entry.key === key)?.baseline;
}

function sanitisePreferencesFile(file: PreferencesFile): PreferencesFile {
  return {
    items: file.items.map((item) => ({
      ...item,
      text: stripPrivateContent(item.text).trim(),
    })),
  };
}

function sanitiseEvidenceEvent(event: EvidenceEvent): EvidenceEvent {
  return typeof event.text === "string"
    ? { ...event, text: stripPrivateContent(event.text).trim() }
    : event;
}

export function readEvidenceEvents(evidencePath: string): EvidenceEvent[] {
  if (!existsSync(evidencePath)) return [];
  const raw = readFileSync(evidencePath, "utf8");
  const events: EvidenceEvent[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as EvidenceEvent;
      if (parsed && typeof parsed === "object" && typeof parsed.itemId === "string") {
        events.push(sanitiseEvidenceEvent(parsed));
      }
    } catch {
      // Ignore a malformed or partial line rather than blocking reads.
    }
  }
  return events;
}

export function readPreferencesState(statePath: string): {
  state: UserPreferencesState;
  exists: boolean;
} {
  if (!existsSync(statePath)) {
    return { state: { processed: [], baselines: [] }, exists: false };
  }
  try {
    const parsed = JSON.parse(readFileSync(statePath, "utf8")) as {
      processed?: unknown;
      baselines?: unknown;
    };
    const processed = Array.isArray(parsed.processed)
      ? parsed.processed.filter((k): k is string => typeof k === "string")
      : [];
    const baselines = Array.isArray(parsed.baselines)
      ? parsed.baselines.filter(
          (entry): entry is SessionBaselineEntry =>
            Boolean(entry) &&
            typeof entry === "object" &&
            typeof (entry as SessionBaselineEntry).key === "string" &&
            Boolean((entry as SessionBaselineEntry).baseline)
        )
      : [];
    return {
      state: {
        processed:
          processed.length > MAX_PROCESSED_MESSAGE_KEYS
            ? processed.slice(processed.length - MAX_PROCESSED_MESSAGE_KEYS)
            : processed,
        baselines:
          baselines.length > MAX_SESSION_BASELINES
            ? baselines.slice(baselines.length - MAX_SESSION_BASELINES)
            : baselines,
      },
      exists: true,
    };
  } catch {
    return { state: { processed: [], baselines: [] }, exists: true };
  }
}

/** Read all three files without taking a lock and without creating any file. */
export function readUserPreferencesSnapshot(paths: UserPreferencesPaths): UserPreferencesSnapshot {
  const evidence = readEvidenceEvents(paths.evidencePath);
  const hasPreferencesFile = existsSync(paths.preferencesPath);
  const file = hasPreferencesFile
    ? sanitisePreferencesFile(
        parsePreferences(
          readFileSync(paths.preferencesPath, "utf8"),
          evidence.map((e) => e.itemId)
        )
      )
    : { items: [] };
  const stateRead = readPreferencesState(paths.statePath);
  return {
    file,
    evidence,
    state: stateRead.state,
    hasPreferencesFile,
    hasStateFile: stateRead.exists,
  };
}

async function acquireLock(lockPath: string, timeoutMs: number): Promise<void> {
  mkdirSync(dirname(lockPath), { recursive: true });
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      writeFileSync(lockPath, JSON.stringify({ pid: process.pid, at: Date.now() }), {
        flag: "wx",
      });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const busy = code === "EPERM" || code === "EACCES" || code === "EBUSY";
      if (code !== "EEXIST" && !busy) throw error;
      if (busy) {
        if (Date.now() > deadline) {
          log("user-preferences: lock timeout", { code: "lock_timeout" }, "warn");
          throw new UserPreferencesLockError();
        }
        await sleep(LOCK_POLL_MS);
        continue;
      }
    }
    reclaimStaleLock(lockPath, (path, text) => isPidLockStale(path, text));
    if (!existsSync(lockPath)) continue;
    if (Date.now() > deadline) {
      log("user-preferences: lock timeout", { code: "lock_timeout" }, "warn");
      throw new UserPreferencesLockError();
    }
    await sleep(LOCK_POLL_MS);
  }
}

function writeAtomic(targetPath: string, content: string): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  const temporary = `${targetPath}.${process.pid}.${++tmpSeq}.tmp`;
  try {
    writeFileSync(temporary, content, "utf8");
    renameSync(temporary, targetPath);
  } catch (error) {
    if (existsSync(temporary)) {
      try {
        unlinkSync(temporary);
      } catch {
        // Ignore cleanup errors on failed temp write.
      }
    }
    throw error;
  }
}

function normaliseBoundedState(state: UserPreferencesState): UserPreferencesState {
  return {
    processed: appendProcessedKeys([], state.processed, MAX_PROCESSED_MESSAGE_KEYS),
    baselines:
      state.baselines.length > MAX_SESSION_BASELINES
        ? state.baselines.slice(state.baselines.length - MAX_SESSION_BASELINES)
        : [...state.baselines],
  };
}

/**
 * Acquire the cross-process lock, re-read the files, run `mutator`, atomically
 * write changed files, append new evidence, and release the lock.
 */
export async function updateUserPreferencesStore<T>(
  paths: UserPreferencesPaths,
  mutator: (
    snapshot: UserPreferencesSnapshot
  ) => UserPreferencesStoreMutation<T> | Promise<UserPreferencesStoreMutation<T>>,
  options: { lockTimeoutMs?: number } = {}
): Promise<T> {
  await acquireLock(paths.lockPath, options.lockTimeoutMs ?? LOCK_TIMEOUT_MS);
  try {
    const snapshot = readUserPreferencesSnapshot(paths);
    const mutation = await mutator(snapshot);

    if (mutation.file !== undefined) {
      writeAtomic(paths.preferencesPath, renderPreferences(sanitisePreferencesFile(mutation.file)));
    }
    if (mutation.replaceEvidence !== undefined) {
      const body =
        mutation.replaceEvidence.length > 0
          ? `${mutation.replaceEvidence.map((e) => JSON.stringify(sanitiseEvidenceEvent(e))).join("\n")}\n`
          : "";
      writeAtomic(paths.evidencePath, body);
    } else if (mutation.appendEvidence && mutation.appendEvidence.length > 0) {
      mkdirSync(dirname(paths.evidencePath), { recursive: true });
      appendFileSync(
        paths.evidencePath,
        `${mutation.appendEvidence.map((e) => JSON.stringify(sanitiseEvidenceEvent(e))).join("\n")}\n`,
        "utf8"
      );
    }
    if (mutation.state !== undefined) {
      const bounded = normaliseBoundedState(mutation.state);
      writeAtomic(paths.statePath, `${JSON.stringify(bounded, null, 2)}\n`);
    }
    return mutation.result;
  } finally {
    try {
      unlinkSync(paths.lockPath);
    } catch {
      // Lock was already removed.
    }
  }
}
