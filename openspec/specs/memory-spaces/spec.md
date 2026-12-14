# memory-spaces Specification

## Purpose

Lets one user keep separate memory stores, called spaces, and choose one active space that every host and the web app use. Each space has its own memories and its own learned user profile.

## Requirements

### Requirement: Each space is one storage folder

Each space SHALL be one storage folder holding shards, `metadata.db`, `user-profiles.db`, `user-prompts.db`, `chats.db`, `import-ledger.db` and any `user-preferences*` files. Transient `.write-locks/user-preferences.lock` and `.tmp` files SHALL NOT be included in backups. Default SHALL use global `storagePath`; other spaces SHALL use `~/.omms/spaces/<id>/`. `skills.db` and `.cache` SHALL stay shared on the global path.

#### Scenario: The user upgrades with an existing store

- **WHEN** OMMS starts with an existing store in `~/.omms/data` and no `~/.omms/spaces.json`
- **THEN** the Default space SHALL be active and SHALL use `~/.omms/data`
- **AND** OMMS SHALL NOT move, copy or rewrite any existing file

#### Scenario: A new space starts empty

- **WHEN** the user creates the space `Experiments` and makes it active
- **THEN** memory search SHALL return no memories, the user profile SHALL be empty, and no user preference SHALL be injected
- **AND** the Default space's memories, profile and user preferences SHALL be unchanged

#### Scenario: Skill learning in a space

- **WHEN** skill learning records a turn while `Experiments` is active
- **THEN** the turn SHALL be stored in the global `skills.db`

#### Scenario: The user preferences files

- **WHEN** a space has learned a preference
- **THEN** its folder SHALL hold `user-preferences.md`, `user-preferences-evidence.jsonl` and `user-preferences-state.json`

#### Scenario: Back up and delete a space with preferences

- **WHEN** the user deletes `Experiments`, whose folder holds `user-preferences.md`, its evidence log, its state file, a `.write-locks/user-preferences.lock` file and a transient `.tmp` file
- **THEN** the verified backup SHALL hold the three `user-preferences*` files and SHALL NOT hold the `.lock` or `.tmp` file
- **AND** the preferences files SHALL be removed with the space folder

### Requirement: A registry records the spaces and the active space

OMMS SHALL keep a registry at `~/.omms/spaces.json`. Each entry SHALL hold an id, a display name, the creation time, an archived flag, for an archived space the time of the archive, and an optional list of linked space ids. The registry SHALL name exactly one active space. When the file does not exist, the Default space SHALL be the only space and SHALL be active. OMMS SHALL write the registry atomically.

#### Scenario: The registry is written

- **WHEN** the user creates, renames, archives, unarchives, deletes, links, unlinks or switches a space
- **THEN** OMMS SHALL replace `spaces.json` in one atomic step, so a reader sees either the old file or the new file

#### Scenario: The registry cannot be read

- **WHEN** `spaces.json` exists but is not valid
- **THEN** OMMS SHALL use the Default space, SHALL leave the file unchanged, and SHALL report the problem in the log and in the web app status

#### Scenario: An older registry without links

- **WHEN** `spaces.json` was written before links existed
- **THEN** OMMS SHALL read it as valid and SHALL treat every space as having no linked spaces

### Requirement: Space ids and names are safe and unique

A new space SHALL get a random id: `space-` plus 10 lowercase letters and digits, never derived from the display name. OMMS SHALL redraw an id that the registry or a folder already holds. Every id SHALL be lowercase letters, digits and single hyphens, 1 to 40 characters, and `default` SHALL be reserved for the Default space. A display name SHALL be 1 to 60 characters and unique without regard to case. A space id SHALL NOT change after creation, and OMMS SHALL keep existing ids.

#### Scenario: The user creates a space with an unsafe name

- **WHEN** the user creates a space named `../Team B`
- **THEN** the display name SHALL be `../Team B`, the id SHALL match `space-[a-z0-9]{10}`, and the folder SHALL be `~/.omms/spaces/<id>/`

#### Scenario: The name is already used

- **WHEN** the user creates a space named `experiments` and `Experiments` exists
- **THEN** OMMS SHALL refuse with a message that names the existing space

#### Scenario: A renamed space's old name is free again

- **WHEN** the user renames `Work` to `Tech` and then creates a space named `Work`
- **THEN** OMMS SHALL create the new space with a new random id and SHALL NOT refuse

#### Scenario: An existing space keeps its id

- **WHEN** OMMS starts with a registry that holds the space id `work`
- **THEN** the space SHALL keep the id `work` and the folder `~/.omms/spaces/work/`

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

### Requirement: Memory context names the active space

Every memory context block that OMMS adds to a session SHALL include one line that names the active space by its display name. Pi, OpenCode V2 and Claude Code SHALL use the same line.

#### Scenario: Recall in a non-default space

- **WHEN** OMMS adds recalled memories to a turn while `Experiments` is active
- **THEN** the memory context block SHALL include the line `Active memory space: Experiments`

### Requirement: The user can archive and unarchive a space

Archiving SHALL hide a space from the sidebar tree and SHALL keep its folder unchanged. An archived space SHALL NOT become active until the user unarchives it. The Default space and the active space SHALL NOT be archived.

#### Scenario: Archive a space

- **WHEN** the user archives `Experiments` while Default is active
- **THEN** `Experiments` SHALL disappear from the sidebar tree and SHALL appear on the Archive page
- **AND** its folder SHALL be unchanged

#### Scenario: Archive the active space

- **WHEN** the user tries to archive the active space
- **THEN** OMMS SHALL refuse and SHALL tell the user to switch to another space first

### Requirement: Deleting a space makes a verified backup first

Delete SHALL remove a space's folder and registry entry only after a backup of that space passes verification and the user confirms. The Default space and the active space SHALL NOT be deleted.

#### Scenario: Delete a space

- **WHEN** the user deletes `Experiments` and confirms
- **THEN** OMMS SHALL make and verify a backup, then remove the folder and the registry entry
- **AND** OMMS SHALL show the backup location

#### Scenario: The backup fails

- **WHEN** the backup or its verification fails during a delete
- **THEN** OMMS SHALL keep the space and its folder unchanged and SHALL report the failure

### Requirement: The user can back up a space

A backup SHALL copy every file of a space's folder into `~/.omms/backups/space-<id>-<timestamp>/`, with a manifest that lists each file's SHA-256 checksum and the space's id, name and OMMS version. OMMS SHALL verify the copy against the manifest before it reports success. A backup of the active space SHALL hold a consistent state of each database.

#### Scenario: Back up the active space

- **WHEN** the user backs up the active space while a host captures a memory
- **THEN** each database in the backup SHALL open without error and SHALL hold either the state before the capture or the state after it

#### Scenario: Verification fails

- **WHEN** a copied file does not match its manifest checksum
- **THEN** OMMS SHALL report the backup as failed and SHALL remove the incomplete backup folder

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

### Requirement: The CLI and the memory tool manage spaces

The `om-memory-system space` command SHALL list spaces, show the active space, create, archive and unarchive a space, switch the active space by name or id, preview and copy memories between spaces, and link and unlink spaces. The `memory` tool SHALL offer a `space` mode with the same operations. Neither SHALL delete a space or move memories. Pi, OpenCode V2 and Claude Code SHALL offer the same `space` operations.

#### Scenario: The user asks the agent to switch

- **WHEN** the user tells the agent "save this work in space Aizat" and the agent calls the `memory` tool in `space` mode to switch to `Aizat`
- **THEN** OMMS SHALL make `Aizat` the active space and SHALL reply with the new active space name

#### Scenario: The agent creates and archives a space

- **WHEN** the agent calls the `memory` tool in `space` mode to create `Spike` and later to archive it while another space is active
- **THEN** OMMS SHALL create `Spike`, then archive it and keep its folder unchanged

#### Scenario: The agent tries to delete a space

- **WHEN** the agent calls the `memory` tool in `space` mode with a delete action
- **THEN** OMMS SHALL refuse and SHALL say that only the web app can delete a space

#### Scenario: Switch to an archived or unknown space

- **WHEN** the CLI or the tool asks to switch to a space that is archived or does not exist
- **THEN** OMMS SHALL refuse and SHALL list the spaces that can become active

#### Scenario: The same operations in every host

- **WHEN** Pi, OpenCode V2 and Claude Code each call `space` mode with the preview, copy, link and unlink actions
- **THEN** each host SHALL accept the actions and SHALL return the same result for the same input

### Requirement: The Default space has a display name the user can change

The registry SHALL hold an optional custom display name for the Default space. When it is set, every surface that names the Default space SHALL show it. When it is not set, or when the registry cannot be read, the name SHALL be "Default". The id SHALL stay `default` and the Default space SHALL keep using the global store folder.

#### Scenario: The user renames Default

- **WHEN** the user renames the Default space to `Main` in the web app
- **THEN** OMMS SHALL save the name in `spaces.json`, and the card, the sidebar tree, the status and the context line `Active memory space: Main` SHALL show `Main`
- **AND** the id SHALL still be `default` and the store folder SHALL be unchanged

#### Scenario: The custom name survives a restart

- **WHEN** OMMS restarts after the rename and Default is active
- **THEN** the active space name SHALL be `Main`

#### Scenario: The registry cannot be read

- **WHEN** `spaces.json` is missing or not valid
- **THEN** the Default space SHALL be named "Default"

#### Scenario: The user restores the original name

- **WHEN** the user renames the Default space to `Default`
- **THEN** OMMS SHALL remove the custom name from `spaces.json`

### Requirement: The Default name follows the display name rules

The custom name of the Default space SHALL have 1 to 60 characters and SHALL be unique without regard to case across all spaces. A rename of Default SHALL be possible only in the web app, as for every other space.

#### Scenario: The name is taken

- **WHEN** the user renames Default to `experiments` and a space named `Experiments` exists
- **THEN** OMMS SHALL refuse with a message that names the existing space

#### Scenario: A host other than the web app asks for the rename

- **WHEN** the CLI or the `memory` tool is asked to rename the Default space
- **THEN** OMMS SHALL refuse and SHALL say that only the web app can rename a space

### Requirement: Each space folder holds a space.json label

Every space folder, the Default storage folder included, SHALL hold a file `space.json` with the space id, the display name and the creation time. OMMS SHALL write it when it creates a space, SHALL rewrite it atomically when the space is renamed, and SHALL add it at start-up to a folder that has none. The registry SHALL stay the only source OMMS reads to find, name or list spaces. A missing or unreadable `space.json` SHALL NOT change any space behaviour.

#### Scenario: A rename updates the label

- **WHEN** the user renames `Work` to `Tech`
- **THEN** `space.json` in that space's folder SHALL hold the name `Tech`

#### Scenario: An older folder gets a label

- **WHEN** OMMS starts and a space folder has no `space.json`
- **THEN** OMMS SHALL write one from the registry entry and SHALL change no other file in the folder

#### Scenario: A broken label is ignored

- **WHEN** `space.json` in a space folder is not valid JSON
- **THEN** the space SHALL keep its name from the registry, and OMMS SHALL rewrite the file on the next rename or start-up

### Requirement: Output names a space by its display name

The CLI and the `memory` tool SHALL name each space by its display name. When the output also shows the id, the id SHALL follow the name. Every command and tool action that takes a space SHALL accept the display name, without regard to case, or the id.

#### Scenario: Listing spaces

- **WHEN** the user runs `om-memory-system space list`
- **THEN** each line SHALL start with the display name, and the id SHALL appear after it

#### Scenario: Using a space by name

- **WHEN** an agent calls the `memory` tool with mode `space`, action `use` and name `tech`
- **THEN** OMMS SHALL switch to the space named `Tech`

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
