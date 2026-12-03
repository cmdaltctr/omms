/*
 * Shared SQL fragments for skill use queries in `skills.db`. Ranking, activity
 * time series and usage breakdowns all reuse `USES_CTES` so they agree on every
 * count and exclude skills currently inside `<watched>/archived/` (ADR-057).
 */

// A recorded path counts only while the index still lists it. A use with no
// path takes the index path when exactly one watched skill has that name.
// Uses recorded under `<watched>/archived/` or belonging to a currently archived
// skill's original path (or unique name) are excluded until the skill is restored.
// Each turn counts once per skill, even when it used the skill twice.
// A failed tool call counts only when it came after the skill was used: its
// order is above the earliest use position in that turn. A NULL position (a
// row from before the column) and -1 (a slash command) count every failure.
// A review (a draft with no change, or an automatic review) counts as a proposal.
// The activity charts reuse these CTEs (idx, resolved, first_use, uses) so they
// count a use and a failed turn the same way. Parameters: the index JSON, then
// the earliest turn time.
export const USES_CTES = `
idx_raw AS (
  SELECT
    json_extract(value, '$.name') AS name,
    json_extract(value, '$.path') AS path,
    json_extract(value, '$.archived') AS archived,
    json_extract(value, '$.excluded') AS excluded,
    json_extract(value, '$.excludedName') AS excluded_name
  FROM json_each(?)
),
idx AS (
  SELECT name, path FROM idx_raw WHERE path IS NOT NULL
),
archived_prefix AS (
  SELECT archived AS prefix FROM idx_raw WHERE archived IS NOT NULL
),
excluded_path AS (
  SELECT excluded AS path FROM idx_raw WHERE excluded IS NOT NULL
),
excluded_name AS (
  SELECT excluded_name AS name FROM idx_raw WHERE excluded_name IS NOT NULL
),
resolved AS (
  SELECT
    su.turn_id,
    su.skill_name AS name,
    CASE
      WHEN su.skill_path IS NOT NULL AND EXISTS (SELECT 1 FROM idx WHERE idx.path = su.skill_path)
        THEN su.skill_path
      WHEN su.skill_path IS NULL AND (SELECT COUNT(*) FROM idx WHERE idx.name = su.skill_name) = 1
        THEN (SELECT idx.path FROM idx WHERE idx.name = su.skill_name)
      ELSE NULL
    END AS path,
    t.created_at,
    COALESCE(su.position, -1) AS position
  FROM skill_uses su
  JOIN turns t ON t.id = su.turn_id
  WHERE t.created_at >= ?
    AND NOT (
      su.skill_path IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM archived_prefix ap
        WHERE substr(su.skill_path, 1, length(ap.prefix)) = ap.prefix
      )
    )
    AND NOT (
      su.skill_path IS NOT NULL
      AND EXISTS (SELECT 1 FROM excluded_path ep WHERE ep.path = su.skill_path)
    )
    AND NOT (
      su.skill_path IS NULL
      AND EXISTS (SELECT 1 FROM excluded_name en WHERE en.name = su.skill_name)
    )
),
first_use AS (
  SELECT turn_id, name, path, created_at, MIN(position) AS position
  FROM resolved
  GROUP BY turn_id, name, path
),
uses AS (
  SELECT
    f.turn_id,
    f.name,
    f.path,
    f.created_at,
    EXISTS (
      SELECT 1 FROM tool_calls tc
      WHERE tc.turn_id = f.turn_id AND tc.outcome = 'error' AND tc.position > f.position
    ) AS failed
  FROM first_use f
)`;

/** The SQL that turns a use time into its bucket key. */
export const BUCKET_SQL: Record<"day" | "month" | "year", string> = {
  day: `date(u.created_at / 1000, 'unixepoch')`,
  month: `strftime('%Y-%m', u.created_at / 1000, 'unixepoch')`,
  year: `strftime('%Y', u.created_at / 1000, 'unixepoch')`,
};
