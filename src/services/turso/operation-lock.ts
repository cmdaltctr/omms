import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isProcessAlive, reclaimStaleLock } from "../../utils/stale-lock.js";
import { getStoragePath } from "../storage/active-space-access.js";

const OPERATION_LOCK = ".turso-operation.lock";
const LEGACY_MIGRATION_LOCK = ".turso-migrate.lock";

interface LockState {
  pid: number;
  timestamp: string;
  operation?: string;
}

function readLiveLock(path: string): LockState | null {
  if (!existsSync(path)) return null;
  try {
    const state = JSON.parse(readFileSync(path, "utf-8")) as LockState;
    if (Number.isInteger(state.pid) && state.pid > 0 && isProcessAlive(state.pid)) {
      return state;
    }
  } catch {
    // Corrupt locks are handled by reclaimStaleLock below once grace expires.
  }
  reclaimStaleLock(path);
  return null;
}

export function assertNoTursoMigrationInProgress(root: string = getStoragePath()): void {
  for (const file of [OPERATION_LOCK, LEGACY_MIGRATION_LOCK]) {
    const path = join(root, file);
    const state = readLiveLock(path);
    if (state) {
      throw new Error(
        `Database migration is in progress${state.operation ? ` (${state.operation})` : ""} ` +
          `in process ${state.pid}; writes are temporarily blocked`
      );
    }
  }
}

export function acquireTursoOperationLock(
  operation: string,
  root: string = getStoragePath()
): () => void {
  const path = join(root, OPERATION_LOCK);
  const state: LockState = {
    pid: process.pid,
    timestamp: new Date().toISOString(),
    operation,
  };
  const payload = JSON.stringify(state);
  for (let attempt = 0; attempt < 4; attempt++) {
    assertNoTursoMigrationInProgress(root);
    try {
      writeFileSync(path, payload, { flag: "wx" });
      return () => {
        reclaimStaleLock(path, (_p, text) => text === payload);
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || attempt === 3) {
        throw error;
      }
    }
  }
  throw new Error("Failed to acquire Turso operation lock");
}
