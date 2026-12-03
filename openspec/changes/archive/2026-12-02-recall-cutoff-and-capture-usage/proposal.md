## Why

When the reranker is on, prompt recall always injects its top results, however weak they are. `rerankedSearch` reads candidates with a similarity threshold of 0 and filters only when `thresholdAfterRerank` is set, which project recall never sets. So an unrelated prompt still pays prompt tokens for irrelevant memories.

Users also cannot see what capture costs them. Each capture attempt is recorded, but without the capture model's token usage, and the Pi path drops the usage its model reports.

## What Changes

- Add an optional global setting, `rerankerMinScore`. When it is set and the reranker succeeds, recall drops every candidate whose reranker score is below it before taking the first `maxMemories`. Recall can then inject nothing. When it is unset, search behaves exactly as today.
- Add a cutoff suggestion that sends a fixed set of sample queries and documents (no user text) to the chosen reranker and proposes a cutoff on that reranker's own scale. It runs from a **Suggest** button on the Reranker card and from `om-memory-system reranker suggest-cutoff [--save]`, so an agent can set the cutoff.
- Add the cutoff field and the **Suggest** button to the Reranker card in the web app.
- Record the capture model's token usage on each capture attempt: input, output, cache read and cache write tokens. A value the path cannot observe stays null. This covers the external API path (used by every host, including Claude Code and Antigravity), the Pi host-model path, and the OpenCode host-model path where OpenCode reports usage.
- Show capture token totals per host and model in the Diagnostics section of Settings, for the chosen period.
- No breaking change. Older records keep null token values.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `memory-reranker`: adds the optional post-rerank score cutoff and its Reranker card field.
- `capture-diagnostics`: adds token usage to capture attempt records and token totals to the diagnostics report.
- `web-settings`: the Reranker card gains the **Minimum score** field (six keys instead of five), and capture diagnostics show token totals.

## Impact

- Search: `src/services/retrieval-rerank.ts`, `src/services/reranker.ts` (scores are already returned), `src/services/client.ts`, `src/services/linked-search.ts`.
- Config: `src/config.ts`, `src/utils/reranker-settings.ts`, `src/services/settings-editable-keys.ts`, `src/services/settings-snapshot.ts`, `src/config-writer.ts`.
- Capture: `src/core/host.ts` (`CaptureAttemptDiagnostics`), `src/services/capture-diagnostics.ts`, `src/services/ai/providers/*` and `base-provider.ts` (`ToolCallResult`), `src/adapters/pi/provider.ts` (`PiAssistantReply`), `src/adapters/opencode/opencode-provider.ts` and `auto-capture-summary.ts`.
- Storage: `src/services/storage/capture-attempts.ts` gains four nullable columns in `user-prompts.db`, added on open.
- Web: `web/src/lib/components/memory/RerankerSection.tsx`, `web/src/lib/reranker-controls.ts`, `web/src/lib/settings-catalogue-memory.ts`, `web/src/lib/components/settings/DiagnosticsSection.tsx`, and translations.
- Docs: `docs/start/configuration.md`, `docs/web-ui/web-ui-memory.md`, `docs/web-ui/web-ui-settings.md`.
- No new dependency. Nothing is sent to any new server.
