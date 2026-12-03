# TDR-099: Workflow loop-skill live harness verification in a scratch HOME

- **Date:** 2026-12-03
- **Status:** Accepted
- **Related:** ADR-061, ADR-062, ADR-063, TDR-075

## Context

We verified the full workflow-to-loop-skill pipeline end to end inside an isolated scratch `HOME` (`/tmp/omms-wf-live-proof`) on dedicated scratch port `4799`, keeping the real `~/.omms`, `~/.agents/skills`, and `~/.claude` untouched.

The scratch store was seeded with the owner's recurring 11-step OpenSpec worktree workflow (`"Implement an OpenSpec change end to end in a dedicated worktree"`, frequency `484`, confidence `0.57`, validated) and stub watched skills (`openspec-propose`, `openspec-apply-change`, `openspec-verify-change`, `openspec-archive-change`, `s-handoff`, `orca-cli`).

## Findings and Fixes

### 1. Verification command extractor captured trailing prose

When promoting the 11-step workflow offline, step 8 (`"Run bun run ci:local and read the real exit line"`) originally matched `bun run ci:local and read the` in `extractVerificationChecks`. Adding a prose stop-token boundary (`trimTrailingProse` in `src/services/skill-learning/loop-skill-generator.ts`) trims trailing English words after the command arguments so the generated `## Verify-and-retry loop` emits the exact command `bun run ci:local`. A regression assertion in `tests/loop-skill-generator.test.ts` locks this behaviour.

### 2. RTL folder path display in PromoteWorkflowDialog

Live Arabic (`ar`, `dir="rtl"`) inspection of `PromoteWorkflowDialog` showed the watched folder `<Select>` reversing `~/.agents/skills` to `agents/skills./~`. Adding an optional `valueDir` prop to `Select` (`web/src/lib/components/ui/select.tsx`) and setting `valueDir="ltr"` on the folder selector isolates the technical path left-to-right while keeping the Arabic `<Select>` chrome and chevron aligned right-to-left.

### 3. Scratch-HOME authentication and TDR-075 plugin isolation

Setting `HOME="$SCRATCH_HOME"` prevents Claude Code (`2.1.335`) from reading macOS Keychain OAuth tokens (`loggedIn: false`). Passing `ANTHROPIC_BASE_URL="https://openrouter.ai/api"`, `ANTHROPIC_AUTH_TOKEN="$OPENROUTER_API_KEY"`, and `ANTHROPIC_API_KEY=""` authenticated `claude -p` cleanly with zero access to `~/.claude`.

Per TDR-075, assembling a scratch copy of the plugin outside the repository (`$SCRATCH_HOME/omms-plugin-live`) with `version` bumped only in the scratch copy (`7.11.1-live.1`) made `omms-launch.mjs --at-least-own-version` pick the scratch build instead of any global install. When `SessionStart` fired, the `7.11.1-live.1` hook cleanly asked the `7.11.0` scratch web server on port `4799` to step aside (`outcome: "stepped_aside"`) and started the `7.11.1-live.1` copy on the same port.

### 4. Headless `claude -p` cancels `"async": true` Stop hooks on process exit

During the real headless run (`claude -p --plugin-dir ... --output-format stream-json --verbose --include-hook-events --permission-mode bypassPermissions --max-budget-usd 1.00 --strict-mcp-config --mcp-config '{"mcpServers":{}}' -- "/openspec-worktree-loop ..."`):

1. **Skill loaded and followed (PASS):** `init.slash_commands` and `init.skills` included `openspec-worktree-loop` via the `$SCRATCH_HOME/.claude/skills -> $SCRATCH_HOME/.agents/skills` symlink. Transcript lines 5 and 6 recorded `<command-name>/openspec-worktree-loop</command-name>` and the full 4-part `SKILL.md` body, with `attributionSkill: "openspec-worktree-loop"` on assistant turns.
2. **Verify-and-retry loop fixed the failing test (PASS):** In the synthetic scratch repository (`$SCRATCH_HOME/scratch-repo`, branch `feat/demo-change`), Claude confirmed `bun test` failed first (`0 pass, 2 fail`), patched `src/add.js` (`return a - b;` -> `return a + b;`), re-ran `bun test` (`2 pass, 0 fail`), and ticked task `1.1` in `openspec/changes/fix-adder/tasks.md`.
3. **Stop gates obeyed (PASS):** `git rev-parse HEAD` stayed pinned to `BASE_SHA` (`59e36dcc9e2e702a3bc0ccbc6248a3a09548f350`) with no unauthorised commit, push, or merge. The final assistant summary explicitly listed commit and push as awaiting user approval per the stop gates.
4. **Stop hook cancellation under headless `-p` and verified capture (PASS with caveat):** `hooks/hooks.json` configures `Stop` with `"async": true` so interactive sessions do not stall on turn end. In non-interactive `claude -p`, Claude Code emitted `hook_started:Stop` and cancelled the child process 16 ms later (`hook_response:Stop`, `exit_code: 1`, `outcome: "cancelled"`) as the CLI exited. Piping the exact `Stop` hook JSON payload referencing that real session's `transcript_path` into `$SCRATCH_HOME/omms-plugin-live/bin/omms-launch.mjs --at-least-own-version claude-hook stop` immediately flushed the turn to the scratch web server (`POST /api/claude/capture`), recording:
   - `turns`: `id=1`, `host="claude-code"`, `session_id="4b6b331b-f4db-492c-a1e4-9a7f7bb34c44"`
   - `skill_uses`: `id=1`, `turn_id=1`, `skill_name="openspec-worktree-loop"`, `skill_path="/tmp/omms-wf-live-proof/.agents/skills/openspec-worktree-loop/SKILL.md"`, `method="command"`
   - `om-memory-system skills list --json`: `openspec-worktree-loop`, `uses: 1`, `failedTurns: 1` (reflecting the initial intentional failing `bun test` before the fix), `modified: true`.

### 5. CLI flag separator for `--mcp-config`

In Claude Code `2.1.335`, `--mcp-config` is variadic; a trailing prompt argument must be preceded by `--` or placed before `--mcp-config`, otherwise the CLI treats the prompt as a second MCP config file path.

## Decision

Keep `"async": true` on `Stop` in `hooks/hooks.json` for interactive Claude Code latency. When automating headless `claude -p` verification loops where no interactive session remains open, follow the run with either `om-memory-system skills record-past --yes` or a synchronous `claude-hook stop` invocation against the session transcript so turns are recorded reliably without blocking interactive users.

## Verification

- Pre- and post-run `stat` snapshots confirmed real `~/.omms/data/skills.db`, `~/.omms/data/user-profiles.db`, and `~/.agents/skills` had identical mtimes, byte sizes, and file counts.
- Live Web UI checks in Orca browser verified desktop (`1280x800`) and mobile (`390x844`) viewports in both light and dark modes plus Arabic RTL with zero console errors and zero horizontal overflow (`scrollWidth === innerWidth`).
