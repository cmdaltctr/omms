# antigravity-history-import Specification

## Purpose

Defines how OMMS reads past Google Antigravity conversations and imports them into the shared store, from the terminal, the web app and the automatic backfill.

## Requirements

### Requirement: Antigravity transcripts are read by one shared reader

OMMS SHALL read Antigravity transcripts from `<root>/<app data folder>/brain/<conversationId>/.system_generated/logs/transcript_full.jsonl`. The root SHALL default to `~/.gemini`, and the app data folders SHALL be `antigravity`, `antigravity-cli` and `antigravity-ide`. Live capture and the history import SHALL use the same reader. Fixture transcripts saved in the repository SHALL cover it. OMMS SHALL NOT write to any Antigravity folder.

#### Scenario: All three surfaces

- **WHEN** `~/.gemini/antigravity-cli/brain/` and `~/.gemini/antigravity/brain/` both hold transcripts
- **THEN** the import SHALL list the conversations from both folders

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

The importer SHALL take a conversation's project folder from, in order: the workspace that a live Antigravity hook recorded for that conversation id, then the `workspace` for that conversation id in `<app data folder>/history.jsonl`. A conversation with neither SHALL show under the host's sessions that need a folder and SHALL use the directory maps.

#### Scenario: CLI history names the workspace

- **WHEN** `antigravity-cli/history.jsonl` maps conversation `X` to `/work/app`
- **THEN** the import of `X` SHALL save its memories to the project of `/work/app`

#### Scenario: Folder unknown

- **WHEN** no hook record and no history line names a folder for conversation `Y`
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
