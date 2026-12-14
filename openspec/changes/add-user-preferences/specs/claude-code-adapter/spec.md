## MODIFIED Requirements

### Requirement: Memories are injected per prompt and restored after compaction

On `UserPromptSubmit` the hook SHALL return the shared retrieval section for the prompt, or nothing when it is empty. On the first prompt of a session it SHALL also return the opening section when `openingContext` is on. On `SessionStart` with source `compact` or `resume`, and only when `compaction.enabled` is on, it SHALL return the session's own memories in the compaction format. With any other source it SHALL return no memories. Every memory text SHALL carry the retrieval tag.

#### Scenario: A prompt that matches saved memories

- **WHEN** the user submits a prompt about a topic with saved memories in that project
- **THEN** Claude SHALL receive those memories as added context for that prompt

#### Scenario: A fresh session adds nothing before the first prompt

- **WHEN** a Claude Code session starts with source `startup` in a project with saved memories, whatever `openingContext` says, and the rules file holds no confirmed item
- **THEN** the `SessionStart` hook SHALL return no added context
- **AND** the hook SHALL still start the web app when none is running

#### Scenario: Clearing the conversation adds nothing

- **WHEN** the user runs `/clear`, `SessionStart` runs with source `clear`, and the rules file holds no confirmed item
- **THEN** the hook SHALL return no added context

#### Scenario: The first prompt with the opening context off

- **WHEN** `openingContext` is off and the first prompt of a fresh session matches saved memories
- **THEN** Claude SHALL receive only the memories that match that prompt
- **AND** the project's most recent memories SHALL NOT be added unless they match the prompt

#### Scenario: The first prompt with the opening context on

- **WHEN** `openingContext` is on and the first prompt of a fresh session arrives
- **THEN** the answer SHALL hold the prompt's section and then the opening section for `openingContextQuery`

#### Scenario: A session resumes after compaction

- **WHEN** Claude Code compacts the session and `SessionStart` runs with the compaction source
- **THEN** the hook SHALL return the memories captured from that session
- **AND** an unrelated project's memories SHALL NOT be included

#### Scenario: A resumed session

- **WHEN** the user resumes a session and `SessionStart` runs with source `resume`
- **THEN** the hook SHALL return the memories captured from that session, in the compaction format

#### Scenario: Restore turned off

- **WHEN** `compaction.enabled` is `false` and `SessionStart` runs with source `compact` or `resume`
- **THEN** the hook SHALL return no memories

#### Scenario: Injected context is not captured as a memory

- **WHEN** a turn is captured whose prompt carried injected memories or the `<user-preferences>` block
- **THEN** the injected text SHALL NOT appear in the captured summary or in the stored prompt

#### Scenario: Injected context stays within the size limit

- **WHEN** a retrieval section is longer than Claude Code's added-context size limit
- **THEN** the hook SHALL cut it to the limit and keep the closing retrieval tag

### Requirement: Claude Code subagents get task memories through SubagentStart and draw no rows

The plugin SHALL register `SubagentStart`. When `subagentMemory` is on, it SHALL return the subagent's retrieval section from the parent transcript, or nothing when no task prompt is found or neither user preferences nor matching memories apply. Off, it SHALL return nothing. Subagents SHALL get no opening section, SHALL carry the rows-off marker, SHALL make no row, and SHALL NOT be captured alone.

#### Scenario: A subagent in a repository with no memories

- **WHEN** `subagentMemory` is on, no memory matches the subagent's task, and the rules file holds confirmed items
- **THEN** the `SubagentStart` hook SHALL return the `<user-preferences>` block

#### Scenario: Claude runs a subagent with subagent memory on

- **WHEN** `subagentMemory` is on and a prompt makes Claude run an Agent tool subagent whose task matches saved memories
- **THEN** the subagent's transcript SHALL hold one OMMS retrieval section for that task
- **AND** the subagent's transcript view SHALL show no OMMS row

#### Scenario: Subagent memory off

- **WHEN** `subagentMemory` is `false` in the global or the project configuration
- **THEN** the `SubagentStart` hook SHALL return no added context

#### Scenario: No task prompt found

- **WHEN** the parent transcript holds no unanswered `Agent` or `Task` tool call for the subagent's type
- **THEN** the hook SHALL return no added context

#### Scenario: Parallel subagents of one type

- **WHEN** the parent transcript holds two unanswered `Agent` calls of the same type and two `SubagentStart` events follow
- **THEN** the first event SHALL search with the `prompt` of the older call and the second with the `prompt` of the newer call
- **AND** a third event with no new call SHALL return no added context

#### Scenario: A background subagent

- **WHEN** the parent transcript holds an `Agent` or `Task` call for the subagent's type whose only result is the "Async agent launched" receipt that Claude Code writes when it starts a background agent
- **THEN** the hook SHALL treat the call as unanswered and search with its `prompt`, once

#### Scenario: A section in a subagent's conversation

- **WHEN** hook context with an OMMS retrieval section is appended to a subagent's conversation
- **THEN** no OMMS row SHALL be drawn for it

#### Scenario: The main reply keeps its row

- **WHEN** the user's prompt recalls 2 memories and the reply runs a subagent
- **THEN** the main reply SHALL show one `mode=search` row with `limit=2`

#### Scenario: Registered hooks

- **WHEN** the plugin is installed
- **THEN** its hook file SHALL register `SessionStart`, `UserPromptSubmit`, `SubagentStart` and `Stop`, and no `SubagentStop` hook

## ADDED Requirements

### Requirement: Claude Code receives user preferences as added context

When `userPreferences` is on and confirmed items exist, the web app SHALL return `<user-preferences>` in `SessionStart` added context for every source and record its fingerprint. `UserPromptSubmit` SHALL prepend it on a changed or unknown fingerprint, even when `chatMessage.enabled` is off or the prompt is private. `SubagentStart` SHALL always prepend it when `subagentMemory` is on and a parent task call matches, without touching the parent fingerprint map.

#### Scenario: A fresh session

- **WHEN** a session starts with source `startup` and the file holds 3 confirmed items
- **THEN** the `SessionStart` added context SHALL hold the block with those 3 items

#### Scenario: After compaction

- **WHEN** Claude Code compacts the session and `SessionStart` runs with source `compact`
- **THEN** the added context SHALL hold the block again, before any restored memories

#### Scenario: A rule confirmed mid-session

- **WHEN** a candidate is confirmed after the session started and the user sends the next prompt
- **THEN** that prompt's added context SHALL start with the new block
- **AND** later prompts SHALL NOT repeat it while the set stays the same

### Requirement: The Claude Code capture route runs preference learning

In `hook-capture-queue.ts`, when `userPreferences` and `autoCaptureEnabled` are on, the web app SHALL run the learning step with the session id, working directory and full ordered settled user messages from the parsed transcript (ignoring the capture cursor), using the external API only and independent of embedding readiness or capture counts. Baselines SHALL be recorded only when both settings are on, and a failure SHALL NOT change the hook's answer or exit code.

#### Scenario: The external API is set up

- **WHEN** a Claude Code turn ends and `memoryModel`, `memoryApiUrl` and `memoryApiKey` are set
- **THEN** the web app SHALL run the learning step with the external API after capture

#### Scenario: The external API is missing

- **WHEN** the external API is not set up and a turn ends
- **THEN** no learning call SHALL be made and confirmed items SHALL still be injected
