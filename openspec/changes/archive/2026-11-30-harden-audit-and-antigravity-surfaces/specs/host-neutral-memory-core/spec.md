# Spec Delta

## MODIFIED Requirements

### Requirement: Capture accepts a normalized host-neutral work unit

Automatic capture SHALL accept a normalized work unit containing visible user, assistant, tool, source-identity, project, session, and provenance data without host SDK objects. Both the shared capture pipeline and every memory add or update write path SHALL strip `<private>` content and skip fully private payloads.

#### Scenario: A host includes hidden reasoning in its native transcript

- **WHEN** the host adapter builds a capture work unit
- **THEN** hidden thinking/reasoning SHALL be excluded before the work unit enters shared extraction
- **AND** the shared pipeline SHALL operate only on the normalized visible content

#### Scenario: Pi or API write contains private tags

- **WHEN** Pi live capture, history import, or `POST /api/memories` submits `<private>secret</private>`
- **THEN** `secret` SHALL be stripped before any external LLM call, embedding call, or SQLite write

### Requirement: Shared-store multi-process safety is verified

The implementation SHALL verify safe concurrent access across processes. Cross-process write locks and operation locks SHALL steal stale locks using atomic hard-link tombstones so two processes never unlink a newly acquired live lock and enter the critical section together.

#### Scenario: Two processes write the same project concurrently

- **WHEN** OpenCode and Pi initialize and persist memories concurrently
- **THEN** shard metadata and memory rows SHALL remain consistent
- **AND** successful writes SHALL remain readable after both processes close and reopen the store

#### Scenario: Existing in-process locking is insufficient

- **WHEN** two-process tests demonstrate a race that cannot be prevented by current libSQL transaction behavior
- **THEN** the implementation SHALL add cross-process coordination around the affected operation
- **AND** it SHALL use the narrowest mechanism that preserves existing data compatibility

#### Scenario: Two processes race to clear a stale Turso lock

- **WHEN** processes B and C both inspect a stale lock left by dead process A
- **THEN** at most one process SHALL steal the lock and the other SHALL NOT unlink B's newly published lock

### Requirement: Shared code does not branch on host names

Shared code outside adapters, OpenCode entry, host registries, and `live-model-choice.ts` SHALL NOT compare, list, or switch on host names, including object literals keyed by host IDs. The AST boundary test SHALL check object-literal host keys as well as comparisons and collections.

#### Scenario: A host branch is added to the importer

- **WHEN** a file in `src/importer/` adds `if (host === "pi")`
- **THEN** the host-branch test SHALL fail and name the file and line

#### Scenario: A host union or host regex is added to a service

- **WHEN** a file in `src/services/` adds `host: "pi" | "opencode"` or `/^(pi|opencode)$/`
- **THEN** the host-branch test SHALL fail and name the file and line

#### Scenario: A host name appears in prose

- **WHEN** a shared file has the word `opencode` in a comment or inside a longer message
- **THEN** the host-branch test SHALL pass

#### Scenario: Host-keyed lookup map in shared importer

- **WHEN** a file in `src/importer/` other than `host-importers.ts` defines `{ opencode: ... }` keyed by host IDs
- **THEN** `tests/host-branch-boundary.test.ts` SHALL fail and name the file

### Requirement: Known modularity debts can only shrink

Both modularity ratchets and `tests/file-size-ceiling.test.ts` SHALL fail if any listed file exceeds its baseline OR drops below its baseline without lowering the baseline entry. Every test in the ratchet and boundary suites SHALL cover all registered `HOSTS` dynamically.

#### Scenario: A file stops importing the storage engine

- **WHEN** a file in the storage-import baseline no longer imports the storage engine
- **THEN** the storage-import ratchet SHALL fail until its baseline entry is removed

#### Scenario: A listed file shrinks

- **WHEN** a file listed with 12 `CONFIG` imports drops to 5
- **THEN** the `CONFIG` ratchet SHALL fail with "lower the baseline to 5"

#### Scenario: The scan finds nothing

- **WHEN** a ratchet's scan finds fewer files than its minimum
- **THEN** the ratchet SHALL fail, so an empty scan cannot pass

#### Scenario: Over-ceiling file shrinks

- **WHEN** a file listed in `tests/file-size-ceiling.test.ts` drops below its recorded line baseline
- **THEN** the ceiling test SHALL fail until the baseline is lowered

## ADDED Requirements

### Requirement: Memory deletion guards memorisations and reports failure reasons

`DELETE /api/memories/:id` SHALL refuse memorisations and acquire `withMemoryScopeWriteLock` (deleting linked prompts only after memory deletion succeeds), shared delete helpers SHALL hold the scope write lock when decrementing `vector_count`, and the `memory` tool's `forget` mode SHALL return `result.error` when deletion fails.

#### Scenario: Direct delete targets a memorisation or read-only linked memory

- **WHEN** `DELETE /api/memories/<ms-id>` is called or `memory` `forget` targets a linked space memory
- **THEN** the delete SHALL be refused with the real refusal reason and shard counts SHALL stay exact

### Requirement: Windows launchers avoid shell command injection

`bin/omms-launch.mjs` and `src/cli/host-setups.ts` SHALL invoke child commands without `shell: true` on Windows (or invoke `node` with the script directly) so untrusted tool arguments cannot inject `cmd.exe` commands or split on spaces.

#### Scenario: Argument with spaces and shell metacharacters on Windows

- **WHEN** a hook invokes `omms-launch.mjs` with `--content "a & calc.exe"`
- **THEN** `& calc.exe` SHALL NOT execute as a shell command

### Requirement: Model providers never log raw replies or leak keys in URLs

No model provider SHALL log raw `function_call` arguments on parse failure, Gemini requests SHALL send the API key via `x-goog-api-key` instead of URL query parameters, and all provider, profile-check, web 500, and CLI error handlers SHALL redact every configured API key.

#### Scenario: Unparseable function call in OpenAI Responses provider

- **WHEN** `openai-responses` fails to `JSON.parse(item.arguments)`
- **THEN** the error log SHALL record metadata and length only, with zero raw argument text

### Requirement: Live hook services live outside the history importer

Live HTTP hook handlers, transcript path guards, and the capture queue SHALL reside under `src/services/hooks/` rather than `src/importer/`, with shared host-neutral helpers replacing duplicated Claude Code and Antigravity code, and `src/services/user-profile/` SHALL eliminate `as any` casts on `MergeableItem`.

#### Scenario: Importer layer separation

- **WHEN** inspecting `src/importer/` after the refactor
- **THEN** live hook API handlers and `hook-capture-queue.ts` SHALL live under `src/services/hooks/` with no cross-host imports from `claude-*` inside `antigravity-*`
