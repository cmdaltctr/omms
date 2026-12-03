import { SkillStoreError, hasNewerSkillSchema, type SkillStore } from "./store.js";
import type { TursoDb } from "../../turso/turso-db.js";

/**
 * Skill locks in `skills.db`. A locked skill is skipped by Archive all and
 * Auto archive. Built on the `SkillStore` connection, so a memory space switch
 * resets it with the rest of the store. Call `store.init()` before a write; it
 * adds the table to an older file, so the schema version does not change.
 * Reads on a missing file or a file without the table return empty values and
 * do not create anything. This module reads no files: callers decide which
 * rows are stale and pass that rule to `pruneSkillLocks`.
 */

export interface SkillLock {
  /** Full path of the locked skill's `SKILL.md`. */
  skillPath: string;
  lockedAt: number;
}

/** The connection when `skills.db` and its `skill_locks` table exist, else null. */
async function lockDb(store: SkillStore): Promise<TursoDb | null> {
  const db = await store.existingDb();
  if (!db) return null;
  const table = await db.get(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'skill_locks'"
  );
  return table ? db : null;
}

function assertWritable(store: SkillStore): void {
  if (store.isReadOnly()) {
    throw new SkillStoreError("skills.db is from a newer OMMS and is read-only", "read_only");
  }
}

/** Locks a skill. A second lock keeps the first time. */
export async function lockSkill(store: SkillStore, skillPath: string, now: number): Promise<void> {
  assertWritable(store);
  const db = await store.db();
  await db.run("INSERT OR IGNORE INTO skill_locks (skill_path, locked_at) VALUES (?, ?)", [
    skillPath,
    now,
  ]);
}

/** Clears a lock. Returns false when the skill was not locked. */
export async function unlockSkill(store: SkillStore, skillPath: string): Promise<boolean> {
  assertWritable(store);
  const db = await lockDb(store);
  if (!db) return false;
  return (await db.run("DELETE FROM skill_locks WHERE skill_path = ?", [skillPath])) > 0;
}

export async function isSkillLocked(store: SkillStore, skillPath: string): Promise<boolean> {
  const db = await lockDb(store);
  if (!db) return false;
  const row = await db.get("SELECT 1 AS found FROM skill_locks WHERE skill_path = ?", [skillPath]);
  return row !== null;
}

/** Every lock, ordered by path. */
export async function listSkillLocks(store: SkillStore): Promise<SkillLock[]> {
  const db = await lockDb(store);
  if (!db) return [];
  const rows = await db.all("SELECT skill_path, locked_at FROM skill_locks ORDER BY skill_path");
  return rows.map((row) => ({
    skillPath: String(row.skill_path),
    lockedAt: Number(row.locked_at),
  }));
}

/**
 * Deletes the locks whose skill `isGone` reports as gone, and returns their
 * paths. Does nothing on a read-only file, or on a file a newer OMMS wrote
 * even when the store never ran `init()`. A caller that cannot tell a missing
 * skill from an unreachable folder should say "not gone".
 */
export async function pruneSkillLocks(
  store: SkillStore,
  isGone: (skillPath: string) => boolean
): Promise<string[]> {
  if (store.isReadOnly() || (await hasNewerSkillSchema(store))) return [];
  const gone = (await listSkillLocks(store)).map((l) => l.skillPath).filter(isGone);
  if (gone.length === 0) return [];
  const db = await store.db();
  for (const path of gone) await db.run("DELETE FROM skill_locks WHERE skill_path = ?", [path]);
  return gone;
}
