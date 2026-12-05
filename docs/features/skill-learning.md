# Skill learning

Skill learning records how your agents work, ranks the skills you use, and drafts better versions of them. You review each draft before it changes a file, unless you turn on automatic mode for that skill.

It is off by default. Nothing is recorded until you turn it on.

## What is recorded

When skill learning is on, OMMS records each finished turn on Pi, OpenCode, Claude Code and Antigravity:

- the prompt
- every assistant reply, in full
- every tool call in order, with its input, whether it succeeded, and its error text
- each skill the turn used, and how: through the host's skill tool, by reading a `SKILL.md`, or by a slash command

A namespaced name such as `opsx:apply` keeps its full name. It is shortened to `apply` only when a watched skill has that name.

Tool output, such as the text of a file the agent read, is not stored.

Turns go into `skills.db` in the storage path (`~/.omms/data` by default). It is never inside a project folder. Treat this file as private, because it holds whatever your turns hold.

Project memories and the user profile do not change. They get the same input as before, and they never read `skills.db`. The [memory chat](../web-ui/web-ui-chat.md#skill-facts) reads skill counts and short, scrubbed change summaries from it while recording is on, never turn text, and never writes to it.

Recording makes no model call. A failure to record is logged without any turn text and never stops memory capture.

## Turn it on

1. Open **Settings** and go to the **Skill learning** card.
2. Turn on **Record agent turns**.
3. Read the warning box. It says what OMMS stores and what drafting sends to the external API.

You can also set `"skillLearning": true` in the global config. See [Configuration](../start/configuration.md#skill-learning).

A project config can turn recording off for that project. It cannot turn it on.

## Redaction

**Remove private text and secrets** is on by default. OMMS then removes text inside `<private>` tags and redacts secrets before it stores a turn. A prompt that is entirely private is not recorded.

If you turn it off, OMMS asks you to confirm and shows a red warning box. Text is then stored as written, and it is sent to the external API when you draft a skill.

On OpenCode, `<private>` text is already removed from the prompt before OMMS sees it, so OpenCode prompts stay stripped even with redaction off.

## Record past turns

After you turn recording on, select **Record past turns** on the Settings card or the Skills page. OMMS reads every set-up host's history, for all projects, and records the turns. Sessions whose project folder no longer exists are recorded too, under the recorded folder path. It makes no model call. Running it again adds only new turns.

The button first shows **Finding past sessions…**, then a progress bar with the turn count, then **Recorded N past turns**. The web app keeps answering while the run goes on. On macOS, the first run can ask whether `node` may read a history folder. The run waits until you answer.

From the terminal:

```bash
om-memory-system skills record-past        # shows what it would record
om-memory-system skills record-past --yes  # records
```

History imports also record skill turns when recording is on. Use `--skip-skills`, or clear **Skill turns** in the import form, to leave them out. See [CLI](cli.md#skill-turns).

## Watched folders

OMMS reads skills from the folders it watches. By default these are `~/.agents/skills` and the `skills` folder in the Claude Code folder, each when it exists. Skills in nested category folders are found, up to four levels deep. If you move a skill folder inside a watched folder, its recorded uses, proposals, mode and lock follow it, as long as no other watched skill has the same folder name. The **Unused** list shows the subfolder after the watched folder, for example `~/.agents/skills · s-skills/`. Each read of the Skills page checks the folders again. If the page is open when you move a skill folder, select **Refresh** above the **Unused** list.

On the **Skills** page, under **Watched folders**, you can add a folder by path, remove one, or select **Reset default**. OMMS writes skill files only inside a watched folder.

## Ranking

The **Skills** page lists each skill with its uses (U) in the last 30 days, the turns with a failed tool call (F), an attention score, its last use and its mode. A failed tool call counts only when it came after the skill was used in that turn. A skill invoked by a slash command counts every failed tool call in the turn. The attention score is (F + 1) / (U + 2), rounded to two decimals. A skill with little evidence stays near the middle, and a skill that fails often rises towards 1.

The Skills page sorts the list in the browser by **Most used**, **Needs attention**, **Name (A–Z)**, **Last used**, **Failed turns** or **Last modified**, in either direction. Skills that are not modified come last under **Last modified**, and skills that were never used come last under **Last used**, whichever direction you pick. It shows 5 skills on each page and remembers the page size and sort. In the terminal, use `skills list --order attention`. The API takes `GET /api/skills?order=attention`. See [Web UI: Skills page](../web-ui/web-ui.md#skills-page) for the paging controls, the charts and the history timeline.

Each skill row from `GET /api/skills` and from `GET /api/skills/skill` has two more fields. `modified` is true while at least one proposal of the skill is in the state `applied`. An undone, rejected, stale or pending proposal does not count. `lastAppliedAt` is the epoch time in milliseconds of the newest applied proposal, or `null` when `modified` is false. A proposal belongs to a skill by its path. A proposal with no path belongs to the skill with no path that has the same name. One query reads the applied proposals for the whole list.

A skill in a watched folder shows **Suggested** when it has 5 or more uses, an attention score of 0.3 or more, and a failed turn since its last draft or review. A draft that proposes no change also counts, so the badge goes away until a new failed turn arrives. A skill with 1 use and 1 failure has attention 0.67 and is not Suggested, because it has fewer than 5 uses.

A skill your agents used that is not in a watched folder shows **Not in a watched folder**. OMMS cannot draft it until you add its folder.

## Drafting

Open a skill and select **Draft improvement**. OMMS sends the current `SKILL.md` and up to 20 recent turns that used it to the external API model. The draft appears as a proposal with a summary, a line diff and the turns it used as evidence.

**Find new skill ideas** sends a short list of recent turns and your skill names. It returns up to three ideas. Choose one, pick a watched folder, and select **Draft skill**.

Each draft is one external API call. Set up the model in the **External API** card on the Settings page first. A draft can take a few minutes; the page shows **Drafting…** with a spinner until it ends. If a draft fails, OMMS logs a reason code and waits 10 minutes before automatic review tries again. When the model's reply is not valid JSON, the page says **Try again**, and the log records why the model stopped (`stopReason`) and where the JSON broke (`jsonErrorAt`), never the reply text. Profile learning is not paused by a failed draft.

## Apply, reject and undo

A pending proposal offers **Apply** and **Reject**.

- **Apply** writes the new `SKILL.md`. OMMS first checks that the file has not changed since the draft. If you edited it by hand, the proposal becomes **Stale** and the file keeps your edit.
- **Reject** closes the proposal and leaves the file alone.
- **Undo** restores the previous version, or deletes a new skill. It works only while the file still matches what OMMS wrote. If you changed the file since, undo refuses and shows the saved version.

Undo checks the file against the content OMMS wrote for that one change. If a later change rewrote the file, undo of the older change refuses with `changed`. Undo the later change first.

OMMS saves the new proposal state after it writes `SKILL.md`. If that save fails, OMMS puts `SKILL.md` back as it was, removes the saved version of that apply, and answers with the code `state-write-failed` (HTTP 500). The proposal keeps its old state, so you can try again.

## Web API for the Skills page

All routes are under `/api/skills`. Every number in a query is clamped to its range; a bad value uses the default.

| Route                                              | Query or body                                                                                                                                                                    | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/skills`                                  | `order` (`uses` or `attention`, default `uses`)                                                                                                                                  | `recording`, `skills` (ranked over the last 30 days, each with its front matter `description`, cut to 1,000 characters with `<private>` text removed) and `folders`. Each folder row carries `path`, `display` (with the home folder replaced by `~`), `skills` (all indexed skills inside the folder), `realSkills` (indexed skill folders that are not symlinks) and `exists`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `GET /api/skills/skill`                            | `path` or `name`; `turnLimit` (1 to 200, default 20); `turnOffset` (0 or more)                                                                                                   | The skill, `recentTurns`, `turnTotal`, `daily` (the last 30 UTC days, zero-filled) and its proposals (each a summary with `canUndo`, as in `/api/skills/proposals`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `GET /api/skills/activity`                         | `bucket` (`day`, `month` or `year`, default `day`); `days` (1 to 90, default 30); `month` (`YYYY-MM`, wins over `days`); `year` (default this year); `top` (1 to 100, default 8) | `bucket`; `series` (`{ key, uses, failed }` per UTC day `YYYY-MM-DD`, month `YYYY-MM` or year `YYYY`, oldest first, zero-filled); `days` (the day series, empty for months and years); `topSkills` (the `top` most used in the window); `topTotal` (skills used in the window); `totals` (`uses`, `failed`, `skills`); `hosts` (`{ host, uses, failed }` by turn host, ordered by uses); `projects` (top 8 `{ project, uses, failed }`, `null` for turns with no project) and `projectTotal`; `methods` (`{ method, uses }` across `read`, `command`, `tool`); `previous` (`{ uses, failed, skills }` for the equal window immediately before, or `null` for `bucket=year`); `unused` (watched skills with zero uses in the window, each with `name`, `path`, `lastUsedAt`, `locked` and `description`, sorted by name); `available` (`months` and `years`, newest first). |
| `GET /api/skills/history`                          | `path` or `name`; `limit` (1 to 200, default 20); `offset`                                                                                                                       | `total` and `entries`, newest first. A `name` without `path` matches only proposals that have no path. Each entry has a `kind` (`created`, `applied`, `rejected`, `undone` or `stale`), line counts, `canUndo` and `laterAppliedCount`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `GET /api/skills/proposals`                        | `state`, `skill`; optional `limit` and `offset`                                                                                                                                  | `proposals` and `total`. Without `limit` and `offset`, every proposal comes back. Each proposal is a summary: `id`, `kind`, `skillName`, `skillPath`, `state`, `appliedBy`, `draftedBy`, `summary`, `evidenceTurnIds`, `createdAt`, `updatedAt`, `added`, `removed` and `hasDiff`. It has no `content` or `diff`. `added` and `removed` count the lines of the diff. A new skill has no diff, so all its lines count as added. **Breaking:** earlier versions put `content` and `diff` in the list. Each proposal also has `canUndo`: true only for an applied proposal that undo would accept now, false once a newer applied change rewrote the file.                                                                                                                                                                                                                    |
| `GET /api/skills/proposals/:id`                    | none                                                                                                                                                                             | `proposal` with its `content` and `diff`, and `evidence`: the recorded turns it cites. The list has neither `content` nor `diff`, so use this route to show one proposal in full.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `GET /api/skills/turns/:id/failures`               | none                                                                                                                                                                             | `failures`: every failed call of that turn, ordered by `position`. Each has `position`, `name`, `input` (cut at 20000 characters), `inputCut` and `error` (null when the host stored none). A bad id returns 400 `invalid-args`; a missing turn 404 `not-found`. The route logs nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `GET /api/skills/failures`                         | `path` or `name`, as `/api/skills/skill`                                                                                                                                         | `groups`: the skill's failed calls that count against it by the ranking rule, grouped by tool name and the first line of the error text (cut to 200 characters; calls with no error text group by tool alone), most calls first, at most 50. Each group has `name`, `errorLine`, `calls`, `turns`, `lastSeenAt` and `latest`: the newest 5 calls of the group, newest first, each with the time and project of its turn.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `POST /api/skills/explain-failures`                | body: `path` or `name`                                                                                                                                                           | Sends the top 10 groups (one input excerpt of at most 500 characters each) and the skill's `SKILL.md` to the external API model, and returns `explanation`: a `summary` plus `causes`, each labelled `skill`, `harness`, `environment` or `unknown`. The reply is shown and never saved. The route reuses the drafting model and its failure codes, including 409 `not-configured`, and refuses with 409 `recording-off` while skill learning is off, and logs reason codes only.                                                                                                                                                                                                                                                                                                                                                                                          |
| `GET /api/skills/archive`                          | none                                                                                                                                                                             | `archived`: every archived skill across watched folders, newest first (`id`, `name`, `originalPath`, `originalDisplay`, `archivePath`, `archiveDisplay`, `homeFolder`, `homeDisplay`, `archivedAt`, `files`, `bytes`, `links`, `linkDisplays`, `byHand`, and `group` for a skill in a group folder). The `id` of a grouped skill is `<home folder>/archived/<group>/<name>`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `GET /api/skills/archive/preview`                  | `path` or `id`; optional `action` (`archive` or `delete`)                                                                                                                        | `preview`: `name`, `indexedPath`, `realPath`, `display`, `homeFolder`, `homeDisplay`, `targetDisplay`, `files`, `bytes`, `links`, `linkDisplays`, `blocked` (refusal code or `null`) and `blockedMessage`. Changes no files.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `POST /api/skills/archive`                         | body: `{ path }`                                                                                                                                                                 | Moves the real skill folder into `<watched folder>/archived/<name>/`, renames `SKILL.md` to `SKILL.md.archived`, writes `.omms-archived.json`, and returns `entry`. Refuses with 409 (`not-indexed`, `folder-root`, `nested-skills`, `outside-watched`, `archive-folder-taken`, `target-exists`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `POST /api/skills/archive-all`                     | body: optional `folder`, `query`, `days`, `bucket`, `month`, `year`, `skills`, `confirm`                                                                                         | Without `confirm: true`, returns a `preview` (`skills` with `name`, `path` and `target`, `locked` count and `refused`) and moves nothing. With `confirm: true`, archives each unlocked unused skill flat into `<watched folder>/archived/<name>/` and returns `results` (one `code` per skill) and `archived`. Refuses with 409 `recording-off` while skill learning is off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `POST /api/skills/auto-archive`                    | body: optional `method` (`similarity` or `name`, default `similarity`), `folder`, `query`, `days`, `bucket`, `month`, `year`, `skills`, `groups`, `confirm`                      | Without `confirm: true`, returns a preview: `method` used, `fallbackReason`, `groups` (`{ name, skills }`), `flat`, `locked` and `refused`. With `confirm: true`, `groups` is required (400 `groups-required`). It archives each group into `<watched folder>/archived/<group>/<name>/`. Refuses a bad group name with 400 (`group-empty`, `group-too-long`, `group-reserved`, `group-bad-characters`, `group-bad-dashes`), and moves nothing. A group whose `archived/<group>` folder holds a skill entry is refused alone: each of its skills reports `group-is-skill` in `results` and stays in place, and the other groups still move. A lock set while the confirm runs is read again right before each move, and that skill is skipped as `locked`. Refuses with 409 `recording-off` while skill learning is off.                                                    |
| `POST /api/skills/lock`, `POST /api/skills/unlock` | body: `{ skill }` (name or `SKILL.md` path)                                                                                                                                      | Sets or clears the lock in `skills.db`. Works while skill learning is off. Refuses with 404 (`not-found`) or 409 (`ambiguous`, `read-only`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `POST /api/skills/restore`                         | body: `{ id }`                                                                                                                                                                   | Moves the archived folder back to its original folder, renames `SKILL.md.archived` to `SKILL.md`, removes `.omms-archived.json`, removes the group folder when it is now empty, and returns `restored`. Refuses with 409 (`target-exists`, `parent-missing`) or 404 (`not-found`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `POST /api/skills/delete-skill`                    | body: `{ path, confirm }` or `{ id, confirm }`                                                                                                                                   | Permanently deletes the skill folder when `confirm` matches the exact skill name. Refuses with 409 (`confirm-mismatch`, `not-indexed`, `folder-root`, `nested-skills`, `outside-watched`) or 404 (`not-found`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `GET /api/skills/workflows`                        | optional `includeIneligible` (`true`/`false`), `minFrequency` (integer 1 to 10000; invalid values return 400 `invalid-args` rather than clamping)                                | Lists active profile workflows ranked for promotion into loop-ready skills (`workflows`, `total`, `eligibleCount`, `folders`). Never creates a missing `user-profiles.db` and works while `skillLearning` is off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `POST /api/skills/workflows/preview`               | body: `{ workflow, folder?, name?, maxRetries?, includeUnvalidated? }`                                                                                                           | Builds the deterministic 4-part loop-ready `SKILL.md` preview (`content`, `summary`, `skillName`, `skillPath`, `maxRetries`, `workflow`, `contract`, `existingProposalId`) without writing to `skills.db` or disk.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `POST /api/skills/workflows/promote`               | body: `{ workflow, folder?, name?, maxRetries?, useModel?, includeUnvalidated? }`                                                                                                | Saves a pending `new` loop-ready `SKILL.md` proposal in `skills.db` (`draftedBy: "workflow"` offline by default, or `"model"` with `useModel: true`) and returns `{ proposal, workflow, contract, path }`. Refuses with 400 (`invalid-args`, `invalid-name`, `not-watched`), 404 (`not-found`), 409 (`exists`, `ambiguous`, `ineligible`, `not-configured`, `read-only`), or 502 (`timeout`, `invalid-reply`).                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

For `/api/skills/activity`, a `month` gives every day of that UTC month, with future days as zeros; its `previous` window is the calendar month immediately before. `bucket=day` with `days=N` compares against the `N` UTC days before that window. `bucket=month` gives 12 months of `year` and compares against the 12 months of `year - 1`. `bucket=year` gives each year from the first recorded use to this year and returns `previous: null`. Every breakdown (`hosts`, `projects`, `methods`, `totals`) uses the same deduplicated skill-use set as `series` and skips skills inside `<watched folder>/archived/`. An unknown `bucket`, or a `month` that is not `YYYY-MM` from 1970 on, returns 400 `invalid-args`, like an unknown `order` or `state`.

## Unused skills and the archive

An unused skill is a watched skill with zero recorded uses in the selected Activity range (30 days by default). Archiving retires a skill without deleting its files so you can restore it at any time. You can archive one skill, every unused skill at once (**Archive all**), or every unused skill sorted into topic folders (**Auto archive**). A lock keeps a skill out of both bulk actions. [ADR-064](../adr/064-grouped-skill-archive-and-bulk-archive.md) records the layout and the rules.

- **Archive location.** OMMS moves the real skill folder into `<watched folder>/archived/<name>/`, renames its `SKILL.md` to `SKILL.md.archived`, and writes a small `.omms-archived.json` sidecar recording where the folder came from, when it was archived, and which watched symlinks pointed to it.
- **Two-layer skip rule.** OMMS skips `<watched folder>/archived` when indexing skills and counting recorded uses, and renaming `SKILL.md` to `SKILL.md.archived` prevents every host loader (Pi, OpenCode, Claude Code and Antigravity) from loading archived skills even when a host walks nested directories. If a real skill is itself named `archived` (that is, `<watched folder>/archived/SKILL.md` exists), OMMS keeps listing that skill and refuses to archive other skills in that watched folder with `archive-folder-taken` until you rename it.
- **Folders archived by hand.** Any subfolder you move into `<watched folder>/archived/` by hand (with `SKILL.md` or `SKILL.md.archived` and no `.omms-archived.json`) shows under **Archived skills** as **Archived by hand**, with its original folder inferred as `<watched folder>/<name>`. A skill folder you move into `<watched folder>/archived/<group>/` by hand shows the same way, in that group. OMMS skips these folders, but only the `SKILL.md.archived` rename keeps a host from loading them, and OMMS renames only the archives it creates.
- **Restore and permanent delete.** **Restore** moves the folder back to its original folder and renames `SKILL.md.archived` to `SKILL.md`. A group does not change where a skill returns to. When the group folder is then empty, restore removes it. Delete does the same. Neither removes a group folder that still holds something. If a folder already exists at the destination (`target-exists`) or the parent folder is gone (`parent-missing`), restore changes nothing and says why. **Delete** and **Delete permanently** remove the folder for good only when you type or pass the exact skill name (`confirm`).
- **Symlinks and other tools.** When a watched folder contains a symlink to a skill stored in another watched folder, archiving or deleting acts on the real folder. Every confirmation names the real folder and warns that other tools linking to it lose the skill too. Restoring the real folder brings those links back to life. If a symlink points outside every watched folder (such as a plugin cache), OMMS refuses with `outside-watched`.
- **History while archived.** Recorded turns and proposals stay in `skills.db`. Restoring a skill reconnects it to its recorded history.
- **Recommended folder layout.** Keep all of your skills in one home folder, such as `~/.agents/skills`, and link that folder (or individual skills inside it) into each tool's skills folder (`~/.claude/skills`, `~/.config/opencode/skills`, `~/.pi/agent/skills`). Archiving then works in one place without leaving duplicate copies behind. When two or more watched folders hold non-symlink skill folders, the **Watched folders** section shows a callout recommending this layout without changing any setting or file.

### Locks

Each row of the **Unused** list has a **Lock** button. A locked skill shows a lock mark and stays in place when **Archive all** or **Auto archive** runs. **Unlock** clears the lock.

- OMMS keeps locks in `skills.db` in the storage path, so they survive a restart. They add no new database file.
- A locked skill still has its own **Archive** and **Delete**. Both ask first, as before.
- A lock is removed when its `SKILL.md` is gone but the folder that held the skill is still there. A lock on a skill in a folder that is missing, such as an unmounted drive, stays.
- A locked skill that you use keeps its lock. The lock shows again when the skill is unused again.
- The terminal and the agent tool can lock any watched skill, even a used one. See [CLI](cli.md#skills-and-proposals).

### Archive all

**Archive all** moves every unlocked unused skill that the list shows to `<watched folder>/archived/<name>/`, flat, as one-by-one **Archive** does. The list shows only the skills that match the **Folder** menu and the **Filter skills by name** box, so **Archive all** acts on exactly those. It follows the Activity range too: with a month, a year or every year chosen, a skill is unused when it has no use in that period.

1. **Preview.** OMMS lists each skill with the folder it moves to, the number of locked skills it skips, and each skill it cannot archive with the reason. Nothing moves yet.
2. **Confirm.** OMMS checks each skill again, then archives it. A skill used since the preview stays in place with the reason `now-used`. A skill locked since the preview stays with `locked`.
3. **Result.** OMMS reports how many skills moved and which were refused and why. One refusal does not stop the others.

Archive all and Auto archive refuse with `recording-off` while skill learning is off. Lock and unlock still work.

The web page names the Activity range in the request. `days` (the last 30 days) is the default. `bucket: "day"` with `month: "YYYY-MM"`, `bucket: "month"` with `year`, and `bucket: "year"` read the same way as the `GET /api/skills/activity` query, and a bad `bucket` or `month` is refused with 400 `invalid-args`. The server checks unused again on confirm with the same range. The CLI and the agent tool take `days` only.

### Auto archive

**Auto archive** works like **Archive all**, but it sorts the skills into group folders first: `<watched folder>/archived/<group>/<name>/`, for example `archived/cloudflare/cloudflare-workers/`. The preview shows the groups. You can rename a group or remove it before you confirm. The skills of a removed group archive flat into `archived/<name>/`.

- **By similarity** (the default) compares each skill's name and description with the embedding model set in Settings. OMMS keeps the vectors in memory for that request only. It stores nothing and adds no setting. It keeps joining the two closest groups while their average similarity is 0.77 or higher, and it names a group after the name word most of its skills share. A cold model can take a while on first use.
- **By name** needs no model. It splits each skill name at dashes, underscores and colons, and drops short words, host prefixes such as `s`, `c`, `a`, `omms` and `opsx`, and a few stop words. A word that opens at least one skill name and appears in at least two names becomes a group.
- **Fallback.** When the embedding model is missing, fails or times out, the preview groups by name and says why.
- **One-skill groups.** A group with one skill is not a group. That skill archives flat.
- **Group names.** A name uses lowercase letters, digits and single dashes, has at most 40 characters, and is never `archived`. An unsafe name refuses the whole confirm and nothing moves. A group name that an archived skill took after the preview refuses only that group: its skills stay in place with the code `group-is-skill`, and the other groups move. When a name clashes with an archived skill, the preview adds `-2`. A group folder that already exists is reused, so a later run can add to `archived/cloudflare/`.
- **Tuning.** 0.77 was tuned on 277 skills with the Qwen3-Embedding-0.6B model. It was not tuned on the default `Xenova/nomic-embed-text-v1` model, whose similarity spread may differ. See [ADR-064](../adr/064-grouped-skill-archive-and-bulk-archive.md).

The confirm step, the result and the refusals are the same as for **Archive all**.

### Group folders in the archive

- **Layout.** A direct child of `archived/` is a skill when it holds `SKILL.md.archived`, `SKILL.md` or `.omms-archived.json`. Any other direct child is a group folder, and each of its direct children is read as a skill by the same rule. OMMS reads no deeper than that.
- **Sidecar and id.** The sidecar of a grouped skill has a `group` field. The archive id is the path below the watched folder, such as `~/.agents/skills/archived/cloudflare/cloudflare-workers`, so two groups can hold skills with the same name.
- **Skip rule.** The skip rule covers every depth under `archived/`. OMMS renames `SKILL.md` to `SKILL.md.archived` in each archive it creates, so a grouped skill that OMMS archived is never listed, ranked, drafted or loaded, by OMMS or by a host. A skill folder that you move there by hand and that keeps `SKILL.md` is skipped by OMMS only. A host that walks nested folders can still load it, so rename its `SKILL.md` to `SKILL.md.archived`.
- **Older OMMS versions.** An older version does not read group folders. It lists a group folder as one **Archived by hand** entry. **Restore** from that entry fails and changes nothing, because no `SKILL.md.archived` sits directly inside the group folder. Update OMMS to restore grouped skills.
- **Folders placed by hand.** A folder you put directly under `archived/` with no `SKILL.md`, `SKILL.md.archived` or sidecar is now read as a group folder, not as an **Archived by hand** skill. Its subfolders that hold those files list as skills.

## Failed tool calls and explanations

The two failure routes read text that skill learning already stored, after its `<private>` removal and secret redaction, and never write that text to the log. `GET /api/skills/turns/:id/failures` shows every failed call of the turn. `GET /api/skills/failures` counts only the calls that count against the skill by the ranking rule, so its totals can be lower than the sum of the turn labels.

**Explain failures** sends grouped data, not whole turns: the skill name, its `SKILL.md` (when a watched folder holds it), and at most 10 groups, each with one input excerpt of at most 500 characters. No prompts and no replies travel. It uses the same external API model as drafting (the ADR-033 precedent). You start each run by hand, so the draft backoff does not apply, and a failure logs a reason code only. See [Web UI: Skills page](../web-ui/web-ui.md#skills-page) for the dialog, the Failures section and the first-use warning.

## Manual and automatic mode

Each skill is in **Manual** mode by default. A proposal waits until you apply it.

In **Automatic** mode, OMMS drafts and applies an improvement on its own once the skill has 10 new uses and at least 24 hours have passed since its last review. Choosing **Automatic** shows a warning and needs confirmation. Automatic review runs in the web app, so it waits while the web app is stopped. Every automatic change can be undone.

## Agents and the terminal

Pi, OpenCode and Claude Code have a `skills` tool. An agent can list skills, find ideas, draft, list and show proposals, apply, reject or undo them, and list archived skills, archive, restore or permanently delete a skill. It can also archive many unused skills at once, and lock or unlock a skill. An agent applies a proposal, archives, restores, deletes, locks or unlocks a skill only when you ask.

- `archived`: lists archived skills across watched folders.
- `archive` (`skill`, optional `confirm: true`): without `confirm: true`, returns a preview of the real path, target `archived/` folder, file count and symlinks without moving files. Show the preview to the user before confirming.
- `archive-all` (optional `folder`, `query`, `days`, at most 90, `skills`, `confirm: true`): without `confirm: true`, returns a preview of every unlocked unused skill that matches, with its target path, the locked count and any refusal. It moves nothing. With `confirm: true`, it archives each one flat into `archived/<name>/` and returns a result for each skill. A skill used or locked since the preview stays in place (`now-used`, `locked`), and one refusal does not stop the rest. With `skills` (paths from the preview), only those skills move, so a skill that became unused or appeared after the preview stays in place. The agent sends `skills` with `confirm: true`. It refuses with `recording-off` while skill learning is off.
- `auto-archive` (optional `method` `"similarity"` or `"name"`, `folder`, `query`, `days`, `groups`, `skills`, `confirm: true`): without `confirm: true`, returns a preview of groups `{ name, skills }` and the skills with no group. It moves nothing. To confirm, the agent sends back the groups with `confirm: true`, renamed or removed as you ask. Each group goes into `archived/<group>/<name>/`. A skill that no group names archives flat. The agent sends the paths of the skills shown without a group in `skills`, plus the paths of the skills in any group you removed (they archive flat), and then only those move besides the groups. It keeps the skills of a retained group in `groups`. Without `skills`, every other unlocked unused skill in scope also archives flat. `confirm: true` without `groups` is refused on every host (`groups-required`); an empty list archives every skill flat. The preview falls back to `name` when the embedding model fails, and says so. It refuses with `recording-off` while skill learning is off.
- `lock` (`skill`) and `unlock` (`skill`): set or clear a lock. `archive-all` and `auto-archive` skip a locked skill. Both work while skill learning is off.
- The agent calls `archive-all` and `auto-archive` without `confirm` first and shows you the preview. Files move only with `confirm: true`.
- `restore` (`id`): restores an archived skill by its archive id (for example `~/.agents/skills/archived/s-old`).
- `delete` (`skill` or `id`, `confirm: "<exact skill name>"`): without `confirm`, returns a preview and warning without deleting. Deleting requires `confirm` set to the exact skill name; a boolean `true` is refused with `confirm-mismatch`.
- `workflows` (optional `includeIneligible`, `minFrequency`): inspects active profile workflows without creating a missing `user-profiles.db`, ranks eligible workflows by frequency, confidence and step completeness, and lists matched watched skills. With a `minFrequency` other than the default 2, the text list shows ids in place of rank numbers, because `promote-workflow` counts rank numbers in its own list.
- `promote-workflow` (`workflow`, optional `folder`, `name`, `maxRetries`, `useModel`, `includeUnvalidated`, `dryRun`): generates a validated 4-part loop-ready `SKILL.md` (frontmatter and triggers, ordered steps with matched skill links, bounded verify-and-retry loop with exhaustion stop rule, and explicit commit/push/merge/destructive stop gates) offline by default (`draftedBy: "workflow"`) or refined via the External API with `useModel: true` (`draftedBy: "model"`), saving a pending `new` proposal in `skills.db`. Works even while `skillLearning` is off. Apply still waits for you. Workflow text loses `<private>` regions and secrets before it reaches the draft, the External API or a reply. In the web app, promotion reads the same profile as the profile page.

The agent can also fix a skill itself, with no external API call:

1. `evidence` gives the skill's `SKILL.md`, its numbers and its newest recorded turns, failed ones first.
2. The agent writes a fixed `SKILL.md`.
3. `propose` saves it as a pending proposal. OMMS computes the diff from the file on disk. The agent shows you the diff.
4. `apply` writes the file only when you ask.

The recorded turn text enters the agent's own session on this path. The proposal shows **Written by the agent** in `show`.

The terminal command offers the same modes:

```bash
om-memory-system skills list
om-memory-system skills draft --skill s-web-search
om-memory-system skills proposals --state pending
om-memory-system skills apply --id <proposal id>
om-memory-system skills evidence --skill s-web-search
om-memory-system skills propose --skill s-web-search --summary "Explain the curl failure" --content-file fixed.md
om-memory-system skills archived
om-memory-system skills archive s-old          # preview only
om-memory-system skills archive s-old --yes    # move into archived/
om-memory-system skills archive-all --query cloud        # preview only
om-memory-system skills auto-archive --by name --yes     # move the previewed groups
om-memory-system skills lock s-rare
om-memory-system skills restore ~/.agents/skills/archived/s-old
om-memory-system skills delete s-old --confirm s-old
om-memory-system skills workflows
om-memory-system skills promote-workflow 1 --folder ~/.agents/skills --max-retries 3
```

See [CLI](cli.md#skills-and-proposals) for every mode and flag.

## Delete recorded turns

Select **Delete recorded turns** on the Settings card, or run:

```bash
om-memory-system skills delete-turns --yes
```

This deletes every recorded turn with its tool calls and skill uses, then compacts `skills.db` so the deleted text does not stay in the file. Proposals and saved skill versions stay. Turning recording off does not delete turns.

## Known limits

- OpenCode with `chatMessage.enabled` off saves no prompts, so it records no skill turns.
- The skill view has no address of its own. Reloading the Skills page returns to the list.

The design is recorded in [ADR-036](../adr/036-skill-learning-stores-full-turns-in-skills-db.md).
