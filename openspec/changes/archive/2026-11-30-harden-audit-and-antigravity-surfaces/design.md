# Design

## Context

See [proposal.md](./proposal.md) for the full problem statement and scope. This change spans security boundaries, read-only host data readers, three-surface Google Antigravity session support, memory space isolation, host parity, frontend React state correctness, and codebase modularity ratchets.

Constraints from `AGENTS.md`:

- Never write to OpenCode's database (`opencode.db`, `-wal`, `-shm`), Pi session files, or any Antigravity surface folder/database (`conversation_summaries.db`, `-wal`, `-shm`).
- Shared layers (`src/core/`, `src/services/`, `src/importer/`) must not import host adapters or compare host IDs directly; host facts stay in `HOSTS`, `HOST_INFO`, `HOST_IMPORTERS`, and `live-model-choice.ts`.
- Keep `.ts`/`.tsx` files in `src/` and `web/src/` at or below 500 lines (translation tables under `web/src/lib/i18n/` exempt).

## Goals / Non-Goals

**Goals:**

- Close every critical, high, and medium security vulnerability and data-corruption bug identified in the repository audit.
- Support discovery, workspace resolution, and history import across all three Google Antigravity surfaces (`antigravity-cli`, `antigravity` App 2.0, and `antigravity-ide`) safely and without duplicates.
- Eliminate cross-space handle leaks, background job races, and frontend async/space-switch state staleness.
- Restore structural boundaries across all four hosts (`opencode`, `pi`, `claude-code`, `antigravity`) and remove high-volume duplication without breaking existing external contracts.

**Non-Goals:**

- Changing the default local embedding runtime away from `llama.cpp`.
- Modifying checksum-pinned experiment data or scripts under `experiments/`.
- Redesigning the visual layout or adding new user-facing pages beyond fixing existing views and adding three-surface Antigravity import support.

## Decisions

### 1. Three-Surface Antigravity Session Architecture

Observed on disk across the three Antigravity surfaces under `~/.gemini`:

| Surface                                            | App Folder        | Workspace Source(s)                                                                   | Conversation Content Formats                                                                                |
| -------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Antigravity CLI                                    | `antigravity-cli` | Live hook DB (`antigravity-workspaces`), `history.jsonl`, `conversation_summaries.db` | `.system_generated/logs/transcript_full.jsonl` / `transcript.jsonl`, `brain/<id>/*.md`, `conversations_fts` |
| Antigravity App (2.0)                              | `antigravity`     | Live hook DB, `conversation_summaries.db` (`workspace_uris`, no `history.jsonl`)      | `brain/<id>/*.md` (`*.md.metadata.json`), `.system_generated/logs/*.jsonl`, `conversations_fts`             |
| Antigravity IDE (`--app_data_dir antigravity-ide`) | `antigravity-ide` | Live hook DB, `conversation_summaries.db` (`workspace_uris`, no `history.jsonl`)      | `.system_generated/logs/*.jsonl`, `brain/<id>/*.md`, `conversations_fts`                                    |

**Decisions:**

1. **Shared read-only SQLite snapshot reader (`src/importer/sqlite-snapshot.ts`)**: Extract the temp-directory WAL-clone / `?immutable=1` pattern from `opencode-snapshot.ts` so both OpenCode (`opencode.db`) and Antigravity (`conversation_summaries.db`) use one tested read-only SQLite opener. When `-wal` or `-journal` exists, copy DB + WAL/SHM to a private `0o700` temp snapshot; otherwise open `?immutable=1` and re-verify file stamp on reads. Never open Antigravity's live database read-write.
2. **Workspace resolution precedence**: Resolve `cwd` per `conversationId` in order: (a) live hook record (`antigravity-workspaces`), (b) `<appDir>/history.jsonl`, (c) `conversation_summaries.workspace_uris` decoded from JSON string arrays of `file://` URIs via `fileURLToPath`.
3. **Three-tier content extraction & cross-surface deduplication**:
   - **Tier 1 (JSONL logs)**: `transcript_full.jsonl`, falling back to `transcript.jsonl`, yielding turns keyed as `<conversationId>:<step_index>`.
   - **Tier 2 (Markdown artefacts)**: When neither JSONL transcript exists, read top-level `brain/<id>/*.md` (plans, task lists, walkthroughs, excluding `.system_generated/`, `.user_uploaded/`, and `scratch/`) and optional sibling `*.md.metadata.json` (`summary`, `updatedAt`, `artifactType`). Emit one structured unit per artefact keyed deterministically as `<conversationId>:artifact:<filename>` so reruns are idempotent and artefacts arriving after an initial import do not collide.
   - **Tier 3 (FTS summary fallback)**: When neither JSONL nor top-level Markdown artefacts exist on disk, query `conversations_fts` (`chunk_index >= 0`, paired with chunk `title`, `user_body`, `agent_body`) from the read-only `conversation_summaries.db` snapshot, emitting units keyed as `<conversationId>:fts:<chunk_index>`.
   - **Deduplication**: If the same `conversationId` appears in more than one surface folder, select the richest tier (`JSONL > Markdown artefacts > FTS`), merging workspace hints across surfaces. Keep `ANTIGRAVITY_APP_FOLDERS = ["antigravity", "antigravity-cli", "antigravity-ide"]` closed for live hook path validation (`antigravity-transcript-path.ts`).

### 2. Security Policy & Route Middleware

- **Declarative web route wrapper (`src/services/web-server/route-policy.ts`)**: Replace ad-hoc checks scattered across `settings-routes.ts`, `settings-api.ts`, `memory-api.ts`, and `space-transfer-routes.ts` with a small wrapper declaring `{ loopbackOnly, requireAuth, requireLocalToken, maxBodyBytes, parseJson }`. This guarantees `POST /api/settings/external-api/test`, `POST /api/settings/external-api/key`, `POST /api/settings/imports/sources/validate`, and sensitive host-level keys in `PATCH /api/settings` cannot bypass loopback + local-token enforcement.
- **Project config allowlist (`src/config.ts`)**: Replace the fragile denylist (`delete projectOverrides.webServerAutoStart`, etc.) with an explicit `PROJECT_CONFIG_ALLOWLIST` so any future global-only security key (`webServerHost`, `webServerPort`, `webServerApiToken`, `webServerAuthPassword`, `webServerAuthUsername`, key/URL settings) is automatically blocked from project configs.
- **DNS rebinding protection (`serve-fetch.ts`)**: Validate the raw HTTP `Host` header before constructing `Request`: on loopback binds allow only `localhost`, `127.0.0.1`, `[::1]`, or the configured IP; on explicit non-loopback binds allow the configured bind host.
- **Backup manifest & export hardening**: Validate backup manifest paths with `isSafeRelativePath` (no leading `/`, no `..`, `lstatSync` rejecting symlinks, `resolve()` + `relative()` containment check). Write HTTP exports inside `mkdtempSync` (`0o700`) with `mode: 0o600`.
- **Launcher safety & DOMPurify**: Replace `shell: true` in `bin/omms-launch.mjs` and `src/cli/host-setups.ts` with direct `node` execution (`npx-cli.js` or `execPath`) so Windows `cmd.exe` never parses tool arguments. Lock `DOMPurify.sanitize` in `web/src/lib/markdown.ts` to an explicit safe Markdown tag/attribute allowlist with `ALLOW_DATA_ATTR: false`.

### 3. Read-Only Pi Loader & Importer Ledger Fixes

- **Pi JSONL loader (`src/importer/session-loader.ts`)**: Replace `SessionManager.open(file)` (which hardcodes `persist = true` and rewrites/appends source files on disk) with a read-only loader using `readFileSync` + Pi's in-memory `parseSessionEntries` / `migrateSessionEntries` (or a pure in-memory branch walker when legacy entries need migration), guaranteeing source files stay untouched.
- **Ledger correctness (`src/importer/importer.ts`, `src/services/storage/import-ledger.ts`)**: Skip `findLiveCapturedEntryIds` and `lookupExistingMemory` when `filters.force` is true; check actual shard existence for `storageAccessible`; write complete unit metadata on crash reconciliation; and pass total discovered units (plus host scoping) into `handledSessionIds()` so partial or still-growing sessions are never hidden as 100% handled.

### 4. Memory Space Isolation & Lifecycle Coordination

- **Complete `resettable()` coverage**: Register `memoryClient` (`src/services/client.ts`), `stores` (`src/services/chat/chat-runtime.ts`), `category-cleanup-job.ts`, `embedding-change.ts` state, and the four `prepared` table caches with `resettable()`.
- **Space-generation guards**: Export a monotonic `spaceGeneration()` counter from `store-handles.ts` (incremented on every `resetStoreHandles()`). Async initialisers (`ready.ts`, `shard-manager.ts`, `user-prompts.ts`, `ai-sessions.ts`, `user-profile-manager.ts`) and long-running background passes (`auto-cleanup.ts`, `tag-migration.ts`) capture the generation at start and abort before storing handles or writing DBs if the generation changed. `POST /api/spaces/:id/switch` refuses or cancels active imports/re-embeds/cleanups cleanly.
- **Atomic lock stealing & server cleanup**: Share the hard-link tombstone lock-stealing helper from `registry-store.ts` with `cross-process-write-lock.ts` and `operation-lock.ts`. Wire `stop()` handles from hook retry workers and `web-review.ts` into `WebServer.stop()`, add `SIGKILL` fallback to `web-update-runtime.ts` `killTree`, and attach stream `'error'` handling in `serve-fetch.ts`.

### 5. Modularity, Host Parity, Web UI & Guardrails

- **Extract `src/services/hooks/`**: Move live HTTP hook endpoints, transcript path guards, and `hook-capture-queue.ts` out of `src/importer/` into `src/services/hooks/`, merging duplicated Claude/Antigravity helpers.
- **Host parity**: Register Pi's host profile model via `registerHostProfileModel()`, guard Pi profile learning with `CONFIG.autoCaptureEnabled`, pass `{ ...CONFIG }` snapshots, and align Pi's 90s capture timeout and HTTP retry metadata with OpenCode. Track OpenCode V2 idle timers per `sessionID` in a `Map` and release all timers/handles on `dispose()`.
- **Web UI**: Eliminate the 14x `/api/settings` fetch fan-out via a single shared snapshot store (`useSettingsSnapshotStore`); use `createLatestGate` across explorer, chat, memorisation search, and cleanup polling; reset all space-scoped UI state (`selectedKeyword`, `selectedIds`, `migrationNeeded`, keyed `ProfileView`/`SettingsView`/dialogs) on `spaceEpoch`; move `Pager`/`ItemCard` outside `ProfileView`; fix `App.tsx` 30s interval refs and `bulkDelete()` error reporting.
- **Guardrails**: Drive adapter-leak, SDK, and bundle boundary tests directly from `HOSTS` (covering Antigravity); check host-keyed object literals in `host-branch-boundary.test.ts`; add a shrink ratchet to `file-size-ceiling.test.ts` and split `useMemoriesExplorer.ts` and `importer.ts` (`pi-import.ts`); add `(cd web && bunx tsc --noEmit)` to `bun run typecheck`; add structural JSON fallback to `validate-antigravity-plugin.mjs`; run `hooks/*.test.ts` in CI; type `MergeableItem` in `user-profile/` to drop `as any` casts.

## Risks / Trade-offs

- **Large refactor surface in one OpenSpec** -> Organise `tasks.md` into independent, testable batches (Security -> Antigravity 3-Surface & Importer -> Space Isolation & Locking -> Host Adapters & Web UI -> Modularity & Guardrails) and require regression tests per batch before running `bun run ci:local`.
- **Project config allowlist breaking an undocumented project setting** -> Build the allowlist from all non-security keys currently tested in `tests/config*.test.ts` and documented in `docs/`, logging ignored global-only keys clearly on load.
- **Antigravity Markdown/FTS unit schema differences** -> Keep `ImportWindow` unchanged; format Markdown artefacts and FTS chunks cleanly with deterministic `userEntryId`/`sourceEntryIds` so `captureConversation` and `import-ledger.db` handle them identically to JSONL turns.
- **Pi JSONL reader compatibility with v1/v2 Pi sessions** -> Reuse Pi's pure entry parsing/migration functions in memory and test against real v1, v2, empty, and non-newline-terminated session fixtures with checksum invariance assertions.

## Migration / Verification Plan

1. Implement batch by batch inside the feature worktree, writing failing regression tests before each fix per repo guidelines.
2. Update `docs/` (`antigravity-adapter.md`, `antigravity-history-import.md`, `shared-core.md`, `ci.md`), add ADR/TDR records for three-surface Antigravity import and security policy updates, and clean personal identifiers from `AGENTS.md`, TDR-042, and test fixtures (leaving `experiments/` intact).
3. Verify with `bun run check`, `bun run build`, `bun run check:package`, `bun run ci:local`, and `bash scripts/test-claude-mod.sh` (plus `openspec validate "harden-audit-and-antigravity-surfaces" --strict`).
