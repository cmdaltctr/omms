# TDR-103: Profile block no longer gated on memory search

- **Date:** 2026-12-14
- **Status:** Accepted
- **Deciders:** OMMS maintainers
- **Tags:** retrieval, user-profile, opening-context, visible-recall

## Context

In a new or empty repository where project memory search finds nothing, OMMS injected no `<user_profile>` block at all. A user's learned preferences and workflows were therefore missing in the exact situation where cross-project context matters most. Experiment 30 Study A observed zero `<user_profile>` injections across 12 repository switches.

### Root Cause Analysis

Two gates dropped the profile whenever memory search returned no results or failed:

1. `buildRetrievalSection` in `src/core/retrieval.ts` returned `null` on `if (!search || search.results.length === 0) return null;` before calling `formatContextForPrompt`.
2. `buildFirstPromptSections` in `src/core/opening-context.ts` called `formatContextForPrompt` for the prompt section only when `promptResults.length > 0`, while the opening section passed `userId = null` so it never carried a profile.

`formatContextForPrompt` (`src/services/context.ts`) already supports formatting a profile-only `<memory_context>` section when `results` is empty and returns `""` when no block is emitted, so the gate existed only in those two callers.

## Decision

1. Update `buildRetrievalSection` (`src/core/retrieval.ts`) and `buildFirstPromptSections` (`src/core/opening-context.ts`) to call `formatContextForPrompt` with `{ results: [] }` whenever `config.injectProfile` is enabled and `tags.user.userEmail` is set, even if memory search returned no results or failed (`search === null`).
2. Pass `search?.queryVector` through so relevance-based profile selection still works when embedding succeeded and search returned zero matches, and falls back to the existing frequency/confidence order (`queryVector: undefined`) when search or embedding failed.
3. Keep all existing profile constraints unchanged: background framing, selection rules, the 25% payload share (`maxShare: 0.25`), and `null` returns for empty profiles, `injectProfile: false`, or fully private prompts.
4. Confirm that a profile-only section draws no recall row on any host: `buildRecallSummary`, `formatRecallMarkdown` (`src/core/recall-summary.ts`) and `sectionsIn`/`recalledIn` (`hooks/omms-recall-parse.js`) emit rows only for `<memory ...>` entries.
5. Guard this behaviour with regression tests in `tests/profile-without-memory-match.test.ts`.

## Consequences

### Positive

- Users receive their `<user_profile>` block in new repositories and when memory search returns no matches or fails.
- Visible recall UI stays quiet when only the profile was injected (no empty `mode=search` rows).

### Negative

- Prompts with no matching memories now spend up to 25% of the retrieval budget on the `<user_profile>` block when `injectProfile` is on and the profile is non-empty.

### Neutral

- On the first prompt of a session, a profile-only `promptSection` deducts its bytes from the remaining budget available to `openingSection`, keeping total injected context within the configured ceiling.

## Alternatives Considered

| Option                                             | Rejected Because                                                                                            |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Keep the memory-match gate                         | Leaves `<user_profile>` absent in every new repository and whenever memory search fails.                    |
| Move `<user_profile>` into an instruction block    | Changes the profile's background framing; standing rules as instructions belong in `<user-preferences>`.    |
| Always call `formatContextForPrompt` without check | Unnecessary work when `injectProfile` is off or `userEmail` is absent; skipping keeps the fast `null` path. |

## How to Recognise / Handle This Again

1. Symptom: a session in a repository with zero memories receives no `<user_profile>` block even though `injectProfile` is `true` and the active profile has items.
2. Check `buildRetrievalSection` in `src/core/retrieval.ts` and `buildFirstPromptSections` in `src/core/opening-context.ts` for any early return on `results.length === 0` or `!search` before `formatContextForPrompt`.
3. Run `bash scripts/run-tests-isolated.sh tests/profile-without-memory-match.test.ts` to verify profile-only injection, failed-search fallback, the 25% cap, private-prompt suppression and zero recall rows.

## Revisit Triggers

- If `formatContextForPrompt` changes how empty `results` or `maxShare` are packed.
- If a new host adds a recall-row parser outside `src/core/recall-summary.ts` and `hooks/omms-recall-parse.js`.

## References

- `src/core/retrieval.ts`
- `src/core/opening-context.ts`
- `src/services/context.ts`
- `src/core/recall-summary.ts`
- `hooks/omms-recall-parse.js`
- `tests/profile-without-memory-match.test.ts`
- `experiments/30-generation-user-preferences-robustness-2026-12-12/report.md`
- `openspec/changes/add-user-preferences/design.md` (D3)
