# Tasks

## 1. Antigravity status-line command

- [x] 1.1 Implement `src/adapters/antigravity/statusline.ts` with pure health-probe, cached npm update lookup (`~/.omms/antigravity-statusline-update.json`, 6-hour success TTL, 10-minute failure TTL), shared `ommsStatusLabel` formatting, ANSI colour output (`NO_COLOR` support), and `runAntigravityStatuslineCommand` (stdout isolation, never auto-starting the web app, always exiting `0`). Verify with unit tests in `tests/antigravity-statusline.test.ts` covering `connected`, `capture off`, `401` Basic Auth, `web app off`, `webServerEnabled: false`, `NO_COLOR`, fresh/stale/offline update cache, `OMMS_DISABLE_UPDATE_CHECK=1`, and first-run missing config (`bash scripts/run-tests-isolated.sh tests/antigravity-statusline.test.ts`).
- [x] 1.2 Wire `antigravity-statusline` in `src/cli/index.ts` (stdout redirection to stderr, `process.exit(0)`, and CLI help text) and document the command in `docs/features/cli.md`. Verify by building (`bun run build`) and running a CLI integration test in `tests/antigravity-statusline.test.ts` that spawns `dist/cli/index.js antigravity-statusline` against a local test HTTP server and a closed port (`bash scripts/run-tests-isolated.sh tests/antigravity-statusline.test.ts`).

## 2. Host setup and doctor wiring for `settings.json`

- [x] 2.1 Extend `SetupFileCheck` in `src/core/host-setup.ts` with `"custom"` state and optional `planLine?: string`; update `src/cli/setup-command.ts` to render `file.planLine` for `"add"` checks and print notes for `"custom"` alongside `"missing"`/`"broken"`, and confirm `src/cli/doctor-rows.ts` emits a `warn` row for `"custom"`. Extract the shared symlink-preserving atomic JSONC write helper if helpful without breaking module boundaries. Verify with `bash scripts/run-tests-isolated.sh tests/cli-setup.test.ts tests/cli-doctor.test.ts tests/opencode-setup.test.ts`.
- [x] 2.2 Implement `settings.json` `statusLine` detection and atomic JSONC merging (`type: "command"`, `command` invoking `~/.omms/bin/omms-launch.mjs antigravity-statusline`, `stack_with_default: true`) in `src/adapters/antigravity/setup.ts` (`fileChecks`). Ensure existing OMMS entries read `"present"`, custom user `statusLine` entries read `"custom"` with the one-line inclusion snippet, missing files read `"missing"` without creating anything, and malformed files/values read `"broken"` without editing. Verify with unit and integration tests in `tests/antigravity-setup.test.ts` covering all five states, symlink preservation, concurrent-edit re-read, permission preservation, `setup` idempotency, and `doctor` rows (`bash scripts/run-tests-isolated.sh tests/antigravity-setup.test.ts`).
- [x] 2.3 Update `docs/hosts/antigravity-adapter.md` to document the Antigravity CLI status line, how `setup` configures `settings.json`, the one-line snippet for custom `statusLine` scripts, and remove the outdated "No status line" limitation. Verify formatting with `bun run format:check`.

## 3. End-to-end verification

- [x] 3.1 Verify all boundary, glyph-parity, file-size, and full CI gates pass in the worktree (`bun run ci:local`) and confirm `tests/module-boundaries.test.ts`, `tests/modularity-ratchets.test.ts`, `tests/file-size-ceiling.test.ts`, and `tests/status-glyph-parity.test.ts` pass with no new baseline exemptions.
- [x] 3.2 Run a live check in a scratch `HOME` against the built launcher (`node <scratch>/.omms/bin/omms-launch.mjs antigravity-statusline`) with and without the web app running and with `NO_COLOR=1`, confirming instant output and exit code `0`.

## Workflow follow-up

- Run `openspec-verify-change` before reporting implementation complete.
- Archive `add-antigravity-statusline` with `openspec-archive-change` once verified and before opening the pull request.
