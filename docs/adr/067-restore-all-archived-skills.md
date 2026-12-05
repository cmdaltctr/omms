# ADR-067: Restore all archived skills

- **Date:** 2026-12-05
- **Status:** Accepted
- **Extends:** [ADR-064](./064-grouped-skill-archive-and-bulk-archive.md)

## Context

**Archive all** and **Auto archive** can move dozens of skills in one step, but **Restore** puts back one skill at a time. The owner asked for a **Restore all** button.

## Decision

1. **One shared mode.** `restore-all` is a mode of `runSkillOperation`. The CLI (`skills restore-all [--yes]`), the `skills` tool of Pi, OpenCode, Claude Code and Antigravity, and `POST /api/skills/restore-all` all call it. Hosts pass `--yes` only for `confirm: true`.
2. **Preview, then confirm.** Without confirm it lists each archived skill with the folder it goes back to, and each skill that cannot go back with its reason. It moves nothing. The preview uses the same checks as a single restore (`restoreBlock`: parent folder exists, inside a watched folder, destination free).
3. **Each skill goes through the single restore.** With confirm, each archived skill goes through `restoreArchivedSkill`. A refused skill stays archived, and one refusal does not stop the rest. A move that throws (for example a dangling link at the old place) becomes that skill's refusal with code `error`. When two archives came from the same folder, the preview lists the first and refuses the next with `target-exists`, as confirm will. Empty group folders are removed as before.
4. **Confirm restores what is archived at that moment.** Confirm does not send back the preview's list, unlike **Archive all**. A skill archived between the preview and the confirm comes back too. The owner accepted this: restoring is safe and is undone by archiving again, and the case needs two actions seconds apart.
5. **The web button** sits beside the **Archived skills** heading and shows only when something is archived. Its dialog follows **Archive all**: preview, confirm, result, then the page reloads.

## Consequences

- A bulk archive can be undone in one step from every surface.
- **Archive all** and **Restore all** differ on confirm: one acts on the previewed list, the other on the current archive. The skill-learning guide states this.
