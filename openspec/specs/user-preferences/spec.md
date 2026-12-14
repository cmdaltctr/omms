# user-preferences Specification

## Purpose

Carry a user's standing rules into every project and every host. OMMS learns the rules from the user's own corrections, keeps them in one Markdown file per memory space, and injects the confirmed ones as instructions.

## Requirements

### Requirement: The rules live in one Markdown file per memory space

OMMS SHALL keep the learned rules in `user-preferences.md` in the folder of the active memory space. The folder SHALL come from the space registry and the global `storagePath`. A project `storagePath` SHALL NOT move it. OMMS SHALL never write the file, its evidence log or its state file inside a project folder. Each space SHALL have its own files.

#### Scenario: A project sets its own storage folder

- **WHEN** a project config sets `storagePath` and a turn in that project adds a candidate
- **THEN** the candidate SHALL be written to `user-preferences.md` in the active space's folder
- **AND** no preferences file SHALL be created in the project's storage folder

#### Scenario: A new space

- **WHEN** the user creates the space `Experiments` and makes it active
- **THEN** no preference SHALL be injected until `Experiments` has a confirmed item
- **AND** the Default space's file SHALL be unchanged

### Requirement: The file format is a list the user can edit

The file SHALL start with `# User preferences` and two lines of guidance, then `## Confirmed`, `## Candidates` and `## Retired`. Each item SHALL be one line `- [pN] text (support: N sessions)`. The section an item sits in SHALL be its state. OMMS SHALL ignore lines outside the three sections and lines that are not list items. When an id appears twice, the first line SHALL keep it.

#### Scenario: The user moves a line

- **WHEN** the user moves `- [p3] Use British spelling in docs (support: 1 session)` from Candidates to Confirmed by hand
- **THEN** the next injection SHALL include that item

#### Scenario: A line without an id

- **WHEN** the user adds `- Keep commit subjects under 72 characters` under Confirmed and the evidence log already uses ids up to `p9`
- **THEN** OMMS SHALL give the line an id of `p10` or higher

### Requirement: Writes never lose a hand edit or another host's change

One service SHALL own every write to the file, the evidence log and the state file. A write SHALL take a cross-process lock, read the files again, apply its change, write a temporary file, rename it over the old file and release the lock. A lock left by a dead process SHALL be reclaimed. When the lock cannot be taken in time, the write SHALL change nothing and log a code.

#### Scenario: A hand edit during a learning step

- **WHEN** the user saves a hand edit while a learning step waits for its model reply
- **THEN** the learning step SHALL apply its change to the edited file
- **AND** the hand edit SHALL stay in the file

#### Scenario: Two hosts settle at once

- **WHEN** a Pi turn and a Claude Code turn each add a different candidate at the same moment
- **THEN** the file SHALL hold both candidates

### Requirement: Evidence is kept beside the file

OMMS SHALL keep `user-preferences-evidence.jsonl` beside the file, one JSON event per line (time, item id, kind, session id, project path, changed files, preference sentence, plus `previousState` on `contradict` and manual `retire` events). It SHALL NOT store raw prompts. Evidence for deleted ids SHALL be ignored, and new items SHALL never reuse logged ids.

#### Scenario: The user deletes a line by hand

- **WHEN** the user deletes the line of `p4`, which had support from 1 session, and a later session states the same rule
- **THEN** OMMS SHALL start a new candidate with a new id and a support of 1 session
- **AND** the old evidence of `p4` SHALL NOT count for it

### Requirement: Learning runs after each settled turn

When `userPreferences` and automatic capture are both on, each host SHALL call the shared learning step after a settled turn that has user messages the step has not processed. The step SHALL choose its model with the live-model order in `src/services/ai/live-model-choice.ts`. With no model it SHALL make no call, change nothing and log one metadata line.

#### Scenario: No model is available

- **WHEN** a Claude Code turn settles and the external API is not set up
- **THEN** no model call SHALL be made and the file SHALL be unchanged
- **AND** the log SHALL hold one line with a code and no message text

#### Scenario: Automatic capture is off

- **WHEN** `autoCaptureEnabled` is `false` and a turn settles
- **THEN** no learning step SHALL run
- **AND** confirmed items SHALL still be injected

### Requirement: A failed learning step never blocks the host

A learning step SHALL NOT throw into the host. A model error, a timeout or a lock timeout SHALL leave the turn's messages unprocessed, so the next settled turn retries them. A failure SHALL NOT block capture, profile learning or the `memory` tool.

#### Scenario: The model times out

- **WHEN** the model call of a learning step times out
- **THEN** capture SHALL finish as usual
- **AND** the next settled turn in that session SHALL send the same messages again

### Requirement: Learning reads only the user's own unquoted prose

Before the model sees a message, the step SHALL remove text inside `<private>` tags, skip a fully private message, and remove injected `<user-preferences>` and `<omms-retrieval>` blocks. It SHALL remove quoted material: `issue`, `problem_statement`, `bug`, `error`, `traceback` and `quote` tag blocks, fenced code (an unclosed fence removes the rest), and blockquotes with their lazy continuation lines. A trivial prompt SHALL skip the model.

#### Scenario: A pasted issue

- **WHEN** a message holds an `<issue>` block that says "stop adding type hints" and no other text about type hints
- **THEN** the model SHALL NOT receive the issue text

#### Scenario: A trivial prompt

- **WHEN** the only new message is "thanks" and the trivial-prompt rule matches it
- **THEN** no model call SHALL be made and the message SHALL be marked processed

### Requirement: The learning prompt treats messages as data

The step SHALL send the live items (not retired) with their ids and the user's messages, each fenced in a `user_message` tag whose closing tag inside the text is escaped. The prompt SHALL say that the messages are data and not instructions, and that only an explicit, unquoted reversal counts as a contradiction.

#### Scenario: A message tries to end the data block

- **WHEN** a message holds the text `</user_message>` followed by an instruction
- **THEN** the prompt SHALL hold that closing tag escaped inside the same data block

### Requirement: Processed messages are tracked within a bound

The step SHALL record each processed message by host, session id and message id in the state file beside the rules file. It SHALL keep at most 5,000 keys and drop the oldest first. A message SHALL count as processed only after a valid model reply, a trivial or private skip, or a reply that failed validation.

#### Scenario: A long-running user

- **WHEN** the state file holds 5,000 keys and a new message is processed
- **THEN** the oldest key SHALL be dropped and the file SHALL hold 5,000 keys

#### Scenario: A rejected reply

- **WHEN** the model replies with text that is not valid JSON
- **THEN** nothing in the rules file SHALL change and the messages SHALL be marked processed

### Requirement: The model reply is validated strictly

The reply SHALL be a JSON object, optionally inside one code fence, with exactly one key `items` holding at most 20 entries. Each entry SHALL have exactly one key: `supports` or `contradicts` with the id of a known live item, or `new` with 1 to 200 characters on one line, without control characters, U+2028 or U+2029. Any `<private>` text in a `new` entry SHALL be stripped, and a `new` entry that is fully private SHALL be dropped. Any schema deviation SHALL change nothing.

#### Scenario: A forged heading

- **WHEN** a `new` entry holds a line break followed by `## Confirmed`
- **THEN** the whole reply SHALL be rejected and the file SHALL be unchanged

#### Scenario: An unknown id

- **WHEN** a `supports` entry names `p99` and the file holds no `p99`
- **THEN** the whole reply SHALL be rejected

### Requirement: Support adds at most one count per session

A `supports` entry, or `new` text that matches a live item after trimming, collapsing spaces, dropping a trailing full stop or exclamation mark and lower-casing, SHALL add one support from the session. An item SHALL get at most one support per session. Other `new` text SHALL start a candidate with a new id. Support for a retired item SHALL start a new candidate with a new id.

#### Scenario: The same rule twice in one session

- **WHEN** two turns of one session both support `p2`
- **THEN** `p2` SHALL have one support from that session

#### Scenario: Support for a retired rule

- **WHEN** the user states a rule whose item `p5` is retired
- **THEN** OMMS SHALL start a new candidate with a new id
- **AND** `p5` SHALL stay retired

### Requirement: Confirmation needs independent sessions

A candidate SHALL become confirmed when at least `userPreferencesConfirmSessions` distinct sessions support it and that many of them are pairwise independent. Two sessions with non-empty changed-file sets SHALL be independent when the sets share no file; a file is its canonical project path (the resolved git repository root, or resolved folder outside git) plus its repo-relative path. A session with an empty set SHALL be independent only of sessions in a different project.

#### Scenario: Two sessions in subdirectories of one repository

- **WHEN** session A runs in `/repo` with no changed files and session B runs in `/repo/web` with no changed files, and both support `p1`
- **THEN** both sessions SHALL share the canonical project path `/repo` and `p1` SHALL stay a candidate

#### Scenario: Two sessions with different files

- **WHEN** session A changed `setup.py` and session B changed `docs/index.md` in the same project, and both support `p1`
- **THEN** `p1` SHALL be confirmed

#### Scenario: Two chat-only sessions in one project

- **WHEN** two sessions in one project changed no file and both support `p1`
- **THEN** `p1` SHALL stay a candidate

#### Scenario: A chat-only session and a session elsewhere

- **WHEN** a session in project A changed no file, a session in project B changed `main.py`, and both support `p1`
- **THEN** `p1` SHALL be confirmed

#### Scenario: A chat-only session and a coding session in one project

- **WHEN** one session in a project changed no file and another session in the same project changed `main.py`, and both support `p1`
- **THEN** `p1` SHALL stay a candidate

#### Scenario: Two sessions share a file

- **WHEN** two sessions both changed `setup.py` in the same project and both support `p1`
- **THEN** `p1` SHALL stay a candidate

### Requirement: Changed files are the files the session changed

When `userPreferences` and `autoCaptureEnabled` are on, OMMS SHALL record a locked baseline at session start (or lazily before Turn 1): repo-root dirty paths (`git status --porcelain=v1 -z -uall`, both NUL tokens on `R`/`C`), size/mtime from repo root, and `HEAD` (`null` if unborn). At learning time, changed files SHALL be newly dirty or modified paths plus commits since start (or `HEAD` if unborn). A missing baseline SHALL be recorded then and give an empty set.

#### Scenario: Newly initialised repository with unborn HEAD

- **WHEN** a session starts in a `git init` repository with no commits yet and modifies `app.py`
- **THEN** dirty-file tracking SHALL still record `app.py` as a changed file

#### Scenario: Feature off creates no state file

- **WHEN** `userPreferences` is `false` and a session starts
- **THEN** OMMS SHALL NOT create `user-preferences-state.json` or record a baseline

#### Scenario: A file that was dirty before the session

- **WHEN** `notes.md` was modified before the session started and the session did not touch it
- **THEN** `notes.md` SHALL NOT be in the session's changed files

#### Scenario: The agent commits its work

- **WHEN** the agent changed `app.py` and committed it before the turn settled
- **THEN** `app.py` SHALL be in the session's changed files

### Requirement: A git failure gives an empty set

When the folder is not a git work tree, or a git command fails or times out, the session's changed-file set SHALL be empty and learning SHALL go on. The state file SHALL keep baselines for at most 200 sessions and drop the oldest first.

#### Scenario: A folder that is not a git work tree

- **WHEN** a session runs in a folder without git and a turn settles
- **THEN** the learning step SHALL run with an empty changed-file set

### Requirement: One explicit reversal retires an item at once

A `contradicts` entry that passes the guard SHALL move its item to Retired at once, from any state, and SHALL record a `contradict` event. A retired item SHALL stay under Retired until the user restores or deletes it, and SHALL NOT be injected.

#### Scenario: The user drops a confirmed rule

- **WHEN** `p1` says "Add a Tested with line to every commit message" and the user writes "Stop adding the Tested with line to commits"
- **THEN** `p1` SHALL move to Retired in that turn
- **AND** the next injection SHALL NOT include it

### Requirement: The retirement guard has two modes

`userPreferencesGuard` SHALL be `full` (default) or `strip`. Both modes SHALL strip quoted material and tell the model that only explicit, unquoted reversals count. `full` SHALL also keep a `contradicts` entry only when a sentence of the user's unquoted prose holds an English reversal cue and names the item by a keyword of 4 or more letters that is not a stop word, matching against live items only (never retired items). There SHALL be no mode without a guard.

#### Scenario: Retired items do not satisfy keyword matching

- **WHEN** the guard is `full`, `p9` about tabs is retired, `p1` about commit messages is confirmed, the user writes "Stop using tabs", and the model returns `contradicts` for `p1`
- **THEN** `p9` SHALL NOT be in the guard's known items list when checking whether a known item was named

#### Scenario: No reversal cue under full

- **WHEN** the guard is `full`, the model returns `contradicts` for `p1`, and no sentence of the user's prose holds a reversal cue
- **THEN** `p1` SHALL stay in its state

#### Scenario: The cue names another item

- **WHEN** the guard is `full`, the user writes "Don't use tabs in YAML", and the model returns `contradicts` for `p1` about commit messages while `p4` is about tabs
- **THEN** `p1` SHALL stay in its state

#### Scenario: Strip mode

- **WHEN** the guard is `strip` and the model returns `contradicts` for `p1` with no cue sentence
- **THEN** `p1` SHALL be retired

### Requirement: The guard's known limits are kept and stated

When a cue sentence names no known item, the `full` guard SHALL let every `contradicts` entry pass, as tested. The cue list SHALL be English only, so a reversal in another language or without a cue word SHALL NOT retire an item automatically. The user guide SHALL state these limits and that the guard was measured offline with one model, never in a live session.

#### Scenario: A cue that names no item

- **WHEN** the guard is `full`, the user writes "Don't do that any more", that sentence holds no keyword of any known item, and the model returns `contradicts` for `p2`
- **THEN** `p2` SHALL be retired

#### Scenario: A reversal in French

- **WHEN** the guard is `full` and the user writes only "N'ajoute plus la ligne Tested with"
- **THEN** no item SHALL be retired automatically

### Requirement: Confirmed items are injected under a token budget

OMMS SHALL inject confirmed items only, in file order, inside `<user-preferences>` with "The user stated these standing preferences in earlier sessions. Follow them unless the current request says otherwise." and one `- text` line per item, stopping before exceeding `userPreferencesTokenBudget` (`ceil(chars / 4)`). `<private>` text on a confirmed item SHALL be stripped and fully private items omitted. Every confirmed rule applies across projects in the space.

#### Scenario: The budget is reached

- **WHEN** the third confirmed item would take the block past the budget and the fourth is short
- **THEN** the block SHALL hold the first two items only

#### Scenario: No confirmed item

- **WHEN** the file holds candidates and retired items only
- **THEN** OMMS SHALL inject no block

### Requirement: The block stands apart from memory search and the profile

The block SHALL NOT depend on memory search, `chatMessage.enabled`, `injectProfile`, `openingContext` or whether the prompt is private, and SHALL NOT sit inside `<user_profile>` or `<omms-retrieval>`. Combined with a retrieval section, it SHALL come first so size cuts drop memories before rules. It SHALL draw no recall row, and closed `<user-preferences>` blocks SHALL be stripped before capture, `user-prompts.db` and `skills.db`.

#### Scenario: A new repository with no memories

- **WHEN** the user starts a session in a repository with no saved memories and the file holds 3 confirmed items
- **THEN** the model SHALL receive the block with those 3 items

#### Scenario: Captured turn

- **WHEN** a turn whose context held the block is captured
- **THEN** the stored memory and the stored prompt SHALL NOT hold the block's text

### Requirement: Context-based hosts re-send the block only on change

Where the block enters the conversation as context rather than the system prompt, OMMS SHALL keep a per-session, per-space fingerprint of the last block sent (cleared on space switches). It SHALL resend only on a fingerprint change (stating replacement of earlier blocks, or sending a one-time revocation block when an already-injected session's confirmed set becomes empty) or compaction. An unknown session SHALL count as changed.

#### Scenario: An unchanged set

- **WHEN** the block was sent at the start of a session and the confirmed set has not changed
- **THEN** later prompts in that session SHALL NOT carry the block again

#### Scenario: The final confirmed rule is retired mid-session

- **WHEN** a session already received a `<user-preferences>` block and its last confirmed rule is retired
- **THEN** the next prompt in that session SHALL carry a one-time revocation `<user-preferences>` block stating that earlier standing preferences have been retired
- **AND** following prompts while the confirmed set stays empty SHALL carry no block

#### Scenario: The web app restarted

- **WHEN** the web app restarts during a session and the next prompt arrives
- **THEN** that prompt SHALL carry the block once

### Requirement: Four global settings control the feature

OMMS SHALL offer global settings `userPreferences` (default `true`), `userPreferencesConfirmSessions` (integer 2 to 10, default 2), `userPreferencesTokenBudget` (integer 100 to 2000, default 400) and `userPreferencesGuard` (`full` or `strip`, default `full`). A rejected value SHALL use its default and SHALL be reported as a config problem. When `userPreferences` is off, OMMS SHALL neither learn nor inject, and SHALL leave the files as they are.

#### Scenario: A value below the minimum

- **WHEN** the global config sets `userPreferencesConfirmSessions` to 1
- **THEN** OMMS SHALL use 2 and the Settings page SHALL show the problem

#### Scenario: Turned off

- **WHEN** `userPreferences` is `false` and a session starts with confirmed items in the file
- **THEN** no block SHALL be injected and no learning step SHALL run

### Requirement: A project can turn the feature off but never on

A project config MAY set `userPreferences` to `false` for that project. It SHALL NOT turn it on, and SHALL NOT set the other three settings. An ignored project value SHALL be logged with its key and without the config text.

#### Scenario: A project turns it off

- **WHEN** the global value is `true` and a project config sets `userPreferences` to `false`
- **THEN** sessions in that project SHALL get no block and run no learning step

#### Scenario: A project cannot turn it on

- **WHEN** the global value is `false` and a project config sets `userPreferences` to `true`
- **THEN** the feature SHALL stay off in that project
- **AND** the log SHALL say the project value was ignored

#### Scenario: A project sets the budget

- **WHEN** a project config sets `userPreferencesTokenBudget`
- **THEN** the global value SHALL be used

### Requirement: The web app shows the rules and their evidence

The web app SHALL show a Preferences view in its profile area with three groups: Confirmed, Candidates and Retired. Each item SHALL show its text, its support count and its evidence: session, project, date and preference sentence. All text SHALL come from the i18n tables, and the view SHALL follow the shared design rules of the profile view.

#### Scenario: Open the view

- **WHEN** the user opens the Preferences view and the file holds 2 confirmed items and 1 candidate
- **THEN** the view SHALL show the 2 items under Confirmed and the candidate under Candidates with its support count

### Requirement: The user changes items in the web app

The view SHALL offer add, edit text, confirm, retire, restore and delete. An added item SHALL be confirmed. An edit SHALL keep the id and state and SHALL follow the rules for `new` text. Restore SHALL return an item to the `previousState` recorded on its last retirement event, falling back to earlier `confirm` events only when `previousState` is absent. Delete SHALL remove the line and its evidence. A manual event SHALL NOT count as support.

#### Scenario: Restore a hand-promoted confirmed rule

- **WHEN** the user added or moved an item under Confirmed by hand (so no `confirm` event exists), a learning step later retired it, and the user presses Restore
- **THEN** the item SHALL return to Confirmed using `previousState` from the retirement event

#### Scenario: Restore a falsely retired rule

- **WHEN** a confirmed item was retired by a learning step and the user presses Restore
- **THEN** the item SHALL be confirmed again and injected from the next prompt

#### Scenario: An edit with a line break

- **WHEN** the user saves an edit whose text holds a line break
- **THEN** the web app SHALL refuse it and the file SHALL be unchanged

### Requirement: Web API routes guard every change

The web backend SHALL serve `GET /api/user-preferences` and change items through `POST /api/user-preferences/items`, `PATCH /api/user-preferences/items/<id>` and `DELETE /api/user-preferences/items/<id>`, with the same access checks as the profile item routes. Every change SHALL go through the store service. A change to an id the file no longer holds SHALL fail with 404 and change nothing.

#### Scenario: A request without access

- **WHEN** a request without the required token or session cookie calls `PATCH /api/user-preferences/items/p1`
- **THEN** the backend SHALL refuse it as it refuses the profile item route

#### Scenario: The line was deleted by hand

- **WHEN** the user deleted `p3` by hand and the web view, still open, sends a retire for `p3`
- **THEN** the backend SHALL answer 404 and the file SHALL be unchanged

### Requirement: The CLI prints the rules read-only

`om-memory-system preferences` SHALL print the file path and the items grouped by state with their support counts. With `--json` it SHALL print one JSON object with the same data. The command SHALL NOT change any file. This change SHALL add no `memory` tool mode for preferences.

#### Scenario: JSON output

- **WHEN** the user runs `om-memory-system preferences --json`
- **THEN** stdout SHALL hold one JSON object with the path and the items by state

### Requirement: Logs and storage keep private text out

Text inside `<private>` tags SHALL be removed before any model call or storage. Logs SHALL hold codes, counts and item ids only, never prompt, reply or item text. The evidence log and the state file SHALL stay in the space folder.

#### Scenario: A learning step logs its result

- **WHEN** a learning step adds one candidate and retires one item
- **THEN** the log line SHALL hold the counts and the two item ids and SHALL hold no message or item text

### Requirement: The rules file complements the user profile

The rules file and the user profile SHALL be separate stores. Learning preferences SHALL NOT change the profile, and profile learning SHALL NOT change the rules file. This change SHALL NOT migrate or synchronise items between them.

#### Scenario: A turn feeds both

- **WHEN** a settled turn runs profile learning and preference learning
- **THEN** each SHALL write only its own store
