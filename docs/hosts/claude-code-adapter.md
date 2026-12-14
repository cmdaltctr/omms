# Claude Code Adapter

OMMS includes a Claude Code plugin. It uses the same shared memory engine as
the OpenCode plugin, the Pi extension and the Antigravity plugin. All four hosts read and write one
store for each project. So Claude Code can find memories that OpenCode, Pi or Antigravity
captured, and the other hosts can find memories that Claude Code captured.

The plugin is a set of shell hooks, one skill, and one small module. Each hook
runs the launcher in the plugin, which runs the
`om-memory-system claude-hook <event>` command. The command sends the event to
the OMMS web app, and the web app does the memory work. The module draws the
status line and the recall rows, and gives Claude a `memory` and a `skills` tool. The plugin
has no MCP server, and it never changes `CLAUDE.md`.

The plugin is tested against Claude Code **2.1.296**. The transcript reader
targets **2.1.284**. See [Transcript format](#transcript-format).

## Before you start

You need:

- Claude Code 2.1.295 or later. The plugin module needs it for the status line, the `memory` and `skills` tools and the recall rows.
- Node.js 22.14 or later. The hooks run through `node`.
- An external API for capture. See [The external API is required](#the-external-api-is-required).

A global install of `om-memory-system` is optional. The hooks do not need it.

### How the hooks find OMMS

Each hook runs this command:

```text
node "${CLAUDE_PLUGIN_ROOT}/bin/omms-launch.mjs" --at-least-own-version claude-hook <event>
```

The launcher uses only Node.js built-in modules. It picks the newest valid OMMS copy among three:

1. The copy named in `~/.omms/runtime.json`.
2. The global install beside the running Node.js. For Homebrew Node, this includes the install under the Homebrew prefix.
3. The copy that holds the launcher, when it has `dist/`.

It runs that copy only when the copy has the same version as the plugin, or a newer one. When no copy is new enough, it runs `npx --yes om-memory-system@<plugin version>`. The first run of `npx` downloads the package and needs network access. On a cold npm cache this took 48 seconds in a test, which is longer than the 20 second `SessionStart` limit. That first hook then returns nothing. A later run uses the npm cache and takes about one second. `npx` runs from the temporary folder, so a project named `om-memory-system` in the current folder cannot replace the npm package. The copy that runs writes itself to the record.

When Node.js is missing, or `npx` fails or runs out of time, the hook returns nothing. Claude Code then continues with no added context, and no capture occurs.

## Installation

The plugin files are in the repository root:

| File                              | Content                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------ |
| `.claude-plugin/plugin.json`      | The plugin manifest. The plugin name is `omms`.                                                  |
| `.claude-plugin/marketplace.json` | A marketplace named `omms` that lists the plugin.                                                |
| `hooks/hooks.json`                | The `SessionStart`, `UserPromptSubmit`, `SubagentStart`, and `Stop` hooks, and the module entry. |
| `hooks/omms.jsx`                  | The module entry. It loads the four module parts below.                                          |
| `hooks/omms-status.jsx`           | The status label. See [Status line](#status-line).                                               |
| `hooks/omms-memory-tool.jsx`      | The `memory` tool. See [Memory tool and recall rows](#memory-tool-and-recall-rows).              |
| `hooks/omms-skills-tool.jsx`      | The `skills` tool. See [Memory tool and recall rows](#memory-tool-and-recall-rows).              |
| `hooks/omms-recall.jsx`           | The recall rows, with their parser `hooks/omms-recall-parse.js`.                                 |
| `skills/omms-memory/SKILL.md`     | The `omms-memory` skill. It tells the agent when to search and save memory.                      |

The same skill file serves Pi and OpenCode. In Claude Code, start it by name
with `/omms:omms-memory`. See [Using memory: The omms-memory skill](../start/using-memory.md#the-omms-memory-skill).

The plugin also ships the `omms-remember` skill (`skills/omms-remember/SKILL.md`).
Start it with `/omms:omms-remember`. It saves a short snapshot of the session
with the `memorise` mode of the `memory` tool and reports the `ms-` ID. A new
session fetches it with `recall`. See
[Using memory: The omms-remember skill](../start/using-memory.md#the-omms-remember-skill).
The plugin manifest, the marketplace file, and the hooks file are not in the
npm package. Install the plugin from the repository.

The marketplace installs from the GitHub `stable` branch. That branch holds
the release commit named by npm `latest`, so Claude Code receives only versions
approved on npm. `bun run release:approve` moves it as part of the approval.

When a session starts, OMMS compares the plugin's version with npm `latest`. If
the plugin is older, OMMS runs `claude plugin marketplace update omms` and
`claude plugin update omms@omms` in the background. The new version loads in the
next session, or after `/reload-plugins`. OMMS starts this at most once every 30
minutes for the same release and writes one `Claude plugin self-update` line to
the log. Set `OMMS_DISABLE_UPDATE_CHECK=1` to turn it off. Claude Code's own
marketplace auto-update still works, but it runs at its own time.

The plugin source uses an explicit HTTPS Git URL. This avoids Claude's SSH
selection for the GitHub shorthand source, so a public install needs no SSH
keys or saved GitHub host key. Custom Git URL rewrites and organisation network
policies can still change or block the connection.

1. Open Claude Code.
2. Add the OMMS marketplace:

   ```text
   /plugin marketplace add https://github.com/cmdaltctr/omms.git
   ```

3. Install the plugin:

   ```text
   /plugin install omms@omms
   ```

4. Start a new Claude Code session. `/reload-plugins` loads the hooks, but the `memory` tool shows only in a new session (see [Memory tool and recall rows](#memory-tool-and-recall-rows)).

The same steps work from a terminal:

```bash
claude plugin marketplace add https://github.com/cmdaltctr/omms.git
claude plugin install omms@omms
```

`npx om-memory-system@latest setup` runs the same two commands for you, and sets
up every other host on the computer in the same run. See [CLI: setup](../features/cli.md#setup).
Run `npx om-memory-system@latest doctor` afterwards to check the result. See
[CLI: doctor](../features/cli.md#doctor).

### Testing a local checkout

Load local plugin files with:

```bash
claude --plugin-dir /absolute/path/to/omms
```

Adding a local checkout as a marketplace still installs from GitHub `stable`.
Use `--plugin-dir` to test edits in the checkout.

### Hooks by hand

You can add the hooks without the plugin. Put this block in
`~/.claude/settings.json`. If the file already has a `hooks` object, merge the
four events into it.

This block runs the `om-memory-system` command from `PATH`. It needs a global
install. The command hands off to the newest recorded copy, so it stays current.
It has no `npx` fallback. A plugin install gives the launcher behaviour above.

```json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "om-memory-system claude-hook session-start",
            "timeout": 20
          }
        ]
      }
    ],
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "om-memory-system claude-hook user-prompt-submit",
            "timeout": 10
          }
        ]
      }
    ],
    "SubagentStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "om-memory-system claude-hook subagent-start",
            "timeout": 10
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "om-memory-system claude-hook stop",
            "timeout": 60
          }
        ]
      }
    ]
  }
}
```

A hand edit does not install the `omms-memory` skill. To give Claude the same
guidance, copy `skills/omms-memory/` to `~/.claude/skills/omms-memory/`. The
folder is in the repository, and in the npm package from this release.

## Configuration

The hooks and the web app read the same configuration files as the other
hosts. See [Configuration](../start/configuration.md).

- The hook command reads the global config only (`~/.config/omms/omms.jsonc`). It uses `webServerEnabled`, `webServerHost`, `webServerPort`, and the Basic Auth settings to find the web app.
- The hook uses only the configured `webServerPort`. In rare cases the web app cannot take that port and moves to a nearby one, up to the port plus 10. The hook does not look there. It gets no memories and exits with code 0, until the web app is back on the configured port.
- The web app reads the project config for the session's working directory before each request.
- Retrieval for a prompt uses `chatMessage.enabled` and `chatMessage.excludeCurrentSession`. `chatMessage.enabled` also turns the opening search and subagent memory search on or off.
- Standing user rules use `userPreferences` (on by default; a project config can set it to `false` and never `true`), `userPreferencesConfirmSessions`, `userPreferencesTokenBudget`, and `userPreferencesGuard`. Confirmed rules are injected even when `chatMessage.enabled` is `false`. See [User preferences](../features/user-preferences.md).
- The opening search on the first prompt uses `openingContext` and `openingContextQuery`. Subagent memory and subagent user preferences use `subagentMemory`. See [Configuration: Memory injection](../start/configuration.md#memory-injection).
- Restore after compaction or resume uses `compaction.enabled` and `compaction.memoryLimit`.
- Recall rows use `visibleRecall`. See [Recall rows](#memory-tool-and-recall-rows).
- Capture uses `autoCaptureEnabled` and `autoCaptureMaxRetries`.
- Profile learning uses `userProfileAnalysisInterval`.

When `webServerEnabled` is `false`, the hooks do nothing.

### The external API is required

Claude Code capture, profile learning and preference learning use the external API only:
`memoryModel`, `memoryApiUrl`, and `memoryApiKey`. Set them on the Settings
page's **External API** card, or in the global config. See
[Configuration: Choosing the model](../start/configuration.md#choosing-the-model).

- There is no Claude Code host model setting. There is no `claudeProvider` or `claudeModel` key.
- There is no session model path. A hook cannot call the model of the Claude Code session.
- When the external API is not fully configured, Claude Code capture, profile learning and preference learning make no model call. The web app writes `Claude Code capture is off` to the log once per process, with the missing settings.
- Confirmed `<user-preferences>` injection, memory retrieval and the `memory` command work without the external API.

Use a `file://` key reference. The web app can run from the login item or
from OpenCode, and those processes may not have your shell's environment
variables. An `env://` key then does not resolve.

## How it works

### The web app does the work

A hook is a short process. It cannot keep the store and the embedding model
open. The OMMS web app does this work. See [Web UI](../web-ui/web-ui.md).

Each hook:

1. Reads the hook input from standard input. It stops reading after 2 seconds.
2. Checks `GET /api/health` on the configured web app address.
3. Starts the web app when no OMMS web app answers. See [Start on demand](#start-on-demand).
4. Sends one request to the web app with the `x-omms-token` header.
5. Prints the added context for Claude Code, if there is any.
6. Writes one metadata line to `~/.omms/omms.log`.
7. Exits with code 0.

The hook exits with code 0 on every failure. A broken or missing OMMS never
blocks Claude Code.

| Event              | `hooks.json` timeout | Start budget | Request budget | Mode |
| ------------------ | -------------------- | ------------ | -------------- | ---- |
| `SessionStart`     | 20 s                 | 15 s         | 3 s            | sync |
| `UserPromptSubmit` | 10 s                 | 5 s          | 3 s            | sync |
| `SubagentStart`    | 10 s                 | 5 s          | 3 s            | sync |
| `Stop`             | 60 s                 | 30 s         | 5 s            | sync |

All four hooks stay synchronous so single-shot headless runs (`claude -p`) wait for `Stop` before exiting; Claude Code kills `"async": true` hooks at teardown in `-p` mode. `POST /api/claude/capture` queues the turn onto the web app's background worker and answers `202` immediately, so a synchronous `Stop` finishes in roughly 200–250 ms while the web app is running and still exits with code 0 on every failure.

The hook reads the API token from `~/.omms/.auth-token`, the same file the web
app creates. When `webServerAuthPassword` is set, the hook also sends Basic
Auth.

### Start on demand

When no OMMS web app answers, the hook starts `om-memory-system web` as a
detached process. The hook follows the shared start rule that OpenCode and Pi
also use (`ensureWebApp`, see [Web UI](../web-ui/web-ui.md#starting-the-web-app)). It uses
the same runtime rule as the login item, and the web app uses the same port,
bind address, and token rules. The hook then checks the health route until the
web app answers or the start budget ends.

- The web app keeps running after the Claude Code session ends.
- When OpenCode, Pi, the login item, or `om-memory-system web` already serves the web app, the hook uses it and starts nothing.
- When two hooks, or a hook and another host, start the web app at the same time, the start lock (`~/.omms/web-start.lock`) lets one start it. The others wait for it.
- When a web app answers with a version older than the newest recorded copy, `SessionStart` asks it to step aside and starts the newest copy through the launcher. `UserPromptSubmit`, `SubagentStart` and `Stop` use any running web app, whatever its version.
- Set `webServerEnabled` to `false` in the global config to keep the web app off. The hook then starts nothing and logs `server-disabled`.
- The first `SessionStart` of the day can take some seconds. A prompt sent before the web app is ready gets no added context.

To avoid the start delay, install the login item with
`npx om-memory-system@latest web install`. See [CLI: Web app commands](../features/cli.md#web-app-commands).

### Messages the hook shows you

At `SessionStart` and `UserPromptSubmit` the hook can print lines that Claude
Code shows to you. The lines go in the `systemMessage` field of the hook's JSON
answer, so they never enter the model context. The subagent and stop hooks show
no line. There are four lines. The prompt hook shows only the profile line.

The first-run notice, the capture setup line and the profile line count as
shown only after the hook has written its answer. The hook then sends a second
short request, `POST /api/claude/notices`, and the web app records the lines. If
the first request times out, or the hook stops before that second request,
nothing is recorded and the line shows again at the next hook that shows lines.
An older hook that does not ask for the lines records nothing.

| Line                  | When you see it                                                                                                                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First-run notice      | Once per computer. It lists what OMMS does on its own and how to turn each part off. It leaves out the login item, because Claude Code never installs it. See [First-run notice](../start/configuration.md#first-run-notice). |
| Capture setup line    | Once, while capture is on and the external API is not complete. See below.                                                                                                                                                    |
| Web app start failure | At each `SessionStart` where the hook cannot start the web app. See below.                                                                                                                                                    |
| Profile line          | At the next `UserPromptSubmit` or `SessionStart` after a profile learning pass saves. See [Profile learning](#profile-learning).                                                                                              |

The capture setup line reads: `OMMS memory capture is off until you set the
external API (missing: model, API URL, API key). Set it on the Settings page:
http://127.0.0.1:4747/settings#settings-section-external-api`. The missing list
names only what is missing. The address follows `webServerHost` and
`webServerPort`. A later `SessionStart` that finds the external API ready clears
the record, so losing the setup again shows the line once more. The status
label keeps showing `omms: ✔ capture off` in the sessions that do not repeat the line.

The start failure line has two forms. Both match the wording of OpenCode and Pi.

- `port-busy`: `The OMMS web app cannot start: another program uses port <port>. Stop that program, or set "webServerPort" in the global config to a free port.` The hook logs `port-busy`.
- `no-runtime`: `The OMMS web app cannot start: no Node 22.14 or later (or Bun) was found. Install Node 22.14 or later, then start a new session.` The hook logs `server-unreachable`.

The web app adds the first-run notice, the capture setup line and the profile
line to its answer only when the hook asks for them (`notices: true` in the
request). An older hook never uses up a line that it cannot show.

### Web app routes

The web app has three routes for the hooks. Each needs the local token
(`~/.omms/.auth-token`) or an API token, like the other `/api/` routes. The hook
sends the local token. A request without a valid token gets `401 Unauthorized`.

| Route                       | Used by                                                               | Answer                                       |
| --------------------------- | --------------------------------------------------------------------- | -------------------------------------------- |
| `POST /api/claude/retrieve` | `SessionStart`, `UserPromptSubmit`, `SubagentStart`                   | `{ "additionalContext": "<text or empty>" }` |
| `POST /api/claude/capture`  | `Stop`                                                                | `202 { "queued": true }` at once             |
| `POST /api/claude/notices`  | `SessionStart`, `UserPromptSubmit`, after it has shown its user lines | `{ "ok": true }`                             |

At `SessionStart` or `UserPromptSubmit` with `"notices": true`, the retrieve answer can also carry
`systemMessage` (the user lines) and `noticeKeys` (their record keys). The hook
sends those keys back to `/api/claude/notices` with `{ "keys": [...] }` after it
has written its answer. The web app records only the keys it knows.

The routes are in `src/services/web-server.ts`. The handlers are in
`src/importer/claude-hook-api.ts`, because they use the transcript reader. The
web server loads them with a dynamic `import()`. The capture queue is in
`src/importer/hook-capture-queue.ts` and the request checks are in
`src/importer/hook-request.ts`. The hook client's host-neutral steps are in
`src/core/hook-client-base.ts`.

### Retrieval

| Hook                                         | Added context                                                                                                                                                                                                                          |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SessionStart`, source `startup` or `clear`  | Confirmed `<user-preferences>` when `userPreferences` is on; otherwise nothing. The hook still starts the web app, the backfill and the plugin self-update check.                                                                      |
| `SessionStart`, source `compact` or `resume` | Confirmed `<user-preferences>` first when on, followed by the memories captured from this session on Claude Code in the compaction format that the other hosts use (memories off when `compaction.enabled` is `false`).                |
| `UserPromptSubmit`                           | Confirmed `<user-preferences>` first when its fingerprint changed or is unknown, followed by the shared retrieval section for the prompt (and the opening section on the first prompt when `openingContext` is on).                    |
| `SubagentStart`                              | Confirmed `<user-preferences>` first and the retrieval section for the subagent's task, when `subagentMemory` is on and a parent task call matches. See [Subagent memory](#subagent-memory) and [User preferences](#user-preferences). |

- Memory sections sit inside `<omms-retrieval>` tags; confirmed rules sit in a separate `<user-preferences>` block ahead of `<omms-retrieval>`.
- The hook cuts `additionalContext` to 9,500 characters (Claude Code accepts at most 10,000 characters). Because `<user-preferences>` comes first and `cutToContextLimit` trims from the end while preserving `</omms-retrieval>`, size cuts drop memories before confirmed rules.
- Capture removes closed `<user-preferences>` and `<omms-retrieval>` blocks from each prompt, so injected rules and memories are never captured again.
- `chatMessage.enabled` set to `false` turns off prompt memory recall, the opening section and subagent memory search, while `<user-preferences>` continues to inject when `userPreferences` is on. The restore after compaction or resume has its own switch, `compaction.enabled`.

### User preferences

Claude Code hooks cannot change the system prompt and must never edit `CLAUDE.md`, so OMMS delivers confirmed rules from the active space's `user-preferences.md` through `additionalContext` (see [User preferences](../features/user-preferences.md)):

- **Channel and re-send rule.** `SessionStart` returns `<user-preferences>` first for every source (`startup`, `clear`, `compact`, `resume`) and records a SHA-256 fingerprint of the block in memory (bounded to 500 sessions and cleared on memory space switches). `UserPromptSubmit` prepends the block only when the session's fingerprint changed (using explicit replacement wording on updates, or sending a one-time revocation block when the last confirmed rule in the session is retired) or is unknown (for example after a web app restart), bypassing `chatMessage.enabled: false` and private prompts. `SubagentStart` always prepends the current block once a parent `Agent` or `Task` call matches while `subagentMemory` and `userPreferences` are on, without reading or updating the parent session's fingerprint entry. The block draws no recall row.
- **Baseline and learning.** When `userPreferences` and `autoCaptureEnabled` are both on, OMMS records the session's git changed-file baseline on `SessionStart` (and lazily before Turn 1 on `UserPromptSubmit`). On `Stop`, `hook-capture-queue.ts` runs preference learning over the session's full ordered list of settled user messages from the parsed transcript, ignoring the persistent capture cursor so a timed-out learning turn retries on the next `Stop`. Learning uses the external API only and runs independently of embedding readiness and memory capture counts; any failure is logged by code and leaves the hook answer unchanged.
- **Evidence and scoping limits.** On Claude Code, `<user-preferences>` enters the session as `additionalContext`, not through the system prompt. Experiments 29 to 31 did not test this context channel (Experiment 31 Study E used `--append-system-prompt`, which the hook plugin cannot use; Experiment 32 is planned to measure the shipped Claude Code route). Every confirmed rule in the active memory space is injected regardless of project language or tool stack.

### Opening context

With `openingContext` on, the first prompt of a session also runs one search with `openingContextQuery`. The matches go into the same added context, after the prompt's own section. A project with no matching memory adds nothing. Both searches use the same relevance filter, result limit and size budget as every prompt recall. The default is off. See [Configuration: Memory injection](../start/configuration.md#memory-injection).

- OMMS reads the session transcript to decide whether a prompt is the first one. A transcript that is missing counts as a new session. A transcript that cannot be read, has no valid path, or is larger than 1 MB counts as not first, and the opening section is skipped.
- A session that this web app process has already seen, or that started with `compact` or `resume`, never gets an opening section.
- Claude Code keeps added context in the session transcript. The opening section stays in the model context until a compaction.

### Subagent memory

With `subagentMemory` on (the default), a starting subagent gets the memories that match its task.

1. Claude Code sends `SubagentStart` with the subagent type and the path of the parent transcript. The event carries no task text.
2. OMMS reads the end of the parent transcript. It looks for the oldest `Agent` or `Task` call of the same `subagent_type` that has no result yet and has not fed a subagent already. The "Async agent launched" receipt of a background agent does not count as a result.
3. OMMS prepends any confirmed `<user-preferences>` block (when `userPreferences` is on, even if `chatMessage.enabled` is `false` or the task prompt is private, without touching the parent session's fingerprint map), searches memory with that call's `prompt` when `chatMessage.enabled` is on, and adds the result to the subagent's context.

When OMMS finds no matching call, it adds nothing. Parallel subagents of the same type take their calls in order, oldest first, and each call is used once. A background call stays open until its agent ends, so a later start with no new call finds nothing. The subagent session draws no recall rows. OMMS registers no `SubagentStop` hook, so subagent turns are not captured on their own.

Subagent memory costs up to one retrieval budget (`retrievalMaxTokens`) of extra context for each subagent session, and one search for each subagent prompt.

### Capture

On `Stop`, the hook sends the session ID, the transcript path, the working
directory, and Claude's final reply to the capture route. The web app puts the
turn on a queue with one worker and answers at once.

The route reads only Claude Code transcripts. It accepts a transcript path when
both of these are true:

- The path, after symlinks are resolved, is under the Claude projects folder, `<Claude folder>/projects`.
- The file name is `<session_id>.jsonl`.

Any other path gets `400`, and the web app reads no file. Claude Code names the
transcript this way for a new, resumed, continued, and forked session.

The web app finds the Claude folder in this order:

1. The **Claude Code folder** field on the Settings page (`claudeConfigDir` in the global config).
2. The `CLAUDE_CONFIG_DIR` variable in the web app's own environment.
3. `~/.claude`.

If you start Claude Code with `CLAUDE_CONFIG_DIR`, enter the same folder in the
**Claude Code folder** field. You do not need to set the variable for the web
app. The field shows the folder in use and warns when it does not exist. A save
applies to the next capture, with no restart.

The worker:

1. Checks that `autoCaptureEnabled` is on and that the external API is fully configured.
2. Reads the transcript file with the shared reader. See [Claude Code history import: How windows are built](../import/claude-code-history-import.md#how-windows-are-built).
3. Takes each turn after the last turn it captured for this session. With no saved position, it takes the last turn only.
4. Adds Claude's final reply from the hook when the transcript file does not hold it yet.
5. Removes `<private>` text and the retrieval section. It skips a fully private prompt.
6. Runs each turn through the shared capture pipeline with the external API.
7. Saves the new position for the session.

- A failed turn tries again up to `autoCaptureMaxRetries` times, 2 and 4 seconds apart, the same as Pi.
- When the model cannot be reached, the turn goes to the [capture retry queue](../start/configuration.md#capture-retry-queue). The other turns of the same request go to the queue without a model call.
- The web app starts the Claude Code retry pass when it takes its port. **Retry now** on the Settings page also works for Claude Code.
- When `Stop` fires twice for the same turn, the second request captures nothing.
- A missing or unreadable transcript is skipped with one log line. The hook still exits with code 0.

The saved position is in the `claude_capture_cursors` table in
`~/.omms/data/user-prompts.db`. It holds the session ID and the last captured
user entry ID, never text. A web app restart does not capture the last turn
again. A session with no capture for 30 days loses its position.

### Profile learning

The web app records each captured Claude Code prompt. When the number of new
prompts reaches `userProfileAnalysisInterval`, it runs one profile learning
pass with the external API. Claude Code uses the same pass as OpenCode and Pi,
so the same prompts and settings give the same profile. Only the model differs:
Claude Code always uses the external API. A failed pass is logged. It never
blocks capture or the `memory` command. See
[Using memory: User profile](../start/using-memory.md#user-profile) for the steps and
the six settings.

- A pass reads the waiting prompts of the last 7 days, newest first. When none are recent, it reads the oldest.
- Trivial prompts, such as `yes go`, are marked as learned with no model call. They do not count toward the interval.
- A profile call has its own time limit of 120 seconds. Captures keep `autoCaptureIterationTimeout`.
- With no git email, the pass learns into the profile `unknown`. Set `userProfileWithoutEmail` to `skip` to wait for an email.
- The history entry reads `Claude Code analysis of N prompts`.
- A failure writes one `Claude Code profile learning failed` record with the host and a reason code. The record holds no prompt, reply, or key.
- After a failure, the web app starts no profile pass for 10 minutes. Capture continues. A success or a web app restart clears the wait.
- The web app keeps learning while a profile catch-up run works. Each run claims its batch, so two runs never take the same prompts. Set `userProfileDuringCatchUp` to `pause` to stop live passes during a catch-up run.
- After a pass takes the count of analysed prompts past a multiple of `userProfileAutoCleanupInterval` (default 500), the web app starts the automatic cleanup in the background, with the same external API. See [Using memory: Automatic cleanup](../start/using-memory.md#automatic-cleanup).

A pass runs after a `Stop` hook, when no hook waits for an answer. When
`showUserProfileToasts` is `true` (default), the web app keeps one line until
the next `UserPromptSubmit` or `SessionStart` hook, in any Claude Code session:
`OMMS: User profile updated. Analysed N prompts and updated your profile`.
The hook shows it beside the context, never to the model. A newer pass
replaces a line that has not shown yet. A web app restart drops it. See
[Messages the hook shows you](#messages-the-hook-shows-you).

To clear a backlog, use **Catch up profile** on the Settings page, or `om-memory-system profile-catch-up`. See [Settings page: Profile learning](../web-ui/web-ui-settings.md#profile-learning) and [CLI: Profile catch-up](../features/cli.md#profile-catch-up).

Claude Code profile learning calls the external API directly. It does not
register a host profile model, because that registration is for the whole
process. When the web app runs inside OpenCode, it would replace OpenCode's
model.

### Daily maintenance

Claude Code hooks do no memory work. The web app runs daily maintenance for them on a timer: once at start, then at most once a day.

- It always removes old capture attempt records, old capture retry rows and old cleanup undo records, and compacts the prompt database.
- It deletes memories by age only when you turn on **Delete old memories automatically** in the Memory cleanup card. That writes `autoDeleteOldMemories: true` to the global config file. The default is off.
- An older config file with `"autoCleanupEnabled": true` deletes nothing. See [Configuration: Memory cleanup](../start/configuration.md#memory-cleanup).

### Config problems

When OMMS cannot read the config file, or cannot use a value in it, it uses the default, or turns a risky feature off, and keeps running. The `SessionStart` hook sends `"notices": true`. The web app then puts one line per problem in the `systemMessage` field of its reply. The hook prints that field beside the context, so Claude Code shows it to you and never to the model. A compaction in the same session repeats nothing. The line names the file and line, or the key and the values it accepts. Fix the file. For a key that a Settings card can change, the notice also points to the Settings page.

### Backfill

The first `SessionStart` that reaches the web app after the web app starts
also starts the Claude Code backfill, under the `autoBackfill` rules. The web
app tries this once per process. See
[Claude Code history import: Automatic import](../import/claude-code-history-import.md#automatic-import).

## Status line

With Claude Code 2.1.295 or later, the plugin shows one OMMS label in the
prompt footer. It sits at the right, after Claude Code's own mode labels such
as `focus`. A small module draws it: `hooks/omms-status.jsx`, loaded by the
module entry `hooks/omms.jsx` that `hooks/hooks.json` lists under `modules`. The module runs beside the command hooks and
does not change them. The label reads `omms: <glyph>`, and the glyph and any
state words show the state's colour. The colours come from your Claude Code theme.

| Label                       | Colour | Meaning                                                                                                                                             | What to do                                                                                                                                                                                     |
| --------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `omms: ⧖`                   | Yellow | The session has started and the first health check has not answered yet. It lasts at most about 3 seconds.                                          | Nothing.                                                                                                                                                                                       |
| `omms: ✔`                   | Green  | The web app answers its health route and Claude Code capture is ready or off on purpose. A 401 also counts, because a web app with a password runs. | Nothing.                                                                                                                                                                                       |
| `omms: ✔ capture off`       | Amber  | The web app answers, but Claude Code capture is on and the external API is not complete.                                                            | Set the external API on the Settings page, **External API** card. The label returns to green within 30 seconds of the save. See [The external API is required](#the-external-api-is-required). |
| `omms: ✘ web app off`       | Red    | The web app does not answer within 3 seconds.                                                                                                       | Run `npx om-memory-system@latest web`. The next hook also starts it.                                                                                                                           |
| `omms: ✘ not installed`     | Red    | The plugin launcher can run no OMMS copy: no local copy is new enough, and `npx` fails or Node.js is missing.                                       | Install Node.js 22.14 or later and check the network. See [How hooks find OMMS](#how-the-hooks-find-omms).                                                                                     |
| `omms: ✔ · 4.4.0 available` | Green  | npm has a newer stable release than the OMMS copy that the launcher runs. The version suffix is dim.                                                | Run `claude plugin update omms@omms`, then `/reload-plugins`.                                                                                                                                  |

How it works:

1. At session start and every 6 hours, the module runs the plugin launcher:
   `node <plugin root>/bin/omms-launch.mjs --at-least-own-version claude-hook status`.
   The command prints one JSON line: `{ "healthUrl", "version", "latest" }`.
   `version` is the copy that runs. `latest` is the newest release on npm, or
   `null` when the check is off or fails.
2. Every 30 seconds, the module fetches the health URL. The label follows the
   web app within 30 seconds. The first check runs at once on the default URL,
   so the label shows the web app state even while the launcher is still running. A second check
   runs when the launcher names the URL.
3. When `latest` is a stable release newer than `version`, the label adds a dim
   `· <version> available`. A toast also names the plugin update command. It
   shows once for each new version in a session.
4. The health answer carries `claudeCapture`: `ready`, `needs-setup` or `off`.
   For `needs-setup` the label reads `omms: ✔ capture off` in the warning
   colour. For `ready`, `off` (capture switched off with `autoCaptureEnabled`)
   or a missing field (an older web app) it reads `omms: ✔`. The label clears
   within 30 seconds of saving a complete external API.

The launcher has a 60-second limit for this command, because a first `npx`
download can take longer than 30 seconds. A run that passes the limit keeps the
label to the web app state and shows no update. It never shows `not installed`.
The next 6-hour check tries again.

Notes:

- The update check asks npm for the `latest` version. It sends no session
  content. It ignores prereleases. Set `OMMS_DISABLE_UPDATE_CHECK=1` in the
  environment that starts Claude Code to turn it off.
- The label comes from a module, so it follows the same rules as the hooks. It
  does not show in an untrusted workspace, with `--bare` or `--safe-mode`, or
  with `disableAllHooks`.
- The label is separate from your own `statusLine` setting. OMMS does not
  replace it or change it.
- OMMS does not use Claude Code's plugin status row. Claude Code draws that row
  with a yellow `⚠` sign, so a healthy web app looked like a warning there.
  Earlier OMMS versions used it.
- `claude-hook status` is not a hook event. You can run it by hand to see what
  the module reads.
- An OMMS copy from before this command prints nothing for `status`. The line
  then uses the default health URL, `http://127.0.0.1:4747/api/health`, with no
  update notice. That copy writes one `bad-event` line to the log at each
  check. The line stops when a newer copy runs.

## Memory tool and recall rows

With Claude Code 2.1.295 or later, the plugin module does two things that make
memory visible in the chat.

**The `memory` tool.** Claude sees it as `mcp__omms__memory`. It is in Claude's
tool list from the first prompt. Each call shows as its own tool row, which you
can unfold to read the JSON result.

- It offers the modes `search`, `add`, `memorise`, `memorize`, `recall`, `list`, `profile`, `forget`, `space`, and `help`.
- For `memorise` and `memorize`, the module reads the session ID with `$.session.id()` and passes it as `--session-id`. If the ID is not available, the note is still saved, and a repeat snapshot cannot replace the earlier one.
- It refuses `import`, `export`, `migrate`, and `list-shards`, because they
  move or rewrite whole stores. Run those with
  [the `memory` command](#the-memory-command) in a terminal.
- It runs `memory <mode> ...` through the plugin's launcher, the same route as
  the hooks. It needs no global install. It runs in the session's folder, with
  a 60 second limit.
- When OMMS fails, Claude gets an error that starts with `memory failed:`.

**The `skills` tool.** Claude sees it as `mcp__omms__skills`. It is in Claude's
tool list from the first prompt, beside `memory`. It lists skills ranked by
use, drafts improvements as proposals for you to review, and applies a
proposal only when you ask.

- It offers the modes `list`, `ideas`, `draft`, `evidence`, `propose`,
  `proposals`, `show`, `apply`, `reject`, `undo`, and `help`. Its arguments
  are `mode`, `skill`, `idea` (`name`, `description`, `reason` and
  `evidenceTurnIds`, as `ideas` returns them), `folder`, `state`,
  `order`, `id`, `limit`, `content`, `summary`, and `evidence`.
- Claude can fix a skill itself with no external API call: `evidence` gives
  the `SKILL.md` and its recorded turns, and `propose` saves Claude's fixed
  file as a pending proposal. The turn text then enters Claude's session.
  The tool sends `content` to the command on standard input
  (`--content-file -`).
- It refuses `record-past` and `delete-turns`. Run those with
  [`om-memory-system skills`](../features/cli.md#skill-turns) in a terminal.
- It runs `skills <mode> ... --json --directory <session folder>` through the
  plugin's launcher. The launcher's `npx` fallback runs from the temp folder,
  so `--directory` names the project. The limit is 60 seconds, or 3 minutes for `ideas` and
  `draft`, which also wait for the model.
- On `apply` the tool passes `--applied-by agent`, so the proposal records
  that the agent applied it, as on Pi and OpenCode.
- When OMMS fails, or skill learning is off, Claude gets an error that starts
  with `skills failed:`.

**Recall rows.** Each recall that the hooks inject shows as one row at the top
of the next reply:

```text
▸ ● memory [mode=search, query="how did we handle om-pi-todo", limit=3]
```

- `mode=search` is the recall for your prompt. `mode=opening` is the opening
  search on the first prompt, and its row shows the configured query.
  `mode=restore` is the restore after a compaction or a resume.
- Press the row to unfold it. It then lists the query and each memory with its
  relevance, its id, and a one-line headline. Press it again to fold it. The
  fold state lasts for the session only. There is no `/omms-recall` command on
  Claude Code.
- The rows read the context that the hooks already inject. They run no second
  search.
- The global `visibleRecall` and a project `visibleRecall` of `false` turn the
  rows off. While rows are off, the hook adds one marker line,
  `<!--omms:rows-off-->` (21 bytes), right after the opening tag of each
  injected section. The module reads the marker and draws no row. It holds no
  memory text. The marker is the only way the hook command can tell the module.
  It counts in the size budget.
- With rows on, the opening section carries the line
  `<!--omms:opening query="..."-->`. It holds your own `openingContextQuery`, cut
  to 300 characters. It is sent to the model once per session.
- Subagent sessions draw no rows.

**New sessions only.** The tool is registered when a session starts.
`/reload-plugins` does not start the session again, so the tool shows in the
next new session.

**Upgrading from the `omms-visible` prototype mod.** Remove
`~/.claude/mods/omms-visible` from `CLAUDE_CODE_PLUGIN_DIRS` in your Claude
Code settings. Otherwise you get two `memory` tools and two sets of rows.

## The `memory` command

The plugin's [`memory` tool](#memory-tool-and-recall-rows) runs this command
for Claude. With hand-written hooks or an older plugin, no tool is listed, and
the `omms-memory` skill tells Claude to run the command in its Bash tool. You
can run it too.

```text
om-memory-system memory <mode> [options]
```

The command runs one memory operation for the project in the working
directory. It prints one JSON document with the same fields that the `memory`
tool returns. Memories added with it have host `claude-code`, unless the
environment variable `ANTIGRAVITY_CONVERSATION_ID` is set. The Antigravity
agent runs the same command and its memories have host `antigravity`.

| Mode          | What it does                                              | Options                                                                                          |
| ------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `add`         | Store a memory                                            | `--content`, `--type`, `--tags`                                                                  |
| `search`      | Search project memories                                   | `"<query>"` or `--query`, `--limit`, `--scope`                                                   |
| `memorise`    | Save an exact memorisation with an `ms-` ID               | `"<text>"` or `--content`, or `--topic`, `--done`, `--doing`, `--next`; `--tags`, `--session-id` |
| `memorize`    | Same as `memorise`                                        | same as `memorise`                                                                               |
| `recall`      | Fetch memorisations by `ms-` ID or text                   | `"<id or text>"` or `--query`, `--limit`, `--scope`                                              |
| `list`        | List recent memories (default 20)                         | `--limit`, `--scope`                                                                             |
| `forget`      | Remove a memory                                           | `--id`                                                                                           |
| `profile`     | Show the user profile, or save a preference               | `--content`                                                                                      |
| `help`        | Print the memory tool guide and the note length as JSON   | none                                                                                             |
| `list-shards` | List project memory shards and orphaned path associations | none                                                                                             |
| `migrate`     | Link orphaned shards again after a folder move            | `--from-path` or `--from-hash`, `--dry-run`, `--allow-linked-source`                             |
| `export`      | Export project memories to a portable JSON file           | `--output`                                                                                       |
| `import`      | Import memories from a portable JSON file                 | `--input`, `--dry-run`                                                                           |
| `space`       | List, create, switch or archive memory spaces             | `--action`, `--name`                                                                             |

| Option                                   | Effect                                                                            |
| ---------------------------------------- | --------------------------------------------------------------------------------- |
| `--content <text>`                       | Memory text (`add`) or preference text (`profile`)                                |
| `--query <text>`                         | Search text (`search`), or an `ms-` ID or text (`recall`)                         |
| `--topic`, `--done`, `--doing`, `--next` | Session snapshot fields (`memorise`, `memorize`)                                  |
| `--session-id <id>`                      | Host session ID, so a repeat snapshot can replace the earlier one (`memorise`)    |
| `--type <type>`                          | Memory type, for example `decision` or `bug-fix` (`add`)                          |
| `--tags <a,b>`                           | Comma-separated tags (`add`)                                                      |
| `--action <action>`                      | Space action: `list`, `status`, `create`, `use`, `archive`, `unarchive` (`space`) |
| `--name <name>`                          | Space name or id (`space`)                                                        |
| `--id <id>`                              | Memory ID (`forget`)                                                              |
| `--limit <n>`                            | Maximum results (`search`, `list`). A positive whole number                       |
| `--scope <scope>`                        | `project` or `all-projects` (`search`, `list`)                                    |
| `--from-path <path>`                     | Old project path (`migrate`)                                                      |
| `--from-hash <hash>`                     | Old project hash (`migrate`)                                                      |
| `--output <file>`                        | Export file (`export`)                                                            |
| `--input <file>`                         | Import file (`import`)                                                            |
| `--dry-run`                              | Report without writing (`migrate`, `import`)                                      |
| `--allow-linked-source`                  | Allow a linked source folder (`migrate`)                                          |
| `--directory <path>`                     | Project folder. The default is the working directory                              |
| `--help`, `-h`                           | Print the help                                                                    |

Examples:

```bash
om-memory-system memory search "database choice"
om-memory-system memory add --content "Use libSQL for the store" --type decision
om-memory-system memory list --limit 5
om-memory-system memory forget --id <memory id>
```

- A value can follow its flag or use `--flag=value`.
- OMMS removes text inside `<private>` tags before storage. Fully private content is not stored.
- API keys in the output are replaced with `[redacted]`.
- The exit code is 0 on success. It is 1 for a bad option or a result with `"success": false`. A bad option prints the error and the help on standard error.

The command opens the store directly. It does not need the web app.

## Provenance

Memories captured from Claude Code carry:

```json
{
  "host": "claude-code",
  "hostSessionId": "<Claude Code session id>",
  "sourceType": "live-capture",
  "promptId": "<user entry uuid>",
  "sourceEntryIds": ["<user entry uuid>", "<assistant entry uuids>"],
  "sourceTimestamp": 1767225600000
}
```

Provenance is only metadata. It never changes which memories a host can
retrieve.

## Transcript format

Live capture and the history import read Claude Code's session transcripts in
`~/.claude/projects/<project-folder>/<session-id>.jsonl`. Claude Code says this
format is internal and can change between versions.

- The reader is written against Claude Code 2.1.284. Fixture transcripts in `tests/fixtures/claude-transcripts/` pin that format.
- The reader skips lines that are not JSON, and entries of an unknown type. It counts both.
- The hook sends Claude's final reply. So capture keeps the final text even when the transcript lags.

After a Claude Code upgrade, check that new turns appear in the web app. If
they do not, look for `Claude Code capture skipped` lines in the log.

## Troubleshooting

The hook writes one `Claude Code hook` line to `~/.omms/omms.log` for each
run. The line holds the event, a code, the elapsed time, whether the hook
started the web app, and the input and output sizes. It never holds prompt or
reply text.

| Code                 | Meaning                                                                              | What to do                                                                     |
| -------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `ok`                 | The request succeeded.                                                               | Nothing.                                                                       |
| `no-input`           | The hook got no input in 2 seconds.                                                  | Check the hook command in `hooks.json` or `settings.json`.                     |
| `bad-input`          | The input was not the expected JSON.                                                 | Check that the event name in the command matches the hook.                     |
| `bad-event`          | The event name after `claude-hook` is unknown.                                       | Use `session-start`, `user-prompt-submit`, `subagent-start`, or `stop`.        |
| `server-disabled`    | `webServerEnabled` is `false` in the global config.                                  | Set `webServerEnabled` to `true`.                                              |
| `port-busy`          | A program that is not OMMS holds the configured port, so the hook starts no web app. | Find and stop the program on that port, or set `webServerPort` to a free port. |
| `server-unreachable` | No web app answered, and OMMS found no Node or Bun runtime to start one.             | Install Node.js 22.14 or later.                                                |
| `start-timeout`      | The hook started the web app, but it did not answer within the budget.               | Run `npx om-memory-system@latest web` in a terminal and read its error.        |
| `timeout`            | The web app did not answer the request in time.                                      | Check that the web app is not busy with a large import.                        |
| `network-error`      | The request failed before an answer.                                                 | Run `npx om-memory-system@latest web status`.                                  |
| `http-401`           | The web app rejected the token.                                                      | Check that the hook and the web app run as the same user.                      |
| `http-<status>`      | The web app returned another error.                                                  | Read the web app's log lines around the same time.                             |
| `bad-response`       | The retrieval answer had no `additionalContext` text.                                | Update OMMS so that the command and the web app have the same version.         |

Other checks:

- **No memories are captured.** Look for `Claude Code capture is off` in the log. It names the missing external API settings. The Settings page shows the same status. `GET /api/settings` returns it as `effective["claude-code"]`, with `ready` and `issues`.
- **Captures fail.** Read the `Capture attempt` lines. See [Configuration: Capture diagnostics](../start/configuration.md#capture-diagnostics).
- **Find Claude Code rows.** On the Settings page, set the **Host** filter in **Capture diagnostics** to **Claude Code**. Each external API attempt shows the path `external-api`, the provider, and the model, also when it failed. Rows from an older version can have no model.
- **Check the setup.** Select **Run checks** in **Health**. The **Claude Code model** row fails and names each missing external API setting. The **Claude Code folder** row warns with the path when the transcripts folder does not exist. **Run checks and test models** adds the **Claude Code model test** row, which makes one short call to the external API.
- **The profile does not update.** Look for `Claude Code profile learning failed` in the log. The record holds the host and a reason code: `timeout`, `http-<status>`, `no-tool-call`, `invalid-reply`, `not-configured`, or `error`. See [Using memory: User profile](../start/using-memory.md#user-profile).
- **The hooks return nothing.** Run `node --version`. The plugin hooks need Node.js 22.14 or later. If `npx` is the only source of OMMS, the first hook after a plugin update downloads the package and can run out of time. Start a new session to try again. Hooks that you added by hand also need `om-memory-system --version` to work in the shell that starts Claude Code.
- **The backfill did not start.** The web app tries the Claude Code backfill once per process. If the external API was missing at that time, set it up and select **Pause** and then **Resume**, or restart the web app.

### Known limit: web app on another port

When another program holds the configured port, the web app moves to the next
free port, up to 10 ports higher. The hook knows only the configured port, so
it cannot find the web app. The hook then tries to start a second web app,
which also fails.

To fix this:

1. Find the program that uses the port.
2. Stop that program, or set `webServerPort` to a free port in the global config.
3. Start a new Claude Code session.

## Uninstall and rollback

To remove the plugin:

1. Run `/plugin uninstall omms@omms` in Claude Code.
2. Optional: run `/plugin marketplace remove omms` to remove the marketplace.

If you added the hooks by hand, remove the four hook entries from
`~/.claude/settings.json`.

- Memories captured with host `claude-code` stay in the store. OpenCode, Pi and Antigravity can still retrieve them.
- The web app that a hook started keeps running until you stop it or sign out. The login item is not changed.
- To stop the Claude Code backfill, pause it on the Settings page, or set `"autoBackfill": false`.

## Limitations

- Capture, profile learning and preference learning need the external API. There is no session model path.
- User preferences are delivered through `additionalContext` rather than the system prompt; Experiments 29 to 31 did not cover this context channel, and confirmed rules are not yet scoped by language or tool.
- Claude Code has no in-session import command. Use `om-memory-system import-claude-history` or the Settings page. See [claude-code-history-import.md](../import/claude-code-history-import.md).
- One user prompt is one work unit. OMMS does not capture single tool calls.
- Subagent (sidechain) turns are not captured. OMMS registers no `SubagentStop` hook.
- The fold state of recall rows is lost when the session ends. See [Host differences](../start/using-memory.md#host-differences).
- The transcript format is internal to Claude Code. A new Claude Code version can change it.
