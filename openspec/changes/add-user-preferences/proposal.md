# Proposal

## Why

A user's standing rules ("always add a `Tested with:` line", "British spelling in docs") do not follow them into a new project today. The shipped `<user_profile>` is framed as background, has no confirm or retire lifecycle, and is not injected at all when project-memory search finds nothing, which is always the case in a new repository (`src/core/retrieval.ts` line 85, `src/core/opening-context.ts` lines 91 to 101).

Three experiments support a separate, learned rules file:

- Experiment 29 (`experiments/29-generation-user-persona-2026-12-08/report.md`): a per-user rules file broke about 0.2 of 7 rules in an unseen repository against 4.2 for a per-repository file, won 12 of 12 paired sequences, and cost 16 to 27% less.
- Experiment 30 (`experiments/30-generation-user-preferences-robustness-2026-12-12/report.md`): the shipped `<user_profile>` broke 5.4 of 7 rules.
- Experiment 31 (report pending merge): injecting the old profile on every prompt still lost to the rules file; confirmation needs 2 sessions, not 1; the `full` retirement guard gave 0 false retirements in 1,820 offline tries.

## What Changes

- Add a learned per-user rules file, `user-preferences.md`, with an evidence log beside it, in the active memory space's folder. Items move through candidate, confirmed and retired states. The user can edit the file by hand.
- Learn items after each settled turn on all four hosts, from the user's own messages, with the existing live-model order. A candidate is confirmed after 2 independent sessions. One explicit reversal retires an item at once, behind a guard that ignores pasted issue text and quoted material.
- Inject confirmed items as instructions in a `<user-preferences>` block, under a 400-token budget, on every session: Pi and OpenCode V2 through the system prompt on every request, Claude Code through `SessionStart` added context, Antigravity through one `pre-invocation` system message per conversation. Claude Code and Antigravity re-inject only when the confirmed set changes or the context was compacted. Confirmed rules are injected in every project of the active space whatever its language (language or tool scoping is a follow-up).
- Fix the profile gate: the `<user_profile>` block is injected when it has items, even when memory search returns nothing. Its framing and its 25% share stay as they are.
- Add four global settings (`userPreferences`, `userPreferencesConfirmSessions`, `userPreferencesTokenBudget`, `userPreferencesGuard`). A project config can turn the feature off but never on.
- Add a Preferences view in the web app's profile area, a settings card, web API routes, and a read-only `om-memory-system preferences` command.
- Treat the rules file and its evidence as profile data in space export (only with the existing profile opt-in), backup, restore and delete.
- Record ADR-068 (learned user preferences) and TDR-103 (profile block no longer gated on memory search). Add `docs/features/user-preferences.md` and update the host, configuration, web UI, CLI and memory-space guides.

No breaking change. The existing profile keeps its learning, storage and framing. The feature ships on by default with a `feat:` commit.

## Capabilities

### New Capabilities

- `user-preferences`: the learned per-user rules file: format, storage, lifecycle, learning step, retirement guard, injection block, settings, web view, CLI command, privacy and logging rules.

### Modified Capabilities

- `relevant-profile-injection`: the profile block no longer depends on a memory match.
- `opening-context`: the Claude Code first-prompt scenario allows the preferences block at `SessionStart`.
- `pi-agent-adapter`: Pi learns preferences on `agent_settled` and injects them in `before_agent_start`.
- `opencode-v2-adapter`: OpenCode V2 learns preferences on idle and injects them through the `context` hook.
- `claude-code-adapter`: `SessionStart` returns the preferences block for every source, `UserPromptSubmit` and `SubagentStart` return context when there is anything to add, and the capture route runs preference learning.
- `antigravity-adapter`: `pre-invocation` adds the preferences block once per conversation, and the capture route runs preference learning.
- `subagent-memory`: subagent sessions get the preferences block under the `subagentMemory` gate; the Antigravity subagent rewrite fires when there is anything to add.
- `memory-spaces`: each space folder holds the preferences files.
- `memory-space-export-import`: the profile opt-in also covers the preferences file and its scrubbed evidence.
- `web-settings`: a User preferences card for the four settings.

`memory-space-transfer` does not change: a transfer copies memories only and carries no profile data today, so it carries no preferences either.

## Impact

- New code: `src/core/user-preferences/` (pure lifecycle, guard, prompt, block), `src/services/user-preferences/` (store, lock, paths, settings, changed files, learning step, injection), `src/services/user-preferences-routes.ts`, `src/cli/preferences-command.ts`, a Preferences view and a settings card in `web/`.
- Changed code: `src/core/retrieval.ts`, `src/core/opening-context.ts`, `src/config.ts` (no net growth), `src/config-template.ts`, `src/utils/project-config-policy.ts`, `src/services/settings-editable-keys.ts`, `src/services/settings-snapshot.ts`, Pi and OpenCode V2 adapters, `src/services/hooks/` for Claude Code and Antigravity, `src/adapters/antigravity/hook-client.ts`, space export and backup, `src/shared/api/space-export-schemas.ts`, `src/cli/index.ts`, web routing, settings sections/catalogue and i18n tables.
- No new dependency, no new database file, no SQL outside the storage port. Model calls for learning follow `src/services/ai/live-model-choice.ts`; Claude Code and Antigravity need the external API.
- Evidence limits: the Claude Code and Antigravity injection channels are context, not system prompt, and no experiment covered them (Experiment 31 used `--append-system-prompt`). The `full` guard was measured offline with one model, never in a live session. Experiment 32 is planned to test the Claude Code route against the released version.
