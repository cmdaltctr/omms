import {
  constants,
  createReadStream,
  createWriteStream,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { copyFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { pipeline } from "node:stream/promises";
import { log } from "../services/logger.js";
import { withSqliteFileLockRetry } from "../services/storage/file-locks.js";

/**
 * Shared read-only SQLite snapshot utility. Copying a live database and its
 * optional `-wal` into a private temporary directory reads uncheckpointed turns
 * without mutating source `-wal` or `-shm` files.
 */

export const SNAPSHOT_IDLE_MS = 30 * 60 * 1000;
/** Sources above this size, or on another device, get one copy attempt instead of five. */
export const SINGLE_ATTEMPT_BYTES = 1024 ** 3;
const MIN_MARGIN_BYTES = 256 * 1024 ** 2;
const OWNER_FILE = "owner.json";

export type SnapshotErrorCode = "no-space" | "changing" | "busy" | "expired";

export class SqliteSnapshotError extends Error {
  constructor(
    readonly code: SnapshotErrorCode,
    message: string
  ) {
    super(message);
    this.name = "SqliteSnapshotError";
  }
}

export interface SnapshotLease {
  /** Path of the private database copy. */
  path: string;
  release: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.ceil(bytes / 1024 ** 2)} MB`;
}

function isEnoent(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

function fileStamp(path: string): string {
  const info = statSync(path, { bigint: true });
  return `${info.size}:${info.mtimeNs}`;
}

function optionalFileStamp(path: string): string | null {
  try {
    return fileStamp(path);
  } catch (error) {
    if (isEnoent(error)) return null;
    throw error;
  }
}

function fileSize(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

/** Bytes a snapshot of `dbPath` needs in the temporary folder, margin included. */
export function snapshotSpaceNeeded(dbPath: string): number {
  const total = fileSize(dbPath) + fileSize(`${dbPath}-wal`);
  return total + Math.max(MIN_MARGIN_BYTES, Math.ceil(total * 0.1));
}

export function checkSnapshotSpace(
  dbPath: string,
  folder = tmpdir(),
  available = (() => {
    const info = statfsSync(folder);
    return Number(info.bavail) * Number(info.bsize);
  })(),
  label = "SQLite"
): void {
  const needed = snapshotSpaceNeeded(dbPath);
  if (available < needed) {
    throw new SqliteSnapshotError(
      "no-space",
      `Not enough temporary space to copy the ${label} database: needs ${formatBytes(needed)}, ` +
        `${formatBytes(available)} free in ${folder}. Free space there or choose a checkpointed backup.`
    );
  }
}

/**
 * Remove a snapshot folder without failing the caller. Windows can hold SQLite
 * files briefly after close, so retry lock errors; if retries lose, log only.
 */
export async function removeSnapshotDir(dir: string): Promise<void> {
  try {
    await withSqliteFileLockRetry(() => rmSync(dir, { recursive: true, force: true }));
  } catch (error) {
    log("SQLite snapshot: could not remove temporary database copy", {
      dir,
      code: (error as NodeJS.ErrnoException).code ?? "error",
    });
  }
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Delete snapshot folders left by dead processes (e.g. a crashed host). Live
 * owners and still-initializing folders (no readable owner file) are kept.
 */
export async function sweepOrphanSnapshots(
  folder = tmpdir(),
  prefix = "omms-sqlite-"
): Promise<number> {
  let removed = 0;
  let entries: string[];
  try {
    entries = readdirSync(folder).filter((name) => name.startsWith(prefix));
  } catch {
    return 0;
  }
  for (const name of entries) {
    const dir = join(folder, name);
    let owner: { pid?: unknown };
    try {
      owner = JSON.parse(readFileSync(join(dir, OWNER_FILE), "utf8")) as { pid?: unknown };
    } catch {
      continue;
    }
    if (typeof owner.pid !== "number" || processAlive(owner.pid)) continue;
    await removeSnapshotDir(dir);
    removed++;
  }
  return removed;
}

async function copyFileClean(
  source: string,
  target: string,
  options: { signal?: AbortSignal; clone?: boolean; optional?: boolean }
): Promise<"copied" | "missing"> {
  options.signal?.throwIfAborted();
  // Unlink any leftover target from a prior retry so APFS/Btrfs clones do not hit EEXIST,
  // and so a vanished optional WAL never leaves a stale copy behind.
  rmSync(target, { force: true });
  if (options.clone ?? true) {
    try {
      await copyFile(source, target, constants.COPYFILE_FICLONE_FORCE);
      return "copied";
    } catch (error) {
      if (options.optional && isEnoent(error)) return "missing";
      // Retry fallback or cross-device / unsupported CoW filesystem: stream instead.
      rmSync(target, { force: true });
    }
  }
  try {
    await pipeline(createReadStream(source), createWriteStream(target), { signal: options.signal });
    return "copied";
  } catch (error) {
    rmSync(target, { force: true });
    if (options.optional && isEnoent(error)) return "missing";
    throw error;
  }
}

export interface CreateSnapshotOptions {
  signal?: AbortSignal;
  folder?: string;
  clone?: boolean;
  prefix?: string;
  label?: string;
  dbFileName?: string;
}

/**
 * Copy `dbPath` and its optional `-wal` into a private folder. Retries if the
 * source DB or WAL changes mid-copy, handling missing or unlinked `-wal` files cleanly.
 */
export async function createSqliteSnapshot(
  dbPath: string,
  options: CreateSnapshotOptions = {}
): Promise<{ dir: string; path: string }> {
  const folder = options.folder ?? tmpdir();
  const prefix = options.prefix ?? "omms-sqlite-";
  const label = options.label ?? "SQLite";
  const dbFileName = options.dbFileName ?? (basename(dbPath) || "sqlite-copy");
  await sweepOrphanSnapshots(folder, prefix);
  checkSnapshotSpace(dbPath, folder, undefined, label);

  const wal = `${dbPath}-wal`;
  const total = fileSize(dbPath) + fileSize(wal);
  let sameDevice = false;
  try {
    sameDevice = statSync(folder).dev === statSync(dbPath).dev;
  } catch {
    // Treat unknown device as cross-device.
  }
  const attempts = sameDevice && total <= SINGLE_ATTEMPT_BYTES ? 5 : 1;

  const dir = mkdtempSync(join(folder, prefix));
  writeFileSync(join(dir, OWNER_FILE), JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
  const copy = join(dir, dbFileName);
  try {
    for (let attempt = 0; attempt < attempts; attempt++) {
      const beforeDb = fileStamp(dbPath);
      const beforeWal = optionalFileStamp(wal);
      await copyFileClean(dbPath, copy, { signal: options.signal, clone: options.clone });
      await copyFileClean(wal, `${copy}-wal`, {
        signal: options.signal,
        clone: options.clone,
        optional: true,
      });
      const afterDb = fileStamp(dbPath);
      const afterWal = optionalFileStamp(wal);
      if (beforeDb === afterDb && beforeWal === afterWal) {
        return { dir, path: copy };
      }
    }
  } catch (error) {
    await removeSnapshotDir(dir);
    throw error;
  }
  await removeSnapshotDir(dir);
  throw new SqliteSnapshotError(
    "changing",
    attempts === 1
      ? `The ${label} database changed while it was copied. Retry in a moment.`
      : `${label} database kept changing while it was copied; retry the import`
  );
}

interface SharedSnapshot {
  dir: string;
  path: string;
  refs: number;
  timer?: ReturnType<typeof setTimeout>;
  retired: boolean;
}

/**
 * Shared snapshot registry keyed by source identity. Concurrently overlapping `"fresh"`
 * acquisitions bump a generation counter so older copies never overwrite newer ones
 * and clean up once released.
 */
export class SqliteSnapshotRegistry {
  private readonly current = new Map<string, SharedSnapshot>();
  private readonly pending = new Map<string, Promise<SharedSnapshot>>();
  private readonly generations = new Map<string, number>();
  private readonly all = new Set<SharedSnapshot>();

  constructor(
    private readonly idleMs = SNAPSHOT_IDLE_MS,
    private readonly create: (
      dbPath: string,
      options?: CreateSnapshotOptions
    ) => Promise<{ dir: string; path: string }> = createSqliteSnapshot
  ) {}

  async acquire(
    key: string,
    dbPath: string,
    mode: "fresh" | "reuse" | "any",
    signal?: AbortSignal
  ): Promise<SnapshotLease> {
    let shared = mode === "fresh" ? undefined : this.current.get(key);
    if (!shared) {
      if (mode === "reuse") {
        throw new SqliteSnapshotError(
          "expired",
          "The session list is out of date. Refresh the list and try again."
        );
      }
      let creating = mode === "fresh" ? undefined : this.pending.get(key);
      if (!creating) {
        const myGen = (this.generations.get(key) ?? 0) + (mode === "fresh" ? 1 : 0);
        this.generations.set(key, myGen);
        const promise = this.create(dbPath, { signal }).then((copy) => {
          const isLatest = (this.generations.get(key) ?? 0) === myGen;
          const next: SharedSnapshot = { ...copy, refs: 0, retired: !isLatest };
          this.all.add(next);
          if (isLatest) {
            const previous = this.current.get(key);
            if (previous) this.retire(previous);
            this.current.set(key, next);
          }
          return next;
        });
        creating = promise;
        this.pending.set(key, creating);
        creating.then(
          () => {
            if (this.pending.get(key) === creating) this.pending.delete(key);
          },
          () => {
            if (this.pending.get(key) === creating) this.pending.delete(key);
          }
        );
      }
      shared = await creating;
    }
    const lease = shared;
    lease.refs++;
    if (lease.timer) clearTimeout(lease.timer);
    lease.timer = undefined;
    let released = false;
    return {
      path: lease.path,
      release: async () => {
        if (released) return;
        released = true;
        lease.refs--;
        if (lease.refs > 0) return;
        if (lease.retired) return this.remove(lease);
        lease.timer = setTimeout(() => {
          if (this.current.get(key) === lease) this.current.delete(key);
          void this.remove(lease);
        }, this.idleMs);
        lease.timer.unref?.();
      },
    };
  }

  private retire(shared: SharedSnapshot): void {
    shared.retired = true;
    if (shared.refs === 0) void this.remove(shared);
  }

  private async remove(shared: SharedSnapshot): Promise<void> {
    if (shared.timer) clearTimeout(shared.timer);
    if (!this.all.delete(shared)) return;
    await removeSnapshotDir(shared.dir);
  }

  discard(key: string): void {
    const shared = this.current.get(key);
    if (!shared) return;
    this.current.delete(key);
    this.retire(shared);
  }

  async closeAll(): Promise<void> {
    for (const key of this.generations.keys()) {
      this.generations.set(key, (this.generations.get(key) ?? 0) + 1);
    }
    this.current.clear();
    await Promise.all([...this.all].map((shared) => this.remove(shared)));
  }
}

export async function acquirePrivateSqliteSnapshot(
  dbPath: string,
  options: CreateSnapshotOptions = {}
): Promise<SnapshotLease> {
  const copy = await createSqliteSnapshot(dbPath, options);
  return { path: copy.path, release: () => removeSnapshotDir(copy.dir) };
}
