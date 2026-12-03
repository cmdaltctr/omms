# TDR-095: Antigravity live check findings

**Date:** 2026-11-29
**Status:** Accepted
**Deciders:** Aizat Hawari
**Tags:** antigravity, hooks, plugins, setup, memory-command, live-check

## Context

The `add-antigravity-host` change was built from the Antigravity docs. A live check with `agy` 1.5.19 and 1.5.20 in a scratch `HOME` found four facts that the docs do not state, and two of them were bugs in the first build.

### Root Cause Analysis

1. **Transcript file.** Hooks name `transcript_full.jsonl` in `transcriptPath`, not `transcript.jsonl`. Both files exist. In `transcript.jsonl`, tool call inputs are JSON-encoded strings and long fields can be cut.
2. **Memory command host.** `om-memory-system memory` stored every memory with host `claude-code`. An Antigravity agent runs the command through `run_command`, so its manual saves had the wrong host. `agy` sets `ANTIGRAVITY_CONVERSATION_ID` and `ANTIGRAVITY_AGENT` for the commands its agent runs.
3. **Stale source label.** `agy plugin list --json` reports a `source` for each plugin. When `agy plugin install` replaces an existing plugin, 1.5.19 kept the old label. A user who once ran `agy plugin import claude` kept `source: claude-code` after `setup` installed the Antigravity plugin, so `setup` and `doctor` reported it as not set up.
4. **Install source and updates.** `agy plugin install https://github.com/cmdaltctr/omms` installs the default branch `main`. The `/tree/stable` form installs the `stable` branch. `agy` updates Marketplace plugins only. A plugin installed from GitHub is a git clone that nothing updates.

## Decision

1. The reader uses `transcript_full.jsonl` and falls back to `transcript.jsonl`. The capture path rule accepts both names.
2. `HOST_INFO` gains `commandEnv`: the variable a host sets for its agent's commands (`ANTIGRAVITY_CONVERSATION_ID` for Antigravity, `null` for the others). The `memory` command takes its host from the first host whose variable is set, and `claude-code` otherwise.
3. `setup` and `doctor` decide that OMMS is set up when the listed `omms` plugin folder holds `.antigravity-plugin/plugin.json`. The `source` label does not decide.
4. `setup` installs from `https://github.com/cmdaltctr/omms/tree/stable`. The `SessionStart` hook reinstalls from `stable` in the background when npm `latest` is newer than the plugin.

## Consequences

### Positive

- Manual saves from Antigravity carry host `antigravity`, so host filters and counts are right.
- `setup` and `doctor` agree with what the plugin folder holds.
- Antigravity users get released code only, and get each release without a manual step.

### Negative

- A plugin installed before the release with the `stable` branch has no Antigravity manifest. It shows as not set up until the release moves `stable`.

## Verification

- `tests/cli-memory.test.ts`: a save with `ANTIGRAVITY_CONVERSATION_ID` set has host `antigravity`.
- `tests/antigravity-setup.test.ts`: a `claude-code` label with the manifest reads as set up.
- Live: a memory the agent saved through the skill had host `antigravity`; `doctor` passed after an install over `stable`; the self-update replaced the plugin with the `stable` branch in the background.

## Related

- `openspec/changes/add-antigravity-host/`
- [Antigravity adapter](../hosts/antigravity-adapter.md)
- [ADR-050](../adr/050-one-host-registry-and-modularity-ratchets.md)
- [ADR-055](../adr/055-antigravity-host-through-plugin-hooks-and-web-app.md)
