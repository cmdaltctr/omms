/**
 * Per-session changed-file baseline and delta collection via Git (D7).
 *
 * Resolves `repoRoot` for canonical project paths and file `stat()` markers,
 * parses `git status --porcelain=v1 -z -uall` (including two-token renames and
 * copies), tolerates unborn `HEAD`, enforces 3-second git timeouts, and writes
 * baselines under `store.ts`'s lock only when `userPreferences && autoCaptureEnabled`.
 */

import { execFile } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import { join, normalize, resolve } from "node:path";
import type { MemoryHost } from "../../shared/hosts.js";
import { resolveTrustedGitCommand } from "../trusted-git.js";
import type { UserPreferencesPaths } from "./paths.js";
import {
  getSessionBaseline,
  readUserPreferencesSnapshot,
  sessionBaselineKey,
  updateUserPreferencesStore,
  upsertSessionBaseline,
  type DirtyFileMarker,
  type SessionBaseline,
} from "./store.js";

export const GIT_CALL_TIMEOUT_MS = 3000;

export interface SessionBaselineGateConfig {
  userPreferences?: boolean;
  autoCaptureEnabled?: boolean;
}

export interface SessionChangedFilesInput {
  paths: UserPreferencesPaths;
  host: MemoryHost;
  sessionId: string;
  cwd: string;
  config: SessionBaselineGateConfig;
  timeoutMs?: number;
}

export interface ResolvedSessionChangedFiles {
  /** Canonical project path: resolved git repository root, or `realpathSync.native(cwd)` outside git. */
  projectPath: string;
  changedFiles: string[];
}

export interface CanonicalPathOps {
  realpathNative?: (path: string) => string;
  resolvePath?: (path: string) => string;
  normalizePath?: (path: string) => string;
}

function isLearningEnabled(config: SessionBaselineGateConfig): boolean {
  return (config.userPreferences ?? true) && (config.autoCaptureEnabled ?? true);
}

function normaliseDriveLetter(path: string): string {
  return /^[a-z]:\\/.test(path) ? `${path[0]!.toUpperCase()}${path.slice(1)}` : path;
}

/**
 * Canonicalise a project or repository path so Windows 8.3 short names,
 * forward slashes from Git, and drive-letter or directory case differences
 * collapse to one stable path.
 */
export function canonicalPath(path: string, ops: CanonicalPathOps = {}): string {
  const realpathNative = ops.realpathNative ?? realpathSync.native ?? realpathSync;
  const resolvePath = ops.resolvePath ?? resolve;
  const normalizePath = ops.normalizePath ?? normalize;
  try {
    return normaliseDriveLetter(normalizePath(realpathNative(path)));
  } catch {
    return normaliseDriveLetter(normalizePath(resolvePath(path)));
  }
}

function runGit(cwd: string, args: string[], timeoutMs: number): Promise<string | null> {
  const gitCommand = resolveTrustedGitCommand(cwd);
  if (!gitCommand) return Promise.resolve(null);

  return new Promise((done) => {
    execFile(
      gitCommand.executable,
      args,
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
        encoding: "utf8",
        shell: gitCommand.shell,
      },
      (error, stdout) => {
        if (error) {
          done(null);
          return;
        }
        done(stdout);
      }
    );
  });
}

function statMarker(fullPath: string): DirtyFileMarker {
  try {
    const st = statSync(fullPath);
    return { exists: true, size: st.size, mtimeMs: st.mtimeMs };
  } catch {
    return { exists: false, size: 0, mtimeMs: 0 };
  }
}

function markersEqual(a: DirtyFileMarker, b: DirtyFileMarker): boolean {
  return a.exists === b.exists && a.size === b.size && a.mtimeMs === b.mtimeMs;
}

/**
 * Parse `git status --porcelain=v1 -z -uall` output.
 * Rename (`R`) and copy (`C`) entries emit two NUL-terminated tokens (`XY new\0old\0`);
 * both tokens are consumed and the destination path is recorded.
 */
export function parsePorcelainZ(stdout: string): string[] {
  const tokens = stdout.split("\0");
  const files = new Set<string>();

  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i];
    if (!entry || entry.length < 4) continue;
    const x = entry[0];
    const y = entry[1];
    const path = entry.slice(3);
    if (path) files.add(path);
    if (x === "R" || y === "R" || x === "C" || y === "C") {
      // Consume the source path token so it is not parsed as a separate XY entry.
      i++;
    }
  }

  return [...files].sort();
}

interface GitSnapshot {
  ok: boolean;
  repoRoot: string;
  head: string | null;
  dirtyFiles: Record<string, DirtyFileMarker>;
}

async function collectGitSnapshot(cwd: string, timeoutMs: number): Promise<GitSnapshot> {
  const fallbackRoot = canonicalPath(cwd);
  const topOut = await runGit(cwd, ["rev-parse", "--show-toplevel"], timeoutMs);
  const trimmedTop = topOut?.trim();
  if (!trimmedTop) {
    return { ok: false, repoRoot: fallbackRoot, head: null, dirtyFiles: {} };
  }

  const repoRoot = canonicalPath(trimmedTop);
  const statusOut = await runGit(repoRoot, ["status", "--porcelain=v1", "-z", "-uall"], timeoutMs);
  if (statusOut === null) {
    return { ok: false, repoRoot, head: null, dirtyFiles: {} };
  }

  const dirtyPaths = parsePorcelainZ(statusOut);
  const dirtyFiles: Record<string, DirtyFileMarker> = {};
  for (const relPath of dirtyPaths) {
    dirtyFiles[relPath] = statMarker(join(repoRoot, relPath));
  }

  // An unborn HEAD fails `rev-parse HEAD`; treat that as `head: null` without aborting status.
  const headOut = await runGit(repoRoot, ["rev-parse", "HEAD"], timeoutMs);
  const head = headOut?.trim() || null;

  return { ok: true, repoRoot, head, dirtyFiles };
}

function toBaseline(snapshot: GitSnapshot): SessionBaseline {
  return {
    repoRoot: snapshot.repoRoot,
    head: snapshot.head,
    dirtyFiles: snapshot.dirtyFiles,
    recordedAt: new Date().toISOString(),
  };
}

/**
 * Record a fresh changed-file baseline at session start when learning is on.
 * Never throws; returns without creating a state file when disabled.
 */
export async function recordSessionBaseline(input: SessionChangedFilesInput): Promise<void> {
  if (!isLearningEnabled(input.config)) return;
  const timeoutMs = input.timeoutMs ?? GIT_CALL_TIMEOUT_MS;
  const key = sessionBaselineKey(input.host, input.sessionId);
  const snapshot = await collectGitSnapshot(input.cwd, timeoutMs);
  const baseline = toBaseline(snapshot);

  await updateUserPreferencesStore(input.paths, ({ state }) => ({
    state: {
      ...state,
      baselines: upsertSessionBaseline(state.baselines, key, baseline),
    },
    result: null,
  }));
}

/**
 * Lazily record a changed-file baseline before Turn 1 only if the session has
 * none yet and learning is enabled.
 */
export async function ensureSessionBaseline(input: SessionChangedFilesInput): Promise<void> {
  if (!isLearningEnabled(input.config)) return;
  const key = sessionBaselineKey(input.host, input.sessionId);
  const existing = getSessionBaseline(readUserPreferencesSnapshot(input.paths).state, key);
  if (existing) return;

  const timeoutMs = input.timeoutMs ?? GIT_CALL_TIMEOUT_MS;
  const snapshot = await collectGitSnapshot(input.cwd, timeoutMs);
  const baseline = toBaseline(snapshot);

  await updateUserPreferencesStore(input.paths, ({ state }) => {
    if (getSessionBaseline(state, key)) {
      return { result: null };
    }
    return {
      state: {
        ...state,
        baselines: upsertSessionBaseline(state.baselines, key, baseline),
      },
      result: null,
    };
  });
}

/**
 * Resolve canonical `projectPath` and the files changed since the session's
 * baseline. If no baseline exists yet, records one (when enabled) and returns
 * an empty set for this step. Any git failure or non-git folder returns `[]`.
 */
export async function resolveSessionChangedFiles(
  input: SessionChangedFilesInput
): Promise<ResolvedSessionChangedFiles> {
  const timeoutMs = input.timeoutMs ?? GIT_CALL_TIMEOUT_MS;
  const key = sessionBaselineKey(input.host, input.sessionId);
  const now = await collectGitSnapshot(input.cwd, timeoutMs);
  const start = getSessionBaseline(readUserPreferencesSnapshot(input.paths).state, key);

  if (!start) {
    if (isLearningEnabled(input.config)) {
      const baseline = toBaseline(now);
      try {
        await updateUserPreferencesStore(input.paths, ({ state }) => {
          if (getSessionBaseline(state, key)) return { result: null };
          return {
            state: {
              ...state,
              baselines: upsertSessionBaseline(state.baselines, key, baseline),
            },
            result: null,
          };
        });
      } catch {
        // A lock timeout while lazily recording a baseline yields an empty set cleanly.
      }
    }
    return { projectPath: now.repoRoot, changedFiles: [] };
  }

  if (!now.ok) {
    return { projectPath: now.repoRoot, changedFiles: [] };
  }

  const changed = new Set<string>();
  for (const [relPath, marker] of Object.entries(now.dirtyFiles)) {
    const prev = start.dirtyFiles[relPath];
    if (!prev || !markersEqual(prev, marker)) {
      changed.add(relPath);
    }
  }

  if (start.head !== null && now.head !== null && start.head !== now.head) {
    const diffOut = await runGit(
      now.repoRoot,
      ["diff", "--name-only", "-z", `${start.head}..${now.head}`],
      timeoutMs
    );
    if (diffOut === null) {
      return { projectPath: now.repoRoot, changedFiles: [] };
    }
    for (const file of diffOut.split("\0")) {
      if (file) changed.add(file);
    }
  } else if (start.head === null && now.head !== null) {
    const treeOut = await runGit(
      now.repoRoot,
      ["diff-tree", "--no-commit-id", "--name-only", "-r", "--root", "-z", "HEAD"],
      timeoutMs
    );
    if (treeOut === null) {
      return { projectPath: now.repoRoot, changedFiles: [] };
    }
    for (const file of treeOut.split("\0")) {
      if (file) changed.add(file);
    }
  }

  return {
    projectPath: now.repoRoot,
    changedFiles: [...changed].sort(),
  };
}
