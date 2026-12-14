## MODIFIED Requirements

### Requirement: Antigravity injects subagent task memories through PreToolUse

When `subagentMemory` is `true` and `PreToolUse` fires for `invoke_subagent`, `antigravity-hook pre-tool-use` SHALL query `POST /api/antigravity/retrieve` (`event: "subagent-start"`) and return `overwrite: { Prompt }` prepending `<user-preferences>` (always when on with confirmed items, without touching the parent fingerprint map, even if retrieval is off or prompt is private) and `<omms-retrieval>`, with no opening section or recall row. Otherwise it SHALL return `{}`.

#### Scenario: Subagent memory on with matching memories

- **WHEN** `subagentMemory` is `true` and `invoke_subagent` runs with a `Prompt` matching saved memories
- **THEN** `antigravity-hook pre-tool-use` SHALL return `overwrite: { Prompt }` containing the `<omms-retrieval>` block followed by the original `Prompt`
- **AND** it SHALL NOT include an opening section or `userMarkdown`

#### Scenario: Subagent memory off

- **WHEN** `subagentMemory` is `false` in global or project configuration and `invoke_subagent` runs
- **THEN** `antigravity-hook pre-tool-use` SHALL return `{}`

#### Scenario: Prompt already carries retrieval block

- **WHEN** `toolCall.args.Prompt` already contains `<omms-retrieval>` or `<user-preferences>`
- **THEN** `antigravity-hook pre-tool-use` SHALL return `{}` without calling the web app or rewriting `Prompt`

#### Scenario: Web app unreachable during subagent launch

- **WHEN** `PreToolUse` fires for `invoke_subagent` and the web app does not respond within budget
- **THEN** `antigravity-hook pre-tool-use` SHALL print `{}` and exit with code `0` so the subagent still starts

#### Scenario: Subagent with no matching memory

- **WHEN** `subagentMemory` is `true`, `invoke_subagent` runs with a `Prompt` that matches no memory, and the rules file holds confirmed items
- **THEN** `antigravity-hook pre-tool-use` SHALL return `overwrite: { Prompt }` that starts with the `<user-preferences>` block followed by the original `Prompt`

## ADDED Requirements

### Requirement: Subagents get user preferences under the subagent memory gate

When `subagentMemory` and `userPreferences` are on and confirmed items exist, a subagent SHALL receive `<user-preferences>` before its task memories, even with no memory match, `chatMessage.enabled` off or a private prompt. On hosts whose subagent hooks carry the parent session id, subagent starts SHALL always prepend the current block without reading or updating the parent fingerprint map. Off, it SHALL get no block.

#### Scenario: OpenCode child session

- **WHEN** `subagentMemory` is on and a child session's model request runs with confirmed items in the file
- **THEN** that request's `event.system` SHALL hold the block

#### Scenario: Pi child with subagent memory off

- **WHEN** OMMS runs in a Pi child with `OMPS_CHILD=1` and `subagentMemory` is `false`
- **THEN** `before_agent_start` SHALL return no `<user-preferences>` block
