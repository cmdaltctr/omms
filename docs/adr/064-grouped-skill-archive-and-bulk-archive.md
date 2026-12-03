# ADR-064: Grouped skill archive and bulk archive with locks

- **Date:** 2026-12-03
- **Status:** Accepted
- **Extends:** [ADR-057](./057-archive-retires-unused-skills.md)

## Context

ADR-057 archives one unused skill at a time into `<watched>/archived/<name>/`. The owner has 286 skills, and 232 are unused. One dialog per skill is too slow, nothing protects a skill the owner wants to keep from a bulk action, and one flat `archived/` folder is hard to read. The owner asked to see topic folders such as `archived/cloudflare/` on disk.

## Decision

1. **One level of group folders.** Auto archive moves a skill to `<watched>/archived/<group>/<name>/`. The archive readers walk one extra level. A direct child of `archived/` is a skill entry when it holds `SKILL.md.archived`, `SKILL.md` or `.omms-archived.json`. Any other direct child is a group folder, and its direct children are read as skill entries with the same rule. The readers never go deeper. The sidecar gains `group`. The archive id is the path below the watched folder, so two groups can hold the same skill name. Restore still uses `originalPath`, and removes a group folder only when it is empty. Delete does the same tidy-up.
2. **Group names.** Lowercase letters, digits and single dashes, at most 40 characters, never `archived`. An unsafe name refuses the whole confirm with a reason in words, and nothing moves. A group with one skill is not a group: the skill archives flat.
3. **Two grouping methods.** **By name** groups skills that share a topic word from their names, offline and deterministic. **By similarity** embeds `"<name>: <description>"` with the configured embedding model and clusters with average-linkage agglomerative clustering on cosine similarity. The vectors stay in memory for the request only. Nothing is stored and no setting is added. When the model fails or times out, the preview falls back to **By name** and says why.
4. **Similarity threshold 0.77.** It started at 0.75 and was tuned on the names and descriptions of the owner's 277 skills with Qwen3-Embedding-0.6B (the local llama.cpp server). At 0.70 and below, unrelated skills joined one group. At 0.78 and above, the Cloudflare family split in two. 0.77 is a named constant, `SIMILARITY_THRESHOLD` in `src/services/skill-learning/skill-grouping.ts`. It was not tuned on the default `Xenova/nomic-embed-text-v1` model, whose similarity spread may differ.
5. **Archive all stays flat.** **Archive all** moves every unlocked unused skill shown by the folder and name filter to `archived/<name>/`, exactly as one-by-one **Archive** does.
6. **Preview, then confirm, then re-check.** Both bulk actions return a preview and move nothing until the caller confirms. At confirm the server checks again that each skill is still unused in the same range and still unlocked. A skill that fails a check stays in place with the reason `now-used` or `locked`. Each move goes through the tested single-skill `archiveSkill`, and one refusal never stops the others.
7. **Locks in `skills.db`.** A new table `skill_locks (skill_path, locked_at)` in the existing skills store. No new database file, and the store already resets on a memory space switch. A lock on a skill whose `SKILL.md` is gone is pruned when the unused list is read, but only when the folder that held the skill still exists, so a lock on an unmounted drive is kept.
8. **One code path.** The web page, `om-memory-system skills archive-all|auto-archive|lock|unlock` and the agent `skills` tool call the same shared modes. Agents and the terminal never move files without `confirm` or `--yes`. No schedule runs auto archive.

## Consequences

- The archive reads as topic folders on disk, and every grouped skill restores and deletes like a flat one.
- A locked skill is safe from both bulk actions, but its own **Archive** and **Delete** still work after their usual confirmation.
- An older OMMS version reads a group folder as one "archived by hand" entry. Restore from that view fails safely, because no `SKILL.md.archived` sits directly inside the group folder.
- A folder placed directly under `archived/` by hand with no `SKILL.md`, `SKILL.md.archived` or sidecar is now read as a group folder, not as an archived-by-hand entry.
- Similarity grouping needs the embedding model. A cold model can take time on first use; the fallback keeps the action usable.
