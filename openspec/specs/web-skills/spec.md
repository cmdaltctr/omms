# web-skills Specification

## Purpose

Gives skill learning its own page in the web UI and its own settings card, with clear warnings about what the user chooses to store on their computer.

## Requirements

### Requirement: The left bar has a Skills entry

The sidebar main list SHALL show a **Skills** entry after **User profile**, with an icon and an accessible label in every supported language. Selecting it SHALL open `/skills`. Opening `/skills` directly or reloading it SHALL show the same page.

#### Scenario: Open from the sidebar

- **WHEN** the user selects **Skills** in the sidebar
- **THEN** the browser SHALL show `/skills` and the Skills page

### Requirement: The Skills page lists ranked skills

The Skills page SHALL list skills from watched folders and recorded turns with name, uses, failed turns, attention, last use, mode and **Suggested** when it applies, without repeating the folder path on each row. With two or more watched folders, a **Folder** menu SHALL filter by folder, showing home paths as `~/...`. The user SHALL be able to filter by name, choose a remembered sort order and open one skill.

#### Scenario: A suggested skill

- **WHEN** a skill meets the **Suggested** rule
- **THEN** its row SHALL show the **Suggested** badge

#### Scenario: Two watched folders

- **WHEN** `~/.agents/skills` holds 12 skills and `~/.claude/skills` holds 3
- **THEN** the **Folder** menu SHALL offer **All folders**, `~/.agents/skills (12)` and `~/.claude/skills (3)`, and no row SHALL show a folder path

### Requirement: A skill view offers drafting and mode

The view for one skill SHALL show its path, its counts, its recent turns, a **Draft improvement** button, and a **Manual** or **Automatic** choice. Choosing **Automatic** SHALL first show a warning that OMMS will change the file without asking, and SHALL need confirmation.

#### Scenario: Turn on automatic mode

- **WHEN** the user chooses **Automatic** for a skill
- **THEN** the page SHALL show the warning and SHALL change the mode only after the user confirms

### Requirement: Proposals show a diff with actions

The page SHALL list proposals with their state: pending, applied, applied automatically, rejected, stale or undone. A pending proposal SHALL show a line diff, the summary and its evidence turns, with **Apply** and **Reject**, each of which SHALL confirm first. An applied proposal SHALL offer **Undo**. The page SHALL load the content, the diff and the evidence turns of a proposal when its card opens, not with the list.

#### Scenario: Apply from the page

- **WHEN** the user selects **Apply** on a pending proposal and confirms
- **THEN** the proposal SHALL show `applied` and offer **Undo**

#### Scenario: Cancel sends nothing

- **WHEN** the user selects **Reject** on a pending proposal and then **Cancel**
- **THEN** no request SHALL be sent and the proposal SHALL stay pending

#### Scenario: Show more loads the full proposal

- **WHEN** the user selects **Show more** on a compact proposal card
- **THEN** the page SHALL request that proposal by its id
- **AND** the card SHALL show the full line diff, or the content of a new skill, and the evidence turns

#### Scenario: The compact card uses the list counts

- **WHEN** the Skills page shows a compact proposal card
- **THEN** the line chip SHALL show the `added` and `removed` counts from the list
- **AND** the page SHALL NOT have requested the content or the diff of that proposal

#### Scenario: The full proposal cannot load

- **WHEN** the user selects **Show more** and the request for the proposal fails
- **THEN** the card SHALL say that the proposal could not be loaded and SHALL keep **Apply** and **Reject** available

### Requirement: The page manages watched folders

The Skills page SHALL show the watched folders, as `~/...` when they sit under the home folder, the number of skills found in each, and controls to add a folder by path and to remove one. Changes SHALL save `skillFolders` through the safe Settings save flow. Folder rows in `GET /api/skills` and `GET /api/skills/folders` SHALL carry the `~/...` form as `display`. Below the folders, the section SHALL list archived skills.

#### Scenario: Add a folder

- **WHEN** the user adds an existing folder that holds two skills
- **THEN** the folder SHALL be listed with **2 skills** and its skills SHALL join the list

#### Scenario: A folder under the home folder

- **WHEN** the watched folder is `/Users/sam/.agents/skills` and the home folder is `/Users/sam`
- **THEN** the row SHALL show `~/.agents/skills`

### Requirement: The Settings page has a Skill learning card

The Settings page SHALL show a **Skill learning** card, listed in the Settings sidebar tree. It SHALL hold a **Record agent turns** switch for `skillLearning`, a **Remove private text and secrets** switch for `skillLearningRedact`, the turn count and file size of `skills.db`, and **Delete recorded turns**.

#### Scenario: Open the card

- **WHEN** the user opens the Settings page
- **THEN** the **Skill learning** card SHALL show both switches and the store size

### Requirement: Turning on recording shows what is stored

When **Record agent turns** is on, the card SHALL show a warning callout. It SHALL say that OMMS stores full prompts, replies and tool calls in `skills.db` on this computer, that drafting sends recorded turns to the external API, and that the file holds whatever the turns hold. It SHALL also say that the memory chat sends skill counts and short change summaries to the external API, and no turn text.

#### Scenario: Recording on

- **WHEN** the user turns on **Record agent turns**
- **THEN** the warning callout SHALL appear in the card

#### Scenario: Chat named in the warning

- **WHEN** **Record agent turns** is on
- **THEN** the warning callout SHALL say that the memory chat sends skill counts and short change summaries to the external API

### Requirement: Turning off redaction shows a stronger warning

When **Remove private text and secrets** is off, the card SHALL show a danger callout. It SHALL say that `<private>` text, API keys and passwords will be stored as written and sent to the external API when drafting. Turning the switch off SHALL need confirmation.

#### Scenario: Redaction off

- **WHEN** the user turns off **Remove private text and secrets** and confirms
- **THEN** the danger callout SHALL appear and the setting SHALL save as `false`

### Requirement: Deleting turns asks first

**Delete recorded turns** SHALL show a confirmation with the number of turns to delete. Confirming SHALL delete them and update the count to 0.

#### Scenario: Confirm a delete

- **WHEN** the store holds 340 turns and the user confirms **Delete recorded turns**
- **THEN** the card SHALL show 0 turns

### Requirement: The import form has a Skill turns option

The Import chat history section on the Memory page SHALL show a **Skill turns** checkbox beside the project memories and user profile options. It SHALL be ticked by default when recording is on. When recording is off, it SHALL be cleared and disabled, with a note that links to the **Skill learning** card. Preview SHALL show the number of turns it would record.

#### Scenario: Recording off

- **WHEN** recording is off and the user opens the import form
- **THEN** **Skill turns** SHALL be disabled with a link to the settings card

#### Scenario: Only skill turns chosen

- **WHEN** the user ticks only **Skill turns** and runs the import
- **THEN** the progress bar SHALL show the phase **Skill turns** and no model SHALL be required

### Requirement: Turning recording on offers past turns

After the user turns **Record agent turns** on, the settings card SHALL offer **Record past turns**. The Skills page SHALL offer it too when no turns are recorded. It SHALL show progress and the count of turns recorded when it ends.

#### Scenario: Recording turned on

- **WHEN** the user turns on **Record agent turns**
- **THEN** the card SHALL show **Record past turns**
- **AND** starting it SHALL show progress until it ends

### Requirement: The page explains when recording is off

When `skillLearning` is `false`, the Skills page SHALL show an info callout above the Activity band that says nothing is recorded yet. The callout SHALL link to the **Recording** section on the same page, in place of the Settings card. Watched folders and existing proposals SHALL still be shown in their sections.

#### Scenario: Fresh install

- **WHEN** the user opens `/skills` with recording off
- **THEN** the page SHALL show the info callout with a link to the Recording section

#### Scenario: Following the notice link

- **WHEN** the user selects the notice link
- **THEN** the page SHALL show the Recording section with its chip pressed

### Requirement: A failed tool call count opens its details

On a recorded turn row of the Skills page, the label that counts failed tool calls SHALL be a button. Selecting it SHALL open a dialog that lists every failed call of that turn in order, with its position in the turn, tool name, error text and input. The page SHALL request the failed calls of that turn only when the user opens the dialog, and SHALL NOT include them in the turn list.

#### Scenario: Open the failed calls of a turn

- **WHEN** the user selects "2 failed tool calls" on a turn row
- **THEN** the page SHALL request the failed calls of that turn
- **AND** the dialog SHALL list both calls with tool name, error text and input

#### Scenario: A turn with no failures has no button

- **WHEN** a turn row has no failed tool call
- **THEN** the row SHALL NOT show the failed tool call label or a button for it

### Requirement: A failed call with no error text says so

When a failed call has no stored error text, the dialog SHALL show "No error text recorded" in place of the error. It SHALL still show the tool name and input.

#### Scenario: No error text

- **WHEN** a failed call has an `error` outcome and no error text
- **THEN** the dialog SHALL show "No error text recorded" for that call

### Requirement: The dialog keeps long input short and copyable

The dialog SHALL show at most the first 400 characters of a call's input, with a **Show full input** control for the rest. Each call SHALL have a **Copy** button that copies the tool name, error text and input. The server SHALL send at most 20000 characters of input per call and SHALL say when it cut the input.

#### Scenario: Long input

- **WHEN** a failed call has input longer than 400 characters
- **THEN** the dialog SHALL show the first 400 characters and a **Show full input** control
- **AND** selecting the control SHALL show the full received input

#### Scenario: The server cuts very long input

- **WHEN** a failed call has input longer than 20000 characters
- **THEN** the reply SHALL hold the first 20000 characters and mark the input as cut
- **AND** the dialog SHALL say that the input was cut

### Requirement: The dialog shows stored text only

The failed-call dialog SHALL show only text that skill learning already stored, after its `<private>` removal and secret redaction. The routes SHALL NOT write the text to the log, and SHALL NOT return tool output bodies, which are not stored.

#### Scenario: Redacted text stays redacted

- **WHEN** a turn was recorded with redaction on and its failed call input held a secret
- **THEN** the dialog SHALL show the redacted input as stored

### Requirement: The dialog reports a failed load

When the request for failed calls fails, the dialog SHALL say that the failed calls could not be loaded and SHALL offer **Close**. The turn list SHALL stay usable.

#### Scenario: The request fails

- **WHEN** the user opens the dialog and the request fails
- **THEN** the dialog SHALL show the message that the failed calls could not be loaded

### Requirement: The skill view groups repeated failures

The view for one skill SHALL show a **Failures** section below its recent turns. The section SHALL group the skill's failed calls by tool name and the first line of the error text, cut to 200 characters. Calls with no error text SHALL form one group per tool name. A trailing carriage return SHALL NOT be part of the first line. The section SHALL show at most 50 groups, the ones with the most calls first.

#### Scenario: One error repeats across turns

- **WHEN** the same tool fails with the same first error line in 5 turns that used the skill
- **THEN** the Failures section SHALL show one group with 5 calls over 5 turns

#### Scenario: Different errors form separate groups

- **WHEN** one tool fails with two different first error lines
- **THEN** the Failures section SHALL show two groups for that tool

#### Scenario: Many groups

- **WHEN** a skill has 60 groups
- **THEN** the Failures section SHALL show the 50 groups with the most calls

### Requirement: A failure group shows its counts and sample

Each group SHALL show the number of calls, the number of turns, the last time seen and a sample error. The groups SHALL page with the shared paged-list toolbar and footer, at the default page size of 5. The default order SHALL be by number of calls, most first, and the reader SHALL be able to change it with the shared sort control.

#### Scenario: Group order

- **WHEN** one group has 9 calls and another has 3
- **THEN** the group with 9 calls SHALL appear first under the default sort

#### Scenario: Paging the groups

- **WHEN** the Failures section holds 8 groups
- **THEN** the section SHALL show the first 5 with the shared footer
- **AND** the footer SHALL offer the second page

### Requirement: Only calls that count against the skill are grouped

The Failures section SHALL group only the failed calls that count against the skill by the ranking rule: calls after the skill was used, or every call of a turn the skill started by slash command.

#### Scenario: A failure before the skill was used

- **WHEN** a tool call fails before the turn loaded the skill
- **THEN** the Failures section SHALL NOT count that call

#### Scenario: No failures

- **WHEN** the skill has no failed call that counts against it
- **THEN** the Failures section SHALL say that no failed tool calls are recorded for this skill

### Requirement: A failure group opens its latest calls

Selecting a group in the Failures section SHALL open the failed-call dialog with the latest 5 calls of that group, newest first, each with the time and project of its turn. The groups reply SHALL carry those calls, so opening a group needs no second request.

#### Scenario: Open a group

- **WHEN** the user selects a group with 12 calls
- **THEN** the dialog SHALL list the latest 5 calls of the group, newest first
- **AND** the dialog SHALL say that 12 calls are in the group

### Requirement: The Failures section offers an explanation

The Failures section SHALL show an **Explain failures** button at its top. Selecting it SHALL send the skill's failure groups and its `SKILL.md` to the external API model and show the reply in the section.

#### Scenario: Explain a skill's failures

- **WHEN** the user selects **Explain failures** on a skill with three failure groups
- **THEN** the section SHALL show the explanation of those groups

### Requirement: The explanation has a summary and labelled causes

The reply SHALL have a plain summary and a list of causes. Each cause SHALL have a label (skill fix, host or harness bug, environment problem, or unknown), an explanation and suggested actions. The panel SHALL say that the suggestions are leads from error text only, because the model cannot see the host's code.

#### Scenario: Labelled causes

- **WHEN** the model returns a cause labelled host or harness bug
- **THEN** the panel SHALL show the label, the explanation and the suggested actions
- **AND** the panel SHALL say the suggestions are leads from error text only

### Requirement: The explanation is not saved

OMMS SHALL show the reply on the page only. It SHALL NOT store the reply or turn it into a proposal.

#### Scenario: The reply is not kept

- **WHEN** the user leaves the skill view and returns
- **THEN** the section SHALL NOT show the earlier explanation

### Requirement: The explanation sends grouped data only

The request to the model SHALL hold the skill name, its `SKILL.md`, and at most 10 failure groups, most calls first. Each group SHALL give the tool name, the first error line, the call count, the turn count, the last time seen and one input excerpt of at most 500 characters. The request SHALL NOT hold prompts, replies or tool input beyond those excerpts.

#### Scenario: More than 10 groups

- **WHEN** a skill has 14 failure groups
- **THEN** the request SHALL hold the 10 groups with the most calls

### Requirement: The button is disabled when it cannot work

The **Explain failures** button SHALL be disabled, with a note beside it, when skill learning is off, or when the skill has no failure group. It SHALL stay disabled while the groups or the settings load. The server SHALL refuse the explain request, and SHALL send nothing to a model, while skill learning is off. When the external API is not set up, selecting the button SHALL show a message with a link to the External API card and SHALL send nothing.

#### Scenario: Skill learning is off

- **WHEN** skill learning is off
- **THEN** the button SHALL be disabled
- **AND** the note SHALL say that skill learning must be on

#### Scenario: No external API

- **WHEN** the user selects the button and the external API is not set up
- **THEN** the page SHALL link to the External API card and SHALL NOT send a request to a model

### Requirement: The first use shows a warning

Before the first explanation, the page SHALL show a confirmation that says what is sent (failure groups, error text, short input excerpts, the `SKILL.md`), where it goes (the external API model), and that redaction applies as stored. The confirmation SHALL show a stronger warning when redaction is off. The page SHALL send nothing until the user confirms. The page SHALL remember the confirmation in the browser, and SHALL ask again when the browser cannot keep it.

#### Scenario: First use

- **WHEN** the user selects **Explain failures** for the first time in this browser
- **THEN** the page SHALL show the confirmation and SHALL send nothing until the user confirms

#### Scenario: Redaction is off

- **WHEN** redaction is off and the confirmation opens
- **THEN** the confirmation SHALL warn that text may hold secrets that were not removed

#### Scenario: Later uses

- **WHEN** the user has confirmed before in this browser
- **THEN** selecting the button SHALL send the request without the confirmation

### Requirement: An info button shows the warning again

An "i" button beside **Explain failures** SHALL open a popover with the same warning text. It SHALL close on Escape or a click outside. While the redaction setting is unknown, the warning SHALL be the stronger one.

#### Scenario: Open the info popover

- **WHEN** the user selects the "i" button
- **THEN** a popover SHALL show what is sent, where it goes and the redaction note

### Requirement: A failed explanation changes nothing

When the model call fails, the section SHALL show a message and keep the failure groups usable. OMMS SHALL log a fixed reason code and SHALL NOT log turn text or the reply.

#### Scenario: The model times out

- **WHEN** the explanation request times out
- **THEN** the section SHALL show an error message and the groups
- **AND** the log SHALL hold the code `timeout` and no turn text

### Requirement: The skill view offers a table of contents

The skill view SHALL show a small table-of-contents control pinned to the top end of the view. The control SHALL expand into a list that starts with **All skills**, which leaves the skill view and returns to the list, followed by the view's sections in page order, and minimise back to its icon. Selecting a section SHALL scroll the page to that section at once and outline it for a moment. The expanded or minimised choice SHALL persist per browser.

#### Scenario: Return to the list

- **WHEN** the reader selects **All skills** in the table of contents
- **THEN** the view SHALL return to the skills list

#### Scenario: Jump to a section

- **WHEN** the reader selects **Proposals** in the table of contents
- **THEN** the view SHALL scroll to the Proposals section and outline it for a moment

#### Scenario: Minimise

- **WHEN** the reader selects the control's icon while it is expanded
- **THEN** the control SHALL collapse to its icon
- **AND** the collapsed choice SHALL persist after a reload

### Requirement: The Skills page shows usage charts above its sections

The Skills page SHALL show an Activity band at the top, above the search box and the section chips. The band SHALL hold one range control, a count strip and these charts, in this order: **Uses per day** (or per month or year), **Most used skills**, **Most failed skills**, **Uses by host**, **How skills were invoked**, **Uses by project** and **Proposal pipeline**. Every chart except **Proposal pipeline** SHALL follow the chosen range. A chart SHALL show only real recorded data.

#### Scenario: Charts above the chips

- **WHEN** the reader opens `/skills` with recorded turns
- **THEN** the Activity band with its charts SHALL show above the search box and the section chips

#### Scenario: A new range updates the charts

- **WHEN** the reader chooses **Months** in the range control
- **THEN** **Uses by host**, **How skills were invoked**, **Uses by project** and **Most failed skills** SHALL show the counts for the chosen months

### Requirement: The activity reply counts uses by host, project and method

`GET /api/skills/activity` SHALL return `hosts`, `projects` (at most 8), `projectTotal` and `methods` for the chosen window, each entry with `uses` and `failed`, most uses first, and SHALL keep every existing field. A use SHALL count as the existing charts count it: one turn and one skill. The method of a use SHALL be the method of the first use of that skill in that turn. The `hosts` and the `methods` uses SHALL each add up to the window total.

#### Scenario: Two hosts and two methods

- **WHEN** the window holds 3 Claude Code turns and 2 Pi turns that used a skill, 4 of them through the skill tool and 1 through a slash command
- **THEN** `hosts` SHALL list Claude Code with 3 uses and Pi with 2
- **AND** `methods` SHALL list `tool` with 4 uses and `command` with 1

#### Scenario: A skill read after its tool call

- **WHEN** one turn used a skill through the skill tool first and read its file later
- **THEN** that use SHALL count once, under `tool`

### Requirement: The Uses by project and How skills were invoked charts

The **Uses by project** chart SHALL show the projects with the most skill uses in the range, at most 8, with uses split into successful and failed turns. A use with no project SHALL show as **No project**. When more than 8 projects have uses, the card SHALL say how many it shows of how many. The **How skills were invoked** chart SHALL show **File read**, **Slash command** and **Skill tool**, each only when it has a use in the range.

#### Scenario: Many projects

- **WHEN** 14 projects have skill uses in the range
- **THEN** the chart SHALL show 8 projects and say "Top 8 of 14 projects"

#### Scenario: No slash commands

- **WHEN** no skill was invoked by slash command in the range
- **THEN** the **How skills were invoked** chart SHALL NOT show **Slash command**

### Requirement: The count strip shows change against the previous period

The count strip SHALL show **Uses**, **Failed turns**, **Active skills**, **Unused skills** and **Pending proposals**. For the first three it SHALL show the change against the previous period of the same length in words, with a line that names the period compared, and colour SHALL NOT be the only code. The activity reply SHALL carry the previous totals as `previous`, which SHALL be `null` for the Years view.

#### Scenario: Uses rose

- **WHEN** the last 30 days hold 60 uses and the 30 days before held 50
- **THEN** the strip SHALL show "up 20%" next to the uses and "Compared with the previous 30 days."

#### Scenario: Nothing before

- **WHEN** the previous period held no use and the current period holds 5
- **THEN** the strip SHALL show "new" next to the uses

#### Scenario: Years

- **WHEN** the reader chooses **Years**
- **THEN** the strip SHALL show the counts with no change text and no comparison line

### Requirement: The Proposal pipeline shows zeros and the decision time

The **Proposal pipeline** chart SHALL show the number 0 next to a state that has no proposals. The card SHALL show the median time from creation to decision over applied proposals that a person or an agent applied and over rejected proposals, with the number of decisions it covers. Automatic applies, undone, stale and pending proposals SHALL NOT count. With no decision it SHALL say "No decisions yet."

#### Scenario: A stale state with no proposals

- **WHEN** no proposal is stale
- **THEN** the **stale** row SHALL show 0

#### Scenario: Three decisions

- **WHEN** three proposals were decided after 1 hour, 1 day and 3 days
- **THEN** the card SHALL show a median of 1 day from 3 decisions

### Requirement: The Uses by host chart counts uses per host

The **Uses by host** chart SHALL show, for each host with at least one skill use in the range, the number of uses split into successful and failed turns. Hosts SHALL show their display names, most uses first. A host with no use in the range SHALL NOT show.

#### Scenario: Two hosts used skills

- **WHEN** Claude Code recorded 30 skill uses and Pi recorded 12 in the range
- **THEN** the chart SHALL show Claude Code first with 30 uses and Pi second with 12

### Requirement: The Most failed skills chart ranks skills by failed share

The **Most failed skills** chart SHALL rank skills with at least 3 uses in the range by the share of their uses that had a failed tool call, highest first, and SHALL show at most 8 skills. Each row SHALL show the skill name, the share as a whole percentage and the counts. Selecting a skill name SHALL open that skill. A skill with no failed use SHALL NOT show.

#### Scenario: A skill fails often

- **WHEN** `s-plan` has 10 uses in the range and 4 of them had a failed tool call
- **THEN** the chart SHALL show `s-plan` with 40% and 4 of 10

#### Scenario: Too few uses

- **WHEN** a skill has 2 uses in the range and both failed
- **THEN** the chart SHALL NOT show that skill

### Requirement: The reader can hide the charts

The Activity band SHALL offer a **Hide charts** control. When the charts are hidden, the band SHALL keep its heading, the range control and the count strip, and the control SHALL read **Show charts**. The choice SHALL persist per browser and SHALL NOT change any server state.

#### Scenario: Hiding the charts

- **WHEN** the reader selects **Hide charts** and reloads the page
- **THEN** the band SHALL show only its heading, range control, count strip and **Show charts**

### Requirement: Empty charts say when data will appear

When the range holds no skill use, the band SHALL show one sentence that says the charts appear after OMMS records agent turns that use a skill, in place of the use charts. When recording is off, the sentence SHALL also link to the Recording section.

#### Scenario: Recording is off

- **WHEN** recording is off and no skill use is recorded
- **THEN** the band SHALL show the empty sentence with a link that selects the **Recording** chip

### Requirement: The Skills page shows one section per chip

Below the Activity band, the Skills page SHALL show a row of chip buttons, one per section, in this order: **Skills**, **Pending proposals**, **Recent proposals**, **Ideas**, **Watched folders**, **Recording**. The page SHALL show only the selected section. The selected chip SHALL be marked as pressed for assistive technology. The **Pending proposals** chip SHALL show the number of waiting proposals when there is at least one. On a narrow screen the chips SHALL wrap onto more rows.

#### Scenario: Choosing a chip

- **WHEN** the reader selects the **Watched folders** chip
- **THEN** the page SHALL show only the Watched folders section below the chips
- **AND** the Watched folders chip SHALL be marked as pressed and every other chip as not pressed

#### Scenario: Chips on a phone

- **WHEN** the page is 390 pixels wide
- **THEN** every chip SHALL be visible, wrapped onto more rows, with no horizontal scrolling

#### Scenario: A waiting proposal shows on its chip

- **WHEN** 2 proposals are pending
- **THEN** the chip SHALL read **Pending proposals (2)**

### Requirement: The address names the selected Skills section

The address SHALL name the selected section, for example `/skills#skills-section-pending`. `/skills` without a section anchor SHALL show **Skills**. Selecting a chip SHALL add a history entry and SHALL keep the chip row in view without the outline flash. A section that holds a draft or a found idea SHALL keep it when the reader switches chips.

#### Scenario: Reloading a section

- **WHEN** the reader reloads `/skills#skills-section-folders`
- **THEN** the page SHALL show the Watched folders section with its chip pressed

#### Scenario: Going back

- **WHEN** the reader selects **Ideas**, then **Recording**, then presses the browser Back button
- **THEN** the page SHALL show the Ideas section

#### Scenario: Found ideas survive a switch

- **WHEN** the reader finds new skill ideas, selects **Skills** and then selects **Ideas** again
- **THEN** the found ideas SHALL still show

### Requirement: Links to a Skills section select its chip

Every link that names a Skills section SHALL select its chip and bring the section into view. This SHALL apply to the sidebar Skills tree, Settings search results and direct loads. The sidebar **Activity** link SHALL scroll to the Activity band and SHALL keep the selected chip.

#### Scenario: Sidebar link to pending proposals

- **WHEN** the reader selects **Pending proposals** in the sidebar Skills tree
- **THEN** the page SHALL show the Pending proposals section with its chip pressed

#### Scenario: Sidebar link to Activity

- **WHEN** the **Recording** chip is selected and the reader selects **Activity** in the sidebar
- **THEN** the page SHALL scroll to the Activity band and the **Recording** chip SHALL stay pressed

### Requirement: The Recording section holds the skill-learning switches

The **Recording** section SHALL show the same Skill learning card as the Settings page, with the same controls, confirmations and messages. A change saved there SHALL show on the Settings page, and the Skills page SHALL reload its data after the save so the recording notice and the Ideas section follow the new value.

#### Scenario: Turning recording on from the Skills page

- **WHEN** the reader turns on **Record agent turns** in the Recording section and confirms
- **THEN** the setting SHALL be saved the same way as on the Settings page
- **AND** the page SHALL stop showing the "Nothing is recorded yet" notice

### Requirement: The Ideas section explains itself

The **Ideas** section SHALL have its own heading and anchor (`skills-section-ideas`). It SHALL remain inside the existing six section chips without adding a seventh chip. It SHALL show **From profile workflows** (available whenever an active profile exists, even when recording is off) and **From recorded turns** (which says that recorded-turn ideas need recording on and links to the Recording section in place of **Find new skill ideas** when recording is off).

#### Scenario: Ideas with recording off

- **WHEN** recording is off and the reader selects the **Ideas** chip
- **THEN** the section SHALL explain that ideas need recorded turns and link to **Recording**

#### Scenario: Ideas with recording off and a validated workflow

- **WHEN** recording is off, the active profile holds a validated workflow, and the reader selects the **Ideas** chip
- **THEN** the **From profile workflows** subsection SHALL list the workflow with **Promote to loop skill**
- **AND** the **From recorded turns** subsection SHALL explain that ideas need recorded turns and link to **Recording**

### Requirement: One search box finds anything on the Skills page

The Skills page SHALL show a search box directly above the section chips. It SHALL match the typed text, ignoring case, against skill names, proposal skill names and summaries, watched folders and archived skills, and SHALL list at most 20 results, each with a coloured pill that names its kind. Choosing a skill SHALL open it. Choosing any other result SHALL select its chip, move a paged list to the page that holds it, and bring it into view. No match SHALL say "Nothing on this page matches."

#### Scenario: A proposal on another page

- **WHEN** the reader searches for a pending proposal that sits on page 2 of the list and chooses it
- **THEN** the **Pending proposals** chip SHALL be pressed, the list SHALL show page 2 and the proposal card SHALL be in view

#### Scenario: A folder

- **WHEN** the reader types `agents` and chooses the folder result `~/.agents/skills`
- **THEN** the **Watched folders** section SHALL show with that folder in view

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

### Requirement: Archiving a skill moves it into the archived folder

**Archive** SHALL first show a dialog that names the real path of the skill folder, its file count, the links that point at it and the skill's pending proposals, and SHALL warn when links exist that other tools lose the skill too. After the reader confirms, OMMS SHALL move the real folder into the `archived` folder of the watched folder that holds it and drop the skill from the list. The server SHALL refuse any path it cannot archive safely, with the reason in words.

#### Scenario: Archive an unused skill

- **WHEN** the reader archives `s-old` from `~/.agents/skills/s-old` and confirms
- **THEN** the folder SHALL move to `~/.agents/skills/archived/s-old` and `s-old` SHALL show under **Archived skills** in the Watched folders section

#### Scenario: A linked skill

- **WHEN** `~/.claude/skills/s-old` is a link to `~/.agents/skills/s-old` and the reader opens **Archive** for it
- **THEN** the dialog SHALL name `~/.agents/skills/s-old` as the folder it moves
- **AND** it SHALL say that other tools that link to this folder lose the skill too

#### Scenario: A skill file directly in a watched folder

- **WHEN** `SKILL.md` sits directly in `~/.agents/skills`
- **THEN** the dialog SHALL say that the skill folder is the watched folder itself and SHALL keep **Archive** disabled

#### Scenario: A link into a plugin cache

- **WHEN** the skill folder is a link to a folder outside every watched folder
- **THEN** the dialog SHALL say why it cannot archive the skill and SHALL keep **Archive** disabled

### Requirement: The page recommends one home skills folder

When two or more watched folders each hold skill folders that are not links, the Watched folders section SHALL show a callout that recommends one home folder, such as `~/.agents/skills`, linked into each tool's skills folder. The callout SHALL change no setting and no file.

#### Scenario: Two folders with their own skills

- **WHEN** `~/.agents/skills` and `~/.claude/skills` each hold a skill folder that is not a link
- **THEN** the Watched folders section SHALL show the callout

#### Scenario: One home folder

- **WHEN** `~/.claude/skills` holds only links into `~/.agents/skills`
- **THEN** the Watched folders section SHALL NOT show the callout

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

### Requirement: Deleting a skill asks for its name

**Delete** and **Delete permanently** SHALL open a dialog that names the real path of the folder and the number of files it removes, says it cannot be undone, says that other tools that link to this folder lose the skill too when links point at it, and offers **Archive instead** for a skill that is not archived. The delete button SHALL stay disabled until the reader types the exact skill name. The server SHALL delete only when the request carries that name.

#### Scenario: Name typed

- **WHEN** the reader types `s-old` exactly and confirms
- **THEN** OMMS SHALL remove the skill folder and its files

#### Scenario: Near match

- **WHEN** the reader types `s-ol`
- **THEN** the delete button SHALL stay disabled and nothing SHALL be sent

### Requirement: Proposal decisions confirm first and can run in bulk

**Apply** and **Reject** on a pending card SHALL confirm before any request. The Pending proposals section SHALL offer a checkbox per card, **Select all**, **Apply selected** and **Reject selected**. One dialog SHALL list every chosen proposal, run them one at a time with progress, show each result, and stay open with failed ones still selected. **Apply selected** SHALL be disabled, with the reason shown, when two chosen proposals belong to one skill.

#### Scenario: Apply three

- **WHEN** the reader selects three pending proposals for three skills, selects **Apply selected** and confirms
- **THEN** the dialog SHALL list the three skills, show "Applying 2 of 3…" while it runs, and close when all three are applied

#### Scenario: One fails

- **WHEN** one of the chosen proposals has gone stale
- **THEN** the dialog SHALL show that proposal's reason, stay open, and keep it selected

#### Scenario: Two for one skill

- **WHEN** the reader selects two pending proposals for `s-plan`
- **THEN** **Apply selected** SHALL be disabled and say to pick one proposal per skill

### Requirement: Skills Ideas lists promotable profile workflows

The **From profile workflows** subsection in Skills -> Ideas SHALL load ranked workflows from `GET /api/skills/workflows` and render them with the shared paged list (default page size 5, sort menu, and footer). Each row SHALL show description, step count, frequency, confidence, readiness score, matched skills, status in words, and **Promote to loop skill** (or a waiting proposal link when one already exists).

#### Scenario: Promotable workflow listed in Ideas

- **WHEN** the active profile holds a validated workflow with 11 steps and frequency 484
- **THEN** **From profile workflows** SHALL show its description, step count, frequency, confidence, readiness score, and an enabled **Promote to loop skill** button

#### Scenario: Ineligible workflow shown on toggle

- **WHEN** the reader turns on **Show ineligible workflows** and a workflow has `pendingValidation` true
- **THEN** its row SHALL show **Pending validation** in words
- **AND** its **Promote to loop skill** button SHALL stay visible and disabled with a tooltip and accessible description stating why it is blocked

### Requirement: Profile workflow cards offer loop-skill promotion

Each workflow card in the **Workflows** section of the User profile page (`/user-profile#profile-workflows`) SHALL show a **Promote to loop skill** button. Eligible workflows SHALL open the shared promotion dialog preselected for that workflow. Ineligible workflows (`pendingValidation` true or fewer than three steps) SHALL keep the button visible and disabled with a tooltip and `aria-describedby` reason in words.

#### Scenario: Promote from the User profile page

- **WHEN** the reader selects **Promote to loop skill** on a validated workflow card in `/user-profile#profile-workflows`
- **THEN** the shared promotion dialog SHALL open with that workflow's preview, derived skill name, and watched folder picker

### Requirement: The promotion dialog previews and confirms before saving

Selecting **Promote to loop skill** from Skills -> Ideas or User profile SHALL open one shared dialog built from OMMS's shared UI primitives (`Dialog`, `Input`, `Select`, `Label`, `Button`). It SHALL load a preview from `POST /api/skills/workflows/preview`, display the 4-part contract checklist and a collapsible `SKILL.md` preview, and send nothing to `POST /api/skills/workflows/promote` until the user confirms.

#### Scenario: Cancel sends no promotion request

- **WHEN** the reader opens the promotion dialog and selects **Cancel**
- **THEN** no request SHALL be sent to `POST /api/skills/workflows/promote`

### Requirement: The promotion dialog defaults offline and discloses External API cost

The promotion dialog SHALL default to **Deterministic (offline, no model call)** and SHALL offer **Refine with External API** as an explicit choice. When the reader selects **Refine with External API**, the dialog SHALL disclose that workflow details will be sent to the configured External API model and may incur cost before confirmation.

#### Scenario: External API mode discloses cost

- **WHEN** the reader selects **Refine with External API** in the promotion dialog
- **THEN** the dialog SHALL state that the workflow details will be sent to the configured External API model and may incur cost before the reader confirms

### Requirement: Successful promotion links directly into Pending proposals

After `POST /api/skills/workflows/promote` succeeds, the promotion dialog SHALL show the created proposal id and offer **Review in Pending proposals**. Selecting that action SHALL navigate to `/skills#skills-section-pending`, select the **Pending proposals** chip, and bring the new proposal card into view. All dialog strings SHALL exist in `en`, `zh` and `ar`, with logical RTL layout and no horizontal overflow at 390 px width.

#### Scenario: Offline promotion jumps to Pending proposals

- **WHEN** the reader confirms **Create pending proposal** in offline mode and selects **Review in Pending proposals**
- **THEN** the page SHALL open `/skills#skills-section-pending` with the **Pending proposals** chip pressed and the new proposal card focused

#### Scenario: Promotion dialog at 390 px and in Arabic

- **WHEN** the promotion dialog renders at 390 px width or in Arabic (`dir="rtl"`)
- **THEN** every control and preview block SHALL remain reachable without horizontal overflow
- **AND** all visible text and accessible labels SHALL come from the `en`, `zh` and `ar` translation tables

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

### Requirement: The Archived skills list has a Restore all button

The Archived skills heading SHALL show a Restore all button while one or more archived skills exist. Restore all SHALL first show a preview of each archived skill with the folder it goes back to, and each skill that cannot go back with its reason in words, and SHALL move nothing until the user confirms. After confirm it SHALL show how many skills were restored and each skill that was not, and reload the page. A failed restore SHALL NOT reload.

#### Scenario: Preview before restore

- **WHEN** the user selects Restore all
- **THEN** the dialog SHALL list each archived skill with its original folder and SHALL move no folder

#### Scenario: Confirm restores the skills that can go back

- **WHEN** the user confirms and one skill's original folder is taken
- **THEN** OMMS SHALL restore the other skills, say how many it restored, and list the skill that stayed archived with its reason

#### Scenario: No archived skill

- **WHEN** no skill is archived
- **THEN** the Archived skills list SHALL NOT show Restore all
