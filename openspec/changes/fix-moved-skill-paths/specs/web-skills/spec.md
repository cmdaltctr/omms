## ADDED Requirements

### Requirement: The Unused row shows the skill's subfolder

When an unused skill does not sit directly in its watched folder, its row SHALL show the folders between the watched folder and the skill folder after the folder, ending in a path separator.

#### Scenario: A skill in a subfolder

- **WHEN** an unused skill sits at `~/.agents/skills/s-skills/s-handoff/SKILL.md`
- **THEN** its row SHALL read `~/.agents/skills · s-skills/ · Never used`

#### Scenario: A skill directly in the watched folder

- **WHEN** an unused skill sits at `~/.agents/skills/s-plan/SKILL.md`
- **THEN** its row SHALL read `~/.agents/skills · Never used`

### Requirement: The Unused list has a Refresh button

The Unused list header, and its empty view, SHALL show a Refresh button with an "i" panel. Refresh SHALL make the server drop its cached skill list and then reload the page's lists, which read the watched folders again. A failed Refresh SHALL NOT reload.

#### Scenario: A skill folder added within the cache minute

- **WHEN** the user adds a skill folder while the page is open and selects Refresh
- **THEN** the list SHALL show the new skill

#### Scenario: The "i" panel

- **WHEN** the user opens the "i" panel next to Refresh
- **THEN** it SHALL say that Refresh reads the watched folders again, reloads the lists, and is for use after a skill folder is added, moved or renamed while the page is open
