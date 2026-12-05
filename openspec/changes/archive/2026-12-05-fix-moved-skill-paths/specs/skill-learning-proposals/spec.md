## ADDED Requirements

### Requirement: Recorded paths follow a moved skill

Before any skill operation or Skills page request (except the stats request, which reads no skill path), and before the automatic review, it SHALL move each recorded skill path whose file is gone to the one watched skill with the same folder name, in the recorded uses, proposals, versions, modes and locks. It SHALL move nothing for a path outside the watched folders, in a missing watched folder, of an archived skill, or whose folder name two watched skills share.

#### Scenario: A skill moved into a subfolder

- **WHEN** `~/.agents/skills/s-handoff/` with 34 recorded uses, an applied proposal, an automatic mode and a lock moves to `~/.agents/skills/s-skills/s-handoff/`
- **THEN** the list SHALL show `s-handoff` once, at the new path, with 34 uses, **Modified**, the automatic mode and the lock
- **AND** SHALL NOT show a **Not in a watched folder** row for it

#### Scenario: A mode already set at the new path

- **WHEN** a moved skill had a mode at its old path and the new path already has a mode
- **THEN** the mode at the new path SHALL stay

#### Scenario: Two skills share the folder name

- **WHEN** the old skill folder is gone and two watched skills have its folder name
- **THEN** the recorded path SHALL stay, and the list SHALL show its uses with **Not in a watched folder**

#### Scenario: An archived skill

- **WHEN** a skill was archived and another watched skill has its folder name
- **THEN** the archived skill's uses SHALL NOT move to the other skill

#### Scenario: The list and the activity read at the same time

- **WHEN** the Skills page reads the list and the activity at the same time after a locked skill moved
- **THEN** both reads SHALL succeed and the lock SHALL stay on the skill at its new path

#### Scenario: An operation right after a move

- **WHEN** a locked skill moved and the user runs `om-memory-system skills unlock` for it before opening the Skills page
- **THEN** the lock SHALL be removed

#### Scenario: The relink fails

- **WHEN** the relink cannot write because `skills.db` is busy
- **THEN** the read SHALL still answer, and OMMS SHALL NOT delete the moved skill's lock

#### Scenario: A move within the cache minute

- **WHEN** a locked skill moves less than a minute after the Skills page read the folders, and the page or the CLI reads again
- **THEN** OMMS SHALL keep the lock on the skill at its new path, and `unlock` SHALL remove it

#### Scenario: A new-skill proposal not yet applied

- **WHEN** a pending new-skill proposal names a folder that does not exist yet, and a watched skill elsewhere has that folder name
- **THEN** the proposal's path SHALL stay as it is

### Requirement: Restore all restores every archived skill

The `restore-all` skill operation SHALL be in the CLI (`skills restore-all [--yes]`) and in every host's `skills` tool. Without confirm it SHALL preview every archived skill and change no file. With confirm it SHALL restore each one as `restore` does; a refused skill SHALL stay archived without stopping the rest.

#### Scenario: Preview changes nothing

- **WHEN** an agent calls `restore-all` without `confirm`
- **THEN** OMMS SHALL list each archived skill, flat or in a group, and SHALL move no folder

#### Scenario: Confirm with one blocked skill

- **WHEN** `restore-all` runs with confirm and one skill's original folder already exists
- **THEN** OMMS SHALL restore the other skills, remove each group folder left empty, and leave the blocked skill archived with code `target-exists`

#### Scenario: Hosts pass confirm only when asked

- **WHEN** a host's `skills` tool receives `restore-all` without `confirm: true`
- **THEN** it SHALL call the CLI without `--yes`

#### Scenario: Nothing archived

- **WHEN** `restore-all` runs and no skill is archived
- **THEN** OMMS SHALL reply with code `none` and change nothing
