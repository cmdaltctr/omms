import type { SkillsDb } from "./turn-queries.js";
import { USES_CTES } from "./uses-sql.js";

/*
 * Activity breakdown queries over `skills.db`: uses and failed turns grouped
 * by host, project and first-use invocation method. Each query reuses the
 * shared `USES_CTES` without altering it, so every breakdown sums to the same
 * window total as the existing charts and ranking.
 */

type Row = Record<string, unknown>;

/** `host`, `uses` and `failed` per host in `[start, end)`, most used first. */
export function hostUseRows(
  db: SkillsDb,
  entriesJson: string,
  start: number,
  end: number
): Promise<Row[]> {
  return db.all(
    `WITH ${USES_CTES}
     SELECT t.host, COUNT(*) AS uses, SUM(u.failed) AS failed
     FROM uses u
     JOIN turns t ON t.id = u.turn_id
     WHERE u.created_at < ?
     GROUP BY t.host
     ORDER BY uses DESC, t.host ASC`,
    [entriesJson, start, end]
  );
}

/** `project`, `uses` and `failed` per project in `[start, end)`, most used first (`NULL` last on ties). */
export function projectUseRows(
  db: SkillsDb,
  entriesJson: string,
  start: number,
  end: number
): Promise<Row[]> {
  return db.all(
    `WITH ${USES_CTES}
     SELECT t.project_name AS project, COUNT(*) AS uses, SUM(u.failed) AS failed
     FROM uses u
     JOIN turns t ON t.id = u.turn_id
     WHERE u.created_at < ?
     GROUP BY t.project_name
     ORDER BY uses DESC, (t.project_name IS NULL) ASC, t.project_name ASC`,
    [entriesJson, start, end]
  );
}

/**
 * `method`, `uses` and `failed` per first-use invocation method in `[start, end)`,
 * most used first. Each `(turn_id, name, path)` takes the method of its lowest
 * `COALESCE(position, -1)` row; ties at the same position take the first method
 * by name (`MIN(su.method)`).
 */
export function methodUseRows(
  db: SkillsDb,
  entriesJson: string,
  start: number,
  end: number
): Promise<Row[]> {
  return db.all(
    `WITH ${USES_CTES},
     use_method AS (
       SELECT
         u.turn_id,
         u.name,
         u.path,
         u.failed,
         (
           SELECT MIN(su.method)
           FROM skill_uses su
           WHERE su.turn_id = u.turn_id
             AND su.skill_name = u.name
             AND COALESCE(su.position, -1) = f.position
             AND (
               CASE
                 WHEN su.skill_path IS NOT NULL AND EXISTS (SELECT 1 FROM idx WHERE idx.path = su.skill_path)
                   THEN su.skill_path
                 WHEN su.skill_path IS NULL AND (SELECT COUNT(*) FROM idx WHERE idx.name = su.skill_name) = 1
                   THEN (SELECT idx.path FROM idx WHERE idx.name = su.skill_name)
                 ELSE NULL
               END
             ) IS u.path
         ) AS method
       FROM uses u
       JOIN first_use f
         ON f.turn_id = u.turn_id AND f.name = u.name AND f.path IS u.path
       WHERE u.created_at < ?
     )
     SELECT method, COUNT(*) AS uses, SUM(failed) AS failed
     FROM use_method
     WHERE method IS NOT NULL
     GROUP BY method
     ORDER BY uses DESC, method ASC`,
    [entriesJson, start, end]
  );
}

/** All-time latest recorded use timestamp (`last_used_at`) per indexed skill path. */
export function lastUsedByPathRows(db: SkillsDb, entriesJson: string): Promise<Row[]> {
  return db.all(
    `WITH ${USES_CTES}
     SELECT u.path, MAX(u.created_at) AS last_used_at
     FROM uses u
     WHERE u.path IS NOT NULL
     GROUP BY u.path`,
    [entriesJson, 0]
  );
}
