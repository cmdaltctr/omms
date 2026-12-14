## ADDED Requirements

### Requirement: OpenCode learns user preferences on idle

After idle capture, the OpenCode V2 plugin SHALL call the learning step with the session id, folder and unprocessed user messages from `ctx.session.context` (skipping `synthetic`, `system` and internal prompts), using OpenCode's live model choice. When `userPreferences` and `autoCaptureEnabled` are on, it SHALL record the baseline on `session.created` and lazily before Turn 1 if missing. OMMS internal sessions SHALL run no learning step.

#### Scenario: A session goes idle

- **WHEN** a user session goes idle and capture is on
- **THEN** the learning step SHALL run after capture for that session's unprocessed user messages

#### Scenario: An OMMS internal session

- **WHEN** an idle event names a session that OMMS created for its own model calls
- **THEN** no learning step SHALL run for it

### Requirement: OpenCode injects user preferences through the context hook

On every model request of a user session, when `userPreferences` is on and the file holds confirmed items, the plugin SHALL push the `<user-preferences>` block onto `event.system` in the V2 `context` hook, before any OMMS retrieval section. The block SHALL be built by the shared injection service and SHALL NOT depend on memory search or `chatMessage.enabled`; `context` SHALL still check `parents.isSubagent(sessionID)` even when no retrieval entry exists.

#### Scenario: A model request in a new repository

- **WHEN** a model request runs in a repository with no memories and the file holds 2 confirmed items
- **THEN** `event.system` SHALL hold the block with those 2 items

#### Scenario: Feature off for the project

- **WHEN** the project config sets `userPreferences` to `false`
- **THEN** `event.system` SHALL hold no `<user-preferences>` block
