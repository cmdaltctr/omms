## Why

The Skills page lists 286 skills, and 232 of them are unused. Retiring them is one dialog per skill, nothing stops a bulk action from taking a skill the owner wants to keep, and the archive is one flat folder. The page also has no quick way to see which skills carry the work, or to read what a skill is for without opening it.

## What Changes

- Add a **Most used** chip to the Ranked skills filter row. It lists the skills used in the ranking window, most used first, each with a rank label (1), (2), (3) and a small "N uses · P% of calls" line. The chip is blue.
- Show the **Unused** chip in red, the colour of danger, in place of amber.
- Add an "i" button beside each skill name in the ranked list and the unused list. It opens the skill's frontmatter `description` (and name and folder), so the reader knows what the skill is for.
- Keep the one existing **Filter skills by name** box and make it work in every chip, including **Most used** and **Unused**. Typing `clou` lists every skill whose name contains `clou`. No second search box.
- Add a **Lock** toggle on each unused skill. A locked skill stays in place: **Archive all** and **Auto archive** skip it. Locks live in `skills.db` and survive restarts.
- Add **Archive all** to the Unused list. After a preview and confirm, it archives every unlocked unused skill shown by the current folder and name filter, flat, as `archived/<name>/`, exactly as one-by-one **Archive** does today.
- Add **Auto archive** to the Unused list. It shows a preview of groups, then archives every unlocked unused skill into `archived/<group>/<name>/`, for example `archived/cloudflare/cloudflare-workers/`. A switch in the preview chooses how to group: **By similarity** (local embedding model, nothing stored) or **By name** (shared name words). The reader can rename or drop a group before confirming.
- Give **Archive all** and **Auto archive** an "i" info button each, the same `InfoPopover` the Memory page uses for AI Cleanup, explaining what the button does, that it skips locked skills, that nothing moves until the preview is confirmed, and how to restore.
- Teach the archive list, restore, delete and the archived-folder skip rule about one level of group folders inside `archived/`.
- Add the same bulk operations and lock to `om-memory-system skills` and the agent `skills` tool (Pi, OpenCode V2, Claude Code), through the shared skill operations, with preview-first behaviour.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `web-skills`: Most used chip, red Unused chip, skill info button, name filter in every chip, lock, Archive all, Auto archive with grouping preview, and info buttons for the two bulk actions.
- `skill-learning-proposals`: the archived-folder skip rule and shared archive operations cover group folders, bulk archive, auto archive and locks across the page, the terminal command and the agent tool.

## Impact

- Server: `src/services/skill-learning/` (archive rule, archive service, a new grouping module), `src/core/skill-archive-operations.ts` (new modes), `src/services/storage/skills/` (lock table), skill HTTP routes, `src/cli/skills-command.ts`, agent tool descriptions in `src/core/skills-tool.ts`.
- Web: `web/src/lib/components/skills/` (filter control, ranked list, unused list, new dialogs), `web/src/lib/skills-api.ts`, `web/src/lib/skills-modified.ts`, en/zh/ar text.
- Docs: `docs/features/skill-learning.md`, `docs/features/cli.md`, `docs/web-ui/web-ui.md`; one ADR for the grouped archive layout.
- No change to how skills are recorded, ranked or drafted. No new database file. The embedding model is the one already configured; grouping keeps vectors in memory only.
