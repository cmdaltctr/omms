# ADR-057: Archive, not delete, retires an unused skill

- **Date:** 2026-12-03
- **Status:** Accepted
- **Deciders:** OMMS owner

## Context

Watched skill folders accumulate skills that agents no longer use. Previously, the Skills page listed watched skills and their use counts, with no way to retire unused skills from the page, the CLI or the agent `skills` tool. Removing a skill folder immediately is irreversible and risks deleting work the owner wrote by hand or shared across several agent hosts through symlinks.

## Decision

Archive is the default action to retire an unused skill, as set out in `openspec/changes/skills-page-charts-and-tabs/design.md` decision 12 (owner decisions, 2026-12-03):

1. **In-folder archive location:** Archiving moves the real skill folder (the folder holding `SKILL.md`) into `<watched folder>/archived/<folder name>/` inside the watched folder whose real path holds it. When that name is already taken in `archived/`, OMMS appends `-2`, `-3`, and so on. OMMS writes `.omms-archived.json` beside the archived file (`version`, `name`, `originalPath`, `indexedPath`, `archivedAt`, `files`, `links`), using `.tmp` files renamed into place. On cross-disk moves (`EXDEV`), OMMS copies with `verbatimSymlinks` first and removes the source only after the copy succeeds.
2. **Two-layer skip rule:**
   - **OMMS layer:** One pure rule, `isArchivedFolder(dir, watchedFolder)` in `src/services/skill-learning/archive-rule.ts`, skips a child folder named `archived` directly inside a watched folder unless that folder itself holds a `SKILL.md`. `buildSkillIndex` calls it, so ranking, unused-skill detection, activity counts, skill-use detection, drafting and the agent `skills` tool all skip archived skills.
   - **Host layer:** Archiving renames `SKILL.md` to `SKILL.md.archived`. OMMS does not control the skill loaders of Claude Code, OpenCode, Pi or Antigravity, so renaming removes `SKILL.md` at every search depth.
3. **A skill named `archived`:** When `<watched folder>/archived/SKILL.md` exists, it stays a normal indexed skill. Archiving in that watched folder refuses with `archive-folder-taken` and tells the owner to rename that skill first. Restore and the archived list ignore that folder.
4. **Folders archived by hand:** Any folder the owner moved into `<watched folder>/archived/` without `.omms-archived.json` is listed as "Archived by hand", with `originalPath` read as `<watched folder>/<folder name>`, and restores the same way.
5. **Linked skills:** When a skill is reached through a symlink, archive and delete act on the real folder. Every confirmation (web dialog, CLI preview, agent tool reply) names the real path, lists the links in watched folders that point at it, and warns that other tools linking to this folder lose the skill too. Archive notes that the links work again after a restore.
6. **Restore:** Restore renames `SKILL.md.archived` back to `SKILL.md`, moves the folder back to `originalPath`, and deletes `.omms-archived.json`. It refuses `target-exists` if something already sits there and `parent-missing` if the parent directory is gone.
7. **Delete:** Deleting removes the real skill folder recursively (without following symlinks inside it). The web dialog requires the owner to type the exact skill name; the CLI requires `--confirm <name>` (`--yes` alone refuses); the agent tool requires `confirm` set to the exact skill name; the server verifies the name before deleting.
8. **One code path:** `src/services/skill-learning/skill-archive.ts` implements preview, archive, list, restore and delete. `src/core/skill-archive-operations.ts` exposes them as `runSkillOperation` modes (`archived`, `archive`, `restore`, `delete`). The web routes (`/api/skills/archive*`, `/api/skills/restore`, `/api/skills/delete-skill`), `om-memory-system skills` and the agent `skills` tool all call those modes. Archive and delete without confirmation return a preview and change nothing.
9. **Refusal codes:** For archive and delete, the server acts only on indexed skills inside watched folders and refuses `not-indexed`, `folder-root`, `nested-skills`, `outside-watched`, `archive-folder-taken` and `not-found`. Archive ids must resolve to a direct child of a watched folder's `archived` directory.
10. **No `skills.db` schema change:** Historical turns and uses stay untouched in `skills.db`. While archived, the skill is absent from the index so its uses stop counting; restoring brings its history back automatically.

## Consequences

### Positive

- Retiring a skill is reversible by default and keeps archived skills next to the owner's own skills.
- No host loader can accidentally load an archived skill, regardless of its directory-traversal depth.
- Web, CLI and agent tool share identical validation, previews, warnings and refusal codes.

### Negative

- Symlinks in other tools' skill folders dangle while a skill is archived, until it is restored or the links are removed.
- A watched folder that already contains a skill named `archived` cannot archive skills until that skill is renamed.

### Neutral

- No database migration or new configuration key is required.

## Alternatives Considered

| Option                                           | Rejected Because                                                                                                                                                                                     |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Store archives in `~/.omms/skill-archive/`**   | Rejected by the owner (2026-12-03). Moving user-authored skills out of their own skills folder into OMMS's private data directory separates them from the owner's synced or versioned skills folder. |
| **Delete only (no archive)**                     | Irreversible for user-authored files and encourages hesitation when cleaning up unused skills.                                                                                                       |
| **Keep `SKILL.md` unrenamed inside `archived/`** | Host loaders that walk nested directories under a skills root would still discover and load archived skills.                                                                                         |
| **Skip `archived` only in the UI**               | Ranking, unused-skill counts, use detection, drafting and the agent `skills` tool would still read archived skills.                                                                                  |

## References

- `openspec/changes/skills-page-charts-and-tabs/design.md` (decision 12, Owner decisions 2026-12-03)
- `src/services/skill-learning/archive-rule.ts`
- `src/services/skill-learning/skill-archive.ts`
- `src/core/skill-archive-operations.ts`
- `src/services/skill-archive-routes.ts`
