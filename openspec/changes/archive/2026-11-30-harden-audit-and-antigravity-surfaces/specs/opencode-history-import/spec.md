# Spec Delta

## MODIFIED Requirements

### Requirement: Import runs in a session or from the terminal and never modifies OpenCode data

The OpenCode plugin and CLI import commands SHALL read the OpenCode V2 database read-only while OpenCode runs without touching `-wal`/`-shm` files. When using an `immutable=1` handle, `loadUnits()` SHALL re-check `changedSinceOpen()` before reading each session and reopen via a snapshot if OpenCode wrote to the DB, while snapshot retries SHALL handle missing WALs and concurrent `"fresh"` acquires safely.

#### Scenario: OpenCode is running during the import

- **WHEN** the maintainer runs the import while OpenCode has the database open
- **THEN** the import SHALL read a consistent snapshot of sessions
- **AND** the OpenCode database and its `-wal` and `-shm` files SHALL be byte-for-byte unchanged afterwards

#### Scenario: Recent turns exist only in the write-ahead log

- **WHEN** a session was written after OpenCode's last checkpoint
- **THEN** the import SHALL include that session

#### Scenario: The database path is not the default

- **WHEN** the maintainer passes `--db <path>`
- **THEN** the command SHALL read that database instead of `~/.local/share/opencode/opencode.db`

#### Scenario: OpenCode starts writing during a long immutable=1 import

- **WHEN** `opencode.db` had no `-wal` at import start and OpenCode writes a new turn mid-import
- **THEN** `loadUnits()` SHALL detect the change before reading the next session and switch to a consistent snapshot without returning `SQLITE_CORRUPT`

#### Scenario: Concurrent fresh snapshot acquire

- **WHEN** two callers concurrently request `OpencodeSnapshotRegistry.acquire(..., { mode: "fresh" })`
- **THEN** an older settling promise SHALL NOT evict the newer `pending` entry or overwrite `current` with a stale snapshot
