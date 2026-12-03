# Tasks

## 1. Confirm Antigravity facts

- [x] 1.1 Install a scratch plugin with a `SessionStart`, `PreInvocation` and `Stop` hook that writes stdin to a file in the scratchpad. Run one `agy` conversation with two tool calls. Record the real payloads (field names, `lastUserInput`, `invocationNum`, `fullyIdle`, `transcriptPath`) and the `agy` version in `docs/hosts/antigravity-adapter.md` draft notes. Verify: the notes hold one payload per event.
- [x] 1.2 Repeat 1.1 in the Antigravity App. Record whether it writes `transcript.jsonl` and whether plugin hooks run there. Verify: the notes answer both questions; update design.md Risks if the answer differs. Outcome: out of scope. The user needs the `agy` CLI only. App and IDE hooks are not tested; design.md Open Questions records it.
- [x] 1.3 Save a scrubbed CLI transcript as `tests/fixtures/antigravity/transcript_full.jsonl` (user text, a reply, two tool calls, a `GENERIC` output, a `SYSTEM_MESSAGE`, a `CHECKPOINT`, one bad line). Verify: `grep -E "aizat|/Users/|@" ` on the fixture finds nothing.

## 2. Host registry

- [x] 2.1 Add `antigravity` to `HOSTS` and a `HOST_INFO` entry (label `Antigravity`, article `An`, command name `antigravity`, `sessionModel: false`, `sessionCommands: false`, `backfillModelKey: null`, `--root` usage line). Add it to `tests/host-registry.test.ts`. Verify: that test passes and `bun run typecheck` lists only the tables still missing the key.
- [x] 2.2 Add the `LIVE_MODELS.antigravity` entry (external API only) in `src/services/ai/live-model-choice.ts`, with a test case beside the Claude Code one. Verify: `bash scripts/run-tests-isolated.sh tests/live-model-choice.test.ts` passes.
- [x] 2.3 Add `import-antigravity-history` to the help text and the "Expected ..." message in `src/cli/index.ts`. Verify: `node dist/cli/index.js --help` after build shows the line.

## 3. Shared hook base

- [x] 3.1 Move the host-neutral parts of `src/adapters/claude-code/hook-client.ts` (stdin reader, web app start on demand, token read, context cut, retrieval tag) into `src/core/hook-client-base.ts` with no behaviour change. Verify: the existing Claude hook tests and `bash scripts/test-claude-mod.sh` pass unchanged.
- [x] 3.2 Move the shared request checks and capture queue out of `src/importer/claude-hook-api.ts` into a host-neutral module. Verify: the Claude hook API tests pass unchanged and `tests/host-branch-boundary.test.ts` passes.

## 4. Antigravity reader and history import

- [x] 4.1 Write failing tests for `src/importer/antigravity-conversation.ts` against the fixture: one unit per user turn, `<USER_REQUEST>` removed, tool output, system messages, checkpoints and thinking left out, bad line counted. Verify: tests fail before the reader exists.
- [x] 4.2 Implement the reader and `src/importer/antigravity-reader.ts` (list `antigravity*/brain/*` under the root, skip and count conversations with no transcript). Verify: 4.1 tests pass.
- [x] 4.3 Implement the project folder lookup: hook record in `import-ledger.db`, then `history.jsonl`, then sessions that need a folder. Add the new table to the store handle checks if a new `.db` file appears. Verify: tests for all three cases pass; `tests/store-handle-coverage.test.ts` passes.
- [x] 4.4 Implement `src/importer/antigravity-import.ts` and the `HOST_IMPORTERS.antigravity` entry (default root `~/.gemini`, picker, session listing, import run, reader check, Settings model list `null`). Verify: an import test reruns with no model calls the second time and skips a step id that live capture saved.
- [x] 4.5 Add Antigravity health rows to `src/importer/settings-health.ts` if the registry does not cover them. Verify: settings health test shows Antigravity rows.
- [x] 4.6 Write `docs/import/antigravity-history-import.md` (quick start, command reference, automatic import, web import, folder lookup, skipped entries, format changes) and add it to `docs/README.md`. Verify: Prettier passes on the file.

## 5. Antigravity hook client and web routes

- [x] 5.1 Write failing tests for `src/adapters/antigravity/hook-client.ts`: every event exits 0 and prints one JSON object; `PreInvocation` with web app down prints `{}`; `Stop` with `fullyIdle` false sends nothing. Verify: tests fail before the client exists.
- [x] 5.2 Implement the hook client and the `antigravity-hook <event>` command (loaded by dynamic import from `src/cli/index.ts`). Logs go to stderr. Verify: 5.1 tests pass; `tests/module-boundaries.test.ts` passes with the new folder.
- [x] 5.3 Add `/api/antigravity/retrieve`: search only when `lastUserInput` changes for a conversation (bounded map of 500), one `systemMessage` step, opening section on the first turn, `<private>` removed, one-time "capture needs the external API" line. Verify: route tests cover a match, a tool loop in the same turn, no match, opening context on first and second turn, and the setup line shown once.
- [x] 5.4 Add `/api/antigravity/capture`: path rule for the three app data folders with symlinks resolved, conversation id match, read steps after the last captured step, capture with host `antigravity` and source type `live-capture`, retry queue on retryable failure, profile learning record, workspace record for the importer. Verify: route tests cover `/etc/passwd` (400), id mismatch (400), a CLI path (accepted), a repeat `Stop` (nothing saved), a model timeout (queued), and private text not stored.
- [x] 5.5 Check that both routes reject a request without the API token. Verify: route test gets the existing unauthorised response and the transcript is not read.

## 6. Antigravity plugin

- [x] 6.1 Add `.antigravity-plugin/plugin.json` (name `omms`, display name, description, version; skills found in `skills/`) and a root `hooks.json` with `SessionStart` (20 s), `PreInvocation` (10 s) and `Stop` (60 s) hooks that run `node bin/omms-launch.mjs --at-least-own-version antigravity-hook <event>`. Verify: `agy plugin validate --json .` reports no errors and warnings only for `AGENTS.md` and `hooks/hooks.json`.
- [x] 6.2 Add the manifest to release-please's extra files so it gets the version, and to `package.json` `files` and `scripts/verify-package.mjs` if the npm package must carry it. Verify: `bun run build && bun run check:package` passes.
- [x] 6.3 Add an Antigravity section to `skills/omms-memory/SKILL.md`: no `memory` tool, run `om-memory-system memory` with the command tool from the workspace folder. Verify: the skill reads correctly in a live `agy` session (task 8.2).
- [x] 6.4 Add the filtered `agy plugin validate --json` check to `ci:local` when `agy` is installed, and to CI when it is on the runner, per `docs/development/ci.md`. Verify: `bun run ci:local` runs the step.

## 7. Setup, doctor and web app

- [x] 7.1 Add `src/adapters/antigravity/setup.ts` and list it in `HOST_SETUPS`: find `agy`, read `agy plugin list --json`, plan and run `agy plugin install https://github.com/cmdaltctr/omms/tree/stable`, next step "start a new Antigravity conversation" with the external API note, minimum version 1.3.2 in `doctor`, first-run notice printed by `setup` only. Verify: setup and doctor tests with a scratch home cover found, absent, already set up and old version.
- [x] 7.2 Add `antigravity` to the 9 per-host records under `web/src/lib/` named by the compiler, a stand-in avatar mark (not Google's logo), and Chinese and Arabic strings. Verify: `bun run check` passes; web tests pass.
- [x] 7.3 Update any web component that lists hosts by hand, the five-card layout, the Memory injection host note, and the dismissible first-run notice in `/memory/antigravity`. Verify: browser check at 1280 px and 390 px shows five cards with no horizontal scroll; the host view opens and survives a reload.
- [x] 7.4 Write `docs/hosts/antigravity-adapter.md` (install, hooks, recall, capture, setup, memory skill, limits, troubleshooting, tested `agy` version) and update `docs/README.md`, `docs/development/shared-core.md`, `README.md`, `CLAUDE.md` and `CONTRIBUTING.md` from three hosts to four. Verify: `grep -rn "three hosts" docs README.md CLAUDE.md CONTRIBUTING.md` finds no stale line.

- [x] 7.5 Add the plugin self-update at `SessionStart` (compare the plugin version with npm `latest`, reinstall from `stable` in the background, 30-minute marker, `OMMS_DISABLE_UPDATE_CHECK`), with tests. Verify: tests cover newer, current, turned off and a failed npm request; the hook still prints `{}`.
- [x] 7.6 Change the install URL in `setup`, docs and README to `https://github.com/cmdaltctr/omms/tree/stable`, and add Antigravity to `docs/start/updates.md`. Verify: `grep -rn "agy plugin install https://github.com/cmdaltctr/omms\b"` finds only the `/tree/stable` form.

- [x] 7.7 Found in the live check: `om-memory-system memory` stored every memory with host `claude-code`. Add `HOST_INFO.commandEnv` (Antigravity: `ANTIGRAVITY_CONVERSATION_ID`) and pick the calling host from it. Verify: a CLI test saves with host `antigravity` when the variable is set; live save shows host `antigravity`.
- [x] 7.8 Found in the live check: `agy` keeps an old `source` label when an install replaces a Claude Code import. Decide "set up" by `.antigravity-plugin/plugin.json` in the listed plugin folder. Verify: setup test with a `claude-code` label and a manifest reads as set up; live `doctor` passes after an install over `stable`.

## 8. End-to-end checks

- [x] 8.1 Run `bun run ci:local` in the worktree. Verify: the final line reports success.
- [x] 8.2 With the user's approval, run a live check in a scratch HOME with its own port and store: install the plugin from the worktree folder with `agy plugin install <worktree>`, send two prompts with a tool call, and confirm recall injects once per turn, the turn is captured, and `om-memory-system memory search` from the skill works. Verify: the store holds the captured memory with host `antigravity`.
- [x] 8.3 Run `openspec validate add-antigravity-host --strict`. Verify: the change is valid.

## Workflow follow-up

- Run the verify workflow, then archive the change before the pull request.
- Run `graphify update .` after the code lands.
