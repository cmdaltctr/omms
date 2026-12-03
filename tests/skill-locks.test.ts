import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

// Skill locks live in a table of the existing skills.db (design decision 6). No new .db file.

let baseDir: string;
let savedPath: string;

async function load() {
  const store = await import("../src/services/storage/skills/store.js");
  const locks = await import("../src/services/storage/skills/locks.js");
  const handles = await import("../src/services/spaces/store-handles.js");
  const manager = await import("../src/services/turso/connection-manager.js");
  return { ...store, ...locks, ...handles, manager };
}

async function openStore() {
  const m = await load();
  const store = new m.SkillStore(m.skillsDbPath(baseDir));
  await store.init();
  return { m, store };
}

async function rawRows(sql: string): Promise<Record<string, unknown>[]> {
  const client = createClient({ url: `file:${join(baseDir, "skills.db")}` });
  try {
    return (await client.execute(sql)).rows as unknown as Record<string, unknown>[];
  } finally {
    client.close();
  }
}

describe("skill locks", () => {
  beforeEach(async () => {
    baseDir = mkdtempSync(join(tmpdir(), "skill-locks-"));
    const { CONFIG } = await import("../src/config.js");
    savedPath = CONFIG.storagePath;
    CONFIG.storagePath = baseDir;
  });

  afterEach(async () => {
    const { CONFIG } = await import("../src/config.js");
    CONFIG.storagePath = savedPath;
    await cleanupTursoTestDirectory(baseDir);
  });

  it("creates the skill_locks table in skills.db and adds no other file", async () => {
    await openStore();
    const columns = await rawRows("SELECT name, type, pk FROM pragma_table_info('skill_locks')");
    expect(columns.map((c) => [c.name, c.type, c.pk])).toEqual([
      ["skill_path", "TEXT", 1],
      ["locked_at", "INTEGER", 0],
    ]);
    expect(readdirSync(baseDir).filter((f) => f.endsWith(".db"))).toEqual(["skills.db"]);
  });

  it("locks, lists, reports and unlocks a skill", async () => {
    const { m, store } = await openStore();
    expect(await m.isSkillLocked(store, "/s/a/SKILL.md")).toBe(false);
    await m.lockSkill(store, "/s/b/SKILL.md", 2_000);
    await m.lockSkill(store, "/s/a/SKILL.md", 1_000);
    expect(await m.isSkillLocked(store, "/s/a/SKILL.md")).toBe(true);
    expect(await m.listSkillLocks(store)).toEqual([
      { skillPath: "/s/a/SKILL.md", lockedAt: 1_000 },
      { skillPath: "/s/b/SKILL.md", lockedAt: 2_000 },
    ]);
    expect(await m.unlockSkill(store, "/s/a/SKILL.md")).toBe(true);
    expect(await m.unlockSkill(store, "/s/a/SKILL.md")).toBe(false);
    expect(await m.isSkillLocked(store, "/s/a/SKILL.md")).toBe(false);
    expect((await m.listSkillLocks(store)).map((l) => l.skillPath)).toEqual(["/s/b/SKILL.md"]);
  });

  it("keeps the first lock time when a skill is locked twice", async () => {
    const { m, store } = await openStore();
    await m.lockSkill(store, "/s/a/SKILL.md", 1_000);
    await m.lockSkill(store, "/s/a/SKILL.md", 9_000);
    expect(await m.listSkillLocks(store)).toEqual([
      { skillPath: "/s/a/SKILL.md", lockedAt: 1_000 },
    ]);
  });

  it("survives closing and reopening skills.db", async () => {
    const { m, store } = await openStore();
    await m.lockSkill(store, "/s/a/SKILL.md", 1_000);
    await m.manager.tursoConnectionManager.closeConnection(join(baseDir, "skills.db"));
    const reopened = new m.SkillStore(m.skillsDbPath(baseDir));
    expect(await m.isSkillLocked(reopened, "/s/a/SKILL.md")).toBe(true);
  });

  it("reads the lock through a fresh handle after a memory space switch resets the stores", async () => {
    const { m, store } = await openStore();
    await m.lockSkill(store, "/s/a/SKILL.md", 1_000);
    await m.resetStoreHandles();
    const fresh = new m.SkillStore(m.skillsDbPath(baseDir));
    expect(await m.isSkillLocked(fresh, "/s/a/SKILL.md")).toBe(true);
    expect((await m.listSkillLocks(fresh)).length).toBe(1);
  });

  it("reads an absent file as no locks and does not create it", async () => {
    const m = await load();
    const store = new m.SkillStore(m.skillsDbPath(baseDir));
    expect(await m.isSkillLocked(store, "/s/a/SKILL.md")).toBe(false);
    expect(await m.listSkillLocks(store)).toEqual([]);
    expect(await m.unlockSkill(store, "/s/a/SKILL.md")).toBe(false);
    expect(await m.pruneSkillLocks(store, () => true)).toEqual([]);
    expect(existsSync(join(baseDir, "skills.db"))).toBe(false);
  });

  it("reads a skills.db made before the table existed as no locks", async () => {
    const { m, store } = await openStore();
    const db = await store.db();
    await db.execute("DROP TABLE skill_locks");
    expect(await m.listSkillLocks(store)).toEqual([]);
    expect(await m.isSkillLocked(store, "/s/a/SKILL.md")).toBe(false);
    expect(await m.pruneSkillLocks(store, () => true)).toEqual([]);
    // init adds the table back, so an upgrade needs no schema version bump.
    await store.init();
    await m.lockSkill(store, "/s/a/SKILL.md", 1_000);
    expect(await m.isSkillLocked(store, "/s/a/SKILL.md")).toBe(true);
  });

  it("refuses to write when skills.db is from a newer OMMS", async () => {
    const { m, store } = await openStore();
    const db = await store.db();
    await db.run("UPDATE skill_meta SET value = '999' WHERE key = 'schema_version'");
    await store.init();
    expect(store.isReadOnly()).toBe(true);
    await expect(m.lockSkill(store, "/s/a/SKILL.md", 1_000)).rejects.toThrow(/newer OMMS/);
    await expect(m.unlockSkill(store, "/s/a/SKILL.md")).rejects.toThrow(/newer OMMS/);
  });

  it("prunes only the rows the caller says are gone", async () => {
    const { m, store } = await openStore();
    await m.lockSkill(store, "/s/keep/SKILL.md", 1_000);
    await m.lockSkill(store, "/s/gone/SKILL.md", 2_000);
    const pruned = await m.pruneSkillLocks(store, (path) => path.includes("/gone/"));
    expect(pruned).toEqual(["/s/gone/SKILL.md"]);
    expect((await m.listSkillLocks(store)).map((l) => l.skillPath)).toEqual(["/s/keep/SKILL.md"]);
  });

  it("does not prune when skills.db is read-only", async () => {
    const { m, store } = await openStore();
    await m.lockSkill(store, "/s/gone/SKILL.md", 1_000);
    const db = await store.db();
    await db.run("UPDATE skill_meta SET value = '999' WHERE key = 'schema_version'");
    await store.init();
    expect(await m.pruneSkillLocks(store, () => true)).toEqual([]);
    expect((await m.listSkillLocks(store)).length).toBe(1);
  });

  it("does not prune a newer skills.db when the store never ran init", async () => {
    const { m, store } = await openStore();
    await m.lockSkill(store, "/s/gone/SKILL.md", 1_000);
    const db = await store.db();
    await db.run("UPDATE skill_meta SET value = '999' WHERE key = 'schema_version'");
    // The read paths (skill activity, bulk archive scope) open the store without init.
    const reader = new m.SkillStore(m.skillsDbPath(baseDir));
    expect(await m.pruneSkillLocks(reader, () => true)).toEqual([]);
    expect(await rawRows("SELECT skill_path FROM skill_locks")).toHaveLength(1);
  });
});
