import type { TursoDb } from "../../turso/turso-db.js";
import { hasNewerSkillSchema, type SkillStore } from "./store.js";

/*
 * Recorded skill paths in `skills.db`, and moving them to a skill's new path
 * when its folder moved. The caller decides which paths moved; this module
 * reads no files.
 */

/** Each table that stores a skill's path, its path column, and whether that column is the key. */
const PATH_COLUMNS = [
  { table: "skill_uses", column: "skill_path", key: false, only: "" },
  // A new-skill proposal not applied yet names a file that does not exist by design.
  {
    table: "skill_proposals",
    column: "skill_path",
    key: false,
    only: " AND (kind != 'new' OR state = 'applied')",
  },
  { table: "skill_versions", column: "path", key: false, only: "" },
  { table: "skill_settings", column: "skill_path", key: true, only: "" },
  { table: "skill_locks", column: "skill_path", key: true, only: "" },
] as const;

/** A recorded path and the watched path it moves to. */
export interface SkillPathMove {
  from: string;
  to: string;
}

/** The path tables in this file. An older file can lack `skill_locks`. */
async function pathColumns(db: TursoDb) {
  const rows = await db.all(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (SELECT value FROM json_each(?))",
    [JSON.stringify(PATH_COLUMNS.map((c) => c.table))]
  );
  const present = new Set(rows.map((row) => String(row.name)));
  return PATH_COLUMNS.filter((c) => present.has(c.table));
}

/** Every distinct skill path any table records. A missing file gives none and stays missing. */
export async function recordedSkillPaths(store: SkillStore): Promise<string[]> {
  const db = await store.existingDb();
  if (!db) return [];
  const parts = (await pathColumns(db)).map(
    ({ table, column, only }) =>
      `SELECT ${column} AS path FROM ${table} WHERE ${column} IS NOT NULL${only}`
  );
  if (parts.length === 0) return [];
  const rows = await db.all(`SELECT DISTINCT path FROM (${parts.join(" UNION ")}) ORDER BY path`);
  return rows.map((row) => String(row.path));
}

/**
 * Rewrites each `from` path to its `to` path in every table, in one
 * transaction. Where a keyed row (mode, lock) already exists for `to`, that
 * row wins and the old one is deleted. Does nothing on a read-only file or a
 * file a newer OMMS wrote.
 */
export async function relinkSkillPaths(
  store: SkillStore,
  moves: readonly SkillPathMove[]
): Promise<void> {
  if (moves.length === 0 || store.isReadOnly() || (await hasNewerSkillSchema(store))) return;
  const db = await store.existingDb();
  if (!db) return;
  const columns = await pathColumns(db);
  await db.transaction("write", async (tx) => {
    for (const { from, to } of moves) {
      for (const { table, column, key, only } of columns) {
        const update = key ? "UPDATE OR IGNORE" : "UPDATE";
        await tx.execute({
          sql: `${update} ${table} SET ${column} = ? WHERE ${column} = ?${only}`,
          args: [to, from],
        });
        if (key) {
          await tx.execute({ sql: `DELETE FROM ${table} WHERE ${column} = ?`, args: [from] });
        }
      }
    }
  });
}
