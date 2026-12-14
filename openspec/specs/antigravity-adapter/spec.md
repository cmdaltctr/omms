# antigravity-adapter Specification

## Purpose

Defines how OMMS works inside Google Antigravity (App, CLI and IDE): the plugin, the hook client, per-prompt recall, live capture, profile learning and the manual memory path.

## Requirements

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

### Requirement: Antigravity hooks never block the agent

Every `antigravity-hook` command SHALL exit with code 0 and print exactly one JSON object to stdout, even on first run before a config template exists, or when the web app is down or times out. All logs, template notices, and warnings SHALL go to stderr. `PreInvocation` SHALL answer within its 10 s timeout.

#### Scenario: First run with no config file

- **WHEN** `antigravity-hook` runs in a home directory with no `omms.jsonc`
- **THEN** stdout SHALL contain only one valid JSON object and template creation notices SHALL go to stderr

#### Scenario: Web app cannot start

- **WHEN** `PreInvocation` runs and the web app cannot start
- **THEN** the hook SHALL print `{}` and exit with code 0
- **AND** Antigravity SHALL call the model without added memories

### Requirement: The Antigravity hook starts the web app on demand

`SessionStart` SHALL start the web app when none is running on the configured port, with the same start rules as the Claude Code hook. The web app it starts SHALL run the daily maintenance on its own timer, as for Claude Code. `SessionStart` SHALL also start the background backfill and the capture retry pass. `SessionStart` SHALL return no memories.

#### Scenario: First conversation of the day

- **WHEN** no web app runs and the user starts an Antigravity conversation
- **THEN** the `SessionStart` hook SHALL start the web app
- **AND** it SHALL print `{}`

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

### Requirement: The first Antigravity turn adds the opening section

On the first user turn of a conversation, when `openingContext` is on, the injected system message SHALL hold the prompt's section and then the opening section for `openingContextQuery`. Later turns SHALL NOT add the opening section.

#### Scenario: Opening context on

- **WHEN** `openingContext` is on and the first prompt of a new conversation arrives
- **THEN** the system message SHALL hold the prompt's section and then the opening section

#### Scenario: Second turn

- **WHEN** `openingContext` is on and the user sends a second prompt in the same conversation
- **THEN** the system message SHALL NOT hold the opening section

### Requirement: Each Antigravity turn is captured through the shared pipeline

On `Stop` with `fullyIdle` set to `true`, the hook SHALL send the conversation id, the transcript path and the first workspace path to the capture endpoint. The endpoint SHALL queue the work and answer at once. The web app SHALL read only the transcript steps after the last step it captured for that conversation. Each new turn SHALL run through the shared capture pipeline with host `antigravity`, source type `live-capture`, and source entry ids `<conversationId>:<step_index>`.

#### Scenario: A finished turn

- **WHEN** the agent finishes a reply and `Stop` fires with `fullyIdle` true
- **THEN** the web app SHALL capture that turn into the workspace's project store

#### Scenario: Background work still running

- **WHEN** `Stop` fires with `fullyIdle` false
- **THEN** the hook SHALL NOT send a capture request

#### Scenario: Capture is not repeated

- **WHEN** `Stop` fires twice for the same conversation with no new user input between them
- **THEN** the second capture SHALL find no new steps and save nothing

### Requirement: Antigravity capture keeps only turn text and bounded tool inputs

Capture SHALL build one work unit per user input step, with the user text inside the `<USER_REQUEST>` wrapper (the `<ADDITIONAL_METADATA>` block left out), the agent's reply text and bounded tool call names and inputs. It SHALL NOT use tool output, system messages, checkpoints or model thinking. Text inside `<private>` tags SHALL be removed before any storage. When the transcript is missing or a line cannot be parsed, the endpoint SHALL log one metadata record and skip it.

#### Scenario: Tool output left out

- **WHEN** a turn ran `run_command` and the transcript holds its output
- **THEN** the work unit SHALL hold the command name and its bounded input
- **AND** it SHALL NOT hold the command output

#### Scenario: Private text

- **WHEN** the user's prompt holds `<private>token 123</private>`
- **THEN** no stored memory, trace or retry entry SHALL hold `token 123`

### Requirement: The Antigravity capture endpoint reads only Antigravity transcripts

The capture endpoint SHALL accept a transcript path only when, after symlinks are resolved, it is `<app data folder>/brain/<conversationId>/.system_generated/logs/transcript_full.jsonl` or `.../logs/transcript.jsonl` with the conversation id from the same request. The app data folder SHALL be `~/.gemini/antigravity`, `~/.gemini/antigravity-cli` or `~/.gemini/antigravity-ide`. It SHALL answer any other path with `400` and SHALL NOT read the file.

#### Scenario: A CLI transcript

- **WHEN** a capture request names `~/.gemini/antigravity-cli/brain/c1/.system_generated/logs/transcript_full.jsonl` for conversation `c1`
- **THEN** the endpoint SHALL accept it

### Requirement: Antigravity hook endpoints need the API token

The Antigravity retrieval and capture endpoints SHALL require the same API token as the other `/api/` routes. The `antigravity-hook` command SHALL read the token the same way the web app creates it. A request without a valid token SHALL get the existing unauthorised response.

#### Scenario: Missing token

- **WHEN** a process posts to the Antigravity capture endpoint without the token
- **THEN** the web app SHALL reject it and SHALL NOT read the transcript

#### Scenario: Path outside the brain folder

- **WHEN** a capture request names `/etc/passwd` as the transcript path
- **THEN** the endpoint SHALL answer `400` and SHALL NOT read the file

#### Scenario: Conversation id mismatch

- **WHEN** the transcript path names conversation `A` and the request names conversation `B`
- **THEN** the endpoint SHALL answer `400`

### Requirement: Antigravity capture uses the external API only

Live capture and profile learning for Antigravity SHALL use the external API (`memoryModel`, `memoryApiUrl`, `memoryApiKey`). When the external API is not set up, the web app SHALL skip capture, SHALL keep manual memory operations working, and SHALL inject one system message that asks the agent to tell the user that capture needs setup.

#### Scenario: External API missing

- **WHEN** `memoryApiKey` is empty and a turn finishes
- **THEN** no capture SHALL run
- **AND** the next `PreInvocation` SHALL inject one line that says capture needs the external API, and SHALL NOT repeat it in that conversation

### Requirement: Failed Antigravity captures use the retry queue

A retryable capture failure for Antigravity SHALL store the turn in the capture retry queue under the same rules as the other hosts, and SHALL retry it on a later `SessionStart` or capture.

#### Scenario: Model timeout

- **WHEN** the external API times out during an Antigravity capture
- **THEN** the turn SHALL go into the capture retry queue
- **AND** a later capture SHALL retry it

### Requirement: Antigravity prompts feed profile learning

The user text of each captured Antigravity turn SHALL go to profile learning with host `antigravity`, under the same settings and limits as the other hosts.

#### Scenario: Prompt recorded for learning

- **WHEN** an Antigravity turn is captured and profile learning is on
- **THEN** its user text SHALL be recorded for the next profile analysis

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

### Requirement: The Antigravity adapter respects layer boundaries

`src/adapters/antigravity/` SHALL NOT import other host adapters, host SDKs, or heavy runtime modules statically, and shared code SHALL NOT import `src/adapters/antigravity/` or leak it into OpenCode or Pi bundles. Automated boundary and bundle tests derived from `HOSTS` SHALL enforce this.

#### Scenario: Boundary tests

- **WHEN** `tests/module-boundaries.test.ts` and `tests/host-branch-boundary.test.ts` run
- **THEN** they SHALL pass with the new adapter folder and no new exception

#### Scenario: Boundary and bundle tests cover Antigravity

- **WHEN** `tests/module-boundaries.test.ts` and `tests/plugin-bundle-boundary.test.ts` run
- **THEN** they SHALL fail if `src/core/`, `src/services/`, or `src/importer/` imports `src/adapters/antigravity/` or if Antigravity leaks into plugin bundles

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

### Requirement: Antigravity CLI shows OMMS status through a status-line command

OMMS SHALL provide `om-memory-system antigravity-statusline` for the Antigravity CLI `statusLine` setting. It SHALL probe `/api/health` within 1,000 ms without starting the web app, print one line using the shared glyph table (`omms: ✔`, `omms: ✔ capture off`, or `omms: ✘ web app off`), ignore stdin, send logs and notices to stderr, and always exit `0`.

#### Scenario: Web app running and capture ready

- **WHEN** `om-memory-system antigravity-statusline` runs and `/api/health` answers `{"success": true, "status": "ok", "claudeCapture": "ready"}`
- **THEN** standard output SHALL contain one green line reading `omms: ✔`
- **AND** the command SHALL exit with code `0`

#### Scenario: External API capture needs setup

- **WHEN** `om-memory-system antigravity-statusline` runs and `/api/health` answers `{"success": true, "status": "ok", "claudeCapture": "needs-setup"}`
- **THEN** standard output SHALL contain one yellow line reading `omms: ✔ capture off`
- **AND** the command SHALL exit with code `0`

#### Scenario: Web app behind Basic Auth or older health payload

- **WHEN** `/api/health` answers HTTP `401` or omits the `claudeCapture` field while reporting `success: true`
- **THEN** standard output SHALL contain one green line reading `omms: ✔`

#### Scenario: Web app stopped or disabled

- **WHEN** no OMMS web app answers on the configured port, or `webServerEnabled` is `false`
- **THEN** standard output SHALL contain one red line reading `omms: ✘ web app off`
- **AND** the command SHALL NOT start the web app
- **AND** it SHALL exit with code `0`

#### Scenario: First run with no OMMS config file

- **WHEN** `om-memory-system antigravity-statusline` runs in a home directory with no `omms.jsonc`
- **THEN** standard output SHALL contain only the single status line and no config creation notice
- **AND** the command SHALL exit with code `0`

### Requirement: Antigravity status-line colours respect NO_COLOR

`om-memory-system antigravity-statusline` SHALL colour its output with standard ANSI codes (green for connected, yellow for `capture off`, red for `web app off`, dim for an update suffix). When `NO_COLOR` is non-empty, it SHALL emit plain text with no ANSI escape codes.

#### Scenario: NO_COLOR set

- **WHEN** `NO_COLOR=1` is set in the environment and `om-memory-system antigravity-statusline` runs
- **THEN** standard output SHALL hold plain text with no ANSI escape codes

### Requirement: Antigravity status-line caches npm update checks

When `OMMS_DISABLE_UPDATE_CHECK` is not `1`, `om-memory-system antigravity-statusline` SHALL cache npm `latest` lookups in `~/.omms/antigravity-statusline-update.json` (6-hour TTL for a version, 10-minute TTL after failure). On cache miss it SHALL query npm within 1,500 ms alongside `/api/health` and append ` · <version> available` when newer.

#### Scenario: Fresh cache with newer release

- **WHEN** `~/.omms/antigravity-statusline-update.json` holds a newer stable version checked less than 6 hours ago
- **THEN** `om-memory-system antigravity-statusline` SHALL make no npm network request
- **AND** standard output SHALL append ` · <version> available`

#### Scenario: Offline failure does not stall repeated calls

- **WHEN** the npm registry is unreachable on a cache miss
- **THEN** `om-memory-system antigravity-statusline` SHALL print the health status line within budget, exit `0`, and cache the failed check so the next invocation within 10 minutes makes no npm request

#### Scenario: Update check turned off

- **WHEN** `OMMS_DISABLE_UPDATE_CHECK` is `1`
- **THEN** `om-memory-system antigravity-statusline` SHALL make no npm request and SHALL NOT append an update suffix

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

### Requirement: Antigravity adds user preferences once per conversation

When `userPreferences` is on and confirmed items exist, the web app SHALL prepend `<user-preferences>` to the first `PreInvocation` system message and record its fingerprint, bypassing `chatMessage.enabled: false` and private prompts. It SHALL resend only when the fingerprint changes or is unknown (including repeated prompts and a one-time revocation when the last confirmed item is retired), or once after each new `CHECKPOINT` in its checkpoint map.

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
