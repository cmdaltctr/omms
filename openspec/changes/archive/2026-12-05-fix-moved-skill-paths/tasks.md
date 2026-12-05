# Tasks

## 1. Recorded paths follow a moved skill

- [x] 1.1 Write failing tests in `tests/skill-moved-paths.test.ts` for uses, proposals, mode and lock following a moved skill, and for the ambiguous, outside-folder and archived guards; verify the main cases fail on current code
- [x] 1.2 Add `recordedSkillPaths` and `relinkSkillPaths` in `src/services/storage/skills/relink.ts`
- [x] 1.3 Add `movedSkillPaths` and `relinkMovedSkills` in `src/services/skill-learning/moved-skills.ts`; call it first in `rankSkills` and `skillActivity`
- [x] 1.4 Mutation-check each guard: disabling it makes one test fail (the archived-prefix guard was missed at first; review finding, test added in 1.6)
- [x] 1.5 Update the query count in `tests/skill-learning-ranking.test.ts` (one read of recorded paths per index)

- [x] 1.6 Review fixes: callers with the same index share one relink run; a failed run logs, does not fail the read, and is retried; `dueSkills` and `skillEvidence` relink first. Tests: parallel list and activity, failed relink, evidence and automatic review after a move, archived-prefix and sidecar-archive guards

- [x] 1.7 Antigravity review fixes: relink in `runSkillOperation` and the `/api/skills` route dispatcher (`relinkedSkillIndex`); one queue for all runs in a process; skip lock pruning after a failed run; move real recorded paths to real new paths; tests for each, the newer-schema guard, and a gone path outside the watched folders; route test for history of a moved skill; 9 mutants killed

- [x] 1.8 Second Antigravity review fixes: each relink walks the folders afresh instead of the cached index (a moved lock kept, unlock works with a warm cache); pending new-skill proposals stay; 3 mutants killed

- [x] 1.9 Third Antigravity review fixes: the relink walk replaces the cached index; queued calls share one run; an index just walked is not walked again; stats skips the relink; tests and 8 mutants killed

- [x] 1.10 Fourth Antigravity review fixes: a failed warning log no longer breaks the relink queue; routes that only run a skill operation relink once; the chat ranking and the automatic review relink first; the just-walked skip checks the store file; 5 mutants killed

## 2. Subfolder on the Unused row

- [x] 2.1 Write failing tests in `web/tests/skills-subfolder.spec.tsx` for `subfolderOf` and the Unused row line
- [x] 2.2 Add `subfolderOf` and show it in `UnusedSkillRow.tsx`
- [x] 2.3 `subfolderOf` returns null for a path that only shares a prefix with the folder (`/u/skills-extra`)

## 3. Refresh button

- [x] 3.1 Route test: each list read walks the watched folders again, and `POST /api/skills/refresh` clears the cached index
- [x] 3.2 Add the route, `skillsApi.refresh`, `RefreshSkillsButton` with an "i" panel in the Unused header, and English, Chinese and Arabic text
- [x] 3.3 Component tests for the call, the reload and the panel text in three languages; 4 mutants killed

- [x] 3.4 Refresh returns after clearing the cache, shows on an empty Unused list, reloads only on success; corrected help text in three languages

## 4. Records and checks

- [x] 4.1 Add TDR-102 and its index row; update `docs/features/skill-learning.md`
- [x] 4.2 Run `openspec validate fix-moved-skill-paths --strict`, `bun run ci:local`, `s-test` and `s-review`
- [x] 4.3 Live check in a scratch HOME (port 4812): Skills page list, Unused subfolder label, lock kept after move, CLI unlock after move, Refresh button

## 5. Restore all

- [x] 5.1 Write failing tests in `tests/skill-restore-all.test.ts` for preview, confirm, a blocked skill and nothing archived; add `restoreBlock` and the `restore-all` mode
- [x] 5.2 Write failing CLI and host tests; add `restore-all` to the CLI (`--yes`), the core `skills` tool, the Claude Code tool and the Antigravity tool, with `--yes` only on `confirm: true`
- [x] 5.3 Write failing route, API and component tests; add `POST /api/skills/restore-all`, `skillsArchiveApi.restoreAll*`, `RestoreAllDialog` and the Restore all button, with English, Chinese and Arabic text
- [x] 5.4 Update `docs/features/cli.md`, `docs/features/skill-learning.md` and `docs/hosts/antigravity-adapter.md`; mutation-check the new guards
- [x] 5.5 Add ADR-066 (skill history follows a moved skill folder) and ADR-067 (Restore all), with index rows; link ADR-066 from TDR-102; state the confirm-time behaviour in `docs/features/skill-learning.md`
- [x] 5.6 Antigravity review fixes: the preview refuses a second archive of the same folder (`target-exists`), as confirm does; a move that throws becomes that skill's refusal (`error`) and the rest are restored; the dialog says in its body when nothing can be restored; 3 mutants killed
- [x] 5.7 Run `openspec validate fix-moved-skill-paths --strict`, `bun run check`, `bash scripts/test-claude-mod.sh`, `bun run ci:local`, and a live check in a scratch HOME (port 4812)
