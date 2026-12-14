## MODIFIED Requirements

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
