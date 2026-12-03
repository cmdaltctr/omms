# Antigravity Historical Conversation Import

Import your existing Google Antigravity conversations into the shared memory store.
OMMS only reads the Antigravity files. It never changes them.

- One import reads the three Antigravity app data folders (`antigravity`, `antigravity-cli`, and `antigravity-ide`): CLI transcripts, App 2.0 Markdown artefacts, and IDE `conversation_summaries.db` summaries/FTS chunks (via WAL-safe read-only snapshots), deduplicated by conversation ID.
- By default, OMMS also imports older conversations automatically after an Antigravity conversation starts. See [Automatic import](#automatic-import).
- The terminal command below gives you a manual preview and control over scope and maps.
- The Memory page offers reviewed single-host and selected-host imports. See [Web import](#web-import).

Antigravity has no in-session command surface, so there is no slash command.
Every Antigravity import uses the external API, the same as Claude Code. The
hooks cannot call the Antigravity model.

Verified against agy 1.5.19. See [Antigravity adapter](../hosts/antigravity-adapter.md)
for the tested files and hook payloads.

## Quick start

1. Go to the project folder you want to import for.
2. Run a dry run. It reports what would happen, makes no model calls, and writes nothing.

   ```bash
   cd ~/code/my-project
   om-memory-system import-antigravity-history --dry-run
   ```

3. When the numbers look right, run the import with the saved external API.

   ```bash
   om-memory-system import-antigravity-history
   ```

By default:

- OMMS reads conversations from `~/.gemini`. `--root` sets another Gemini folder for one import.
- Only conversations of the current project are imported. See [Project folder lookup](#project-folder-lookup).
- Extraction and profile learning use the saved external API (`memoryProvider`, `memoryModel`, `memoryApiUrl`, `memoryApiKey`).

To use another external model for one run, pass its settings. Keep the key in
an environment variable, never on the command line:

```bash
export OMMS_IMPORT_KEY='your-key'
om-memory-system import-antigravity-history --scope all-projects \
  --provider openai-chat --model 'your-smaller-model-id' \
  --api-url 'https://your-provider.example/v1' --api-key-env OMMS_IMPORT_KEY
```

Before a real import starts, the command prints `Import model: provider/model`.
When the external API is not set up and you give no `--provider`, the command
stops before any model call and names the missing setting.

## Command reference

`import-antigravity-history` takes the same options as the other terminal
imports. The full table is in [cli.md](../features/cli.md#import-options). Only the source
flag differs: Antigravity reads its conversations from `--root`.

```text
om-memory-system import-antigravity-history [options]

  --dry-run                 Preview counts; no model calls or writes
  --model <id>              Model id (default: saved memoryModel)
  --provider <type>         Provider type (default: saved memoryProvider)
  --api-url <url>           Endpoint; required when --provider differs from the saved one
  --api-key-env <name>      Read the API key from this environment variable
  --scope <scope>           current-project (default) or all-projects
  --project <dir>           Project for current-project scope (default: working directory)
  --session <id>            Import one conversation
  --since <date>            Inclusive start (ISO 8601 or epoch ms)
  --until <date>            Inclusive end; a bare date covers the whole day
  --max-sessions <n>        Read at most n conversations, oldest first
  --map <old>=<new>         Map a recorded directory that no longer exists (repeatable)
  --root <dir>              Antigravity data folder (default ~/.gemini)
  --skip-memories           Save no memories
  --skip-profile            Record no profile prompts
  --skip-skills             Record no skill turns (recorded only while skillLearning is on)
  --profile-batch <n>       Prompts per profile analysis batch (default: 50)
  --force                   Reprocess already-handled memory units and profile prompts
  --help                    Show this help
```

- `--root` is the Gemini folder that holds the `antigravity`, `antigravity-cli` and `antigravity-ide` folders.
- `--session` takes a conversation ID or a transcript file path.
- `--db` is an error on this command.
- A value may follow its flag or use `--flag=value`. Quote values that contain spaces.
- `--since` and `--until` filter on each prompt's timestamp. Both are inclusive.

A dry run over every project:

```bash
om-memory-system import-antigravity-history --dry-run --scope all-projects
```

The report has the same format as the other hosts:

```text
Antigravity history import (dry-run)
  sessions: 8/8 loaded, 0 filtered out
  memory units: 42 pending, 0 already done, 0 imported, 0 skipped, 0 failed
  project /Users/me/code/my-project: 6 sessions, 35 units
  unresolved (no cwd): ~/.gemini/antigravity/brain/<id>/.system_generated/logs/transcript_full.jsonl (use --map)
  profile prompts: 42 pending, 0 recorded, 0 already done; 0 batches, 0 remaining
```

## Automatic import

When `autoBackfill` is on, the web app runs the Antigravity backfill. It starts
after the first Antigravity `SessionStart` hook that reaches the web app after
the web app starts. It works the same way as the Claude Code backfill:

1. The web app waits about 30 seconds.
2. It saves a cutoff for Antigravity on the first run.
3. It imports earlier turns across projects whose folders resolve.

- The web app tries the backfill once per process.
- It skips turns that live capture already saved. See [Idempotency and recovery](#idempotency-and-recovery).
- Later runs resume pending work with the same cutoff and ledger.
- Live capture handles newer turns.
- The import makes model calls. Preview by hand before a large extra import.
- To stop the automatic run, set `"autoBackfill": false` in the global config.

The Antigravity backfill always uses the external API. There is no backfill
model setting for Antigravity.

- When the external API is not fully configured, the run does not start. The Antigravity card reads `Stopped` and names the missing setting.
- The web app does not try again by itself. Set up the external API, then select **Pause** and then **Resume**, or restart the web app.

On the Memory page you can see the Antigravity backfill state, pause and resume
it, and manage saved directory maps. See
[Memory: Automatic import](../web-ui/web-ui-memory.md#automatic-import) for details.

## Web import

Open **Memory**, then the **Antigravity** card, and select **Import new chats**.
It works the same way as the Claude Code import. See
[Import new chats](../web-ui/web-ui-memory.md#import-new-chats).

- The default source is `~/.gemini`. The picker opens there. The source kind is `antigravity-folder`; a web source must be a folder.
- **List sessions** shows dates, conversation IDs and project folders without conversation content.
- Conversations with no known project folder are listed under the sessions that need a folder. See [Project folder lookup](#project-folder-lookup).
- The model remains **Saved external API**, the same as Claude Code.

**All hosts** runs each host in turn: Pi, OpenCode, Claude Code, then Antigravity. See [Memory: Import chat history](../web-ui/web-ui-memory.md#import-chat-history) for call estimates and safe retries.

## Where OMMS reads

Each Antigravity surface keeps its own app data folder under the Gemini folder:
`antigravity` (the App), `antigravity-cli` and `antigravity-ide`. Each
conversation has a folder `brain/<conversationId>/`, and the transcript is in
`.system_generated/logs/` of that folder.

1. OMMS lists every `antigravity*/brain/*` folder under the root.
2. Tier 1 reads `transcript_full.jsonl`. When that file is missing, it reads `transcript.jsonl` in the same folder. In that file each tool input is a JSON-encoded string, so OMMS decodes it. An input that does not decode stays as it is.
3. Tier 2 (when no transcript file exists, common in Antigravity App 2.0) reads top-level `*.md` artefact files under `brain/<conversation-id>/` alongside optional `*.md.metadata.json`, ignoring `.resolved*` backups and hidden files, keyed `<id>:artifact:<filename>`.
4. Tier 3 (when neither transcript nor artefacts exist) reads `conversations_fts` chunks from a read-only WAL-safe snapshot of `<surface>/conversation_summaries.db`, keyed `<id>:fts:<chunk_index>`.
5. Cross-surface duplicates for the same conversation ID prefer the richest available tier (Tier 1 > Tier 2 > Tier 3) while merging known workspace URIs.
6. A brain folder with no transcript, Markdown artefacts, or FTS chunks is skipped and counted as "no transcript".
7. For Tier 1 transcripts, each `USER_INPUT` step starts a new turn. The turn collects the reply text and the tool calls of the `PLANNER_RESPONSE` steps until the next `USER_INPUT` step.
8. Only the text inside the outermost `<USER_REQUEST>` wrapper is user text. The `<ADDITIONAL_METADATA>` block that follows it is left out.
9. A turn with no reply text and no tool call is dropped.
10. Every turn goes through the live-capture pipeline: privacy filter, extraction, deduplication, embedding, and storage.
    - Provenance records `host=antigravity`, `sourceType=history-import`, the conversation ID, the source file, the step IDs, and the prompt timestamp.
11. Each past user prompt is recorded once for profile learning. `--skip-profile` leaves out this step.

Live capture uses the same parser (`src/core/antigravity-conversation.ts`).

## Project folder lookup

The transcript does not name the project folder. OMMS takes it from these
places, in this order:

1. The workspace that a live Antigravity hook recorded for the conversation. The web app keeps these records in `import-ledger.db` in the storage path.
2. The `workspace` for the conversation ID in `history.jsonl` of the same app data folder (`antigravity-cli`). Only lines that hold a `conversationId` can name a conversation. When several lines name it, the last line wins.
3. The `workspace_uris` column in a read-only snapshot of `conversation_summaries.db` (`file://` URIs decoded cleanly), used by App 2.0 and IDE surfaces where `history.jsonl` is absent.
4. Otherwise the conversation has no folder. It is listed under the sessions that need a folder, and the import saves no memories for it.

- `agy -p` (print mode) writes no line to `history.jsonl`. Older CLI lines often hold no `conversationId`.
- A recorded folder that no longer exists is handled with `--map` or a saved directory map. See [Unresolvable directories](#unresolvable-directories).
- OMMS does not guess the folder from the `Cwd` of tool calls. A command can change folder, so a guess could save memories to the wrong project.

## Skipped entries

The reader never turns these into prompts or replies:

| Entry                                        | What happens                                                    |
| -------------------------------------------- | --------------------------------------------------------------- |
| `GENERIC` steps (tool output)                | Left out. Tool output is never stored.                          |
| `SYSTEM_MESSAGE` steps                       | Left out. They include the memories OMMS injected.              |
| `ERROR_MESSAGE` steps                        | Left out.                                                       |
| `CHECKPOINT` steps                           | Left out.                                                       |
| `thinking` in a reply                        | Left out of the turn.                                           |
| Steps of an unknown type                     | Skipped and counted.                                            |
| Lines that are not JSON steps                | Counted as unreadable. The reader continues with the next line. |
| Conversation folders with no transcript file | Skipped and counted as "no transcript".                         |

Tool inputs are cut to 100 characters, the same as the other hosts.

## Skill turns

While `skillLearning` is on, the import also records each turn it reads into
`skills.db`, the same as the other hosts.

```bash
om-memory-system import-antigravity-history --scope all-projects --skip-memories --skip-profile
```

- This command records skill turns only. It makes no model call and needs no external API settings.
- `--skip-skills` records no skill turns.

## Idempotency and recovery

Each work unit gets a fixed key:
`antigravity:<conversation-id>:<user step id>:<last step id>`. A step ID is
`<conversation-id>:<step_index>`. The ledger in the store (`import-ledger.db`
in the storage path) records imported, skipped, and failed states.

- Import twice: the second run makes no model calls and saves nothing.
- A turn that live capture already saved is skipped as `live-captured`, by its step ID.
- Extraction skips are final. Non-technical units never cost model calls again.
- Failures can be retried. Fix the cause and run again.

To inspect the ledger:

```bash
sqlite3 ~/.omms/data/import-ledger.db \
  "SELECT status, COUNT(*) FROM import_ledger WHERE key LIKE 'antigravity:%' GROUP BY status"
```

## Unresolvable directories

Conversations whose folder no longer exists, or whose folder is unknown, are
skipped and listed in the report. To import a conversation whose recorded
folder moved:

```text
--map /old/deleted-worktree-path=/current/main-repo-path
```

- The map target must exist.
- Repeat `--map` for more paths.
- To keep a map for later imports and automatic backfill, save it in `importPathMaps` or Memory's **Resolve missing project folders**.

## Cost

- One model call per work unit, plus one per profile batch.
- Non-technical units return `skip` after one call.
- Run `--dry-run` first. It reports the unit count per project and pending profile prompts before any spend.

## Format changes

The transcript format is internal to Antigravity. A new version can add step
types or change fields.

- Fixture transcripts in `tests/fixtures/antigravity/` pin the agy 1.5.19 format.
- Unknown step types and unreadable lines are skipped, not fatal.
- App 2.0 and IDE sessions without transcripts fall back to `brain/<id>/*.md` artefacts and `conversation_summaries.db` `conversations_fts` chunks. Conversations with none of the three tiers still count as "no transcript".
- If a new version produces far fewer units than expected, open an issue with the Antigravity version.
