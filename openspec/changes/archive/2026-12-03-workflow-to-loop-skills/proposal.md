# Proposal

## Why

OMMS already records recurring developer workflows in the user profile (`profile.workflows`, with frequency, confidence, validation state, and ordered steps) and already runs a reviewed `SKILL.md` proposal pipeline in `skills.db` across the CLI, agent tools, and web UI. Today those two halves do not connect: a validated workflow with hundreds of recorded runs stays passive text in the profile instead of becoming an executable, loop-ready `SKILL.md` that coding harnesses (Claude Code, Antigravity, OpenCode, Pi) can trigger, run through a bounded verify-and-fix loop, and feed back into `skills.db`.

## What Changes

- Add a shared workflow-to-loop-skill engine in `src/services/skill-learning/` that inspects and ranks active profile workflows by validation status, frequency, confidence, and step completeness, matches referenced watched skills, and derives safe kebab-case skill names.
- Enforce a deterministic 4-part loop-ready `SKILL.md` contract through a shared structural validator:
  1. YAML frontmatter (`name`, `description`) plus explicit trigger phrasing and conditions for Claude Code, Antigravity, OpenCode, and Pi.
  2. Ordered workflow steps copied from the recorded profile workflow, cross-referencing matching watched skills (such as OpenSpec skills or `s-handoff`) when present.
  3. A verify-and-retry loop specifying concrete verification checks, a bounded maximum retry cap (default 3, configurable 1 to 10), and an escalation stop rule when retries are exhausted.
  4. Explicit stop gates requiring user approval before `git commit`, `git push`, pull request merge, or destructive operations.
- Support both an offline deterministic generator (zero LLM calls, default, fast, reproducible, recorded as `draftedBy: "workflow"`) and an optional External API refinement path (opt-in, recorded as `draftedBy: "model"`, reusing `SkillModel`, backoff, and failure codes).
- Feed promoted workflows directly into the existing `skills.db` pending-proposal flow (`kind: "new"`, `state: "pending"`) so review, diff inspection, Apply, Reject, and Undo work identically with no parallel proposal store and no schema version bump.
- Expose full surface parity over one shared code path (`runSkillOperation`):
  - **CLI**: `om-memory-system skills workflows` and `om-memory-system skills promote-workflow`.
  - **Agent tool / MCP**: `workflows` and `promote-workflow` modes on the `skills` tool across Pi, OpenCode, and Claude Code (`mcp__omms__skills`).
  - **Web API & Web UI (`web/`)**: `/api/skills/workflows`, `/api/skills/workflows/preview`, and `/api/skills/workflows/promote`; a **From profile workflows** subsection inside Skills -> Ideas (preserving the existing 6-chip bar) and a **Promote to loop skill** action on Profile -> Workflows cards, both opening one shared `PromoteWorkflowDialog` that links directly into **Pending proposals**.
- Record architectural and technical decisions in `docs/adr/` (ADR-061 to ADR-063) and `docs/tdr/` (TDR-100), update user guides (`docs/features/skill-learning.md`, `docs/features/cli.md`, `docs/web-ui/web-ui.md`, `docs/README.md`), and prove the closed loop end to end in an isolated scratch `HOME` using a real harness CLI (`claude` 2.1.335) against a synthetic scratch git repository.

## Capabilities

### New Capabilities

- `workflow-loop-skills`: Ranking promotable profile workflows, generating and validating 4-part loop-ready `SKILL.md` files (deterministic offline and optional External API refinement), and saving them as pending `new` proposals in `skills.db`.

### Modified Capabilities

- `skill-learning-proposals`: Add `workflows` and `promote-workflow` modes to the shared `skills` operations, CLI (`om-memory-system skills`), and agent `skills` tool across Pi, OpenCode, and Claude Code, and record `"workflow"` provenance in `draftedBy`.
- `web-skills`: Add workflow-to-loop-skill discovery and promotion in the Skills -> Ideas section and on Profile -> Workflows cards through one shared `PromoteWorkflowDialog` that previews the 4-part contract, confirms before saving, and links directly to the created card in Pending proposals.

## Impact

- **Core & Services**: New modules `src/services/skill-learning/workflow-ranking.ts`, `src/services/skill-learning/loop-skill-generator.ts`, `src/core/skill-workflow-operations.ts`, `src/services/skill-workflow-routes.ts`; small additive wiring in `src/services/storage/skills/proposals.ts`, `src/services/skill-learning/operations-deps.ts`, `src/core/skill-operations.ts`, `src/core/skills-tool.ts`, `src/services/skill-routes.ts`.
- **Adapters & CLI**: Additive mode and flag wiring in `src/cli/skills-command.ts`, `src/adapters/pi/skills-tool.ts`, `hooks/omms-skills-tool.jsx` (OpenCode V2 inherits `SKILLS_TOOL_INPUT_SCHEMA` directly from `src/core/skills-tool.ts`).
- **Web UI**: New components `web/src/lib/components/skills/PromoteWorkflowDialog.tsx`, `web/src/lib/components/skills/WorkflowLoopIdeas.tsx`, `web/src/lib/components/explorer/WorkflowPromoteAction.tsx`; small additive wiring in `web/src/lib/skills-api.ts`, `web/src/lib/components/skills/SkillsSections.tsx`, `web/src/lib/components/skills/SkillsView.tsx`, `web/src/lib/components/explorer/ProfileView.tsx`, and translation tables (`web/src/lib/i18n/skills.ts`, `web/src/lib/i18n/translations.ts`).
- **Storage & Compatibility**: Zero breaking changes and zero SQLite schema version bump (`skill_proposals.drafted_by` is already `TEXT`); read paths never create `user-profiles.db` or `skills.db` when missing.
- **Dependencies**: None added.
