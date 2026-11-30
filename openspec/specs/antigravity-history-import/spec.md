# antigravity-history-import Specification

## Purpose

Defines how OMMS reads past Google Antigravity conversations and imports them into the shared store, from the terminal, the web app and the automatic backfill.

## Requirements

### Requirement: Antigravity transcripts are read by one shared reader

OMMS SHALL read Antigravity conversations across `antigravity`, `antigravity-cli`, and `antigravity-ide` under `~/.gemini` (or `--root`), deduplicating by `conversationId` in favour of the richest source. Live capture and history import SHALL share one reader and SHALL NOT write to any Antigravity file, database, or `-wal`/`-shm`.

#### Scenario: All three surfaces

- **WHEN** `antigravity-cli`, `antigravity`, and `antigravity-ide` all hold conversations
- **THEN** discovery SHALL read all three surface folders without modifying any Antigravity file or database

#### Scenario: Same conversation across two surfaces

- **WHEN** the same `conversationId` has a JSONL transcript in one surface and only Markdown artefacts in another
- **THEN** discovery SHALL keep one entry using the JSONL transcript

### Requirement: The reader falls back to the short transcript

When `transcript_full.jsonl` is missing, the reader SHALL read `transcript.jsonl` in the same folder and SHALL decode tool call inputs that it stores as JSON-encoded strings.

#### Scenario: Only the short transcript exists

- **WHEN** a logs folder holds `transcript.jsonl` and no `transcript_full.jsonl`
- **THEN** the reader SHALL read `transcript.jsonl`
- **AND** a tool input stored as `"\"ls -la\""` SHALL read as `ls -la`

### Requirement: The Antigravity reader builds one unit per user turn

The reader SHALL build one work unit per user input step that led to an agent reply or tool work, oldest first. A unit SHALL hold the user text inside the `<USER_REQUEST>` wrapper without the `<ADDITIONAL_METADATA>` block, the reply text, the tool calls with bounded inputs, the step ids and the step timestamp. The reader SHALL skip tool output, system messages, checkpoints, model thinking, unknown step types and lines it cannot parse, and SHALL count the skipped lines.

#### Scenario: A turn with tool use

- **WHEN** the reader loads a transcript where one user input led to three tool calls and a final reply
- **THEN** it SHALL return one work unit with that input, the reply text and the three tool calls

#### Scenario: An unknown step type

- **WHEN** a line holds a step type the reader does not know
- **THEN** the reader SHALL skip that line and continue

#### Scenario: A conversation with no transcript

- **WHEN** a brain folder holds neither `transcript_full.jsonl` nor `transcript.jsonl`
- **THEN** the import SHALL skip that conversation and count it as "no transcript"

### Requirement: Each Antigravity conversation is tied to a project folder

The importer SHALL resolve a conversation's workspace in order: a live hook record for that `conversationId`, `workspace` in `<appDir>/history.jsonl`, then decoded `workspace_uris` from a read-only snapshot of `<appDir>/conversation_summaries.db`. Unresolved conversations SHALL appear in the missing-folder list and use directory maps.

#### Scenario: CLI history names the workspace

- **WHEN** `antigravity-cli/history.jsonl` maps conversation `X` to `/work/app`
- **THEN** the import of `X` SHALL save its memories to the project of `/work/app`

#### Scenario: App or IDE summary database names the workspace

- **WHEN** `antigravity` or `antigravity-ide` has no `history.jsonl` and `conversation_summaries.db` records `["file:///work/app"]` for conversation `X`
- **THEN** importing `X` SHALL resolve `/work/app` without writing to `conversation_summaries.db` or its `-wal`/`-shm` files

#### Scenario: Folder unknown

- **WHEN** no hook record, `history.jsonl`, or `conversation_summaries.db` row names a workspace for conversation `Y`
- **THEN** `Y` SHALL show under sessions that need a folder in `/memory/antigravity`
- **AND** the import SHALL NOT save memories for `Y` until the user picks a folder

### Requirement: Antigravity history can be imported from the terminal

`om-memory-system import-antigravity-history` SHALL import Antigravity transcripts with the shared import options. `--root` SHALL name the Gemini folder and SHALL default to `~/.gemini`. The import SHALL use the shared importer, its ledger and the capture pipeline, with host `antigravity` and source type `history-import`. It SHALL need the external API, or `--provider`, `--api-url` and `--api-key-env`, like the other terminal imports.

#### Scenario: No external API

- **WHEN** the external API is not set up and the user runs `import-antigravity-history` without `--provider`
- **THEN** the command SHALL stop before any model call and SHALL name the missing setting

### Requirement: Antigravity imports are idempotent

Reruns of an Antigravity import SHALL be idempotent and failed units SHALL be retryable. Turns that live capture already saved SHALL be skipped by their step ids.

#### Scenario: Rerun after a full import

- **WHEN** the user runs `import-antigravity-history` twice with no new conversations
- **THEN** the second run SHALL make no model calls and SHALL save nothing

#### Scenario: Live capture already saved a turn

- **WHEN** live capture saved step `c1:4` and the import reads the same conversation
- **THEN** the import SHALL skip that turn

### Requirement: Antigravity history is imported from the web app and backfilled automatically

The web import, the grouped **Import all hosts** run and the automatic backfill SHALL include Antigravity through the host registry, with the same readiness checks, preview, cost confirmation, pause and resume as Claude Code. Antigravity backfill SHALL use the external API only.

#### Scenario: Automatic backfill

- **WHEN** automatic import is on, the external API is set up, and Antigravity has unimported conversations
- **THEN** the backfill SHALL import them and the Antigravity card SHALL show progress

#### Scenario: External API missing

- **WHEN** the external API is not set up
- **THEN** the Antigravity card SHALL read `Stopped` with the reason, the same as Claude Code

### Requirement: Antigravity Markdown artefacts are imported when no JSONL transcript exists

When a `brain/<conversationId>` folder has no `transcript_full.jsonl` or `transcript.jsonl`, the reader SHALL import top-level Markdown artefacts (`*.md`) and optional `*.md.metadata.json` metadata as deterministic work units keyed as `<conversationId>:artifact:<filename>`.

#### Scenario: App conversation with Markdown plans only

- **WHEN** `antigravity/brain/c1` has `task.md` and `walkthrough.md` and no `.system_generated/logs/` JSONL file
- **THEN** the reader SHALL emit deterministic work units for those artefacts with `sourceEntryIds` holding `c1:artifact:task.md` and `c1:artifact:walkthrough.md`

### Requirement: Antigravity summary database fallback when no brain files exist

When a conversation in `<appDir>/conversation_summaries.db` has neither a JSONL transcript nor top-level Markdown artefacts, the reader SHALL extract bounded fallback work units from `conversations_fts` (`user_body`, `agent_body`, `title`) using a read-only database snapshot, keyed as `<conversationId>:fts:<chunk_index>`.

#### Scenario: IDE conversation present only in the summary database

- **WHEN** `antigravity-ide/conversation_summaries.db` holds FTS chunks for conversation `c2` and `brain/c2` has no JSONL or Markdown files
- **THEN** the reader SHALL emit work units keyed `c2:fts:<chunk_index>` without modifying the source database

### Requirement: Antigravity parser preserves full user requests and tool paths

The Antigravity parser SHALL match the outermost `<USER_REQUEST>` wrapper so embedded closing tags do not truncate prompts, and SHALL populate `call.path` on extracted tool calls via the shared `readToolPath` helper.

#### Scenario: Prompt containing a literal closing tag

- **WHEN** a `USER_INPUT` step holds `<USER_REQUEST>Explain </USER_REQUEST> handling</USER_REQUEST>`
- **THEN** the extracted prompt SHALL keep the full text inside the outer wrapper

#### Scenario: Tool call with a path argument

- **WHEN** an Antigravity `PLANNER_RESPONSE` includes a tool call targeting `src/app.ts`
- **THEN** the captured tool call SHALL record `path: "src/app.ts"`
