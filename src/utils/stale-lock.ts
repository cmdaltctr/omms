import { createHash } from "node:crypto";
import { linkSync, readFileSync, statSync, unlinkSync } from "node:fs";

/** A lock file with no readable owner is stale only after this long, so a lock still being written is kept. */
export const DEFAULT_UNREADABLE_LOCK_GRACE_MS = 2000;

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** True when lock text names a PID that is gone, or unreadable text is older than `graceMs`. */
export function isPidLockStale(
  lockPath: string,
  text: string,
  graceMs = DEFAULT_UNREADABLE_LOCK_GRACE_MS
): boolean {
  try {
    const state = JSON.parse(text) as { pid?: unknown };
    if (typeof state.pid === "number" && Number.isInteger(state.pid) && state.pid > 0) {
      return !isProcessAlive(state.pid);
    }
  } catch {
    // Malformed or partial JSON falls back to the age grace check below.
  }
  try {
    return Date.now() - statSync(lockPath).mtimeMs > graceMs;
  } catch {
    return false;
  }
}

/**
 * Removes `lockPath` only while it still holds the stale text this caller read.
 * A hard link to a tombstone named after the stale content guarantees only one
 * racing acquirer claims removal and never unlinks a fresh lock replaced in between (TDR-094).
 */
export function reclaimStaleLock(
  lockPath: string,
  isStale: (lockPath: string, text: string) => boolean = isPidLockStale,
  tombstoneGraceMs = DEFAULT_UNREADABLE_LOCK_GRACE_MS
): boolean {
  let seen: string;
  try {
    seen = readFileSync(lockPath, "utf-8");
  } catch {
    return false;
  }
  if (!isStale(lockPath, seen)) return false;

  const tomb = `${lockPath}.${createHash("sha256").update(seen).digest("hex").slice(0, 16)}.stale`;
  try {
    linkSync(lockPath, tomb);
  } catch {
    try {
      if (Date.now() - statSync(tomb).mtimeMs > tombstoneGraceMs) unlinkSync(tomb);
    } catch {
      // No tombstone, or another caller removed it meanwhile.
    }
    return false;
  }

  try {
    if (readFileSync(tomb, "utf-8") === seen) {
      unlinkSync(lockPath);
      return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    try {
      unlinkSync(tomb);
    } catch {
      // Already removed.
    }
  }
}
