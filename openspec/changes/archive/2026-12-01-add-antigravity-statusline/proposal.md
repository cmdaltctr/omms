# Proposal

## Why

Antigravity CLI (`agy`) users currently get no visual indicator in the terminal panel showing whether OMMS is connected, whether external-API capture is configured, or whether a newer release is available. Claude Code, OpenCode, and Pi all show a footer status label (`omms: ✔`, `omms: ✔ capture off`, `omms: ✘ web app off`, plus `· <version> available`). Although Antigravity plugins have no UI extension hook, `agy` supports a user-level `statusLine` command in `~/.gemini/antigravity-cli/settings.json` with `"stack_with_default": true`, which renders an extra status row below the built-in status bar.

## What Changes

- Add an `om-memory-system antigravity-statusline` terminal command that checks the local OMMS web app `/api/health` endpoint with a short timeout, reads a cached npm update check, prints one ANSI-coloured status line using the shared glyph table (`src/services/status-glyphs.ts`), and always exits with code `0`.
- Support `NO_COLOR` (plain text without ANSI escapes) and `OMMS_DISABLE_UPDATE_CHECK=1` (skip npm check). Never auto-start the web app or wait on stdin.
- Extend `antigravitySetup` with a `fileChecks` entry for `~/.gemini/antigravity-cli/settings.json` (following the same safe atomic-merge pattern as OpenCode's `cli.json`):
  - When `settings.json` exists and has no `statusLine` key, `setup` merges a `statusLine` object (`type: "command"`, `command` invoking the OMMS launcher with `antigravity-statusline`, `stack_with_default: true`) atomically while keeping all other keys, comments, formatting, symlinks, and permissions.
  - When `settings.json` already has a non-OMMS `statusLine`, `setup` leaves the file unchanged and prints a one-line snippet showing how to include OMMS output from the user's own script; `doctor` reports a warning with that same snippet.
  - When `settings.json` does not exist yet or cannot be parsed as a JSON object, `setup` never creates or repairs it and prints the manual step.
- Generalise the `setup` plan line for `SetupFileCheck` so each host file check supplies its own plan wording instead of hardcoding OpenCode's `"om-memory-system"` line.
- Update `docs/hosts/antigravity-adapter.md` and `docs/features/cli.md` to document the Antigravity CLI status line, `setup` wiring, and the snippet for users who already run a custom `statusLine` script.

## Capabilities

### New Capabilities

_(none)_

### Modified Capabilities

- `antigravity-adapter`: Add the `om-memory-system antigravity-statusline` command requirement (health and capture state mapping, shared glyph parity, ANSI colours with `NO_COLOR` support, cached update check, fast non-blocking exit `0`, never auto-starting the web app).
- `host-setup`: Extend `setup` and `doctor` to manage and check the Antigravity CLI `statusLine` entry in an existing `~/.gemini/antigravity-cli/settings.json` (merge when unset, never overwrite a custom `statusLine`, never create or repair the file, and update the `Setup writes no host data` boundary to permit the Antigravity `settings.json` `statusLine` entry alongside OpenCode's `cli.json`).

## Impact

- `src/adapters/antigravity/`: new `statusline.ts` (and `statusline-command.ts` if split for clarity) plus `fileChecks` in `src/adapters/antigravity/setup.ts`.
- `src/core/host-setup.ts`, `src/cli/setup-command.ts`, `src/cli/doctor-rows.ts`, `src/cli/index.ts`: optional `planLine` (and custom-config state) on `SetupFileCheck`, CLI dispatch and help text for `antigravity-statusline`.
- `src/services/atomic-file.ts` (or shared helper): optionally share atomic JSONC file write logic with `src/adapters/opencode/setup.ts` only if clean and minimal, without breaking module boundaries.
- `tests/`: new unit and integration tests for `antigravity-statusline`, Antigravity `settings.json` merging/symlinks/custom-script preservation, `setup` plan output, and `doctor` rows; update `tests/antigravity-setup.test.ts` where needed.
- `docs/hosts/antigravity-adapter.md` and `docs/features/cli.md`: document the status line and remove the outdated "No status line" limitation.
