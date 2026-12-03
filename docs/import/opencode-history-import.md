# Import OpenCode history

Import past OpenCode conversations into OMMS memories and the user profile.

- The importer reads OpenCode's SQLite database without changing it.
- OpenCode can stay open. When the database has a write-ahead log (WAL), the importer reads a temporary copy of the database and its log. Recent turns are then included. It deletes the copy when it finishes.

## Quick start

1. Open OpenCode in the project you want to import.
2. Run a preview. It reports sessions, work units, profile prompts, and unresolved directories. It makes no model calls and writes no store files.

   ```text
   /memory-import-opencode-history --dry-run
   ```

3. Check the counts and directory mappings.
4. Run the import.

   ```text
   /memory-import-opencode-history
   ```

The command uses this session's model through OpenCode's own sign-in, so you need no OMMS API key. To use a different, cheaper model, name one from a connected provider:

```text
/memory-import-opencode-history --model openrouter/your-smaller-model
```

- `--model` takes `provider/id`. Everything after the first `/` is the model id.
- The session's own model stays unchanged.
- The finished report appears in the session. OpenCode makes no extra model call to show it.

Other defaults:

- Only sessions recorded for the current project are imported. Add `--scope all-projects` to import every project.
- The importer reads `~/.local/share/opencode/opencode.db`. Use `--db <path>` for another OpenCode database, such as a backup copy.
- One OpenCode import runs at a time. A second one stops with an "already running" message.

## Automatic import

By default, OMMS waits about 30 seconds after OpenCode starts. It then saves a cutoff for OpenCode and imports earlier turns across projects whose directories resolve.

- It skips exchanges that live capture already saved, by checking the stored entry IDs.
- Later starts resume pending work with the same cutoff and ledger. Live capture handles newer turns.
- It reads a private database snapshot while OpenCode is running.
- Use a manual command for custom databases, maps, or another date range.
- Automatic import makes model calls. To prevent it, set `"autoBackfill": false` in the global config before you start OpenCode.

`opencodeBackfillModel` chooses the backfill model:

- `"inherit"` (default) uses the configured OpenCode host model, then the saved external API, then OpenCode's configured default model.
- `"external"` uses the external API.
- `provider/model` uses another signed-in model for backfill only. The provider must be connected.
- A missing model records an error. It does not change the live-capture model.

On the Memory page you can:

- See the cutoff, progress, and errors.
- **Pause** and **Resume** the backfill, and watch its progress bar and minutes left.
- Manage saved directory maps (`importPathMaps`) in **Resolve missing project folders**. Review suggestions before saving. Global maps apply to every host's next import.

See [Memory: Automatic import](../web-ui/web-ui-memory.md#automatic-import) for details.

- With `opencodeBackfillModel` set to `"external"`, **Resume** works in the login web app with no host open.
- A paused backfill stays paused across OpenCode starts until you resume it.
- One OpenCode import runs at a time, whether from a backfill, the page, a slash command, or the CLI.

## Web import

Open **Memory**, then the **OpenCode** card, and select **Import new chats**. It previews every OpenCode session not yet imported, in all projects, with both **Project memories** and **User profile** selected, then asks in a dialog. See [Import new chats](../web-ui/web-ui-memory.md#import-new-chats). User profile learns preferences, patterns and workflows. Deselect an output to skip it; at least one must remain selected.

**Customise** holds the scope, session list (with each session's OpenCode title), import model, preview and **Start import**, which opens the same dialog. Standalone web imports use **Saved external API**; connected OpenCode web models retain their existing availability rules.

The server runs Pi, OpenCode, then Claude Code, waiting for each host's memory and profile phases. A failed child stops later hosts. Safe cancellation preserves completed results and prevents queued work. Refresh lists and preview before retrying. Existing ledgers skip completed work; after a server restart the group requires a fresh preview and confirmation.

Historical host badges describe latest coverage separately from grouped results. A badge alone does not establish group success. See [Memory: Import chat history](../web-ui/web-ui-memory.md#import-chat-history) for estimates, progress and source snapshots. CLI and in-session commands remain unchanged.

## From a terminal

The same import runs outside OpenCode. It then has no session model, so it calls the external model saved in OMMS (`memoryProvider`, `memoryModel`, and its credentials):

```bash
npx om-memory-system import-opencode-history --dry-run
npx om-memory-system import-opencode-history
```

To use a different external model for one run, pass its settings. Keep the key in an environment variable, not in the command:

```bash
export OMMS_IMPORT_KEY='your-key'
npx om-memory-system import-opencode-history \
  --provider openai-chat --model 'your-smaller-model-id' \
  --api-url 'https://your-provider.example/v1' --api-key-env OMMS_IMPORT_KEY
```

- `--api-url` is required when `--provider` differs from the saved provider, except for `orcarouter`.
- The terminal command prints `Import model: provider/model` before it starts.
- Pi history imports the same way with `import-pi-history`.

## Options

The OpenCode and Pi commands take the same options, in a session or a terminal. [cli.md](../features/cli.md#import-options) has the full table.

- A value may follow its flag or use `--flag=value`. Quote values that contain spaces.

| Flag                                | Effect                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------- |
| `--dry-run`                         | Preview with no model calls or writes.                                                |
| `--model <provider/id>`             | In a session: use this connected model instead of the session's.                      |
| `--scope <scope>`                   | `current-project` (default) or `all-projects`.                                        |
| `--project <dir>`                   | Project for `current-project` scope. Default: the working directory.                  |
| `--session <id>`                    | Import one top-level session.                                                         |
| `--since <date>`, `--until <date>`  | Include work units inside these dates, inclusive.                                     |
| `--max-sessions <n>`                | Read at most this many sessions, oldest first.                                        |
| `--map <old>=<new>`                 | Remap a missing session directory for this run. Adds to `importPathMaps`. Repeatable. |
| `--db <path>`                       | Read this OpenCode SQLite database.                                                   |
| `--skip-memories`                   | Save no memories.                                                                     |
| `--skip-profile`                    | Record no profile prompts.                                                            |
| `--skip-skills`                     | Record no skill turns. Skill turns are recorded only while `skillLearning` is on.     |
| `--profile-batch <n>`               | Analyse this many prompts per profile batch. Default: 50.                             |
| `--force`                           | Reprocess memory work units and profile prompts with final ledger states.             |
| `--help`                            | Show command help.                                                                    |
| `--provider <type>`, `--model <id>` | Terminal only: choose an external provider and model id for this run.                 |
| `--api-url <url>`                   | Terminal only: the endpoint for this run.                                             |
| `--api-key-env <name>`              | Terminal only: read this run's API key from an environment variable.                  |

- Dates use ISO 8601 or epoch milliseconds.
- A bare date such as `2026-03-31` in `--until` covers that whole day.
- The importer does not save model choices to the configuration.

## How it works

1. The importer reads top-level sessions from the database, oldest first. See [Database tables](#database-tables). If a `-wal` file exists, it reads a temporary copy of the database and its WAL. Turns that OpenCode has not yet checkpointed are then included. The copy is deleted afterwards. OpenCode's own files stay unchanged.
2. Child sessions (subagents) are folded into their parent. Sessions that OMMS created for its own model calls are skipped.
3. Each session's directory resolves to a project through the same project identity as live capture. Imported memories land in the namespace you already use. See [Project resolution](#project-resolution).
4. Each user prompt becomes one work unit with its assistant text and tool inputs. Reasoning, synthetic messages, and tool outputs are left out. Tool inputs are shortened.
5. Every unit goes through the live-capture pipeline: privacy filter, extraction, dedup, embedding, and storage. Provenance records `host=opencode`, `sourceType=history-import`, the session id, source file, and timestamps.
6. Each past prompt is recorded once for profile learning. It is then analysed in batches to create or update your user profile.

### Database tables

OpenCode 2.x stores sessions in the tables `session_v2` and `session_message`. The message content sits in the `data` column of `session_message`. The importer reads these tables first.

- A `user` message starts a work unit. Its text is the prompt.
- An `assistant` message adds its text and its tool calls to the unit.
- A `synthetic` or `compaction` message ends the unit. OMMS context that was added to a session never becomes a prompt or a reply.
- Other message types, such as `system` and `idle`, are ignored.
- A session with a `parent_id` is a subagent session. It is folded into its parent.

Older OpenCode versions used the tables `session`, `message` and `part`. The importer reads a session from these tables only when `session_v2` has no row with the same id. A copy of the database that was made before the OpenCode upgrade still imports this way. A session is read from one set of tables only.

If the database has neither set, the import stops with an error that names the missing tables. It writes nothing.

### Project resolution

The importer takes each session's recorded directory.

1. If the directory still exists, it sets the project identity.
2. For a deleted worktree, a `--map` or saved `importPathMaps` entry comes first.
3. Next, OpenCode's recorded project worktree is used, if it is usable.
4. Otherwise the directory is unresolved. It appears in the report and its sessions are skipped.

The root directory `/` is never a project fallback.

## What replaces the old scripts

| Old script             | Built-in step                                                      |
| ---------------------- | ------------------------------------------------------------------ |
| `backfill-memories.py` | Extract and store memories from past exchanges.                    |
| `backfill-profile.py`  | Record your past prompts for profile learning.                     |
| `build-profile.py`     | Analyse those prompts in batches and create or update the profile. |

The import runs all three steps by default. Use `--skip-memories` or `--skip-profile` when you only need one result.

## Skill turns

While `skillLearning` is on, the import also records each turn it reads into `skills.db`. It records turns that the import ledger marks as handled and turns that live capture saved. The memory ledger does not change for these turns. A turn that live capture recorded is not recorded again.

```bash
om-memory-system import-opencode-history --scope all-projects --dry-run   # count the turns to record
om-memory-system import-opencode-history --scope all-projects --skip-memories --skip-profile
```

- The second command records skill turns only. It makes no model call and needs no provider.
- A skill-turns-only run also records sessions whose project folder no longer exists, under the recorded folder path. A run that saves memories or profile prompts still skips them until you map the folder with `--map`.
- `--skip-skills` records no skill turns.
- To record past turns from every host at once, run `om-memory-system skills record-past --yes`. See [CLI: Record past turns](../features/cli.md#record-past-turns).

## Cost

- A real import makes one model call per work unit, plus one per profile batch.
- Non-technical units return `skip` after one call.
- Each stored memory is embedded with your embedding model (local or remote), as live capture does.
- Run `--dry-run` first. It reports units per project and pending profile prompts before any spend.

## Rerun, recover and undo

The importer records work unit outcomes in `<storagePath>/import-ledger.db`.

- A rerun skips handled memories and removes duplicate profile prompts.
- OpenCode units match the ledger by session id and user message id. The id of the last answering message is not part of the match, because OpenCode can delete old messages. A unit that an earlier import saved from the older tables is therefore not saved again.
- Pi and Claude Code units match by their full key.
- Failed work stays retryable.
- If a process stops after a memory write but before the ledger update, the next run checks the stored import identifier. It does not create a duplicate.
- A failed profile batch keeps its prompts for the next run.

There is no undo command. To be able to roll back:

1. Back up the OMMS data directory before a real import.
2. To undo the import, restore that backup. This removes its memories, prompts, profile changes, and ledger entries.

Restoring also removes any OMMS data written after the backup. Do not delete ledger entries on their own: a rerun can then create duplicate memories.

## Inspecting import status

The ledger is at `<storagePath>/import-ledger.db`. Each run's counts appear in the command report. To inspect each key:

```bash
sqlite3 ~/.omms/data/import-ledger.db \
  "SELECT status, COUNT(*) FROM import_ledger WHERE key LIKE 'opencode:%' GROUP BY status"
```

See [cli.md](../features/cli.md) for the terminal command and [opencode-adapter.md](../hosts/opencode-adapter.md) for how the plugin captures new work.
