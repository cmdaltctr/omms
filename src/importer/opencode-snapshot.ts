import {
  SINGLE_ATTEMPT_BYTES,
  SNAPSHOT_IDLE_MS,
  SqliteSnapshotError,
  SqliteSnapshotRegistry,
  acquirePrivateSqliteSnapshot,
  checkSnapshotSpace as checkSqliteSnapshotSpace,
  createSqliteSnapshot,
  removeSnapshotDir,
  snapshotSpaceNeeded,
  sweepOrphanSnapshots as sweepSqliteOrphanSnapshots,
  type CreateSnapshotOptions,
  type SnapshotErrorCode,
  type SnapshotLease,
} from "./sqlite-snapshot.js";

export const SNAPSHOT_PREFIX = "omms-opencode-";
export {
  SINGLE_ATTEMPT_BYTES,
  SNAPSHOT_IDLE_MS,
  removeSnapshotDir,
  snapshotSpaceNeeded,
  type SnapshotErrorCode,
  type SnapshotLease,
};

export const OpencodeSnapshotError = SqliteSnapshotError;
export const OpencodeSnapshotRegistry = SqliteSnapshotRegistry;

export function checkSnapshotSpace(dbPath: string, folder?: string, available?: number): void {
  checkSqliteSnapshotSpace(dbPath, folder, available, "OpenCode");
}

export async function sweepOrphanSnapshots(folder?: string): Promise<number> {
  return sweepSqliteOrphanSnapshots(folder, SNAPSHOT_PREFIX);
}

export async function createOpencodeSnapshot(
  dbPath: string,
  options: Omit<CreateSnapshotOptions, "prefix" | "label" | "dbFileName"> = {}
): Promise<{ dir: string; path: string }> {
  return createSqliteSnapshot(dbPath, {
    ...options,
    prefix: SNAPSHOT_PREFIX,
    label: "OpenCode",
    dbFileName: "opencode.db",
  });
}

export const opencodeSnapshots = new SqliteSnapshotRegistry(SNAPSHOT_IDLE_MS, (dbPath, options) =>
  createOpencodeSnapshot(dbPath, options)
);

/** An unshared snapshot for one CLI or slash-command run. */
export async function acquirePrivateSnapshot(
  dbPath: string,
  signal?: AbortSignal
): Promise<SnapshotLease> {
  return acquirePrivateSqliteSnapshot(dbPath, {
    signal,
    prefix: SNAPSHOT_PREFIX,
    label: "OpenCode",
    dbFileName: "opencode.db",
  });
}
