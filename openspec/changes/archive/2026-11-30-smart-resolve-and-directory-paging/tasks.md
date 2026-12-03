# Tasks

## 1. Local suggestion rules and known-project discovery

- [x] 1.1 Create `src/importer/map-suggestion-rules.ts` with saved-map `from -> to` sibling prefix inheritance and bounded depth-2 directory scanning under known project parents; wire it into `src/importer/map-suggestions.ts` and expose sorted unique `knownProjects: string[]` from `directoryMapsView`; verify with new unit tests in `tests/map-suggestions.test.ts` (saved-map sibling inheritance, ambiguous saved-map targets, nested depth-2 move, and no-write invariant) via `bash scripts/run-tests-isolated.sh tests/map-suggestions.test.ts`.
- [x] 1.2 Document the strengthened local matching rules in `docs/web-ui/web-ui-memory.md` and verify the wording matches the implemented rule order.

## 2. Opt-in AI fallback setting and endpoint

- [x] 2.1 Add global boolean config key `smartResolveAiFallback` (default `false`) across `src/config.ts` (keeping line count at or below its 903-line baseline), `src/config-template.ts`, `src/config-writer.ts`, `src/services/settings-editable-keys.ts`, and `src/services/settings-snapshot.ts`; verify with config/settings unit tests and `bash scripts/run-tests-isolated.sh tests/file-size-ceiling.test.ts`.
- [x] 2.2 Create `src/importer/map-suggestion-ai.ts` that builds a metadata-only prompt (missing directory paths and existing known project paths/remotes, never conversation content), invokes the external memory model through `callTool` with an injectable caller, discards non-existent map targets on disk, and returns unticked `guess` maps or AI ignore proposals with short reasons; verify with focused unit tests in `tests/map-suggestion-ai.test.ts` via `bash scripts/run-tests-isolated.sh tests/map-suggestion-ai.test.ts`.
- [x] 2.3 Add `POST /api/settings/import-maps/smart-resolve` in `src/services/web-server/settings-api.ts` (guarded by `readCappedJsonObject`, `isMemoryHost`, and settings auth), returning disabled/unconfigured/error states safely without blocking the dialog; verify with route tests covering disabled, unconfigured, valid AI proposals, discarded missing targets, and model failure.
- [x] 2.4 Document `smartResolveAiFallback` and AI-assisted Smart resolve in `docs/start/configuration.md`, `docs/web-ui/web-ui-memory.md`, and `docs/web-ui/web-ui-settings.md`, verifying default values match `src/config.ts`.

## 3. Shared 5-per-page `PagedList` for directory map lists

- [x] 3.1 Extract Saved maps from `web/src/lib/components/memory/DirectoryMapsSection.tsx` into `web/src/lib/components/memory/DirectoryMapSavedList.tsx` using `usePagedList` and `PagedList` (`DEFAULT_PER_PAGE = 5`, sort by map count or target path), preserving pending removals across pages; verify with component tests in `tests/web-directory-maps.test.ts`.
- [x] 3.2 Update `web/src/lib/components/memory/DirectoryMapIgnoredList.tsx` and `web/src/lib/components/settings/DirectoryMapHost.tsx` to use `usePagedList` and `PagedList` (`DEFAULT_PER_PAGE = 5`), keeping whole-host summary counts, unsaved target drafts, Smart resolve, and Ignore all operating on all rows; verify with tests in `tests/web-directory-maps.test.ts` via `bash scripts/run-tests-isolated.sh tests/web-directory-maps.test.ts`.
- [x] 3.3 Update `docs/web-ui/web-ui-memory.md` and translation strings in `web/src/lib/i18n/settings.ts` (English, Chinese, Arabic) for the paged directory map controls and verify `bun run check` passes.

## 4. Worktree family grouping and interactive Smart resolve dialog

- [x] 4.1 Add pure worktree-family grouping (`groupUnresolvedFamilies`) and extended confirmation merging (`confirmedEdits` supporting interactive unresolved map/ignore actions and AI guess/ignore unticked defaults) in `web/src/lib/directory-maps.ts`; verify with pure unit tests in `tests/web-directory-maps.test.ts`.
- [x] 4.2 Create `web/src/lib/components/settings/DirectoryMapReviewUnresolved.tsx` rendering grouped sibling worktree families and standalone unmatched rows with known-project `<select>`, custom path `<Input>`, per-family/per-row Ignore toggle, expandable per-member overrides, and **Ignore remaining** (leaving **No directory recorded** non-actionable); wire it into `DirectoryMapReviewDialog.tsx` and `DirectoryMapsSection.tsx` along with the `smartResolveAiFallback` toggle and on-demand AI fallback call; verify with interaction tests in `tests/web-directory-maps.test.ts` covering family mapping, member override, known-project selection, Ignore remaining, AI toggle, AI unticked defaults, model failure notice, and Cancel/Escape safety.
- [x] 4.3 Add translation strings in `web/src/lib/i18n/settings.ts` and update `docs/web-ui/web-ui-memory.md` for worktree family grouping, interactive **No target** resolution, and **Ignore remaining**.

## 5. Integration verification

- [x] 5.1 Run `bun install --frozen-lockfile`, `(cd web && bun install --frozen-lockfile)`, and `bun run ci:local` in the feature worktree and verify all format, lint, typecheck, build, boundary, file-size ceiling, and isolated test suites pass with zero failures.
- [x] 5.2 Visually verify the paged unresolved list, Saved maps, Ignored directories, AI fallback toggle, and interactive Smart resolve dialog in the browser (desktop and narrow viewport) and confirm zero console errors.

## Workflow follow-up

- Run `openspec verify` against `smart-resolve-and-directory-paging` before archiving.
- Archive the change into `openspec/changes/archive/` and sync specs into `openspec/specs/import-directory-maps/spec.md` before opening the pull request.
