# Proposal

## Why

OMMS embeds stored memories and search queries in a text format that does not match the model. The default model, `Xenova/nomic-embed-text-v1`, is trained to read `search_document: ` before stored text and `search_query: ` before a query. The default `embeddingUseTaskPrefixes` is `false` (`src/config.ts`), so both are embedded bare. When a user turns the setting on, `applyEmbeddingTaskPrefix` in `src/services/embedding.ts` adds the same Nomic strings to every model, including Qwen3-Embedding. Qwen3-Embedding wants an `Instruct: <task>` line and a `Query:` label on queries only, and nothing on documents. OMMS has no code for that.

The threshold default makes this harder to fix. `src/utils/threshold-default.ts` gives 0.5 to `qwen3-embedding:0.6b` and its aliases, measured with bare text in Experiments 24 to 26, and 0.6 to every other model. The 0.6 value is marked as not measured.

An offline embedding replay of the Experiment 29 and 30 memory stores (2026-12-14, held with the experiment archives; one deterministic pass, no cost) counted the share of later same-repository searches that returned at least one memory, for three experiment arms:

| Model and format         | Arm 1 | Arm 2 | Arm 3 |
| ------------------------ | ----- | ----- | ----- |
| Nomic, bare (shipped)    | 82.5% | 83.2% | 88.9% |
| Nomic, with prefixes     | 66.2% | 61.2% | 66.7% |
| Qwen3, bare              | 39.4% | 38.4% | 38.9% |
| Qwen3, query instruction | 50.6% | 50.7% | 53.7% |

The right format does not simply return more. At the current thresholds bare Nomic returns more memories than Nomic with prefixes, and the replay did not grade relevance. A format change alone could make search worse or better, and nobody knows which. The fix needs a relevance measurement as well as a format change.

Two more faults make a format change unsafe today. The staleness check in `src/services/storage/maintenance/migration-service.ts` compares only the stored model name and vector size, so a format change is not detected and stored vectors would silently mix formats. Profile vectors (the `centroid` and `anchor` of each profile item in `user-profiles.db`) are never re-embedded, not even when the model changes.

## What Changes

- Replace the single Nomic prefix table with a per-model **text format table**. Each known model family has a query format and a document format: Nomic uses `search_query: ` and `search_document: `; Qwen3-Embedding uses an instruction line on queries and nothing on documents. A model not in the table keeps today's bare text.
- Add `embeddingTextFormats`, a global-only map from model name to a format, so a user can override the format for one model.
- Mark each table entry as automatic or opt-in. An entry becomes automatic only when its threshold has been measured. In this change both new entries start as opt-in, so a user who does nothing keeps today's vectors, results and thresholds.
- Record the document format of stored vectors beside the model name and vector size, in each memory shard and in `user-profiles.db`. The staleness check compares it, and a format change starts the existing re-embed path.
- Extend the re-embed path to profile vectors, for a format change and for a model change.
- Make the threshold default follow the model and its text format. A value enters the threshold table only with a recorded measurement. An unmeasured format falls back to the same model's bare value, then to 0.6.
- Measure relevance for Nomic with prefixes and for Qwen3 with the query instruction, with the Experiment 24 to 26 method, before any value or automatic switch ships.
- Show the text format in the Embedding card, with an opt-in to the recommended format that goes through the existing Test, Apply and re-embed flow.
- Compare the format, as well as the model and size, before a linked space is searched and before a copy between spaces reuses vectors.
- **BREAKING (small):** `embeddingUseTaskPrefixes` becomes global-only and deprecated. A project file that sets it is ignored with a log line, like other global-only keys. A global `true` keeps working as a Nomic-format override for the configured model, with a config notice, so no stored vector changes meaning on upgrade.

The text format is shared code, so OpenCode V2, Pi, Claude Code and Antigravity all get it in the same release.

Whether existing users switch format on upgrade is an owner decision. The options and a recommendation are in `design.md` under Open Questions.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `embedding-settings`: per-model text formats, the user override, the format marker on stored vectors, the rule for stores with no marker, profile vectors in the staleness check and the re-embed, and the deprecated prefix switch.
- `memory-context-controls`: the `similarityThreshold` default follows the model and its text format, and a value ships only with a measurement. Added as new requirements, because the existing memory limits requirement is too long to modify under `--strict` (see `design.md`, decision 9).
- `web-settings`: the Embedding card shows the text format and offers the recommended format as an opt-in; the threshold row says when its default is not measured for the format.
- `linked-memory-spaces`: a linked space with another text format is skipped with a re-embed warning.
- `memory-space-transfer`: a copy reuses stored vectors only when the text format also matches.

## Impact

- **Code**: `src/services/embedding.ts` (format table, `applyEmbeddingTaskPrefix`, `embeddingSettingsSignature`), a new pure module for the format table beside `src/utils/threshold-default.ts`, `src/utils/threshold-default.ts` (keyed by model and format), `src/config.ts` and `src/config-template.ts` (new key, deprecated key), `src/utils/project-config-policy.ts` (allowlist), `src/services/storage/active-space-access.ts` (format-override reader, with `tests/store-settings-reader.test.ts` updated), `src/services/turso/shard-manager.ts` (marker on new shards), `src/services/storage/maintenance/migration-service.ts` (compare, `profileMismatch`, and re-embed), the profile store in `src/services/storage/profiles/` (marker and centroid rewrite), `src/services/storage/memory/rows.ts` and `src/services/linked-search.ts`, `src/services/storage/memory/transfer-rows.ts`, `src/services/spaces/transfer-types.ts`, `src/services/spaces/transfer.ts`, `src/services/spaces/transfer-service.ts`, `src/services/space-transfer-routes.ts`, `src/services/spaces/operations.ts` and `src/core/space-tool.ts`, `src/services/embedding-change.ts`, `src/services/settings-editable-keys.ts` (`EMBEDDING_KEYS`), and the Embedding card in `web/` (`web/src/lib/embedding-settings.ts`, `EmbeddingSection.tsx` split into a child component to stay at or under 500 lines, and translations).
- **Size ceiling**: `src/config.ts` (890 lines) and `src/services/turso/shard-manager.ts` (621 lines) are listed in `tests/file-size-ceiling.test.ts` and must not grow. New logic goes in new modules.
- **Stores**: one new `shard_metadata` row per memory shard, and one metadata row in `user-profiles.db`. `skills.db` holds no vectors and does not change.
- **Hosts**: all four, through the shared embedding service. No adapter change.
- **Docs**: `docs/start/configuration.md`, `docs/web-ui/web-ui-settings.md`, `docs/web-ui/web-ui-memory.md`, `docs/features/skill-learning.md` (tuning note), one ADR and one TDR.
- **Evidence**: a new experiment folder for the relevance measurement. The offline replay is not in the repository and is cited as "offline embedding replay, 2026-12-14, held with the experiment archives".
- **Defaults**: llama.cpp stays the first and default embedding server preset. The default model stays `Xenova/nomic-embed-text-v1`.
