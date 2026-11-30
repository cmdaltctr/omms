# Spec Delta

## MODIFIED Requirements

### Requirement: One active space applies to every host

All hosts and the web server SHALL use the active space from the registry unless `storagePath` is configured. On space switch, every process SHALL close open handles, reset all stateful caches, and either refuse or cleanly cancel conflicting active background jobs before switching.

#### Scenario: The user switches in the web app during a Pi session

- **WHEN** a Pi session is open in Default and the user switches to `Experiments` in the web app
- **THEN** the next Pi turn SHALL search and capture in `Experiments`
- **AND** OpenCode V2 and Claude Code SHALL also use `Experiments` from their next turn

#### Scenario: A config file sets storagePath

- **WHEN** the global or project config sets `storagePath`
- **THEN** OMMS SHALL use that folder for the Default space when the config is global, and SHALL use it instead of the active space when the config belongs to a project
- **AND** the memory context and the web app SHALL say that the project uses its own storage folder

#### Scenario: The active space folder is missing

- **WHEN** the registry names an active space whose folder no longer exists
- **THEN** OMMS SHALL use the Default space and SHALL report the problem in the log and in the web app status

#### Scenario: Switching spaces while a background job or query ran in Space A

- **WHEN** Space A has initialised `memoryClient`, `ChatStore`, or `category-cleanup-job`, and the user switches to Space B
- **THEN** Space B SHALL run `ensureTursoReady()`, close Space A's `chats.db` handle, and not see Space A's cleanup preview

### Requirement: The user can restore a backup as a new space

Restore SHALL validate every manifest `entry.path` as a strictly relative, non-symlink path resolving inside the backup and destination folders before copying files into a new space folder, and SHALL refuse any path traversal entry without creating or modifying files.

#### Scenario: Restore a backup

- **WHEN** the user restores a backup of `Experiments` while `Experiments` still exists
- **THEN** OMMS SHALL create a new space named `Experiments (restored <date>)` with the backup's files
- **AND** the existing `Experiments` space SHALL be unchanged

#### Scenario: The backup is damaged

- **WHEN** a file in the backup does not match the manifest
- **THEN** OMMS SHALL refuse the restore, SHALL create no space and SHALL name the damaged file

#### Scenario: Malicious traversal entry in backup manifest

- **WHEN** a backup `manifest.json` contains `../space-other/metadata.db`
- **THEN** `restoreBackup()` SHALL refuse immediately and leave all existing spaces untouched

## ADDED Requirements

### Requirement: Space switches guard in-flight async work and reset all store caches

`memoryClient`, `ChatStore` cache, `category-cleanup-job`, `embedding-change`, and all storage `prepared` caches SHALL register with `resettable()`, and async initialisation (`ready.ts`, `shard-manager.ts`, `user-prompts.ts`, `ai-sessions.ts`, `user-profile-manager.ts`), `auto-cleanup.ts`, and `tag-migration.ts` SHALL verify the space generation before mutating handles or progress state.

#### Scenario: In-flight initialisation finishes after a space switch

- **WHEN** Space A's async `initialize()` or `tag-migration` LLM call resolves after `resetStoreHandles()` switched to Space B
- **THEN** the stale completion SHALL abort without installing Space A's handle or corrupting Space B's progress

### Requirement: Space exports use private temporary files

HTTP space export downloads SHALL write any temporary export file inside a `0o700` per-request temporary directory with file mode `0o600` (or stream directly) so concurrent exports cannot collide and other local users cannot read exported memories.

#### Scenario: Concurrent space exports

- **WHEN** two export requests for the same space run in the same millisecond
- **THEN** both SHALL succeed with isolated private permissions and neither SHALL delete the other's file
