# Web UI Review Guidelines

Scoped review rules for `web/`. Complements root `REVIEW.md` and distils `web/AGENTS.md` plus `.agents/skills/omms-design/SKILL.md`.

## Styling & Shared Primitives (Moderate)

- **Semantic theme tokens only:** Use CSS variables from `web/src/app.css` via Tailwind semantic classes (`bg-card`, `border-border`, `text-muted-foreground`). Reject hardcoded hex colours.
- **Shared controls:** Use components in `web/src/lib/components/ui/`. Reject raw `<button>`, `<select>`, `<input>`, or `<label>` elements. Any unavoidable raw `<button>` must include `cursor-pointer`.
- **Reuse existing patterns:** Reuse `ProfileTree` / `useSavedOpen` for sidebar trees, `AvatarEditorDialog` for avatar/space editing, `SpaceActionButton` for secondary card actions, and `SpaceCard` / `HostCard` / `list-row.ts` layouts rather than duplicating them.
- **No polling for tree state:** Reload sidebar tree data via store announcements (`spaces-store.ts` / `useSpaceTree`), not interval polling.
- **File size ceiling:** Keep `.ts` and `.tsx` files in `web/src/` at 500 lines or fewer. Translation tables in `web/src/lib/i18n/` are exempt. `AppSidebar.tsx` is over the ceiling and must not grow.

## State Mutations, Confirmation & Feedback (Severe/Moderate)

- **Confirmation before mutation:** State-changing actions must open a confirm dialog (`SpaceConfirmDialog` or `useSettingsConfirm`) before sending requests. Cancel must send nothing, restore saved state on change-saving controls, and preserve typed drafts.
- **Irreversible deletes:** Destructive actions require typing the exact item name, with the confirm button disabled until it matches.
- **Immediate and completion feedback:** Every request-triggering action must show an immediate busy state (`role="status"` with a spinning `Loader`) and report final counts or errors. On server failure, display the server reason and keep previous state intact.
- **Disabled control accessibility:** Blocked actions must remain visible and disabled inside `<span tabIndex={0}>` wrapped in a `Tooltip`, with an `sr-only` reason linked via `aria-describedby`. Never render a bare greyed-out button with no explanation, and never rely on colour alone for status.

## Space Transfer, Export & Import Invariants (Severe)

- **Transfer:** Apply stays disabled until a preview reports rows to copy; changing any filter clears the preview and re-disables Apply. Move confirms counts before running; `transfer-busy` reports in words without discarding the preview.
- **Export:** Read raw bytes via `response.blob()` and metadata from `x-omms-export-info` (do not wrap in `fetchAPI`; branch on `content-type` for empty JSON replies). Keep the profile opt-in checkbox unticked by default.
- **Import:** Keep submit disabled until a file is chosen; parse JSON client-side and POST JSON. Compose embedding-mismatch warnings from structured `embedding` fields so they are localised; never print a raw English `warning` string.
- **Links:** Confirm both link and unlink; Default space never owns links.

## Localisation & RTL (Moderate)

- **Three-language parity:** Every visible string must use `t(...)` and exist in `en`, `zh`, and `ar` with real Arabic (checked by `tests/web-translations-parity.test.ts`). Use British English in `en`.
- **RTL safety:** Use logical Tailwind classes (`start-`, `end-`, `ms-`, `me-`) instead of `left-`/`right-`/`ml-`/`mr-` so Arabic mirrors cleanly. Wrap user-supplied names in `<bdi>`.
