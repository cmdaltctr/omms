# Design

## Context

See proposal.md for the motivation.

Current state, read from the code and from the running page (scratch home, synthetic `skills.db` with 128 turns over 60 days, 8 skills, 5 proposals), and checked against the code graph (`graphify query`, `graphify explain SkillsView`):

- `SkillsView.tsx` renders, top to bottom: `PageToc`, intro text, recording callout, `SkillActivitySection`, Ranked skills, Pending proposals, Recent proposals, `SkillIdeas` (only while recording, no heading or anchor), `SkillFolders`.
- `SkillActivitySection` draws three charts with the shared `ChartCard` and Recharts primitives: **Uses per day/month/year** (full row), **Most used skills** (horizontal stacked bars, 8 rows, Show more to 100) and **Proposal pipeline** (bars per state). One range control drives the first two. `SkillActivitySection` owns the range and the loaded reply; `SkillActivityView` is the markup.
- The Settings page chip row is inline in `SettingsView.tsx`: `Button variant="chip" size="sm"` with `aria-pressed` inside a `role="group"`, `navigate(route#id, false, { reveal: false })` on click, every card mounted and the others `hidden`. `selectedSettingsSection(path, sections)` picks the section from the hash. `SettingsSearch` sits directly above the chip row.
- `/api/skills/activity` (`src/services/skill-learning/activity.ts`) returns `series`, `topSkills`, `topTotal`, `totals` and `available`. Every activity query in `src/services/storage/skills/turn-queries.ts` starts from the shared `USES_CTES` (`idx`, `resolved`, `first_use`, `uses`). The `uses` CTE keeps only `turn_id`, `name`, `path`, `created_at` and `failed`, so host, project and method are dropped before any grouping.
- `skills.db` stores `turns.host`, `turns.project_name`, `turns.model` and `skill_uses.method` (`read`, `command`, `tool`, set by `src/services/skill-learning/skill-detect.ts`). A turn can hold one `skill_uses` row per method for the same skill.
- `skill_proposals` has `created_at` and `updated_at`. `updateProposalState` sets `updated_at` on every state change (apply, reject, undo, stale). There is no separate decision time.
- `GET /api/skills` already returns every watched skill with its 30-day `uses`, including skills with 0 uses (`rankSkills` in `ranking.ts`). Folder rows are `{ path, skills, exists }`. Nothing turns a home path into `~/...`.
- The skill index (`skill-index.ts`) walks up to 4 folder levels below each watched folder and skips only `.git` and `node_modules`. It keeps a skill reached twice through a link once, under its first path. `clearSkillIndexCache()` drops the 60-second cache.
- `GET /api/skills/proposals` returns every proposal when no `limit` is given, so the page already holds `createdAt`, `updatedAt`, `state` and `appliedBy` for all proposals.
- A pending proposal card runs **Apply** and **Reject** at once, with no confirm dialog. `web/CLAUDE.md` says every action that changes state confirms first.

## Goals / Non-Goals

**Goals:**

- Charts first, then one section at a time, the same chip pattern as Settings.
- Reuse the Settings chip row and search pattern, not copies of them.
- Add only charts and numbers that real recorded data backs.
- Retire unused skills safely: archive is the default, delete is explicit.
- Every state change on the page confirms first.

**Non-Goals:**

- No change to the skill view (`SkillDetail`) layout, its table of contents or its charts. Its proposal cards gain the confirm dialog only.
- No new setting, config key or `skills.db` column or table.
- No ARIA tab widget. The chips stay toggle buttons, as on Settings.
- No change to the ranked list's fixed 30-day ranking window.
- No new archive setting. The archive folder name `archived` is fixed.
- No change to how a host loads skills. OMMS cannot change a host's own skill loader, so the archive hides a skill from it by name (decision 12, layer 2).
- No bulk route on the server.

## Decisions

### 1. Page layout

```text
Skills                                              (page title, intro: 2 short lines)
[info callout: recording off]                       (only when off)
Activity                       [Days|Months|Years] [Last 30 days v] [Hide charts]
Uses 65 up 20% · Failed turns 14 down 5% · Active skills 8 · Unused skills 3 · Pending proposals 2
Compared with the previous 30 days.
+---------------------------------------------------------------------------+
| Uses per day (full row, existing)                                         |
+-------------------------------------+-------------------------------------+
| Most used skills (existing)         | Most failed skills (new)            |
+-------------------------------------+-------------------------------------+
| Uses by host (new)                  | How skills were invoked (new)       |
+-------------------------------------+-------------------------------------+
| Uses by project (new)               | Proposal pipeline + decision time   |
+-------------------------------------+-------------------------------------+
[Search skills, proposals and folders                                       ]
[Skills] [Pending proposals (2)] [Recent proposals] [Ideas] [Watched folders] [Recording]
<selected section only>
```

- Grid: 1 column below `lg`, 2 columns from `lg`, `gap-3`, `items-start`; the time series takes `lg:col-span-2` (omms-design Charts rule).
- Card order follows reading value: use first, failure second, then where (host, method), then project and decisions.
- Every new bar chart uses the compact height of **Proposal pipeline** (`h-44`) and at most 8 rows, so the band grows by two rows, not four.
- Section rhythm: `space-y-8` between page blocks stays. The search box and the chip row sit together, as on Settings (`space-y-6` above the section).
- At 390 px the range control wraps under the heading, the count strip wraps, the charts stack, and the chips wrap onto rows.

### 2. Charts and their data

| Chart                       | Status   | Data                                                                                         | Follows range |
| --------------------------- | -------- | -------------------------------------------------------------------------------------------- | ------------- |
| Uses per day / month / year | existing | `activity.series`                                                                            | yes           |
| Most used skills            | existing | `activity.topSkills`, `topTotal`                                                             | yes           |
| Most failed skills          | new      | derived in the browser from `activity.topSkills`: `uses >= 3`, `failed > 0`, by share, top 8 | yes           |
| Uses by host                | new      | `activity.hosts`                                                                             | yes           |
| How skills were invoked     | new      | `activity.methods`                                                                           | yes           |
| Uses by project             | new      | `activity.projects`, `projectTotal`                                                          | yes           |
| Proposal pipeline           | existing | proposals the page already loads, counted by `state`; now shows `0` rows                     | no            |
| Median decision time        | new stat | proposals the page already loads, in the Proposal pipeline card                              | no            |

- **Uses by host**, **How skills were invoked** and **Uses by project** are horizontal stacked bar charts like **Most used skills** (green successful, red failed, from `UseMarks`), each with a summary line, direct value labels and the `ChartCard` screen-reader table.
- Host labels come from `HOST_INFO` in `$shared/hosts`, so a fifth host needs no web change.
- Method labels: **File read** (`read`), **Slash command** (`command`), **Skill tool** (`tool`). A method with no use in the range does not show.
- Project labels are cropped at the end with the full name in the shared `Tooltip` (`ChartCard interactive`), wrapped in `<bdi>`. A use with no project shows as **No project**. When `projectTotal` is above 8, the card says "Top 8 of 14 projects".
- **Most failed skills** shows bars of the failed share (0 to 100%) in `--destructive`, with a direct label "40% · 4 of 10". Names are buttons that open the skill. With the page's `top: 100`, only a range with more than 100 used skills can miss one; the card then says it ranks the 100 most used.
- A pie was rejected for hosts and methods: 3 or 4 slices of similar size read worse than bars, and bars match the neighbouring cards.

### 3. Activity API additions

`GET /api/skills/activity` gains these fields. Each is added; no field changes. An older web build ignores them. A newer web build reads a missing field as empty (`normaliseActivity`).

```ts
hosts: { host: string; uses: number; failed: number }[];          // most uses first, then host
projects: { project: string | null; uses: number; failed: number }[]; // top 8, most uses first
projectTotal: number;                                               // distinct projects with a use, null counts as one
methods: { method: "read" | "command" | "tool"; uses: number; failed: number }[];
previous: { uses: number; failed: number; activeSkills: number; start: number; end: number } | null;
unused: { name: string; path: string }[];                           // watched skills with no use in the window, by name
```

Counting rules, so every number agrees with the existing charts:

- A use is one row of the `uses` CTE: one turn and one skill. A turn that used two skills counts once for each, as the ranking and **Most used skills** count it. The sum of `hosts[].uses` equals `totals.uses`.
- **Host and project:** join `turns` back on `uses.turn_id`. Do not change `USES_CTES`; the ranking and the existing charts stay byte for byte the same (TDR, task 2.6).
- **Method:** the method of the first use of that skill in that turn: the `skill_uses` row with the lowest position (`NULL` read as `-1`, as `first_use` does). Two rows at the same position take the first method by name. The sum of `methods[].uses` equals `totals.uses`.
- **Previous window**, from a new pure `previousWindow(query, window)` in `activity-range.ts`:
  - Last N days: the N days just before the window.
  - One month (`month=YYYY-MM`): the calendar month before it.
  - Months (12): the 12 months before them.
  - Years: `previous` is `null`, because the year view already covers every recorded year.
  - The totals reuse `skillUseRows` over the previous window: `uses` and `failed` are its sums, `activeSkills` its row count.
- **Unused:** the index entries whose path has no row in `skillUseRows` for the window. No new query. Skills that are not in a watched folder never show as unused.
- **Code location:** move `USES_CTES` and `BUCKET_SQL` out of `turn-queries.ts` into `src/services/storage/skills/uses-sql.ts`, and add `hostUseRows`, `projectUseRows` and `methodUseRows` in a new `src/services/storage/skills/breakdown-queries.ts`. `turn-queries.ts` is at 443 lines, and the file ceiling is 500. SQL stays in the storage port (`tests/modularity-ratchets.test.ts`).

### 4. Count strip and change against the previous period

- The strip reads: **Uses**, **Failed turns**, **Active skills**, **Unused skills**, **Pending proposals**. The first three show their change against `previous`.
- The change is in words with a decorative arrow (`ArrowUp`/`ArrowDown`, `aria-hidden`): "up 20%", "down 5%", "no change", "new" (previous 0, current above 0). Both 0 shows no change text. The percentage is a whole number; above 999% it reads "up more than 999%".
- One line under the strip names the comparison: "Compared with the previous 30 days.", "Compared with March 2026." or "Compared with the 12 months before." No line for Years.
- Colour is neutral (`text-muted-foreground`). A rise in uses is not good or bad by itself, and colour must not be the only code.
- **Unused skills** is a link-style `Button`. It selects the **Skills** chip and the **Unused** filter, so the number has a keyboard path to the list.
- A pure `periodChange(current, previous)` in `web/src/lib/skill-activity.ts` returns `{ kind: "up" | "down" | "same" | "new" | "none"; percent }`, and the view only renders it.

### 5. Hide charts

A ghost `Button` with `ChevronUp`/`ChevronDown`, `aria-expanded` and `aria-controls` on the chart grid. The choice is saved with `writePreference` under `omms-skills-charts-open`. Hidden keeps the heading, range control, count strip and comparison line. It writes no server state, so it needs no confirm dialog (web/CLAUDE.md, view choices).

### 6. Activity state moves up one level

The **Unused** filter and the count strip both need the loaded activity reply, and the band and the Skills section must agree on the range. Move the range state, the loaded reply, the error and the loading flag out of `SkillActivitySection` into a hook, `useSkillActivity(reloadKey)` in `charts/use-skill-activity.ts`. `SkillsView` calls it once and passes it to the band and to the Skills section. `SkillActivityView` stays the markup. Behaviour of the range control does not change (saved choice, old charts dimmed until new data arrives).

### 7. Section chips (the tab bar)

| Chip                  | Section id                       | Content                                                                                     |
| --------------------- | -------------------------------- | ------------------------------------------------------------------------------------------- |
| Skills                | `skills-section-ranked`          | filter tabs (now with **Unused**), **Folder** menu, name filter, ranked list or unused list |
| Pending proposals (n) | `skills-section-pending`         | selection toolbar, list with checkboxes                                                     |
| Recent proposals      | `skills-section-recent`          | existing list                                                                               |
| Ideas                 | `skills-section-ideas` (new)     | `SkillIdeas` with a heading; explains itself when recording is off                          |
| Watched folders       | `skills-section-folders`         | `SkillFolders`, then **Archived skills**                                                    |
| Recording             | `skills-section-recording` (new) | `SkillLearningSection`, the same component as Settings                                      |

The chip label for the ranked list is **Skills**, because the sidebar and the filter tabs already say "Ranked"; the section heading stays **Ranked skills**.

### 8. Reusing the Settings chip row

- Extract the chip row from `SettingsView.tsx` into `web/src/lib/components/SectionChips.tsx`: props `sections: { id; label; count? }[]`, `selected`, `groupLabel`, `onSelect(id)`. It renders the same `Button variant="chip" size="sm"` with `aria-pressed` inside `role="group"`.
- Move the hash-to-section logic into a neutral pure helper, `selectedSection(path, sections, fallback?)` in `web/src/lib/page-sections.ts`. `selectedSettingsSection` calls it, so Settings tests keep passing unchanged.
- The Skills page calls `navigate(`${ROUTES.skills}#${id}`, false, { reveal: false })`, like Settings.
- Every section stays mounted; unselected ones get `hidden`. This keeps found ideas, drafts, selections and paging state across chip switches.
- The Activity anchor is not a chip. When the hash is `#skills-section-activity`, the page keeps the last selected chip in state and scrolls to the band.
- Alternative rejected: a Radix Tabs control. It would give the Skills page a second tab look and a different keyboard model from Settings, which the owner asked to match.

### 9. Recording section

`SkillLearningSection` already owns its draft, confirm dialog (`useSettingsConfirm`) and save. It gains one optional prop, `onSaved`, which the Skills page uses to reload the overview. Settings passes nothing. The recording callout link now selects the Recording chip instead of leaving for Settings.

### 10. Table of contents

`PageToc` is no longer mounted on the Skills list page. `skills-sections.ts` becomes the single list for the chips and the sidebar tree: Activity plus the six chip sections, in page order. `revealPageAnchor` already accepts `skills-section-*`.

### 11. Folder paths shown once, as `~/...`

- Server: a new pure `homeRelative(path, home)` in `src/services/skill-learning/home-path.ts` returns `~` for the home folder, `~/rest` for a path under it, and the path unchanged otherwise. The route passes `homedir()`. Folder rows in `GET /api/skills` and `GET /api/skills/folders` gain `display`. The home folder never goes to the browser by itself.
- Ranked rows drop the folder path. The details line keeps uses, failed turns, attention and last use.
- When 2 or more folders are watched, a shared `Select` labelled **Folder** sits beside the filter tabs: **All folders**, then one option per folder as "`~/.agents/skills` (12)". It filters with the existing `folderOf` helper. The choice is a view choice, saved with `writePreference` under `omms-skills-folder-filter`; a saved folder that is no longer watched reads as **All folders**.
- **Watched folders** rows show `display` in the mono line and keep the full path in `title`. The skill view keeps the full path.

### 12. Unused skills, archive and delete

What "unused" means: a watched skill with no use in the chosen Activity range (`activity.unused`). The default range is the last 30 days, so the default matches the ranked list's window. The **Unused** filter tab shows the count from the same list.

The **Unused** filter replaces the ranked rows with `UnusedSkills.tsx`, in the Backups-list row style from web/CLAUDE.md (one bordered card per skill, paged with the shared paged-list toolbar). Each row shows the skill name (a button that opens the skill), one muted line ("`~/.agents/skills` · Last use 3 Oct 2026" or "Never used"), and two actions: **Archive** (`outline` `sm`, `Archive` icon, text) and **Delete** (`icon-sm` `destructive`, `Trash2`, `Tooltip` "Delete").

Archive (the safe default, ADR in task 1.1). Owner decision 2026-12-03: an archived skill stays in the owner's own skills folder.

- It moves the real skill folder (the folder that holds `SKILL.md`) to `<home folder>/archived/<folder name>/`. The home folder is the watched folder whose real path holds the skill folder's real path, for example `~/.agents/skills/s-old/` moves to `~/.agents/skills/archived/s-old/`. When that name is taken in `archived/`, it adds `-2`, `-3`.
- It renames `SKILL.md` in the moved folder to `SKILL.md.archived`, and writes `.omms-archived.json` beside it (`version`, `name`, `originalPath`, `indexedPath`, `archivedAt`, `files`, `links`). Both are written as `.tmp` and renamed.
- It moves with `rename`. On `EXDEV` (the folder is a link to another disk) it copies with `cp` (`recursive`, `verbatimSymlinks`, `errorOnExist`) and then removes the source. Then `clearSkillIndexCache()`.
- `skills.db` is not touched. While a skill is archived its path is not in the index, so its uses stop counting and it leaves the ranked list. Restore brings its history back.
- **Restore** renames `SKILL.md.archived` back, moves the folder to `originalPath`, and removes `.omms-archived.json`. It refuses `target-exists` when something is already there and `parent-missing` when the parent folder is gone, and says so in words.
- A folder the owner put in `archived/` by hand (no `.omms-archived.json`) is listed as "Archived by hand", with `originalPath` read as `<home folder>/<folder name>`. Restore works the same way.

The `archived` folder is hidden in two layers (ADR task 1.1, TDR task 3.6):

1. **OMMS code skips it.** One pure rule, `isArchivedFolder(dir, watchedFolder)` in `src/services/skill-learning/archive-rule.ts`: true for the child named `archived` directly inside a watched folder, unless that child itself holds a `SKILL.md` (see "A skill named `archived`" below). The skill index walk calls it, so every consumer of the index skips archived skills: the ranked list, ranking, unused-skill detection, activity counts, skill-use detection (`skill-detect.ts` matches paths through the index), drafting and the agent `skills` tool. A recorded use whose path sits under `archived/` does not count.
2. **Hosts cannot load it.** OMMS does not own the skill loaders of Claude Code, OpenCode, Pi or Antigravity, and some may search deeper than one folder level. Renaming `SKILL.md` to `SKILL.md.archived` means no loader that looks for `SKILL.md` finds an archived skill, at any depth. Task 3.6 checks each host's documented discovery rule and records it in the TDR.

A skill named `archived`: when `<watched folder>/archived/SKILL.md` exists, that folder is a real skill. The index keeps listing it, the skip rule does not apply, and archive in that watched folder refuses `archive-folder-taken` with the sentence "A skill named archived already uses this folder. Rename that skill, then archive again." Restore and the archived list ignore that folder. A test covers this case.

Recommended layout callout: the **Watched folders** section shows an info `Callout` when 2 or more watched folders each hold skill folders that are not links: "Keep your skills in one home folder, such as `~/.agents/skills`, and link it into each tool's skills folder. Archive then works in one place." It links to the guide section from task 11.3. It writes nothing. The server adds `realSkills` to each folder row (skill folders that are not links), so the browser can decide without reading the disk.

Delete:

- It removes the real skill folder for good with `rm` (`recursive`). `rm` does not follow links inside the folder.
- The dialog asks for the exact skill name (web/CLAUDE.md rule for actions that cannot be undone); the confirm button stays disabled until the text matches. The server also checks the name it receives (`confirm`).
- The dialog offers **Archive instead**, which switches to the archive dialog.
- **Delete permanently** on an archived row deletes the folder inside `archived/` the same way.

What the server refuses, for archive and delete (codes, shown as sentences):

- `not-indexed`: the path is not a skill in the current index. The request names a skill by its index path only; the server never acts on a free path.
- `folder-root`: `SKILL.md` sits directly in a watched folder, so its folder is the watched folder itself.
- `nested-skills`: another indexed skill sits inside this skill's folder.
- `outside-watched`: the skill folder's real path is outside every watched folder's real path (for example a link into a plugin cache or a git checkout). The sentence says to remove the link by hand.
- `archive-folder-taken`: archive only, see "A skill named `archived`".
- `not-found`: the folder is gone.

Links (owner decision: archive the real folder): when the skill is reached through a link, archive and delete act on the real folder. Both dialogs, the CLI preview and the tool reply name the real path, list every link in a watched folder's top level that points at it, and say: "Other tools that link to this folder lose this skill too." Archive adds: "The links work again after a restore."

Preview: one service call, `previewSkillArchive`, returns `{ realPath, display, homeFolder, files, bytes, links, blocked }`. The dialogs also count the skill's pending proposals from the loaded list and say they cannot apply while the skill is archived or deleted.

One code path for web, CLI and agent tool:

- The service is `src/services/skill-learning/skill-archive.ts` (preview, archive, list, restore, delete). It takes the watched folders and the index as arguments and never imports `CONFIG`. It holds no long-lived handle, so it needs no `resettable()`. It logs reason codes and counts only.
- New modes of `runSkillOperation`, in a new `src/core/skill-archive-operations.ts` (`skill-operations.ts` is at 440 lines): `archived` (list), `archive` (`skill`), `restore` (`id`), `delete` (`skill` or `id`). `SKILL_OPERATION_MODES` and `SKILLS_TOOL_MODES` gain the four modes; the existing test keeps the two lists equal.
- `archive` and `delete` with no confirmation return the preview and change nothing (`reply` code `preview`). Archive runs with `confirm: true`. Delete runs only with `confirm` equal to the skill name.
- Web routes call the operation, like `/api/skills/apply`:

| Route                             | Body or query                            | Operation                                  |
| --------------------------------- | ---------------------------------------- | ------------------------------------------ |
| `GET /api/skills/archive`         | none                                     | `archived`                                 |
| `GET /api/skills/archive/preview` | `path` or `id`                           | `archive` or `delete` with no confirmation |
| `POST /api/skills/archive`        | `{ path }`                               | `archive` with `confirm: true`             |
| `POST /api/skills/restore`        | `{ id }`                                 | `restore`                                  |
| `POST /api/skills/delete-skill`   | `{ path, confirm }` or `{ id, confirm }` | `delete`                                   |

- CLI, `om-memory-system skills` (shared option parser):
  - `archived` lists archived skills.
  - `archive <skill>` prints the preview and changes nothing; `archive <skill> --yes` archives.
  - `restore <id>` restores.
  - `delete <skill|id>` prints the preview and the warning and changes nothing; `delete <skill|id> --confirm <name>` deletes. `--yes` alone is not enough for delete.
- Agent `skills` tool: the same four modes. The tool description says: archive, restore and delete only when the user asks; delete needs `confirm` set to the exact skill name; show the user the preview first. A delete without the name returns the preview.
- An archive id is `<home folder display>/archived/<folder name>`, for example `~/.agents/skills/archived/s-old`. The service resolves it and refuses any id that does not resolve to a direct child of an `archived` folder in a watched folder.

### 13. Bulk and confirmed proposal decisions

- One dialog, `ProposalDecisionDialog.tsx`, serves single and bulk **Apply** and **Reject**. Its title names the action and count ("Apply 3 proposals?"). Its sentence says the effect: Apply "OMMS writes each change to its SKILL.md file. You can undo each one later." Reject "Rejected proposals move to Recent proposals. A reject cannot be undone." Below it, a scrolling list (`ScrollArea`, at most 16rem) with one row per proposal: skill name in `<bdi>`, kind pill, first line of the summary, and the `+added −removed` chip.
- Confirm runs the existing routes one proposal at a time, in list order, so two writes never race. A `role="status"` line counts progress ("Applying 2 of 3…"). At the end each row shows **Applied**, **Rejected** or the server's reason. The dialog closes when all succeed and stays open when one fails. Each success updates its card through `onChange`.
- The **Pending proposals** section gets a toolbar above the list: a tri-state `Checkbox` "Select all (n)", **Apply selected (n)** (default variant, `Check`) and **Reject selected (n)** (`destructive`, `X`). Each pending card gets a `Checkbox` labelled with the skill name. Selection survives paging and chip switches; a proposal that leaves the pending state leaves the selection; a failed one stays selected.
- **Apply selected** is disabled, with the reason in the standard disabled `Tooltip` and `sr-only` line, when the selection holds 2 or more proposals for one skill: the first apply would make the others stale. **Reject selected** has no such limit.
- A card's own **Apply** and **Reject** now open the same dialog with one row. This fixes the missing confirmation on a pending card (Likelihood 3 × Impact 4 = 12: a misclick rejects for good).
- No bulk route: the browser loop keeps the server unchanged and reuses its stale and changed checks (ADR in task 1.4).

### 14. Proposal pipeline zeros

The pipeline always lists all five states. A state with no proposals must show the number **0** next to its empty track. Recharts draws no bar shape for a zero value, and its label goes with the shape. Set `minPointSize` on the `Bar` so a zero bar keeps a hairline and its `LabelList` label, or render the count in a custom label. Confirm which works in the browser and record the result in a TDR if it is a Recharts quirk (task 7.5).

### 15. Proposal decision time

- A pure `decisionTimes(proposals)` in `web/src/lib/skill-activity.ts` takes proposals in state `applied` with `appliedBy` `person` or `agent`, and proposals in state `rejected`, and returns `{ median, count }` of `updatedAt − createdAt`.
- It leaves out automatic applies (no person decided), `undone` proposals (their `updatedAt` is the undo time, so the apply time is lost), `stale` and `pending`.
- The Proposal pipeline card adds one line under its chart: "Median time to decide: 1 day 4 hours, from 12 decisions." With no decision: "No decisions yet." Durations use a pure `formatDuration` (minutes under 1 hour, hours under 2 days, then days and hours), translated.
- It counts all proposals the page loaded, like the pipeline, and does not follow the range.
- A per-decision chart was rejected for now: the owner asked for a median and a small chart or stat, and one line fits the existing card.

### 16. One search box

- `SkillsSearch.tsx` sits directly above the chip row, as `SettingsSearch` sits above the Settings chips: a `type="search"` `Input` with a `Search` icon, then a result list of `outline` `Button`s, each with a coloured kind pill (`keywordHue`, as Settings) and one muted detail line.
- A pure `searchSkillsPage(query, data)` in `web/src/lib/skills-search.ts` matches case-insensitive text against skill names and folder `display`, proposal skill names and summaries, folder `display` and `path`, and archived skill names and `display`. It returns at most 20 results: skills, pending proposals, recent proposals, folders, archived skills, each group by name.
- Choosing a result: a skill opens the skill view; a proposal selects its chip, moves its paged list to the page that holds it (new `focusId` prop on `ProposalList`), and reveals `skill-proposal-<id>` with `flashAnchor`; a folder selects **Watched folders** and reveals `skill-folder-<n>`; an archived skill selects **Watched folders** and reveals `skill-archived-<n>`, where `<n>` is its place in the archived list (the archive id holds slashes, so it is not used as an element id). The new prefixes go into `revealPageAnchor`.
- No match: "Nothing on this page matches." The existing **Filter skills by name** box stays; it filters the list, while search jumps to anything (open question 1).

### 17. Design critique (impeccable, degraded single-context run)

First pass, before the owner's additions. Layout detector (`impeccable detect --scope layout` on `web/src/lib/components/skills`): 0 findings. Browser evidence: Orca browser at 1280 px and 390 px, synthetic data.

1. Reading order: the page has no primary element. Seven blocks share one weight and one `space-y-8` rhythm, so the eye finds no place to start below the charts. Chips fix this.
2. Overlap: the open floating table of contents covers the range menu and the top of **Uses per day** at 1280 px, and the intro paragraph at 390 px. Removing it on the list page fixes this.
3. Density: every ranked row repeats the full watched-folder path, which is the longest text on the page and the same for every row. Fixed by decision 11.
4. Proposal pipeline: the `stale` row shows an empty track with no number, which reads as missing data. Fixed by decision 14.
5. Narrow width: no horizontal overflow at 390 px (`scrollWidth` 390). The range control, chips and charts wrap cleanly.
6. Empty state: "No skill uses are recorded in the last 30 days" is good. It does not say what to do when recording is off. The new link to **Recording** fixes this.

Second pass, on the added items (planning only, no new screenshots):

7. Chart density: eight cards make a long band. Kept all, because the owner asked for each; capped each new chart at 8 rows and `h-44`, ordered by reading value, and kept **Hide charts** so the band shrinks to one strip.
8. Destructive actions: archive is the visible, labelled action and delete is an icon behind a typed-name dialog that offers **Archive instead**. Reversible first, irreversible last.
9. Bulk selection: one confirm lists every proposal by name, so the owner sees what they approve. Progress and per-row results answer the click at once and at the end.
10. Deltas: words carry the meaning; arrows and colour are extra. A neutral colour avoids calling a rise good or bad.

Conflicts between impeccable and omms-design (omms-design kept in each case):

- impeccable prefers skeleton placeholders over spinners for loading. omms-design requires a `role="status"` line with a spinning `Loader`. Kept the spinner.
- impeccable's tab guidance points to an ARIA `tablist`. omms-design and the Settings spec use chip toggle buttons with `aria-pressed`. Kept chips.
- impeccable suggests a sticky tab bar for long sections. omms-design keeps the Settings chip row in flow. Kept it in flow; a chip click does not scroll, so the row stays in view.
- impeccable suggests undo toasts in place of confirm dialogs for reversible actions. web/CLAUDE.md requires a confirm dialog for every state change. Kept dialogs.
- impeccable suggests a sticky bulk-action bar that appears on selection. omms-design has no such pattern; the toolbar stays in flow above the list with its buttons always visible and disabled with a reason.

## Data gaps

- Per-day history is not a gap: `series` holds days, months and years, zero-filled.
- Per host, per project, per method and previous-window totals: stored, now exposed by decision 3.
- Per model (`turns.model`): stored, not exposed. Left as an idea.
- Proposal decision time: derived from `updated_at`, so undone proposals and automatic applies are left out (decision 15). A real decision time needs an event table, which this change does not add.
- The ranked list ranks over a fixed 30 days while the charts and the **Unused** filter follow the range. The **Unused** filter says which range it uses.

## Risks / Trade-offs

- [Archive or delete moves or removes files the owner wrote] → Archive is the default and reversible; delete needs the typed name; the server acts only on indexed skills inside watched folders and refuses the cases listed in decision 12; previews say what moves or goes before any confirm.
- [Links left pointing at an archived folder] → Named in every confirmation and stored in `.omms-archived.json`; restore makes them work again.
- [A host loader searches inside `archived/`] → `SKILL.md` is renamed to `SKILL.md.archived`, so no loader that looks for `SKILL.md` finds it; task 3.6 records each host's rule.
- [An agent deletes a skill on its own] → The tool needs `confirm` equal to the skill name and its description says to act only when the user asks; without it the reply is the preview.
- [Cross-disk move fails half way] → Copy first, remove the source only after the copy succeeds; a failed copy leaves the source and removes the partial archive entry.
- [Bulk apply of two proposals for one skill] → Apply selected is disabled with a reason; the existing stale check still guards the server.
- [The Skill learning card now has two homes] → One component, one save path, and the same confirm dialog. Settings stays the canonical place for search results.
- [Hidden sections still load their data] → Same as today. The archive list adds one small request on page open.
- [Owner bookmarks of `/skills#skills-section-activity` stop selecting a chip] → They scroll to the band and show the last or default chip, which is the same content as before.
- [Most failed skills misses a skill beyond the 100 most used] → The card says so when `topTotal > topSkills.length`.
- [Eight charts push the chips down] → Hide charts keeps the band to one strip; the search box and chips sit together right below the band.
- [`SkillsView.tsx`, `SkillActivity.tsx`, `skill-routes.ts`, `turn-queries.ts` grow past 500 lines] → New files named in decisions 3, 6 and 12; the size test fails the build otherwise.

## Migration Plan

UI changes, added reply fields and new routes. An older web build ignores the new activity fields and folder `display`. A newer web build on an older server reads missing fields as empty, falls back to `path` for `display`, and shows the archive list as empty when `GET /api/skills/archive` returns 404. No data migration. Rollback is a revert. Archived skills stay in each `archived/` folder; to restore one by hand, rename `SKILL.md.archived` to `SKILL.md` and move the folder back to `originalPath` from `.omms-archived.json`. Without this change the index would list nothing in `archived/` anyway, because no `SKILL.md` is left there.

## Owner decisions (2026-12-03)

1. Archive location: inside the owner's own skills folder, `<watched folder>/archived/`, with a callout recommending one home folder such as `~/.agents/skills` linked into each tool. OMMS code and host loading must skip `archived` (decision 12).
2. Unused window: follows the Activity range, 30 days by default.
3. Linked skill folders: archive the real folder. Every confirmation names the real path and says other tools that link to it lose the skill too.
4. Decision time: counts person and agent applies, leaves out automatic ones.
5. CLI and agent `skills` tool: archive, restore and delete are in this change, on the same service as the web page. Delete needs an explicit confirmation in both.

## Open Questions

1. Keep the ranked list's **Filter skills by name** box next to the new page search, or remove it? Not answered. The build keeps it (default) and lists the choice in the report.
