# TDR-104: Make the Claude Code Stop hook synchronous for headless capture

**Date:** 2026-12-14
**Status:** Accepted
**Deciders:** OMMS maintainers
**Supersedes:** TDR-100 (`Stop` hook `async: true` decision only)
**Tags:** claude-code, hooks, headless, capture, user-preferences

## Context

In single-shot headless Claude Code runs (`claude -p "<prompt>"`), OMMS dropped both memory capture and user-preference learning. Interactive sessions and `stream-json` sessions held open after a turn were unaffected.

`hooks/hooks.json` originally marked the `Stop` hook `"async": true` in commit `88fe00cf` (ADR-013, `2026-09-29`) so capture would never delay the next prompt. TDR-100 (`2026-12-03`) later observed `claude -p` cancelling the async `Stop` hook after 16 ms and kept `"async": true` with a manual workaround for verification loops. A subsequent live verification of `user-preferences` on Claude Code `2.1.346` (`2026-12-14`) hit the same failure on a plain `claude -p` run.

### Root Cause Analysis

1. **Symptom:** Single-shot `claude -p` runs recorded zero `POST /api/claude/capture` requests in the OMMS web app; no memories were captured and no user preferences were learned.
2. **Evidence:** Claude Code `2.1.346` debug logs recorded `Config-based async hook, backgrounding process` at `Stop`, emitted the final result 2 ms later, and cancelled the child process 6 ms after spawn (`Hook Stop (Stop) cancelled:`, `exit_code: 1`, `outcome: "cancelled"`).
3. **Documented host behaviour:** The official Claude Code hooks reference (`https://code.claude.com/docs/en/hooks`, section _Run hooks in the background_) explicitly states that in non-interactive `-p` mode, Claude Code kills any `"async": true` hook still running at teardown and finalises it with outcome `cancelled`, and does not enforce `timeout` on async command hooks.
4. **Why `async: true` was unnecessary:** The web app's `POST /api/claude/capture` handler already enqueues the turn onto a one-worker background queue (`src/services/hooks/hook-capture-queue.ts`) and returns `202 { "queued": true }` immediately. Measured end-to-end synchronous wall time of `node bin/omms-launch.mjs --at-least-own-version claude-hook stop` with a running web app is ~200–250 ms (23–32 ms hook body, ~80 ms launcher, ~94 ms CLI Node startup). Every failure path (web app disabled, port busy, unreachable, HTTP error, request timeout) already fails open with empty stdout and exit code 0 within the client's time budgets.

## Decision

1. Remove `"async": true` from the `Stop` entry in `hooks/hooks.json`, keeping `"timeout": 60` and the existing client budgets (`startMs: 30_000`, `requestMs: 5_000`). This matches the other three Claude Code hooks and all four Antigravity plugin hooks (`hooks.json`), which are already synchronous.
2. Update the hand-written `~/.claude/settings.json` example and hook mode table in `docs/hosts/claude-code-adapter.md` to mark `Stop` as synchronous (`sync`).
3. Lock the behaviour with regression tests in `tests/claude-plugin-assets.test.ts` (asserting no hook in `hooks/hooks.json` sets `async`) and `tests/claude-hook-client.test.ts` (asserting `stop` exits 0, writes nothing to stdout, and logs `start-timeout` or `timeout` within its bounds when the web app is unreachable or hangs).

## Consequences

### Positive

- Plain single-shot `claude -p` runs wait for `claude-hook stop` to hand the turn to `POST /api/claude/capture`, so memory capture, skill turn recording, profile learning and user-preference learning all work reliably in headless mode.
- Claude Code now enforces the declared 60 s `timeout` on `Stop` as a safety net (async hooks ignore `timeout`).
- Claude Code and Antigravity now use the same synchronous `Stop` hook contract.

### Negative

- Interactive Claude Code turns wait roughly 200–250 ms at turn end for the `Stop` hook to hand off to the running web app (imperceptible in practice).
- If the web app is down and fails to start on `Stop`, the hook waits up to its 30 s start budget before failing open with exit code 0 (when `webServerEnabled` is `false`, the port is busy, or no runtime exists, it still returns in under 200 ms).

### Neutral

- No changes to the web server capture queue, hook client budgets, or Antigravity plugin (`hooks.json` was already synchronous).

## Alternatives Considered

| Option                                                | Rejected Because                                                                                                                  |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Keep `"async": true` and document manual flush        | Drops capture and preference learning for every plain `claude -p` invocation unless callers wrap Claude Code in custom tooling.   |
| Keep `"async": true` and detach a child from the hook | Adds an extra process-detachment wrapper to avoid ~200 ms of latency when `POST /api/claude/capture` already queues work in 2 ms. |
| Switch to `asyncRewake: true`                         | Still runs in the background and does not guarantee completion before `claude -p` teardown; intended for exit-2 wakeups.          |

## How to Recognise / Handle This Again

1. Symptom: `claude -p` sessions produce zero `Claude Code hook` `event: "stop"` lines in `~/.omms/omms.log`, and `claude --debug-file` logs `Hook Stop (Stop) cancelled:` with `outcome: "cancelled"`.
2. Inspect `hooks/hooks.json` (and any manual `~/.claude/settings.json` hook overrides) for `"async": true` on `Stop`.
3. Run `bash scripts/run-tests-isolated.sh tests/claude-plugin-assets.test.ts tests/claude-hook-client.test.ts` to confirm `Stop` is synchronous and fails open.

## Revisit Triggers

- If Claude Code changes headless `-p` teardown semantics or `Stop` hook timeout defaults.
- If synchronous `Stop` hook startup latency grows noticeably (for example, if `omms-launch.mjs` or `claude-hook` imports heavier modules).

## References

- `hooks/hooks.json`
- `src/adapters/claude-code/hook-client.ts`
- `src/services/hooks/hook-capture-queue.ts`
- `docs/hosts/claude-code-adapter.md`
- `docs/adr/013-claude-code-host-through-hooks-and-web-app.md`
- `docs/tdr/100-workflow-loop-skill-live-harness-verification.md`
- `tests/claude-plugin-assets.test.ts`
- `tests/claude-hook-client.test.ts`
- Claude Code Hooks Reference (`https://code.claude.com/docs/en/hooks`)
