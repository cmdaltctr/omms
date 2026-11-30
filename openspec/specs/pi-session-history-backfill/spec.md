# pi-session-history-backfill Specification

## Purpose

Defines safe, explicit import of Pi session history into shared memory while preserving source sessions and deterministic provenance.

## Requirements

### Requirement: Backfill is read-only toward Pi history

Historical Pi backfill SHALL run on request or automatically when `autoBackfill` is on, and SHALL use a strictly read-only JSONL loader (never calling `SessionManager.open()`, which sets `persist = true`). Legacy v1/v2, empty, and non-newline-terminated Pi files SHALL remain byte-for-byte unchanged.

#### Scenario: An import completes successfully

- **WHEN** historical work is imported
- **THEN** the source JSONL file SHALL remain byte-for-byte unchanged

#### Scenario: An import fails partway

- **WHEN** the importer encounters an extraction, storage, or process failure
- **THEN** it SHALL NOT modify, truncate, rename, or delete the source JSONL file

#### Scenario: Automatic backfill is turned off

- **WHEN** `autoBackfill` is `false`
- **THEN** Pi history SHALL be imported only when the user runs an import

#### Scenario: Legacy v1 or non-newline-terminated Pi session file

- **WHEN** the importer loads a v1 Pi session or a file lacking a trailing newline
- **THEN** the source file's `mtime`, size, and SHA-256 checksum SHALL remain identical

### Requirement: Importer prefers Pi's exported session model

The importer SHALL prefer Pi's exported session parsing/session APIs over an independently maintained JSONL parser.

#### Scenario: A known session file is loaded

- **WHEN** the importer opens the session
- **THEN** it SHOULD use `SessionManager.open()` and Pi's public session entry/header model
- **AND** it MAY use `parseSessionEntries()` or `migrateSessionEntries()` where required for supported compatibility or fixtures

### Requirement: Recorded session cwd determines project mapping

The importer SHALL read the session header's recorded `cwd` and resolve project identity through the same shared identity functions used by live capture.

#### Scenario: The JSONL file resides under an encoded session directory

- **WHEN** the header records a valid project cwd
- **THEN** project mapping SHALL use the normalized header cwd/project identity
- **AND** it SHALL NOT depend only on substring parsing of the encoded directory name

### Requirement: Initial backfill uses the active/current branch

The initial importer SHALL prefer the session's active/current branch.

#### Scenario: A historical Pi session contains abandoned branches

- **WHEN** the importer reconstructs work units
- **THEN** entries not on the selected active branch SHALL be excluded from the initial import
- **AND** no memory SHALL be created for an abandoned branch solely because it exists in the JSONL

### Requirement: Importer reconstructs useful work units

The importer SHALL reconstruct candidate user → assistant/tool work units from the selected branch with stable source entry identities.

#### Scenario: A user prompt is followed by assistant text and tool activity

- **WHEN** those entries belong to the active branch
- **THEN** the importer SHALL normalize them into one or more shared capture work units according to the live capture boundary rules
- **AND** provenance SHALL retain the covered source entry IDs

### Requirement: Hidden reasoning is excluded

Historical import SHALL exclude hidden thinking/reasoning and provider-only reasoning metadata from memory extraction input.

#### Scenario: An assistant entry contains visible text and hidden thinking

- **WHEN** the importer normalizes that entry
- **THEN** visible text MAY be included
- **AND** hidden thinking/reasoning SHALL NOT be included in the capture work unit

### Requirement: History uses the live capture pipeline

Historical work units SHALL pass through the same privacy, extraction, deduplication, embedding, and persistence behavior used by live automatic capture.

#### Scenario: Imported content contains private-marked text

- **WHEN** the work unit reaches shared capture
- **THEN** the same privacy policy used by live capture SHALL apply before persistence

#### Scenario: The extractor decides a work unit is non-technical

- **WHEN** the shared extractor returns `skip`
- **THEN** no memory vector SHALL be created for that unit

### Requirement: Imported memories preserve provenance

A memory created from Pi history SHALL preserve enough source provenance to trace it to the original session.

#### Scenario: A historical memory is persisted

- **WHEN** import succeeds
- **THEN** metadata SHALL include `host = "pi"`
- **AND** SHALL include the Pi session ID
- **AND** SHALL include source type `history-import`
- **AND** SHALL include the source JSONL identity/path
- **AND** SHALL include source entry IDs
- **AND** SHOULD include source timestamps when available
- **AND** SHALL include the deterministic import identity

### Requirement: Import identity is deterministic and exact

Each candidate historical work unit SHALL receive a deterministic import identity based on stable Pi session/source-entry identity.

#### Scenario: The same source work unit is discovered twice

- **WHEN** import is rerun without source identity changing
- **THEN** both discoveries SHALL produce the same import identity
- **AND** the importer SHALL NOT rely on vector similarity as the idempotency key

### Requirement: Importer has a durable ledger

The importer SHALL keep a host-scoped durable ledger. `--force` SHALL reprocess previously imported and live-captured units rather than skipping via `findLiveCapturedEntryIds` or crash reconciliation, crash reconciliation SHALL record full unit metadata when `import-ledger.db` is missing, and `handledSessionIds` SHALL only mark a session done when all discovered units are handled.

#### Scenario: A completed import is rerun

- **WHEN** the same deterministic import identity is discovered
- **THEN** the importer SHALL detect the existing terminal state
- **AND** it SHALL not call extraction or persist a duplicate memory

#### Scenario: Re-importing with --force

- **WHEN** a user runs history import with `--force` on previously imported or live-captured turns
- **THEN** those units SHALL be re-evaluated instead of skipped as `already-handled`

#### Scenario: Partially imported or multi-host colliding session

- **WHEN** a session has 1 handled turn and 10 unimported turns, or shares a session ID with another host
- **THEN** the session SHALL remain listed as pending until all discovered units for that host are handled

### Requirement: Crash after memory insertion is recoverable

The importer SHALL recover safely if the process stops after a memory has been inserted but before terminal ledger state is recorded.

#### Scenario: Memory exists but ledger completion is missing

- **WHEN** the importer reruns the same source work unit
- **THEN** it SHALL reconcile using the exact stored import identity
- **AND** it SHALL mark/recover the import state without inserting a duplicate memory

### Requirement: Dry-run has no model or storage side effects

Dry-run SHALL report candidate import behavior without performing expensive or mutating import work.

#### Scenario: Dry-run is requested

- **WHEN** the importer scans matching sessions
- **THEN** it MAY read sessions, project identity, existing ledger state, and stored import identities
- **AND** it SHALL NOT call the extraction model
- **AND** it SHALL NOT compute embeddings
- **AND** it SHALL NOT write memories
- **AND** it SHALL NOT write ledger state
- **AND** it SHALL NOT modify Pi session files

### Requirement: Import filters are supported before expensive work

The importer SHALL support current-project, all-projects, exact-session, and date-range filters, and SHALL apply them before extraction/embedding where possible.

#### Scenario: Current-project import is requested

- **WHEN** sessions from multiple projects exist
- **THEN** only sessions resolving to the current shared project identity SHALL become import candidates

#### Scenario: Exact-session import is requested

- **WHEN** an exact Pi session identifier/source is provided
- **THEN** only that matching session SHALL be considered

#### Scenario: Date filtering excludes a work unit

- **WHEN** the unit falls outside the requested inclusive date range under the documented timestamp rule
- **THEN** the importer SHALL skip it before extraction and embedding

### Requirement: Malformed history fails safely

A malformed or unsupported session SHALL not corrupt the shared store or block unrelated valid sessions in an all-projects run.

#### Scenario: One JSONL file cannot be loaded

- **WHEN** all-projects import encounters that file
- **THEN** the importer SHALL report a source-specific error
- **AND** it MAY continue with other independent sessions
- **AND** it SHALL leave the malformed source unchanged

### Requirement: Pi history also feeds the user profile

Unless `--skip-profile` is given, `/memory-import-pi-history` SHALL record each imported user prompt for profile learning, keyed so a rerun never records it twice. It SHALL then build or update the user profile from those prompts in batches, using the same profile analysis as the OpenCode importer.

#### Scenario: Importing Pi history for the first time

- **WHEN** the maintainer imports Pi sessions and no profile exists
- **THEN** a user profile SHALL be created from the imported prompts

#### Scenario: Dry-run with profile steps

- **WHEN** `--dry-run` is given
- **THEN** the report SHALL include the number of profile prompts that would be recorded
- **AND** no prompt or profile data SHALL be written and no model SHALL be called

### Requirement: The Pi import can use a different Pi model

`/memory-import-pi-history` SHALL use the session's current model by default; `piProvider` and `piModel` SHALL NOT change the import model. It SHALL accept `--model <provider/id>`. When given, every extraction and profile call in that import SHALL use that model from Pi's model registry instead.

#### Scenario: A cheaper Pi model for the import

- **WHEN** the maintainer passes `--model zai/glm-5.3-air`
- **THEN** the import SHALL use that model for all calls in that run
- **AND** the active Pi model for normal work SHALL be unchanged

#### Scenario: The model does not exist

- **WHEN** the named model is not in Pi's registry
- **THEN** the command SHALL stop before processing and say that the model was not found

### Requirement: Pi history can also be imported from the terminal

The package SHALL provide an `import-pi-history` terminal command with the same options as the OpenCode import. It SHALL use omms's external model settings or the `--provider`, `--model`, `--api-url`, and `--api-key-env` overrides, as the OpenCode terminal import does.

#### Scenario: Preview from the terminal

- **WHEN** the maintainer runs `om-memory-system import-pi-history --dry-run --root <dir>`
- **THEN** the command SHALL report sessions, work units, and profile prompts
- **AND** it SHALL NOT call a model or write to the store

### Requirement: Pi's SDK is found outside Pi

When OMMS cannot load Pi's SDK from its own dependencies, it SHALL load the SDK from where Pi is installed: Pi's managed install for its current version, then the package behind each `pi` command on `PATH`, then the global packages of the running Node. Imports, backfills, and Pi model lists SHALL use the SDK found this way. When no copy is found, OMMS SHALL report the original error.

#### Scenario: Pi backfill from the login web app

- **WHEN** the login web app runs a Pi backfill, OMMS's own folder has no Pi SDK, and Pi's managed install has it
- **THEN** the backfill SHALL read Pi sessions with the managed install's SDK

#### Scenario: Pi is not installed

- **WHEN** no copy of the Pi SDK is found
- **THEN** the Pi backfill SHALL fail with the original "Cannot find package" error
