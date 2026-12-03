# TDR-096: Usage breakdowns join back to the shared uses CTE

- **Date:** 2026-12-03
- **Status:** Accepted
- **Deciders:** OMMS owner
- **Tags:** skills, sqlite, activity, storage-port

## Context

`GET /api/skills/activity` gained usage breakdowns by host (`turns.host`), project (`turns.project_name`) and invocation method (`skill_uses.method`), while every breakdown must agree with the window total (`totals.uses` and `totals.failed`).

All existing skill-use queries (ranking, daily series, monthly/yearly buckets, top skills) build on one shared CTE chain, `USES_CTES` (`idx` -> `resolved` -> `first_use` -> `uses`), now extracted into `src/services/storage/skills/uses-sql.ts`. That CTE intentionally projects only `(turn_id, name, path, created_at, failed)` and drops `host`, `project_name` and `method`. Changing `USES_CTES` to carry extra columns, especially `method` (where one turn can hold multiple `skill_uses` rows per skill with different methods), would risk changing the `GROUP BY` semantics in `first_use` and shifting the skill ranking or time-series totals.

## Decision

Keep the projected columns and grouping of `USES_CTES` unchanged in `src/services/storage/skills/uses-sql.ts` (adding only the `archived/` prefix and archived-skill exclusion filters in `resolved` per ADR-057), and implement the breakdown queries (`hostUseRows`, `projectUseRows`, `methodUseRows` and `lastUsedByPathRows`) in `src/services/storage/skills/breakdown-queries.ts` by joining back onto `uses` and `first_use`:

1. **`hostUseRows` and `projectUseRows`:** Join `turns t ON t.id = u.turn_id` after `uses u`, filter `u.created_at < ?`, and group by `t.host` or `t.project_name`. Because `u.turn_id` came from `turns`, the join is 1-to-1 and the sum of `uses` equals `totals.uses`.
2. **`methodUseRows` (first-use method rule):** Join `first_use f` on `(turn_id, name, path)` using SQLite's NULL-safe `IS` operator (`f.path IS u.path`), then select `MIN(su.method)` from `skill_uses su` matching the same turn, skill name, resolved path (`IS u.path`) and lowest position (`COALESCE(su.position, -1) = f.position`). Taking `MIN(su.method)` deterministically picks the alphabetically first method when two rows share the lowest position, and guarantees every row in `uses` maps to exactly one method so `SUM(methods.uses) === totals.uses`.

## Consequences

### Positive

- Ranking, time-series and top-skill queries stay completely untouched and pass `tests/skill-turn-queries-characterisation.test.ts` with identical counts.
- `hosts[].uses` and `methods[].uses` are guaranteed by construction to sum to `totals.uses`.
- Extracting `USES_CTES` and `BUCKET_SQL` into `uses-sql.ts` and putting breakdown queries in `breakdown-queries.ts` keeps all SQL inside `src/services/storage/` and keeps `turn-queries.ts` well under the 500-line ceiling.

### Negative

- `methodUseRows` repeats the resolved-path `CASE` expression inside its correlated subquery to avoid changing `USES_CTES`.

### Neutral

- No schema change to `skills.db` is needed.

## Alternatives Considered

| Option                                                              | Rejected Because                                                                                                                           |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Add `host`, `project_name` and `method` directly to `USES_CTES`** | Including `method` in `first_use` would either multiply rows per turn or require rewriting the `GROUP BY` used by ranking and time series. |
| **Query `skill_uses` directly without `USES_CTES`**                 | Duplicates the watched-index path resolution and post-use failure rules, risking drift between breakdown totals and `totals.uses`.         |

## How to Recognise / Handle This Again

1. If a breakdown chart total ever differs from the count strip's `Uses` or `Failed turns`, check that the query joins `uses` from `src/services/storage/skills/uses-sql.ts` and uses NULL-safe `IS` when joining on `path`.
2. If the path-resolution rule in `USES_CTES` (`resolved` CTE) changes, update the matching `CASE` expression in `methodUseRows` in `src/services/storage/skills/breakdown-queries.ts` and run `tests/skill-learning-activity.test.ts`.

## Revisit Triggers

- If `skills.db` ever gains a materialised per-turn skill-use summary table or `USES_CTES` is refactored across all callers.

## References

- `src/services/storage/skills/uses-sql.ts`
- `src/services/storage/skills/breakdown-queries.ts`
- `src/services/storage/skills/turn-queries.ts`
- `tests/skill-learning-activity.test.ts`
- `tests/skill-turn-queries-characterisation.test.ts`
- [ADR-059](../adr/059-activity-api-breakdowns-and-previous-totals.md)
