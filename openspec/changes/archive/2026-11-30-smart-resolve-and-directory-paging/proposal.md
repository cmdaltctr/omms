# Proposal

## Why

Orphaned project directories currently render as one unbounded vertical list per host (and in Saved maps and Ignored directories), making long lists hard to scan. Clicking **Smart resolve directories** runs no deeper matching beyond page-load heuristics and leaves every unmatched directory in a read-only **No target** list where the user can take no action.

## What Changes

- Apply the shared 5-per-page `PagedList` toolbar and footer (page size selector, custom size, sort, and page controls) to each host's unresolved directories list, the **Saved maps** groups list, and the **Ignored directories** list.
- Strengthen local directory-map matching rules:
  - Reuse saved `importPathMaps` `from -> to` prefixes so sibling deleted worktrees inherit an existing map for the same missing repository.
  - Scan deeper under known project parent directories (bounded depth, read-only) so repositories moved into nested folders are still found.
  - Group unmatched sibling worktree directories by shared repository prefix (for example `repo-*`) so related orphans appear together instead of as isolated rows.
- Add an optional AI-assisted fallback for rows that local rules still cannot match:
  - Controlled by a global boolean setting (`smartResolveAiFallback`, default `false` or toggleable from the Memory/Directory maps UI and Settings config) so the user can enable or disable it explicitly.
  - Runs only on demand from Smart resolve, sends directory paths and candidate project metadata (paths and git remotes) only, and never sends conversation content.
  - Returns proposed maps with **guess** confidence (starting unticked) or ignore proposals with a short reason, and validates that every AI-proposed map target is an existing directory.
- Make the **No target** section inside the Smart resolve dialog interactive instead of read-only:
  - Display sibling worktree families as grouped entries so choosing one target or ignoring the group resolves all matching directories at once, while still allowing individual overrides.
  - Provide a known-project picker alongside a custom path input for every unresolved row or family.
  - Allow marking any unresolved row or family to ignore directly in the dialog, plus an **Ignore remaining** action for rows still left without a target.
  - Confirm saves every resolved map and ignored directory in the same single global settings write; leaving a row untouched keeps it unmapped.

## Capabilities

### New Capabilities

<!-- None. All changes extend the existing `import-directory-maps` capability. -->

### Modified Capabilities

- `import-directory-maps`: Add 5-per-page `PagedList` pagination to unresolved directories, Saved maps, and Ignored directories; strengthen local suggestion rules with saved-map prefix reuse and nested local project discovery; add an opt-in/toggleable AI-assisted Smart resolve fallback using paths and project metadata only; and replace the read-only **No target** list in the Smart resolve dialog with grouped sibling worktrees, known-project selection, custom target input, and direct ignore controls.

## Impact

- **Backend**: `src/importer/map-suggestions.ts` plus new modular helpers for prefix/nested rules, worktree family grouping, and AI-assisted fallback (`src/importer/map-suggestion-rules.ts`, `src/importer/map-suggestion-ai.ts`); `src/config.ts`, `src/services/settings-editable-keys.ts`, `src/services/settings-snapshot.ts`, `src/config-writer.ts`; new web route `POST /api/settings/import-maps/smart-resolve` and extended `GET /api/settings/import-maps` payload (exposing `knownProjects`) in `src/services/web-server/settings-api.ts`.
- **Frontend**: `web/src/lib/directory-maps.ts`, `web/src/lib/components/settings/DirectoryMapHost.tsx`, `web/src/lib/components/settings/DirectoryMapReviewDialog.tsx`, `web/src/lib/components/memory/DirectoryMapsSection.tsx`, `web/src/lib/components/memory/DirectoryMapIgnoredList.tsx`, new split components (`DirectoryMapSavedList.tsx`, `DirectoryMapReviewUnresolved.tsx`) to stay under the 500-line file ceiling, and translation entries in `web/src/lib/i18n/settings.ts`.
- **Docs & Tests**: Update `docs/web-ui/web-ui-memory.md`, `docs/web-ui/web-ui-settings.md`, and `docs/start/configuration.md`; add unit and web tests covering paging, saved-map prefix reuse, nested moves, worktree grouping, AI fallback toggle and metadata-only payload, and interactive dialog resolution.
