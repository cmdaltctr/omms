# Design

## Context

Every skill query matches a recorded path to the index exactly (`USES_CTES`, proposal filters, `skill_settings` and `skill_locks` keys). A use recorded without a path already falls back to the one watched skill with its name.

## Decisions

1. **Relink stored paths on read, not a fallback in each query.** One function rewrites stale paths in the five path columns in one write transaction. Every query stays as it is, and modes and locks move too. A query-side fallback would touch about seven SQL and TypeScript sites and still lose locks and modes. The user chose this option.
2. **Match by folder name.** A move keeps the folder name. The front matter `name` can differ from the name a host recorded; the folder name cannot.
3. **Guards.** The old file must be gone; it must sit inside a watched folder that exists (an unmounted drive moves nothing); it must not be an archived skill (`archivedPrefixes`, `archivedExclusions`); exactly one watched skill must have its folder name.
4. **Keyed rows.** In `skill_settings` and `skill_locks`, a row that already exists for the new path wins; the old row is deleted.
5. **When it runs.** The two dispatchers relink first through `relinkedSkillIndex`: `runSkillOperation` (CLI, agent tools, every mode except `help`) and the `/api/skills` route dispatcher. So apply, undo, draft, unlock, history and proposals read moved paths without a list read first. `rankSkills`, `skillActivity`, `dueSkills` and `skillEvidence` also relink, for callers that use them directly. Each run walks the watched folders afresh (`buildSkillIndex`), never the 60-second cached index, so a move inside that minute counts before lock pruning or unlock. The walk replaces the cached index, so later reads match the relinked paths. All runs in a process go through one queue, so they never write at once; calls queued for the same store file and folders share one run, and a caller given an index a relink walked for the same store file under a second ago skips another walk. Stats reads no skill path and skips the relink; routes that only run a skill operation leave the relink to `runSkillOperation`. The chat skill ranking and the web app's automatic review relink first too. A relink never rejects, even when its warning cannot be logged, so the queue cannot stay broken. One walk of 240 skills takes about 31 ms. A failed run logs a warning, never fails the read, returns false, and is tried again on the next read. `skillActivity` skips lock pruning after a failed run, because pruning would delete moved locks still at their old paths.
6. **Real paths.** An apply saves the real path in `skill_versions`. A recorded path inside a watched folder's real path moves to the new skill's real path; a lexical one moves to the index path. Each table keeps the form it stored, so Undo keeps working through a linked watched folder.
7. **Pending new-skill proposals stay.** A `kind = new` proposal that is not applied names a file that does not exist yet by design; the relink skips it.
8. **Refresh button.** The Unused header gets a Refresh button with an "i" panel. `POST /api/skills/refresh` clears the skill index cache and returns; the page then reloads its lists, which walk the folders again. The page does not poll, so the button is for a folder change made while it is open. A failed call does not reload. The button also shows on an empty Unused list.
9. **Subfolder display.** A pure helper `subfolderOf` in `web/src/lib/skills-model.ts` (it returns null unless the skill path starts with the folder and a separator); the Unused row prints it after the folder. The ranked list stays without paths.

## Risks

- A skill deleted in one place and a different skill with the same folder name present elsewhere would inherit the old history. Exactly-one matching and the archive guard keep this narrow; the old path no longer names any file, so nothing else could own the history.
