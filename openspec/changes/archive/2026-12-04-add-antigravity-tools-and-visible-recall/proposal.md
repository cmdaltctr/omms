# Proposal

## Why

OpenCode, Pi, and Claude Code already expose comparable OMMS capabilities (native `memory` and `skills` tools, visible recall summaries, in-session user notices, compaction restore, and subagent memory), whereas Antigravity currently only runs basic `SessionStart`, `PreInvocation`, `Stop` hooks and `antigravity-statusline`. Closing every gap that Antigravity's plugin hooks and MCP protocol support brings all four OMMS hosts to parity.

## What Changes

- Bundle a root `mcp_config.json` in the Antigravity plugin exposing server `"tools"` (namespaced by Antigravity as `omms_tools`) backed by `node ${PLUGIN_ROOT}/bin/omms-launch.mjs --at-least-own-version antigravity-mcp`.
- Add `om-memory-system antigravity-mcp`, a zero-dependency JSON-RPC 2.0 stdio MCP server (`src/adapters/antigravity/mcp-server.ts` and `src/adapters/antigravity/mcp-tools.ts`) exposing both `memory` and `skills` tools with mode and argument parity with Claude Code's plugin tools, optional `directory` parameter plus MCP `roots/list` workspace resolution, and `antigravity` host attribution.
- Add inline visible recall summaries on Antigravity `PreInvocation` using `systemMessage.metadata.user_markdown`: format recalled sections via shared `src/core/recall-summary.ts` (`formatRecallMarkdown`) as a title line plus a numbered memory list (relevance percentage, memory ID, and one-line headline), returned from `POST /api/antigravity/retrieve` as optional `userMarkdown` and gated by effective `visibleRecall` (global and project configuration).
- Add in-session user-only notices on Antigravity `SessionStart` and `PreInvocation` using `systemMessage: { systemMessage: "", metadata: { user_markdown } }` for first-run notices, capture-needs-setup notices, config problems, and pending profile learning notices (wired via `antigravity-profile-learning.ts` `onNotice` and confirmed via `POST /api/antigravity/notices/confirm`).
- Add compaction restore (`compaction.enabled`) on Antigravity `PreInvocation`: detect a `CHECKPOINT` step in `transcript_full.jsonl` newer than any prior `## Restored Session Memory` system message in that transcript and prepend `formatMemoriesForCompaction` before the prompt's retrieval section (with a `mode=restore` summary in `userMarkdown` when `visibleRecall` is on).
- Add subagent memory (`subagentMemory`) on Antigravity `PreToolUse` matching `invoke_subagent` (`antigravity-hook pre-tool-use`): call `POST /api/antigravity/retrieve` with `event: "subagent-start"` and `toolCall.args.Prompt`, rewriting `Prompt` via `overwrite` to prepend `<omms-retrieval>...</omms-retrieval>` when memories match (no opening section, no visible recall row, idempotent when already present).
- Update `skills/omms-memory/SKILL.md`, `skills/omms-remember/SKILL.md`, `scripts/validate-antigravity-plugin.mjs`, and Antigravity plugin/boundary tests; record **ADR-065** (`docs/adr/065-antigravity-mcp-tools-visible-recall-and-hook-parity.md`) and **TDR-101** (`docs/tdr/101-antigravity-mcp-and-hook-parity-live-findings.md`); and update and audit the 4-host comparison table in `docs/start/using-memory.md#host-differences`, `README.md`, and `docs/hosts/antigravity-adapter.md`.

## Capabilities

### New Capabilities

### Modified Capabilities

- `antigravity-adapter`: Expose first-class `memory` and `skills` MCP tools via a root `mcp_config.json` and `antigravity-mcp` stdio server, declare `PreToolUse` (`invoke_subagent`) in `hooks.json`, validate `mcp_config.json` and `PreToolUse` in the plugin layout check, emit inline `metadata.user_markdown` recall summaries gated by `visibleRecall`, deliver user-only in-session notices with confirmation, and restore session memories after `CHECKPOINT` compaction.
- `omms-skill`: Direct Antigravity agents to use the `memory` MCP tool when listed (with `om-memory-system memory` via `run_command` as fallback when absent) and document inline visible recall summaries.
- `subagent-memory`: Inject task-matched OMMS memories into Antigravity `invoke_subagent` calls via `PreToolUse` `overwrite` when `subagentMemory` is enabled, with no opening section or visible recall row.

## Impact

- **Plugin & CLI**: Root `mcp_config.json`, `hooks.json` (`PreToolUse` matcher `invoke_subagent`), `src/cli/index.ts` (`antigravity-mcp` dispatch), `src/adapters/antigravity/mcp-tools.ts`, `src/adapters/antigravity/mcp-server.ts`, `src/adapters/antigravity/hook-client.ts`.
- **Shared core & server**: `src/core/recall-summary.ts` (`formatRecallMarkdown`), `src/core/antigravity-conversation.ts` (`CHECKPOINT` / restore parsing), `src/services/hooks/antigravity-hook-retrieve.ts` (`userMarkdown`, compaction restore, `subagent-start`), `src/services/hooks/antigravity-hook-notices.ts` (or shared notice module), `src/services/hooks/antigravity-profile-learning.ts` (`onNotice`), `src/services/web-server.ts` (`POST /api/antigravity/notices/confirm`).
- **Skills, docs, decision records & tests**: `skills/omms-memory/SKILL.md`, `skills/omms-remember/SKILL.md`, `scripts/validate-antigravity-plugin.mjs`, `docs/adr/065-*.md` + `docs/adr/ADR_README.md`, `docs/tdr/101-*.md` + `docs/tdr/README.md`, `docs/start/using-memory.md`, `docs/hosts/antigravity-adapter.md`, `README.md`, and unit/contract/boundary/live tests.
- **Dependencies & compatibility**: Zero new runtime dependencies; backward-compatible with older Antigravity hook clients and web apps; root `mcp_config.json` is Antigravity-only and ignored by Claude Code.
