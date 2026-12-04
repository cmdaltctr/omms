## ADDED Requirements

### Requirement: Antigravity injects subagent task memories through PreToolUse

When `subagentMemory` is `true` and `PreToolUse` fires for `invoke_subagent`, `antigravity-hook pre-tool-use` SHALL query `POST /api/antigravity/retrieve` with `event: "subagent-start"` and `toolCall.args.Prompt`, and return `overwrite: { Prompt }` prepending `<omms-retrieval>...</omms-retrieval>` with no opening section or visible recall row. Otherwise (when off, unmatched, already injected, or unreachable), it SHALL return `{}` without blocking.

#### Scenario: Subagent memory on with matching memories

- **WHEN** `subagentMemory` is `true` and `invoke_subagent` runs with a `Prompt` matching saved memories
- **THEN** `antigravity-hook pre-tool-use` SHALL return `overwrite: { Prompt }` containing the `<omms-retrieval>` block followed by the original `Prompt`
- **AND** it SHALL NOT include an opening section or `userMarkdown`

#### Scenario: Subagent memory off

- **WHEN** `subagentMemory` is `false` in global or project configuration and `invoke_subagent` runs
- **THEN** `antigravity-hook pre-tool-use` SHALL return `{}`

#### Scenario: Prompt already carries retrieval block

- **WHEN** `toolCall.args.Prompt` already contains `<omms-retrieval>`
- **THEN** `antigravity-hook pre-tool-use` SHALL return `{}` without calling the web app or rewriting `Prompt`

#### Scenario: Web app unreachable during subagent launch

- **WHEN** `PreToolUse` fires for `invoke_subagent` and the web app does not respond within budget
- **THEN** `antigravity-hook pre-tool-use` SHALL print `{}` and exit with code `0` so the subagent still starts
