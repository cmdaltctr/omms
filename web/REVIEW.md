# Web UI Review Guidelines

High-signal correctness and data-integrity rules for `web/`. Complements root `REVIEW.md` and focuses automated reviews on real bugs rather than UI polish.

## State Mutations, Confirmation & Data Safety (Severe)

- **Confirmation before mutation:** State-changing actions must open a confirm dialog (`SpaceConfirmDialog` or `useSettingsConfirm`) before sending requests. Cancel must send nothing, restore saved state on change-saving controls, and preserve typed drafts.
- **Irreversible deletes:** Destructive actions require typing the exact item name, with the confirm button disabled until it matches.
- **Failure handling:** On server failure, display the server reason and keep previous state intact. Never silently discard user input or show false success.
- **No polling for tree state:** Reload sidebar tree data via store announcements (`spaces-store.ts` / `useSpaceTree`), not interval polling.

## Space Transfer, Export & Import Invariants (Severe)

- **Transfer:** Apply stays disabled until a preview reports rows to copy; changing any filter clears the preview and re-disables Apply. Move confirms counts before running; `transfer-busy` reports in words without discarding the preview.
- **Export:** Read raw bytes via `response.blob()` and metadata from `x-omms-export-info` (do not wrap in `fetchAPI`; branch on `content-type` for empty JSON replies). Keep the profile opt-in checkbox unticked by default.
- **Import:** Keep submit disabled until a file is chosen; parse JSON client-side and POST JSON. Compose embedding-mismatch warnings from structured `embedding` fields so they are localised; never print a raw English `warning` string.
- **Links:** Confirm both link and unlink; Default space never owns links.

## Hard Ceilings & Broken Localisation (Moderate)

- **File size ceiling:** Keep `.ts` and `.tsx` files in `web/src/` at 500 lines or fewer. Translation tables in `web/src/lib/i18n/` are exempt. `AppSidebar.tsx` is over the ceiling and must not grow.
- **Three-language parity:** Every user-visible string must use `t(...)` and exist in `en`, `zh`, and `ar` with real Arabic (checked by `tests/web-translations-parity.test.ts`). Do not copy raw English into `ar` or `zh`.

## Ignore During Review

- Missing tooltips, `aria-describedby` wrappers, or `sr-only` explanations on disabled buttons and controls
- Theme token, colour class, `cursor-pointer`, shared UI primitive, or component reuse style suggestions (covered by manual design review and `omms-design`)
- Minor RTL spacing or `<bdi>` polish unless layout or user text is visibly broken
