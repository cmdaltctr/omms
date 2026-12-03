# Tasks

Write each test first and prove it fails on the current code. Run focused tests with `bash scripts/run-tests-isolated.sh tests/<file>.test.ts`. Keep every `src/` and `web/src/` file at 500 lines or fewer.

## 1. Grouped archive layout (server)

- [x] 1.1 Tests: `listArchivedSkills`, `archivedExclusions` and `findArchivedSkill` read `archived/<group>/<name>/` (sidecar and by hand), stop at depth two, and give ids of the form `<watched>/archived/<group>/<name>`.
- [x] 1.2 Add `skill-archive-groups.ts` with the entry-or-group walk; use it from the three readers. Sidecar gains optional `group`.
- [x] 1.3 Tests and code: restore from a group returns to `originalPath` and removes the group folder only when empty; delete permanently works on a grouped entry.
- [x] 1.4 Tests: skip rule covers grouped entries for list, ranking, unused, `USES_CTES` and agent tool `list`; no `SKILL.md` exists under a grouped entry.
- [x] 1.5 Group name validation (kebab-case, ≤40 characters, not `archived`, no path separators) with refusal codes and words.

## 2. Locks (storage)

- [x] 2.1 Tests: `skill_locks` table in the skills store; lock, unlock, list; survives reopen; space switch resets the handle.
- [x] 2.2 Typed functions in `src/services/storage/skills/`; no SQL outside the port. Prune rows whose skill path no longer exists on list.
- [x] 2.3 Activity / unused reply adds `locked` per unused skill; ranked and unused replies add frontmatter `description` (cut to 1,000 characters, `<private>` stripped).

## 3. Grouping

- [x] 3.1 Tests: by-name grouping (shared first topic word, stop words and short prefixes dropped, one-skill groups flat, deterministic).
- [x] 3.2 Tests: by-similarity grouping with an injected fake `embed`; deterministic clusters, labels from name words, one-skill clusters flat; embed failure falls back to by-name with a reason.
- [x] 3.3 Add `skill-grouping.ts` (no `CONFIG` import; `embed` passed in). Tune the similarity threshold on the owner's unused skills in a scratch copy and record it.

## 4. Shared operation modes

- [x] 4.1 Tests: `archive-all` preview lists unlocked unused skills for folder and query, skips locked, lists refusals, moves nothing; confirm archives each, reports per-skill results, one refusal does not stop others, re-checks unused (`now-used`) and lock (`locked`).
- [x] 4.2 Tests: `auto-archive` preview for both methods; confirm with edited groups revalidates names and skills and moves to `archived/<group>/<name>/`; unsafe group name refused.
- [x] 4.3 Tests: `lock` / `unlock` modes.
- [x] 4.4 Implement in `skill-archive-bulk-operations.ts`, wired into `runSkillOperation`.
- [x] 4.5 HTTP routes for the new modes; the route passes the embedding service through dynamic `import()`.
- [x] 4.6 `om-memory-system skills archive-all|auto-archive [--by similarity|name]|lock|unlock`, preview without `--yes`; help text and `docs/features/cli.md`.
- [x] 4.7 Agent `skills` tool modes and description (Pi, OpenCode V2, Claude Code hook); confirm required to move; parity tests.

## 5. Web: filter row, info and lock

- [x] 5.1 Tests: `most-used` filter (uses > 0, sorted by uses then name, rank labels computed before the name filter, share of calls with `<1%` rule and plural forms in en/zh/ar).
- [x] 5.2 Add **Most used** chip (blue); **Not modified** neutral; **Unused** red; keep the radio-group keyboard behaviour.
- [x] 5.3 Skill info "i" button (`InfoPopover`) beside names in ranked, Most used and Unused rows; no-description text.
- [x] 5.4 Name filter applies in every chip; control row wraps so the box stays visible at 390 px and 1280 px.
- [x] 5.5 Lock toggle and lock mark on Unused rows, with accessible label and state.

## 6. Web: bulk archive

- [x] 6.1 **Archive all** button and preview dialog (skips locked, filter-aware, refusals listed, confirm), result summary.
- [x] 6.2 **Auto archive** button and preview dialog: method switch, groups with rename and remove, flat list, unsafe-name refusal, embedding fallback message, confirm, result summary.
- [x] 6.3 "i" `InfoPopover` beside **Archive all** and **Auto archive**, reusing the Memory page AI Cleanup pattern (`label-more-info`): what it does, skips locked skills, nothing moves until the preview is confirmed, how to restore. en/zh/ar keys.
- [x] 6.4 Archived skills list shows the group; restore and delete work on grouped entries.
- [x] 6.5 Component tests for 6.1 to 6.4; translations parity and file-size ceiling pass.

## 7. Docs and records

- [x] 7.1 ADR for the grouped archive layout and bulk archive rules (next free number; ADR-064 if PR 333 merged first); add to the ADR index.
- [x] 7.2 Update `docs/features/skill-learning.md` (Unused skills and the archive, locks, grouped layout, older-version note), `docs/web-ui/web-ui.md`, `docs/features/cli.md`, and the agent tool section.

## 8. Verification

- [x] 8.1 Browser check in a scratch HOME with a scratch skills folder (copy of ~30 synthetic skills, some cloudflare-*): Most used, colours, info buttons, filter `clou`, lock, Archive all, Auto archive both methods, restore from a group; 390 px and 1280 px; Arabic RTL. Screenshots under `docs/design-preview/skills-most-used-and-bulk-archive/`.
- [x] 8.2 `bun run ci:local` exits 0.
- [x] 8.3 `openspec validate skills-most-used-and-bulk-archive --strict` passes; run the verify skill, then archive the change in the same PR.
