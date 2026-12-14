## MODIFIED Requirements

### Requirement: Memories are added once per Antigravity user turn

On `PreInvocation` the web app SHALL search memory with `lastUserInput` only when it differs from the last value it answered for that `conversationId`. Model calls inside the same turn SHALL get `{}`. When there is anything to add, the hook SHALL print one `injectSteps` entry whose `systemMessage` holds any due `<user-preferences>` block, then the shared retrieval section in the retrieval tag, cut to the context limit. Text inside `<private>` tags SHALL be removed from the query.

#### Scenario: A prompt that matches saved memories

- **WHEN** the user sends a prompt about a topic with saved memories in that workspace
- **THEN** the first `PreInvocation` of that turn SHALL inject those memories as a system message

#### Scenario: Tool loop in the same turn

- **WHEN** the agent calls three tools after one prompt and `PreInvocation` fires three more times with the same `lastUserInput`
- **THEN** each of those three hooks SHALL print `{}`

#### Scenario: Nothing matches

- **WHEN** no memory matches the prompt, the profile selection gives no item, `openingContext` is off, and no `<user-preferences>` block is due
- **THEN** the hook SHALL print `{}`

## ADDED Requirements

### Requirement: Antigravity adds user preferences once per conversation

When `userPreferences` is on and confirmed items exist, the web app SHALL prepend `<user-preferences>` to the first `PreInvocation` system message and record its fingerprint, even if `chatMessage.enabled` is off or the prompt is private. It SHALL resend only when the fingerprint changes or is unknown, or once after each new `CHECKPOINT` tracked in its own checkpoint map.

#### Scenario: The first turn of a conversation

- **WHEN** a new conversation starts and the file holds 2 confirmed items
- **THEN** the first `PreInvocation` system message SHALL start with the block with those 2 items

#### Scenario: Later turns with the same set

- **WHEN** the user sends a second prompt in the conversation and the confirmed set has not changed
- **THEN** that turn's system message SHALL NOT hold the block

#### Scenario: After a compaction checkpoint

- **WHEN** the transcript holds a `CHECKPOINT` step newer than the last block and the next `PreInvocation` fires (including when `compaction.enabled` is `false`, when no session memory exists, or on mid-turn compaction with the same prompt)
- **THEN** that `PreInvocation` system message SHALL hold the block again once, and the following turn with no new checkpoint SHALL NOT repeat it

### Requirement: The Antigravity capture route runs preference learning

In `hook-capture-queue.ts`, when `userPreferences` and `autoCaptureEnabled` are on, the web app SHALL run the learning step with the conversation id, workspace folder and full ordered settled user messages from the parsed transcript (ignoring the capture cursor), using the external API only and independent of embedding readiness or capture counts. Baselines SHALL be recorded only when both settings are on, and a failure SHALL NOT change any hook answer.

#### Scenario: A captured turn

- **WHEN** an Antigravity turn is captured and the external API is set up
- **THEN** the web app SHALL run the learning step for that turn's user text

#### Scenario: The external API is missing

- **WHEN** the external API is not set up and a turn ends
- **THEN** no learning call SHALL be made
