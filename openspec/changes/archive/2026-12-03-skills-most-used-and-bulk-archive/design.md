# Design

## Context

See proposal.md for the motivation. Current state that shapes the design:

- Archive (ADR-057) moves a real skill folder to `<watched>/archived/<name>/`, renames `SKILL.md` to `SKILL.md.archived` and writes `.omms-archived.json`. `listArchivedSkills`, `archivedExclusions` and `findArchivedSkill` read only the direct children of `archived/`. A direct child with no sidecar is "archived by hand".
- `isArchivedFolder` treats `<watched>/archived` as the archive unless it holds `SKILL.md`. The indexer, ranking, unused list and agent tool already skip everything under that folder, at any depth (`isInsideArchivedFolder` is a prefix test).
- Archive, restore, delete and list archived share one code path for the page, `om-memory-system skills` and the agent `skills` tool (`src/core/skill-archive-operations.ts`).
- The Ranked skills filter row (`ModifiedFilterControl`) has All, Not modified (blue, `status-info`), Modified (green), Suggested (keyword hue) and Unused (amber, `status-warning`).
- One **Filter skills by name** box already exists in the Skills section (`SkillsSections.tsx`). It does a case-insensitive substring match on the skill name (`filterSkills`) and already filters the Unused list. On a narrow window it sits to the right of the chip row and can scroll out of view, which is likely why the owner did not see it.
- The ranked rows carry `uses` for the 30-day ranking window (`RANKING_WINDOW_MS`) and each indexed skill has a frontmatter `description` (`readFrontMatter`).
- `InfoPopover` (`web/src/lib/components/ui/info-popover.tsx`) is the "i" button the Memory page uses for AI Cleanup and Category Cleanup.
- `src/core/` and `src/services/` must not import `CONFIG`; heavy modules load with dynamic `import()`; `skills.db` stays on the global storage path; a new store table must follow the storage port.

## Goals / Non-Goals

**Goals:**

- Most used chip with rank labels and share of calls; red Unused chip; skill info button; lock; Archive all; Auto archive with two grouping methods and an editable preview; info buttons for both bulk actions.
- Grouped archive entries list, restore and delete exactly like flat ones.
- Same operations and refusals from the page, the terminal and the agent tool.

**Non-Goals:**

- No scheduled or background auto archive. Every bulk move starts from a click or command and a confirmed preview.
- No External API model for grouping (the owner chose embeddings or name words).
- No stored embeddings, no new database file, no new embedding settings.
- No regrouping of skills that are already archived, and no move of an archived skill between groups.
- No lock on used skills. Lock exists only to protect unused skills from bulk archive; a locked skill that becomes used keeps its lock silently.

## Decisions

### 1. Grouped archive layout: `archived/<group>/<name>/`

Auto archive writes each skill to `<watched>/archived/<group>/<name>/` with the usual `SKILL.md.archived` and sidecar. The sidecar gains `group: "<group>"`. A group folder holds only skill folders, never a `SKILL.md`, `SKILL.md.archived` or sidecar of its own.

Readers (`listArchivedSkills`, `archivedExclusions`, `findArchivedSkill`) walk one extra level: a direct child of `archived/` is a **skill entry** when it holds `SKILL.md.archived`, `SKILL.md` or `.omms-archived.json`; otherwise it is a **group folder**, and each of its direct children is read as a skill entry with the same rules. Depth stops at two. A folder moved by hand into `archived/<group>/<name>/` lists as archived by hand with its original folder inferred as `<watched>/<name>`.

The archive id becomes the path below the watched folder (`~/.agents/skills/archived/cloudflare/cloudflare-workers`), which keeps ids unique when two groups hold the same skill name. Restore uses the sidecar's `originalPath` as today, so the group does not change where a skill returns to. Restore removes a group folder left empty; it never removes a non-empty one.

The two-layer skip rule is unchanged: the prefix test already covers any depth, and no `SKILL.md` exists under `archived/`, so hosts that walk nested folders still load nothing.

Alternative considered: a flat layout with a `group` field only in the sidecar. Rejected, because the owner asked to see folders such as `archived/cloudflare/` on disk.

### 2. Group names

A group name is lowercase kebab-case, at most 40 characters, matching the skill-name rule (`SKILL_NAME`), and is never `archived`. Names are sanitised from the chosen label (strip characters outside `[a-z0-9-]`, collapse dashes). When a group name equals the name of a skill entry already directly in `archived/`, or a group folder exists with an entry of the same skill name, the preview shows the clash and the move uses `pickUniqueTarget` for the skill folder; it never merges into an existing skill entry. An existing group folder of the same name is reused (Auto archive can add to `archived/cloudflare/` on a later run).

A group with one skill is not a group: that skill archives flat, `archived/<name>/`, so the archive does not fill with one-skill folders.

### 3. Grouping by name

Split each skill name into words at `-`, `_` and `:`. Drop stop words and host-style prefixes that carry no topic (`s`, `c`, `a`, `omms`, `opsx`, and words under 3 characters). A remaining word is a group key when it is the first remaining word of at least one skill and appears among the remaining words of at least two skills. The group of a skill is the first of its own remaining words that is a key. Group label = that word. (Apply-time change: the first-word-only rule left `opsx:explore` flat while `openspec-explore` joined `explore`.) Skills with no shared word archive flat. Deterministic and offline.

### 4. Grouping by similarity

Embed `"<name>: <description>"` for each unlocked unused skill with the configured embedding model (llama.cpp by default), task `document`. Vectors live only in memory for the request and are dropped after the reply. Cluster with single-pass average-linkage agglomerative clustering on cosine similarity, merge threshold 0.77 (a named constant `SIMILARITY_THRESHOLD`; started at 0.75 and tuned during apply on the names and descriptions of the owner's 277 skills with Qwen3-Embedding-0.6B: 0.70 and below lumps unrelated skills together, 0.78 and above splits the Cloudflare family; recorded in the ADR), deterministic order by name. Each cluster's label is the most common name word in it (the same word rules as decision 3), falling back to the most common description noun-like token, then `group-<n>`. One-skill clusters archive flat.

If the embedding model fails or times out, the preview falls back to **By name**, says so in one line, and keeps the switch on **By similarity** disabled with that reason. The grouping module takes an `embed(texts)` function as an argument; the HTTP route and the command pass the embedding service through dynamic `import()`. No `CONFIG` import in `src/services/skill-learning/`.

Alternatives considered: k-means (needs k, non-deterministic seeds) and HDBSCAN (extra dependency). Rejected.

### 5. Preview and confirm, shared operation modes

New shared modes in `skill-archive-operations.ts`:

- `archive-all` (`folder?`, `query?`, `confirm?`): preview lists every unlocked unused skill matching the folder and name filter, with each target path and any skill that would be refused and why. With `confirm: true` it archives them one by one through the existing `archiveSkill` and returns per-skill results (`archived` or the refusal code). One refusal never stops the rest.
- `auto-archive` (`method: "similarity" | "name"`, `folder?`, `query?`, `groups?`, `confirm?`): preview returns groups `{ name, skills[] }` and flat skills. With `confirm: true` the caller sends back the groups it accepts (possibly renamed or removed); the server revalidates every name and skill, re-checks unused and unlocked, then moves.
- `lock` / `unlock` (`skill`): set or clear the lock.

Unused is decided on the server at confirm time with the same range rule as the Unused list, so a skill used between preview and confirm is skipped with reason `now-used`. Locks are re-read at confirm time.

The page, `om-memory-system skills archive-all|auto-archive|lock|unlock` and the agent `skills` tool call these modes. The tool and the command never move files without `confirm`. This keeps the host parity rule: Pi, OpenCode V2 and Claude Code get the same modes through the shared tool, Antigravity through the terminal command as for other skill operations.

### 6. Locks in `skills.db`

New table `skill_locks (skill_path TEXT PRIMARY KEY, locked_at INTEGER NOT NULL)` in the skills store, with typed functions in `src/services/storage/skills/`. The skills store is opened per call and its connection resets through the shared libSQL connection manager, so a memory space switch resets it; no new `.db` file. A lock keyed by path survives restarts; when a locked skill is archived by hand or deleted, its row stays harmless and is removed on the next list. The Unused list reply adds `locked: boolean` per skill.

### 7. Most used chip and call rate

`MODIFIED_FILTERS` gains `most-used` after `all`. The chip lists skills with `uses > 0` in the ranking window, sorted by uses then name, ignoring the page's sort menu, and labels each row `(1)`, `(2)`, … by that order. Rank labels are computed before the name filter, so `(7)` still means the seventh most used skill when the reader filters by name. The small line reads `N uses · P% of calls`, where P = uses ÷ sum of uses of all ranked skills in the window, rounded to a whole percent (`<1%` when above 0 and below 1).

Colours: Most used takes `status-info` (blue). Not modified moves to the neutral tone that All uses, so blue keeps one meaning. Unused moves from `status-warning` to `status-error` (red). The idle and chosen tones follow the existing pattern.

### 8. Skill info button

An `InfoPopover` beside each skill name in the ranked list, Most used list and Unused list. It shows the frontmatter `description`, the skill name and its folder display. When there is no description it says so. The ranked and unused replies already carry the path; the reply adds `description` (frontmatter, cut to 1,000 characters, `<private>` stripped). No extra request per click.

### 9. Name filter

Keep one **Filter skills by name** box. It stays a case-insensitive substring match on the name. It applies in every chip, including **Most used** and **Unused**, and **Archive all** and **Auto archive** act only on the skills it shows. The control row wraps so the box stays visible beside the chips at 390 px and 1280 px. The page-wide search above the chips is unchanged.

### 10. Info buttons for the bulk actions

**Archive all** and **Auto archive** each get an `InfoPopover` beside the button, reusing the AI Cleanup pattern on the Memory page (`label-more-info` label). Each text says what the button does, that locked skills are skipped, that nothing moves until the preview is confirmed, and that archived skills can be restored from **Archived skills** in the Watched folders section. New keys in en/zh/ar.

### 11. ADR and file size

ADR for the grouped archive layout and bulk archive rules (number taken at apply time; ADR-064 if PR 333 lands ADR-061 to ADR-063 first). `skill-archive.ts` is 474 lines; the group-walking readers and bulk modes go in new modules (`skill-archive-groups.ts`, `skill-grouping.ts`, `skill-archive-bulk-operations.ts`) so no file passes 500 lines. New dialogs get their own components.

## Risks / Trade-offs

- [A bulk move touches many folders at once] → Preview first, per-skill results, one refusal never stops the rest, every entry restorable one by one, locked skills skipped. Moves reuse the tested single-skill `archiveSkill`.
- [Similarity groups can look wrong] → Editable preview (rename, drop a group, which archives its skills flat), **By name** switch, one-skill clusters stay flat.
- [Embedding 232 skills takes time on a cold model] → Embed in batches with the existing timeout; show progress text in the preview; fall back to **By name** on failure.
- [Older OMMS versions do not read group folders] → An older version lists a group folder as one "archived by hand" entry. Restore from that view would fail safely (no `SKILL.md.archived` directly inside). Recorded in the ADR and the docs.
- [Unused changes between preview and confirm] → Server re-checks unused and lock at confirm and skips with `now-used` or `locked`.
- [Blue Not modified chip becomes neutral] → A visible colour change for an existing chip; recorded as a decision so the owner can reverse it.

## Open Questions

None blocking. Recommendations recorded above: Not modified chip goes neutral (decision 7); one-skill groups stay flat (decision 2); similarity threshold tuned during apply (decision 4).
