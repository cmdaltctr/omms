# ADR-061: Profile workflows promote into the existing skills.db proposal pipeline

- **Date:** 2026-12-03
- **Status:** Accepted
- **Deciders:** OMMS owner

## Context

OMMS stores learned recurring workflows in `user-profiles.db` (`profile.workflows`) and stores reviewable `SKILL.md` changes in `skills.db` (`skill_proposals` and `skill_versions`). Promoting a validated profile workflow into an executable loop-ready `SKILL.md` needs review, diff inspection, watched-folder safety checks, Apply, Reject, and Undo across the CLI, agent tools, and web UI.

## Decision

1. **Reuse `skill_proposals` with no parallel store:** Every promoted workflow saves as a standard pending `new` proposal in `skills.db` targeting `<watched folder>/<name>/SKILL.md`, with `baseHash: null`, `diff: lineDiff("", content)`, and `evidenceTurnIds: []`.
2. **Record `"workflow"` provenance in `drafted_by`:** Extend `SkillDraftedBy` to `"model" | "agent" | "workflow"` without changing `SKILL_SCHEMA_VERSION`. Offline deterministic workflow promotions record `draftedBy: "workflow"`, while External API refined promotions record `draftedBy: "model"`.
3. **Never write `SKILL.md` during promotion:** Promotion only creates a pending proposal. Applying to disk, checking watched-folder boundaries, saving previous versions, rejecting, and undoing stay owned by the existing `apply.ts` and `ProposalDecisionDialog` pipeline.
4. **Keep profile reads strictly read-only:** Inspecting or promoting workflows checks `existsSync(user-profiles.db)` before opening and never creates a missing `user-profiles.db` or mutates profile rows. Both `workflows` and `promote-workflow` work even when `skillLearning` turn recording is off.

## Consequences

### Positive

- Zero schema migration and zero compatibility risk for older OMMS binaries (which fall back unknown `drafted_by` strings to `"model"`).
- Every existing safety guard (atomic writes, watched-folder realpath checks, `EEXIST` collision checks, confirmation dialogs, Undo, and bulk pending review) applies automatically.
- One proposal queue across the CLI, agent tools, and Skills page.

### Negative

- Workflow promotions share the `skill_proposals` table with turn-based skill proposals and therefore rely on `draftedBy` and summary text to distinguish their source.

### Neutral

- Turning `skillLearning` on later captures turns for applied workflow skills in the same `skills.db` without extra configuration.

## Alternatives Considered

| Option                                     | Rejected Because                                                                                   |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| **Add a separate `workflow_proposals` DB** | Duplicates review, apply, reject, undo, and UI plumbing and splits user attention into two queues. |
| **Write `SKILL.md` directly on promote**   | Bypasses OMMS's review-first contract and removes Apply confirmation and Undo version tracking.    |
| **Bump `SKILL_SCHEMA_VERSION` for column** | Unnecessary because `drafted_by` is already a `TEXT` column in `skill_proposals`.                  |

## References

- `openspec/changes/archive/2026-12-03-workflow-to-loop-skills/design.md` (Decision 1)
- `src/services/storage/skills/proposals.ts`
- `src/services/skill-learning/profile-workflows.ts`
- `src/core/skill-workflow-operations.ts`
