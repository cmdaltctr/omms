# ADR-063: Workflow promotion UI placement in Skills Ideas and User profile

- **Date:** 2026-12-03
- **Status:** Accepted

## Context

Profile workflows live on `/user-profile#profile-workflows`, while skill creation ideas and pending proposals live on `/skills`. Adding a seventh top-level section chip on `/skills` would crowd the six-chip bar (`SKILLS_CHIP_SECTIONS`) and split "new skill ideas" across two places. Users also inspect recurring workflows on `/user-profile` and expect a direct action right beside the workflow they are looking at.

## Decision

Expose workflow-to-loop-skill promotion through two co-located entry points backed by one shared dialog (`PromoteWorkflowDialog`):

1. **`/skills#skills-section-ideas` (`WorkflowLoopIdeas`):** Render a **From profile workflows** subsection above the existing **From recorded turns** (`SkillIdeas`) subsection inside the existing **Ideas** chip. Keep the six-chip bar unchanged. Because profile workflows come from `user-profiles.db` and offline generation makes no model call, **From profile workflows** stays active even when turn recording is off.
2. **`/user-profile#profile-workflows` (`WorkflowPromoteAction`):** Render a compact **Promote to loop skill** button in the footer of each workflow card. Extracting `WorkflowPromoteAction` into its own component keeps `ProfileView.tsx` below the 500-line ceiling (`tests/file-size-ceiling.test.ts`).
3. **Shared `PromoteWorkflowDialog`:** Both entry points open the same modal dialog. The dialog previews the 4-part loop skill via `POST /api/skills/workflows/preview` without writing to `skills.db`, displays the 4-part contract checklist, defaults to deterministic offline generation, discloses external API cost before confirmation when switching to model refinement, and creates only a `pending` proposal on confirm.
4. **Waiting proposal handoff:** After confirmation, the dialog links straight to `/skills#skills-section-pending` with `#skill-proposal-<id>` so `SkillsView` selects the **Pending proposals** chip, pages to the new card, scrolls to it, and outlines it.

## Consequences

- The six-chip navigation model on `/skills` stays clean and predictable.
- Both entry points enforce identical validation, preview, cost disclosure, and confirmation behaviour through one component.
- Ineligible workflows stay visible with explicit disabled reasons (`aria-describedby` + `Tooltip` + `sr-only`), so users know why promotion is blocked without guessing.
- All user-visible strings and accessible labels live in `web/src/lib/i18n/skills.ts` with full English, Chinese, and Arabic parity checked by `tests/web-translations-parity.test.ts`.
