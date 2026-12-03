## MODIFIED Requirements

### Requirement: The archived folder is skipped everywhere

OMMS SHALL skip the folder named `archived` directly inside each watched folder, unless that folder itself holds a `SKILL.md`. A folder directly inside `archived` that holds no `SKILL.md`, `SKILL.md.archived` or archive record SHALL be read as a group folder, whose direct subfolders are archived skills. OMMS SHALL read no deeper than that. A skill inside it SHALL NOT be listed, ranked, counted as unused, matched to a recorded use, drafted or offered to the agent `skills` tool. Archive SHALL rename the moved `SKILL.md` to `SKILL.md.archived`, so a host that searches deeper folders for `SKILL.md` does not load it.

#### Scenario: An archived skill is not listed

- **WHEN** `~/.agents/skills/archived/s-old/SKILL.md.archived` exists
- **THEN** the skill list, the ranking, the unused list and the agent `skills` tool mode `list` SHALL NOT include `s-old`

#### Scenario: No skill file left for hosts

- **WHEN** OMMS archives `s-old`
- **THEN** no file named `SKILL.md` SHALL exist anywhere under `~/.agents/skills/archived/s-old`

#### Scenario: A folder archived by hand

- **WHEN** the owner moved `s-hand/SKILL.md` into `~/.agents/skills/archived/s-hand/` by hand
- **THEN** OMMS SHALL NOT list `s-hand` as a skill and SHALL list it as archived by hand

#### Scenario: A skill named archived

- **WHEN** `~/.agents/skills/archived/SKILL.md` exists
- **THEN** OMMS SHALL list the skill `archived` as before
- **AND** archive in `~/.agents/skills` SHALL refuse with the reason that a skill named archived already uses that folder

#### Scenario: A grouped archived skill is not listed

- **WHEN** `~/.agents/skills/archived/cloudflare/cloudflare-one/SKILL.md.archived` exists
- **THEN** the skill list, the ranking, the unused list and the agent `skills` tool mode `list` SHALL NOT include `cloudflare-one`
- **AND** the archived list SHALL include `cloudflare-one` with group `cloudflare`

#### Scenario: Grouped by hand

- **WHEN** the owner moved `s-hand/SKILL.md` into `~/.agents/skills/archived/misc/s-hand/` by hand
- **THEN** OMMS SHALL list `s-hand` as archived by hand in group `misc`

### Requirement: Archive, restore and delete share one code path

The web page, `om-memory-system skills` and the agent `skills` tool SHALL archive, archive all, auto archive, lock, unlock, restore, list archived skills and delete through the same skill operations, with the same refusals and results. Archive all and auto archive without a confirmation SHALL return a preview and change nothing, and with a confirmation SHALL check again that each skill is unused and unlocked before it moves. Archive and delete without a confirmation SHALL return a preview and change nothing. Delete SHALL run only when the confirmation equals the skill name.

#### Scenario: Preview from the terminal

- **WHEN** the user runs `om-memory-system skills archive s-old` without `--yes`
- **THEN** the command SHALL print the real path, file count and links, and SHALL move nothing

#### Scenario: Delete from the terminal

- **WHEN** the user runs `om-memory-system skills delete s-old --yes`
- **THEN** the command SHALL refuse and say that delete needs `--confirm s-old`
- **AND** `om-memory-system skills delete s-old --confirm s-old` SHALL delete the folder

#### Scenario: An agent deletes without the name

- **WHEN** an agent calls `skills` with mode `delete` and skill `s-old` and no `confirm`
- **THEN** the tool SHALL return the preview and SHALL NOT delete anything

#### Scenario: Same refusal everywhere

- **WHEN** the skill folder is a link outside every watched folder
- **THEN** the page, the command and the tool SHALL each refuse with the same reason

#### Scenario: Auto archive from the terminal

- **WHEN** the user runs `om-memory-system skills auto-archive --by name` without `--yes`
- **THEN** the command SHALL print the groups and skills and SHALL move nothing

#### Scenario: An agent archives all without confirm

- **WHEN** an agent calls `skills` with mode `archive-all` and no `confirm`
- **THEN** the tool SHALL return the preview and SHALL NOT move anything

#### Scenario: Bulk archive while skill learning is off

- **WHEN** `skillLearning` is off and the user runs `om-memory-system skills archive-all --yes`
- **THEN** the command SHALL refuse with the reason that skill learning is off and SHALL move nothing, because with no recorded uses every skill would look unused

#### Scenario: Lock from the terminal

- **WHEN** the user runs `om-memory-system skills lock s-rare`
- **THEN** the page SHALL show `s-rare` as locked and `archive-all` SHALL skip it
