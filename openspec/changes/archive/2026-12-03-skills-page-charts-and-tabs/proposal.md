# Proposal

## Why

The Skills page is one long scroll of seven blocks: intro, Activity charts, Ranked skills, Pending proposals, Recent proposals, ideas and Watched folders. At 1280 px the page is about 3,200 px tall with synthetic data, so the owner scrolls past every list to reach the one they want. The floating table of contents covers the Activity range control at 1280 px and the intro text at 390 px. The skill-learning switches live on the Settings page only, so the owner leaves the page to turn recording on or off. The owner asked for charts at the top, a tab bar below them like the one on /settings, and more ways to read skill usage.

After the first plan was approved, the owner asked to fold nine more items into the same change. Each ranked row repeats the full watched-folder path. Skills that nobody uses stay in the folders with no way to retire them from the page. An empty Proposal pipeline row shows no number. Several pending proposals need one click each. `skills.db` already stores the host, project and invocation method of each use, and the time each proposal was created and decided, but the page shows none of it, and the count strip cannot say whether usage is rising or falling. Nothing on the page searches across skills, proposals and folders.

## What Changes

Approved core:

- The Activity band stays at the top of the Skills page and gains charts. The existing **Uses per day**, **Most used skills** and **Proposal pipeline** charts stay. New: **Most failed skills**, **Uses by host**, **Uses by project** and **How skills were invoked**.
- The Activity band gets a **Hide charts** / **Show charts** control. Hidden, it keeps only the one-line count strip. The choice is saved per browser.
- Below the Activity band, a row of chips selects one section at a time, the same pattern as the Settings page: **Skills**, **Pending proposals**, **Recent proposals**, **Ideas**, **Watched folders** and **Recording**.
- The address names the selected chip (`/skills#skills-section-pending`). `/skills` alone shows **Skills**. A chip adds a history entry.
- The **Recording** chip shows the same Skill learning card as the Settings page. The Settings page keeps its card.
- The **Ideas** section gets its own heading and anchor, and explains itself when recording is off.
- **BREAKING (UI only):** the Skills list page no longer shows the floating table of contents. The chips replace it. The skill view keeps its own table of contents.
- The sidebar Skills tree lists Activity and the six chips. A sidebar link selects the matching chip.
- The Settings chip row moves into one shared component, `SectionChips`, that both pages use. Settings looks and behaves the same.
- The impeccable findings from the first critique are fixed: no overlap, one clear reading order, an empty state that links to Recording.

Added by the owner:

1. **Folder paths:** watched folders show as `~/...` when they sit under the home folder. A ranked row no longer repeats its folder path. When 2 or more folders are watched, a **Folder** menu above the ranked list filters by folder and shows each path once.
2. **Unused skills:** the count strip shows **Unused skills** (watched skills with no use in the chosen Activity range, last 30 days by default). The Skills section gets an **Unused** filter. Each unused row offers **Archive** (the safe default) and **Delete**. Archive moves the real skill folder into an `archived` folder inside the owner's own skills folder (for example `~/.agents/skills/archived/`) and renames its `SKILL.md`, so OMMS skips it and no host loads it. The Watched folders section lists archived skills with **Restore** and **Delete permanently**, and recommends one home skills folder linked into each tool. Every confirmation names the real path and says that other tools linking to it lose the skill too. Delete asks for the exact skill name. The same archive, restore and delete run from `om-memory-system skills` and the agent `skills` tool, where delete needs an explicit confirmation.
3. **Proposal pipeline** shows **0** on a state with no proposals.
4. **Bulk Apply / Reject:** pending proposal cards get a checkbox and the section gets **Apply selected** and **Reject selected**. One confirm dialog lists every chosen proposal. A single **Apply** or **Reject** opens the same dialog with one row, which closes a gap with the web rule that every state change confirms first.
5. **Change against the previous period** in the count strip, in words and with an arrow ("up 20% on the previous 30 days").
6. **Uses by project** chart, from `turns.project_name`.
7. **How skills were invoked** chart (read the file, slash command, skill tool), from `skill_uses.method`.
8. **One search box** above the chips finds skills, proposals, folders and archived skills, following the Settings search pattern.
9. **Proposal decision time:** the Proposal pipeline card shows the median time from created to applied or rejected, with the count it covers.

API:

- `GET /api/skills/activity` gains `hosts`, `projects`, `projectTotal`, `methods`, `previous` and `unused`. Every field is added, none changes.
- `GET /api/skills` and `GET /api/skills/folders` folder rows gain `display` (the `~/...` form).
- New routes for the archive: `GET /api/skills/archive`, `GET /api/skills/archive/preview`, `POST /api/skills/archive`, `POST /api/skills/restore`, `POST /api/skills/delete-skill`. They call the same skill operations as the CLI and the agent tool.
- New skill operation modes `archived`, `archive`, `restore` and `delete` for `om-memory-system skills` and the agent `skills` tool on every host that has it.
- Bulk actions reuse `POST /api/skills/apply` and `POST /api/skills/reject`, one proposal at a time. No bulk route.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `web-skills`: the Skills page layout (chart band, chips, address, sidebar links, search), the new charts and count strip changes, the Recording and Ideas sections, folder display, unused skills with archive and delete, bulk and confirmed proposal decisions, and removal of the list page's table of contents.
- `skill-learning-proposals`: the skill index skips the `archived` folder, archive, restore and delete widen the write rule, and the `skills` tool and command gain `archived`, `archive`, `restore` and `delete`.

## Impact

- Web: `web/src/lib/components/skills/SkillsView.tsx` (split into section files), `SkillList.tsx`, `SkillFolders.tsx`, `SkillIdeas.tsx`, `ProposalCard.tsx`, `ProposalList.tsx`, `charts/SkillActivity.tsx`, `charts/PipelineChart.tsx`, new chart files in `charts/`, new `SkillsSearch.tsx`, `UnusedSkills.tsx`, `ArchivedSkills.tsx`, `ProposalDecisionDialog.tsx`, `SkillArchiveDialog.tsx`, `SkillDeleteDialog.tsx`, one shared `SectionChips.tsx`, `web/src/lib/skills-sections.ts`, `web/src/lib/page-sections.ts` (new), `web/src/lib/settings-sections.ts`, `web/src/lib/skill-activity.ts`, `web/src/lib/skills-api.ts`, `web/src/lib/skills-modified.ts`, `web/src/lib/skills-search.ts` (new), `web/src/lib/settings-navigation.ts` (new anchor prefixes), `web/src/lib/components/settings/SettingsView.tsx`, `SkillLearningSection.tsx`, i18n tables (`en`, `zh`, `ar`).
- Server: `src/services/storage/skills/turn-queries.ts` (grouped queries by host, project and method), `src/services/skill-learning/activity.ts` and `activity-range.ts` (previous window, unused list), new `src/services/skill-learning/skill-archive.ts`, `archive-rule.ts` and `home-path.ts`, `src/services/skill-learning/skill-index.ts` (skips `archived`), `src/services/skill-routes.ts` (folder `display`) and a new `src/services/skill-archive-routes.ts`.
- Core and CLI: new `src/core/skill-archive-operations.ts`, `src/core/skill-operations.ts` and `src/core/skills-tool.ts` (four modes), `src/cli/skills-command.ts` (`--yes` and `--confirm`).
- Files on disk: archive moves a skill folder into `<watched folder>/archived/` and renames its `SKILL.md` to `SKILL.md.archived`; restore moves it back. Delete removes a skill folder for good. Nothing else on disk changes. OMMS still never writes host databases or session files.
- No `skills.db` schema change. No new config key. No new dependency.
- Tests: activity service tests, archive service and skip-rule tests, skill operation, CLI and tool tests, route tests, `web/tests/settings-chips.spec.tsx`, `tests/settings-chips.test.ts`, `web/tests/skills-components.spec.tsx`, `web/tests/sidebar-profile-tree.spec.tsx`, `tests/skills-page-toc.test.ts` (replaced), new specs for search, bulk decisions, unused and archive dialogs, and the new charts.
- Records: three ADRs (archive over delete, shared `SectionChips`, activity API breakdowns and previous totals) and one ADR on confirmed and bulk proposal decisions; TDRs for the usage-breakdown query and the `archived` folder skip rule with each host's skill discovery, plus any finding met during the build.
- Docs: `docs/web-ui/web-ui.md` Skills section, `docs/features/skill-learning.md` (archive, unused skills, recommended folder layout, API table, agent tool modes), `docs/features/cli.md` (`skills archived`, `archive`, `restore`, `delete`), `omms-design` `references/components.md`. `CHANGELOG.md` is written by release-please from the `feat:` commit.
