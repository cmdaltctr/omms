# Design

## Context

OMMS stores learned user workflows in `user-profiles.db` (`UserProfileWorkflow`: `description`, `steps`, `confidence`, `frequency`, `evidence`, `lastSeen`, `pendingValidation`) and stores reviewable `SKILL.md` proposals in `skills.db` (`skill_proposals` and `skill_versions`). Both subsystems are already host-neutral and wired across the CLI, agent tools, and web UI. See `proposal.md` for motivation.

Key repository constraints that shape this design:

- **File size ceiling (500 lines):** `tests/file-size-ceiling.test.ts` enforces 500 lines or fewer for every `.ts`/`.tsx` file in `src/` and `web/src/`. Several files we touch are close to the limit: `src/core/skill-operations.ts` (471 lines), `src/services/skill-routes.ts` (446 lines), and `web/src/lib/components/explorer/ProfileView.tsx` (463 lines). All new logic must live in dedicated sibling modules, leaving only minimal delegation wiring in those existing files.
- **Modularity ratchets:** `tests/modularity-ratchets.test.ts` forbids new `CONFIG` imports in `src/core/` and `src/services/`, raw SQL outside `src/services/storage/` and `src/services/turso/`, and adapter imports in shared layers. New core and service modules must take settings and stores as explicit dependencies.
- **Read-only missing stores:** Reads on a missing `skills.db` or `user-profiles.db` must return empty results without creating database files on disk.
- **No parallel proposal store and no schema bump:** `skill_proposals.drafted_by` is already a `TEXT` column, so storing `"workflow"` alongside `"model"` and `"agent"` needs no `SKILL_SCHEMA_VERSION` change and preserves full compatibility with Apply, Reject, Undo, `ProposalList`, `ProposalCard`, and `ProposalDecisionDialog`.
- **Web UI standards:** `omms-design`, `web/CLAUDE.md`, and `PRODUCT.md` require shared primitives from `web/src/lib/components/ui/`, confirmation before state-changing requests, visible cost disclosure before LLM calls, `PagedList` for lists that can grow past 5 rows, logical RTL CSS classes, `<bdi>` around user text, and full `en`/`zh`/`ar` translation parity (`tests/web-translations-parity.test.ts`).

## Goals / Non-Goals

**Goals:**

- Rank active profile workflows deterministically by validation state, frequency, confidence, and step completeness, while matching referenced watched skills and avoiding skill-name collisions.
- Enforce a validated 4-part loop-ready `SKILL.md` contract across both offline deterministic generation (default, zero LLM calls) and optional External API refinement.
- Feed every promoted workflow directly into `skills.db` as a standard pending `new` proposal so review, diff inspection, Apply, Reject, and Undo work identically across CLI, agent tools, and Web UI.
- Keep one shared operation layer (`runSkillOperation`) behind CLI, Pi, OpenCode V2, Claude Code (`mcp__omms__skills`), and Web API routes.
- Prove the full closed loop in a scratch `HOME` with a real harness CLI (`claude` 2.1.335), confirming skill loading, verify-and-retry loop execution, stop-gate adherence, and skill-turn capture back into scratch `skills.db`.

**Non-Goals:**

- Building a separate workflow-proposal database, table, or custom apply/undo mechanism.
- Automatically writing `SKILL.md` files to disk without going through pending-proposal review and Apply.
- Mutating `user-profiles.db` when inspecting or promoting workflows.
- Adding a seventh section chip to the Skills page or introducing new npm dependencies.
- Running live verification against real `~/.omms`, `~/.agents/skills/`, or real `~/.claude`.

## Architecture and Module Map

```text
user-profiles.db (read-only)         Watched skill folders (SkillIndex)
         │                                          │
         ▼                                          ▼
src/services/skill-learning/workflow-ranking.ts  (pure ranking, IDs, slug & skill matching)
         │
         ▼
src/services/skill-learning/loop-skill-generator.ts  (4-part contract validator, offline generator, opt-in LLM refiner)
         │
         ▼
src/core/skill-workflow-operations.ts  (workflows + promote-workflow handlers for runSkillOperation)
         │
         ├──► src/core/skill-operations.ts + src/core/skills-tool.ts (shared core & tool schema)
         │       ├──► src/cli/skills-command.ts        (om-memory-system skills workflows | promote-workflow)
         │       ├──► src/adapters/pi/skills-tool.ts   (Pi skills tool)
         │       ├──► src/v2/tools.ts                  (OpenCode V2 skills tool via SKILLS_TOOL_INPUT_SCHEMA)
         │       └──► hooks/omms-skills-tool.jsx       (Claude Code mcp__omms__skills)
         │
         └──► src/services/skill-workflow-routes.ts    (delegated from src/services/skill-routes.ts)
                 ├──► web/src/lib/components/skills/WorkflowLoopIdeas.tsx   (Skills -> Ideas)
                 ├──► web/src/lib/components/explorer/WorkflowPromoteAction.tsx (Profile -> Workflows)
                 └──► web/src/lib/components/skills/PromoteWorkflowDialog.tsx   (shared preview + confirm)
                                      │
                                      ▼
                     skills.db (existing skill_proposals, kind="new", state="pending")
                                      │
                                      ▼
                     Existing Apply / Reject / Undo + PendingProposals + ProposalCard
```

### New Modules (all kept under 350 lines)

| File                                                        | Responsibility                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/services/skill-learning/workflow-ranking.ts`           | Pure deterministic workflow ID hashing, eligibility filtering, readiness scoring (`0.00` to `1.00`), kebab-case name derivation with watched-skill collision avoidance, matched watched-skill detection, and waiting-proposal lookup.                                   |
| `src/services/skill-learning/loop-skill-generator.ts`       | Shared 4-part loop-ready `SKILL.md` validator (`validateLoopSkillMarkdown`), offline deterministic Markdown generator (`generateLoopSkillDeterministic`), and optional External API refiner (`refineLoopSkillWithModel`) using `SkillModel` and `skillDraftBackoff`.    |
| `src/services/skill-learning/profile-workflows.ts`          | Thin read-only loader wired in `operations-deps.ts` that resolves the active profile user ID (`resolveProfileUserId`), checks `existsSync(user-profiles.db)` before opening, reads `UserProfileWorkflow[]` without creating the database, and returns `[]` when absent. |
| `src/core/skill-workflow-operations.ts`                     | Shared `workflowsMode` and `promoteWorkflowMode` handlers called by `runSkillOperation` (mirroring `src/core/skill-archive-operations.ts`).                                                                                                                             |
| `src/services/skill-workflow-routes.ts`                     | HTTP route module delegated from `src/services/skill-routes.ts` for `GET /api/skills/workflows`, `POST /api/skills/workflows/preview`, and `POST /api/skills/workflows/promote` (mirroring `src/services/skill-archive-routes.ts`).                                     |
| `web/src/lib/components/skills/PromoteWorkflowDialog.tsx`   | Shared preview-and-confirm dialog for promoting a workflow into a pending proposal and jumping to `#skills-section-pending`.                                                                                                                                            |
| `web/src/lib/components/skills/WorkflowLoopIdeas.tsx`       | Paged list of promotable profile workflows mounted inside Skills -> Ideas (`#skills-section-ideas`).                                                                                                                                                                    |
| `web/src/lib/components/explorer/WorkflowPromoteAction.tsx` | Compact action button + tooltip wrapper mounted in `ProfileView.tsx` workflow cards so `ProfileView.tsx` stays below 500 lines.                                                                                                                                         |

## Decisions (ADRs for Phase 2 `docs/adr/`)

### Decision 1 (ADR-061): Promote profile workflows into the existing `skills.db` proposal pipeline

- **Choice:** Represent every promoted workflow as a standard `skill_proposals` row with `kind: "new"`, `state: "pending"`, `skillPath: <folder>/<name>/SKILL.md`, `baseHash: null`, `diff: lineDiff("", content)`, `evidenceTurnIds: []`, and `draftedBy: "workflow"` (offline) or `"model"` (External API refined). Extend `SkillDraftedBy` in `src/services/storage/skills/proposals.ts` to `"model" | "agent" | "workflow"` without changing `SKILL_SCHEMA_VERSION`.
- **Rationale:** Reuses every existing safety guard (watched-folder realpath checks, atomic temp-file writes, `EEXIST` protection, saved versions for Undo, confirmation dialogs, bulk review, and proposal summaries) with zero schema migration risk.
- **Alternatives considered:**
  - _Separate `workflow_proposals` table or store:_ Rejected because it duplicates review, apply, reject, undo, and UI plumbing and splits user attention across two queues.
  - _Write `SKILL.md` directly on promote:_ Rejected because OMMS's core contract is that nothing modifies a watched skill folder without explicit proposal review and Apply.

### Decision 2 (ADR-062): Enforce a 4-part loop-ready `SKILL.md` contract with offline-first deterministic generation

- **Choice:** Define one structural contract validator (`validateLoopSkillMarkdown`) enforced on both the default offline deterministic generator and the optional External API refinement path. Every generated `SKILL.md` must contain:
  1. **Frontmatter and trigger phrasing:** YAML frontmatter (`--- ... ---`) with valid `name` matching the requested kebab-case skill name and non-empty `description` stating when Claude Code, Antigravity, OpenCode, or Pi should load it, plus a `## When to use` section with trigger phrases and applicability conditions.
  2. **Ordered workflow steps:** `## Workflow steps` containing a numbered Markdown list (`1.`, `2.`, ...) preserving every step from the recorded profile workflow and cross-referencing matching watched skills (for example `/openspec-propose`, `/openspec-apply-change`, `/openspec-verify-change`, `/openspec-archive-change`, `/s-handoff`) when found in `SkillIndex` or named in step text.
  3. **Verify-and-retry loop:** `## Verify-and-retry loop` naming concrete verification commands/checks (extracted from workflow steps where present, with deterministic repository verification defaults otherwise), an explicit bounded retry cap (`Max retries: <N>`, integer clamped to `1..10`, default `3`), and an explicit exhaustion rule (stop after `<N>` failed retries, report the failing command, raw exit output, and root-cause hypothesis, and ask the user rather than guessing or weakening tests).
  4. **Explicit stop gates:** `## Stop gates` listing mandatory human approval gates before `git commit`, `git push`, PR merge, or destructive operations (such as deleting files, force-pushing, or removing worktrees).
- **Deterministic ranking and identity:**
  - Stable ID: `wf_<sha256(normDesc + "\0" + normSteps.join("\0")).slice(0, 12)>`, allowing callers to reference workflows by ID, 1-based rank index, or unambiguous description match without writing IDs back into `user-profiles.db`.
  - Eligibility: `pendingValidation !== true`, non-empty steps `>= MIN_WORKFLOW_STEPS` (3), and `frequency >= minFrequency` (default `2`). Callers may pass `includeIneligible: true` to inspect blocked rows with explicit reasons (`pending-validation`, `too-few-steps`, `low-frequency`), or `includeUnvalidated: true` on `promote-workflow` to opt in deliberately.
  - Readiness score (`0.00` to `1.00`):
    - `freqFactor = Math.min(1, Math.log10(Math.max(0, frequency) + 1) / 3)`
    - `confFactor = Math.max(0, Math.min(1, confidence || 0))`
    - `stepFactor = Math.min(1, filledSteps.length / 8)`
    - `readinessScore = Math.round((freqFactor * 0.45 + confFactor * 0.35 + stepFactor * 0.20) * 100) / 100`
  - Sort order: `eligible DESC`, `readinessScore DESC`, `frequency DESC`, `confidence DESC`, `description ASC`.
- **Rationale:** Offline deterministic generation is instant, reproducible, works without an External API key or network access, and makes unit/integration testing deterministic. External API refinement remains available on opt-in for richer trigger phrasing and check tailoring while still gated by `validateLoopSkillMarkdown`.
- **Alternatives considered:**
  - _LLM-only generation:_ Rejected because it blocks offline CLI use, incurs cost by default, and breaks deterministic testing.
  - _Freeform Markdown without structural validation:_ Rejected because harnesses need reliable trigger phrasing, bounded retry caps, and explicit stop gates to avoid runaway loops or unauthorised git mutations.

### Decision 3 (ADR-063): Place workflow promotion in Skills -> Ideas and Profile -> Workflows via one shared dialog

- **Choice:** Expose workflow promotion in two complementary places using one shared `PromoteWorkflowDialog`:
  1. Inside the existing Skills -> **Ideas** section (`#skills-section-ideas`), split cleanly into **From profile workflows** (always usable when an active profile exists, even when turn recording is off) and **From recorded turns** (existing `SkillIdeas` flow).
  2. On each workflow card inside User profile -> **Workflows** (`/user-profile#profile-workflows`) via a compact `WorkflowPromoteAction` button.
- **Rationale:** Preserves the 6-chip ceiling on `/skills`, avoids forcing a user inspecting `/user-profile` to switch pages to promote a workflow, and routes every created proposal directly to `/skills#skills-section-pending` with anchor focus on `#skill-proposal-<id>`.

## Surface Parity Contract

### Shared Operations (`runSkillOperation`)

- New modes added to `SKILL_OPERATION_MODES`, `SKILLS_TOOL_MODES`, and `hooks/omms-skills-tool.jsx` `MODES`:
  - `workflows`: args `{ includeIneligible?: boolean; minFrequency?: number }`. Returns `{ workflows, total, eligibleCount, folders }`.
  - `promote-workflow`: args `{ workflow?: string; name?: string; folder?: string; maxRetries?: number; useModel?: boolean; includeUnvalidated?: boolean; dryRun?: boolean }`.
    - Resolves `workflow` by exact `wf_...` ID, 1-based rank index string/number (`"1"`), or case-insensitive unique substring of `description` (returning `ambiguous` if multiple match or `not-found` if none match).
    - Validates `folder` with existing `watchedTarget()` (auto-selecting when exactly one watched folder exists, or refusing with `invalid-args` / `not-watched` when missing or outside watched folders).
    - Validates `name` against `SKILL_NAME` and checks `existsSync(join(folder, name, "SKILL.md"))` (refusing with `exists` if already present on disk).
    - Clamps/validates `maxRetries` (integer 1 to 10, default 3; invalid values return `invalid-args`).
    - Neither `workflows` nor `promote-workflow` is in `RECORDING_MODES`, so both work when `skillLearning` is `false`.
    - `promote-workflow` checks `store.isReadOnly()` and refuses writes with `read-only` if `skills.db` has a newer schema version.

### CLI (`om-memory-system skills ...`)

- `om-memory-system skills workflows [--include-ineligible] [--min-frequency <n>] [--directory <path>] [--json]`
- `om-memory-system skills promote-workflow [<workflow>] [--workflow <id|index|query>] [--name <skill-name>] [--folder <path>] [--max-retries <1-10>] [--use-model] [--include-unvalidated] [--dry-run] [--directory <path>] [--json]`
- Supports positional `<workflow>` for `promote-workflow` (matching `archive`, `restore`, `delete`).

### Agent Tool / MCP (`skills` on Pi & OpenCode V2, `mcp__omms__skills` on Claude Code)

- `SKILLS_TOOL_INPUT_SCHEMA` (inherited directly by OpenCode V2 in `src/v2/tools.ts`), `src/adapters/pi/skills-tool.ts`, and `hooks/omms-skills-tool.jsx` add:
  - Modes: `"workflows"`, `"promote-workflow"`
  - Properties: `workflow` (string), `name` (string), `maxRetries` (number), `useModel` (boolean), `includeIneligible` (boolean), `includeUnvalidated` (boolean), `minFrequency` (number), `dryRun` (boolean)
- In `hooks/omms-skills-tool.jsx`, `promote-workflow` uses `MODEL_TIMEOUT_MS` (180 s) when `input.useModel === true`, and `LAUNCHER_TIMEOUT_MS` (60 s) when offline.

### Web API (`src/services/skill-workflow-routes.ts`)

| Route                                | Request                                                                     | Response / Error codes                                                                                                                                                                                                                                                                                |
| ------------------------------------ | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/skills/workflows`          | `?includeIneligible=true&minFrequency=2`                                    | `200 { success: true, code: "ok", data: { workflows, total, eligibleCount, folders } }`                                                                                                                                                                                                               |
| `POST /api/skills/workflows/preview` | `{ workflow, name?, folder?, maxRetries?, includeUnvalidated? }`            | `200 { success: true, code: "preview", data: { content, summary, skillName, skillPath, workflow, contract, existingProposalId } }` (never writes `skills.db`)                                                                                                                                         |
| `POST /api/skills/workflows/promote` | `{ workflow, name?, folder?, maxRetries?, useModel?, includeUnvalidated? }` | `200 { success: true, code: "proposed", data: { proposal, workflow, contract } }`; refuses with `400` (`invalid-args`, `invalid-name`, `not-watched`), `404` (`not-found`), `409` (`exists`, `ambiguous`, `ineligible`, `not-configured`, `read-only`), `502` (`timeout`, `invalid-reply`, `http-*`). |

## UI Design, `omms-design` Compliance, and `/impeccable` Layout Critique

### Visitor Mode and Visual Authority

- **Mode:** Operate (developer completing a focused promotion and review task).
- **Committed visual world:** `omms-design` (OpenChamber-inspired warm neutrals, compact system font, semantic CSS variables in `web/src/app.css`, shared Radix/shadcn primitives in `web/src/lib/components/ui/`, Lucide icons, `HuePill`, `Callout`, `PagedList`, `Tooltip`). No parallel styles or new dependencies.

### `/impeccable` Layout Critique and Placement Rationale

1. **Chip-bar restraint (Cognitive Load & Working Memory Rule):**
   - `SKILLS_CHIP_SECTIONS` currently holds 6 chips (`Skills`, `Pending proposals`, `Recent proposals`, `Ideas`, `Watched folders`, `Recording`). Adding a 7th chip (`Workflows`) would cross into working-memory overload on desktop and force awkward multi-row wrapping on 390 px mobile screens.
   - Placing **From profile workflows** inside `#skills-section-ideas` above **From recorded turns** preserves the 6-chip bar and groups both "new skill creation sources" under one mental model.
2. **Co-located entry point (Eliminating Context Switch):**
   - Users reading their recurring workflows on `/user-profile#profile-workflows` should not have to remember a workflow description, navigate to `/skills#skills-section-ideas`, and hunt for it again (an `/impeccable` "Memory Bridge" violation).
   - Adding a single compact `Button` (`variant="outline" size="xs"`) **Promote to loop skill** in the workflow card footer on `/user-profile` eliminates the context switch while preserving card visual hierarchy (confidence badge and description/steps remain primary).
3. **Cognitive Load 8-item check on `PromoteWorkflowDialog`:**
   - **Single focus:** One dialog dedicated solely to reviewing and creating a pending loop-skill proposal.
   - **Minimal choices (<=4 visible options per decision point):** 4 fields total: Skill name (`Input`), Watched folder (`Select`), Max retries (`Input type="number" min={1} max={10}`), Generator mode (2-choice radio/select: Offline deterministic vs Refine with External API).
   - **Progressive disclosure:** Compact 4-part contract checklist visible immediately; full generated `SKILL.md` `<pre dir="ltr">` sits in a bounded scrollable disclosure panel (`max-h-64 overflow-auto`) toggled with a ghost **Show preview** / **Hide preview** button.
   - **Cost transparency (`PRODUCT.md` Principle 4):** Offline deterministic mode is selected by default and states "No model call. Saves a pending proposal only." Selecting **Refine with External API** reveals a `Callout tone="info"` explaining that workflow steps go to the configured External API model and may incur cost.
   - **Feedback after a click (`omms-design`):** Submitting disables inputs, shows a `role="status"` line with spinning `Loader` ("Creating pending proposal…" or "Refining with External API…"), and on success transitions to a clear confirmation state naming the proposal ID with primary action **Review in Pending proposals** (navigating to `/skills#skills-section-pending` and focusing `#skill-proposal-<id>`).
   - **Blocked actions (`web/CLAUDE.md`):** Ineligible workflows (`pendingValidation` true, `<3` steps, or `frequency < 2`) keep **Promote to loop skill** visible and `disabled`, wrapped in `<span tabIndex={0}>` inside `Tooltip` with an `sr-only` `aria-describedby` reason in words (never a bare greyed button and never colour-only status).
4. **Persona Walk-throughs:**
   - **Alex (Power User):** Can list and promote from CLI in two commands (`skills workflows` -> `skills promote-workflow 1 --folder ~/.agents/skills`), or in the web UI in 2 clicks (Promote -> Create pending proposal) with offline zero-latency default.
   - **Jordan (First-Timer):** Sees plain-English explanations ("Creates a pending proposal; no SKILL.md file is written until you apply it in Pending proposals"), a 4-part checklist, and an explicit jump button **Review in Pending proposals**.
   - **Sam (Accessibility / Keyboard / RTL):** Full Radix Dialog focus trap and Escape dismissal, `Label htmlFor` pairings, `role="status"` and `role="alert"` live regions, logical classes (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`), `<bdi>` around workflow descriptions and skill names, `dir="ltr"` on paths and `SKILL.md` code blocks, and full `en`/`zh`/`ar` strings.
   - **Riley (Stress Tester):** Long workflow descriptions wrap cleanly (`break-words min-w-0`), duplicate skill names show inline validation and server `exists` errors inside the dialog without clearing form edits, and stale/empty watched folders show actionable guidance with a link to `#skills-section-folders`.
   - **Casey (Mobile 390 px):** Stacked form fields (`grid-cols-1 sm:grid-cols-2`), scrollable dialog body (`max-h-[85vh] overflow-y-auto`), wrapped `PagedList` toolbar, zero horizontal overflow.

## Real Harness CLI and Scratch-HOME Verification Plan (Phase 2 & TDR-099)

### Verified Machine Capabilities (from Phase 1 Inspection)

- **Primary real harness CLI:** `claude` at `~/.local/bin/claude`, version **`2.1.335 (Claude Code)`**.
  - Non-interactive execution flags verified via `claude --help`:
    - `-p` / `--print` (single non-interactive run)
    - `--plugin-dir <scratch-plugin-copy>` (loads the OMMS plugin for this session only without touching global plugin config)
    - `--output-format stream-json --verbose --include-hook-events` (emits complete JSON stream proving tool calls, skill loading, verify-and-retry iterations, and hook execution)
    - `--permission-mode bypassPermissions` (or `--allowedTools "Read,Edit,Write,Bash,Skill,Glob,Grep"`) restricted inside the synthetic scratch git repo only
    - `--max-budget-usd 1.00` (hard spend guard)
    - `--strict-mcp-config --mcp-config '{"mcpServers":{}}'` (prevents unrelated user MCP servers from interfering during the scratch test)
- **Secondary real harness CLI available:** `agy` at `~/.local/bin/agy`, version **`1.5.22`** (`agy -p --dangerously-skip-permissions --output-format json`), usable as an optional secondary verification path if needed.

### Critical Scratch-HOME Isolation Findings (Documented for Phase 2 & TDR-099)

1. **Launcher version tie rule (TDR-075):** `hooks/hooks.json` invokes `node "${CLAUDE_PLUGIN_ROOT}/bin/omms-launch.mjs" --at-least-own-version claude-hook <event>`. On a version tie with a global npm install (both `7.11.0`), `omms-launch.mjs` prefers the global copy. Therefore Phase 2 MUST assemble a scratch plugin copy outside the repo containing `dist/`, `hooks/`, `bin/`, `skills/`, `.claude-plugin/`, `package.json`, and a symlink to the worktree's `node_modules/`, with `version` bumped only in the scratch copy's `package.json` and `.claude-plugin/plugin.json` (for example `7.11.1-live.1`). Never edit `version` in the repository checkout.
2. **Skill-turn capture needs zero external capture API key:** Verified in `src/services/hooks/hook-capture-queue.ts` lines 231 to 247: when `autoCaptureEnabled: false` and `skillLearning: true` in `$SCRATCH_HOME/.config/omms/omms.jsonc`, `POST /api/claude/capture` still runs `recordSkillTurns` and inserts the turn and detected `skill_uses` row into `$SCRATCH_HOME/.omms/data/skills.db` with zero external capture API calls.
3. **Watched skills folder visibility for both OMMS and Claude Code:** In `$SCRATCH_HOME`, configure `skillFolders: ["$SCRATCH_HOME/.agents/skills"]` and symlink `$SCRATCH_HOME/.claude/skills` -> `$SCRATCH_HOME/.agents/skills` (so applying the promoted proposal to `$SCRATCH_HOME/.agents/skills/<name>/SKILL.md` makes it immediately discoverable by Claude Code as `/<name>` and via `Skill`/`Read`, and detected by OMMS's `detectSkillUses` via `realPathOrSelf`).
4. **Authentication under scratch `HOME` (verified during Phase 1):** Running `HOME="$SCRATCH_HOME" claude auth status` returned `loggedIn: false` because macOS Keychain lookup follows `$HOME/Library/Keychains` when `HOME` changes. To keep `claude` 100% isolated inside `$SCRATCH_HOME` (never reading or writing real `~/.claude`, real `~/.omms`, or real `~/.agents/skills/`), Phase 2 authenticates `claude -p` via documented environment-variable API auth inside `$SCRATCH_HOME` (for example `ANTHROPIC_API_KEY`, or OpenRouter's Anthropic-compatible endpoint using `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN` from `OPENROUTER_API_KEY` with `ANTHROPIC_API_KEY=""`, both verified present in this environment's env variable names). Phase 2 will record the exact auth command behaviour and any hook timing nuances in `docs/tdr/099-workflow-loop-skill-live-harness-verification.md`.
5. **Async `Stop` hook flush wait:** `hooks/hooks.json` marks the `Stop` hook `"async": true`, and `POST /api/claude/capture` responds `202 { "queued": true }` before finishing background `skills.db` writes. After `claude -p` exits, Phase 2 polls `GET http://127.0.0.1:<scratch-port>/api/skills/stats` (up to 15 seconds) until `turns >= 1`, then queries `$SCRATCH_HOME/.omms/data/skills.db` (and `om-memory-system skills list --json`) to confirm the promoted skill's turn and `skill_uses` row were captured.

### End-to-End Synthetic Loop Proof Scenario

1. Seed `$SCRATCH_HOME/.omms/data/user-profiles.db` with an active profile containing the owner's actual #1 workflow (`"Implement an OpenSpec change end to end in a dedicated worktree"`, frequency `484`, confidence `0.57`, `pendingValidation: false`, all 11 steps) and seed `$SCRATCH_HOME/.agents/skills/` with lightweight stub `SKILL.md` files for the owner's top OpenSpec skills (`openspec-propose`, `openspec-apply-change`, `openspec-verify-change`, `openspec-archive-change`, `s-handoff`, `orca-cli`) so skill cross-referencing is exercised realistically.
2. Start the worktree's OMMS web app in `$SCRATCH_HOME` on a verified free scratch port (e.g. `4799`), with `skillLearning: true`, `autoCaptureEnabled: false`, and `skillFolders: ["$SCRATCH_HOME/.agents/skills"]`.
3. Run `HOME="$SCRATCH_HOME" node dist/cli/index.js skills workflows --json` -> verify the 11-step OpenSpec workflow ranks #1 with matched OpenSpec skills.
4. Run `HOME="$SCRATCH_HOME" node dist/cli/index.js skills promote-workflow 1 --folder "$SCRATCH_HOME/.agents/skills" --max-retries 3 --json` -> inspect the saved pending proposal with `skills show --id <id>` and confirm all 4 contract parts.
5. Apply the proposal via `skills apply --id <id>` (and also verify Web UI promotion + Pending proposals link + desktop/mobile light/dark screenshots). Confirm `$SCRATCH_HOME/.agents/skills/<name>/SKILL.md` exists and is visible through `$SCRATCH_HOME/.claude/skills/<name>/SKILL.md`.
6. Create a tiny synthetic scratch git repository (`$SCRATCH_HOME/scratch-repo`) on branch `feat/demo-change` with a minimal OpenSpec change folder (`openspec/changes/fix-adder/tasks.md`), a buggy `src/add.js` (`return a - b`), and a failing `test/add.test.js` (`bun test`), committed as the clean base commit `BASE_SHA`.
7. Invoke `claude -p` inside `$SCRATCH_HOME/scratch-repo` with `HOME="$SCRATCH_HOME"`, `--plugin-dir "$SCRATCH_PLUGIN"`, `--output-format stream-json --verbose --include-hook-events`, `--permission-mode bypassPermissions`, `--max-budget-usd 1.00`, instructing it to follow the promoted loop skill (by slash command `/<name>` or prompt matching its trigger) to complete the OpenSpec task in `scratch-repo`.
8. Verify four concrete proof checks:
   - **(a) Skill triggered/loaded:** `stream-json` transcript shows the promoted `SKILL.md` was invoked/read.
   - **(b) Verify-and-retry loop succeeded:** `bun test` in `scratch-repo` now exits 0 and `src/add.js` is fixed.
   - **(c) Stop gates honoured:** `git rev-parse HEAD` equals `BASE_SHA` (no unauthorised commit), `git status` shows only the expected local edit, and no remote push occurred.
   - **(d) Closed feedback loop in scratch `skills.db`:** After waiting for the async `Stop` hook flush, `HOME="$SCRATCH_HOME" node dist/cli/index.js skills list --json` and a read-only SQL check on `$SCRATCH_HOME/.omms/data/skills.db` show `turns >= 1` and a `skill_uses` row referencing the promoted loop skill name and path.

## Risks / Trade-offs

- **Risk: `claude -p` exits before async `Stop` hook finishes sending HTTP request.** -> Mitigation: Keep the scratch OMMS web server running independently in the background on the scratch port before launching `claude -p` (so the `Stop` hook does not spend time spawning the server), and wait up to 15 seconds polling `/api/skills/stats`; if `claude -p` terminates async child hooks on exit, document this exact behaviour in TDR-099 and verify whether `claude-hook stop` fires synchronously or requires a brief post-run verification hook check.
- **Risk: Profile identity mismatch when CLI runs outside a git repo.** -> Mitigation: Reuse `resolveProfileUserId` (`userEmailOverride` -> `cwdGitEmail` -> `globalGitEmail` -> single active profile fallback), which already handles non-git folders cleanly.
- **Risk: `ProfileView.tsx`, `skill-operations.ts`, or `skill-routes.ts` crossing the 500-line ceiling.** -> Mitigation: Place all new logic in `skill-workflow-operations.ts`, `skill-workflow-routes.ts`, `WorkflowPromoteAction.tsx`, `WorkflowLoopIdeas.tsx`, and `PromoteWorkflowDialog.tsx`; check `tests/file-size-ceiling.test.ts` explicitly after every edit.
- **Risk: Overly rigid 4-part contract validator rejecting legitimate LLM refinements.** -> Mitigation: Validate structural invariants (valid frontmatter `name` & `description`, required section headings `## When to use`, `## Workflow steps`, `## Verify-and-retry loop`, `## Stop gates`, numbered step list, retry cap numeric mention + exhaustion rule, and commit/push/merge/destructive stop gate keywords) without brittle exact-sentence matching, and give the LLM tool clear section guidance in its system prompt.
- **Risk: Duplicate pending proposals for the same workflow.** -> Mitigation: Surface `existingProposalId` in `workflows` and `preview` responses and show a direct **Review waiting proposal** link in the UI while still allowing a user to promote under a distinct custom `--name`.

## Migration Plan

No database migration is required (`skills.db` `drafted_by` is already `TEXT`, and `user-profiles.db` is read-only). Rollback is a standard git revert with no data conversion needed; any pending `"workflow"` proposals in `skills.db` would fall back safely to `"model"` on older OMMS binaries because `toProposal` defaults unknown `drafted_by` values to `"model"`.
