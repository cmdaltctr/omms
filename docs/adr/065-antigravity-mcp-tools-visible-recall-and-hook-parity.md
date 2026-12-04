# ADR-065: Antigravity MCP tools, visible recall, and hook parity

- **Date:** 2026-12-04
- **Status:** Accepted
- **Deciders:** OMMS maintainer
- **Change:** [`add-antigravity-tools-and-visible-recall`](../../openspec/changes/archive/2026-12-04-add-antigravity-tools-and-visible-recall/proposal.md)
- **Supersedes in part:** [ADR-055](055-antigravity-host-through-plugin-hooks-and-web-app.md) (decisions 3, 6, and 8)

## Context

[ADR-055](055-antigravity-host-through-plugin-hooks-and-web-app.md) brought Google Antigravity (`agy` CLI) into OMMS with three hooks (`SessionStart`, `PreInvocation`, `Stop`), a `run_command` fallback for `om-memory-system memory`, and a status-bar indicator via `agy`'s `statusLine` setting. At that time, OpenCode v2, Pi, and Claude Code already had native `memory` and `skills` tools, visible recall summaries, in-session user notices, compaction restore, and subagent memory.

Antigravity does not execute in-process JSX plugin modules, so those capabilities could not share Claude Code's module mechanism. However, Antigravity's plugin runtime supports four native surfaces that close the remaining gaps without adding runtime dependencies:

1. A root `mcp_config.json` launching a stdio MCP server alongside the plugin.
2. `systemMessage.metadata.user_markdown` on `SessionStart` and `PreInvocation` hook responses for inline user-only Markdown display.
3. `CHECKPOINT` steps in `transcript_full.jsonl` marking compaction boundaries.
4. `PreToolUse` hooks with `overwrite` on `invoke_subagent`.

## Decision

1. **Plugin MCP server via root `mcp_config.json` and `omms-launch.mjs`.** The repository ships `<plugin-root>/mcp_config.json` defining a `"tools"` server (namespaced by Antigravity as `omms_tools`) that runs `node ${PLUGIN_ROOT}/bin/omms-launch.mjs --at-least-own-version antigravity-mcp`. Reusing `omms-launch.mjs` ensures the newest OMMS copy on the machine serves MCP calls, while Claude Code ignores root `mcp_config.json`.
2. **Zero-dependency stdio MCP server (`antigravity-mcp`) exposing `memory` and `skills`.** `src/adapters/antigravity/mcp-server.ts` implements newline-delimited JSON-RPC 2.0 over stdin/stdout using Node.js built-ins only, with `src/cli/index.ts` redirecting `console.log` and stray stdout writes to `stderr`. Each `tools/call` spawns a short-lived `dist/cli/index.js` child process so every call reads fresh `omms.jsonc` and active space configuration and closes libSQL handles cleanly.
   - `memory` (`src/adapters/antigravity/mcp-memory-tool.ts`) matches Claude Code's modes (`search`, `add`, `memorise`, `memorize`, `recall`, `list`, `profile`, `forget`, `space`, `help`) and refuses `import`, `export`, `migrate`, and `list-shards` without spawning a child process.
   - `skills` (`src/adapters/antigravity/mcp-skills-tool.ts`) matches Claude Code's modes (`list`, `ideas`, `draft`, `evidence`, `propose`, `proposals`, `show`, `apply`, `reject`, `undo`, `archived`, `archive`, `archive-all`, `auto-archive`, `lock`, `unlock`, `restore`, `delete`, `workflows`, `promote-workflow`, `help`), passes `--applied-by agent` on `apply`, pipes `content` via `--content-file -` on `propose`, refuses `record-past` and `delete-turns`, and uses a 180 s timeout for model/similarity modes (`ideas`, `draft`, `promote-workflow` with `useModel`, and `auto-archive` when not grouped by `name`) and 60 s otherwise.
3. **Workspace resolution and host attribution.** Both `memory` and `skills` accept an optional `directory` argument. `antigravity-mcp` resolves `--directory` in order: (1) explicit `directory` argument, (2) first `file://` URI from MCP `roots/list` (queried after `notifications/initialized` when the client advertises `capabilities.roots`, and refreshed on `notifications/roots/list_changed`), and (3) `process.cwd()`. Spawned child processes receive `ANTIGRAVITY_CONVERSATION_ID` (defaulting to `"antigravity-mcp"` when unset) so `commandHost` attributes saved memories to `antigravity` without host-name branches in shared code.
4. **Subagent memory via `PreToolUse` on `invoke_subagent` (partially supersedes ADR-055 decision 3).** `hooks.json` adds a fourth hook, `PreToolUse` matching `invoke_subagent`, running `antigravity-hook pre-tool-use`. When `toolCall.args.Prompt` is non-empty and does not already contain `<omms-retrieval>`, the hook calls `POST /api/antigravity/retrieve` with `event: "subagent-start"`. When `subagentMemory` and `chatMessage.enabled` are on and memories match, `hook-client.ts` cuts the retrieval block to 9,500 characters and emits `overwrite: { Prompt }` prepending `<omms-retrieval>...</omms-retrieval>` before the original `Prompt`. Opening sections, notices, and `userMarkdown` are suppressed; failures return `{}` and exit `0`.
5. **Inline visible recall summaries via `metadata.user_markdown`.** Shared pure helper `formatRecallMarkdown` in `src/core/recall-summary.ts` formats already-packed retrieval sections (`restore`, `search`, `opening`) using `buildRecallSummary` and `callTitle` so headline and query truncation rules match the other hosts. On `PreInvocation`, when effective `visibleRecall` is not `false` and memories were recalled, `POST /api/antigravity/retrieve` returns `userMarkdown` alongside `systemMessage`, and `hook-client.ts` attaches `metadata: { user_markdown: reply.userMarkdown }` to the injected step. Profile-only context with no memories returns no `userMarkdown`.
6. **User-only in-session notices with confirmation (supersedes ADR-055 decision 8).** `SessionStart` and `PreInvocation` pass `notices: true` to `POST /api/antigravity/retrieve`. Shared notice storage (`src/services/hooks/hook-notice-store.ts` via `src/services/hooks/antigravity-hook-notices.ts`) supplies first-run, capture-needs-setup, and config-problem lines on `session-start`, plus pending profile learning notices (queued by `antigravity-profile-learning.ts` via `onNotice`) on `session-start` and `pre-invocation`. `hook-client.ts` emits a user-only step (`systemMessage: ""` with `metadata: { user_markdown }`) so the model sees nothing, then calls `POST /api/antigravity/notices/confirm` after writing stdout. Older hook clients without `notices: true` keep the legacy model-facing setup line fallback, and `GET /api/antigravity/notices` plus `POST /api/antigravity/notices/dismiss` remain active for `/memory/antigravity`.
7. **Compaction restore via `CHECKPOINT` detection.** On `PreInvocation`, when the conversation is unseen or `compaction.enabled` is `true`, `antigravity-hook-retrieve.ts` inspects the trailing 1 MB of the validated transcript using `latestUnrestoredCheckpoint` (`src/core/antigravity-conversation.ts`), looking for a `CHECKPOINT` step newer than any `SYSTEM_MESSAGE` step containing `## Restored Session Memory` (paired with an in-memory `lastRestoredCheckpoint` watermark). When a newer `CHECKPOINT` exists and `compaction.enabled` is `true`, the server queries `memoryClient.searchMemoriesBySessionID`, filters to `metadata.host === "antigravity"`, prepends `formatMemoriesForCompaction` before the prompt's retrieval section, and adds a `mode=restore` summary to `userMarkdown` when `visibleRecall` is on.
8. **Skill and documentation alignment (partially supersedes ADR-055 decision 6).** `skills/omms-memory/SKILL.md` and `skills/omms-remember/SKILL.md` direct Antigravity agents to call the `memory` tool when listed (passing `directory` when needed) and keep `om-memory-system memory` via `run_command` as the fallback when no `memory` tool is listed.

## Alternatives Considered

| Option                                                     | Rejected Because                                                                                                                                   |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bundle `@modelcontextprotocol/sdk` for `antigravity-mcp`   | Adds a runtime dependency when newline-delimited JSON-RPC 2.0 `initialize`, `tools/list`, `tools/call`, and `roots/list` require one small module. |
| Keep an open libSQL store inside the long-lived MCP server | Risks stale config/space state across memory space switches, lock contention with `web`/CLI, and stdout log pollution.                             |
| Edit `~/.gemini/config/mcp_config.json` during `setup`     | Duplicates plugin lifecycle management and leaves stale entries on plugin uninstall.                                                               |
| Keep model-facing setup prompts instead of `user_markdown` | Wastes model context and relies on the model to relay setup and profile notices reliably.                                                          |

## Consequences

### Positive

- Antigravity reaches capability parity with OpenCode v2, Pi, and Claude Code across native `memory` and `skills` tools, visible recall summaries, user-only in-session notices, subagent memory, and compaction restore.
- Shared formatting (`formatRecallMarkdown`), notice persistence (`hook-notice-store.ts`), and retrieval helpers avoid duplicate logic and keep `src/adapters/antigravity/` free of heavy static imports.
- Backward compatibility is preserved in both directions: older hook clients omit `notices: true`, and older web apps omit `userMarkdown` and `userNotice`.

### Negative

- Inline `user_markdown` recall summaries are not collapsible in the `agy` CLI, so Antigravity has no fold state or `/omms-recall` toggle.
- Resuming a conversation with `agy -c` without compaction writes no `CHECKPOINT` step, so Antigravity restores session memories only after compaction checkpoints.
- Automatic capture, profile learning, and model-backed `skills` modes (`ideas`, `draft`, `promote-workflow` with `useModel`) still require the external API.
- The `agy` CLI remains the tested surface; Antigravity App and IDE share the plugin folder, but their hook execution remains untested.

## Related

- [ADR-055](055-antigravity-host-through-plugin-hooks-and-web-app.md): initial Antigravity host design (partially superseded).
- [ADR-013](013-claude-code-host-through-hooks-and-web-app.md): hook-plus-web-app pattern shared with Claude Code.
- [ADR-050](050-one-host-registry-and-modularity-ratchets.md): one host registry and modularity ratchets.
- [TDR-095](../tdr/095-antigravity-live-check-findings.md): initial Antigravity live check findings.
- [Antigravity adapter](../hosts/antigravity-adapter.md) and [Using memory: Host differences](../start/using-memory.md#host-differences).
