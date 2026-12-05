# skill-learning-proposals Specification

## Purpose

Turns recorded turns into ranked skills and reviewed proposals that improve existing skills or add new ones, applied by hand or automatically, with undo, from the web page, the terminal or an agent tool.

## Requirements

### Requirement: The user chooses the skill folders OMMS watches

`skillFolders` in the global config SHALL list the folders OMMS reads skills from and may write skills to. When it is unset, OMMS SHALL use `~/.agents/skills` and the `skills` folder in the Claude Code folder in use, each only when it exists. Each entry SHALL be an absolute path to an existing folder, or `~/` followed by a path.

#### Scenario: Unset with both folders present

- **WHEN** `skillFolders` is unset and both `~/.agents/skills` and `~/.claude/skills` exist
- **THEN** OMMS SHALL watch both folders

#### Scenario: A folder that does not exist

- **WHEN** the user adds a folder that does not exist
- **THEN** the save SHALL fail with a message that names the folder

### Requirement: Skills are found in nested folders

OMMS SHALL find every `SKILL.md` up to four folder levels below each watched folder, except inside the `archived` folder of a watched folder. A skill's name SHALL be the `name` in its front matter, or its folder name when the front matter has none. When two skills share a name, both SHALL be listed with their paths.

#### Scenario: A category folder

- **WHEN** a watched folder holds `web/search/s-web-search/SKILL.md`
- **THEN** OMMS SHALL list skill `s-web-search` at that path

#### Scenario: The archived folder

- **WHEN** a watched folder holds `archived/s-old/SKILL.md`
- **THEN** OMMS SHALL NOT list `s-old`

### Requirement: Skills are ranked by use and attention in the last 30 days

For each skill, OMMS SHALL count from recorded turns in the last 30 days: U, the turns that used it; F, the turns that used it and had a failed tool call after the skill was used in that turn; and the time of last use. The list SHALL sort by use count, highest first, then name, or on request by attention, highest first, then use count, then name. A draft that proposes no change SHALL count as a proposal for the Suggested rule.

#### Scenario: Heavy use against rough use

- **WHEN** skill A has 40 uses and 0 failed turns, and skill B has 6 uses and 4 failed turns
- **THEN** the default list SHALL put A first
- **AND** the list sorted by attention SHALL put B first

#### Scenario: One use and one failure

- **WHEN** a skill has 1 use and 1 failed turn
- **THEN** its attention SHALL be 0.67
- **AND** it SHALL NOT be marked **Suggested**, because U is below 5

#### Scenario: A busy skill with failures

- **WHEN** `s-web-search` was used in 12 turns in the last 30 days and 4 of them had a failed tool call
- **THEN** the list SHALL show 12 uses and 4 failed turns
- **AND** the skill SHALL be marked **Suggested**

#### Scenario: A draft proposes no change

- **WHEN** `s-web-search` is marked **Suggested** and a draft for it returns **No change proposed**
- **THEN** the skill SHALL NOT be marked **Suggested**
- **AND** the skill SHALL be marked **Suggested** again after a new turn that uses it has a failed tool call

#### Scenario: A skill outside the watched folders

- **WHEN** a turn used a skill that has no `SKILL.md` in a watched folder
- **THEN** the list SHALL show it with the note **Not in a watched folder** and SHALL NOT offer a draft

### Requirement: Failures count only after the skill was used

OMMS SHALL record, for each skill use, the position of the tool call that loaded it, and -1 for a slash command. A use with no recorded position SHALL count as -1. When a turn used a skill more than once, the earliest use SHALL decide which failed tool calls count.

#### Scenario: A failure before the skill loaded

- **WHEN** a turn has a failed tool call at position 0 and the skill is loaded by the tool call at position 1
- **THEN** that turn SHALL NOT count as a failed turn for the skill

#### Scenario: A slash-command skill

- **WHEN** a turn invokes the skill by its slash form and any tool call in that turn fails
- **THEN** that turn SHALL count as a failed turn for the skill

### Requirement: Attention score and the Suggested rule

OMMS SHALL give each skill an attention score of (F + 1) / (U + 2), rounded to two decimals. A skill SHALL be marked **Suggested** when it is in a watched folder, U is 5 or more, attention is 0.3 or more, and a failed turn happened since the later of its last proposal and last review.

#### Scenario: Attention below the minimum

- **WHEN** a skill has 40 uses and 1 failed turn
- **THEN** its attention SHALL be 0.05
- **AND** it SHALL NOT be marked **Suggested**

### Requirement: An improvement draft is a reviewed diff

Drafting an improvement for a skill SHALL send its current `SKILL.md` and at most 20 of the most recent recorded turns that used it to the external API model. OMMS SHALL save the reply as a pending proposal with the revised file, a summary, the turns it used as evidence, a diff against the current file, and a hash of the file it started from.

#### Scenario: A draft with changes

- **WHEN** the user drafts an improvement for `s-web-search` and the model returns a revised file
- **THEN** a pending proposal SHALL show the diff, the summary and links to the evidence turns

#### Scenario: No change proposed

- **WHEN** the model returns a file identical to the current one
- **THEN** OMMS SHALL save no proposal and SHALL say **No change proposed**

#### Scenario: External API not set up

- **WHEN** the external API is not fully configured
- **THEN** drafting SHALL be unavailable with a link to the External API card

### Requirement: New skill ideas come from recorded turns

**Find new skill ideas** SHALL send a compact list of up to 200 recent recorded turns and the names and descriptions of watched skills to the external API model. It SHALL return at most three ideas, each with a name, a description, a reason and evidence turns. An idea whose name matches a watched skill SHALL be dropped.

#### Scenario: An idea is drafted

- **WHEN** the user chooses an idea and a watched folder and selects **Draft skill**
- **THEN** a pending proposal of kind `new` SHALL hold a full `SKILL.md` with `name` and `description` front matter

### Requirement: Each skill is in manual or automatic mode

Each skill SHALL have a mode, `manual` by default. In manual mode a proposal SHALL be applied only when the user, or an agent through the `skills` tool, applies it. In automatic mode OMMS SHALL draft an improvement once the skill has 10 new uses since its last review and at least 24 hours have passed, and SHALL apply it without asking.

#### Scenario: Manual mode

- **WHEN** a skill in manual mode has a pending proposal
- **THEN** its file SHALL stay unchanged until the proposal is applied

#### Scenario: Automatic mode

- **WHEN** a skill in automatic mode reaches 10 new uses 30 hours after its last review
- **THEN** OMMS SHALL draft and apply an improvement
- **AND** the proposal SHALL show **Applied automatically** with **Undo**

### Requirement: A failed draft waits before automatic review tries again

When a draft fails, OMMS SHALL log a fixed reason code (`timeout`, `http-<status>`, `invalid-reply`, `not-configured` or `error`) with no turn text. Automatic review SHALL then start no draft for 10 minutes. This wait SHALL NOT pause profile learning, and a profile failure SHALL NOT pause skill drafting. Only one automatic review SHALL run at a time across processes.

#### Scenario: The external API times out

- **WHEN** an automatic draft times out
- **THEN** the log SHALL hold one record with reason `timeout`
- **AND** no automatic draft SHALL start for 10 minutes while profile learning keeps running

### Requirement: A proposal applies only to the file it was drafted from

Before writing, OMMS SHALL compare the file on disk with the hash saved in the proposal. When they differ, the proposal SHALL become `stale` and the file SHALL NOT change. A new-skill proposal SHALL NOT overwrite an existing file. This SHALL apply in both modes.

#### Scenario: The user edited the file after the draft

- **WHEN** the user edits `SKILL.md` by hand and then applies an older proposal for it
- **THEN** the file SHALL keep the user's edit
- **AND** the proposal SHALL show **Stale: the file changed since this draft**

### Requirement: OMMS writes only SKILL.md inside a watched folder

OMMS SHALL write only `SKILL.md` files whose resolved real path stays inside a watched folder's real path. Archive, restore and delete MAY also move, rename or remove a skill folder, `SKILL.md.archived` and `.omms-archived.json`, only when every resolved real path stays inside a watched folder. New skill names SHALL use lower-case letters, digits and hyphens. Writes SHALL replace the file atomically so readers never see half a file.

#### Scenario: A link that leaves the folder

- **WHEN** a skill folder is a link to a folder outside every watched folder
- **THEN** applying a proposal for it SHALL fail and the file SHALL NOT change

#### Scenario: Archive of a link that leaves the folder

- **WHEN** a skill folder is a link to a folder outside every watched folder
- **THEN** archive and delete SHALL refuse and no file SHALL change

### Requirement: An applied proposal can be undone

Each apply SHALL first save the previous file content in `skills.db`. **Undo** SHALL restore that content, or delete the file for a new skill, only when the file still matches what OMMS wrote. When it does not match, undo SHALL refuse and SHALL show the saved content.

#### Scenario: Undo after an automatic apply

- **WHEN** the user selects **Undo** on an automatic proposal and the file is unchanged since
- **THEN** the file SHALL hold its previous content
- **AND** the proposal SHALL show `undone`

### Requirement: Agents and the terminal reach the same operations

Pi, OpenCode and Claude Code SHALL offer one `skills` tool with modes `list`, `ideas`, `draft`, `evidence`, `propose`, `proposals`, `show`, `apply`, `reject`, `undo`, `archived`, `archive`, `restore`, `delete`, `workflows`, `promote-workflow` and `help`. The `om-memory-system skills` command SHALL offer the same modes, `delete-turns` and `record-past`. Results SHALL match the web page for the same store.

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

#### Scenario: Terminal and agent promote the same workflow

- **WHEN** the user runs `om-memory-system skills workflows --json` or an agent calls `skills` with mode `workflows`
- **THEN** both SHALL return the same ranked profile workflows for that project store
- **AND** calling `promote-workflow` with the returned workflow id and a watched folder SHALL save the same pending `new` proposal into `skills.db`

### Requirement: An agent can fix a skill without the external API

The `skills` tool SHALL let the coding agent read a skill's evidence (`evidence`) and propose a revised `SKILL.md` itself (`propose`), with no model call by OMMS. `propose` SHALL compute the base hash and diff from the file on disk, record that the agent drafted it, and refuse content over 100 KB. The tool description SHALL say that the turn text enters the agent's own session.

#### Scenario: Evidence for a skill

- **WHEN** an agent calls `skills` with mode `evidence` and a watched skill that has recorded uses
- **THEN** the reply SHALL hold the path, the current `SKILL.md`, the uses, failed turns and attention, and the newest recorded turns with their tool calls, outcomes and errors
- **AND** turns with a failed call after the skill loaded SHALL come first, cut to 4,000 characters each and 60,000 in total
- **AND** OMMS SHALL make no external API call

#### Scenario: The agent proposes a revised file

- **WHEN** an agent calls `skills` with mode `propose`, the skill, a changed `content` and a summary
- **THEN** OMMS SHALL save a pending proposal with a line diff against the file on disk
- **AND** the reply SHALL show the diff, and the file SHALL NOT change

#### Scenario: Identical content gives no change

- **WHEN** the proposed content equals the current file
- **THEN** OMMS SHALL save no proposal, SHALL reply `no-change`, and SHALL count it as a review

#### Scenario: Apply still waits for the user's request

- **WHEN** an agent has proposed a revised file
- **THEN** the file SHALL change only after a separate `apply` call, which the tool description reserves for when the user asks

### Requirement: Proposal lists return summaries

Every list of proposals that OMMS returns SHALL hold, for each proposal, its id, kind, skill name, skill path, state, who applied it, who drafted it, summary, evidence turn ids, creation and update times, added and removed line counts, `hasDiff` and `canUndo`. A list SHALL NOT hold the proposed content or the diff. `GET /api/skills/proposals/:id` SHALL return the full proposal with its content, diff and evidence turns.

#### Scenario: The proposals route

- **WHEN** a client calls `GET /api/skills/proposals`
- **THEN** no proposal in the reply SHALL have a `content` or a `diff` field
- **AND** each proposal SHALL have `added`, `removed`, `hasDiff` and `canUndo`

#### Scenario: The proposals of one skill

- **WHEN** a client calls `GET /api/skills/skill` for a skill with proposals
- **THEN** its proposals SHALL have the same summary fields as `GET /api/skills/proposals`

#### Scenario: The detail route

- **WHEN** a client calls `GET /api/skills/proposals/:id` for a stored proposal
- **THEN** the reply SHALL hold the proposal with its `content` and `diff`, and its evidence turns

### Requirement: Line counts in a list match the diff

The `added` and `removed` counts of a listed proposal SHALL be the lines that start with `+` and `-` in its diff, with hunk headers skipped. A proposal with no diff, such as a new skill, SHALL count every line of its content as added and none as removed.

#### Scenario: An improvement

- **WHEN** a pending improvement has a diff with 14 added lines and 2 removed lines
- **THEN** the list SHALL show `added` 14 and `removed` 2 for it

#### Scenario: A new skill

- **WHEN** a new-skill proposal has no diff and 40 lines of content
- **THEN** the list SHALL show `added` 40, `removed` 0 and `hasDiff` false for it

### Requirement: canUndo in a list matches undo

The `canUndo` value of each listed proposal SHALL be true only when **Undo** would accept that proposal now, with the same checks as undo. It SHALL be false for any proposal that is not applied.

#### Scenario: A later change rewrote the file

- **WHEN** two proposals of one skill were applied and the second rewrote the file
- **THEN** the list SHALL show `canUndo` false for the first and true for the second

### Requirement: The archived folder is skipped everywhere

OMMS SHALL skip the folder named `archived` directly inside each watched folder, unless that folder itself holds a `SKILL.md`. A folder directly inside `archived` that holds no `SKILL.md`, `SKILL.md.archived` or archive record SHALL be read as a group folder, whose direct subfolders are archived skills. OMMS SHALL read no deeper than that. A skill inside it SHALL NOT be listed, ranked, counted as unused, matched to a recorded use, drafted or offered to the agent `skills` tool.

#### Scenario: An archived skill is not listed

- **WHEN** `~/.agents/skills/archived/s-old/SKILL.md.archived` exists
- **THEN** the skill list, the ranking, the unused list and the agent `skills` tool mode `list` SHALL NOT include `s-old`

#### Scenario: No skill file left for hosts

- **WHEN** OMMS archives `s-old`
- **THEN** no file named `SKILL.md` SHALL exist anywhere under `~/.agents/skills/archived/s-old`
- **AND** the moved file SHALL be named `SKILL.md.archived`, so a host that searches deeper folders for `SKILL.md` does not load it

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

The web page, `om-memory-system skills` and the agent `skills` tool SHALL archive, archive all, auto archive, lock, unlock, restore, list archived skills and delete through the same skill operations, with the same refusals and results. Archive, archive all, auto archive and delete without a confirmation SHALL return a preview and change nothing. With a confirmation, archive all and auto archive SHALL check again that each skill is unused and unlocked before it moves.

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
- **AND** delete SHALL run only when `confirm` equals the skill name `s-old`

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

### Requirement: Workflow inspection and promotion work when recording is off

The `workflows` and `promote-workflow` modes SHALL NOT require `skillLearning` turn recording to be enabled, because they read the user profile and write pending proposals to `skills.db`. A read-only `skills.db` from a newer OMMS version SHALL still refuse writes during `promote-workflow` with `read-only`.

#### Scenario: Promote a workflow while recording is off

- **WHEN** `skillLearning` is `false` and the active profile contains a validated workflow
- **THEN** `workflows` SHALL list that workflow
- **AND** `promote-workflow` SHALL save a pending `new` proposal in `skills.db`

### Requirement: Workflow-generated proposals record workflow provenance

`skill_proposals.drafted_by` SHALL accept `workflow` in addition to `model` and `agent` without bumping `SKILL_SCHEMA_VERSION`. Offline deterministic workflow promotions SHALL record `draftedBy` as `workflow`, and `show` SHALL note that the proposal was generated from a profile workflow.

#### Scenario: Proposal generated offline from a workflow

- **WHEN** a workflow is promoted offline and inspected with mode `show` or `GET /api/skills/proposals`
- **THEN** the proposal SHALL report `draftedBy` as `workflow`
- **AND** `show` SHALL state that it was generated from a profile workflow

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
