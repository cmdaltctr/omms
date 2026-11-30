# Spec Delta

## ADDED Requirements

### Requirement: Web Markdown rendering uses a strict sanitisation allowlist

`renderMarkdown` in `web/src/lib/markdown.ts` SHALL pass explicit `ALLOWED_TAGS` and `ALLOWED_ATTR` lists to `DOMPurify.sanitize`, forbidding `<style>`, inline `style`, `<form>`, `<input>`, `<button>`, `<dialog>`, external media beacons (`<img>`, `<audio>`, `<video>`), and `data-*` attributes prior to citation linking.

#### Scenario: Memory contains style injection or spoofed citation button

- **WHEN** rendered Markdown contains `<style>body{display:none}</style>`, `<img src="https://evil.example/x">`, or `<button data-cite="S1">`
- **THEN** `renderMarkdown` SHALL strip those elements and attributes completely

### Requirement: Web UI prevents stale polling, silent delete failures, and cross-space staleness

`App.tsx` SHALL read view and search state without stale mount-closure values; `bulkDelete()` SHALL inspect API outcomes and surface errors; `fetchAPI` SHALL clear timers in `finally`, compose caller signals, and check `response.ok`; space switches SHALL reset filters, selection, migration flags, and keyed views; async hooks SHALL use latest-request cancellation gates; and `ProfileView` shall render top-level card components and refresh without triggering confidence-decay mutations.

#### Scenario: Bulk delete fails or user switches spaces

- **WHEN** `POST /api/memories/bulk-delete` fails, or the user switches spaces while a filter or profile view is open
- **THEN** `bulkDelete()` SHALL show an error toast without clearing selection, and switching spaces SHALL clear stale keywords, selections, and Space A profile/cleanup state

### Requirement: Web Settings shares a single snapshot across cards

`/settings` and `/memory/shared` SHALL share one cached snapshot store (or mount only active card data) so opening Settings does not fan out 14 duplicate `GET /api/settings` requests, `use-record-past` SHALL stop polling if a job vanishes, `pageModelTests` SHALL clear on settings saves, and `i18n` interpolation SHALL escape `$` sequences and translate before concatenation.

#### Scenario: Opening Settings page

- **WHEN** the user opens `/settings`
- **THEN** mounted cards SHALL share one snapshot fetch rather than firing 14 redundant `GET /api/settings` requests

### Requirement: Single memory deletion protects memorisations and sequences prompt cleanup under scope locking

`DELETE /api/memories/:id` (`handleDeleteMemory` in `src/services/api/memory-write.ts`) SHALL reject requests targeting a memorisation ID with `MEMORISATION_EDIT_REFUSAL`, wrap shard row deletion and shard count decrement in `withMemoryScopeWriteLock` checking the boolean result of `deleteMemoryRow`, and delete linked user prompts only after memory deletion succeeds.

#### Scenario: Deleting a memorisation ID through the memories endpoint

- **WHEN** a client sends `DELETE /api/memories/:id` for a row whose type is `"memorisation"`
- **THEN** the endpoint SHALL return `{ success: false, error: MEMORISATION_EDIT_REFUSAL }` without deleting the memorisation or modifying shard counts or linked prompts
