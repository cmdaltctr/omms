# Design

## Context

See `proposal.md` for motivation and `specs/import-directory-maps/spec.md` for normative requirements.

Today, directory-map suggestions are computed once during `GET /api/settings/import-maps` in `src/importer/map-suggestions.ts` (466 lines, near the 500-line ceiling). Clicking **Smart resolve directories** in `web/src/lib/components/memory/DirectoryMapsSection.tsx` (489 lines, also near the ceiling) only runs `reviewDirectoryMaps()` in the browser and opens `DirectoryMapReviewDialog.tsx`, where rows without suggestions appear in a read-only **No target** list. Meanwhile `DirectoryMapHost.tsx`, the Saved maps groups, and `DirectoryMapIgnoredList.tsx` render every item vertically instead of using the existing `web/src/lib/components/paged-list/` component (`DEFAULT_PER_PAGE = 5`).

Key repository constraints:

- `src/config.ts` is at its file-size ceiling baseline (903 lines) and must not grow (`tests/file-size-ceiling.test.ts`).
- `src/importer/` must not import `src/adapters/*`, and new modules in `src/core/` or `src/services/` must not import `CONFIG` (`tests/modularity-ratchets.test.ts`).
- Page load (`GET /api/settings/import-maps`) must stay read-only and make no network calls.
- Conversation transcripts and prompts must never be sent to directory-map matching or logged.

## Goals / Non-Goals

**Goals:**

- Page all three directory-map lists (per-host unresolved rows, Saved maps target groups, Ignored directories) with `PagedList` at 5 items per page while preserving drafts, pending removals, and whole-list summary counts.
- Improve deterministic local resolution with saved-map prefix inheritance and bounded depth-2 scanning under known project parents.
- Add an opt-in, toggleable AI-assisted fallback (`smartResolveAiFallback`, default `false`) that runs only on demand when Smart resolve is triggered, sends paths and known project metadata only, and validates every proposed target on disk.
- Make **No target** inside the Smart resolve dialog fully interactive with worktree family grouping, known-project selection, custom path input, per-row/family Ignore, and **Ignore remaining**, all saved through the existing single atomic `PATCH /api/settings` write.
- Keep all modified and new TypeScript files at or under 500 lines.

**Non-Goals:**

- Reading conversation transcripts, prompts, or memory content to guess project folders.
- Automatically saving maps or ignores without explicit confirmation in the dialog.
- Importing sessions or modifying host history databases during Smart resolve.
- Changing how `importPathMaps` or `importIgnoredDirectories` are evaluated during import runs.

## Decisions

### 1. Keep `GET /api/settings/import-maps` local and add an on-demand `POST /api/settings/import-maps/smart-resolve`

**Choice:** Page load continues to run only fast local rules and returns the existing view shape plus `knownProjects: string[]` (sorted unique existing project paths). AI-assisted fallback runs only via `POST /api/settings/import-maps/smart-resolve` when the user clicks **Smart resolve directories** and `smartResolveAiFallback` is `true` and at least one mappable row remains unmatched.

**Rationale:** Preserves the zero-network guarantee on page load, avoids spending tokens when the user only views the page, and ensures a slow or unconfigured model never delays rendering the Memory page.

**Alternative considered:** Running AI matching inside `GET /api/settings/import-maps`. Rejected because every settings refresh would trigger external LLM calls and violate the read-only, no-network page-load spec.

### 2. Modular split for local rules and AI fallback

**Choice:** Keep `src/importer/map-suggestions.ts` orchestration concise and add two focused modules:

- `src/importer/map-suggestion-rules.ts`: saved-map `from -> to` prefix inheritance (Rule 4) and bounded depth-2 directory discovery under `searchRoots` (capped at 200 directories per root, skipping `.git` and `node_modules`).
- `src/importer/map-suggestion-ai.ts`: metadata-only prompt builder, structured tool call via `callTool` from `src/services/chat/chat-runtime.ts` (with an injectable caller for tests and config passed explicitly), and strict post-validation verifying every proposed map target exists on disk (`isDirectory` + `projectRoot`).

**Rationale:** Avoids breaching the 500-line ceiling on `map-suggestions.ts`, keeps pure rule logic easy to unit test, and follows OMMS's existing `callTool` pattern without introducing a `CONFIG` import.

### 3. Safe worktree prefix matching and grouping

**Choice:** Two mechanisms share hyphen-delimited prefix rules:

- **Saved-map sibling inheritance (server):** Given saved `importPathMaps` whose `to` exists on disk, a missing directory in the same parent folder inherits `map.to` (confidence `name`) when either (a) `basename(map.from)` is a leading hyphen-delimited prefix of `basename(missing)`, or (b) `basename(missing)` and `basename(map.from)` share a common hyphen-delimited prefix of at least 2 segments (or 1 segment followed by a known worktree marker such as `feat-`, `fix-`, `deps-`, `exp`, `v\d+-`, `worker`), and every matching saved map points to the same existing target.
- **Unresolved family grouping (client pure helper in `web/src/lib/directory-maps.ts`):** Unmatched rows in **No target** (excluding `NO_DIRECTORY`) that live in the same parent folder and share a qualifying prefix group into one family card (e.g. `llamaindex-rag-mcp-* · 10 directories · 45 sessions`).

**Rationale:** Prevents false merges of unrelated folders that happen to share one short word (such as `my-blog` and `my-notes`) while collapsing real worktree bursts like `llamaindex-rag-mcp-*` into a single decision.

**Alternative considered:** Longest common substring across any two directory names. Rejected because arbitrary character prefixes produce confusing false groups.

### 4. Opt-in global setting `smartResolveAiFallback` without growing `src/config.ts`

**Choice:** Add global-only boolean `smartResolveAiFallback` (default `false`) to `PAGE_KEYS` (`src/services/settings-editable-keys.ts`), `settings-snapshot.ts`, `config-writer.ts`, and `config.ts`. To respect `src/config.ts`'s 903-line ceiling baseline, keep the new field compact and trim redundant blank/comment lines or delegate parsing cleanly so `src/config.ts` stays at or below 903 lines. Render a clear toggle beside **Smart resolve directories** so the user can turn AI fallback on or off right where they use it.

**Rationale:** Sending local paths and git remote URLs to an external API should be explicit and reversible. Placing the toggle directly in the Directory maps UI makes it discoverable without hunting through another page.

### 5. Interactive **No target** state inside `DirectoryMapReviewDialog`

**Choice:** Extend `DirectoryMapReviewDialog` state with `unresolvedActions: Record<string, { kind: "map"; target: string } | { kind: "ignore" }>` alongside existing `ticked` checkboxes, and extract the **No target** UI into `web/src/lib/components/settings/DirectoryMapReviewUnresolved.tsx`. Family controls update all member keys at once; expanding a family edits an individual member key. **Ignore remaining** marks only mappable keys that have no action yet. On Confirm, `confirmedEdits()` merges ticked proposals and interactive unresolved actions into one `importPathMaps` / `importIgnoredDirectories` payload.

**Rationale:** Nothing is saved until Confirm, Cancel/Escape still discards everything cleanly, and the existing conflict/retry/refresh logic in `DirectoryMapsSection.tsx` works unchanged.

### 6. `PagedList` integration and component split

**Choice:**

- Extract Saved maps from `DirectoryMapsSection.tsx` into `web/src/lib/components/memory/DirectoryMapSavedList.tsx` using `usePagedList` + `PagedList` (`storageKey: "omms-list-saved-maps"`, default 5, sort by map count desc or target path asc).
- Update `DirectoryMapIgnoredList.tsx` to use `usePagedList` + `PagedList` (`storageKey: "omms-list-ignored-dirs"`, default 5, sort by path asc).
- Update `DirectoryMapHost.tsx` to use `usePagedList` + `PagedList` (`storageKey: \`omms-list-unresolved-${host}\``, default 5, sort by session count desc or path asc). Summary counts, Smart resolve, and Ignore all continue operating on the full host row array, not just the visible page.

**Rationale:** Reuses the exact 5-per-page control pattern already established across skills, spaces, and memorisation while pulling `DirectoryMapsSection.tsx` comfortably below 500 lines.

## Risks / Trade-offs

- [AI model hallucinates a non-existent or wrong path] → Server checks `isDirectory(target)` and resolves worktrees before returning proposals, discarding missing paths; every AI proposal starts unticked with `guess` confidence and a short reason so the user must explicitly approve it.
- [AI fallback latency or network failure when clicking Smart resolve] → Open the dialog cleanly with a loading indicator or non-blocking fallback notice, enforce a short timeout (e.g. 20s), and always fall back to local rules + interactive controls.
- [Depth-2 scanning under a huge parent directory slows `GET /api/settings/import-maps`] → Cap scanned subdirectories per search root, skip `.git`/`node_modules`/hidden folders, and cache per request.
- [File-size ceiling or modularity ratchet regressions] → Split new logic into dedicated modules and verify with `tests/file-size-ceiling.test.ts`, `tests/modularity-ratchets.test.ts`, and `bun run ci:local`.
- [Existing tests assert all rows visible on initial render when >5 rows] → Review `tests/web-directory-maps.test.ts` and update paging assertions where fixtures exceed 5 items without weakening existing behaviour checks.
