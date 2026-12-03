# Code Review Guidelines

High-signal review rules for OMMS (`om-memory-system`). This file distils the critical invariants from `AGENTS.md` so automated reviewers see every core rule within context limits.

## Critical Security & Privacy (Severe)

- **No raw prompts or replies in logs:** Never log raw user prompts or model replies. Log only sizes, identifiers, and error codes; emit one metadata record per capture attempt.
- **Privacy tags and redaction:** Strip `<private>` content with `stripPrivateContent` / `isFullyPrivate` (`src/services/privacy.ts`) before storing anything. Redact secrets before writing to trace files, the capture retry queue, or `skills.db`.
- **Global-only opt-in boundaries:**
  - `captureTrace` is global-only; a project config may turn it off, never on.
  - `capture_retry_queue` (`user-prompts.db`) and `skills.db` must live only in the global/storage path, never inside a project folder.
  - `skillLearning`, `skillLearningRedact`, and `captureRetryRetentionHours` are global-only; a project config may turn `skillLearning` off, never on.
  - Memory chat may read only skill counts and scrubbed change summaries from `skills.db`, never raw turn text, and only while `skillLearning` is enabled.
- **Secret handling:** Accept secrets via `env://NAME` or `file://path`. Redact API keys from error messages and diagnostics.
- **Web server binding:** Keep `webServerHost` on loopback by default. Any non-loopback host must require `webServerApiToken`.
- **Read-only external stores:** Never write to OpenCode's database (or its `-wal`/`-shm` sidecars) or to Pi session files.

## Core Architecture & Boundaries (Severe)

- **Layer isolation:**
  - `src/core/` and `src/services/` must not import `@opencode/*`, `@opencode-ai/*`, `@earendil-works/*`, or `src/adapters/*`.
  - `src/importer/` must not import `src/adapters/*`.
  - `src/config.ts` must not import `src/importer/` (keep config parsers in `src/utils/`).
  - Adapters must not import sibling adapters. Only the OpenCode host imports `src/v2/` and `src/plugin.ts`.
  - `src/shared/` must import only itself.
- **Modularity ratchets:**
  - Do not add a `CONFIG` import in `src/core/` or `src/services/` (pass `CONFIG` as an argument, matching `src/services/ai/live-model-choice.ts`; direct `CONFIG` imports break `mock.module` partial stubs in tests).
  - Do not import `@libsql/client`, `src/services/turso/*`, or write raw SQL outside `src/services/storage/` and `src/services/turso/` (the only exceptions are `src/importer/opencode-reader.ts` and `src/importer/opencode-v2-units.ts`).
- **Memory space handle resets:** Any long-lived object holding a database handle or a path derived from `storagePath` must register with `resettable()` (`src/services/spaces/store-handles.ts`). Any new `.db` file name in `src/` must be added to `tests/store-handle-coverage.test.ts`. Keep `skills.db` and the embedding model cache on the global storage path (`CONFIG.skillStoragePath ?? CONFIG.storagePath`).
- **Host registry and parity:**
  - Shared code outside `src/adapters/`, `src/v2/`, `src/plugin.ts`, `src/shared/hosts.ts`, `src/importer/host-importers.ts`, and `live-model-choice.ts` must not compare host names, switch on them, or list them literally. Use `HOSTS`, `HOST_INFO`, `isMemoryHost`, and `HOST_IMPORTERS`.
  - Maintain feature parity across all hosts (OpenCode, Pi, Claude Code, and Antigravity); any required host-specific difference must be documented. OpenCode uses the V2 plugin API only (`src/v2/`, `src/adapters/opencode/`, `opencode/tui.tsx`); reject V1-shaped hooks or clients.
- **Live model order and local defaults:**
  - Keep model resolution in `src/services/ai/live-model-choice.ts`: (1) host model (`opencodeProvider`/`opencodeModel` or `piProvider`/`piModel`; `"inherit"` means session model), (2) external API (`memoryModel`/`memoryApiUrl`/`memoryApiKey`), (3) session model. Claude Code and Antigravity use step 2 only.
  - Keep `llama.cpp` as the default local embedding runtime. Never switch a default to Ollama, and never default chat, capture, or profile models to a local runtime.
- **Hook stdout contract:** `claude-hook`, Claude `status`, and `antigravity-hook` must write exactly one JSON object to stdout. Route logs and warnings to stderr.
- **Dynamic imports:** Load host SDKs and heavy modules via dynamic `import()` so the plugin bundle stays clean.

## Error Handling & Release Hygiene (Severe/Moderate)

- **Non-blocking background steps:** A failed capture or profile step must never block manual `memory` operations.
- **No partial capture data:** Throw from a `CaptureSummaryProvider` to defer or skip a work unit rather than returning partial data.
- **Idempotent imports:** Keep `import-ledger.db` reruns idempotent and failed units retryable.
- **Release versions:** Never hand-edit `version` in `package.json`, `.claude-plugin/plugin.json`, or `.antigravity-plugin/plugin.json` (release-please manages all three).

## Code Quality, Testing & Documentation (Moderate)

- **TypeScript and file size:** Strict ES modules with `.js` extensions on relative imports. Keep `.ts` and `.tsx` files in `src/` and `web/src/` at 500 lines or fewer (legacy files listed in `tests/file-size-ceiling.test.ts` may shrink, never grow).
- **Tests:** Every bug fix requires a regression test. Never weaken or delete an existing test to make a change pass. OpenCode tests must go through the V2 adapter `setup`.
- **Documentation sync:** Update matching guides under `docs/` when user-visible behaviour changes. When changing a default in `src/config.ts`, update every occurrence of the old default in `docs/` and `README.md`.
- **Language and hygiene:** Use British English in docs, comments, and commit messages. Reject personal identifiers (local user paths or usernames) in committed files.

## Ignore During Review

- `bun.lock`, `web/bun.lock`, `experiments/uv.lock`
- `CHANGELOG.md`, `dist/**`, `openspec/changes/archive/**`
- Mechanical translation table diffs in `web/src/lib/i18n/**` (except missing or mismatched keys across `en`, `zh`, and `ar`, or non-Arabic text copied into `ar`)
