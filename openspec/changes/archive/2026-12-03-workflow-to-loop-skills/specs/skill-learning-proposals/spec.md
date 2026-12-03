# Spec Delta

## MODIFIED Requirements

### Requirement: Agents and the terminal reach the same operations

Pi, OpenCode and Claude Code SHALL offer one `skills` tool with modes `list`, `ideas`, `draft`, `evidence`, `propose`, `proposals`, `show`, `apply`, `reject`, `undo`, `archived`, `archive`, `restore`, `delete`, `workflows`, `promote-workflow` and `help`. The `om-memory-system skills` command SHALL offer the same modes, `delete-turns` and `record-past`. Results SHALL match the web page for the same store.

#### Scenario: An agent applies a proposal

- **WHEN** an agent calls `skills` with mode `apply` and a pending proposal id
- **THEN** OMMS SHALL apply it with the same checks as the page
- **AND** the proposal SHALL record that an agent applied it

#### Scenario: Recording is off

- **WHEN** `skillLearning` is `false` and an agent calls `skills` with mode `list`
- **THEN** the tool SHALL say that recording is off and where to turn it on

#### Scenario: The proposals mode returns summaries

- **WHEN** an agent calls `skills` with mode `proposals`, or the user runs `om-memory-system skills proposals --json`
- **THEN** each proposal in the result data SHALL have the summary fields of a proposal list and SHALL NOT have `content` or `diff`
- **AND** mode `show` with the proposal id SHALL return the full proposal with `content` and `diff`

#### Scenario: An agent archives a skill

- **WHEN** an agent calls `skills` with mode `archive`, skill `s-old` and `confirm` true
- **THEN** OMMS SHALL archive it with the same checks as the page

#### Scenario: Terminal and agent promote the same workflow

- **WHEN** the user runs `om-memory-system skills workflows --json` or an agent calls `skills` with mode `workflows`
- **THEN** both SHALL return the same ranked profile workflows for that project store
- **AND** calling `promote-workflow` with the returned workflow id and a watched folder SHALL save the same pending `new` proposal into `skills.db`

## ADDED Requirements

### Requirement: Workflow inspection and promotion work when recording is off

The `workflows` and `promote-workflow` modes SHALL NOT require `skillLearning` turn recording to be enabled, because they read the user profile and write pending proposals to `skills.db`. A read-only `skills.db` from a newer OMMS version SHALL still refuse writes during `promote-workflow` with `read-only`.

#### Scenario: Promote a workflow while recording is off

- **WHEN** `skillLearning` is `false` and the active profile contains a validated workflow
- **THEN** `workflows` SHALL list that workflow
- **AND** `promote-workflow` SHALL save a pending `new` proposal in `skills.db`

### Requirement: Workflow-generated proposals record workflow provenance

`skill_proposals.drafted_by` SHALL accept `workflow` in addition to `model` and `agent` without bumping `SKILL_SCHEMA_VERSION`. Offline deterministic workflow promotions SHALL record `draftedBy` as `workflow`, and `show` SHALL note that the proposal was generated from a profile workflow.

#### Scenario: Proposal generated offline from a workflow

- **WHEN** a workflow is promoted offline and inspected with mode `show` or `GET /api/skills/proposals`
- **THEN** the proposal SHALL report `draftedBy` as `workflow`
- **AND** `show` SHALL state that it was generated from a profile workflow
