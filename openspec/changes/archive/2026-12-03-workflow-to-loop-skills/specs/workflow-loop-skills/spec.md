# workflow-loop-skills Specification

## Purpose

Inspects recorded profile workflows, ranks promotable candidates, generates 4-part loop-ready `SKILL.md` files (offline deterministically or with optional External API refinement), and saves them as pending proposals in `skills.db`.

## ADDED Requirements

### Requirement: Profile workflows are read safely and filtered for eligibility

OMMS SHALL inspect workflows from the active user profile without creating a missing `user-profiles.db` file. A workflow SHALL be eligible for promotion only when `pendingValidation` is not true, it has at least three non-empty steps, and its `frequency` meets the minimum threshold (default 2). Ineligible workflows SHALL carry explicit reason codes (`pending-validation`, `too-few-steps`, or `low-frequency`).

#### Scenario: Validated workflow meets eligibility rules

- **WHEN** the active profile holds a validated workflow with frequency 484, confidence 0.57 and 11 steps alongside an unvalidated workflow with frequency 50 and 4 steps
- **THEN** OMMS SHALL mark the validated workflow eligible
- **AND** OMMS SHALL mark the unvalidated workflow ineligible with reason `pending-validation`

#### Scenario: Workflow with too few steps

- **WHEN** a profile workflow has only 2 non-empty steps
- **THEN** OMMS SHALL mark it ineligible with reason `too-few-steps`
- **AND** the default list SHALL exclude it unless ineligible workflows are explicitly requested

#### Scenario: Missing profile database stays absent

- **WHEN** no `user-profiles.db` exists in the storage folder and the user lists promotable workflows
- **THEN** OMMS SHALL return an empty workflow list
- **AND** OMMS SHALL NOT create `user-profiles.db`

### Requirement: Promotable workflows receive deterministic identity and readiness scores

OMMS SHALL assign each profile workflow a stable deterministic identifier derived from its normalised description and steps, a 0.00 to 1.00 readiness score computed from frequency, confidence and step count, matched watched skills, and any waiting proposal id for its suggested name. Results SHALL sort eligible workflows first, then by readiness score, frequency, confidence, and description.

#### Scenario: High-frequency validated workflow ranks first

- **WHEN** the active profile holds a validated workflow with frequency 484, confidence 0.57 and 11 steps and another validated workflow with frequency 4, confidence 0.40 and 3 steps
- **THEN** the 484-run workflow SHALL receive a higher readiness score and rank first
- **AND** repeated calls on the same profile SHALL return the same deterministic workflow identifier

### Requirement: Suggested skill names avoid watched collisions

OMMS SHALL derive a kebab-case skill name matching lower-case ASCII letters, digits and single hyphens from the workflow description, capped at 48 characters. When a watched skill already uses that name, OMMS SHALL append `-loop` (or a numeric suffix) so the suggested name stays unique. A caller-supplied custom name SHALL pass the same naming rule and SHALL be refused with `exists` when `<folder>/<name>/SKILL.md` already exists on disk.

#### Scenario: Derived name collides with an existing skill

- **WHEN** a workflow description produces `openspec-change` and a watched folder already holds `openspec-change`
- **THEN** the suggested name SHALL become `openspec-change-loop`

#### Scenario: Custom name already exists on disk

- **WHEN** the caller promotes a workflow with custom name `my-loop` and `<folder>/my-loop/SKILL.md` already exists
- **THEN** OMMS SHALL refuse with code `exists` and SHALL NOT save a proposal

### Requirement: Generated loop skills include frontmatter, triggers and ordered steps

Every loop-ready `SKILL.md` produced from a profile workflow SHALL contain YAML frontmatter with exact `name` and non-empty `description`, a `## When to use` section defining trigger conditions for coding harnesses, and a `## Workflow steps` numbered list preserving the workflow's ordered steps while cross-referencing matched watched skills where relevant.

#### Scenario: Frontmatter and ordered steps from an OpenSpec workflow

- **WHEN** OMMS generates a loop skill for a validated 11-step OpenSpec workflow while `openspec-apply-change` and `s-handoff` exist in a watched folder
- **THEN** the resulting `SKILL.md` SHALL contain valid `name` and `description` frontmatter, a `## When to use` section, and 11 numbered steps under `## Workflow steps` referencing the matched watched skills

### Requirement: Generated loop skills enforce bounded verification and explicit stop gates

Every loop-ready `SKILL.md` SHALL pass structural validation requiring a `## Verify-and-retry loop` section (with concrete checks, an integer retry cap from 1 to 10 defaulting to 3, and an exhaustion stop rule) and a `## Stop gates` section prohibiting `git commit`, `git push`, PR merge, and destructive actions without explicit user approval.

#### Scenario: Retry cap and stop gates validated

- **WHEN** OMMS generates a loop skill with `maxRetries` set to 3
- **THEN** the `## Verify-and-retry loop` section SHALL state max retries 3 and an escalation stop rule on exhaustion
- **AND** the `## Stop gates` section SHALL prohibit commit, push, merge and destructive operations without user approval

#### Scenario: Invalid model draft is rejected

- **WHEN** the External API returns a loop skill draft that omits the retry cap or omits the stop gates section
- **THEN** OMMS SHALL reject the reply with code `invalid-reply`
- **AND** OMMS SHALL save no proposal

### Requirement: Offline deterministic generation is the default

Promoting a workflow SHALL default to deterministic offline generation with zero LLM calls. The offline generator SHALL produce reproducible `SKILL.md` content, extract verification commands mentioned in the workflow steps, cross-reference matching watched skills, sanitise YAML frontmatter values, and stay within the 100 KB proposal size cap.

#### Scenario: Offline promotion without external API

- **WHEN** no external API is configured and the user promotes a validated workflow without requesting model refinement
- **THEN** OMMS SHALL generate the 4-part `SKILL.md` offline
- **AND** OMMS SHALL save a pending `new` proposal in `skills.db` with `draftedBy` set to `workflow`

#### Scenario: Dry-run preview writes nothing

- **WHEN** the caller requests a promotion with `dryRun` true
- **THEN** OMMS SHALL return the generated `SKILL.md`, target path, summary and 4-part contract checklist
- **AND** OMMS SHALL NOT write to `skills.db` or to disk

### Requirement: Optional External API refinement reuses skill drafting

When the caller explicitly requests model refinement (`useModel` true), OMMS SHALL send the deterministic baseline, workflow metadata, and matched watched skills to the configured External API model through the shared skill model port. Valid replies SHALL pass the 4-part structural validator and save as pending `new` proposals with `draftedBy` set to `model`.

#### Scenario: External API refines the draft

- **WHEN** the caller requests promotion with `useModel` true and the model returns a valid 4-part `SKILL.md`
- **THEN** OMMS SHALL save a pending `new` proposal with `draftedBy` set to `model`

### Requirement: External API refinement failures reuse drafting backoff and codes

When optional External API refinement fails, OMMS SHALL return the existing skill drafting reason codes (`not-configured`, `timeout`, `invalid-reply`, `http-<status>`) and record the failure against the shared skill drafting backoff without pausing profile learning or mutating `skills.db`.

#### Scenario: External API not configured

- **WHEN** the caller requests promotion with `useModel` true and the External API is not fully set up
- **THEN** OMMS SHALL refuse with code `not-configured` and SHALL save no proposal

### Requirement: Promoted workflows feed into existing pending proposals

Promoting a workflow SHALL create a standard pending `new` proposal in `skills.db` targeting `<watched folder>/<name>/SKILL.md` with `baseHash` null and a line diff against empty content. OMMS SHALL NOT write `SKILL.md` to disk during promotion; applying, rejecting, and undoing the proposal SHALL run through the existing `skills.db` proposal flow and watched-folder safety checks.

#### Scenario: Promote, apply and undo round trip

- **WHEN** the user promotes a validated workflow, applies the created pending proposal, and then runs undo
- **THEN** apply SHALL write `<watched folder>/<name>/SKILL.md` atomically and record a saved version
- **AND** undo SHALL delete the created `SKILL.md`, remove its empty skill folder, and mark the proposal `undone`
