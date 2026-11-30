# Spec Delta

## MODIFIED Requirements

### Requirement: Antigravity hooks never block the agent

Every `antigravity-hook` command SHALL exit with code 0 and print exactly one JSON object to stdout, even on first run before a config template exists, or when the web app is down or times out. All logs, template notices, and warnings SHALL go to stderr. `PreInvocation` SHALL answer within its 10 s timeout.

#### Scenario: First run with no config file

- **WHEN** `antigravity-hook` runs in a home directory with no `omms.jsonc`
- **THEN** stdout SHALL contain only one valid JSON object and template creation notices SHALL go to stderr

#### Scenario: Web app cannot start

- **WHEN** `PreInvocation` runs and the web app cannot start
- **THEN** the hook SHALL print `{}` and exit with code 0

### Requirement: The Antigravity plugin updates itself

At `SessionStart`, the hook client SHALL resolve `agy` (including `~/.local/bin`), check npm `latest`, and run `agy plugin install https://github.com/cmdaltctr/omms/tree/stable` detached when newer. Cooldown markers SHALL write atomically only after spawn succeeds, inside a non-throwing `try/catch`, within the hook timeout budget.

#### Scenario: A newer release on npm

- **WHEN** the plugin is 7.5.0 and npm `latest` is 7.6.0
- **THEN** the `SessionStart` hook SHALL start the reinstall from the `stable` branch in the background
- **AND** it SHALL still print `{}` within its budget

#### Scenario: Plugin is current

- **WHEN** the plugin version equals npm `latest`
- **THEN** the hook SHALL start no update

#### Scenario: Update check turned off

- **WHEN** `OMMS_DISABLE_UPDATE_CHECK` is `1`
- **THEN** the hook SHALL make no npm request and start no update

#### Scenario: Spawn failure does not lock out retries

- **WHEN** spawning `agy` throws an error
- **THEN** `startPluginSelfUpdate` SHALL not throw and SHALL not write a 30-minute cooldown marker

#### Scenario: Slow npm check on SessionStart

- **WHEN** the update check exceeds the remaining `SessionStart` budget
- **THEN** `SessionStart` SHALL still return `{}` within its timeout

### Requirement: The Antigravity adapter respects layer boundaries

`src/adapters/antigravity/` SHALL NOT import other host adapters, host SDKs, or heavy runtime modules statically, and shared code SHALL NOT import `src/adapters/antigravity/` or leak it into OpenCode or Pi bundles. Automated boundary and bundle tests derived from `HOSTS` SHALL enforce this.

#### Scenario: Boundary tests

- **WHEN** `tests/module-boundaries.test.ts` and `tests/host-branch-boundary.test.ts` run
- **THEN** they SHALL pass with the new adapter folder and no new exception

#### Scenario: Boundary and bundle tests cover Antigravity

- **WHEN** `tests/module-boundaries.test.ts` and `tests/plugin-bundle-boundary.test.ts` run
- **THEN** they SHALL fail if `src/core/`, `src/services/`, or `src/importer/` imports `src/adapters/antigravity/` or if Antigravity leaks into plugin bundles

## ADDED Requirements

### Requirement: Antigravity live retrieval reads transcripts asynchronously with a size cap

When `PreInvocation` inspects an unseen conversation transcript on disk, the server SHALL read the tail asynchronously within a 1 MB size cap rather than blocking the event loop with synchronous whole-file reads.

#### Scenario: Large transcript on live PreInvocation

- **WHEN** `PreInvocation` runs for an unseen conversation whose `transcript_full.jsonl` exceeds 1 MB
- **THEN** the server SHALL read at most the bounded tail asynchronously and return within budget

### Requirement: Hook capture queue coalesces per conversation and uses the session folder

The live hook capture queue SHALL bound queue depth, coalesce repeated `Stop` requests for the same `(host, sessionId)`, and pass the resolved canonical session directory (not raw `request.cwd`) to `recordPrompt`, `learnProfile`, and per-project config lookup without mutating shared `CONFIG` for concurrent retrieves.

#### Scenario: Burst of Stop hooks for one session

- **WHEN** five `Stop` hooks arrive for the same conversation while the LLM call is in flight
- **THEN** the queue SHALL coalesce pending work for that session instead of stacking duplicate full-transcript parses
