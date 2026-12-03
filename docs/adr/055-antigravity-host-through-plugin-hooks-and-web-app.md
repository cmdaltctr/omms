# ADR-055: Antigravity host through plugin hooks and the web app

- **Date:** 2026-11-29
- **Status:** Accepted
- **Deciders:** OMMS maintainer
- **Change:** [`add-antigravity-host`](../../openspec/changes/archive/2026-11-29-add-antigravity-host/proposal.md)

## Context

The user works in Google Antigravity next to Pi, OpenCode and Claude Code. Antigravity sessions got no project memory, and their turns were never captured.

Antigravity has three surfaces: the App, the `agy` CLI and the IDE. They read plugins from `~/.gemini/config/plugins/<name>/`. A plugin can bundle skills and a `hooks.json`. A hook is a shell command that gets JSON on stdin and prints JSON on stdout. Each conversation writes a transcript under `<app data folder>/brain/<id>/.system_generated/logs/`.

Antigravity also has a Python SDK. It builds new agents on the Antigravity runtime. It does not extend the user's own sessions.

The user needs the `agy` CLI. The App and the IDE are not in scope.

## Decision

1. **Antigravity follows the Claude Code pattern (ADR-013).** A thin hook client, `om-memory-system antigravity-hook <event>`, sends each event to the web app, which does the memory work. The hook client loads no store and no embedding model. No SDK.
2. **One plugin in this repository.** The manifest is `.antigravity-plugin/plugin.json`, so it does not clash with `.claude-plugin/`. The hooks file is `hooks.json` at the repository root, because Antigravity reads components only from the plugin root. Skills come from the existing `skills/` folder.
3. **Three hooks.** `SessionStart` starts the web app, the backfill and the retry pass, and returns no memories. `PreInvocation` adds the matching memories once per user turn: the web app searches only when `lastUserInput` changes for the conversation. `Stop` sends the transcript for capture when `fullyIdle` is true.
4. **External API only.** Hooks cannot call the Antigravity model. Capture, profile learning and history import use the external API, the same as Claude Code. `HOST_INFO.antigravity` has no session model and no session commands.
5. **Install and update from the `stable` branch.** `setup` runs `agy plugin install https://github.com/cmdaltctr/omms/tree/stable`. `agy` updates only Marketplace plugins, so the `SessionStart` hook reinstalls from `stable` in the background when npm `latest` is newer than the plugin.
6. **Manual memory through the skill and the terminal command.** The `omms-memory` skill tells the agent to run `om-memory-system memory` with `run_command`. `HOST_INFO.commandEnv` names the variable a host sets for its agent's commands (`ANTIGRAVITY_CONVERSATION_ID`), so manual saves carry host `antigravity`. No MCP server.
7. **Host facts stay in the registry (ADR-050).** Antigravity is one entry in `HOSTS`, `HOST_INFO`, `HOST_IMPORTERS`, `LIVE_MODELS` and `HOST_SETUPS`. Shared code compares no host names.
8. **The first-run notice stays out of the conversation.** Antigravity hooks can add text only to the model's context or show it as an error. `setup` prints the notice and `/memory/antigravity` shows it until the user dismisses it.

## Alternatives Considered

| Option                                                     | Rejected Because                                                                                                                                    |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Use the Antigravity Python SDK                             | It builds new agents. It cannot add memory to the user's own sessions.                                                                              |
| A long-lived Antigravity process that keeps the store open | Hooks are short commands, and the web app already owns the store.                                                                                   |
| Recall on `SessionStart`                                   | It fires before the user's prompt, so it cannot search for it.                                                                                      |
| Decide the first turn by `invocationNum == 0`              | The docs did not say whether it resets for each turn. The live check showed it does, but the transcript is a firmer source after a web app restart. |
| Install from the plain repository URL                      | It installs `main`, which holds unreleased code.                                                                                                    |
| A native `memory` tool through an MCP server               | A separate decision. The skill and the command already cover the need.                                                                              |

## Consequences

### Positive

- Antigravity CLI sessions get recall, capture, profile learning, history import and automatic backfill.
- The hook client and request checks are shared with Claude Code, so both hosts keep the same behaviour.
- A fourth host added one registry entry per table and no host-name branches in shared code.

### Negative

- Capture needs the external API. Without it, Antigravity has recall and manual memory only.
- No status line, no recall rows, no subagent memory and no compaction restore. Antigravity has no extension point for them.
- The App and the IDE are untested. They read the same plugin folder, but nobody checked that their hooks run.
- The repository is a multi-tool plugin, so `agy plugin validate --strict` always warns about the root `AGENTS.md` and `hooks/hooks.json`. CI uses a filtered `--json` check instead.

## Related

- [ADR-013](013-claude-code-host-through-hooks-and-web-app.md): the Claude Code pattern this host copies.
- [ADR-050](050-one-host-registry-and-modularity-ratchets.md): the host registry.
- [TDR-095](../tdr/095-antigravity-live-check-findings.md): live check findings.
- [Antigravity adapter](../hosts/antigravity-adapter.md) and [Antigravity history import](../import/antigravity-history-import.md).
