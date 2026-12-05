# Proposal

## Why

OMMS links each recorded skill use, proposal, version, mode and lock to the full path of the skill's `SKILL.md`. When the user moves skill folders inside a watched folder (for example into vendor subfolders such as `~/.agents/skills/s-skills/`), every recorded path stops matching. Each moved skill then shows twice: once as **Not in a watched folder** with its uses, and once as **Never used** at its new path. The Unused list fills with skills the user uses every day, so **Archive all** would archive them. Moved locks are pruned as stale, and **Modified** and proposal history detach.

The Unused row also shows only the watched folder, so the user cannot see which subfolder holds a skill.

## What Changes

- Before any skill operation (CLI, agent tool) or `/api/skills` route, and when the ranking, the activity, the automatic review or the agent evidence reads the skill index, OMMS moves each recorded path whose file is gone to the one watched skill with the same folder name, in `skill_uses`, `skill_proposals`, `skill_versions`, `skill_settings` and `skill_locks`. It moves nothing when the old path is outside the watched folders, when the watched folder is missing, when the skill is archived, or when two watched skills share the folder name.
- The Unused row shows the subfolder between the watched folder and the skill folder: `~/.agents/skills · s-skills/ · Never used`.
- TDR-102 records the fix.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `skill-learning-proposals`: recorded paths follow a skill that moved inside a watched folder.
- `web-skills`: new requirement, the Unused row shows the skill's subfolder.

## Impact

- `src/services/storage/skills/relink.ts` (new), `src/services/skill-learning/moved-skills.ts` (new), `ranking.ts`, `activity.ts`, `auto-review.ts`, `agent-proposals.ts`, `src/core/skill-operations.ts`, `src/services/skill-routes.ts`.
- `web/src/lib/skills-model.ts`, `web/src/lib/components/skills/UnusedSkillRow.tsx`.
- Tests: `tests/skill-moved-paths.test.ts`, `web/tests/skills-subfolder.spec.tsx`, one query count in `tests/skill-learning-ranking.test.ts`, one case in `tests/skill-learning-auto-review.test.ts`.
- No new `.db` file, no schema change, no host-specific code.
