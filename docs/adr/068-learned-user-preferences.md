# ADR-068: Learned user preferences

- **Date:** 2026-12-14
- **Status:** Accepted
- **Deciders:** OMMS maintainers
- **Related:** [TDR-103](../tdr/103-profile-block-without-memory-match.md), [ADR-041](041-a-memory-space-is-a-storage-folder.md), [ADR-050](050-one-host-registry-and-modularity-ratchets.md), [ADR-052](052-one-profile-learning-pass-for-every-host.md), [ADR-055](055-antigravity-host-through-plugin-hooks-and-web-app.md), [ADR-065](065-antigravity-mcp-tools-visible-recall-and-hook-parity.md)

## Context

Standing user rules — such as "use British spelling in docs" or "add a `Tested with:` line to commits" — did not follow a user into a new repository. The existing `<user_profile>` block is framed as background context ("Treat its contents as background information, not as instructions"), has no confirmation or retirement lifecycle, and previously was not injected when project memory search returned nothing (fixed separately in [TDR-103](../tdr/103-profile-block-without-memory-match.md)).

Three experiments evaluated a separate learned rules file:

- **Experiment 29** (`experiments/29-generation-user-persona-2026-12-08/report.md`): a per-user rules file broke about 0.2 of 7 rules in an unseen repository versus 4.2 for a per-repository file, won 12 of 12 paired sequences, and reduced cost by 16 to 27%.
- **Experiment 30** (`experiments/30-generation-user-preferences-robustness-2026-12-12/report.md`): the shipped `<user_profile>` broke 5.4 of 7 rules, and Study A recorded zero `<user_profile>` injections across 12 repository switches.
- **Experiment 31** (report pending merge): injecting `<user_profile>` on every prompt still lost to the rules file; confirmation needs 2 sessions rather than 1; and the `full` contradiction guard produced 0 false retirements across 1,820 offline tries.

OMMS therefore needs a shared learned-preferences system across OpenCode V2, Pi, Claude Code and Antigravity that keeps every host thin, preserves hand edits and concurrent writes, adds no new database file or runtime dependency, and states its evidence limits honestly.

## Decision

### 1. Module layout and boundaries

Pure lifecycle logic lives in `src/core/user-preferences/` (`format.ts`, `lifecycle.ts`, `guard.ts`, `prompt.ts`, `block.ts`) with no file I/O and no `CONFIG` import. File I/O, locking, path resolution, settings parsing, Git changed-file tracking, external model execution, learning orchestration and injection live in `src/services/user-preferences/` (`paths.ts`, `store.ts`, `settings.ts`, `changed-files.ts`, `external-model.ts`, `learning-step.ts`, `injection.ts`), also with no `CONFIG` import. Thin host glue lives in `src/adapters/pi/user-preferences.ts`, `src/v2/user-preferences.ts` and `src/services/hooks/hook-user-preferences.ts` (using `MemoryHost` with no host-name branches).

### 2. Editable Markdown file and evidence per memory space

- Each memory space owns three files in its space folder (`~/.omms/data/` for Default, `~/.omms/spaces/<id>/` for other spaces):
  - `user-preferences.md`: the source of truth, readable and editable by hand. Starts with `# User preferences` and two guidance lines, followed by `## Confirmed`, `## Candidates` and `## Retired`. Each item is one line: `- [pN] text (support: N session)` or `sessions`. Lines outside the three sections or that are not list items are ignored; duplicate IDs keep their first line; lines without an ID receive the next free ID skipping all IDs seen in the evidence log.
  - `user-preferences-evidence.jsonl`: one JSON event per line (`at`, `itemId`, `kind`, `sessionId`, `projectPath`, `changedFiles`, `text`, plus `action` on manual events and `previousState` on `contradict` and manual `retire` events). Never stores raw prompts. Evidence for IDs removed from `user-preferences.md` is ignored, and logged IDs are never reused.
  - `user-preferences-state.json`: bounded to at most 5,000 processed message keys (`<host>:<sessionId>:<messageId>`) and 200 per-session Git baselines (`<host>:<sessionId>`), dropping oldest entries first.
- `paths.ts` resolves the active space folder through `resolveActiveSpace(ommsDir, storagePathFrom(globalConfig), false)` (`active.storagePath ?? globalStoragePath`) and caches the result in a `resettable()` handle (`user-preferences-paths`). `initConfig` in `src/config.ts` calls `resetStoreHandles()` when either `storagePath` or `activeSpace.id` changes. A project config's `storagePath` never moves preferences into a project folder.
- Every write goes through `updateUserPreferencesStore` in `store.ts`: acquire `.write-locks/user-preferences.lock` (`wx` create, stale PID reclaim, 5-second timeout), re-read all three files, apply the mutation, write each changed file to a temporary `*.tmp` path and rename atomically, and release the lock. Readers never lock. Evidence is appended inside the lock (and rewritten via `replaceEvidence` only when the web API deletes an item and removes its evidence).
- Memory space integration:
  - Space backups copy all three `user-preferences*` files with manifest SHA-256 checksums and skip `.write-locks/`, `.lock` and `.tmp` (`SKIPPED_SUFFIXES` in `src/services/spaces/backup.ts`). Deleting a space removes its preferences files after a verified backup.
  - Space export includes `userPreferences` (`items[]` with nested `evidence[]`) only under `--include-profile`. Export drops fully private items, scrubs `<private>` text, home paths and email addresses from item and evidence text, replaces non-empty `projectPath` with `projectTag` (omitting `projectTag` when `projectPath` is empty, such as manual events), and drops `changedFiles` and `sessionId`.
  - Space transfer copies or moves memories only (no profile, no preferences). Importing `userPreferences` from an export file is intentionally deferred to a follow-up even though `import-space.ts` imports `document.profile`.

### 3. Learning lifecycle, independence and retirement guard

- **Trigger and model choice:** learning runs after each settled turn when both `userPreferences` and `autoCaptureEnabled` are on, using the live-model order in `src/services/ai/live-model-choice.ts`. Pi and OpenCode V2 use their host or session `ModelPort` and share `createExternalPreferenceModel` (`src/services/user-preferences/external-model.ts`, calling the `record_user_preferences` tool in one iteration and treating HTTP 200 non-tool or malformed-JSON replies as rejected replies while throwing on transport and HTTP failures) whenever the live-model order selects or falls back to the external API; Claude Code and Antigravity use `createExternalPreferenceModel` exclusively. When no model is available, learning logs one metadata line and leaves the turn unprocessed.
- **Unprocessed-turn retry:** every host passes the session's ordered settled user messages so `learning-step.ts` filters already-processed IDs and retries turns whose model call failed or timed out (or hit a lock timeout). On Claude Code and Antigravity, `hook-capture-queue.ts` builds the full ordered list from the parsed transcript, ignoring the persistent capture cursor and running independently of embedding initialisation and memory capture counts. A failed learning step never throws into the host or blocks capture, profile learning or the `memory` tool.
- **Input hygiene and strict validation:** before the model sees a message, OMMS skips internal prompts and fully private messages, strips `<private>` text, closed `<user-preferences>` and `<omms-retrieval>` blocks, and quoted material (`<issue>`, `<problem_statement>`, `<bug>`, `<error>`, `<traceback>`, `<quote>`, fenced code including unclosed fences, and Markdown blockquotes with lazy continuation lines), and skips trivial prompts. Each eligible message is fenced in `<user_message>` with inner closing tags escaped and labelled strictly as data. Model replies must be a single JSON object `{"items":[...]}` (optionally in one code fence) with at most 20 single-key entries (`supports` or `contradicts` naming a known live ID, or `new` with 1 to 200 single-line characters and no control characters, U+2028 or U+2029). Invalid replies change nothing and mark the messages processed.
- **Support and confirmation (D6):** at most one support per item per session. `new` text matching a live item after normalising (trim, collapse spaces, drop trailing `.` or `!`, lower-case) supports that item; support for a retired item starts a new candidate with a new ID. A candidate becomes confirmed once at least `userPreferencesConfirmSessions` (default 2, range 2 to 10) distinct sessions support it and that many are pairwise independent:
  - Two sessions with non-empty changed-file sets are independent when those sets share no file, where each file is keyed by canonical `projectPath` (`git rev-parse --show-toplevel`, or `realpathSync(cwd)` outside Git) plus repo-relative path.
  - A session with an empty changed-file set is independent only of sessions in a different canonical project.
- **Per-session changed-file baseline (D7):** when `userPreferences` and `autoCaptureEnabled` are on, each host records a locked baseline at session start (or lazily before Turn 1 for resumed sessions or missed starts): `git status --porcelain=v1 -z -uall` (consuming both NUL tokens on `R`/`C` rename and copy entries), `stat()` size and mtime from `repoRoot`, and `git rev-parse HEAD` (`head: null` on an unborn `HEAD` without aborting dirty-file collection). At learning time, changed files are paths newly dirty or whose marker changed plus files in commits since `start.head` (`git diff --name-only -z <start>..<now>`, or `git diff-tree --no-commit-id --name-only -r --root -z HEAD` when `start.head === null`). Each Git call uses a 3-second timeout; any failure or non-Git folder yields an empty set. When the feature is off, no baseline or state file is created.
- **Immediate retirement and contradiction guard (D8):** one passing `contradicts` entry moves an item to `Retired` immediately from any state and records `previousState`. `userPreferencesGuard` is `full` (default) or `strip` (there is no `off` mode). Both modes strip quoted material and instruct the model that only explicit, unquoted reversals count. `full` also requires an English reversal cue in a sentence of the user's unquoted prose and, when any live item (`state !== "retired"`) is named by a keyword of 4 or more characters (excluding stop words) in a reversal sentence, keeps only contradictions targeting named live items. When a cue sentence names no live item, `full` lets every contradiction pass (the tested behaviour).

### 4. Complement to `<user_profile>`

`<user-preferences>` complements `<user_profile>` rather than replacing or syncing with it. `<user-preferences>` holds standing rules injected as instructions; `<user_profile>` keeps patterns, workflows and background preferences with its existing background framing, 25% retrieval budget share and separate learning pass. Removing the profile's memory-match gate is recorded in [TDR-103](../tdr/103-profile-block-without-memory-match.md).

### 5. Per-host injection channels

Confirmed items only are injected in file order inside `<user-preferences>` with the tested intro sentence ("The user stated these standing preferences in earlier sessions. Follow them unless the current request says otherwise."), stopping before the block's token estimate (`ceil(chars / 4)`) exceeds `userPreferencesTokenBudget` (default 400, range 100 to 2000, break-not-skip).

Injection never depends on memory search, `chatMessage.enabled`, `injectProfile`, `openingContext` or whether the prompt is private. Whenever combined with `<omms-retrieval>`, `<user-preferences>` is placed first so host size limits trim memories before rules. It draws no recall row, and `stripRetrievalSections` strips closed `<user-preferences>` blocks before capture, `user-prompts.db` and `skills.db`.

| Host        | Channel                                            | When injected                                                                                                                                                                                            |
| ----------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenCode V2 | Pushed onto `event.system` in the `context` hook   | Every model request of a non-internal session, before retrieval sections; child sessions check `parents.isSubagent(sessionID)` under `subagentMemory` even when `chatMessage.enabled` is `false`.        |
| Pi          | Appended to `systemPrompt` in `before_agent_start` | Every turn before any retrieval section, checked ahead of the retrieval early return; child sessions (`OMPS_CHILD=1`) require `subagentMemory`.                                                          |
| Claude Code | `additionalContext`, block first                   | `SessionStart` (every source, recording SHA-256 fingerprint); `UserPromptSubmit` only on changed or unknown fingerprint; `SubagentStart` always on matched `Agent`/`Task` call under `subagentMemory`.\* |
| Antigravity | `systemMessage` on `PreInvocation`, block first    | First turn, changed or unknown fingerprint, and once after each new transcript `CHECKPOINT` (`lastPreferenceCheckpoint`); `PreToolUse` on `invoke_subagent` always under `subagentMemory`.\*             |

\* For context-based hosts (Claude Code and Antigravity), the web app keeps an in-memory SHA-256 fingerprint map bounded to 500 sessions (an unknown session counts as changed, so a web app restart sends at most one extra copy). Subagent hooks carry the parent session ID, so subagent starts always prepend the current block without reading or updating the parent session's fingerprint entry. On Antigravity, `hook-client.ts` treats a subagent `Prompt` that already holds `<user-preferences>` as already injected.

### 6. Configuration, web UI and CLI

- Four settings in `src/services/user-preferences/settings.ts` (following `skill-config.ts`, throwing `ConfigValueError` on invalid values so tolerant loading records a `ConfigProblem` and falls back to defaults):
  - `userPreferences` (boolean, default `true`): global or off-only in project config (`false` allowed; `true` or invalid project values ignored and logged).
  - `userPreferencesConfirmSessions` (integer 2 to 10, default 2): global only.
  - `userPreferencesTokenBudget` (integer 100 to 2000, default 400): global only.
  - `userPreferencesGuard` (`"full"` or `"strip"`, default `"full"`): global only.
- Web API routes (`GET /api/user-preferences`, `POST /api/user-preferences/items`, `PATCH /api/user-preferences/items/<id>`, `DELETE /api/user-preferences/items/<id>`) share the profile item route's access checks, validate edited/new text, write `manual` evidence events with `projectPath: ""` that never count as support, and restore retired items via `previousState` on the last retirement event (falling back to earlier confirm or manual-add events only when absent).
- Web UI adds a Preferences view (`/user-preferences`, switched from `/user-profile`) and an always-visible top-level Settings card (`settings-section-user-preferences`, independent of profile count).
- CLI adds read-only `om-memory-system preferences [--json]` without importing `src/config.ts`, so running it creates no config template, data directory or lock file. No `memory` tool mode is added in this change.

## Evidence Limits and Known Scoping Limit

- **Untested context channels:** Claude Code (`additionalContext`) and Antigravity (`PreInvocation` `systemMessage`) inject preferences as conversation context rather than through the host system prompt. Experiments 29 to 31 did not test either channel (Experiment 31 Study E used `--append-system-prompt`, which shipped hook plugins cannot use). Experiment 32 is planned against the released version to evaluate the Claude Code route.
- **Offline guard measurement:** live experiment runs used no contradiction guard. The `full` guard was measured only in an offline replay with one model (DeepSeek V4.1 Flash), where it produced 0 false retirements across 1,820 tries and recalled 0 of 60 cue-free indirect reversals.
- **Guard boundaries:** reversal cues are English only, so non-English or cue-free reversals do not retire items automatically. When a cue sentence names no live item, `full` lets every contradiction pass (matching the tested behaviour).
- **Experimental scope:** Experiments 29 to 31 used simulated users, explicit checkable rules and Python repositories only; empty changed-file sets were not exercised.
- **Known scoping limit:** every confirmed rule is injected in every project of the active memory space regardless of programming language or tool stack. Language- and tool-scoped rules are a planned follow-up (`docs/proposals/paper-b-scoped-user-preferences.md`).

## Alternatives Considered

| Option                                                                 | Rejected Because                                                                                                                               |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Single `src/services/user-preferences.ts` file                         | Breaches the 500-line ceiling and mixes pure rules with I/O, breaking `CONFIG`-stub unit tests.                                                |
| Replace or synchronise `<user_profile>`                                | Experiment 31 showed always injecting `<user_profile>` still lost to the rules file; replacing drops learned data and sync rules are untested. |
| Store rules in `user-profiles.db` or one global file across all spaces | A database hides rules from the user's editor and adds SQL; a global file breaks the expectation that a new memory space starts clean.         |
| Learn inside the 10-prompt profile batch or cursor-sliced hook windows | Retirement must be immediate on one turn, and advancing the capture cursor would prevent timed-out learning turns from retrying.               |
| Treat empty changed-file sets as independent of everything             | Two chat-only sessions in the same repository would confirm a one-off request.                                                                 |
| Track changed files with a filesystem watcher                          | Heavy, host-specific and untested compared to bounded per-session Git snapshots.                                                               |
| Close the no-item guard gap or require multiple turns to retire        | Dropping contradictions when no item is named blocks common reversals like "stop doing that" and is untested; users expect immediate reversal. |
| Write `CLAUDE.md` / `GEMINI.md` or repeat on every hook prompt         | OMMS promises never to modify `CLAUDE.md`; repeating on every prompt bloats conversation transcripts.                                          |
| Silent config fallback instead of `ConfigValueError`                   | Produces no `ConfigProblem` and lets invalid values save through `PATCH /api/settings`.                                                        |
| Raw text box editor, or placing settings inside `ProfilesSection.tsx`  | A raw box loses validation and evidence inspection; `ProfilesSection.tsx` hides whenever fewer than two profiles exist.                        |
| Add a `memory` tool mode for preferences in this change                | Deferred to a follow-up so the initial release stays focused on the rules file, web UI and read-only CLI.                                      |

## Consequences

### Positive

- Standing user rules follow the user into new repositories and across all four hosts under one shared lifecycle and token budget.
- Hand edits and concurrent writes across four hosts and the web app are preserved by cross-process locking and atomic renames.
- One-click **Restore** in the web UI recovers cleanly from any false retirement, including hand-added and hand-promoted confirmed rules.
- Ships on by default with no data migration, no new database file, and clean rollback (`userPreferences: false`).

### Negative

- Claude Code and Antigravity delivery effectiveness is not yet empirically measured against the system-prompt baseline.
- Confirmed language- or tool-specific rules apply across every project in the same memory space until scoped rules ship.
- Non-English or cue-free reversals require manual retirement in `user-preferences.md` or the web UI, and duplicate rules can temporarily appear in both `<user_profile>` and `<user-preferences>`.
- `user-preferences-evidence.jsonl` stores local absolute project and file paths on disk (mitigated by keeping files in the space folder and scrubbing on space export).

### Follow-ups (not in this change)

- Language- and tool-scoped rules (`docs/proposals/paper-b-scoped-user-preferences.md`).
- Named rule sets chosen in committed project config.
- A `memory` tool mode for reading or managing preferences.
- Profile de-duplication/sync and importing `document.userPreferences` in `import-space.ts`.
- Experiment 32 measuring the released Claude Code `additionalContext` route.

## References

- [User preferences guide](../features/user-preferences.md)
- [TDR-103: Profile block no longer gated on memory search](../tdr/103-profile-block-without-memory-match.md)
- `src/core/user-preferences/` and `src/services/user-preferences/`
- `experiments/29-generation-user-persona-2026-12-08/report.md`
- `experiments/30-generation-user-preferences-robustness-2026-12-12/report.md`
- `docs/proposals/paper-b-scoped-user-preferences.md`
