## ADDED Requirements

### Requirement: Pi learns user preferences on agent_settled

After each settled Pi turn, the Pi adapter SHALL call the shared preference learning step with the session id, the session folder and the turn's user messages that the step has not processed, using Pi's live model choice. When `userPreferences` and `autoCaptureEnabled` are both on, it SHALL record the changed-file baseline at `session_start` (and lazily before Turn 1 if missing). The adapter SHALL hold no learning rule of its own.

#### Scenario: A settled turn with a new rule

- **WHEN** a Pi turn settles after the user wrote "always add a Tested with line to commits"
- **THEN** the shared learning step SHALL run once for that turn with Pi's model

#### Scenario: Pi has no model

- **WHEN** no Pi host model, no external API and no session model is available
- **THEN** no learning call SHALL be made and the turn SHALL settle as usual

### Requirement: Pi injects user preferences into the system prompt

On every `before_agent_start`, when `userPreferences` is on and the file holds confirmed items, the Pi adapter SHALL append the `<user-preferences>` block to the system prompt it returns, before any OMMS retrieval section. The block SHALL be built by the shared injection service and SHALL be added whether or not memory search found anything.

#### Scenario: A prompt in a new repository

- **WHEN** a Pi prompt arrives in a repository with no memories and the file holds 2 confirmed items
- **THEN** `before_agent_start` SHALL return a system prompt that holds the block with those 2 items

#### Scenario: A rule confirmed during the session

- **WHEN** a candidate is confirmed after the first turn of a Pi session
- **THEN** the next `before_agent_start` of that session SHALL include it
