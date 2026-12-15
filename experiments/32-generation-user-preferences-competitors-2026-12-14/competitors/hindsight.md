# Hindsight (Experiment 32 Competitor Arm)

- **Repository:** `https://github.com/hindsightai/hindsight`
- **Pinned release tag:** `v1.3.2`
- **Commit SHA:** `a37f1f3bc7541195ffbb1492b34d957198475698`
- **Licence:** MIT
- **Date inspected:** `2026-12-14`
- **Role in Experiment 32:** Primary competitor #2 by GitHub stars (`73,093`). Runs as `C1` (cross-repository, strongest vendor-documented settings for back-to-back sessions) and `C1d` (true vendor-default per-repository).

## 1. Pi Installation

Install the Pi extension locally into a per-experiment tool directory, and install the Python server into a dedicated virtual environment. Do not install globally.

- **Pi extension npm package:** `@vectorize-io/hindsight-coding-agents@0.9.1`
- **npm tarball integrity (SHA-512):** `sha512-sy0bT3SmDUp5QwZJkVVkV46cJfPJR2g0R6yS3XkJazxDDaR3dYiEPNGpRszTgIP/zjFc/uN0d+NsH5ZlqQKjIw==`
- **Server Python packages (PyPI, pinned to repo tag):** `hindsight-api==1.3.2` and `hindsight-embed==1.3.2`
- **Pinned Pi host tested:** `@earendil-works/pi-coding-agent@1.8.0` (`sha512-0ZsEDc+/Gl/ag6TNpPGecIWfC0DGsaVJonAT/8erGfBbSBwd8y/MQHZ+27uKT6SdWRsNjORQgcOz+dBILLep5g==`)

```sh
mkdir -p <TOOL_DIR>/hindsight
npm --prefix <TOOL_DIR>/hindsight install --no-save --ignore-scripts @vectorize-io/hindsight-coding-agents@0.9.1

python3 -m venv <TOOL_DIR>/venv-hindsight
<TOOL_DIR>/venv-hindsight/bin/pip install hindsight-api==1.3.2 hindsight-embed==1.3.2
```

Load the vendor-published Pi extension with Pi's `-e` flag:

```sh
<PI_BIN> -e <TOOL_DIR>/hindsight/node_modules/@vectorize-io/hindsight-coding-agents/dist/pi.js ...
```

Source evidence (pinned `v1.3.2` clone):

- Extension entrypoint: `hindsight-integrations/coding-agents/src/pi.ts` and `src/harness/pi-extension.ts` (bundled as `dist/pi.js`).
- Config schema and defaults: `hindsight-integrations/coding-agents/src/core/config.ts`.
- Bank scoping and shared-bank page rules: `hindsight-integrations/coding-agents/src/core/bank.ts` and `hindsight-integrations/coding-agents/README.md`.
- Cold seeding, git log sync, and operations drain: `src/core/session-start.ts`, `src/core/git.ts`, `src/core/hindsight.ts`, and `src/deepen.ts`.

## 2. Processes, Databases, and Ports

| Component | Process | Storage / Port | Notes |
| --- | --- | --- | --- |
| HTTP API server | `<TOOL_DIR>/venv-hindsight/bin/hindsight-api --host 127.0.0.1 --port <PORT>` | `127.0.0.1:<PORT>` | Configured via `serverMode: "self-hosted"` and `apiUrl: "http://127.0.0.1:<PORT>"` (`src/core/config.ts:58, 64, 691`) so the runner owns daemon lifecycle and clean per-task teardown. |
| Background deepen engine | Detached `node .../dist/deepen.js --repo <WORK_DIR>` spawned at `SessionStart` (`src/core/seed.ts:22-56`) | Scratch lease in `<SCRATCH_HOME>/tmp/hindsight-coding-agent/deepen` (`src/deepen.ts:109`) | Configures bank missions, seeds the five built-in taxonomy pages, and syncs `gitlog:<repoName>`. Makes zero direct LLM calls; all extraction runs inside `hindsight-api`. |
| Embedded PostgreSQL (`pg0`) | Managed child of `hindsight-api` | `<SCRATCH_HOME>/.pg0/instances/exp32` (`hindsight_api/pg0.py:196-261`) | Uses `HINDSIGHT_API_DATABASE_URL="pg0://exp32:<PG0_PORT>"` (`pg0.py:201`) to avoid port `5432` conflicts while persisting across tasks of one sequence. |
| Config & diagnostics dir | Files on disk | `<SCRATCH_HOME>/.hindsight/coding-agent.json` (`src/core/config.ts:2, 45-46`) | Pointed to explicitly via `HINDSIGHT_CONFIG`. |

## 3. Source-Verified Option Names and Behaviours

Note: Earlier draft configs included `autoRecall`, `autoRetain`, and `hindsightApiUrl` (plus daemon-mode `apiPort`). None of `autoRecall`, `autoRetain`, or `hindsightApiUrl` exists in `RawConfig` (`src/core/config.ts:55-367`); they were silently ignored. Only real `@vectorize-io/hindsight-coding-agents@0.9.1` fields are written.

| Setting (`coding-agent.json`) | Vendor default | Source evidence (`v1.3.2`) | Behaviour and arm value |
| --- | --- | --- | --- |
| `HINDSIGHT_CONFIG` (env) | `~/.hindsight/coding-agent.json` | `src/core/config.ts:2, 45-46` | Points both Pi and detached `deepen.js` at `<SCRATCH_HOME>/.hindsight/coding-agent.json`. |
| `serverMode` | `"cloud"` | `src/core/config.ts:56-63, 681-683` | Set `"self-hosted"` in `C1` and `C1d` so memory stays in scratch `pg0` and all LLM calls route through `hindsight-api` and `SideModelRelay` into the budget ledger instead of Hindsight Cloud. |
| `apiUrl` | `"https://api.hindsight.ai"` | `src/core/config.ts:64, 678, 691` | Set `"http://127.0.0.1:<PORT>"` in `C1` and `C1d` (matching the per-task ephemeral loopback `hindsight-api` port). |
| `autoInject` | `"reflect"` | `src/core/config.ts:152-157, 665-676`, `README.md` | Injects one low-budget reflect synthesis on the session's first prompt (with fallback to pages, then recall, on timeout/5xx). Kept at vendor default `"reflect"` in `C1` and `C1d`. |
| `retainSessions` | `true` | `src/core/config.ts:109-113, 711` | Writes session transcripts back on `agent_end` / `session_shutdown`. Kept at vendor default `true` in `C1` and `C1d`. |
| `autoSeed` | `true` | `src/core/config.ts:263`, `src/core/session-start.ts:282, 416-423`, `src/deepen.ts:161-168` | Seeds cold banks and creates the five built-in taxonomy pages (*Component map*, *Core concepts*, *Conventions and patterns*, *Key decisions and rationale*, *Tech stack and features*). `autoSeed: false` suppresses page creation as well as git seeding, so both `C1` and `C1d` keep the vendor default `true`. |
| `codebaseSurvey` | `true` | `src/core/config.ts:265`, `src/core/survey.ts:32-34, 120-134, 389-393`, `README.md` | Kept at vendor default `true` in `C1` and `C1d`. Verified in `src/core/survey.ts:33, 131-133`: Pi has no headless survey recipe (`resolveAgentBin("pi")` returns `undefined` and logs `"pi: no headless survey for this agent, skipping the survey"` with zero subprocess spawns and zero model calls). |
| `gitIngest` | `"message"` | `src/core/config.ts:279-283`, `src/core/git.ts:324, 342-345, 464-468`, `src/core/bank.ts:353-376` | Kept at vendor default `"message"` in **both** `C1` and `C1d`. Source inspection found **no** documented or architectural reason `"message"` harms a shared bank: each repository writes its own canonical `gitlog:<repoName>` document ID without deleting foreign repos (`src/core/git.ts:464-468`, `#3877`), and shared banks automatically receive project-attributed page scoping (`src/core/bank.ts:353-376`, `#4146`, `#4490`). |
| `bankIdTemplate` | `"coding-agent::{gitProject}"` | `src/core/bank.ts:53, 309-334`, `README.md:1076-1088` | Used in `C1d` (true vendor default: one isolated memory bank per git repository). |
| `bankId` | `undefined` | `src/core/config.ts:93`, `src/core/bank.ts:322-324`, `README.md:1075, 1106` | Set `"exp32-seq"` in `C1` so all repositories in a sequence share one memory bank. |
| `pageTriggerType` | `"cron"` (`"H * * * *"`, hourly) | `src/core/config.ts:213-228, 452-474`, `README.md` | Omitted in `C1d` (keeps vendor default hourly cron). Set `"auto-refresh"` in `C1` so seeded pages (including *Conventions and patterns*) refresh after every consolidation that produces new material rather than waiting for an hourly cron tick between back-to-back sessions. |
| `autoUpdate` | `true` | `src/core/config.ts:271-277`, `src/core/auto-update.ts:9, 27` | Set `false` in `C1` and `C1d` so `SessionStart` never queries the npm registry or overwrites the pinned `@vectorize-io/hindsight-coding-agents@0.9.1` runtime. |

## 4. Ready Configurations (`C1d` Vendor-Default and `C1` Cross-Repository)

### Arm `C1d` (True vendor default, per-repository bank scoping)

Write to `<SCRATCH_HOME>/.hindsight/coding-agent.json`:

```json
{
  "serverMode": "self-hosted",
  "apiUrl": "http://127.0.0.1:<PORT>",
  "autoInject": "reflect",
  "reflectTimeoutMs": 60000,
  "retainSessions": true,
  "autoSeed": true,
  "codebaseSurvey": true,
  "gitIngest": "message",
  "autoUpdate": false,
  "bankIdTemplate": "coding-agent::{gitProject}"
}
```

Every `C1d` setting that differs from Hindsight's out-of-the-box default has one of the three allowed isolation/budget reasons:

| Setting in `C1d` | Out-of-the-box vendor default | Allowed reason for difference |
| --- | --- | --- |
| `"serverMode": "self-hosted"` | `"cloud"` | Scratch isolation & budget ledger: runs against local scratch `hindsight-api` + `pg0` whose LLM calls route through `SideModelRelay` instead of Hindsight Cloud (`api.hindsight.ai`). |
| `"apiUrl": "http://127.0.0.1:<PORT>"` | `"https://api.hindsight.ai"` | Scratch isolation & budget ledger: binds an ephemeral loopback port per task (never touching shared ports `8888`/`9077`) with all LLM calls metered in the OpenRouter ledger. |
| `"autoUpdate": false` | `true` | No network auto-update: blocks daily npm registry polling and background re-staging of `~/.hindsight/coding-agents` (`src/core/auto-update.ts:9, 27`). |
| `"reflectTimeoutMs": 60000` | `15000` | Side-model parity: shared OpenRouter `deepseek/deepseek-v4.1-flash-1017` `p95` latency (`32.58 s`) exceeds `15 s` (`src/core/config.ts`). |

All other `C1d` options (`autoInject`, `retainSessions`, `autoSeed`, `codebaseSurvey`, `gitIngest`, `bankIdTemplate`, and omitted `pageTriggerType` -> `"cron"`) are at their exact vendor defaults.

### Arm `C1` (Vendor-documented cross-repository bank scoping for back-to-back sessions)

Write to `<SCRATCH_HOME>/.hindsight/coding-agent.json`:

```json
{
  "serverMode": "self-hosted",
  "apiUrl": "http://127.0.0.1:<PORT>",
  "autoInject": "reflect",
  "reflectTimeoutMs": 60000,
  "retainSessions": true,
  "autoSeed": true,
  "codebaseSurvey": true,
  "gitIngest": "message",
  "autoUpdate": false,
  "bankId": "exp32-seq",
  "pageTriggerType": "auto-refresh"
}
```

### Post-Session Operations Drain and Ledger Settlement

In Hindsight, `retain` (both live session write-back and `deepen.js` git-log seeding) enqueues asynchronous server operations (`src/core/hindsight.ts:670-671, 920-934`; `README.md:1219-1221`). Before stopping `hindsight-api` at the end of each task, `run_single_task` calls `competitors.drain_hindsight_operations(...)` to wait until any detached `deepen.js` process exits and `GET /v1/default/banks/<bank>/operations` reports `0` active operations, then settles all post-turn `SideModelRelay` calls into `output/spending-openrouter.json` and `output/spending.json`.

### Server Environment (shared by `C1` and `C1d`)

```sh
HINDSIGHT_CONFIG="<SCRATCH_HOME>/.hindsight/coding-agent.json"
HINDSIGHT_API_URL="http://127.0.0.1:<PORT>"
TMPDIR="<SCRATCH_HOME>/tmp"
HINDSIGHT_API_DATABASE_URL="pg0://exp32:<PG0_PORT>"
HINDSIGHT_API_LLM_PROVIDER="openrouter"
HINDSIGHT_API_LLM_MODEL="deepseek/deepseek-v4.1-flash-1017"
HINDSIGHT_API_LLM_BASE_URL="<SIDE_RELAY_URL>"
HINDSIGHT_API_LLM_API_KEY="<OPENROUTER_API_KEY>"
HINDSIGHT_API_EMBEDDINGS_PROVIDER="local"
HINDSIGHT_API_RERANKER_PROVIDER="local"
HINDSIGHT_API_OTEL_TRACES_ENABLED="false"
HINDSIGHT_API_RUN_MIGRATIONS="true"
HINDSIGHT_API_REFLECT_MAX_COMPLETION_TOKENS="16000"
HF_HOME="<SCRATCH_HOME>/cache/hf"
```

## 5. Autonomous Model Calls, Expected Extra Cost, and Network Egress

- **Memory extraction / retain / consolidation / reflect / page synthesis LLM:** Configured via `HINDSIGHT_API_LLM_PROVIDER="openrouter"`, `HINDSIGHT_API_LLM_MODEL="deepseek/deepseek-v4.1-flash-1017"`, and `HINDSIGHT_API_LLM_BASE_URL="<SIDE_RELAY_URL>"` (`hindsight_api/config.py:169`, `llm_wrapper.py:1215-1216`). Every LLM call — including `autoSeed: true` (`gitlog:<repoName>` extraction and initial 5-page seeding) and `C1`'s `pageTriggerType: "auto-refresh"` synthesis — runs inside `hindsight-api` through `SideModelRelay` and lands in the OpenRouter budget ledger.
- **Measured OpenRouter cost per run (`deepseek/deepseek-v4.1-flash-1017` at `$0.02 / $0.20` per Mtok):**
  - Rehearsal `C1d` (`autoSeed: true`, `gitIngest: "message"`, hourly cron): `$0.0217 / run` mean.
  - Rehearsal & Hydrogen pilot-task probe `C1` (`autoSeed: true`, `gitIngest: "message"`, `pageTriggerType: "auto-refresh"`): `$0.0513 / run` (Sonnet rehearsal) and `$0.0579 / run` (Hydrogen probe with updated parity settings; early pre-rehearsal estimate `$0.0015–$0.0040 / run` was superseded).
- **Embeddings & reranker:** Local CPU models `BAAI/bge-small-en-v1.5` (`config.py:1470-1471`) and `hindsight-ai/hs-rerank-1` (`config.py:1533-1535`), loaded offline from the pre-warmed read-only `HF_HUB_CACHE` (`$0.00`).
- **Codebase survey:** `codebaseSurvey: true` is a verified no-op on the `"pi"` harness (`src/core/survey.ts:33, 131-133`), making zero external calls.

## 6. Telemetry and Auto-Update Opt-Out

- OpenTelemetry tracing disabled via `HINDSIGHT_API_OTEL_TRACES_ENABLED="false"` (`config.py:897, 2496`).
- Extension self-update disabled via `"autoUpdate": false` (`src/core/auto-update.ts:9, 27`).

## 7. Scratch `HOME` and Teardown Isolation

- `TMPDIR="<SCRATCH_HOME>/tmp"` isolates `deepen.js` per-bank heartbeat leases (`src/deepen.ts:109`) per sequence so concurrent runs never contend on `/tmp/hindsight-coding-agent/deepen`.
- `CompetitorAdapter.stop()` terminates `hindsight-api`, cleanly stops `<SCRATCH_HOME>/.pg0/instances/*/data` via `pg_ctl`, and sweeps `<SCRATCH_HOME>`, `<SEQUENCE_DIR>/work`, and `<SEQUENCE_DIR>` so detached `deepen.js` workers leave zero processes behind.

## Side-model parity settings (pre-freeze review, 2026-12-15)

Three settings depart from the vendor default in both `C1` and `C1d`. Each exists because the shared side model is slower and wordier than the model the vendor defaults assume, not to change what Hindsight does.

- `reflectTimeoutMs: 60000` (vendor default `15000`, `src/core/config.ts`). The automatic reflect call at session start was cancelled at its `15 s` limit `8` times across `7` positions in the rehearsal, so the agent received no reflected memory there.
- `HINDSIGHT_API_REFLECT_MAX_COMPLETION_TOKENS="16000"` (named in the vendor `.env.example`). With it unset, `11` server tasks failed with `OutputTooLongError` in the rehearsal `C1` arm and page refresh did not complete.
- Post-session drain waits up to `600 s` (`plan.json` `runtime.hindsight_drain_timeout_seconds`); the drain did not settle within `300 s` in `7` of `12` rehearsal `C1` cells.

Unchanged: `gitIngest` stays at the vendor default `"message"`. `sessionContext` is not used; it accepts only `mental_model:<id>` or `page:<id>`, which are server-generated identifiers that differ per bank.

In the `2`-position Hydrogen pilot-task probe (`django__django-13109`, `django__django-13112`), `C1` ran with these settings and logged `0/196` HTTP failures and `0/2` failed memory steps (a full 12-position Sonnet sequence has not been re-run on pilot tasks). Failed memory steps are counted per cell and reported (E10 in `protocol.md`).

Product-design note: Hindsight stores and recalls facts about past work. It has no feature that turns a user's correction into a standing instruction for later sessions, so a low rule-carrying rate in `C1`/`C1d` can reflect the product's design as well as any operational failure. The report states both.
