# Spec Delta

## MODIFIED Requirements

### Requirement: Antigravity transcripts are read by one shared reader

OMMS SHALL read Antigravity conversations across `antigravity`, `antigravity-cli`, and `antigravity-ide` under `~/.gemini` (or `--root`), deduplicating by `conversationId` in favour of the richest source. Live capture and history import SHALL share one reader and SHALL NOT write to any Antigravity file, database, or `-wal`/`-shm`.

#### Scenario: All three surfaces

- **WHEN** `antigravity-cli`, `antigravity`, and `antigravity-ide` all hold conversations
- **THEN** discovery SHALL read all three surface folders without modifying any Antigravity file or database

#### Scenario: Same conversation across two surfaces

- **WHEN** the same `conversationId` has a JSONL transcript in one surface and only Markdown artefacts in another
- **THEN** discovery SHALL keep one entry using the JSONL transcript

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

## ADDED Requirements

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
