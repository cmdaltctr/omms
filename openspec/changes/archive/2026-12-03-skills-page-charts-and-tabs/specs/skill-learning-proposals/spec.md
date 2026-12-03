## ADDED Requirements

### Requirement: The archived folder is skipped everywhere

OMMS SHALL skip the folder named `archived` directly inside each watched folder, unless that folder itself holds a `SKILL.md`. A skill inside it SHALL NOT be listed, ranked, counted as unused, matched to a recorded use, drafted or offered to the agent `skills` tool. Archive SHALL rename the moved `SKILL.md` to `SKILL.md.archived`, so a host that searches deeper folders for `SKILL.md` does not load it.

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

### Requirement: Archive, restore and delete share one code path

The web page, `om-memory-system skills` and the agent `skills` tool SHALL archive, restore, list archived skills and delete through the same skill operations, with the same refusals and results. Archive and delete without a confirmation SHALL return a preview and change nothing. Delete SHALL run only when the confirmation equals the skill name.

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

## MODIFIED Requirements

### Requirement: Skills are found in nested folders

OMMS SHALL find every `SKILL.md` up to four folder levels below each watched folder, except inside the `archived` folder of a watched folder. A skill's name SHALL be the `name` in its front matter, or its folder name when the front matter has none. When two skills share a name, both SHALL be listed with their paths.

#### Scenario: A category folder

- **WHEN** a watched folder holds `web/search/s-web-search/SKILL.md`
- **THEN** OMMS SHALL list skill `s-web-search` at that path

#### Scenario: The archived folder

- **WHEN** a watched folder holds `archived/s-old/SKILL.md`
- **THEN** OMMS SHALL NOT list `s-old`

### Requirement: OMMS writes only SKILL.md inside a watched folder

OMMS SHALL write only `SKILL.md` files whose resolved real path stays inside a watched folder's real path. Archive, restore and delete MAY also move, rename or remove a skill folder, `SKILL.md.archived` and `.omms-archived.json`, only when every resolved real path stays inside a watched folder. New skill names SHALL use lower-case letters, digits and hyphens. Writes SHALL replace the file atomically so readers never see half a file.

#### Scenario: A link that leaves the folder

- **WHEN** a skill folder is a link to a folder outside every watched folder
- **THEN** applying a proposal for it SHALL fail and the file SHALL NOT change

#### Scenario: Archive of a link that leaves the folder

- **WHEN** a skill folder is a link to a folder outside every watched folder
- **THEN** archive and delete SHALL refuse and no file SHALL change

### Requirement: Agents and the terminal reach the same operations

Pi, OpenCode and Claude Code SHALL offer one `skills` tool with modes `list`, `ideas`, `draft`, `evidence`, `propose`, `proposals`, `show`, `apply`, `reject`, `undo`, `archived`, `archive`, `restore`, `delete` and `help`. The `om-memory-system skills` command SHALL offer the same modes, `delete-turns` and `record-past`. Results SHALL match the web page for the same store.

#### Scenario: An agent applies a proposal

- **WHEN** an agent calls `skills` with mode `apply` and a pending proposal id
- **THEN** OMMS SHALL apply it with the same checks as the page
- **AND** the proposal SHALL record that an agent applied it

#### Scenario: Recording is off

- **WHEN** `skillLearning` is `false` and an agent calls `skills` with mode `list`
- **THEN** the tool SHALL say that recording is off and where to turn it on

#### Scenario: The proposals mode returns summaries

- **WHEN** an agent calls `skills` with mode `proposals`, or the user runs `om-memory-system skills proposals --json`
- **THEN** each proposal in the result data SHALL have the summary fields of a proposal list and SHALL NOT have `content` or `diff`
- **AND** mode `show` with the proposal id SHALL return the full proposal with `content` and `diff`

#### Scenario: An agent archives a skill

- **WHEN** an agent calls `skills` with mode `archive`, skill `s-old` and `confirm` true
- **THEN** OMMS SHALL archive it with the same checks as the page
