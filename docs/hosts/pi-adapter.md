# Pi Adapter

OMMS includes a Pi coding-agent extension. It runs the same shared memory
engine as the OpenCode plugin. Both hosts read and write one store for each
project. So Pi can find memories that OpenCode captured, and OpenCode can find
memories that Pi captured.

The extension is tested against `@earendil-works/pi-coding-agent` **0.86.1**.
When you upgrade the Pi dependency, check the lifecycle APIs again. They are
listed in `openspec/changes/archive/2026-09-21-add-pi-adapter-shared-memory/design.md`.

## Installation

Run `npx om-memory-system@latest setup`. It finds Pi, shows what it will do and
asks once. See [CLI: setup](../features/cli.md#setup). Check the result with
`npx om-memory-system@latest doctor`, then restart Pi.

To install by hand from npm:

```bash
pi install npm:om-memory-system
```

From a local checkout (development):

```bash
# build first: the Pi manifest points at compiled output
bun install && bun run build
pi install /absolute/path/to/omms
```

Or try it without installing:

```bash
pi -e /absolute/path/to/omms
```

- Pi finds the extension through the `pi` manifest in `package.json` (`dist/adapters/pi/extension.js`).
- The Pi core packages (`@earendil-works/pi-coding-agent`, `typebox`) are peer dependencies.
- The Pi runtime on the host provides them. The package does not include a second runtime.

### The omms-memory skill

The package ships the `omms-memory` skill. The `pi` manifest in `package.json` lists it (`"skills": ["./skills"]`), so Pi loads it with the extension. You do not copy any files.

- The skill tells the agent to search memory with the `memory` tool before it debugs or investigates, and when you refer to earlier work.
- Start it by name with `/skill:omms-memory`.
- The `memory` tool description gives the same instruction.

See [Using memory: The omms-memory skill](../start/using-memory.md#the-omms-memory-skill).

### The omms-remember skill

The same `skills` folder holds the `omms-remember` skill. Start it with `/skill:omms-remember`. It saves a short snapshot of the session with the `memorise` mode of the `memory` tool and reports the `ms-` ID. Pi passes its session ID to the tool, so a repeat snapshot can replace the earlier one when `memorisationRepeat` is `replace`. See [Using memory: The omms-remember skill](../start/using-memory.md#the-omms-remember-skill).

## Configuration

The extension reads the same configuration files as the OpenCode plugin:

1. `~/.config/omms/omms.jsonc` (global). If this file does not exist, the
   extension reads the legacy `~/.config/opencode/opencode-mem.jsonc`.
2. `<project>/.opencode/omms.jsonc` (project overrides). If this file does not
   exist, the extension reads the legacy `<project>/.opencode/opencode-mem.jsonc`.

- Storage, embedding, privacy, deduplication, scopes, and thresholds are shared.
- `storagePath` defaults to `~/.omms/data`. So both hosts use the same store for the same project, unless you change it.
- On first start, a legacy `~/.opencode-mem/data` store moves there automatically, after a verified backup. See [omms-migration.md](../start/omms-migration.md).

Pi-specific options:

```jsonc
{
  // Model for automatic capture, profile learning and preference learning.
  // "inherit" follows the session's model. Omit both to use the external API
  // when it is configured, otherwise the session's model.
  "piProvider": "openai-codex",
  "piModel": "gpt-5.6-luna",
}
```

The extension chooses the capture model with the same rule as OpenCode (see
[Configuration: Choosing the model](../start/configuration.md#choosing-the-model)):

1. `piProvider`/`piModel`, if set.
2. The external API (`memoryModel`/`memoryApiUrl`/`memoryApiKey`), if configured.
3. The session's model (`ctx.model`).

- If the Pi model fails or is not in Pi's model list, and the external API is configured, the extension uses the external API.
- If no model resolves, automatic capture fails and writes a log entry. Manual memory operations stay available.

Each capture attempt writes a metadata line to the OMMS log. It can also
write a full trace. See [Configuration: Capture diagnostics](../start/configuration.md#capture-diagnostics).

At session start the Pi adapter checks for the shared web app. If none answers,
it starts one `om-memory-system web` in the background and does not wait for it.
If one answers, Pi uses it. This check runs at every session start, whatever
`webServerAutoStart` says. Set `webServerEnabled` to `false` to keep the web
app off. When `webServerAutoStart` is set, the Pi adapter also updates the web
app login item, the same as OpenCode. See [Web UI](../web-ui/web-ui.md#starting-the-web-app).

When the web app cannot start, Pi shows one warning notification. It uses the
same wording as OpenCode and Claude Code. Pi shows each message once per Pi
process, so a second session in the same process stays quiet. A session without
an interface shows none. The web app start does not wait and never blocks the session.

- `port-busy`: the message names the port and says to stop the other program, or to set `webServerPort` in the global config to a free port.
- `no-runtime`: the message says to install Node 22.14 or later, then start a new session.

At the first session on the computer, Pi also shows the first-run notice once as
a notification. It says what OMMS does on its own and how to turn each part
off. See [Configuration: First-run notice](../start/configuration.md#first-run-notice).

History backfill (automatic history import) uses `piBackfillModel`. See
[Configuration: Automatic history import and login web app](../start/configuration.md#automatic-history-import-and-login-web-app).

## Uninstall

1. Run `pi remove npm:om-memory-system`. Pi also accepts `pi uninstall npm:om-memory-system`, and `-l` removes the package from project settings. The commands come from `pi --help` and `pi remove --help` of Pi 1.5.0.
2. Stop the login item. Pi starts the web app at sign-in while `webServerAutoStart` is `true`, and each Pi start installs the item again. Set `"webServerAutoStart": false` in `~/.config/omms/omms.jsonc`, then run `npx om-memory-system@latest web uninstall`. The command also sets that value and removes the item.
3. Restart Pi.

Your memories stay in `~/.omms/data`. Delete that folder only when you want to lose them.

## Lifecycle mapping

| Pi event                    | omms behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `session_start`             | Load shared config for `ctx.cwd`, record the changed-file baseline when `userPreferences` and `autoCaptureEnabled` are on, remove old capture traces, update the web login item when `webServerAutoStart` is set, register the Pi backfill model resolver, start automatic backfill when `autoBackfill` is on, warm storage and embeddings in the background. Show one warning per config problem; see [Config problems](#config-problems)                                                                                                                                                                                                                                                 |
| `before_agent_start`        | Lazily record the changed-file baseline before Turn 1 if missing, append confirmed standing rules as a `<user-preferences>` system-prompt block before any `<omms-retrieval>` section (see [User preferences](#user-preferences)), then run semantic retrieval: search project memory with the incoming prompt, inject results as a delimited `<omms-retrieval>` system-prompt section (never a fake user message). On the first prompt of a session, with `openingContext` on, add the opening section after it. After a compaction or a resume, add the restored session memories. In the interactive terminal, also draw a recall row above the editor; see [Recall rows](#recall-rows) |
| `session_compact`           | Load the session's own memories for the restore. OMMS adds them to the next runs. Pi's own compaction summary is not changed. See [Compaction and resume](#compaction-and-resume)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `agent_settled`             | Automatic capture of the settled work unit: the last user prompt plus its assistant/tool response window from the active branch. Then daily maintenance starts in the background; see [Daily maintenance](#daily-maintenance). Then Pi records the prompt and runs profile learning and user-preference learning; see [Profile learning](#profile-learning) and [User preferences](#user-preferences)                                                                                                                                                                                                                                                                                      |
| `session_shutdown`          | Cleanup that is safe to repeat (quit, reload, new, resume, fork). Clears the recall rows, stops a running automatic backfill and closes the store                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/omms-recall`              | Unfold or fold the recall rows; see [Recall rows](#recall-rows)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `/memory-import-pi-history` | Import Pi session history; see [pi-history-import.md](../import/pi-history-import.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `memory` tool               | Shared add/memorise/memorize/recall/search/profile/list/forget/help plus migrate/list-shards/export/import                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `skills` tool               | Shared skill-learning modes list/ideas/draft/evidence/propose/proposals/show/apply/reject/undo/help. Arguments: `mode`, `skill`, `idea` (`name`, `description`), `folder`, `state`, `order`, `id`, `limit`, `content`, `summary`, `evidence`. A draft saves a pending proposal and changes no file; `evidence` then `propose` let the agent fix a skill with no external API call; `apply` records the agent. See [the `skills` command](../features/cli.md#skills-and-proposals).                                                                                                                                                                                                         |

### Footer status

The Pi adapter shows its current state in Pi's footer as `omms: <glyph>`:

- `omms: ⧖` while storage and embeddings start
- `omms: ✔` when OMMS is ready
- `omms: ↻` while relevant memories are retrieved
- `omms: ✎` while settled work is processed
- `omms: ✘` when an OMMS operation fails

When npm has a newer release, the label adds a suffix after the glyph, for example `omms: ✔ · 4.3.0 installed, restart`. At session start, OMMS runs `pi update npm:om-memory-system` in the background, and one notification tells you to restart Pi when the install ends. If the update fails, or OMMS runs from a local checkout or a pinned version, the suffix is `· <version> available` and the notification names the command. Set `OMMS_DISABLE_UPDATE_CHECK=1` to turn the check and the update off. See [Updating and upgrading](../start/upgrading.md#updating-omms).

The adapter clears the status when the Pi session shuts down.

### Recall rows

Each prompt that recalls memories shows a fold row above the Pi editor:

```text
▸ ● memory [mode=search, query="how did we handle om-pi-todo", limit=3]
```

- Run `/omms-recall` to unfold the rows. An unfolded row lists the mode, the query (up to 300 characters), the limit, and each memory with its relevance, its id and a one-line headline.
- `/omms-recall` unfolds every shown row. If every shown row is already unfolded, it folds them all. It is the only toggle: a click on a row does nothing.
- A new row starts folded. Rows you unfolded stay unfolded.
- Pi shows the latest 5 rows. OMMS keeps the latest 20 summaries for the session.
- Each line is cut to the terminal width. A resize redraws the rows.
- A prompt with no recalled memory, or a failed retrieval, adds no row.

#### Where the rows sit

The recall rows work the same on Pi, OpenCode and Claude Code: one row for each recall, folded by default, with the mode, query, limit and memories when unfolded. Only the position differs. OpenCode and Claude Code draw the row as a line in the conversation, so it scrolls with the chat. Pi draws the rows as one block above the editor, so the block stays in view and does not scroll with the chat. This position suits the Pi terminal: the rows sit next to the prompt and stay out of the session file.

Pi can also draw a row inside the conversation. A scratch extension on Pi 1.5.0 showed that `pi.appendEntry` with `pi.registerEntryRenderer` draws a row in the transcript, that `ctrl+o` expands it, and that the entry does not reach the model context. Pi writes each such entry to the session file. OMMS does not use this option so that no recall data goes into the session file. See [TDR-062](../tdr/062-pi-widget-surface-for-visible-recall.md#inline-rows-with-registerentryrenderer-2026-11-05).

The rows are for your screen only. The injected `<omms-retrieval>` section stays the same, with the rows on or off. OMMS writes no row, summary or fold state to the Pi session file or to the model context. It logs only the mode, the memory count and the session id.

Limits:

- Rows show only in Pi's interactive terminal. RPC, JSON and print runs (`--mode rpc`, `--mode json`, `-p`) show no rows. This includes child sessions that a subagent extension starts in those modes.
- Summaries and fold state live in memory only. A restart, a session switch or `session_shutdown` removes the rows. Pi offers no extension store outside the session file, so the fold state is not kept on disk. See [TDR-062](../tdr/062-pi-widget-surface-for-visible-recall.md).
- Rows have three modes. `mode=search` is the recall for your prompt. `mode=opening` is the opening search on the first prompt, with the configured query. `mode=restore` is the restore after a compaction or a resume, with no query. A subagent session shows no rows.

The rows are on by default. To turn them off:

- Set `"visibleRecall": false` in `~/.config/omms/omms.jsonc` to turn them off everywhere.
- Set `"visibleRecall": false` in `<project>/.opencode/omms.jsonc` to turn them off for one project. A project config can turn the rows off but never on.

A change applies from the next prompt. OMMS still records the summaries when the setting is off, so turning it back on shows them. See [Configuration: Visible recall](../start/configuration.md#visible-recall).

### Capture boundary

Capture runs only at `agent_settled`, after automatic retries, compaction,
and queued continuation finish. The adapter does not use `agent_end`, on
purpose.

- A failed capture tries again up to `autoCaptureMaxRetries` times (default 3), 2 and 4 seconds apart, the same as OpenCode. If the last try fails because the model cannot be reached, the turn goes to the [capture retry queue](../start/configuration.md#capture-retry-queue).
- The Pi user-entry ID identifies the work unit. So retries, compaction continuation, and repeated settled events never capture it twice.
- From assistant entries, capture takes only visible text and tool-call inputs.
- It leaves out hidden thinking blocks and tool results. It cuts tool inputs to 100 characters.

### Injection with the first message and subagents

Pi adds only the recall for the current prompt by default. Pi has no model request before the first prompt, so the opening context goes with the first prompt. See [Configuration: Memory injection](../start/configuration.md#memory-injection).

- With `openingContext` on, the first prompt of a new session also gets the memories that match `openingContextQuery`. A resumed session gets the restore and no opening section.
- Pi starts subagents with `--no-extensions` and adds only the extensions that each agent maps. OMMS loads in a child only when its agent maps the OMMS extension in om-pi-subagents (`/omps-settings`, Agent capabilities, Memory). OMMS has a gate for children (`OMPS_CHILD=1`): a child gets confirmed `<user-preferences>` rules and the prompt recall only when `subagentMemory` is on, and gets no opening section, no restore and no rows.
- The other host differences are in [Using memory: Host differences](../start/using-memory.md#host-differences).

### Compaction and resume

OMMS restores memories after a compaction and after a resume, and still does not replace or change Pi's native compaction summary. The restore adds the session's own memories from Pi, up to `compaction.memoryLimit`, as a short reminder after the prompt's recall. Pi keeps the restore for later runs until the next compaction or the end of the session. `compaction.enabled` set to `false` turns it off.

- After a compaction, `session_compact` loads the memories.
- After a resume, `session_start` with the reason `resume` loads them. A first prompt in this process on a branch that already holds earlier user entries does the same.
- A subagent session gets no restore.

If compaction happens during a run, capture waits for the settled point. The work unit then
covers both sides of the compaction, and each part is captured once.

### Profile learning

Pi learns the user profile with the same pass as OpenCode and Claude Code. See [Using memory: User profile](../start/using-memory.md#user-profile).

- After each settled turn, Pi saves the user prompt in the shared prompt store (`user-prompts.db` in the storage path). The prompt id is the Pi session id and the user entry id.
- Pi removes text inside `<private>` tags before it saves the prompt. Pi does not save a prompt that is fully private.
- Pi marks the saved prompt as captured. Pi captures its own turns, so no other host captures it.
- A Pi history import of the same session finds the saved prompt and does not save it again.
- After a prompt that is not trivial, Pi starts a pass. The pass learns when `userProfileAnalysisInterval` prompts wait. The waiting prompts stay in the store, so a Pi restart does not lose them.
- When a pass fails and `showErrorToasts` is on, Pi shows **Profile Learning Failed** with the reason code.

### Automatic profile cleanup

After a profile learning pass takes the count of analysed prompts past a multiple of `userProfileAutoCleanupInterval` (default 500), Pi starts the automatic cleanup in the background. It uses the same model as profile learning. A run that is still going when Pi ends saves nothing. See [Using memory: Automatic cleanup](../start/using-memory.md#automatic-cleanup).

### User preferences

Pi learns and injects standing user rules from the active memory space's `user-preferences.md` file, separate from the `<user_profile>` block. See [User preferences](../features/user-preferences.md).

- **Injection channel (`before_agent_start`):** On every `before_agent_start`, when `userPreferences` is on (on by default; a project config can turn it off, never on) and the file holds confirmed items, Pi appends a `<user-preferences>` block to the returned `systemPrompt` before any `<omms-retrieval>` section, capped by `userPreferencesTokenBudget` (default 400 tokens). Injection runs before the retrieval gate, so it still works in a new repository with no saved memories, when `chatMessage.enabled` and `compaction.enabled` are off, or when the prompt is private. It draws no recall row. Because Pi rebuilds the system prompt on each turn, a rule confirmed or retired mid-session takes effect on the next `before_agent_start`. A child session (`OMPS_CHILD=1`) receives the block only when `subagentMemory` is on.
- **Learning point (`agent_settled`):** When `userPreferences` and `autoCaptureEnabled` are both on, Pi records a Git changed-file baseline at `session_start` (or lazily in `before_agent_start` before Turn 1 if missing) and runs the shared preference-learning step at `agent_settled` on the session's unprocessed user messages, using the live model order above (`piProvider`/`piModel`, then the external API, then the session model). When no model is available, Pi skips the call, logs one metadata line, and leaves the messages unprocessed for a later turn. Closed `<user-preferences>` blocks are stripped before memory capture, `user-prompts.db`, `skills.db` or preference analysis.

### Daily maintenance

After each settled turn, Pi starts daily maintenance in the background and does not wait for it. It runs at most once a day in each Pi process. A failed run is logged and never stops the session.

- It always removes old capture attempt records, old capture retry rows and old cleanup undo records, and compacts the prompt database.
- It deletes memories by age only when you turn on **Delete old memories automatically** in the Memory cleanup card. That writes `autoDeleteOldMemories: true` to the global config file. The default is off.
- An older config file with `"autoCleanupEnabled": true` deletes nothing. See [Configuration: Memory cleanup](../start/configuration.md#memory-cleanup).

### Config problems

When OMMS cannot read the config file, or cannot use a value in it, it uses the default, or turns a risky feature off, and keeps running. At `session_start`, Pi shows one warning notice per problem, for example `OMMS settings: OMMS cannot read ~/.config/omms/omms.jsonc: on line 4, column 3, a comma is missing.` The notice names the file and line, or the key and the values it accepts. Fix the file. For a key that a Settings card can change, the notice also points to the Settings page.

## Provenance

Memories captured from Pi carry:

```json
{
  "host": "pi",
  "hostSessionId": "<pi session id>",
  "sourceType": "live-capture",
  "promptId": "<user entry id>",
  "sourceEntryIds": ["<assistant entry ids>"],
  "sourceTimestamp": 1767225600000
}
```

Provenance is only metadata. It never changes which memories either host can
retrieve.

## Shared-store expectations

OpenCode and Pi can run in separate processes against the same store.

- Writes go through the same shard allocation and write-lock path as OpenCode.
- The same project folder resolves to the same project tag from either host (`omms_project_<hash>`).
- Rows that older versions wrote under `opencode_` are migrated automatically on first start.

## Limitations

- Manual history import covers the current project by default. See [pi-history-import.md](../import/pi-history-import.md).
- Subagent memory on Pi works only when the subagent's agent maps the OMMS extension in om-pi-subagents (`/omps-settings`, Agent capabilities, Memory). See [Using memory: Host differences](../start/using-memory.md#host-differences).
