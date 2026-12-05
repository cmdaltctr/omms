# TDR-102: Recorded skill paths follow a skill that moved inside a watched folder

**Date:** 2026-12-04
**Status:** Accepted
**Deciders:** Aizat Hawari
**Tags:** skill-learning, skills-db
**Decision:** [ADR-066](../adr/066-skill-history-follows-moved-skill-folders.md)

## Context

A user moved most skill folders in `~/.agents/skills` into vendor subfolders (for example `s-skills/s-handoff/`). The index found every skill, because it searches four levels deep. But each moved skill showed twice on the Skills page: once as **Not in a watched folder** with its uses, and once as **Never used** at its new path. 228 skills were listed as unused, so **Archive all** would have archived skills in daily use.

### Root Cause Analysis

`skills.db` stores the full `SKILL.md` path in `skill_uses`, `skill_proposals`, `skill_versions`, `skill_settings` and `skill_locks`. `USES_CTES` keeps a recorded path only while the index lists that exact path, and falls back to the name only for a use recorded without a path. Proposal filters, modes and locks also match the path exactly. `lockedPaths` then prunes a moved skill's lock as stale.

## Decision

`relinkedSkillIndex` (`src/services/skill-learning/moved-skills.ts`) runs first in the two dispatchers: `runSkillOperation` (CLI and agent tools) and the `/api/skills` routes. `rankSkills`, `skillActivity`, the automatic review and `skillEvidence` also call `relinkMovedSkills`. Each run walks the watched folders afresh (`buildSkillIndex`), never the 60-second cached index: with the cached index, a lock moved inside that minute was pruned as stale, and `unlock` missed it. The walk replaces the cached index, so later reads match the relinked paths (one walk of 240 skills takes about 31 ms). Calls queued for the same store and folders share one run, a caller given an index a relink walked under a second ago skips another walk, the stats route skips the relink, and routes that only run a skill operation relink once. The chat skill ranking and the automatic review in the web app relink first. A relink never rejects, even when its warning log cannot be written, so one failure cannot block the queue for later requests. All runs in a process share one queue: the Skills page reads the list and the activity in parallel, and without the queue a second write hit `SQLITE_BUSY`. A failed run logs a warning, leaves the read working, and is tried again; `skillActivity` then skips lock pruning, which would otherwise delete a moved lock still at its old path. It reads every distinct recorded path (`recordedSkillPaths`) and moves a path to its new path (`relinkSkillPaths`, one write transaction, `src/services/storage/skills/relink.ts`) when all of these hold:

- the old file is gone;
- it sat inside a watched folder that still exists;
- it is not an archived skill (`archivedPrefixes`, `archivedExclusions`);
- exactly one watched skill has its folder name;
- it is not a new-skill proposal that is not applied yet (that file does not exist by design).

In the keyed tables, a row that already exists at the new path wins and the old row is deleted. An apply stores the real path in `skill_versions`; a path recorded under a watched folder's real path moves to the new skill's real path, so Undo still works through a linked folder. The Unused list has a **Refresh** button (`POST /api/skills/refresh`): it clears the cached index and reloads the page's lists, for a folder change made while the page is open. A dry run on the reported store moved 86 of 142 recorded paths; the other 47 named skills that no longer exist.

## Consequences

### Positive

- Uses, proposals, versions, modes and locks follow a moved skill. No query changed.
- Undo writes to the skill's current file.

### Negative

- Each skill request walks the watched folders once more for the relink.
- Reads of the ranking and activity can write to `skills.db`. A read-only or newer file is left alone.
- When a skill is deleted and another watched skill is the only one with its folder name, that skill takes the deleted skill's history.
