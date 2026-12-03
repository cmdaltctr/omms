# TDR-097: The archived folder is skipped by OMMS and hidden from host loaders

- **Date:** 2026-12-03
- **Status:** Accepted
- **Deciders:** OMMS owner
- **Tags:** skills, archive, skill-index, host-loaders

## Context

Archiving an unused skill moves its real folder into `<watched folder>/archived/<folder name>/` inside the owner's own skills folder (ADR-057, `design.md` decision 12). Two problems arise when archived skills live inside a watched skills folder:

1. **OMMS's own index walks nested folders:** `buildSkillIndex` (`src/services/skill-learning/skill-index.ts`) walks up to 4 folder levels below every watched folder, including hidden dot-folders, skipping only `.git` and `node_modules`. Without a skip rule, OMMS would re-index archived skills (especially folders moved into `archived/` by hand) and keep listing, ranking, detecting and counting them.
2. **Host skill loaders walk deeper than one level:** OMMS does not own the skill loaders of Claude Code, OpenCode, Pi or Antigravity. Checking each host's documentation confirms that recursive discovery is common:
   - **OpenCode:** Searches `~/.config/opencode/skills`, `~/.claude/skills`, `~/.agents/skills` and project equivalents up to **6 directories below the source root** for files named exactly `SKILL.md` (`https://opencode.ai/docs/skills.md`).
   - **Pi:** Searches `~/.pi/agent/skills`, `~/.agents/skills`, `~/.claude/skills` and project `.agents/skills` **recursively** for directories containing `SKILL.md`, stopping recursion only inside a skill root (`https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md`, changelog `0.54.0` and `0.58.1`).
   - **Claude Code:** Expects `<skills-dir>/<skill-name>/SKILL.md` one level under each `.claude/skills/` root (`https://code.claude.com/docs/en/agent-sdk/skills`, `https://code.claude.com/docs/en/plugins/components`), plus nested `.claude/skills/` folders in monorepos (`https://code.claude.com/docs/en/skills`).
   - **Antigravity:** Expects `skills/<skill-name>/SKILL.md` under `.agents/skills/*/SKILL.md` and `~/.gemini/config/` (Antigravity `agy-customizations` built-in guide, `SKILL.md` and `docs/skills.md`).

Because OpenCode (6 levels) and Pi (recursive) traverse into `<watched>/archived/<name>/`, keeping `SKILL.md` inside `archived/` would cause those hosts to keep loading archived skills.

## Decision

Hide archived skills in two independent layers:

1. **OMMS skip rule (`src/services/skill-learning/archive-rule.ts`):**
   - `isArchivedFolder(dir, watchedFolder)` returns `true` when `resolve(dir) === resolve(watchedFolder, "archived")` and `<watched>/archived/SKILL.md` does **not** exist. Nested folders named `archived` (such as `<watched>/web/archived`) return `false`.
   - `buildSkillIndex` calls `isArchivedFolder` during its walk so ranking, unused-skill lists, activity counts, drafting and the agent `skills` tool skip everything inside `<watched>/archived/`.
   - `detectSkillUses` (`src/services/skill-learning/skill-detect.ts`) calls `isInsideArchivedFolder` before falling back to folder-prefix matching, so reading a hand-archived `SKILL.md` is never recorded as a skill use.
   - `indexPayloadJson` appends each watched folder's active `archived/` prefixes to the JSON parameter already passed to `USES_CTES` (`src/services/storage/skills/uses-sql.ts`), so any historical `skill_uses` row whose `skill_path` sits under `archived/` is excluded from ranking and activity totals without changing query signatures.
2. **Host-loader guard (`src/services/skill-learning/skill-archive.ts`):**
   - Archiving renames `SKILL.md` to `SKILL.md.archived` and writes `.omms-archived.json` via a `.tmp` file renamed into place. No `SKILL.md` remains anywhere under `<watched>/archived/<name>/`, so no host loader finds it at any search depth.
   - Restoring moves the folder back to `originalPath`, renames `SKILL.md.archived` back to `SKILL.md`, and removes `.omms-archived.json`.
3. **A skill named `archived`:**
   - When `<watched>/archived/SKILL.md` exists, `isArchivedFolder` returns `false`, so OMMS keeps indexing and counting that skill.
   - Attempting to archive any skill belonging to that watched folder refuses with `archive-folder-taken`: `"A skill named archived already uses this folder. Rename that skill, then archive again."`
4. **Folders archived by hand:**
   - A directory moved into `<watched>/archived/` by the user without `.omms-archived.json` is still skipped by `isArchivedFolder` in OMMS, listed as "Archived by hand" with `originalPath = <watched>/<folder name>`, and restored normally.
5. **Cross-disk moves and symlinked `$HOME` paths:**
   - `moveDirectory` retries `EXDEV` errors with `cpSync(..., { recursive: true, verbatimSymlinks: true, errorOnExist: true })`, removing the source only after the copy succeeds and cleaning up any partial destination if the copy fails.
   - `displayWithRealHome` matches both `home` and `realPathOrSelf(home)` so symlinked home roots (such as `/tmp` -> `/private/tmp` on macOS) still format display paths and archive ids as `~/...`.

## Consequences

### Positive

- Neither OMMS nor any of the four supported host loaders can discover or load an archived skill.
- Hand-archived folders work cleanly inside OMMS without needing a sidecar file.
- Existing skills named `archived` are never broken or silently hidden.

### Negative

- If a user moves a skill into `archived/` by hand without renaming `SKILL.md`, OMMS skips it, but recursive host loaders (OpenCode and Pi) still see it until `SKILL.md` is renamed or OMMS archives it.

### Neutral

- No host-specific loader configuration or patching is needed.

## Alternatives Considered

| Option                                                       | Rejected Because                                                                                                                                                                       |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Skip `archived/` in OMMS only, keep `SKILL.md` unrenamed** | OpenCode (6 levels deep) and Pi (recursive) would continue discovering and loading `archived/<name>/SKILL.md`.                                                                         |
| **Use a hidden `.archived/` directory**                      | OpenCode and Pi skip hidden directories, but hidden folders are harder for users to inspect in Finder or file trees, and the owner chose visible `archived/` with `SKILL.md.archived`. |
| **Unconditionally reserve `archived/`**                      | Would silently hide an existing user skill named `archived`.                                                                                                                           |

## How to Recognise / Handle This Again

1. If an archived skill appears in a host's skill list, check whether a `SKILL.md` file still exists inside `<watched>/archived/<name>/` (for example after moving a folder by hand). Rename it to `SKILL.md.archived`.
2. If an archived skill appears in OMMS ranking or activity counts, run `bash scripts/run-tests-isolated.sh tests/skill-archive-skip.test.ts` and `bash scripts/run-tests-isolated.sh tests/skill-archive.test.ts`.

## Revisit Triggers

- If a future host loader starts indexing `*.archived` files or files other than `SKILL.md` inside nested directories.

## References

- `src/services/skill-learning/archive-rule.ts`
- `src/services/skill-learning/skill-archive.ts`
- `src/services/skill-learning/skill-index.ts`
- `src/services/skill-learning/skill-detect.ts`
- `src/services/storage/skills/uses-sql.ts`
- `tests/skill-archive-skip.test.ts` (task 3.2)
- `tests/skill-archive.test.ts` (task 3.4)
- [ADR-057](../adr/057-archive-retires-unused-skills.md)
- OpenCode Skills docs: `https://opencode.ai/docs/skills.md`
- Pi Skills docs: `https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md`
- Claude Code Skills docs: `https://code.claude.com/docs/en/skills`
