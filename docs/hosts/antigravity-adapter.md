# Antigravity adapter

OMMS works inside Google Antigravity through one plugin. OMMS is tested with the `agy` CLI only. The App and the IDE are not tested. The plugin injects confirmed user preferences and memories that match each prompt (with optional inline visible recall summaries), enriches `invoke_subagent` calls with user preferences and task-matched memories, restores session memories and resends user preferences after compaction, captures each finished turn and learns standing preferences into the shared store, delivers user-only in-session notices, and exposes native `memory` and `skills` MCP tools alongside the `omms-memory` and `omms-remember` skills. See [ADR-055](../adr/055-antigravity-host-through-plugin-hooks-and-web-app.md) and [ADR-065](../adr/065-antigravity-mcp-tools-visible-recall-and-hook-parity.md) for the decisions.

Antigravity follows the Claude Code pattern. The hooks are short commands that send each event to the OMMS web app, and the web app does the memory work. Capture, profile learning and preference learning use the external API only, because hooks cannot call the Antigravity model. There is no host model setting and no session model path.

## Before you start

You need:

- Antigravity with the `agy` CLI 1.3.2 or later. Tested with 1.5.19, 1.5.20 and 1.5.24.
- Node.js 22.14 or later. The hooks run `node`.
- For capture, profile learning and preference learning: the external API (`memoryModel`, `memoryApiUrl`, `memoryApiKey`). Confirmed `<user-preferences>` injection, memory recall and the `memory` command work without it.

## Installation

Run setup. It finds `agy`, shows the plan and asks once:

```bash
npx om-memory-system@latest setup
```

Or install the plugin yourself:

```bash
agy plugin install https://github.com/cmdaltctr/omms/tree/stable
```

1. Run `agy plugin list --json`. Check that `omms` shows with `"source": "antigravity"`, its hooks, its `mcpServers` entry, and the skills `omms-memory` and `omms-remember`.
2. Start a new Antigravity conversation.

The install goes to `~/.gemini/config/plugins/omms/`. OMMS is tested with the `agy` CLI. The App and the IDE read the same folder, but their hooks are not tested.

`agy plugin import claude` can also bring in the OMMS Claude Code plugin. That copy lists `"source": "claude-code"` and runs the Claude Code hooks, which Antigravity does not send. `doctor` reports it as not set up. Install with the command above to replace it. After the install, `agy plugin list` can still show the old `source` label. `setup` and `doctor` ignore the label and check that the plugin folder holds `.antigravity-plugin/plugin.json`.

### Testing a local checkout

1. Run `bun run build` in the checkout.
2. Run `agy plugin install <checkout folder>`.
3. Run `node scripts/validate-antigravity-plugin.mjs` to check the manifest. When `agy` is not installed, it validates `.antigravity-plugin/plugin.json`, `hooks.json` (including `PreToolUse`), and `mcp_config.json` structurally. `bun run ci:local` and GitHub CI run the same check.

## Configuration

The hook command reads the global config only (`~/.config/omms/omms.jsonc`). It uses `webServerEnabled`, `webServerHost`, `webServerPort` and the Basic Auth settings to find the web app. It reads the API token the same way the web app creates it.

Capture needs the external API. When it is missing, the web app skips capture and `SessionStart` displays a user-only inline notice once (confirmed after display). Older hook clients that omit `notices: true` fall back to adding one system message per conversation that asks the agent to tell you. The Settings page shows the same status in the **Antigravity** card under **Models**.

The `userPreferences`, `visibleRecall`, `subagentMemory`, and `compaction.enabled` settings also apply to Antigravity: `userPreferences` controls learned standing rules (on by default; a project config can turn it off with `false` and never on; see [User preferences](../features/user-preferences.md)), `visibleRecall` controls inline recall summaries, `subagentMemory` controls `PreToolUse` enrichment on `invoke_subagent`, and `compaction.enabled` controls session memory restoration after compaction checkpoints.

## How it works

### Hooks

The plugin's `hooks.json` holds four hooks. Each runs `node ./bin/omms-launch.mjs --at-least-own-version antigravity-hook <event>` from the plugin folder.

| Antigravity event                | Hook event       | Timeout | What it does                                                                                                                                                                                                                     |
| -------------------------------- | ---------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SessionStart`                   | `session-start`  | 20 s    | Starts the web app when none runs. Runs the backfill and the retry pass. Records the git changed-file baseline when preference learning is on. Starts the [plugin update](#updates) check. Shows pending user notices.           |
| `PreInvocation`                  | `pre-invocation` | 10 s    | Prepends confirmed `<user-preferences>` when due, adds matching memories once per user turn, restores session memories after compaction, emits inline recall summaries when `visibleRecall` is on, and delivers profile notices. |
| `PreToolUse` (`invoke_subagent`) | `pre-tool-use`   | 10 s    | Prepends confirmed `<user-preferences>` and task-matched `<omms-retrieval>` memories to `toolCall.args.Prompt` via `overwrite` when `subagentMemory` is on.                                                                      |
| `Stop`                           | `stop`           | 60 s    | Sends the transcript path for capture and preference learning when the agent is fully idle.                                                                                                                                      |

Every hook prints one JSON object and exits with code 0, also when the web app is down. On a failure it prints `{}`, and Antigravity goes on without memories. All four hooks (`SessionStart` 20 s, `PreInvocation` 10 s, `PreToolUse` 10 s, `Stop` 60 s) stay synchronous within their declared timeout budgets, and `Stop` immediately receives `202` while capture work runs asynchronously in the web server's bounded queue.

### Web app routes

| Route                                   | Use                                                                    |
| --------------------------------------- | ---------------------------------------------------------------------- |
| `POST /api/antigravity/retrieve`        | `session-start`, `pre-invocation`, and `subagent-start` (`PreToolUse`) |
| `POST /api/antigravity/capture`         | `stop`. Queues the work and answers `202` at once.                     |
| `GET /api/antigravity/notices`          | The first-run notice lines for `/memory/antigravity`, or `null`        |
| `POST /api/antigravity/notices/dismiss` | Marks the first-run notice as dismissed                                |
| `POST /api/antigravity/notices/confirm` | Confirms in-session user notices after the hook writes them to stdout  |

Every route is governed by the web server's route security policy: `/api/` routes enforce bearer/header API-token or browser-session authentication and reject unexpected cross-origin state-changing requests (`POST` / `PUT` / `DELETE`), with loopback binding enforced unless `webServerApiToken` or Basic Auth is set.

### Recall, visible summaries, and compaction restore

`PreInvocation` fires before every model call, also after each tool call. The web app searches memory only when `lastUserInput` differs from the last prompt it answered for that conversation. It keeps that state in memory for the newest 500 conversations. Other calls in the same turn get `{}`.

The answer is one system message with the shared retrieval section in `<omms-retrieval>`, cut to 9,500 characters. Text inside `<private>` tags is removed from the query. Injected system messages stay in the conversation.

On the first prompt of a conversation, when `openingContext` is on, the message also holds the opening section for `openingContextQuery`. After a web app restart the web app no longer knows which conversations it has seen. `PreInvocation` also sends `transcript_path`. The web app checks it with the same path rule as the capture route, and never reads a path that fails the rule. It then reads the trailing 1 MB of the transcript: a conversation with one `USER_INPUT` step is on its first prompt. A path that fails the rule, a missing file and an unreadable file also count as a first prompt. For older hook clients without `notices: true`, the same transcript tells the web app whether an earlier system message already held the legacy capture setup line, so the line is not repeated.

When effective `visibleRecall` is not `false` (checked from global and project configuration) and one or more memories are returned, `POST /api/antigravity/retrieve` also returns `userMarkdown`, formatted by `formatRecallMarkdown`. `hook-client.ts` attaches it as `systemMessage.metadata.user_markdown` so `agy` renders a compact inline summary for the user while keeping `systemMessage.systemMessage` unchanged for the model. Each section (`restore`, `search`, `opening`) displays a title line (`● **memory** \`[mode=..., query="...", limit=N]\``) and a numbered list of relevance percentage (omitted for `restore`), memory ID, and one-line headline (cut to 140 characters). Profile-only context with no memories omits `userMarkdown`. Inline summaries are plain Markdown and are not collapsible in the `agy` CLI.

When `compaction.enabled` is `true`, `PreInvocation` scans the trailing 1 MB of the validated transcript for the highest `CHECKPOINT` step newer than any `SYSTEM_MESSAGE` step holding `## Restored Session Memory` (paired with an in-memory watermark per conversation). When a newer `CHECKPOINT` exists, the web app queries the session's own `antigravity` memories, formats them with `formatMemoriesForCompaction`, prepends them before the prompt's retrieval section, and adds a `mode=restore` section to `userMarkdown` when `visibleRecall` is on. Resuming a conversation with `agy -c` without compaction writes no `CHECKPOINT` step, so restore triggers only after compaction checkpoints.

### User preferences

Because Antigravity system messages remain in the conversation transcript, OMMS injects confirmed items from the active space's `user-preferences.md` once and re-sends them only on change or compaction (see [User preferences](../features/user-preferences.md)):

- **Channel and re-send rule.** When `userPreferences` is on and confirmed items exist, `PreInvocation` places `<user-preferences>` first in `systemMessage` (ahead of any restored, prompt, or opening `<omms-retrieval>` section, so the 9,500-character cut drops memories before rules) and records its SHA-256 fingerprint in memory (up to 500 sessions, cleared on memory space switches). Later turns in the same conversation omit the block unless the fingerprint changed or is unknown (including when the user repeats the same prompt, confirms or edits a rule mid-session with explicit replacement wording, retires the last confirmed rule to emit a one-time revocation block, or restarts the web app), or a newer `CHECKPOINT` step appears in the transcript. `handlePreInvocation` tracks the highest `CHECKPOINT` `step_index` in its own checkpoint map so the block is re-sent once after each compaction — including when `compaction.enabled` is `false`, when the session has zero saved memories, or when compaction occurs mid-turn with the same prompt. Injection bypasses `chatMessage.enabled: false` and private prompts, and emits no `userMarkdown` summary for preferences alone; when nothing is due and no memory or notice applies, the hook prints `{}`.
- **Baseline and learning.** When `userPreferences` and `autoCaptureEnabled` are both on, OMMS records the workspace's git changed-file baseline on `SessionStart` (and lazily before Turn 1 on `PreInvocation`). On `Stop`, `hook-capture-queue.ts` runs preference learning over the full ordered list of settled user messages from `extractAntigravityWindows`, ignoring the persistent capture cursor so timed-out turns retry on the next `Stop`. Learning runs via the external API independently of embedding readiness and capture counts, and closed `<user-preferences>` blocks are stripped before capture.
- **Evidence and scoping limits.** On Antigravity, `<user-preferences>` enters the conversation as an injected `systemMessage` step rather than the host system prompt. Experiments 29 to 31 did not test this context channel, and confirmed rules in the active memory space are injected in every project regardless of language or tool stack.

### Subagent memory

`PreToolUse` matches `invoke_subagent` calls. When `toolCall.args.Prompt` is non-empty and does not already contain `<omms-retrieval>` or `<user-preferences>`, `antigravity-hook pre-tool-use` sends `event: "subagent-start"` and the prompt to `POST /api/antigravity/retrieve`. When `subagentMemory` is `true`, the web app prepends any confirmed `<user-preferences>` block (when `userPreferences` is on, without reading or updating the parent conversation's fingerprint map, and even if `chatMessage.enabled` is `false` or the prompt is private) followed by any task-matched `<omms-retrieval>` memories (when `chatMessage.enabled` is `true` after `<private>` stripping). The hook cuts the combined text to 9,500 characters (preserving `</omms-retrieval>` if cut) and prints `{ overwrite: { Prompt: "<section>\n\n<original Prompt>" } }`. Subagent retrieval omits opening context, `userMarkdown` recall summaries, and notices. Any failure or empty result returns `{}` and exits with code `0` so the subagent still starts.

### Capture

`Stop` sends a capture request only when `fullyIdle` is `true`. The web app reads the transcript steps after the last step it captured for that conversation, and builds one work unit for each user prompt:

- The user text inside `<USER_REQUEST>`. The `<ADDITIONAL_METADATA>` block is left out.
- The agent's reply text.
- Tool call names with bounded inputs.

Tool output, system messages, error messages, checkpoints and model thinking are not capture input. Each unit runs through the shared capture pipeline with host `antigravity` and source type `live-capture`. Source entry ids are `<conversationId>:<step_index>`. A retryable failure goes into the capture retry queue. The user text also goes to profile learning.

Each capture records the workspace folder for the conversation in `import-ledger.db`, so the history import can file that conversation later.

The capture route accepts a transcript path only when, after symlinks are resolved, it is `~/.gemini/<app data folder>/brain/<conversationId>/.system_generated/logs/transcript_full.jsonl` or `transcript.jsonl`. The app data folder is `antigravity`, `antigravity-cli` or `antigravity-ide`, and the conversation id must match the request. Any other path gets `400` and the file is not read.

### User notices

`SessionStart` and `PreInvocation` pass `notices: true` to `POST /api/antigravity/retrieve`. When notices are pending, the web app returns `userNotice` and `noticeKeys`:

- On `SessionStart`: the first-run notice, the capture-needs-setup notice (when capture is enabled without the external API), configuration problem warnings, and any pending profile learning notice.
- On `PreInvocation`: any pending profile learning notice (queued by `antigravity-profile-learning.ts` when a learning pass finishes).

`hook-client.ts` injects a user-only step (`systemMessage: ""` with `metadata: { user_markdown: reply.userNotice }`) so Antigravity shows the notice to you without sending it to the model, then calls `POST /api/antigravity/notices/confirm` after writing stdout. Older hook clients that omit `notices: true` receive no `userNotice` and fall back to the legacy model-facing setup line on `PreInvocation`. `GET /api/antigravity/notices` and `POST /api/antigravity/notices/dismiss` remain active for `/memory/antigravity` in the web app.

## MCP tools and the memory skill

The plugin bundles a root `mcp_config.json` defining a `"tools"` stdio MCP server (namespaced by Antigravity as `omms_tools`) that runs `node ${PLUGIN_ROOT}/bin/omms-launch.mjs --at-least-own-version antigravity-mcp`. `antigravity-mcp` speaks JSON-RPC 2.0 on stdout (redirecting logs to stderr) and exposes two native MCP tools: `memory` and `skills`. Each call spawns a short-lived `om-memory-system` CLI process so it always reads the current config and active memory space cleanly.

Both tools accept an optional `directory` parameter. `antigravity-mcp` resolves `--directory` in order:

1. Explicit `directory` argument on the tool call.
2. First `file://` URI returned by MCP `roots/list` (queried after `notifications/initialized` when the client advertises `capabilities.roots`, and refreshed on `notifications/roots/list_changed`).
3. `process.cwd()`.

Every spawned CLI process receives `ANTIGRAVITY_CONVERSATION_ID` (defaulting to `"antigravity-mcp"` when unset), so memories saved through MCP carry host `antigravity`.

- **`memory` tool**: supports `search` (default), `add`, `memorise`, `memorize`, `recall`, `list`, `profile`, `forget`, `space` (including `preview`, `copy`, `link`, and `unlink`), and `help`. It refuses `import`, `export`, `migrate`, and `list-shards` without spawning a child process; run those with `om-memory-system memory` in a terminal.
- **`skills` tool**: supports `list`, `ideas`, `draft`, `evidence`, `propose`, `proposals`, `show`, `apply`, `reject`, `undo`, `archived`, `archive`, `archive-all`, `auto-archive`, `lock`, `unlock`, `restore`, `restore-all`, `delete`, `workflows`, `promote-workflow`, and `help` (default). It passes `--applied-by agent` on `apply`, pipes `content` via `--content-file -` on `propose`, refuses `record-past` and `delete-turns`, and uses a 180 s timeout for model/similarity modes (`ideas`, `draft`, `promote-workflow` with `useModel`, and `auto-archive` when not grouped by `name`) and 60 s otherwise.

The `omms-memory` skill instructs the agent to call the `memory` tool when it is in the tool list (passing `directory` when needed), and to fall back to `om-memory-system memory` with `run_command` from the workspace folder when no `memory` tool is listed. A turn in which the agent saved a memorisation through either path is skipped by automatic capture (`memorisation-turn`).

## Status line

Antigravity plugins have no UI hook, so the OMMS indicator uses the `agy` CLI `statusLine` setting in `~/.gemini/antigravity-cli/settings.json`.

When `~/.gemini/antigravity-cli/settings.json` exists and has no `statusLine` key, `npx om-memory-system@latest setup` adds a `statusLine` block with `"stack_with_default": true`, so OMMS draws one row directly below the built-in `agy` status bar:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node \"<home>/.omms/bin/omms-launch.mjs\" antigravity-statusline",
    "stack_with_default": true
  }
}
```

The command probes `/api/health` within 1 second (it never starts the web app), reads a disk-cached npm update check (`~/.omms/antigravity-statusline-update.json`), and always exits with code `0`:

| Label                 | Colour | Meaning                                                                       |
| --------------------- | ------ | ----------------------------------------------------------------------------- |
| `omms: ✔`             | Green  | The OMMS web app answers and capture is ready (or turned off on purpose).     |
| `omms: ✔ capture off` | Yellow | The web app runs, but Antigravity capture needs the external API.             |
| `omms: ✘ web app off` | Red    | No OMMS web app answers on the configured port, or `webServerEnabled` is off. |

When npm has a newer stable release, it appends a dim ` · <version> available` suffix. Set `NO_COLOR=1` for plain text, or `OMMS_DISABLE_UPDATE_CHECK=1` to skip the npm check.

If you already have your own custom `statusLine` script, `setup` leaves `settings.json` unchanged. Include OMMS in your script by appending the command output:

```bash
node "$HOME/.omms/bin/omms-launch.mjs" antigravity-statusline
```

Or run `om-memory-system antigravity-statusline` when OMMS is installed globally on `PATH`. If `~/.gemini/antigravity-cli/settings.json` does not exist yet, start `agy` once and run `setup` again.

## Troubleshooting

The hook writes one `Antigravity hook` line to `~/.omms/omms.log` for each run, with the event, a code and sizes. It never holds prompt or reply text. The codes are the same as for the [Claude Code hook](claude-code-adapter.md#troubleshooting).

- **No memories are added.** Run `npx om-memory-system@latest doctor`. Check the **Antigravity version** and **Antigravity plugin** rows.
- **No memories are captured.** Look for `Antigravity capture is off` in the log. It names the missing external API settings.
- **Captures fail.** Read the `Capture attempt` lines. On the Settings page, set the **Host** filter in **Capture diagnostics** to **Antigravity**.
- **The hooks do not run.** Type `/hooks` in `agy` to see the loaded hooks. Check that `node --version` works in the shell that starts Antigravity.

## Updates

`agy` updates Marketplace plugins only. A plugin installed from GitHub is a git clone that nothing updates. So the `SessionStart` hook updates it.

1. The hook reads the plugin version from `.antigravity-plugin/plugin.json` in the plugin folder (`PLUGIN_ROOT`).
2. It compares the version with npm `latest`.
3. When the plugin is older, it starts `agy plugin install https://github.com/cmdaltctr/omms/tree/stable` in the background.

The `stable` branch moves only after a release is approved on npm. The hook waits at most 6 seconds for the version check and never waits for the reinstall. A failed check never changes the `{}` answer. The reinstall needs `agy` on the `PATH`. The new copy loads in the next conversation.

OMMS starts at most one update for the same release in 30 minutes. It keeps that time in `~/.omms/antigravity-plugin-update.json`. Each start writes one `Antigravity plugin self-update` line to `~/.omms/omms.log`. Set `OMMS_DISABLE_UPDATE_CHECK=1` to turn the check off. To update by hand, run the install command again:

```bash
agy plugin install https://github.com/cmdaltctr/omms/tree/stable
```

The hook commands pass `--at-least-own-version`, so they run the newest OMMS copy on the machine. See [How OMMS updates](../start/updates.md).

## Uninstall and rollback

1. Run `agy plugin uninstall omms`.
2. Memories captured with host `antigravity` stay in the store. The other hosts can still retrieve them.

## Limitations

- Inline visible recall summaries (`metadata.user_markdown`) are plain Markdown and cannot be folded or unfolded interactively in the `agy` CLI.
- Compaction restore triggers only when Antigravity writes a `CHECKPOINT` step; resuming a conversation with `agy -c` without compaction writes no `CHECKPOINT`.
- Automatic capture, profile learning, preference learning, and model-backed `skills` modes (`ideas`, `draft`, `promote-workflow` with `useModel`) require the external API.
- User preferences are delivered through `PreInvocation` `systemMessage` context steps rather than the system prompt; Experiments 29 to 31 did not cover this context channel, and confirmed rules are not yet scoped by language or tool.
- Some conversations have no transcript file. History import skips them and counts them.
- The hook uses only the configured `webServerPort`, the same limit as the Claude Code hook.
- The App and the IDE share the plugin folder, but their hooks and MCP wiring are untested (`agy` CLI is the tested surface).

## Tested hook payloads

Tested with `agy` 1.5.19 on macOS (the live check also ran on 1.5.20, see [TDR-095](../tdr/095-antigravity-live-check-findings.md)), in print mode (`agy -p`) and in a resumed conversation (`agy -c -p`), through a plugin installed with `agy plugin install <folder>`. Paths below are shortened: `<app>` is `~/.gemini/antigravity-cli` and `<id>` is the conversation id.

Every hook got these fields:

| Field                   | Value seen                                                                |
| ----------------------- | ------------------------------------------------------------------------- |
| `hookEventName`         | `SessionStart`, `PreInvocation`, `PreToolUse`, `PostInvocation` or `Stop` |
| `conversationId`        | a UUID                                                                    |
| `workspacePaths`        | `["/work/app"]`                                                           |
| `cwd`                   | `/work/app` (the workspace, not the plugin folder)                        |
| `transcriptPath`        | `<app>/brain/<id>/.system_generated/logs/transcript_full.jsonl`           |
| `artifactDirectoryPath` | `<app>/brain/<id>`                                                        |
| `modelName`             | for example `gemini-4-hydrogen-high`                                      |
| `lastUserInput`         | the prompt text, also on `SessionStart` and `Stop`                        |

The hook process runs with its working folder set to the installed plugin folder (`~/.gemini/config/plugins/<name>`). The `cwd` field holds the workspace.

Per event:

- `SessionStart`: common fields only. It fired once for the new conversation and did not fire again when the conversation was resumed with `-c`.
- `PreInvocation` and `PostInvocation`: add `invocationNum` and `initialNumSteps`. One turn with two tool calls gave three model calls: `invocationNum` 0, 1 and 2 with `initialNumSteps` 1, 3 and 5. The next turn started again at `invocationNum` 0 with the same `lastUserInput` on every call of that turn.
- `PreToolUse` (matched on `invoke_subagent`): adds `toolCall` (`name: "invoke_subagent"`, `args.Prompt`).
- `Stop`: adds `executionNum` (0), `terminationReason` (`NO_TOOL_CALL` for a normal end), `error` (empty), `continuationActive` (`false`) and `fullyIdle` (`true`).

## Transcript files

The logs folder holds two files with the same steps:

- `transcript_full.jsonl`: the file hooks name. Tool call inputs are JSON values.
- `transcript.jsonl`: tool call inputs are JSON-encoded strings (`"\"ls -la\""`) and long fields can be cut.

OMMS reads `transcript_full.jsonl` and falls back to `transcript.jsonl`. The user text of a `USER_INPUT` step is `<USER_REQUEST>...</USER_REQUEST>` followed by an `<ADDITIONAL_METADATA>` block (local time, workspace). Only the text inside `<USER_REQUEST>` is user text. Step types seen: `USER_INPUT`, `PLANNER_RESPONSE`, `GENERIC` (tool output), `SYSTEM_MESSAGE`, `ERROR_MESSAGE` and `CHECKPOINT`.

`agy -p` writes no line to `<app>/history.jsonl`. Interactive runs write lines with `workspace`, and some lines also hold `conversationId`.

## Antigravity App

The App conversation on the test machine has both transcript files under `~/.gemini/antigravity/brain/<id>/`. OMMS is tested with the `agy` CLI only. The App and the IDE read the same plugin folder, but their hooks are not tested.
