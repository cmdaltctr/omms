## 1. Setup

- [x] 1.1 Run `bun install --frozen-lockfile` and `(cd web && bun install --frozen-lockfile)` in this worktree; verify `bun run check` passes before any edit.

## 2. Reranker score cutoff: setting

- [x] 2.1 Write failing tests in `tests/reranker-settings.test.ts`: `rerankerMinScore` accepts finite numbers, refuses strings and `NaN` with an error naming the key and not the value, is ignored in a project file, and `rerankSettingsFrom` maps it to `minScore` (unset when absent). Verify they fail.
- [x] 2.2 Add `rerankerMinScore` to `src/utils/reranker-settings.ts`, the global-only key list, `src/services/settings-editable-keys.ts`, `src/services/settings-snapshot.ts`, and the config writer (blank removes the key); add `minScore` to `RerankerSettings` in `src/services/reranker.ts`. Verify task 2.1 tests pass.

## 3. Reranker score cutoff: search

- [x] 3.1 Write failing tests in `tests/retrieval-rerank.test.ts`: with `minScore` 0.3, candidates below 0.3 are dropped before the `maxMemories` slice; all below gives `[]`; unset `minScore` gives today's result; reranker failure returns the similarity-threshold fallback untouched; one metadata log record with scored, kept and cutoff counts and no text. Verify they fail.
- [x] 3.2 Implement the cutoff in `rerankedSearch` using the `scores` that `rerankDocuments` already returns, on the success path only. Verify task 3.1 tests and the existing `tests/reranker.test.ts` pass.
- [x] 3.3 Add a test that prompt recall injects no memory block when the cutoff drops every candidate, through the shared search used by every host. Verify it fails before 3.2 and passes after.

- [x] 3.4 Write failing tests for a pure `suggestRerankerCutoff(scores)` in a new `src/services/reranker-cutoff.ts` and for the fixed calibration set (at least 6 queries, one match, one near miss and two unrelated documents each, no user text): separated scores give the rounded midpoint, a negative scale works, overlap gives no value. Verify they fail, then implement until they pass.
- [x] 3.5 Add `POST /api/settings/reranker/suggest-cutoff` beside the Test route, with the same guards and draft validation, returning the two scores and the suggestion. Verify with a route test that a mock server's scores produce the expected suggestion and that a server failure changes no setting.
- [x] 3.6 Add the `om-memory-system reranker suggest-cutoff [--save]` command in `src/cli/` and its help text. Verify with a CLI test: prints scores, writes `rerankerMinScore` only with `--save`, never saves when no value is suggested, exits non-zero with no reranker configured.

## 4. Capture token usage: extraction paths

- [x] 4.1 Write failing unit tests for a new pure module `src/services/ai/capture-usage.ts`: one normaliser per wire shape (Anthropic, OpenAI chat, OpenAI Responses, Gemini, Pi) and `addCaptureUsage`. Cover missing usage, string values, and summing over loop iterations. Verify they fail, then implement until they pass.
- [x] 4.2 Add optional `usage` to `ToolCallResult` and fill it in each provider under `src/services/ai/providers/`, summed over the tool-call loop; extend `CaptureAttemptDiagnostics` in `src/core/host.ts` with `usage`; set it in `src/adapters/opencode/auto-capture-summary.ts` for the external API path. Verify with provider tests that mock replies carrying usage.
- [x] 4.3 Add `usage` to `PiAssistantReply` in `src/adapters/pi/provider.ts` and record it in diagnostics. Verify with a Pi provider test whose reply carries `usage`.
- [x] 4.4 Check the installed `@opencode/client` types for usage on `ctx.generate.text`. If present, pass it through `StructuredOutputReply` into diagnostics with a test; if absent, record "no usage on OpenCode host-model path" in this file and leave the fields null. Verify `tests/opencode-capture-diagnostics.test.ts` passes. (no usage on OpenCode host-model path)

## 5. Capture token usage: storage and web

- [x] 5.1 Write failing tests in `tests/storage-capture-attempts.test.ts`: the four columns are added to an existing table without data loss, a duplicate-column race is tolerated, new records store tokens, old rows read null, and `queryCaptureAttempts` returns token sums and reported-usage counts per host, provider and model. Verify they fail, then implement in `src/services/storage/capture-attempts.ts` and `buildCaptureAttemptRecord` until they pass.
- [x] 5.2 Add a test that a malformed usage value never changes the capture outcome (`tests/capture-pipeline-diagnostics.test.ts`). Verify it passes.
- [x] 5.3 Add the **Minimum score** field, the **Suggest** button with its result and **Use this value** button, to the Reranker card (`RerankerSection.tsx`, `reranker-controls.ts`, `settings-catalogue-memory.ts`) with validation and the "may inject nothing" note, and the token totals table to `DiagnosticsSection.tsx`, with translations for every language table. Verify with web tests and a browser check of both at 1440 px and 390 px.

## 6. Docs and verification

- [x] 6.1 Update `docs/start/configuration.md` (new key and the `reranker suggest-cutoff` command), `docs/web-ui/web-ui-memory.md` (Reranker card), and `docs/web-ui/web-ui-settings.md` (token totals). Verify with Prettier on the changed files.
- [x] 6.2 Run `bun run ci:local` and read the real exit line; confirm `tests/file-size-ceiling.test.ts` and `tests/modularity-ratchets.test.ts` pass.
- [x] 6.3 Run `openspec validate recall-cutoff-and-capture-usage --strict` and the `openspec-verify-change` skill; fix every finding.

## Workflow follow-up

- Archive the change with `openspec-archive-change` before opening the pull request.
- Ask the user before commit, push, and pull request.
