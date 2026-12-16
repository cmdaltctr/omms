# agentmemory (Experiment 32 Qualifying Candidate #4 / Fallback)

- **Repository:** `https://github.com/rohitg00/agentmemory`
- **Pinned release tag:** `v0.9.36`
- **Commit SHA:** `d82d75da76a93c84a9be7044c8b8a4b18aa5168a`
- **Licence:** Apache-2.0
- **Date inspected:** `2026-12-14`
- **Role in Experiment 32:** Newly surfaced R5-qualifying competitor #4 by GitHub stars (`30,924`). Second strong >20,000-star fallback behind OpenViking if `claude-mem` fails Gate 3.4.

## 1. Pi Installation

Install both the Pi extension package and the server CLI package locally into a per-experiment tool directory. Do not install globally.

- **Pi extension npm package:** `@agentmemory/pi@0.1.1`
- **Pi extension npm integrity (SHA-512):** `sha512-WFcygqG0gBLqkCOvTxy3y/0L5jqCIP8s59zSphtzvapnT+lf9E2yVnNdLB3k6UQk4LluEDJWbuX0uiiUquCZMw==`
- **Server CLI npm package:** `@agentmemory/agentmemory@0.9.36`
- **Server CLI npm integrity (SHA-512):** `sha512-TZZDIG8tdf10DwhyIN0eq0kqWtsoHIq40xFq+DBMqZSUXkZBdskzvxWVjHnEgYh9MjSDzqPRGJMtAI1yXuVpVA==`
- **Pinned Pi host tested:** `@earendil-works/pi-coding-agent@1.8.0` (`sha512-0ZsEDc+/Gl/ag6TNpPGecIWfC0DGsaVJonAT/8erGfBbSBwd8y/MQHZ+27uKT6SdWRsNjORQgcOz+dBILLep5g==`)

```sh
mkdir -p <TOOL_DIR>/agentmemory
npm --prefix <TOOL_DIR>/agentmemory install --no-save --ignore-scripts \
  @agentmemory/agentmemory@0.9.36 \
  @agentmemory/pi@0.1.1
```

Load the vendor-published Pi extension with Pi's `-e` flag:

```sh
<PI_BIN> -e <TOOL_DIR>/agentmemory/node_modules/@agentmemory/pi/dist/index.mjs ...
```

Source evidence:

- Pi extension entrypoint: `integrations/pi/index.ts:316-585` (built to `dist/index.mjs`).
- Hooks registered: `session_start`, `before_agent_start` (calls `smart-search` and injects `agentmemory-recall` custom message), `tool_result`, `context`, `agent_end`, `session_shutdown`.

## 2. Processes, Databases, and Ports

| Component | Process | Storage / Port | Notes |
| --- | --- | --- | --- |
| `iii` runtime binary | Auto-downloaded `iii v0.25.1` (~6 MB) on first non-interactive run (`CI=1`) | `<SCRATCH_HOME>/.agentmemory/bin/iii` (`src/cli.ts:554, 1432-1489`) | **Isolation note:** `agentmemoryBinDir()` always uses `join(homedir(), ".agentmemory", "bin")`, ignoring `AGENTMEMORY_DATA_DIR`. `HOME` **must** be set to `<SCRATCH_HOME>`. |
| Worker Compose + engine + workers | Managed by `agentmemory` (bare invocation, no `start` subcommand) and stopped by `agentmemory stop --force` | REST `127.0.0.1:<REST_PORT>` (`III_REST_PORT`, default `3111`), viewer `127.0.0.1:<VIEWER_PORT>` (`III_VIEWER_PORT`, default `restPort + 2`), engine WS `127.0.0.1:<ENGINE_PORT>` (`III_ENGINE_PORT`, default `restPort + 46023`; `src/config.ts:338-346`) | Start with `CI=1` and `< /dev/null` so first run does not hang on an interactive `iii` install prompt (`src/cli.ts:1432, 1456-1470`). |
| State store & bearer secret | Embedded local DB + token file | `<AGENTMEMORY_DATA_DIR>/state_store.db` and `<AGENTMEMORY_DATA_DIR>/secret` (mode `0600`) | REST endpoints except `/agentmemory/livez` require `Authorization: Bearer <secret>`. `@agentmemory/pi` reads `AGENTMEMORY_SECRET` or falls back to `<HOME>/.agentmemory/secret` for loopback URLs (`integrations/pi/index.ts:120, 126`, `integrations/pi/security.ts:46`). |

## 3. Storage Location and Cross-Repository Scoping

| Setting | Source evidence | Behaviour |
| --- | --- | --- |
| `AGENTMEMORY_DATA_DIR` (env) | `src/config.ts:24` | Data directory for `state_store.db`, `secret`, `compose/`, and logs (default `~/.agentmemory`). |
| `AGENTMEMORY_ENV_FILE` (env) | `src/config.ts:25` | `.env` file read by the daemon (default `~/.agentmemory/.env`). |
| `AGENTMEMORY_URL` (env) | `integrations/pi/index.ts:62` | Base URL used by `@agentmemory/pi` (default `http://localhost:3111`). |
| `AGENTMEMORY_PROJECT_NAME` (env) | `integrations/pi/index.ts:328-353` | **Cross-repository scoping knob.** When unset (vendor default `C_kd`), `@agentmemory/pi` derives the project name from each git repository basename, isolating repositories. Setting `AGENTMEMORY_PROJECT_NAME=exp32-seq` shares one project scope across all repositories in the sequence (`C_k`). |

## 4. Ready Configurations (`C_kd` Vendor-Default and `C_k` Cross-Repository)

### Daemon `.env` at `<SCRATCH_HOME>/.agentmemory/.env` (shared by `C_kd` and `C_k`)

By default (`src/config.ts:242-265`), `agentmemory` sends nothing to an LLM and runs BM25-only search until a provider is explicitly configured. To match side-model parity on OpenRouter `deepseek/deepseek-v4.1-flash-1017` with local embeddings:

```dotenv
AGENTMEMORY_LLM_PROVIDER=openrouter
OPENROUTER_API_KEY=<OPENROUTER_API_KEY>
OPENROUTER_MODEL=deepseek/deepseek-v4.1-flash-1017
EMBEDDING_PROVIDER=local
III_REST_PORT=<REST_PORT>
III_VIEWER_PORT=<VIEWER_PORT>
III_ENGINE_PORT=<ENGINE_PORT>
III_TELEMETRY_ENABLED=false
```

Note: If `C_kd` is meant to test vendor out-of-the-box behaviour without LLM compression, omit `AGENTMEMORY_LLM_PROVIDER` and `OPENROUTER_*` (BM25-only). Confirm during Gate 3.4 review whether `C_kd` should use BM25-only or OpenRouter parity.

### Pi Environment Differences

- **Arm `C_kd` (vendor-default per-repository):** Leave `AGENTMEMORY_PROJECT_NAME` unset. Set `AGENTMEMORY_URL=http://127.0.0.1:<REST_PORT>` and `HOME=<SCRATCH_HOME>`.
- **Arm `C_k` (cross-repository):** Set `AGENTMEMORY_PROJECT_NAME=exp32-seq`, `AGENTMEMORY_URL=http://127.0.0.1:<REST_PORT>`, and `HOME=<SCRATCH_HOME>`.

## 5. Autonomous Model Calls, Overrides, and Network Egress

- **Summarisation / compression LLM:** Off by default (noop / BM25-only unless `AGENTMEMORY_LLM_PROVIDER` is set; `src/config.ts:185, 242-247`).
  - **Override for side-model parity:** `AGENTMEMORY_LLM_PROVIDER=openrouter`, `OPENROUTER_API_KEY=<OPENROUTER_API_KEY>`, `OPENROUTER_MODEL=deepseek/deepseek-v4.1-flash-1017` (`src/config.ts:168`).
- **Embeddings:** Off by default (BM25-only) unless `EMBEDDING_PROVIDER` is set (`src/config.ts:201, 257-265`).
  - **Local override:** `EMBEDDING_PROVIDER=local` runs `Xenova/all-MiniLM-L6-v2` locally via `@huggingface/transformers` (`src/providers/embedding/local.ts:3`).
- **What leaves the machine:**
  - On first start in a clean scratch `HOME`, the CLI downloads `iii v0.25.1` from GitHub Releases (`https://github.com/iii-hq/iii/releases/...`, `src/cli.ts:986`) and may fetch worker packages if not cached (`src/cli/compose-control.ts:205`). Pre-cache `<SCRATCH_HOME>/.agentmemory/bin/iii` once before timed sequences.
  - With `EMBEDDING_PROVIDER=local`, `@huggingface/transformers` downloads `Xenova/all-MiniLM-L6-v2` once from Hugging Face.
  - With `AGENTMEMORY_LLM_PROVIDER=openrouter`, observation summarisation requests go to OpenRouter (`https://openrouter.ai/api/v1`).

## 6. Telemetry and Auto-Update Opt-Out

- Set `III_TELEMETRY_ENABLED=false` in the daemon environment and `.env` (`src/cli/compose-control.ts:156`, `src/cli/compose-project.ts:446`).
- Pass `CI=1` so the CLI runs non-interactively and does not prompt for global install or interactive onboarding.

## 7. Scratch `HOME` Isolation

Start the daemon with `env -i` and `< /dev/null`:

```sh
env -i \
  HOME="<SCRATCH_HOME>" \
  PATH="<NODE_BIN>:/usr/bin:/bin" \
  CI=1 \
  AGENTMEMORY_DATA_DIR="<SCRATCH_HOME>/.agentmemory" \
  AGENTMEMORY_ENV_FILE="<SCRATCH_HOME>/.agentmemory/.env" \
  III_REST_PORT=<REST_PORT> \
  III_VIEWER_PORT=<VIEWER_PORT> \
  III_ENGINE_PORT=<ENGINE_PORT> \
  III_TELEMETRY_ENABLED=false \
  <TOOL_DIR>/agentmemory/node_modules/.bin/agentmemory < /dev/null
```

Stop cleanly after each sequence:

```sh
env -i \
  HOME="<SCRATCH_HOME>" \
  PATH="<NODE_BIN>:/usr/bin:/bin" \
  CI=1 \
  AGENTMEMORY_DATA_DIR="<SCRATCH_HOME>/.agentmemory" \
  III_REST_PORT=<REST_PORT> \
  III_VIEWER_PORT=<VIEWER_PORT> \
  III_ENGINE_PORT=<ENGINE_PORT> \
  III_TELEMETRY_ENABLED=false \
  <TOOL_DIR>/agentmemory/node_modules/.bin/agentmemory stop --force < /dev/null
```

## 8. Offline Dry Check (`2026-12-14`)

- **Result:** Passed with zero paid model calls.
- **Verified:**
  - With `CI=1`, `agentmemory` (`0.9.36`) downloaded `iii v0.25.1` into `<SCRATCH_HOME>/.agentmemory/bin/` (real home untouched) and started Worker Compose, engine, and workers on `127.0.0.1:39111` (viewer `39113`, engine `59111`).
  - `GET /agentmemory/livez` returned `{"service":"agentmemory","status":"ok","viewerPort":39113,"viewerSkipped":false}`.
  - `GET /agentmemory/health` returned `{"error":"unauthorized"}` without the bearer token, confirming local auth enforcement via `<SCRATCH_HOME>/.agentmemory/secret`.
  - Pinned Pi `1.8.0` RPC loaded `@agentmemory/pi/dist/index.mjs` cleanly against `http://127.0.0.1:39111` and emitted `setStatus` (`"🧠 agentmemory"`).
  - `agentmemory stop --force` stopped Worker Compose, engine, and workers cleanly with no remaining processes and port `39111` closed.

## 9. Unverified Settings and Behaviours

- **Unverified:** Live LLM compression with `AGENTMEMORY_LLM_PROVIDER=openrouter` and `OPENROUTER_MODEL=deepseek/deepseek-v4.1-flash-1017` (requires paid smoke test).
- **Unverified:** Local embedding download and recall with `EMBEDDING_PROVIDER=local` (`Xenova/all-MiniLM-L6-v2`) inside `env -i`.
- **Unverified:** Whether `AGENTMEMORY_PROJECT_NAME=exp32-seq` transfers learned preferences across two distinct git repositories and injects them via `agentmemory-recall` in `before_provider_request`.
- **Unverified:** Exact env var name for OpenRouter model override (`OPENROUTER_MODEL` vs `AGENTMEMORY_MODEL`) during a live LLM call; verify in the paid smoke test logs before any full run.
