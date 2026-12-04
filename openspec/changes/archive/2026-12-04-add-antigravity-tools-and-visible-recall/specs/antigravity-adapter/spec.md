## MODIFIED Requirements

### Requirement: Antigravity integrates through one plugin and the terminal command

OMMS SHALL ship an Antigravity plugin with a manifest, a hooks file, an MCP server config and the `omms-memory` and `omms-remember` skills. The plugin SHALL declare hooks for `SessionStart`, `PreToolUse` (`invoke_subagent`), `PreInvocation` and `Stop`, and a `tools` stdio MCP server running `om-memory-system antigravity-mcp` through the plugin's launcher. One install in the global plugins folder SHALL serve the Antigravity App, CLI and IDE.

#### Scenario: Plugin installed once

- **WHEN** the user runs `agy plugin install https://github.com/cmdaltctr/omms/tree/stable`
- **THEN** `agy plugin list --json` SHALL list `omms` with the skills `omms-memory` and `omms-remember`, its hooks and its `mcpServers`
- **AND** a new `agy` conversation SHALL run the OMMS hooks and expose the `memory` and `skills` MCP tools

### Requirement: The Antigravity plugin layout validates

The manifest SHALL sit in `.antigravity-plugin/plugin.json`, and `hooks.json` and `mcp_config.json` SHALL sit at the plugin root. `agy plugin validate --json` on the plugin folder SHALL report no errors. Its only warnings SHALL be the expected multi-tool warnings for the root `AGENTS.md` and the Claude Code `hooks/hooks.json`.

#### Scenario: Manifest validates

- **WHEN** CI runs `agy plugin validate --json` on the plugin folder
- **THEN** the report SHALL hold no errors
- **AND** its only warnings SHALL name `AGENTS.md` or `hooks/hooks.json`

### Requirement: Manual memory operations run through the skill and terminal command

The Antigravity plugin SHALL expose `memory` and `skills` tools through its MCP server, and the `omms-memory` skill SHALL tell an Antigravity agent to use the `memory` tool when listed. When no `memory` tool is listed, the skill SHALL tell the agent to run `om-memory-system memory` from the workspace folder with `run_command`. Both paths SHALL provide equivalent behaviour for the modes supported by MCP and print or return one JSON document.

#### Scenario: Agent searches memory

- **WHEN** the user asks the Antigravity agent "did we fix this before?" and no `memory` tool is listed
- **THEN** the agent SHALL run `om-memory-system memory search "<query>"` from the workspace folder and read the JSON result

#### Scenario: Agent saves a memory with the command

- **WHEN** the Antigravity agent runs `om-memory-system memory add` and Antigravity has set `ANTIGRAVITY_CONVERSATION_ID` for the command
- **THEN** the saved memory SHALL carry host `antigravity`

#### Scenario: Agent searches memory with the MCP tool

- **WHEN** the user asks the Antigravity agent "did we fix this before?" and the `memory` MCP tool is listed
- **THEN** the agent SHALL call the `memory` MCP tool with mode `search` and read the JSON result

#### Scenario: Agent saves a memory via MCP

- **WHEN** the Antigravity agent saves a memory via the `memory` MCP tool
- **THEN** the saved memory SHALL carry host `antigravity`

## ADDED Requirements

### Requirement: The Antigravity plugin exposes a memory MCP tool

`om-memory-system antigravity-mcp` SHALL expose a `memory` MCP tool matching Claude Code's `memory` tool modes, defaulting to `search`. It SHALL return the operation's JSON on success or `isError: true` with `memory failed:` capped at 500 characters on failure, and record host `antigravity`.

#### Scenario: Supported memory modes

- **WHEN** Antigravity calls the `memory` MCP tool
- **THEN** it SHALL accept `search`, `add`, `memorise`, `memorize`, `recall`, `list`, `profile`, `forget`, `space` (including `preview`, `copy`, `link`, `unlink`), and `help`
- **AND** it SHALL run the operation for the resolved workspace and return its JSON document

#### Scenario: Refused memory mode

- **WHEN** Antigravity calls the `memory` MCP tool with `import`, `export`, `migrate`, `list-shards`, or an unknown mode
- **THEN** `antigravity-mcp` SHALL return `isError: true` naming the allowed modes without spawning a child process

### Requirement: The Antigravity plugin exposes a skills MCP tool

`om-memory-system antigravity-mcp` SHALL expose a `skills` MCP tool matching Claude Code's `skills` tool modes, defaulting to `help`. It SHALL pass `--applied-by agent` on `apply`, pipe `content` via `--content-file -` on `propose`, and use a 180 s timeout for model or embedding modes and 60 s otherwise.

#### Scenario: Supported skills modes

- **WHEN** Antigravity calls the `skills` MCP tool
- **THEN** it SHALL accept `list`, `ideas`, `draft`, `evidence`, `propose`, `proposals`, `show`, `apply`, `reject`, `undo`, `archived`, `archive`, `archive-all`, `auto-archive`, `lock`, `unlock`, `restore`, `delete`, `workflows`, `promote-workflow`, and `help`

#### Scenario: Applying a skill proposal through MCP

- **WHEN** Antigravity calls the `skills` MCP tool with `mode: "apply"` and a proposal `id`
- **THEN** `antigravity-mcp` SHALL run `skills apply --id <id> --applied-by agent --json` for the resolved workspace and return the JSON result

#### Scenario: Refused skills mode

- **WHEN** Antigravity calls the `skills` MCP tool with `record-past`, `delete-turns`, or an unknown mode
- **THEN** `antigravity-mcp` SHALL return `isError: true` naming the allowed modes without spawning a child process

### Requirement: The Antigravity MCP server resolves the project workspace

`om-memory-system antigravity-mcp` SHALL resolve the target `--directory` in order: an explicit `directory` argument on the tool call, the first `file://` URI from MCP `roots/list` (refreshed on `notifications/roots/list_changed`), and then `process.cwd()`. It SHALL speak JSON-RPC 2.0 on stdout only, write all logs and notices to stderr, and stay free of heavy static runtime imports.

#### Scenario: Workspace resolved from MCP roots

- **WHEN** the client advertises `roots` capability, returns `file:///workspace/app` from `roots/list`, and calls `memory` without `directory`
- **THEN** `antigravity-mcp` SHALL pass `--directory /workspace/app` to the operation

#### Scenario: Explicit directory overrides MCP root

- **WHEN** a tool call passes `directory: "/workspace/other"` while MCP roots point to `/workspace/app`
- **THEN** `antigravity-mcp` SHALL pass `--directory /workspace/other`

### Requirement: Antigravity shows visible recall summaries inline on PreInvocation

When `visibleRecall` is on and `PreInvocation` recalls one or more memories, `POST /api/antigravity/retrieve` SHALL return `userMarkdown` built from the already-packed retrieval sections with no second search, and `hook-client.ts` SHALL attach it to the injected step as `systemMessage.metadata.user_markdown`. The `systemMessage.systemMessage` text sent to the model SHALL remain unchanged.

#### Scenario: Memories recalled on PreInvocation

- **WHEN** `visibleRecall` is on and `PreInvocation` injects two matched memories
- **THEN** `POST /api/antigravity/retrieve` SHALL return `userMarkdown` alongside `systemMessage`
- **AND** `antigravity-hook pre-invocation` SHALL output `systemMessage.metadata.user_markdown` on stdout

### Requirement: Antigravity inline recall summary lists title and recalled memories

Each section in `userMarkdown` (`search`, `opening` when `openingContext` is on, and `restore` after compaction) SHALL render a title line (`● **memory** \`[mode=..., query="...", limit=N]\``) followed by a numbered list showing each memory's relevance percentage when present, memory ID when present, and one-line headline cut to 140 characters.

#### Scenario: Search and opening sections on first turn

- **WHEN** `openingContext` is on and the first prompt recalls two prompt memories and one opening memory
- **THEN** `userMarkdown` SHALL include both the `mode=search` section and the `mode=opening` section in order, each with its title line and numbered items

#### Scenario: Restored session memories after compaction

- **WHEN** `compaction.enabled` and `visibleRecall` are on and `PreInvocation` restores three session memories after a compaction checkpoint
- **THEN** `userMarkdown` SHALL include a `mode=restore` section listing those three memories with their IDs and headlines

### Requirement: The visibleRecall setting gates Antigravity inline recall summaries

`POST /api/antigravity/retrieve` SHALL omit `userMarkdown` and `hook-client.ts` SHALL omit recall `metadata.user_markdown` when effective `visibleRecall` is `false` (set in global or project configuration; project configuration SHALL NOT re-enable it when global is `false`), or when no memories were recalled (such as profile-only context).

#### Scenario: Visible recall turned off globally or per project

- **WHEN** `visibleRecall` is `false` in global or project configuration and `PreInvocation` recalls three memories
- **THEN** `systemMessage.systemMessage` SHALL still hold the three memories
- **AND** `userMarkdown` and recall `metadata.user_markdown` SHALL be omitted

#### Scenario: Profile only without memories

- **WHEN** no memory matches and `PreInvocation` returns only profile context
- **THEN** `userMarkdown` and recall `metadata.user_markdown` SHALL be omitted

### Requirement: Antigravity shows user-only notices in session

`SessionStart` and `PreInvocation` SHALL send `notices: true` to `POST /api/antigravity/retrieve`. When notices are pending (first-run notice, capture-needs-setup notice, or config problems at `SessionStart`, or a pending profile notice at `SessionStart` or `PreInvocation`), `hook-client.ts` SHALL inject a user-only step (`systemMessage: ""` with `metadata.user_markdown`) never sent to the model, and SHALL confirm shown keys via `POST /api/antigravity/notices/confirm` after writing stdout.

#### Scenario: Pending capture setup notice on SessionStart

- **WHEN** `SessionStart` runs with `autoCaptureEnabled` on, `memoryApiKey` unset, and `notices: true`
- **THEN** the hook SHALL output a user-only step (`systemMessage: ""` with `metadata.user_markdown`) naming the missing external API settings
- **AND** it SHALL confirm the shown notice key via `POST /api/antigravity/notices/confirm` so the next `SessionStart` does not repeat it

#### Scenario: Older hook without notices flag

- **WHEN** an older `antigravity-hook` calls `POST /api/antigravity/retrieve` without `notices: true`
- **THEN** the web app SHALL mark no notice key as shown and SHALL preserve the legacy model-facing setup line behaviour

### Requirement: Antigravity profile learning queues a user notice

`antigravity-profile-learning.ts` SHALL pass an `onNotice` callback to `runProfileLearningPass` so each completed profile learning pass queues one pending notice line delivered by the next Antigravity `SessionStart` or `PreInvocation` hook that sends `notices: true`.

#### Scenario: Profile notice delivered on next prompt

- **WHEN** a profile learning pass completes for Antigravity and the user sends a prompt on `PreInvocation`
- **THEN** `hook-client.ts` SHALL display the pending profile notice via a user-only `metadata.user_markdown` step and confirm it

### Requirement: Antigravity restores session memories after compaction

When `compaction.enabled` is `true` and `PreInvocation` finds a `CHECKPOINT` step in `transcript_full.jsonl` newer than any prior `## Restored Session Memory` system message in that transcript, `POST /api/antigravity/retrieve` SHALL prepend the session's own `antigravity` memories in `formatMemoriesForCompaction` format before the prompt's retrieval section, and include a `mode=restore` summary in `userMarkdown` when `visibleRecall` is on.

#### Scenario: Prompt after Antigravity compaction checkpoint

- **WHEN** `compaction.enabled` is `true`, the transcript has a `CHECKPOINT` step after the previous turn, and the user sends the next prompt
- **THEN** the first `PreInvocation` after that checkpoint SHALL inject the session's own `antigravity` memories before the prompt's retrieval section
- **AND** subsequent turns before another `CHECKPOINT` SHALL NOT repeat that restored section

#### Scenario: Compaction restore turned off

- **WHEN** `compaction.enabled` is `false` and `PreInvocation` runs after a `CHECKPOINT` step
- **THEN** `POST /api/antigravity/retrieve` SHALL NOT inject restored session memories
