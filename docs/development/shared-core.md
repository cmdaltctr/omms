# Shared Memory Core Boundary

OMMS runs one memory engine behind four host adapters: the OpenCode plugin,
the Pi coding-agent extension, the Claude Code hooks, and the Antigravity
hooks. This page sets out:

- the boundary between the shared code and the adapters
- the import rules
- the compatibility promise for existing data

## Layout and import direction

```text
               src/core + src/services + src/importer
                   (shared memory core and engine)
         ▲                ▲                ▲                  ▲
         │                │                │                  │
  src/adapters/    src/adapters/    src/adapters/      src/adapters/
  opencode         pi               claude-code        antigravity
  + src/v2         (Pi extension)   (hook client,      (hook client,
                                    reached through    reached through
                                    src/cli)           src/cli)

     src/shared (host registry, API types; no imports outside itself)
     src/utils  (pure helpers and config parsers; no importer imports)
     Every layer and the web app may import src/shared.
```

Rules:

- `src/core/*`, `src/services/*`, `src/types/*`, `src/utils/*`,
  `src/shared/*`, and `src/config.ts` must not import host SDKs
  (`@opencode/*`, `@opencode-ai/*`, `@earendil-works/*`).
  `tests/module-boundaries.test.ts` enforces this for every file in those
  folders. `tests/host-neutral-capture-boundary.test.ts` and
  `tests/pi-adapter-boundary.test.ts` check the capture path and the Pi
  readers.
- `src/core/*` and `src/services/*` must not import anything from
  `src/adapters/*`.
- `src/shared/*` imports only `src/shared/*` and packages, so the web app can
  use it through `$shared`. `tests/module-boundaries.test.ts` enforces this.
- `src/config.ts` must not import `src/importer/*`. Config parsers live in
  `src/utils/backfill-model.ts` and `src/utils/import-path-config.ts`.
  `tests/config-boundary.test.ts` enforces this.
- `src/utils/*` and `src/config.ts` must not import `src/adapters/*`,
  `src/v2/*` or `src/plugin.ts`. `tests/module-boundaries.test.ts` enforces
  this.
- Shared code must not compare host names, switch on them, or list them. Read
  host facts from the host registry (see [Host registry](#host-registry)).
  `tests/host-branch-boundary.test.ts` enforces this. It reads the syntax tree
  and fails on a host id (`pi`, `opencode`, `claude-code`, `antigravity`, or the
  command name `claude`) in an equality check or a `case`, and on two or more host ids in
  one array, union type, regex, `Set` or `Map` keys.
- `src/core/*`, `src/services/*`, and `src/types/*` must not import
  `src/importer/*`. The one exception is `src/services/web-server.ts`. It
  reaches the importer only through dynamic imports of
  `src/importer/web-import-api.ts`, `src/importer/settings-health.ts`,
  `src/importer/web-import-jobs.ts`, and `src/importer/settings-models.ts`
  (plus `registerHookRuntime` from `src/services/hooks/hook-runtime.ts`).
  `tests/pi-adapter-boundary.test.ts` enforces this.
- Live HTTP hook handlers live in `src/services/hooks/` (`claude-hook-api.ts`,
  `antigravity-hook-api.ts`, `antigravity-hook-retrieve.ts`,
  `hook-capture-queue.ts`, `hook-request.ts`, `hook-turn-units.ts`, and
  `hook-runtime.ts`) rather than `src/importer/`.
- The OpenCode entry points (`src/v2/adapter.ts`, `src/v2/plugin.ts`,
  `src/v2/startup.ts`) must not import `importer/` or `@earendil-works`
  directly. They load importer code through `src/adapters/opencode/*`.
- Only the OpenCode host (`src/adapters/opencode/`, `src/v2/`,
  `src/plugin.ts`) imports `src/v2/*` or `src/plugin.ts`.
  `tests/module-boundaries.test.ts` enforces this.
- Adapters own everything that is specific to a host: lifecycle events,
  session reading, host UI, host model access, and tool registration.
- An adapter must not import another host's adapter.
  `tests/module-boundaries.test.ts` checks every pair of folders under
  `src/adapters/`, read at run time, so a new host folder is checked too.
- `src/adapters/claude-code/*` must not import the OpenCode or Pi adapters, or
  a host SDK. `src/core/*`, `src/services/*`, `src/importer/*`, `src/types/*`,
  and the OpenCode and Pi hosts must not import it. Only `src/cli/index.ts`
  loads it, with dynamic `import()`.
  `tests/claude-code-adapter-boundary.test.ts` enforces this.
- The Claude Code hook client loads no store and no embedding model. It sends
  each hook event to the web app, which does the memory work.
- `src/adapters/antigravity/*` follows the same rules as the Claude Code
  adapter. Only `src/cli/index.ts` loads its hook command, with dynamic
  `import()`, and `src/cli/host-setups.ts` imports its `setup.ts`. The
  Antigravity hook client and command load no store, memory client or
  embedding model at start-up. `tests/module-boundaries.test.ts` checks this.
- Load host SDKs and heavy modules with dynamic `import()`.
  `tests/plugin-bundle-boundary.test.ts` checks the plugin bundle dynamically
  across `HOSTS`.

`src/importer/` is shared by all hosts and never imports an adapter. Session
readers (OpenCode, Pi, Claude Code, and the three Antigravity surfaces) are
strictly read-only and never write to host session files or databases (see
[ADR-056](../adr/056-three-surface-antigravity-import-and-read-only-readers.md)).
`tests/pi-adapter-boundary.test.ts` checks this.

- The readers and parsers for each host's history format live in `src/importer/`,
  `src/core/`, and `src/utils/`: `src/importer/opencode-reader.ts` for OpenCode's
  database, `src/importer/pi-conversation.ts` with `session-loader.ts` (loaded
  strictly read-only without persisting session repairs) for Pi session files,
  `src/core/claude-conversation.ts` with `src/importer/claude-reader.ts` for
  Claude Code transcripts, and `src/core/antigravity-conversation.ts` with
  `src/importer/antigravity-reader.ts` (and `src/utils/antigravity-paths.ts` /
  `src/utils/jsonl-head.ts`) for Antigravity surfaces.
- The Pi adapter imports `pi-conversation.ts` for live capture. Adapters may
  depend on shared code; shared code never depends on an adapter.
- `pi-sdk.ts` loads the Pi SDK with dynamic `import()`. When OMMS's own
  dependencies lack it, it uses the copy in Pi's install. `session-loader.ts`,
  `import-readiness.ts`, and `settings-models.ts` get the SDK through it, only
  when they read Pi history or Pi's model list.
- Only these importer files name a host SDK. The boundary test checks every file.
- OpenCode's model access for web imports, Health, and Settings reaches the
  importer through `registerOpencodeHostModels` in `backfill-controls.ts`.
  The OpenCode adapter registers it at plugin start. With nothing registered,
  as in the standalone web app, OpenCode models report as unavailable.
- `src/core/internal-prompt.ts` recognises omms's own summary and profile
  prompts, which are the same text on every host.

## Host registry

Shared code reads host facts from two files. Both are keyed by `MemoryHost`,
so a host with no entry is a compile error. See
[ADR-050](../adr/050-one-host-registry-and-modularity-ratchets.md).

| File                             | Holds                                                                                                                                                                                                                                                                                                                                                                                             | Who imports it                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `src/shared/hosts.ts`            | `HOSTS` (the one host list, in API key order), `MemoryHost`, `isMemoryHost`, `hostLabel`, `hostLabelList`, `hostChoiceMessage`, and `HOST_INFO`: label, article, command name, session model, session commands, backfill-model config key, history source option, command environment variable (`commandEnv`). `commandHost` reads it to name the host that ran the `memory` command. No imports. | Every layer, and `web/src/` through `$shared` |
| `src/importer/host-importers.ts` | `HOST_IMPORTERS`: default source path, source check, picker start folder and file kind, session listing, import run, reader check, worktree hints, Settings model list. Readers that load the storage engine stay behind `import()`. Callers pass config values in.                                                                                                                               | Importer modules only                         |

- Hosts do not register at run time. The web app serves every host with no
  adapter loaded, so the registry is static.
- `ImportHost`, `BackfillHost` and the web `WebHost` are aliases of
  `MemoryHost`. Do not write a host union anywhere else.
- To check a value from a request or a row, use `isMemoryHost`. To loop over
  hosts or build an object with one key per host, use `HOSTS`.
- A host difference goes into `HostInfo` or `HostImporter` as a field, not
  into an `if` on the host name. The live-model rule stays in
  `src/services/ai/live-model-choice.ts`, in its `LIVE_MODELS` table.
- Run-time registrations carry access to a running host's model, not host
  identity: `registerHostProfileModel`, `registerOpencodeHostModels`, and
  `registerHostBackfillModels`.
- `tests/host-registry.test.ts` checks the host list and each host fact. The
  boundary tests share one import scanner, `tests/source-imports.ts`.

## Ports (`src/core/host.ts`)

The shared capture pipeline depends on two interfaces only:

- `CaptureSummaryProvider.summarize(request)` does structured extraction.
  - The OpenCode provider path (`src/adapters/opencode/opencode-provider.ts`) and the Pi model bridge (`src/adapters/pi/provider.ts`) both implement it.
  - Throw to defer or skip the work unit. Do not return partial data. Manual memory operations stay available.
- `AutoCaptureHost` extends `CaptureSummaryProvider`. It adds session
  conversation access (`getConversation`), readiness (`isCaptureReady`), and
  optional notifications (`notify`).
  - The OpenCode adapter implements it.
  - The Pi adapter calls `captureConversation` directly from `agent_settled`.
  - For Claude Code, `src/importer/claude-hook-api.ts` in the web app calls
    `captureConversation` with the external API provider from
    `selectImportModel`.
  - For Antigravity, `src/importer/antigravity-hook-api.ts` does the same.

`ModelPort` in `src/core/profile-analysis.ts` is the profile model port.
It has `complete` for plain text and an optional `completeStructured` for
host-enforced JSON. Profile dedup, conflict, description, and cleanup calls in
`src/services/user-profile/` use the model a host registers with
`registerHostProfileModel` (`profile-model.ts`). With none, they use the
external API. OpenCode registers `adaptOpencodeProfileModel`. Pi registers
nothing, so its behaviour does not change. Claude Code and Antigravity register
nothing. Their profile learning calls the external API profile model directly,
because a registration applies to the whole process. When the web app runs
inside OpenCode, a Claude Code or Antigravity registration would replace
OpenCode's model.

`CaptureWorkUnit` in `src/core/capture.ts` is the only shape the shared
pipeline accepts. It holds visible conversation content and provenance.
Hidden reasoning and host SDK objects never go into it.

## Profile learning (`src/core/profile-learning/`)

Every host runs live profile learning through one pass ([ADR-052](../adr/052-one-profile-learning-pass-for-every-host.md)). The folder holds:

| File             | Holds                                                                                                 |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| `settings.ts`    | The six global-only settings, their defaults, the parser and the edit checks                          |
| `model-input.ts` | The full input, the prompts-only input and the UTF-8 byte cut                                         |
| `validation.ts`  | The check of older items: the task text and `applyValidations`                                        |
| `fallback.ts`    | `withExternalFallback(host, primary, external, notify)`: a host model with the external API behind it |
| `pass.ts`        | `runProfileLearningPass(input)`: the steps of a pass, the history text and the notice text            |

The pass takes its ports in one input object:

- `host` and `directory`. The host only picks the label from `HOST_INFO` and the host field of the failure log record.
- `config`: the adapter passes `CONFIG` after `refreshConfigIfChanged(directory)`. The pass never imports `src/config.ts`.
- `model`: a function that returns a `ModelPort`, or null to skip the pass. `analyzeProfile` calls `completeStructured` when the port has it, and `complete` otherwise. It checks every reply against the shared schema.
- `notify` (optional): shows a notice. Claude Code keeps the line for a later hook. Antigravity sends no notice, because a hook cannot show the user a line.
- `cleanupModel` (optional): the model of the automatic cleanup that the pass starts. Without it the cleanup uses the external API.

The pass returns `{ outcome: "saved" | "skipped" | "failed", reason? }` and never throws. It reads prompts from `userPromptManager` and the profile from `userProfileManager`. It saves through `saveMergedProfile`, which applies the decay and validation hooks on every attempt. One pass runs at a time in a process, and a failure starts the 10-minute wait in `profileBackoff`.

## What each layer owns

| Layer                              | Owns                                                                                                                                                                                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/core`                         | Ports, capture pipeline, context budgeting, shared extraction schema and parsing, retrieval, `memory` tool operations                                                                                                                                         |
| `src/services`                     | Storage (the port in `storage/`, the Turso/libSQL engine in `turso/`), embeddings, vector search, privacy, deduplication, project identity, profiles, portability, cleanup, web backend, live-model rule (`ai/live-model-choice.ts`)                          |
| `src/importer`                     | History import and automatic backfill, import ledger, import runs and progress, backfill controls, path maps, the web import API                                                                                                                              |
| `src/adapters/opencode` + `src/v2` | OpenCode lifecycle, session reading, provider bridge, OpenCode model code and profile learning, OpenCode backfill model resolver, the V2 plugin (startup, tools, events, hooks)                                                                               |
| `src/adapters/pi`                  | Pi lifecycle (`session_start`, `before_agent_start`, `agent_settled`, `session_shutdown`), retrieval injection, model bridge, Pi backfill model resolver, `memory` tool registration                                                                          |
| `src/adapters/claude-code`         | The `claude-hook <event>` command: hook input, finding or starting the web app, one request, added context output, one log line. No store and no model                                                                                                        |
| `src/adapters/antigravity`         | The `antigravity-hook <event>` command: hook input, finding or starting the web app, one request, added context output, one log line. It also starts the plugin self-update at session start. The setup rules for `setup` and `doctor`. No store and no model |

### Shared modules added for import and settings

| Module                                                 | Purpose                                                                                                                                                                                   |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/importer/import-runs.ts`                          | Progress for each host's import run, and one run at a time for each host across every surface (`auto`, `web`, `cli`, `slash`). The run rows live in `src/services/storage/import-runs.ts` |
| `src/importer/backfill-controls.ts`                    | Run, Pause, and Resume. Each host registers its backfill model resolver with `registerHostBackfillModels`                                                                                 |
| `src/importer/external-backfill-models.ts`             | Backfill models from the external API settings (`memoryModel`, `memoryApiUrl`, `memoryApiKey`)                                                                                            |
| `src/importer/external-api-test.ts`                    | A short test call to the external API                                                                                                                                                     |
| `src/utils/import-path-config.ts`                      | Checks and normalises `importPathMaps` and `importIgnoredDirectories` from the global config                                                                                              |
| `src/importer/import-path-maps.ts`                     | Merges the saved path maps with a run's own maps                                                                                                                                          |
| `src/importer/map-suggestions.ts`                      | Suggests path maps by looking for project markers such as `.git` and `package.json`                                                                                                       |
| `src/importer/settings-health.ts`                      | Settings health checks for the web UI                                                                                                                                                     |
| `src/importer/web-import-api.ts`, `web-import-jobs.ts` | The importer functions and jobs that the web server calls                                                                                                                                 |
| `src/services/private-path.ts`                         | Limits a file or folder to the current user. Capture traces and `memory-key-source.ts` use it                                                                                             |
| `src/services/memory-key-source.ts`                    | How the web UI External API card supplies `memoryApiKey` (`env`, `file`, or a pasted value)                                                                                               |
| `src/services/global-version.ts`                       | The version of the global `om-memory-system` command, if installed                                                                                                                        |
| `src/services/package-version.ts`                      | This package's version, read from its `package.json`                                                                                                                                      |

### Shared modules added for Claude Code

| Module                                                | Purpose                                                                                                                                |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `src/core/claude-conversation.ts`                     | Pure transcript parsing and window building, for live capture and history import                                                       |
| `src/importer/claude-reader.ts`                       | Transcript discovery under `~/.claude/projects` or `--root`, as a `LazyImportSource`                                                   |
| `src/importer/claude-import.ts`                       | `importClaudeHistory`: the shared importer, ledger, and profile steps with host `claude-code`                                          |
| `src/services/hooks/claude-hook-api.ts`               | Web app handlers for `POST /api/claude/retrieve` and `POST /api/claude/capture`, transcript path rule                                  |
| `src/services/hooks/hook-capture-queue.ts`            | The one-worker capture queue and retry drain behind a host's hook capture route. The host passes its reader and path rule              |
| `src/services/hooks/hook-request.ts`                  | Request checks shared by the hook routes: `HookRequestError`, body, session and path helpers                                           |
| `src/services/hooks/hook-runtime.ts`                  | Runtime bridge (`registerHookRuntime`, `snapshotHookConfig`) wired by `web-server.ts` so hook routes avoid importing `config.ts`       |
| `src/core/hook-client-base.ts`                        | Host-neutral hook client steps: stdin reader, web app start on demand, token headers, context cut, retrieval tag                       |
| `src/services/storage/claude-capture-cursors.ts`      | The last captured user entry for each Claude Code session, in `user-prompts.db`                                                        |
| `src/services/hooks/hook-turn-units.ts`               | Host-neutral work-unit builders for hook capture, used by the Claude Code and Antigravity routes                                       |
| `src/services/hooks/antigravity-hook-api.ts`          | Web app handlers for `/api/antigravity/*`, transcript path rule                                                                        |
| `src/services/hooks/antigravity-hook-retrieve.ts`     | Antigravity retrieval: once per user turn, opening section, setup line                                                                 |
| `src/services/storage/antigravity-capture-cursors.ts` | The last captured user step of each Antigravity conversation, in `user-prompts.db`                                                     |
| `src/services/storage/antigravity-workspaces.ts`      | The workspace a live Antigravity hook recorded for each conversation, in `import-ledger.db`                                            |
| `src/cli/memory-command.ts`                           | `om-memory-system memory <mode>`: the shared `memory` operations from a terminal. Host from `HOST_INFO.commandEnv`, else `claude-code` |

### Shared modules added for Antigravity

| Module                                               | Purpose                                                                                                                                                                          |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/core/antigravity-conversation.ts`               | Pure transcript parsing and window building, for live capture and history import. Reads `transcript_full.jsonl` and falls back to `transcript.jsonl`                             |
| `src/importer/antigravity-reader.ts`                 | Conversation discovery across the `antigravity`, `antigravity-cli`, and `antigravity-ide` folders of `~/.gemini` or `--root`, read-only and deduplicated by ID                   |
| `src/importer/antigravity-import.ts`                 | `importAntigravityHistory`: the shared importer, ledger, and profile steps with host `antigravity`                                                                               |
| `src/utils/antigravity-paths.ts`                     | The Gemini folder and the closed list of three app data folders                                                                                                                  |
| `src/services/hooks/antigravity-transcript-path.ts`  | The one transcript path rule for the capture and retrieval routes                                                                                                                |
| `src/services/hooks/antigravity-profile-learning.ts` | One profile learning pass with the external API model, with no notice                                                                                                            |
| `src/utils/jsonl-head.ts`                            | Reads the first lines of a transcript file without loading the whole file                                                                                                        |
| `src/core/external-api-next-step.ts`                 | The `setup` next step for a host whose capture needs the external API                                                                                                            |
| `src/adapters/antigravity/plugin-self-update.ts`     | The background plugin reinstall at session start, sharing `src/services/plugin-self-update-base.ts`. See [Antigravity adapter: Updates](../hosts/antigravity-adapter.md#updates) |

Per-host ledger key matching (`handledLookup`) and snapshot-based health folder overrides (`healthFolder`) also live on `HOST_IMPORTERS`, and `resettable()` pairs with `spaceGeneration()` in `src/services/spaces/store-handles.ts` so async initialisers abort if a space switch occurs mid-load.

`resolveClaudeCodeLiveModel` in `src/services/ai/live-model-choice.ts` is the
Claude Code model rule: the external API only. Antigravity uses the same rule.
See [ADR-013](../adr/013-claude-code-host-through-hooks-and-web-app.md).

## Cross-process storage safety

OpenCode, Pi, the web app, and the `memory` command can run in separate
processes against the same store:

- Every connection sets `busy_timeout=5000` and `foreign_keys=ON` and uses
  one pooled handle. It sets both again after each transaction, because the
  libSQL client opens a fresh handle without them.
- Every write goes through `withScopeWriteLock`. It nests a cross-process
  lock for each scope (`src/services/turso/cross-process-write-lock.ts`).
  That lock publishes a complete PID payload through a hard link before
  entering the write section. It checks if the owner PID is alive and takes
  over stale locks. See [TDR-039](../tdr/039-publish-complete-cross-process-write-locks.md).
- So shard allocation, vector-count sync, insert, and increment run as one
  critical section for each scope, across processes.
- Races to create a shard end at the `UNIQUE(scope, scope_hash, shard_index)`
  constraint. The loser reads the row again and uses it.
- `tests/two-process-storage.test.ts` checks this with two spawned processes
  on the production write path. It covers concurrent start, mixed
  same-project writes, read-after-write, close and reopen, exact counts, and
  rollover.

The default rollback journal is on purpose. File-level migration copies need
the main database file to be current after every commit.

## Compatibility promise for existing OpenCode data

Phase 1 kept these, and later phases must keep them:

1. The default store is `~/.omms/data`.
   - A one-time verified migration moves it from `~/.opencode-mem/data` (see [omms-migration.md](../start/omms-migration.md)).
   - The legacy folder is backed up and copied, never changed.
   - Storage uses the legacy layout until the migration succeeds.
   - The container tag prefix changed from `opencode_project_<hash>` to `omms_project_<hash>`. A one-time verified rewrite of stored rows did this, with a backup first.
   - The same project folder resolves to the same shard set from any host.
2. Memories written before provenance fields existed stay valid and
   searchable. Provenance (`host`, `hostSessionId`, `sourceType`,
   `sourceEntryIds`, `sourceTimestamp`, `sourceFile`, `importId`) is optional
   metadata. It never controls retrieval.
3. An upgrade never needs new embeddings. Schema changes must only add, and
   must be safe to run again on open.
4. The OpenCode plugin is V2 only. Older OpenCode versions cannot load it.
   - The V2 entry (`src/v2/adapter.ts`) uses native V2 session hooks.
   - It retrieves for each prompt through the shared `src/core/retrieval.ts`, the same code Pi uses.
   - It restores memories after compaction through the `compaction` hook.
   - The `memory` tool, idle capture, and profile learning still go through the shared operations layer.

## Ratchets

`tests/modularity-ratchets.test.ts` limits three known debts. Each has a
baseline of files with a count per file, like
`tests/file-size-ceiling.test.ts`.

| Ratchet          | Scope                                 | Counts                                                        | Follow-up it guards |
| ---------------- | ------------------------------------- | ------------------------------------------------------------- | ------------------- |
| `CONFIG` imports | `src/core/`, `src/services/`          | Non-type import sites of `src/config.ts` (floor of 2 files)   | Config injection    |
| Storage imports  | All `src/` except the port and engine | Import sites of `@libsql/client` or `src/services/turso/*`    | Storage port        |
| Raw SQL          | All `src/` except the port and engine | String literals that start with an SQL statement (upper case) | Storage port        |

- A file not in a baseline must have a count of 0.
- A listed file may not go above its count.
- When a listed file goes below its count, write the new count. The test fails and tells you the number.
- When a listed file reaches 0, delete its entry. The test fails until you do.
- The `CONFIG` ratchet has a floor of 2 files, so an empty scan cannot pass. The storage and SQL ratchets end with an empty baseline, so they have no file floor. A positive control checks their counters instead: with the folder exemption off, the SQL counter finds at least 20 sites in `src/services/turso/`, and the import counter finds `@libsql/client` there.
- The port is `src/services/storage/` and the engine is `src/services/turso/`. Both are exempt from the storage and SQL ratchets. Importing the port is not debt. The port must not re-export `tursoConnectionManager`, `tursoShardManager` or `tursoVectorSearch`.
- A file in `src/services/storage/` that keeps a database handle in a module variable or class field must call `resettable(`. `tests/store-handle-coverage.test.ts` checks this.
- Only `src/config.ts` may export `CONFIG`. A re-export in another file fails the test, so it cannot hide an import from the `CONFIG` ratchet.

To pass a ratchet, take config as an argument (pattern:
`src/services/ai/live-model-choice.ts`), or put the storage code in
`src/services/storage/` (the port). Do not raise a count.

### Storage port

- The engine is `src/services/turso/`: the connection manager, shard manager, vector search and the low-level SQLite helpers.
- The port is `src/services/storage/`. It has one module per store, for example `user-prompts.ts`, `chat-store.ts`, `skills/`, `profiles/` and `memory/`. Each module owns its SQL and exposes typed functions.
- Only these two folders may import `@libsql/client` or `src/services/turso/*`. Only these two folders may hold SQL.
- Other code imports the port. File-lock retries for code outside the port come from `src/services/storage/file-locks.ts`.
- One exception holds SQL outside the port: `src/importer/opencode-reader.ts` and `src/importer/opencode-v2-units.ts`. They read OpenCode's own database, which is not an OMMS store. The raw SQL baseline lists them.
- The storage import baseline is empty. The ratchet still runs, so a new storage import outside the port fails the test.

Some old module paths stay as one-line re-exports of the port. Tests mock these paths with `mock.module`, and a mock only replaces the path that the code imports. Do not re-point a caller away from a mocked path.

| Old path                                             | Port module                                      | Why it stays  |
| ---------------------------------------------------- | ------------------------------------------------ | ------------- |
| `src/services/user-prompt/user-prompt-manager.ts`    | `src/services/storage/user-prompts.ts`           | Tests mock it |
| `src/services/user-prompt/profile-catch-up-lease.ts` | `src/services/storage/profile-catch-up-lease.ts` | Tests mock it |
| `src/services/capture-attempt-store.ts`              | `src/services/storage/capture-attempts.ts`       | Tests mock it |

### Config injection

The `CONFIG` import count in `src/core/` and `src/services/` went from 52 files
to 2. The rule: do not import `CONFIG` in `src/core/` or `src/services/`.
Pass the values, the live config module, or a getter function. Never keep a
copy of `CONFIG` in a field or a module constant. `config.ts` replaces the
`CONFIG` object on every reload and every memory space switch. A copy goes
stale and can write to the wrong space. Never spread it (`{ ...CONFIG }`).

Use one of five approaches:

| Approach        | Use it when                                                                      | Example                                                          |
| --------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| A (value)       | A function reads settings once per call. It takes `Pick<typeof CONFIG, ...>`.    | `src/services/deduplication-service.ts`                          |
| B (live module) | A function refreshes the config, then reads it. It takes a `Pick` of the module. | `src/core/capture.ts` (`CaptureConfigModule`)                    |
| G (getter)      | A timer or ticker runs for a long time. It takes `() => Pick<...>` and calls it. | `src/services/cleanup-service.ts` (`startDailyMaintenanceTimer`) |
| W (web)         | A web route needs config. The route host passes the live module.                 | `src/services/web-server/route-host.ts` (`loadConfig`)           |
| S (store)       | A store singleton is created at module load, before any edge runs.               | `src/services/storage/active-space-access.ts`                    |

The caller at the edge passes `CONFIG` at call time. Edges are host adapters,
CLI entry points and the web server start.

Two files keep the `CONFIG` import by design:

- `src/services/web-server.ts` is the web edge. It loads the config module for the route host (approach W).
- `src/services/storage/active-space-access.ts` is the store reader (approach S). It reads `getActiveSpace` and the store settings live, on every call, through a fixed list of functions. `tests/store-settings-reader.test.ts` pins the list. `config.ts` must never import this file.

The `CONFIG` ratchet in `tests/modularity-ratchets.test.ts` guards this end
state. Its baseline lists these two files with a count of 1 each, and its
floor is 2 files. A third file with a non-type `CONFIG` import fails the test.
A re-export of `CONFIG` fails the re-export test. Do not raise a count and do
not lower the floor below 2.

## Add a new host adapter

Write the host's own code first:

1. Create `src/adapters/<host>/`. Implement `CaptureSummaryProvider` for the host's model runtime, or use the external API as Claude Code and Antigravity do.
2. Put the history reader and its import function in `src/importer/` (for example `<host>-reader.ts` and `<host>-import.ts`). Convert the host's transcript into `CaptureConversation`. Include visible text and bounded tool inputs only.
3. Call `captureConversation` with a `CaptureWorkUnit` that carries provenance.
4. Send the host's `memory` tool calls through `executeMemoryOperation`.

Then edit these 4 shared `src/` files. Add the host id to `HOSTS` first: the
compiler then names files 2 and 3, because each holds a per-host table keyed by
`MemoryHost`.

1. `src/shared/hosts.ts`: the id in `HOSTS` and one `HOST_INFO` entry (label, article, command name, session model, session commands, backfill-model key, source option, `commandEnv`). Set `commandEnv` to the environment variable that the host sets for commands its agent runs, so the `memory` command stores the host. Use `null` when the host sets none.
2. `src/importer/host-importers.ts`: one `HOST_IMPORTERS` entry (default source, source check, picker, session listing, import run, reader check, optional `handledLookup` and `healthFolder` overrides, worktree hints, Settings model list or `null`).
3. `src/services/ai/live-model-choice.ts`: one `LIVE_MODELS` entry (the live-model status and whether it picks the external API). CLAUDE.md keeps the live-model rule in this file.
4. `src/cli/index.ts`: the `import-<name>-history` line in the help text and in the "Expected ..." message. The compiler does not see this file. Its text lists OpenCode first, so building it from `HOSTS` would change the output. The command map itself comes from `HOSTS`.

Everything else is built from the registry: the import source flags, the default source checks, the import run rows, the per-host API objects (capture saves, retry counts, directory-map suggestions, live-model statuses), the host routes in the web app, and the "Choose Pi, OpenCode, Claude Code, or Antigravity" messages.

Extra edits only when they apply:

- A host that lends its session model: `src/config.ts` and `src/config-template.ts` (host model keys), the `backfillModelKey` type in `src/shared/hosts.ts`, and the model check at the end of `importBlockedReason` in `src/importer/import-readiness.ts`. Its adapter registers a backfill model resolver with `registerHostBackfillModels`.
- A source flag that is not `--root` or `--db`: the `flag` type in `src/shared/hosts.ts` and the `--root`/`--db` case in `src/importer/import-args.ts`.
- Health rows for the host: `src/importer/settings-health.ts`.
- `setup` and `doctor` support: one `HostSetup` in the adapter's `setup.ts`, listed in `HOST_SETUPS` in `src/cli/host-setups.ts`. A host whose plugin can exist in the wrong form can return a `registrationProblem`.

Outside `src/`:

- The web app: the compiler names 9 files that hold a per-host record (all under `web/src/lib/`). Other web components still list hosts by hand; no test covers them yet.
- `tests/host-registry.test.ts` lists the hosts. Add the new host there.
- A new bundled entry point goes in `package.json` and `scripts/verify-package.mjs`. `tests/plugin-bundle-boundary.test.ts` checks the bundles.

Add the same features as the other hosts, so all hosts stay equal. Keep host
SDKs out of the shared path. Use type-only host imports in the adapter.
`tests/module-boundaries.test.ts` checks the new adapter folder against the
others with no edit.
