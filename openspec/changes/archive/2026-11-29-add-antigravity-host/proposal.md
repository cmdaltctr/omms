# Proposal: Add Google Antigravity as the fourth host

## Why

The user works in Google Antigravity (App, CLI `agy` and IDE) next to Pi, OpenCode and Claude Code. Antigravity sessions get no project memory today, and their turns are never captured, so the shared store misses that work.

Antigravity now ships a plugin system with lifecycle hooks (`SessionStart`, `PreInvocation`, `Stop`), skills and a per-conversation `transcript.jsonl`. This is the same shape the Claude Code adapter uses, so OMMS can add Antigravity without an Antigravity SDK.

## What Changes

- Add the host id `antigravity` to the host registry (`HOSTS`, `HOST_INFO`, `HOST_IMPORTERS`, `LIVE_MODELS`). Antigravity uses the external API only, the same as Claude Code: hooks cannot call the session model.
- Add an Antigravity plugin: a `plugin.json` manifest, a `hooks.json` with `SessionStart`, `PreInvocation` and `Stop` hooks, and the existing `omms-memory` and `omms-remember` skills. One install in `~/.gemini/config/plugins/omms/` serves the App, the CLI and the IDE.
- Add an Antigravity hook client (`om-memory-system antigravity-hook <event>`) in `src/adapters/antigravity/`. Like the Claude Code hook client, it loads no store and sends each event to the web app, which does the memory work.
- `PreInvocation` adds the memories that match the user's prompt once per user turn, as an injected `systemMessage`. The first prompt also gets the opening section when `openingContext` is on.
- `Stop` sends the transcript path to the web app, which captures the new turns through the shared capture pipeline and the capture retry queue.
- Add history import for Antigravity: `om-memory-system import-antigravity-history`, a web import, and automatic backfill. The reader takes past conversations from `~/.gemini/antigravity*/brain/<id>/.system_generated/logs/transcript.jsonl`.
- Add Antigravity to `setup` and `doctor`. `setup` installs the plugin with `agy plugin install`.
- Add an Antigravity card and the `/memory/antigravity` view to the web app. The overview shows five cards: Pi, OpenCode, Claude Code, Antigravity and Shared.
- Manual memory operations in Antigravity run through the `omms-memory` skill and `om-memory-system memory`, the same fallback Claude Code uses without its tool.

Not in this change: a status line, fold rows for recalled memories, subagent memory, and a native `memory` tool through an MCP server. Antigravity has no UI extension point for the first two. The MCP tool is a separate decision (see design).

## Capabilities

### New Capabilities

- `antigravity-adapter`: Antigravity plugin, hook client, per-turn recall, capture, setup and the memory skill path.
- `antigravity-history-import`: reading past Antigravity transcripts, the import command, web import and automatic backfill.

### Modified Capabilities

- `web-memory-hosts`: the overview shows an Antigravity card, and `/memory/antigravity` is a host view.
- `host-setup`: `setup` and `doctor` find Antigravity and install through `agy plugin install`.

## Impact

- Shared code: `src/shared/hosts.ts`, `src/importer/host-importers.ts`, `src/services/ai/live-model-choice.ts`, help text in `src/cli/index.ts`, `src/cli/host-setups.ts`, `src/services/web-server.ts` routes for the hook API.
- New code: `src/adapters/antigravity/` (hook client, setup), `src/importer/antigravity-reader.ts`, `src/importer/antigravity-conversation.ts`, `src/importer/antigravity-import.ts`, hook API routes next to `src/importer/claude-hook-api.ts`.
- Plugin files: `.antigravity-plugin/plugin.json` and a root `hooks.json`; `package.json` `files` and `scripts/verify-package.mjs`.
- Web app: the 9 per-host records under `web/src/lib/`, host cards, the avatar and the i18n tables.
- Tests: `tests/host-registry.test.ts`, the boundary tests, and new reader, hook client and hook API tests.
- Docs: new `docs/hosts/antigravity-adapter.md` and `docs/import/antigravity-history-import.md`, `docs/README.md`, `docs/development/shared-core.md`, `README.md`, `CLAUDE.md` and `CONTRIBUTING.md` (three hosts becomes four).
- No new dependency. No Antigravity SDK. Antigravity files are read only; OMMS never writes to `~/.gemini/antigravity*/`.
