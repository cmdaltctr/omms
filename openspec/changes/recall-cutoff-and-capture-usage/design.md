## Context

See proposal.md, Why. The relevant code today:

- `rerankedSearch` (`src/services/retrieval-rerank.ts`) reads up to `RERANKER_POOL_SIZE` (50) candidates with a threshold of 0, and calls `rerankDocuments`. That function already returns `{ ordered, scores }`, but `rerankedSearch` ignores `scores`. Only `thresholdAfterRerank` (memorisation recall) filters after reranking, and it compares the cosine `similarity`, not the reranker score.
- Capture attempts go through `CaptureAttemptDiagnostics` (`src/core/host.ts`), then `buildCaptureAttemptRecord` (`src/services/capture-diagnostics.ts`), then the log record and the `capture_attempts` table in `user-prompts.db` (`src/services/storage/capture-attempts.ts`). There are three extraction paths:
  1. External API: `provider.executeToolCall`, which returns `ToolCallResult`. The Anthropic and OpenAI Responses providers declare `usage` in their reply types but do not pass it on.
  2. Pi host model: `completeWithTimeout` returns `PiAssistantReply`. Pi's `Usage` type (`input`, `output`, `cacheRead`, `cacheWrite`) is on the real reply, but OMMS's narrow interface drops it.
  3. OpenCode host model: `generateStructuredOutput` calls `ctx.generate.text`. OMMS reads only `.text` today.
- Claude Code and Antigravity capture only through the external API, in the web app.

## Goals / Non-Goals

**Goals:**

- Let recall return nothing when no candidate clears a reranker score the user chose.
- Record capture token counts wherever the model reports them, and show totals per model.

**Non-Goals:**

- No default cutoff value. Reranker scores are on different scales per model and server, so OMMS cannot pick a safe default. The suggestion (decision 8) helps the user or an agent choose one.
- No price or cost estimate. Rate cards change and differ per provider, so the web app shows tokens only.
- No change to the candidate pool size (stays 50) or `maxMemories`.
- No token usage for the coding agent's own turns. This change covers the capture model only.

## Decisions

1. **The cutoff compares reranker scores, in `rerankedSearch`.** `rerankedSearch` will zip `ordered` with `scores` and drop candidates below `rerankerMinScore` before the `maxMemories` slice, on the success path only. Alternative: reuse `similarityThreshold` after reranking. Rejected, because cosine similarity and reranker scores are different scales, and the existing `thresholdAfterRerank` stays as it is for memorisation recall.
2. **The cutoff travels inside `RerankerSettings`.** `rerankSettingsFrom` reads `rerankerMinScore` into an optional `minScore` field, so every caller of the shared search gets it without new plumbing, and `retrieval-rerank.ts` stays free of `CONFIG`. Alternative: a new `RerankedSearchOptions` field set by each caller. Rejected, because callers would have to remember it, and that breaks the host-parity rule.
3. **Global only, like the other reranker keys.** `rerankerMinScore` joins the global-only reranker keys in `src/utils/reranker-settings.ts` and `settings-editable-keys.ts`, so a project file cannot change recall behaviour silently. It is accepted as any finite number. Blank in the web app removes the key.
4. **One shared usage shape.** A new `CaptureTokenUsage` type in `src/core/host.ts` holds `{ inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens }`, each `number | null`. `CaptureAttemptDiagnostics` gains an optional `usage`. A pure helper `addCaptureUsage(a, b)` sums usage across calls in one attempt, so a tool-call loop with several iterations reports the total. A null part stays null only when every call left it null.
5. **Each path maps its own fields.** A small pure normaliser per provider shape turns raw usage into `CaptureTokenUsage`, and returns null for any non-finite or non-numeric value:
   - Anthropic: `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`.
   - OpenAI chat: `prompt_tokens`, `completion_tokens`, `prompt_tokens_details.cached_tokens`; cache write stays null.
   - OpenAI Responses: `input_tokens`, `output_tokens`, `input_tokens_details.cached_tokens`.
   - Gemini: `usageMetadata.promptTokenCount`, `candidatesTokenCount`, `cachedContentTokenCount`.
   - Pi: `usage.input`, `usage.output`, `usage.cacheRead`, `usage.cacheWrite`.
   - OpenCode: whatever `ctx.generate.text` returns. If it returns no usage, all four stay null.

   The providers add an optional `usage` to `ToolCallResult`. MiniMax and OrcaRouter follow their wire format: OpenAI chat shape where they use it, null otherwise.

6. **Four nullable columns, added on open.** `capture_attempts` gains `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens` (INTEGER, nullable). The `database()` preparation step adds any missing column with `ALTER TABLE ... ADD COLUMN`, after it reads `PRAGMA table_info`. Existing rows read as null. Alternative: a new usage table. Rejected, because usage belongs to one attempt and the existing retention and space-reset rules then cover it for free.
7. **Totals come from the same diagnostics query.** `queryCaptureAttempts` adds a `usage` group: per host, provider and model, the `SUM` of each column and `COUNT(input_tokens)` as attempts that reported usage. `/api/settings/diagnostics` returns it unchanged. `DiagnosticsSection` renders one more table.

8. **The cutoff suggestion uses a fixed calibration set, not user memories.** Sending real memories would need relevance labels OMMS does not have, and would send private text to a server the user may only be testing. A fixed set of coding-project queries, each with one match, one near miss and unrelated documents, gives each reranker's own score range. The midpoint between the lowest match and the highest non-match is a starting value on that reranker's scale. Alternative: a fixed number per known model. Rejected, because it covers only models OMMS has seen. The suggestion shares the Test route's draft validation and guard rules (`src/services/reranker-test.ts`), and the same pure function serves the web route and the `reranker suggest-cutoff` command, so an agent can set the cutoff without the web app.

## Risks / Trade-offs

- [A user sets a cutoff too high and recall goes quiet] → The card states that recall may inject nothing. The cutoff log record shows how many candidates it dropped, so the user can lower it.
- [`ctx.generate.text` in OpenCode V2 may not expose usage] → The spec allows null. Task 4.4 checks the installed `@opencode/client` types and records the answer. No spec change is needed either way.
- [`src/config.ts` and other files sit at the file-size ceiling] → The new key goes through `src/utils/reranker-settings.ts`, and normalisers live in a new `src/services/ai/capture-usage.ts`. Task 6.2 checks `tests/file-size-ceiling.test.ts`.
- [Tests that stub `../src/config.js` lack the new key] → The cutoff is read through `rerankSettingsFrom(config)` with an optional field, so a stub without it means "no cutoff".
- [An `ALTER TABLE` race between two processes] → The add-column step tolerates a "duplicate column" error and treats it as success.

## Migration Plan

No user action. On first open after the upgrade, the store adds the four columns. Old rows show null tokens and do not count towards "reported usage". Rollback: an older version ignores the extra columns, because it names its columns in every `INSERT` and `SELECT`.
