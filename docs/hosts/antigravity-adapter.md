# Antigravity adapter

OMMS works inside Google Antigravity through one plugin. OMMS is tested with the `agy` CLI only. The App and the IDE are not tested. The plugin adds memories that match each prompt, captures each finished turn into the shared store, and gives the agent the `omms-memory` and `omms-remember` skills. See [ADR-055](../adr/055-antigravity-host-through-plugin-hooks-and-web-app.md) for the decision.

Antigravity follows the Claude Code pattern. The hooks are short commands that send each event to the OMMS web app, and the web app does the memory work. Capture and profile learning use the external API only, because hooks cannot call the Antigravity model. There is no host model setting and no session model path.

## Before you start

You need:

- Antigravity with the `agy` CLI 1.3.2 or later. Tested with 1.5.19 and 1.5.20.
- Node.js 22.14 or later. The hooks run `node`.
- For capture and profile learning: the external API (`memoryModel`, `memoryApiUrl`, `memoryApiKey`). Recall and the `memory` command work without it.

## Installation

Run setup. It finds `agy`, shows the plan and asks once:

```bash
npx om-memory-system@latest setup
```

Or install the plugin yourself:

```bash
agy plugin install https://github.com/cmdaltctr/omms/tree/stable
```

1. Run `agy plugin list --json`. Check that `omms` shows with `"source": "antigravity"` and the skills `omms-memory` and `omms-remember`.
2. Start a new Antigravity conversation.

The install goes to `~/.gemini/config/plugins/omms/`. OMMS is tested with the `agy` CLI. The App and the IDE read the same folder, but their hooks are not tested.

`agy plugin import claude` can also bring in the OMMS Claude Code plugin. That copy lists `"source": "claude-code"` and runs the Claude Code hooks, which Antigravity does not send. `doctor` reports it as not set up. Install with the command above to replace it. After the install, `agy plugin list` can still show the old `source` label. `setup` and `doctor` ignore the label and check that the plugin folder holds `.antigravity-plugin/plugin.json`.

### Testing a local checkout

1. Run `bun run build` in the checkout.
2. Run `agy plugin install <checkout folder>`.
3. Run `node scripts/validate-antigravity-plugin.mjs` to check the manifest. When `agy` is not installed, it validates `.antigravity-plugin/plugin.json` and `hooks.json` structurally. `bun run ci:local` and GitHub CI run the same check.

## Configuration

The hook command reads the global config only (`~/.config/omms/omms.jsonc`). It uses `webServerEnabled`, `webServerHost`, `webServerPort` and the Basic Auth settings to find the web app. It reads the API token the same way the web app creates it.

Capture needs the external API. When it is missing, the web app skips capture and adds one system message per conversation that asks the agent to tell you. The Settings page shows the same status in the **Antigravity** card under **Models**.

## How it works

### Hooks

The plugin's `hooks.json` holds three hooks. Each runs `node ./bin/omms-launch.mjs --at-least-own-version antigravity-hook <event>` from the plugin folder.

| Antigravity event | Hook event       | Timeout | What it does                                                                                                                           |
| ----------------- | ---------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `SessionStart`    | `session-start`  | 20 s    | Starts the web app when none runs. Runs the backfill and the retry pass. Starts the [plugin update](#updates) check. Adds no memories. |
| `PreInvocation`   | `pre-invocation` | 10 s    | Adds the memories that match the prompt, once per user turn.                                                                           |
| `Stop`            | `stop`           | 60 s    | Sends the transcript path for capture when the agent is fully idle.                                                                    |

Every hook prints one JSON object and exits with code 0, also when the web app is down. On a failure it prints `{}`, and Antigravity goes on without memories. All three hooks (`SessionStart` 20 s, `PreInvocation` 10 s, `Stop` 60 s) stay synchronous within their declared timeout budgets, and `Stop` immediately receives `202` while capture work runs asynchronously in the web server's bounded queue.

### Web app routes

| Route                                   | Use                                                             |
| --------------------------------------- | --------------------------------------------------------------- |
| `POST /api/antigravity/retrieve`        | `session-start` and `pre-invocation`                            |
| `POST /api/antigravity/capture`         | `stop`. Queues the work and answers `202` at once.              |
| `GET /api/antigravity/notices`          | The first-run notice lines for `/memory/antigravity`, or `null` |
| `POST /api/antigravity/notices/dismiss` | Marks the first-run notice as dismissed                         |

Every route is governed by the web server's route security policy: `/api/` routes enforce bearer/header API-token or browser-session authentication and reject unexpected cross-origin state-changing requests (`POST` / `PUT` / `DELETE`), with loopback binding enforced unless `webServerApiToken` or Basic Auth is set.

### Recall

`PreInvocation` fires before every model call, also after each tool call. The web app searches memory only when `lastUserInput` differs from the last prompt it answered for that conversation. It keeps that state in memory for the newest 500 conversations. Other calls in the same turn get `{}`.

The answer is one system message with the shared retrieval section in the retrieval tag, cut to 9,500 characters. Text inside `<private>` tags is removed from the query. Injected system messages stay in the conversation.

On the first prompt of a conversation, when `openingContext` is on, the message also holds the opening section for `openingContextQuery`. After a web app restart the web app no longer knows which conversations it has seen. `PreInvocation` also sends `transcript_path`. The web app checks it with the same path rule as the capture route, and never reads a path that fails the rule. It then reads the transcript: a conversation with one `USER_INPUT` step is on its first prompt. A path that fails the rule, a missing file and an unreadable file also count as a first prompt. The same transcript tells the web app whether an earlier system message already held the capture setup line, so the line is not repeated.

### Capture

`Stop` sends a capture request only when `fullyIdle` is `true`. The web app reads the transcript steps after the last step it captured for that conversation, and builds one work unit for each user prompt:

- The user text inside `<USER_REQUEST>`. The `<ADDITIONAL_METADATA>` block is left out.
- The agent's reply text.
- Tool call names with bounded inputs.

Tool output, system messages, error messages, checkpoints and model thinking are not capture input. Each unit runs through the shared capture pipeline with host `antigravity` and source type `live-capture`. Source entry ids are `<conversationId>:<step_index>`. A retryable failure goes into the capture retry queue. The user text also goes to profile learning.

Each capture records the workspace folder for the conversation in `import-ledger.db`, so the history import can file that conversation later.

The capture route accepts a transcript path only when, after symlinks are resolved, it is `~/.gemini/<app data folder>/brain/<conversationId>/.system_generated/logs/transcript_full.jsonl` or `transcript.jsonl`. The app data folder is `antigravity`, `antigravity-cli` or `antigravity-ide`, and the conversation id must match the request. Any other path gets `400` and the file is not read.

### First-run notice

Antigravity hooks can add text only to the model's context, or show it as an error block. So the first-run notice never goes into the conversation. `setup` prints it, and `/memory/antigravity` shows it until you select **Dismiss**.

## The memory skill and the `memory` command

Antigravity has no `memory` tool for OMMS. The `omms-memory` skill tells the agent to run `om-memory-system memory` with the `run_command` tool from the workspace folder. Each command prints one JSON document. Memories it saves carry host `antigravity`: `agy` sets `ANTIGRAVITY_CONVERSATION_ID` for the commands its agent runs. A turn in which the agent saved a memorisation this way is not captured again as an ordinary memory.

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

- No recall rows inside the conversation panel. Antigravity has no plugin UI extension point for them (the footer indicator uses the `agy` CLI `statusLine` setting).
- No subagent memory. Antigravity has no hook when a subagent starts.
- No compaction restore. OMMS adds nothing when Antigravity compacts a conversation, so `compaction.enabled` has no effect on Antigravity.
- No native `memory` tool. The agent uses the skill and the command.
- Some conversations have no transcript file. History import skips them and counts them.
- The hook uses only the configured `webServerPort`, the same limit as the Claude Code hook.

## Tested hook payloads

Tested with `agy` 1.5.19 on macOS (the live check also ran on 1.5.20, see [TDR-095](../tdr/095-antigravity-live-check-findings.md)), in print mode (`agy -p`) and in a resumed conversation (`agy -c -p`), through a plugin installed with `agy plugin install <folder>`. Paths below are shortened: `<app>` is `~/.gemini/antigravity-cli` and `<id>` is the conversation id.

Every hook got these fields:

| Field                   | Value seen                                                      |
| ----------------------- | --------------------------------------------------------------- |
| `hookEventName`         | `SessionStart`, `PreInvocation`, `PostInvocation` or `Stop`     |
| `conversationId`        | a UUID                                                          |
| `workspacePaths`        | `["/work/app"]`                                                 |
| `cwd`                   | `/work/app` (the workspace, not the plugin folder)              |
| `transcriptPath`        | `<app>/brain/<id>/.system_generated/logs/transcript_full.jsonl` |
| `artifactDirectoryPath` | `<app>/brain/<id>`                                              |
| `modelName`             | for example `gemini-4-hydrogen-high`                            |
| `lastUserInput`         | the prompt text, also on `SessionStart` and `Stop`              |

The hook process runs with its working folder set to the installed plugin folder (`~/.gemini/config/plugins/<name>`). The `cwd` field holds the workspace.

Per event:

- `SessionStart`: common fields only. It fired once for the new conversation and did not fire again when the conversation was resumed with `-c`.
- `PreInvocation` and `PostInvocation`: add `invocationNum` and `initialNumSteps`. One turn with two tool calls gave three model calls: `invocationNum` 0, 1 and 2 with `initialNumSteps` 1, 3 and 5. The next turn started again at `invocationNum` 0 with the same `lastUserInput` on every call of that turn.
- `Stop`: adds `executionNum` (0), `terminationReason` (`NO_TOOL_CALL` for a normal end), `error` (empty), `continuationActive` (`false`) and `fullyIdle` (`true`).

## Transcript files

The logs folder holds two files with the same steps:

- `transcript_full.jsonl`: the file hooks name. Tool call inputs are JSON values.
- `transcript.jsonl`: tool call inputs are JSON-encoded strings (`"\"ls -la\""`) and long fields can be cut.

OMMS reads `transcript_full.jsonl` and falls back to `transcript.jsonl`. The user text of a `USER_INPUT` step is `<USER_REQUEST>...</USER_REQUEST>` followed by an `<ADDITIONAL_METADATA>` block (local time, workspace). Only the text inside `<USER_REQUEST>` is user text. Step types seen: `USER_INPUT`, `PLANNER_RESPONSE`, `GENERIC` (tool output), `SYSTEM_MESSAGE`, `ERROR_MESSAGE` and `CHECKPOINT`.

`agy -p` writes no line to `<app>/history.jsonl`. Interactive runs write lines with `workspace`, and some lines also hold `conversationId`.

## Antigravity App

The App conversation on the test machine has both transcript files under `~/.gemini/antigravity/brain/<id>/`. OMMS is tested with the `agy` CLI only. The App and the IDE read the same plugin folder, but their hooks are not tested.
