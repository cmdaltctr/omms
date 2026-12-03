# ADR-062: Four-part loop-ready SKILL.md contract and offline-first generation

- **Date:** 2026-12-03
- **Status:** Accepted
- **Deciders:** OMMS owner

## Context

Profile workflows contain high-signal sequences learned from real developer work, but raw workflow step lists lack the structure coding harnesses need to run safely in automated verify-and-fix loops: trigger phrasing for skill discovery, bounded retry limits, exhaustion escalation rules, and explicit stop gates before git mutations or destructive operations.

## Decision

1. **Enforce a 4-part structural contract (`validateLoopSkillMarkdown`):** Every loop-ready `SKILL.md` produced from a workflow must pass validation for four parts before OMMS returns or saves it:
   - YAML frontmatter (`name`, non-empty `description`) plus a `## When to use` trigger section.
   - `## Workflow steps` numbered list preserving the workflow's ordered steps and cross-referencing matched watched skills where relevant.
   - `## Verify-and-retry loop` with concrete verification checks, a bounded integer retry cap (`Max retries: <N>`, 1 to 10, default 3), and an explicit exhaustion stop rule.
   - `## Stop gates` requiring explicit user approval before `git commit`, `git push`, pull request merge, and destructive actions.
2. **Default to offline deterministic generation:** `generateLoopSkillDeterministic` runs with zero LLM calls, extracts shell checks from steps, sanitises YAML frontmatter values, and produces reproducible Markdown guaranteed to pass the 4-part validator.
3. **Keep External API refinement opt-in:** When the caller explicitly requests model refinement (`useModel: true` / `--use-model`), OMMS sends the deterministic baseline, workflow metadata, and matched watched skills through the shared `SkillModel` port, reuses `skillDraftBackoff` and existing reason codes (`not-configured`, `timeout`, `invalid-reply`, `http-<status>`), and rejects replies that fail `validateLoopSkillMarkdown`.
4. **Deterministic workflow identity and readiness ranking:** Assign each workflow a stable `wf_<12-hex>` ID from its normalised description and steps, filter eligibility on `pendingValidation !== true`, at least 3 non-empty steps, and `frequency >= minFrequency` (default 2), and compute a 0.00 to 1.00 readiness score from frequency, confidence, and step completeness.

## Consequences

### Positive

- Instant, zero-cost, offline-capable promotion that works even without an External API key configured.
- Reproducible output makes unit tests, dry-run previews, and cross-surface parity deterministic.
- Structural validation blocks runaway loops or missing stop gates even when External API refinement is used.

### Negative

- Offline trigger phrasing and step annotations are template-driven rather than prose-polished unless the user opts into External API refinement.

### Neutral

- The validator checks structural invariants and headings without overfitting to exact wording, allowing External API refinement to improve copy while preserving safety guarantees.

## Alternatives Considered

| Option                                       | Rejected Because                                                                         |
| -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **External API only (no offline path)**      | Breaks offline CLI use, adds latency and model cost by default, and makes tests flaky.   |
| **Freeform Markdown without validation**     | Lets model drafts omit retry caps or stop gates, risking runaway loops or unwanted push. |
| **Store workflow IDs in `user-profiles.db`** | Mutates profile records on read and risks version conflicts with live profile learning.  |

## References

- `openspec/changes/archive/2026-12-03-workflow-to-loop-skills/design.md` (Decision 2)
- `src/services/skill-learning/workflow-ranking.ts`
- `src/services/skill-learning/loop-skill-generator.ts`
