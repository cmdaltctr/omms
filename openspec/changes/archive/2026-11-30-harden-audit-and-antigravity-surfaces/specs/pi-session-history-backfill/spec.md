# Spec Delta

## MODIFIED Requirements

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
