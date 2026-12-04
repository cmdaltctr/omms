# Design

## Context

See [proposal.md](proposal.md) for motivation and scope. On `main`, the Antigravity plugin (`.antigravity-plugin/plugin.json` + root `hooks.json` + `skills/`) provides `SessionStart`, `PreInvocation`, and `Stop` hooks plus `antigravity-statusline`, while OpenCode, Pi, and Claude Code already provide comparable `memory` and `skills` tools, visible recall summaries, in-session user notices, compaction restore, and subagent memory. Antigravity does not execute in-process JSX mods, so parity uses Antigravity's native extension surfaces: a plugin-bundled `mcp_config.json` stdio MCP server, `systemMessage.metadata.user_markdown`, `CHECKPOINT` detection in `transcript_full.jsonl`, and `PreToolUse` `overwrite` on `invoke_subagent`.

## Goals / Non-Goals

**Goals:**

- Expose `memory` and `skills` MCP tools in Antigravity (App, CLI, and IDE) with full mode, schema, validation, timeout, and host-attribution parity with Claude Code.
- Render compact inline recall summaries (`search`, `opening`, and `restore` modes) on Antigravity `PreInvocation` when memories match and `visibleRecall` is enabled.
- Deliver user-only in-session notices (first-run, capture-needs-setup, config problems, and profile learning notices) via `metadata.user_markdown` with confirmation.
- Restore session memories (`compaction.enabled`) after Antigravity `CHECKPOINT` compaction steps.
- Inject subagent task memories (`subagentMemory`) via `PreToolUse` `overwrite` on `invoke_subagent` with no opening section or visible recall row.
- Record **ADR-065**, **TDR-101**, and an audited 4-host comparison table in `docs/start/using-memory.md#host-differences` and `README.md`.
- Keep zero new runtime dependencies, preserve all boundary tests (`tests/module-boundaries.test.ts`, `tests/host-branch-boundary.test.ts`, `tests/plugin-bundle-boundary.test.ts`, `tests/file-size-ceiling.test.ts`), and maintain backward compatibility between older/newer hook clients and web apps.

**Non-Goals:**

- Porting interactive TUI fold/unfold buttons (not supported by Antigravity `user_markdown` in CLI).
- Changing Pi, OpenCode, or Claude Code tool or recall behaviour.

## Decisions

### 1. Plugin MCP server via root `mcp_config.json` and `omms-launch.mjs`

- **Choice**: Add `<plugin-root>/mcp_config.json` defining server `"tools"` (namespaced by Antigravity as `omms_tools`) with `"command": "node"` and `"args": ["${PLUGIN_ROOT}/bin/omms-launch.mjs", "--at-least-own-version", "antigravity-mcp"]`.
- **Rationale**: Uses Antigravity's built-in Node.js runtime fallback (`"command": "node"`), reuses `omms-launch.mjs` version selection so an outdated plugin copy still runs the newest OMMS copy on the machine, and avoids touching Claude Code (which reads `.mcp.json` or `.claude-plugin/plugin.json` and ignores root `mcp_config.json`).
- **Alternatives**: Writing directly to `~/.gemini/config/mcp_config.json` during `setup` (rejected: duplicates plugin lifecycle, requires manual uninstall cleanup, and violates ADR-055's single-plugin model); adding `"mcpServers"` inside `.antigravity-plugin/plugin.json` (rejected: Antigravity reads MCP servers from `<plugin-root>/mcp_config.json`).

### 2. Zero-dependency stdio MCP server spawning short-lived CLI processes per call

- **Choice**: Implement `src/adapters/antigravity/mcp-server.ts` (JSON-RPC 2.0 over newline-delimited stdin/stdout using Node.js built-ins only) and `src/adapters/antigravity/mcp-tools.ts` (schemas, argument builders, refused-mode validation, timeouts), dispatched from `src/cli/index.ts` under `antigravity-mcp`. Each `tools/call` spawns `process.execPath` on `dist/cli/index.js` (with `--directory <resolved>`) and captures stdout/stderr.
- **Rationale**:
  - Guarantees every tool call reads fresh `omms.jsonc` and active memory space (`spaces.json`) and closes libSQL cleanly, matching Claude Code's `omms-memory-tool.jsx` / `omms-skills-tool.jsx` execution model.
  - Prevents any library `console.log` or stdout notice from corrupting the JSON-RPC stream on stdout.
  - Keeps `src/adapters/antigravity/` free of heavy static imports so `tests/module-boundaries.test.ts` and `tests/plugin-bundle-boundary.test.ts` pass without new exceptions.
  - Zero new npm dependencies (`@modelcontextprotocol/sdk` not required).
- **Alternatives**: Embedding an in-process store inside the long-lived MCP server (rejected: stale config/space handles across switches, lock contention with `om-memory-system web` / CLI, and risk of stray stdout output breaking JSON-RPC).

### 3. Workspace resolution and host attribution

- **Choice**: Add optional `directory?: string` to both `memory` and `skills` tool schemas. Resolve `--directory` in order: (1) explicit `args.directory`, (2) first `file://` URI returned by MCP `roots/list` (queried after `notifications/initialized` when client advertises `capabilities.roots` and refreshed on `notifications/roots/list_changed`), (3) `process.cwd()`. Pass `ANTIGRAVITY_CONVERSATION_ID: process.env.ANTIGRAVITY_CONVERSATION_ID || "antigravity-mcp"` in the spawned child env.
- **Rationale**: Antigravity does not guarantee spawning plugin stdio servers with `cwd` set to the active project (it may spawn in `PLUGIN_ROOT` or `HOME`). Supporting MCP `roots/list` plus an explicit `directory` override ensures project-scoped stores resolve accurately across App, CLI, and IDE. Setting `ANTIGRAVITY_CONVERSATION_ID` lets `commandHost(env)` in `src/shared/hosts.ts` record `host: "antigravity"` with no host-name branches in shared code.
- **Alternatives**: Adding a `--host` CLI flag to `memory`/`skills` commands (rejected: unnecessary CLI surface change when `HOST_INFO.antigravity.commandEnv` already exists for this exact purpose).

### 4. Inline visible recall summary via `metadata.user_markdown`

- **Choice**: Add pure `formatRecallMarkdown` in `src/core/recall-summary.ts` using existing `buildRecallSummary` and `callTitle` helpers so formatting rules (headline truncation at 140 chars, query truncation at 60 chars, relevance/ID rendering) stay identical across hosts. In `src/services/hooks/antigravity-hook-retrieve.ts`, inspect the already-packed `<omms-retrieval>` sections when `config.visibleRecall !== false` and return `{ systemMessage, userMarkdown }` on `POST /api/antigravity/retrieve`. In `src/adapters/antigravity/hook-client.ts`, when `reply.userMarkdown` is a non-empty string, emit `systemMessage: { systemMessage, metadata: { user_markdown: reply.userMarkdown } }`.
- **Format**: Each section renders as:
  ```markdown
  ● **memory** `[mode=search, query="...", limit=2]`

  1. 87% `mem_abc` Headline text
  2. 74% `mem_def` Another headline
  ```
- **Rationale**: Antigravity's `PreInvocation` contract renders `systemMessage.metadata.user_markdown` inline to the user while hiding it from the model. Returning `userMarkdown` from `/api/antigravity/retrieve` ensures `visibleRecall` project overrides are evaluated server-side from fresh workspace config and keeps `hook-client.ts` thin.

### 5. In-session user notices via user-only `metadata.user_markdown` and confirmation

- **Choice**: Extract or share host-keyed notice logic from `claude-hook-notices.ts` into `src/services/hooks/` with Antigravity keys (`antigravity`, `antigravity-capture-setup`, `antigravity-profile-updated`). `SessionStart` and `PreInvocation` pass `notices: true` to `POST /api/antigravity/retrieve`, which returns `{ userNotice, noticeKeys }` only when `notices: true` is sent (falling back to the legacy model-facing `SETUP_LINE_LEAD` only for older hooks without `notices: true`). Wire `antigravity-profile-learning.ts` with an `onNotice` callback to queue profile notices. In `hook-client.ts`, inject user-only steps as `{ systemMessage: { systemMessage: "", metadata: { user_markdown: reply.userNotice } } }` so the model receives nothing, then `POST /api/antigravity/notices/confirm` after writing stdout. Keep `/api/antigravity/notices` and `/api/antigravity/notices/dismiss` for the web app.
- **Rationale**: Antigravity's `hooks.md` documents that `metadata.user_markdown` with empty `systemMessage: ""` displays Markdown inline to the user without sending text to the model. Confirming only after stdout succeeds guarantees lost replies re-show the notice.

### 6. Compaction restore via `CHECKPOINT` detection in `transcript_full.jsonl`

- **Choice**: Antigravity writes a `type: "CHECKPOINT"` step in `transcript_full.jsonl` on `/compact` and auto-compaction. On `PreInvocation`, `antigravity-hook-retrieve.ts` scans the bounded 1 MB transcript tail for the highest `CHECKPOINT` `step_index` and compares it against the highest `SYSTEM_MESSAGE` step containing `## Restored Session Memory` (plus an in-memory watermark per `conversationId`). When a newer `CHECKPOINT` exists and `config.compaction.enabled` is `true`, query `memoryClient.searchMemoriesBySessionID` for host `antigravity`, prepend `formatMemoriesForCompaction` before the prompt's retrieval section, and include a `mode=restore` summary in `userMarkdown` when `visibleRecall` is on.
- **Note**: Resuming (`agy -c`) without compaction does not write a `CHECKPOINT` step; document this accurately in the comparison table.

### 7. Subagent memory via `PreToolUse` on `invoke_subagent`

- **Choice**: Add a `PreToolUse` entry in `hooks.json` with `"matcher": "invoke_subagent"` running `node ./bin/omms-launch.mjs --at-least-own-version antigravity-hook pre-tool-use`. `hook-client.ts` sends `event: "subagent-start"`, `cwd`, `session_id`, and `prompt: toolCall.args.Prompt` to `POST /api/antigravity/retrieve` (which suppresses opening sections, notices, and `userMarkdown`, and checks `config.subagentMemory`). If memories match and `Prompt` does not already contain `<omms-retrieval>`, the hook emits `overwrite: { Prompt: `${section}\n\n${originalPrompt}` }` (leaving permission decision handling aligned with Antigravity's `PreToolUse` contract and verifying live in TDR-101).
- **Rationale**: `PreToolUse` supports `overwrite` to enrich `invoke_subagent`'s `Prompt` synchronously before the subagent launches, matching Claude Code's `subagentMemory` behaviour without adding subagent capture or recall rows.

### 8. ADR-065, TDR-101, and audited 4-host comparison table

- **Choice**: Record the architecture decisions (partially superseding ADR-055) in **ADR-065** (`docs/adr/065-antigravity-mcp-tools-visible-recall-and-hook-parity.md`, indexed in `docs/adr/ADR_README.md`) and live scratch-`HOME` `agy` verification findings in **TDR-101** (`docs/tdr/101-antigravity-mcp-and-hook-parity-live-findings.md`, indexed in `docs/tdr/README.md`). Update the 4-host comparison table in `docs/start/using-memory.md#host-differences` (including the already-shipped Antigravity `Status line` row), add a concise host comparison summary/link in `README.md` and `docs/hosts/antigravity-adapter.md`, and explicitly audit every cell against actual code and live checks before closing out.

## Risks / Trade-offs

- **[Risk] Antigravity CLI `agy` may not send `roots/list` or may spawn `mcp_config.json` servers with `cwd = PLUGIN_ROOT`** → Mitigation: Accept optional `directory` in tool inputs, instruct the agent in `skills/omms-memory/SKILL.md` to pass the workspace folder in `directory` when needed, and verify actual `agy` MCP spawn `cwd` and `roots/list` behaviour in TDR-101.
- **[Risk] `PreToolUse` `overwrite` behaviour or `decision` requirement on `invoke_subagent` (and whether subagents also trigger `PreInvocation`)** → Mitigation: Guard against duplicate `<omms-retrieval>` blocks, keep `PreToolUse` non-blocking (`{}` on any failure), and verify exact `agy` `PreToolUse` payload/overwrite handling in TDR-101.
- **[Risk] `agy` `user_markdown` rendering differences on `SessionStart` vs `PreInvocation` (e.g., empty `systemMessage: ""`)** → Mitigation: Use standard Markdown list formatting without raw HTML and verify live `SessionStart` and `PreInvocation` rendering in `agy` in TDR-101.
- **[Risk] Adding `mcp_config.json` and `PreToolUse` breaks existing asset/validator assertions** → Mitigation: Update `scripts/validate-antigravity-plugin.mjs`, `tests/antigravity-plugin-assets.test.ts`, and `tests/antigravity-plugin-validate.test.ts`, and verify directly against `agy plugin validate --json`.
- **[Risk] Server stdout pollution in `antigravity-mcp` breaks JSON-RPC framing** → Mitigation: Redirect `console.log` and `process.stdout.write` to `stderr` inside `src/cli/index.ts` before loading the MCP server, keeping a captured stdout reference solely for JSON-RPC frames.

## Migration Plan

- Existing users receive `mcp_config.json`, updated `hooks.json`, updated `skills/`, and updated hook behaviour automatically via `SessionStart` plugin self-update (`stable` branch) and `omms-launch.mjs --at-least-own-version`.
- Older hook clients ignore `userMarkdown` and `userNotice`; older web apps omit them and hooks omit `metadata`.
- Rollback: reverting or disabling `omms` via `agy plugin disable omms` / `agy plugin uninstall omms` leaves no residual `~/.gemini/config/mcp_config.json` edits.
