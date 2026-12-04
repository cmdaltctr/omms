# Tasks

## 1. Worktree dependencies

- [x] 1.1 Install root and web dependencies in the sibling worktree (`bun install --frozen-lockfile && (cd web && bun install --frozen-lockfile)`) and verify `bun run check` exits 0

## 2. Shared recall Markdown formatter

- [x] 2.1 Write failing unit tests in `tests/recall-summary.test.ts` for `formatRecallMarkdown` covering `search`, `opening`, and `restore` sections, missing memory IDs, headline truncation at 140 chars, and empty/profile-only inputs, and verify they fail before implementation
- [x] 2.2 Implement `formatRecallMarkdown` in `src/core/recall-summary.ts` using `buildRecallSummary` and `callTitle`, and verify `bash scripts/run-tests-isolated.sh tests/recall-summary.test.ts` passes

## 3. Antigravity visible recall and compaction restore

- [x] 3.1 Write failing tests in `tests/antigravity-conversation.test.ts`, `tests/antigravity-hook-api.test.ts`, and `tests/antigravity-hook-client.test.ts` covering `userMarkdown` on `POST /api/antigravity/retrieve`, `systemMessage.metadata.user_markdown` in `hook-client.ts`, `visibleRecall: false` gating (global and project), `CHECKPOINT` compaction detection and `formatMemoriesForCompaction` restore (with `mode=restore` `userMarkdown`), and `compaction.enabled: false` gating, and verify they fail before implementation
- [x] 3.2 Update `src/core/antigravity-conversation.ts` (if `CHECKPOINT` / restored-marker helpers are needed) and `src/services/hooks/antigravity-hook-retrieve.ts` to compute `userMarkdown` from already-packed sections when `config.visibleRecall !== false` and restore session memories after newer `CHECKPOINT` steps when `compaction.enabled` is true
- [x] 3.3 Update `src/adapters/antigravity/hook-client.ts` to emit `metadata: { user_markdown }` on `PreInvocation` when `userMarkdown` is non-empty, and verify `bash scripts/run-tests-isolated.sh tests/antigravity-conversation.test.ts`, `tests/antigravity-hook-api.test.ts`, and `tests/antigravity-hook-client.test.ts` pass

## 4. Antigravity in-session user notices

- [x] 4.1 Write failing tests in `tests/antigravity-hook-api.test.ts` and `tests/antigravity-hook-client.test.ts` covering `notices: true` on `SessionStart` and `PreInvocation`, user-only `{ systemMessage: "", metadata: { user_markdown } }` steps, `POST /api/antigravity/notices/confirm`, legacy hook fallback without `notices: true`, and `antigravity-profile-learning.ts` `onNotice` queuing, and verify they fail before implementation
- [x] 4.2 Add shared/Antigravity notice handling (`src/services/hooks/antigravity-hook-notices.ts` or extracted shared notice helper), wire `onNotice` in `src/services/hooks/antigravity-profile-learning.ts`, and add `POST /api/antigravity/notices/confirm` in `src/services/web-server.ts`
- [x] 4.3 Update `src/adapters/antigravity/hook-client.ts` to send `notices: true` on `session-start` and `pre-invocation`, emit user-only `metadata.user_markdown` steps, and confirm shown `noticeKeys` after writing stdout; verify notice tests pass in `tests/antigravity-hook-api.test.ts` and `tests/antigravity-hook-client.test.ts`

## 5. Antigravity subagent memory

- [x] 5.1 Write failing tests in `tests/antigravity-hook-api.test.ts` and `tests/antigravity-hook-client.test.ts` covering `antigravity-hook pre-tool-use` on `invoke_subagent` with `subagentMemory` on/off, `overwrite: { Prompt }` prepending `<omms-retrieval>`, idempotent skip when `<omms-retrieval>` is already present, suppression of opening/notices/`userMarkdown`, and non-blocking `{}` on unreachable web app, and verify they fail before implementation
- [x] 5.2 Implement `pre-tool-use` in `src/adapters/antigravity/hook-client.ts` and `subagent-start` handling in `src/services/hooks/antigravity-hook-retrieve.ts`; verify `bash scripts/run-tests-isolated.sh tests/antigravity-hook-api.test.ts` and `tests/antigravity-hook-client.test.ts` pass

## 6. Antigravity MCP tools and stdio server

- [x] 6.1 Write failing unit and protocol tests in `tests/antigravity-mcp-server.test.ts` covering `memory` and `skills` tool schemas, refused modes (`import`/`export`/`migrate`/`list-shards` and `record-past`/`delete-turns`), arg mapping (`--applied-by agent`, `propose` stdin, `space` transfer flags), workspace resolution (`directory` -> `roots/list` -> `cwd`), `ANTIGRAVITY_CONVERSATION_ID` host attribution, error capping, and JSON-RPC 2.0 stdout isolation, and verify they fail before implementation
- [x] 6.2 Implement `src/adapters/antigravity/mcp-tools.ts` and `src/adapters/antigravity/mcp-server.ts` using Node.js built-ins only (keeping each file under 500 lines and free of heavy static imports)
- [x] 6.3 Wire `antigravity-mcp` command dispatch in `src/cli/index.ts` (redirecting `console.log` and `process.stdout.write` to stderr while reserving raw stdout for JSON-RPC frames) and verify `bash scripts/run-tests-isolated.sh tests/antigravity-mcp-server.test.ts` passes

## 7. Plugin config, validator, and boundary checks

- [x] 7.1 Add root `mcp_config.json` defining server `"tools"` via `node ${PLUGIN_ROOT}/bin/omms-launch.mjs --at-least-own-version antigravity-mcp`, and add `PreToolUse` matcher `invoke_subagent` running `antigravity-hook pre-tool-use` to `hooks.json`
- [x] 7.2 Update `scripts/validate-antigravity-plugin.mjs` fallback validation to check `mcp_config.json` and `PreToolUse`, and update `tests/antigravity-plugin-assets.test.ts` and `tests/antigravity-plugin-validate.test.ts`
- [x] 7.3 Verify `node scripts/validate-antigravity-plugin.mjs` and boundary tests (`tests/module-boundaries.test.ts`, `tests/host-branch-boundary.test.ts`, `tests/plugin-bundle-boundary.test.ts`, `tests/file-size-ceiling.test.ts`, `tests/antigravity-plugin-assets.test.ts`, `tests/antigravity-plugin-validate.test.ts`) pass

## 8. Skills, ADR-065, and host comparison documentation

- [x] 8.1 Update `skills/omms-memory/SKILL.md` and `skills/omms-remember/SKILL.md` so Antigravity directs agents to the `memory` MCP tool (falling back to `run_command` when absent) and documents inline visible recall summaries; verify `tests/antigravity-plugin-assets.test.ts` and `specs/omms-skill/spec.md` align
- [x] 8.2 Write ADR-065 (`docs/adr/065-antigravity-mcp-tools-visible-recall-and-hook-parity.md`) and index it in `docs/adr/ADR_README.md` (recording partial superseding of ADR-055)
- [x] 8.3 Update `docs/hosts/antigravity-adapter.md`, `docs/start/using-memory.md#host-differences` (4-host comparison table including `Status line` and all Antigravity parity rows), and `README.md` (concise host comparison table/link)

## 9. Live verification with `agy` in scratch `HOME` and TDR-101

- [x] 9.1 Build (`bun run build`), install the worktree plugin into an isolated scratch `HOME` with its own port and store, and verify `agy plugin validate --json`, `omms_tools` MCP discovery (`memory` and `skills` schemas), live `memory` and `skills` calls recording host `antigravity`, `metadata.user_markdown` inline recall and user-only notice hook payloads, `PreToolUse` `invoke_subagent` `overwrite` hook output, `/compact` `CHECKPOINT` restore, and `visibleRecall: false` / `subagentMemory: false` / `compaction.enabled: false` suppression
- [ ] 9.1a Spot-check the three OAuth-gated interactive `agy` runtime behaviours documented in TDR-101 Section 4 (`metadata.user_markdown` rendering with `systemMessage: ""`, live `PreToolUse` `overwrite` evaluation without `decision: "allow"`, and whether launched `invoke_subagent` turns fire `PreInvocation`) once authenticated with Google OAuth
- [x] 9.2 Record live check findings in **TDR-101** (`docs/tdr/101-antigravity-mcp-and-hook-parity-live-findings.md`) and index it in `docs/tdr/README.md`

## 10. Comparison table audit and final local CI gate

- [x] 10.1 Audit every cell of the 4-host comparison table in `docs/start/using-memory.md` and `README.md` against actual source code across all four hosts (`src/v2/`, `src/adapters/pi/`, `src/adapters/claude-code/`, `hooks/`, `src/adapters/antigravity/`) and the live `agy` check results, fixing any discrepancy before closing
- [x] 10.2 Run `bun run ci:local`, `bun run check:package`, and `openspec validate "add-antigravity-tools-and-visible-recall" --strict`, confirming all checks exit 0 with zero errors or unexpected warnings
