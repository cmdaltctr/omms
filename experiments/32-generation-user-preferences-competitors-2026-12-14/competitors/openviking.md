# OpenViking (Experiment 32 Qualifying Candidate #3 / Fallback)

- **Repository:** `https://github.com/volcengine/OpenViking`
- **Pinned release tag:** `v0.5.9`
- **Commit SHA:** `bcb3127477e645ac2d3198b7ece9f1f28a9520b2`
- **Licence:** AGPL-3.0
- **Date inspected:** `2026-12-14`
- **Role in Experiment 32:** Newly surfaced R5-qualifying competitor #3 by GitHub stars (`43,650`). Strongest outcome-free fallback if `claude-mem` fails Gate 3.4 (higher star count and closer architectural parity than `pi-memory`).

## 1. Pi Installation

OpenViking's Pi extension is shipped in the repository under `examples/pi-coding-agent-extension/` (not yet published as a standalone npm package). Build a local extension bundle from the pinned git tag and install the Python server into a dedicated virtual environment. Do not install globally.

- **Pi extension source:** `examples/pi-coding-agent-extension/index.ts` at tag `v0.5.9` (staged with `node examples/memory-plugin-shared/sync.mjs` and `npm ci --omit=dev --ignore-scripts`). No npm registry tarball hash exists for the Pi extension itself.
- **Server Python package (PyPI, pinned to repo tag):** `openviking==0.5.9` (tested on Python `3.13.17`, macOS arm64; record wheel SHA-256 hashes before any full run).
- **Pinned Pi host tested:** `@earendil-works/pi-coding-agent@1.8.0` (`sha512-0ZsEDc+/Gl/ag6TNpPGecIWfC0DGsaVJonAT/8erGfBbSBwd8y/MQHZ+27uKT6SdWRsNjORQgcOz+dBILLep5g==`)

```sh
git clone --depth 1 --branch v0.5.9 https://github.com/volcengine/OpenViking.git <SRC_DIR>/openviking
(cd <SRC_DIR>/openviking && node examples/memory-plugin-shared/sync.mjs)
cp -R <SRC_DIR>/openviking/examples/pi-coding-agent-extension <TOOL_DIR>/openviking-pi-ext
(cd <TOOL_DIR>/openviking-pi-ext && npm ci --omit=dev --ignore-scripts)

python3 -m venv <TOOL_DIR>/venv-openviking
<TOOL_DIR>/venv-openviking/bin/pip install openviking==0.5.9
```

Load the vendor-published Pi extension with Pi's `-e` flag:

```sh
<PI_BIN> -e <TOOL_DIR>/openviking-pi-ext/index.ts ...
```

Source evidence:

- Extension entrypoint: `examples/pi-coding-agent-extension/index.ts`.
- Shared plugin config schema: `examples/pi-coding-agent-extension/shared/config-schema.mjs:67-86`.

## 2. Processes, Databases, and Ports

| Component | Process | Storage / Port | Notes |
| --- | --- | --- | --- |
| HTTP server | `<TOOL_DIR>/venv-openviking/bin/openviking-server --host 127.0.0.1 --port <PORT> --config <SCRATCH_HOME>/.openviking/ov.conf` | `127.0.0.1:<PORT>` (default `1933`; `examples/ov.conf.example:5`) | FastAPI/Uvicorn server (`openviking/server/bootstrap.py`). |
| Local vector DB & AGFS | Embedded inside `openviking-server` | `<SCRATCH_HOME>/.openviking/data` (`storage.workspace`, `storage.vectordb.backend: "local"`, `storage.agfs.backend: "local"`; `examples/ov.conf.example:73-90`) | No Redis or external database is required when using local storage backends. |

## 3. Storage Location and Cross-Repository Scoping

| Setting | Source evidence | Behaviour |
| --- | --- | --- |
| `OPENVIKING_CONFIG_FILE` (env) | `openviking/server/bootstrap.py:39`, `openviking_cli/utils/config/consts.py` | Points `openviking-server` at `<SCRATCH_HOME>/.openviking/ov.conf`. |
| `OPENVIKING_CLI_CONFIG_FILE` (env) | `openviking/server/bootstrap.py:49`, `examples/pi-coding-agent-extension/tests/config.test.mjs:32` | Points the Pi extension at `<SCRATCH_HOME>/.openviking/ovcli.conf`. |
| `storage.workspace` (`ov.conf`) | `examples/ov.conf.example:74` | Directory holding all local vector and AGFS memory files. |
| `peerSource` / `workspacePeer` (`ovcli.conf` or env `OPENVIKING_PEER_SOURCE`, `OPENVIKING_WORKSPACE_PEER`) | `examples/pi-coding-agent-extension/shared/config-schema.mjs:67-69`, `docs/en/configuration/02-client.md:231-300` | Vendor default enables per-repository git peer scoping (`workspacePeer: true`, `peer.source: "git"`). |
| `recallPeerScope` / `other_peer_penalty` (`ovcli.conf` / server search) | `examples/pi-coding-agent-extension/shared/config-schema.mjs:86`, `examples/pi-coding-agent-extension/shared/doctor-core.mjs:1364-1365`, `openviking/retrieve/context_assembler/pipeline.py:103` | Vendor default `recallPeerScope: "all"` sweeps memories across peers while applying `other_peer_penalty` to memories written from other repositories. |
| Cross-repository without peer penalty | `examples/pi-coding-agent-extension/shared/config-schema.mjs:67-69` | Setting `"workspacePeer": false` (or `OPENVIKING_WORKSPACE_PEER=0`) or setting a fixed `"peerId": "exp32-seq"` writes and recalls every repository in the sequence under one shared peer scope with no cross-peer penalty. |

## 4. Ready Configurations (`C_kd` Vendor-Default and `C_k` Cross-Repository)

### Server Configuration `<SCRATCH_HOME>/.openviking/ov.conf` (shared by `C_kd` and `C_k`)

Uses OpenRouter `deepseek/deepseek-v4.1-flash-1017` for memory extraction (`vlm`), local GGUF embeddings (or a configured embedding endpoint — see Section 5 and Section 9), local storage, and all observability exporters disabled:

```json
{
  "server": {
    "host": "127.0.0.1",
    "port": <PORT>,
    "observability": {
      "metrics": {
        "enabled": false,
        "exporters": {
          "prometheus": { "enabled": false },
          "otel": { "enabled": false }
        }
      },
      "traces": { "enabled": false },
      "logs": { "enabled": false }
    }
  },
  "storage": {
    "workspace": "<SCRATCH_HOME>/.openviking/data",
    "vectordb": { "backend": "local" },
    "agfs": { "backend": "local" }
  },
  "embedding": {
    "dense": {
      "provider": "local",
      "model_path": "<LOCAL_EMBEDDING_GGUF_PATH>",
      "cache_dir": "<SCRATCH_HOME>/cache/embeddings",
      "dimension": 768
    }
  },
  "vlm": {
    "provider": "openai",
    "api_key": "<OPENROUTER_API_KEY>",
    "api_base": "https://openrouter.ai/api/v1",
    "model": "deepseek/deepseek-v4.1-flash-1017",
    "temperature": 0.0
  },
  "encryption": {
    "enabled": false
  }
}
```

### Client Configuration `<SCRATCH_HOME>/.openviking/ovcli.conf`

#### Arm `C_kd` (Vendor-default git peer scoping)

```json
{
  "url": "http://127.0.0.1:<PORT>"
}
```

#### Arm `C_k` (Vendor-documented shared cross-repository peer scope)

```json
{
  "url": "http://127.0.0.1:<PORT>",
  "plugin": {
    "pi": {
      "peerId": "exp32-seq",
      "workspacePeer": false
    }
  }
}
```

## 5. Autonomous Model Calls, Overrides, and Network Egress

- **Memory extraction / commit LLM (`vlm`):** Defaults in `ov.conf.example:193-200` to Volcengine Doubao (`doubao-seed-2-0-lite-260428`).
  - **Override for side-model parity:** `vlm_config.py:72, 190, 599` supports `provider: "openai"` or `"litellm"` with `api_base: "https://openrouter.ai/api/v1"` and `model: "deepseek/deepseek-v4.1-flash-1017"`.
- **Embeddings (`embedding.dense`):** Defaults in `ov.conf.example:159-167` to Volcengine (`doubao-embedding-vision-251215`).
  - **Local override:** `openviking_cli/utils/config/embedding_config.py:84-90, 134-141` documents `provider: "local"` with `model_path` (local GGUF) and `cache_dir`, or `provider: "ollama"` pointing at a local OpenAI-compatible embedding server (`ov.conf.example:172-180`).
- **Reranker (`rerank`):** Optional; omit the `rerank` block to avoid external reranker API calls (`ov.conf.example:246-262`).
- **What leaves the machine:** Session extraction and L0/L1 summarisation calls to OpenRouter (`https://openrouter.ai/api/v1`). No Volcengine calls occur when `vlm`, `embedding`, and `rerank` are overridden as above.

## 6. Telemetry and Auto-Update Opt-Out

- Disable all server observability exporters (`metrics.enabled: false`, `prometheus.enabled: false`, `otel.enabled: false`, `traces.enabled: false`, `logs.enabled: false`; `examples/ov.conf.example:13-50`).
- No third-party product analytics (PostHog or Sentry) were found in `openviking/` or `examples/pi-coding-agent-extension/`.
- No background auto-updater runs inside `openviking-server` or the Pi extension.

## 7. Scratch `HOME` Isolation

Run `openviking-server` and Pi inside `env -i` with `HOME="<SCRATCH_HOME>"`, `OPENVIKING_CONFIG_FILE="<SCRATCH_HOME>/.openviking/ov.conf"`, and `OPENVIKING_CLI_CONFIG_FILE="<SCRATCH_HOME>/.openviking/ovcli.conf"`. Stop `openviking-server` with `SIGTERM` after each sequence. Nothing touches `~/.openviking`, `~/.omms`, `~/.config/omms`, `~/.pi`, or port `4747`.

## 8. Offline Dry Check (`2026-12-14`)

- **Result:** Passed with zero paid model calls.
- **Verified:**
  - `openviking-server` (`0.5.9`) started on `127.0.0.1:39193` in a scratch `HOME` with local vector/AGFS storage, observability disabled, and a dummy loopback `api_base` (`http://127.0.0.1:1/v1`).
  - `GET /health` returned `{"status":"ok","healthy":true,"version":"0.5.9","auth_mode":"dev"}`.
  - Pinned Pi `1.8.0` RPC loaded `examples/pi-coding-agent-extension/index.ts` cleanly against `http://127.0.0.1:39193`.
  - `SIGTERM` stopped `openviking-server` cleanly with no remaining processes and port `39193` closed.

## 9. Unverified Settings and Behaviours

- **Unverified:** Live memory extraction and recall with `vlm.provider: "openai"` pointed at OpenRouter `deepseek/deepseek-v4.1-flash-1017` (requires paid smoke test).
- **Unverified:** Runtime execution of `embedding.dense.provider: "local"` with a local GGUF file (whether `llama-cpp-python` or an extra dependency is required inside the OpenViking venv, or whether pointing `provider: "openai"` at OMMS's local llama.cpp embedding server is simpler).
- **Unverified:** Whether `"plugin": { "pi": { "peerId": "exp32-seq", "workspacePeer": false } }` in `ovcli.conf` removes `other_peer_penalty` across two distinct git repositories in a live two-task Pi run.
- **Unverified:** Exact token volume of OpenViking's memory extraction prompt (note `ov.conf.example:201` warns extraction may request up to `32768` output tokens unless `max_tokens` is capped).
