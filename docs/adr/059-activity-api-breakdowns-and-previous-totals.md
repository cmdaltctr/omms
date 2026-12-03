# ADR-059: The activity API reports hosts, projects, methods, previous-period totals and unused skills

- **Date:** 2026-12-03
- **Status:** Accepted
- **Deciders:** OMMS owner

## Context

`skills.db` already stores `turns.host`, `turns.project_name`, `skill_uses.method` (`read`, `command`, `tool`) and proposal timestamps (`created_at`, `updated_at`), while `GET /api/skills/activity` only returned time series, top skills, totals and available months/years. The owner asked for charts by host, project and invocation method, period-over-period change in the count strip, an unused-skills list aligned with the chosen Activity range, and a median proposal decision time.

## Decision

1. **Additive response fields on `GET /api/skills/activity`:** Add `hosts`, `projects` (top 8), `projectTotal`, `methods`, `previous` and `unused` without changing any existing field. Older web clients ignore the extra fields; newer web clients default missing fields to empty values (`normaliseActivity`).
2. **Consistent counting rules (`design.md` decision 3):**
   - A use is one row of the shared `uses` CTE (one turn and one skill). The sum of `hosts[].uses` and the sum of `methods[].uses` each equal `totals.uses`.
   - `hostUseRows` and `projectUseRows` join `turns` back onto the `uses` CTE instead of altering `USES_CTES`, so existing rankings and time series stay byte for byte unchanged.
   - `methodUseRows` selects the method of the first use of that skill in that turn (lowest `position`, with `NULL` read as `-1` and ties broken alphabetically by method name).
   - `previous` reuses `skillUseRows` over `previousWindow(query, window)` (same number of days, prior calendar month, prior 12 months, or `null` for Years).
   - `unused` derives from the current skill index minus paths present in `skillUseRows` for the window, requiring no extra database query.
3. **Browser-derived proposal decision time:** `GET /api/skills/proposals` already sends `createdAt`, `updatedAt`, `state` and `appliedBy` for all proposals. The browser computes the median of `updatedAt - createdAt` over `applied` proposals with `appliedBy` `person` or `agent` and `rejected` proposals, omitting automatic applies, `undone`, `stale` and `pending`.

## Consequences

### Positive

- No `skills.db` schema migration is needed.
- Every breakdown chart agrees with the window total and the existing ranking queries stay untouched.
- Existing API callers remain fully compatible.

### Negative

- Proposal decision time omits `undone` proposals because `updated_at` is overwritten when a proposal is undone and there is no separate decision event table.

### Neutral

- Breakdown SQL lives in `src/services/storage/skills/breakdown-queries.ts`, keeping SQL inside the storage port and keeping `turn-queries.ts` under the 500-line ceiling.

## Alternatives Considered

| Option                                                       | Rejected Because                                                                                                       |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| **Add columns to `USES_CTES` directly**                      | Risks subtle grouping shifts in the existing ranking and time-series queries that depend on `USES_CTES`.               |
| **Separate HTTP endpoints per breakdown chart**              | Multiplies round trips on every range switch and risks range skew between charts and the count strip.                  |
| **Add a `decided_at` column or events table to `skills.db`** | Adds a schema migration for a single summary metric when `updated_at` already covers person/agent applies and rejects. |

## References

- `openspec/changes/skills-page-charts-and-tabs/design.md` (decisions 2, 3, 4, 15)
- `src/services/storage/skills/uses-sql.ts`
- `src/services/storage/skills/breakdown-queries.ts`
- `src/services/skill-learning/activity.ts`
- `src/services/skill-learning/activity-range.ts`
- `web/src/lib/skill-activity.ts`
