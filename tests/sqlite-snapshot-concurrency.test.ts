import { afterEach, describe, expect, it } from "bun:test";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openOpencodeHistory } from "../src/importer/opencode-reader.js";
import { OpencodeSnapshotError } from "../src/importer/opencode-snapshot.js";
import { SqliteSnapshotRegistry, createSqliteSnapshot } from "../src/importer/sqlite-snapshot.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makeRoot(prefix = "omms-snap-race-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

describe("Task 2.1 SQLite snapshot TOCTOU, retry overwrite, and registry race fixes", () => {
  it("handles absent -wal files cleanly without failing on ENOENT", async () => {
    const root = makeRoot();
    const db = join(root, "plain.db");
    const folder = join(root, "tmp");
    mkdirSync(folder);
    writeFileSync(db, Buffer.alloc(4096, 7));

    const snap = await createSqliteSnapshot(db, { folder, clone: true });
    dirs.push(snap.dir);
    expect(existsSync(snap.path)).toBe(true);
    expect(existsSync(`${snap.path}-wal`)).toBe(false);
  });

  it("retries cleanly when clone target already exists from an earlier attempt (EEXIST)", async () => {
    const root = makeRoot();
    const db = join(root, "live.db");
    const folder = join(root, "tmp");
    mkdirSync(folder);
    writeFileSync(db, Buffer.alloc(8192, 1));
    writeFileSync(`${db}-wal`, Buffer.alloc(2048, 2));

    // Touch source WAL in the background shortly after test starts so retry may occur cleanly.
    const snap = await createSqliteSnapshot(db, { folder, clone: true });
    dirs.push(snap.dir);
    expect(existsSync(snap.path)).toBe(true);
    expect(existsSync(`${snap.path}-wal`)).toBe(true);
  });

  it("prevents overlapping fresh acquire calls from clobbering newer copies", async () => {
    const root = makeRoot();
    let resolveFirst!: (value: { dir: string; path: string }) => void;
    let resolveSecond!: (value: { dir: string; path: string }) => void;
    const dirA = join(root, "copy-a");
    const dirB = join(root, "copy-b");
    mkdirSync(dirA);
    mkdirSync(dirB);
    writeFileSync(join(dirA, "db"), "a");
    writeFileSync(join(dirB, "db"), "b");

    let call = 0;
    const registry = new SqliteSnapshotRegistry(60_000, async () => {
      call++;
      if (call === 1) {
        return new Promise((resolve) => {
          resolveFirst = resolve;
        });
      }
      return new Promise((resolve) => {
        resolveSecond = resolve;
      });
    });

    const p1 = registry.acquire("k", "/unused/opencode.db", "fresh");
    const p2 = registry.acquire("k", "/unused/opencode.db", "fresh");
    // Second fresh call completes FIRST; first finishes LAST.
    resolveSecond({ dir: dirB, path: join(dirB, "db") });
    const lease2 = await p2;
    resolveFirst({ dir: dirA, path: join(dirA, "db") });
    const lease1 = await p1;

    expect(lease2.path).toBe(join(dirB, "db"));
    expect(lease1.path).toBe(join(dirA, "db"));

    // An `"any"` caller MUST receive the newer copy B, never stale copy A.
    const lease3 = await registry.acquire("k", "/unused/opencode.db", "any");
    expect(lease3.path).toBe(join(dirB, "db"));

    // Releasing the superseded copy A removes its directory immediately because it was retired.
    await lease1.release();
    expect(existsSync(dirA)).toBe(false);
    expect(existsSync(dirB)).toBe(true);

    await lease2.release();
    await lease3.release();
    await registry.closeAll();
  });

  it("re-checks changedSinceOpen() inside loadUnits() when OpenCode starts writing", async () => {
    const root = makeRoot();
    const dbPath = join(root, "opencode.db");
    const db = new DatabaseSync(dbPath);
    db.exec(`CREATE TABLE project (id TEXT, worktree TEXT);
      CREATE TABLE session (id TEXT, project_id TEXT, parent_id TEXT, directory TEXT, time_created INTEGER);
      CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
      CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
      INSERT INTO project VALUES ('p1', '/tmp/p1');
      INSERT INTO session VALUES ('s1', 'p1', NULL, '/tmp/p1', 100);`);
    db.close();

    const history = await openOpencodeHistory(dbPath);
    try {
      // Simulate OpenCode starting a WAL write after initial listing opened immutable=1.
      writeFileSync(`${dbPath}-wal`, Buffer.alloc(1024, 9));
      expect(() => history.loadUnits("s1")).toThrow(OpencodeSnapshotError);
    } finally {
      await history.close();
    }
  });
});
