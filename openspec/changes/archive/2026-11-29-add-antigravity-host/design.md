# Design: Add Google Antigravity as the fourth host

## Context

See proposal.md for the reason. Facts this design rests on:

- **Antigravity has three surfaces**: the App, the CLI (`agy`) and the IDE. All three read plugins from `~/.gemini/config/plugins/<name>/` and hooks from `~/.gemini/config/hooks.json`, `<workspace>/.agents/hooks.json` or a plugin's `hooks.json`. Each surface keeps its own data folder: `~/.gemini/antigravity`, `~/.gemini/antigravity-cli` and `~/.gemini/antigravity-ide` (the "app data folder" below).
- **Hook events**: `SessionStart`, `PreInvocation`, `PostInvocation`, `PreToolUse`, `PostToolUse`, `Stop`. A hook is a shell command. It gets JSON on stdin and writes JSON to stdout. A non-zero exit is logged and ignored (fail open). The default timeout is 30 s. The working folder is the plugin root.
- **Every hook payload** holds `conversationId`, `workspacePaths`, `transcriptPath`, `artifactDirectoryPath`, `modelName` and `lastUserInput`. `SessionStart`, `PreInvocation` and `PostInvocation` can answer `{"injectSteps": [{"systemMessage": {"systemMessage": "..."}}]}`. Injected steps stay in the conversation. `Stop` adds `executionNum`, `terminationReason` (for example `NO_TOOL_CALL`), `continuationActive` and `fullyIdle`. Real payloads (task 1.1, agy 1.5.19) also carry `cwd` and `hookEventName`. `SessionStart` carries `lastUserInput` in print mode. `invocationNum` starts again at 0 on each user turn, and `SessionStart` does not fire again when a conversation is resumed.
- **Transcript**: `<app data folder>/brain/<conversationId>/.system_generated/logs/transcript_full.jsonl`, the file hooks name in `transcriptPath` (agy 1.5.19). The same folder holds `transcript.jsonl` with the same steps, but there tool call inputs are JSON-encoded strings and long fields can be cut. Readers use `transcript_full.jsonl` and fall back to `transcript.jsonl`. One JSON object per step with `step_index`, `source`, `type`, `status`, `created_at` and `content`. Types seen on this machine: `USER_INPUT` (source `USER_EXPLICIT`, text wrapped in `<USER_REQUEST>` and followed by an `<ADDITIONAL_METADATA>` block that is not user text), `PLANNER_RESPONSE` (`content`, `thinking`, `tool_calls[{name,args}]`, `model`, token counts), `SYSTEM_MESSAGE`, `GENERIC` (tool output) and `CHECKPOINT`. Long fields carry `truncated_fields`.
- **No SDK is needed.** The Antigravity Python SDK (`google-antigravity/antigravity-sdk-python`) builds new agents on the Antigravity runtime. It does not extend the user's own sessions. Plugins, hooks and transcript files are enough, the same as for Claude Code.
- **The workspace folder is not in the transcript.** Hooks give it as `workspacePaths`. For history, the CLI's `history.jsonl` has a `workspace` on every line but a `conversationId` on only some (13 of 22 lines on this machine), and `agy -p` writes no line. App conversations keep their main record in `<app data folder>/conversations/<id>.db`; the App conversation on this machine now also has both transcript files. 3 of 11 CLI brain folders have no transcript.

The Claude Code adapter is the model for this change: a thin hook client, the web app does the work, and capture uses the external API only.

## Goals / Non-Goals

**Goals:**

- Per-prompt recall, live capture, profile learning, history import, automatic backfill, `setup`, `doctor` and a web host card for Antigravity, at parity with Claude Code.
- One plugin install covers the App, the CLI and the IDE.
- Keep all host facts in the registry (ADR-050), so shared code gains no host-name branches.

**Non-Goals:**

- No native `memory` tool. The agent uses the `omms-memory` skill and runs `om-memory-system memory` through `run_command`. An MCP server can follow in its own change.
- No status line, no fold rows, no subagent memory. Antigravity has no UI extension point or subagent-start hook for them.
- No reading of the App's `conversations/*.db` protobuf store.
- No Antigravity session model for capture or import.

## Decisions

### 1. Hook client plus web app, the Claude Code pattern

`om-memory-system antigravity-hook <event>` reads stdin, sends one request to the web app and prints one JSON answer. It loads no store and no embedding model. It starts the web app on demand, with the same code the Claude Code hook uses.

The start-on-demand code, the stdin reader, the context limit and the retrieval tag are not Claude specific. Move them from `src/adapters/claude-code/hook-client.ts` into a host-neutral module under `src/core/` (for example `src/core/hook-client-base.ts`). Both adapters import it. An adapter must not import another adapter.

The web app gets `/api/antigravity/retrieve`, `/api/antigravity/capture` and `/api/antigravity/notices`. The request checks and the capture queue are shared with the Claude routes. Only the transcript reader and the path rule differ.

_Alternative_: a long-lived Antigravity process that keeps the store open. Rejected: hooks are short shell commands, and the web app already owns the store.

### 2. Recall on `PreInvocation`, once per user turn

`PreInvocation` fires before every model call, also after each tool call. The web app injects memories only when `lastUserInput` differs from the last one it answered for that `conversationId`. It keeps that value in memory with a bounded map (newest 500 conversations). After a web app restart the map is empty. The hook then also sends `transcriptPath`, and the web app reads the transcript (after the capture path rule) to tell whether this is the first user turn and whether the setup line was already injected. So a restart repeats at most the memory search of one turn, never the opening section or the setup line.

The answer is one `systemMessage` step, wrapped in the retrieval tag, cut to the context limit. On the first user turn of a conversation, the opening section is added when `openingContext` is on.

`SessionStart` returns no memories. It starts the web app, whose own timer runs the daily maintenance, and starts the backfill and the capture retry pass, the same as Claude Code with source `startup`. It never sees the prompt, so it cannot search for it.

_Alternative_: use `invocationNum == 0`. Rejected: the docs do not say whether it resets for each user turn.

### 3. Capture on `Stop` when the agent is idle

`Stop` sends `conversationId`, `transcriptPath` and `workspacePaths[0]` to `/api/antigravity/capture` only when `fullyIdle` is `true`. The web app reads the transcript entries after the last `step_index` it captured for that conversation. It builds one work unit per `USER_INPUT` step: the user text without the `<USER_REQUEST>` wrapper, the `PLANNER_RESPONSE` text, and bounded tool call names and inputs. `GENERIC` tool output, `SYSTEM_MESSAGE`, `CHECKPOINT` and `thinking` are not capture input. Source entry ids are `<conversationId>:<step_index>`.

The capture endpoint accepts a transcript path only when, after symlinks are resolved, it is `<app data folder>/brain/<conversationId>/.system_generated/logs/transcript_full.jsonl` or `transcript.jsonl` for one of the three app data folders, with the conversation id from the same request.

### 4. External API only

`HOST_INFO.antigravity` sets `sessionModel: false`, `sessionCommands: false`, `backfillModelKey: null`. `LIVE_MODELS.antigravity` picks the external API. The hook cannot call the Antigravity model, the same limit as Claude Code.

### 5. One history reader for three app data folders

`HOST_IMPORTERS.antigravity` uses `--root` with default `~/.gemini`. The reader lists `<app data folder>/brain/*/.system_generated/logs/transcript_full.jsonl` under the root for the three app data folders (`antigravity`, `antigravity-cli`, `antigravity-ide`), and falls back to `transcript.jsonl`. The same three-name list serves the capture path rule. A conversation without a transcript is skipped and counted as "no transcript".

The project folder is found in this order:

1. The workspace that a live hook recorded for that conversation id. The web app keeps this map in `import-ledger.db`.
2. The `workspace` in `<app data folder>/history.jsonl` for that conversation id.
3. Otherwise the conversation shows under "sessions that need a folder" and uses the existing directory maps.

_Alternative_: guess the folder from the `Cwd` argument of `run_command` calls. Rejected for now: a run can `cd` anywhere, and a wrong guess saves memories to the wrong project.

### 6. Plugin layout and install from GitHub

The repository root gets `.antigravity-plugin/plugin.json` and a root `hooks.json`. Antigravity reads a manifest from `.antigravity-plugin/`, so it does not clash with `.claude-plugin/`, but it reads components (`hooks.json`, `skills/`) only from the plugin root. Antigravity finds the existing `skills/omms-memory` and `skills/omms-remember` in the default `skills/` folder, so the manifest needs no `skills` field. The hook commands run `node bin/omms-launch.mjs --at-least-own-version antigravity-hook <event>`, relative to the plugin root. `setup` runs `agy plugin install https://github.com/cmdaltctr/omms/tree/stable`. A plain repository URL installs the default branch `main`, which holds unreleased code. The `/tree/stable` form installs the `stable` branch, the release channel the Claude Code marketplace uses (tested with agy 1.5.19).

`agy` updates Marketplace plugins only. A plugin installed from GitHub is a git clone that nothing updates. So the `SessionStart` hook compares the plugin version with npm `latest` and, when it is older, reinstalls from `stable` in the background, the same as the Claude Code plugin self-update (`src/adapters/claude-code/plugin-self-update.ts`). release-please sets the version in the manifest, the same as in `.claude-plugin/plugin.json`.

`agy plugin validate --strict` cannot pass in this multi-tool repository: it always warns that the root `AGENTS.md` and the Claude Code `hooks/hooks.json` are never loaded. The check runs `agy plugin validate --json` and fails on any error, or on any warning for another file, as the Antigravity docs advise for multi-tool repositories. It runs in CI when `agy` is on the runner, and in `ci:local` when it is installed.

`doctor` sets the Antigravity CLI minimum at 1.3.2. That release added the `.antigravity-plugin/` manifest folder, which this layout needs. Task 1.1 confirmed `transcriptPath` and `lastUserInput` on agy 1.5.19, the only version on this machine. Version 1.3.2 itself was not tested.

### 8. First-run notice and setup messages

Antigravity hooks can add text only to the model's context, or show it as an error block. Neither suits the first-run notice. `setup` prints it, and the `/memory/antigravity` view shows it until the user dismisses it. The one-time "capture needs the external API" line is different: it goes in as a system message that asks the agent to tell the user, because the user must act on it inside the conversation.

### 7. Web app

`antigravity` is added to `HOSTS` after `claude-code`, so the overview reads Pi, OpenCode, Claude Code, Antigravity, Shared. On a phone the five cards stay in the two-column grid (three rows, the last row with one card). The avatar is a plain stand-in mark. OMMS does not ship Google's logo.

## Risks / Trade-offs

- [Antigravity is new and its hook payload and transcript format may change] → The reader ignores unknown step types and logs one metadata record per unreadable line. `docs/hosts/antigravity-adapter.md` records the tested `agy` version. A format test uses a scrubbed fixture.
- [Some conversations have no transcript file (3 of 11 CLI folders here; older App conversations)] → History import reports them as skipped with a count. Live capture still works, because the hook payload names the transcript path that Antigravity writes for the live session.
- [Five hooks a turn on long tool loops] → `PreInvocation` answers from the in-memory map with no store work when the prompt is unchanged. Its timeout is 10 s.
- [A plugin install from GitHub follows the default branch] → The hook command passes `--at-least-own-version`, the same guard the Claude Code plugin uses.
- [Moving the hook base out of the Claude adapter touches working code] → Move it unchanged first, with the existing Claude hook tests green, before any Antigravity code uses it.

## Migration Plan

New host only. No data migration. Users without Antigravity see one more card that reads "not set up". Rollback: `agy plugin uninstall omms`. Saved memories stay.

## Open Questions

- The exact `agy` version that writes `transcript.jsonl` for App conversations. It changes only the docs line about which history imports.
- The change is tested with the `agy` CLI only, the surface the user needs. The App and the IDE read the same plugin folder, but nobody checked that their hooks run. A later change can test them.
