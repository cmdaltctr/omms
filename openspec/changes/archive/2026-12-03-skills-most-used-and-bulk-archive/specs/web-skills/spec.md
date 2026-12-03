## ADDED Requirements

### Requirement: The Most used chip ranks skills by use

The Ranked skills filter row SHALL offer a blue **Most used** chip with its count, after **All**. It SHALL list the skills used at least once in the 30-day ranking window, most used first, then by name, whatever the sort menu says. Each row SHALL show a rank label such as **(1)** before the name. The rank SHALL not change when the name filter hides other rows.

#### Scenario: Two skills used

- **WHEN** in the last 30 days `s-handoff` was used 32 times, `openspec-propose` 21 times and every other ranked skill 0 times
- **THEN** **Most used (2)** SHALL list **(1) s-handoff** with "32 uses · 60% of calls" and **(2) openspec-propose** with "21 uses · 40% of calls"

#### Scenario: Filter keeps the rank

- **WHEN** the reader types `openspec` in the name filter with **Most used** chosen
- **THEN** the row SHALL still read **(2) openspec-propose**

### Requirement: Most used rows show their share of calls

Each **Most used** row SHALL show a small line "N uses · P% of calls". P SHALL be the skill's uses divided by all uses of ranked skills in the same window, as a whole percent, or "<1%" when it is above zero and below one.

#### Scenario: A small share

- **WHEN** a skill has 1 use out of 400 in the window
- **THEN** its line SHALL read "1 use · <1% of calls" in English

### Requirement: Blue marks only Most used

The **Not modified** chip SHALL use the neutral colour of **All**, so blue on the filter row means only **Most used**.

#### Scenario: Filter row colours

- **WHEN** the reader views the filter row
- **THEN** **Most used** SHALL be blue, **Unused** red, **Modified** green and **Not modified** neutral

### Requirement: An info button shows what a skill is for

Each skill row in the ranked list, the **Most used** list and the **Unused** list SHALL show an "i" button beside the skill name. Pressing it SHALL open a short panel with the skill name, its folder and the `description` from its `SKILL.md` frontmatter, without leaving the list. A skill with no description SHALL say that it has no description. Text inside `<private>` tags SHALL NOT show.

#### Scenario: A row that is one button

- **WHEN** the whole row is one button, as in the ranked list
- **THEN** the "i" button SHALL sit at the end of the row, because a button cannot hold another button

#### Scenario: A described skill

- **WHEN** the reader presses the "i" button beside `cloudflare-workers`, whose frontmatter description is "Deploy and debug Cloudflare Workers"
- **THEN** the panel SHALL show "Deploy and debug Cloudflare Workers"

#### Scenario: No description

- **WHEN** a skill's frontmatter has no `description`
- **THEN** the panel SHALL say that the skill has no description

### Requirement: The name filter works in every chip

The one **Filter skills by name** box SHALL stay visible beside the filter chips at 390 px and 1280 px widths, and SHALL list, in every chip including **Most used** and **Unused**, only the skills whose name contains the typed text, ignoring case. The page SHALL NOT add a second skill search box.

#### Scenario: Typing part of a name

- **WHEN** the reader chooses **Unused** and types `clou`
- **THEN** the list SHALL show every unused skill whose name contains `clou`, such as `cloudflare-workers` and `cloudflare-email-service`, and no other

### Requirement: An unused skill can be locked

Each row in the **Unused** list SHALL offer a **Lock** toggle. A locked skill SHALL show a lock mark, SHALL stay where it is when **Archive all** or **Auto archive** runs, and SHALL stay locked after the web app restarts. A locked skill SHALL still offer its own **Archive** and **Delete**, which ask first as before. **Unlock** SHALL clear the lock.

#### Scenario: Lock survives a restart

- **WHEN** the reader locks `s-rare` and the web app restarts
- **THEN** `s-rare` SHALL still show as locked in the **Unused** list

#### Scenario: Locked skill is skipped

- **WHEN** `s-rare` is locked and the reader confirms **Archive all**
- **THEN** `~/.agents/skills/s-rare` SHALL still exist

### Requirement: Archive all archives every unlocked unused skill

The **Unused** list SHALL offer **Archive all**. It SHALL first show a preview of every unlocked unused skill the current folder and name filter show, with the folder each moves to as `archived/<name>/`, the number of locked skills it skips, and the reason for each skill it cannot archive. Nothing SHALL move until the reader confirms.

#### Scenario: Archive all with a filter

- **WHEN** the **Unused** list shows 40 skills after the reader types `run`, 2 of them locked, and the reader confirms **Archive all**
- **THEN** the 38 unlocked skills SHALL move to `archived/<name>/` and the 2 locked skills and every unused skill not shown SHALL stay

### Requirement: Bulk archive reports each skill

After the reader confirms **Archive all** or **Auto archive**, OMMS SHALL archive each skill as one-by-one **Archive** does and SHALL report how many moved and which were refused and why. One refusal SHALL NOT stop the others. A skill used or locked since the preview SHALL stay in place.

#### Scenario: Used between preview and confirm

- **WHEN** a skill in the preview is used before the reader confirms
- **THEN** that skill SHALL stay in place and the result SHALL say that it is now used

#### Scenario: One refusal

- **WHEN** one skill in the preview is a link outside every watched folder
- **THEN** the others SHALL move and the result SHALL name that skill with the reason

### Requirement: Auto archive groups unused skills into folders

The **Unused** list SHALL offer **Auto archive**. It SHALL first show a preview of groups for every unlocked unused skill the current folder and name filter show. Each group SHALL show its folder name and skills; a skill with no group SHALL archive without one. Nothing SHALL move until the reader confirms. Then OMMS SHALL move each grouped skill to `archived/<group>/<name>/` and each other skill to `archived/<name>/`.

#### Scenario: Cloudflare skills by name

- **WHEN** `cloudflare-workers`, `cloudflare-email-service` and `cloudflare-one` are unused and unlocked and the reader chooses **By name** and confirms
- **THEN** they SHALL move to `~/.agents/skills/archived/cloudflare/cloudflare-workers`, `.../cloudflare/cloudflare-email-service` and `.../cloudflare/cloudflare-one`

#### Scenario: A one-skill group

- **WHEN** only one unused skill would form a group
- **THEN** the preview SHALL show it without a group and it SHALL move to `archived/<name>/`

### Requirement: Auto archive groups by similarity or by name

The Auto archive preview SHALL offer a switch between **By similarity**, which compares names and descriptions with the configured embedding model and stores nothing, and **By name**, which groups skills that share a name word. When the embedding model is not available, the preview SHALL use **By name** and SHALL say why **By similarity** is off.

#### Scenario: Embedding model unavailable

- **WHEN** the embedding model fails while the preview loads
- **THEN** the preview SHALL show groups **By name** and SHALL say that **By similarity** needs the embedding model

### Requirement: The reader can edit Auto archive groups

The Auto archive preview SHALL let the reader rename a group and remove a group, whose skills then archive without a group. A group name SHALL be lowercase letters, digits and dashes, and SHALL NOT be `archived`.

#### Scenario: Renamed group

- **WHEN** the reader renames the group `cloudflare` to `cf` and confirms
- **THEN** the skills SHALL move under `archived/cf/`

#### Scenario: Unsafe group name

- **WHEN** the reader renames a group to `../x` or `archived`
- **THEN** the preview SHALL refuse the name with the reason in words and SHALL keep the confirm button disabled

### Requirement: Bulk archive buttons explain themselves

**Archive all** and **Auto archive** SHALL each have an "i" button beside them that opens the same kind of explanation panel the Memory page uses for **AI Cleanup**. Each panel SHALL say in plain words what the button does, that locked skills are skipped, that nothing moves until the reader confirms the preview, and that archived skills can be restored from **Archived skills** in the Watched folders section. The text SHALL be available in English, Chinese and Arabic.

#### Scenario: Auto archive explanation

- **WHEN** the reader presses the "i" button beside **Auto archive**
- **THEN** a panel SHALL explain that it groups unused skills into folders by similarity or by name, skips locked skills, moves nothing until the preview is confirmed, and that each skill can be restored from **Archived skills**

#### Scenario: Arabic page

- **WHEN** the page language is Arabic and the reader presses the "i" button beside **Archive all**
- **THEN** the panel SHALL show the Arabic text

## MODIFIED Requirements

### Requirement: The Skills section lists unused skills

The Skills section SHALL offer an **Unused** filter with its count. It SHALL list the watched skills with no use in the chosen Activity range, which is the last 30 days by default, and SHALL say which range it uses. Each row SHALL show the skill name, an info button, its folder and its last use, and SHALL offer **Lock**, **Archive** and **Delete**. Selecting **Unused skills** in the count strip SHALL select this filter. The activity reply SHALL list these skills as `unused`.

#### Scenario: One skill unused for 30 days

- **WHEN** a watched skill had no use in the last 30 days and the range is the default
- **THEN** the **Unused** filter SHALL read **Unused (1)** and list that skill with **Archive** and **Delete**

#### Scenario: A longer range

- **WHEN** the reader chooses a range in which that skill was used
- **THEN** the skill SHALL NOT be listed as unused

#### Scenario: The Unused chip is red

- **WHEN** the reader views the Ranked skills filter row
- **THEN** the **Unused** chip SHALL use the danger (red) colour whether or not it is chosen

### Requirement: An archived skill can be restored

The Watched folders section SHALL list archived skills with their name, former folder, archive date and file count, each with **Restore** and **Delete permanently**. A skill archived into a group folder SHALL show its group, and SHALL restore and delete like any other archived skill. **Restore** SHALL confirm first and SHALL move the folder back to where it came from. When something already exists at that place, or its parent folder is gone, restore SHALL change nothing and SHALL say why.

#### Scenario: Restore

- **WHEN** the reader restores `s-old` and confirms
- **THEN** `~/.agents/skills/s-old/SKILL.md` SHALL exist again and `s-old` SHALL show in the skill list with its recorded uses

#### Scenario: The place is taken

- **WHEN** a new `~/.agents/skills/s-old` folder exists and the reader restores the archived `s-old`
- **THEN** nothing SHALL move and the dialog SHALL say that a folder already exists there

#### Scenario: Restore from a group

- **WHEN** `cloudflare-workers` was archived to `~/.agents/skills/archived/cloudflare/cloudflare-workers` and the reader restores it
- **THEN** `~/.agents/skills/cloudflare-workers/SKILL.md` SHALL exist again
- **AND** when `archived/cloudflare` is then empty, it SHALL be removed

#### Scenario: Archived by hand

- **WHEN** the owner put `s-hand` in `~/.agents/skills/archived` by hand
- **THEN** the archived list SHALL show `s-hand` as archived by hand
