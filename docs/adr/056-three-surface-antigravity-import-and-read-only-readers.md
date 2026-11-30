# 056. Three-surface Antigravity import and strictly read-only session readers

Date: 2026-11-30
Status: Accepted

## Context

Google Antigravity stores session state across three separate app data directories under `~/.gemini/`: `antigravity-cli` (step-by-step JSONL transcripts + `history.jsonl`), `antigravity` App 2.0 (`brain/<id>/*.md` artefacts + `conversation_summaries.db`, no `history.jsonl`), and `antigravity-ide` (`conversation_summaries.db` with uncheckpointed WAL and `conversations_fts` chunks). Previously, workspace resolution only consulted hook records and `history.jsonl`, transcripts required JSONL files, and Pi's importer called `SessionManager.open()`, which writes session headers, trailing newlines, and v1/v2 migrations back to source files.

## Decision

1. Resolve Antigravity workspaces in priority order: live hook records, then `history.jsonl`, then WAL-safe read-only snapshots of `<surface>/conversation_summaries.db` (`workspace_uris`).
2. Extract Antigravity conversations using a three-tier fallback per conversation ID (Tier-1 JSONL transcripts > Tier-2 top-level Markdown artefacts > Tier-3 `conversations_fts` chunks) and deduplicate across surfaces by conversation ID keeping the richest content.
3. Keep all SQLite snapshot copying (OpenCode and Antigravity `conversation_summaries.db`) strictly read-only via private temporary snapshots, never touching source `-wal` or `-shm` files.
4. Load Pi JSONL sessions using `readFileSync` + in-memory `parseSessionEntries` and `migrateSessionEntries` rather than `SessionManager.open()`, ensuring source files remain byte-for-byte unchanged (`mtime`, size, and SHA-256).

## Consequences

- Antigravity history import covers CLI, App 2.0, and IDE sessions uniformly while never mutating host files or databases.
- Pi and Antigravity importers work safely even on read-only fixtures or active IDE/App WAL databases.
