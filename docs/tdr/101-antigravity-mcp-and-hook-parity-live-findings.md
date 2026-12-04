# TDR-101: Antigravity MCP and hook parity live findings

- **Date:** 2026-12-04
- **Status:** Accepted
- **Tags:** antigravity, mcp, hooks, visible-recall, compaction, subagent-memory, live-check

## Context

The `add-antigravity-tools-and-visible-recall` change adds a plugin-bundled stdio MCP server (`mcp_config.json` -> `antigravity-mcp`), `PreToolUse` (`invoke_subagent`) subagent memory, inline `metadata.user_markdown` recall summaries, user-only in-session notices with confirmation, and `CHECKPOINT` compaction restore. We verified the built plugin (`7.13.0`, scratch live copy bumped to `7.13.1-live.1` per TDR-075 so `omms-launch.mjs --at-least-own-version` selected the scratch build over the global `7.13.0` install) inside an isolated scratch `HOME` on dedicated scratch port `4791` with a local mock OpenAI-compatible embeddings server on port `4792`.

## Findings

### 1. Plugin validation and installation (`agy 1.5.24`)

- `agy plugin validate --json .` exited `0` with `components: { agents: 0, hooks: 1, mcpServers: 1, rules: 0, sidecars: 0, skills: 2 }`, zero errors, and only the expected multi-tool warnings on `AGENTS.md` and `hooks/hooks.json` (plus the informational `no logo` note).
- Installing the worktree plugin into the scratch `HOME` (`agy plugin install`) reported `skills: 2 installed (omms-memory, omms-remember)`, `mcpServers: 1 installed (tools)`, and `hooks: 1 installed (omms)`. `agy plugin list --json` listed `"source": "antigravity"`, `"mcpServers": ["tools"]`, and `"hooks": ["omms"]`.
- `PreToolUse` in `hooks.json` uses Antigravity's grouped matcher format (`{ matcher: "invoke_subagent", hooks: [...] }`), unlike the flat arrays used for `SessionStart`, `PreInvocation`, and `Stop`.

### 2. Live `antigravity-mcp` stdio server (`omms_tools`)

Running `node <plugin>/bin/omms-launch.mjs --at-least-own-version antigravity-mcp` with `cwd` intentionally set to the plugin folder (not the workspace):

- `initialize` returned `serverInfo.name: "omms-tools"` and triggered `roots/list` when the client advertised `capabilities.roots`. Responding with `file://<scratch>/work/app` resolved the target `--directory` accurately without passing an explicit `directory` argument.
- `tools/list` exposed both `memory` and `skills` schemas matching Claude Code's modes, plus optional `directory`.
- `memory` (`add`, `search`, `memorise`, `recall`) and `skills` (`help`, `list` with `skillLearning: true`) succeeded and returned JSON. With `skillLearning: false`, `skills list` returned `isError: true` with `skills failed: Skill learning is off...`, and refused mode `memory import` returned `isError: true` without spawning a child CLI process.
- Querying `GET /api/memories` confirmed the MCP-saved memory recorded `metadata.host === "antigravity"` and `projectPath === "<scratch>/work/app"`.

### 3. Live hooks, inline recall, notices, compaction restore, and suppression

Running `node <plugin>/bin/omms-launch.mjs --at-least-own-version antigravity-hook <event>` against the live scratch web server on port `4791`:

- **`SessionStart` notices & confirmation:** The first `session-start` started the scratch web app on port `4791` and printed a user-only step (`systemMessage: ""` with `metadata.user_markdown` naming missing external API settings). Confirmation via `POST /api/antigravity/notices/confirm` succeeded, so the second `session-start` printed `{}`.
- **`PreInvocation` visible recall & opening context:** On the first prompt, `pre-invocation` returned both `<omms-retrieval>` and `<!--omms:opening ...-->` in `systemMessage.systemMessage` alongside `metadata.user_markdown` containing both `● **memory** \`[mode=search, ...]\``and`● **memory** \`[mode=opening, ...]\`` numbered items.
- **`PreToolUse` `invoke_subagent`:** `pre-tool-use` returned `overwrite: { Prompt }` prepending `<omms-retrieval>` to the original `Prompt`, with no opening section and no `user_markdown`. A second call whose `Prompt` already carried `<omms-retrieval>` returned `{}` immediately.
- **`CHECKPOINT` compaction restore:** Writing a `CHECKPOINT` step to `transcript_full.jsonl` triggered `## Restored Session Memory` plus a `mode=restore` block in `metadata.user_markdown` on the next `pre-invocation`, and a follow-up turn without a new `CHECKPOINT` omitted the restore block.
- **Project-level suppression:** Writing `visibleRecall: false`, `subagentMemory: false`, and `compaction: { enabled: false }` in `<workspace>/.opencode/omms.jsonc` suppressed `metadata.user_markdown`, `pre-tool-use` `overwrite` (`{}`), and `CHECKPOINT` restore respectively while keeping prompt retrieval active.

### 4. Headless `agy -p` OAuth boundary in scratch `HOME`

Running `agy -p` inside an isolated scratch `HOME` prompts for interactive Google OAuth login (`Authentication required. Please visit the URL to log in...`), so an unauthenticated headless run cannot invoke a live model turn in CI or an isolated `/tmp` home. As a result:

- Runtime `agy` UI rendering of `metadata.user_markdown` with empty `systemMessage: ""`,
- Whether `agy`'s `PreToolUse` evaluator accepts `{ overwrite: { Prompt } }` without an explicit `decision: "allow"` field, and
- Whether `agy` fires `PreInvocation` inside a launched `invoke_subagent` turn

are aligned against `agy-customizations/docs/hooks.md` and `agy plugin validate --json`, and remain to be spot-checked in an authenticated interactive `agy` session.

## Verification

- `agy plugin validate --json .` passed (`0` errors, `mcpServers: 1`, `hooks: 1`, `skills: 2`).
- End-to-end scratch-`HOME` harness verified MCP `roots/list`, `memory` and `skills` tool calls, `host: "antigravity"` attribution, `SessionStart` user-only notice + confirmation, `PreInvocation` `search`/`opening`/`restore` `metadata.user_markdown`, `PreToolUse` `invoke_subagent` `overwrite`, and `.opencode/omms.jsonc` suppression flags.
- Real `~/.omms` remained untouched, and the temporary scratch directory and port `4791`/`4792` processes were cleaned up after verification.

## Related

- [`openspec/changes/archive/2026-12-04-add-antigravity-tools-and-visible-recall/`](../../openspec/changes/archive/2026-12-04-add-antigravity-tools-and-visible-recall/proposal.md)
- [ADR-065](../adr/065-antigravity-mcp-tools-visible-recall-and-hook-parity.md)
- [TDR-095](095-antigravity-live-check-findings.md)
- [Antigravity adapter](../hosts/antigravity-adapter.md)
