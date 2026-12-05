# ADR-066: Skill history follows a moved skill folder

- **Date:** 2026-12-05
- **Status:** Accepted
- **Extends:** [ADR-064](./064-grouped-skill-archive-and-bulk-archive.md)
- **Implementation record:** [TDR-102](../tdr/102-recorded-skill-paths-follow-moved-skills.md)

## Context

`skills.db` keys each skill use, proposal, version, mode and lock by the full path of the skill's `SKILL.md`. The owner moved most folders in `~/.agents/skills` into vendor subfolders such as `s-skills/`. The index still found every skill, because it searches four levels deep, the same as the hosts. But the history no longer matched the new paths:

- each moved skill showed twice: once as **Not in a watched folder** with its uses, and once as **Never used**;
- skills in daily use landed in the Unused list, so **Archive all** would have archived them (on the owner's real data, 32 used skills);
- locks on moved skills were pruned as stale, and proposal history and **Modified** came loose.

Pi, OpenCode and the nested-skills mods only find skills. They keep no history, so there is no host pattern to copy.

## Decision

1. **Rewrite the stored paths, do not match by name in each query.** Before skill work reads history, OMMS moves each recorded path whose file is gone to the one watched skill with the same folder name, in all five path columns, in one write transaction. Every query stays as it is, and modes and locks move too.
2. **Rejected: name matching at read time.** A trial in a separate worktree showed it needs about 14 sites (counts, activity, history, proposals, **Modified**, modes, automatic review, four lock checks, and the apply and undo writes). It also writes no lock or mode to the new path, so those would still be lost. The owner chose to keep the rewrite.
3. **When it runs.** The two dispatchers run it first: `runSkillOperation` (CLI and every host's `skills` tool) and the `/api/skills` route dispatcher. The ranking, the activity, the automatic review, agent evidence and the chat skill ranking run it too. Each run walks the watched folders afresh (about 31 ms for 240 skills), one run at a time per process. A failed run logs a warning and never fails the read.
4. **Guards.** The old file is gone, it sat inside a watched folder that still exists, it is not archived, and exactly one watched skill has its folder name. An unapplied new-skill proposal is left alone. A read-only or newer-schema `skills.db` is never written.
5. **The page shows where a skill lives.** The Unused row shows the subfolder (`~/.agents/skills · s-skills/ · Never used`). A **Refresh** button with an "i" panel reads the folders again, because the page does not poll.

## Consequences

- Moving or regrouping skill folders keeps uses, proposals, versions, modes and locks. No user action is needed.
- `skills.db` is changed on read. The change is a path update only, and it is the same update a person would make by hand.
- A skill deleted in one place, with a different skill of the same folder name elsewhere, inherits the old history. Exactly-one matching and the archive guard keep this narrow.
- Two skills that share a folder name in different subfolders never relink. Their old history stays under the old path.
