# Experiment 32 Competitor Arms

Prepared on `2026-12-14` without maintainer outreach, using public GitHub repository metadata, pinned release clones, and offline dry checks on pinned Pi `1.8.0` (`@earendil-works/pi-coding-agent@1.8.0`). Zero paid model calls were made.

## 1. Open-Source Agent Memory Shortlist (`2026-12-14`)

All open-source agent memory repositories above `20,000` GitHub stars (plus `pi-memory`, the pre-declared fallback from `design.md` R5), checked via public GitHub API on `2026-12-14`:

| Repository | Stars (`2026-12-14`) | Licence | Vendor Pi integration | R5 verdict |
| --- | ---: | --- | --- | --- |
| `thedotmack/claude-mem` | 122,889 | Apache-2.0 | Yes (`dist/pi-extension/index.js`, `src/integrations/pi-extension/index.ts`; auto-capture + recall) | **Qualifies (#1)** |
| `hindsightai/hindsight` | 73,093 | MIT | Yes (`@vectorize-io/hindsight-coding-agents`, `dist/pi.js`; auto-retain + recall) | **Qualifies (#2)** |
| `mem0ai/mem0` | 70,481 | Apache-2.0 | Yes (`@mem0/pi-agent-plugin@0.3.2`) | **Excluded:** hosted-only (`new MemoryClient({ apiKey })` targeting `app.mem0.ai`; requires `MEM0_API_KEY`; no local self-hosted server mode in `integrations/pi-agent-plugin/src/config/index.ts` or `entry.ts`) |
| `MemPalace/mempalace` | 60,932 | MIT | No (OpenClaw, Claude, Codex, Cursor, Antigravity, Devin, MCP only) | **Excluded:** no vendor-published Pi extension (MCP-only) |
| `DeusData/codebase-memory-mcp` | 50,011 | MIT | No (README line 791: `AGENTS.md` + skill only) | **Excluded:** no vendor Pi extension; codebase-graph MCP tool, not session memory |
| `volcengine/OpenViking` | 43,650 | AGPL-3.0 | Yes (`examples/pi-coding-agent-extension/index.ts`; local server `:1933`, auto-capture + recall) | **Qualifies (#3)** — newly surfaced vs `design.md` R5 |
| `topoteretes/cognee` | 33,998 | Apache-2.0 | No (SDK + MCP) | **Excluded:** no vendor-published Pi extension |
| `getzep/graphiti` | 33,545 | Apache-2.0 | No (library + MCP) | **Excluded:** no vendor-published Pi extension |
| `supermemoryai/supermemory` | 32,208 | MIT | No (Claude Code plugin + MCP) | **Excluded:** no vendor-published Pi extension |
| `TencentCloud/TencentDB-Agent-Memory` | 31,500 | MIT | Routing-only proxy plugin (`@tencentdb-agent-memory/pi-tdai-client`) | **Excluded:** does not hook Pi's lifecycle; forces `--provider tdai` over `openai-completions` through a 3-container Docker proxy (`MemoryProxy :8096` + `MemoryCore :8420` + `MemoryHub`), cannot keep native coding-model providers, and injects server-side outside Pi's neutral `before_provider_request` recorder |
| `rohitg00/agentmemory` | 30,924 | Apache-2.0 | Yes (`@agentmemory/pi@0.1.1` + `@agentmemory/agentmemory@0.9.36`; local server `:3111`, auto-capture + recall) | **Qualifies (#4)** — newly surfaced vs `design.md` R5 |
| `gastownhall/beads` | 29,637 | MIT | No (issue/task tracker CLI) | **Excluded:** no vendor Pi extension; not automatic session memory |
| `xerj-org/xerj` | 27,250 | Apache-2.0 | No (Rust search engine + MCP) | **Excluded:** no vendor Pi extension (MCP-only) |
| `letta-ai/letta` | 25,738 | Apache-2.0 | No (standalone agent platform) | **Excluded:** standalone agent platform, no Pi extension |
| `jayzeng/pi-memory` *(fallback)* | 237 | MIT | Yes (`pi-memory@0.4.2`, in-process Pi extension) | **Pre-declared R5 fallback** (superseded in stars by OpenViking and agentmemory) |

*Excluded non-memory repositories above `20,000` stars:* general multi-agent harnesses, prompt packs, and personal note apps (`affaan-m/ECC`, `bytedance/deer-flow`, `ruvnet/ruflo`, `zhayujie/CowAgent`, `LibreChat-AI/LibreChat`, `kortix-ai/CompanyOS`, `usememos/memos`) are not standalone agent memory tools.

## 2. Selection Decision (Applying `design.md` R5)

`design.md` R5 requires each competitor to: (1) be an open-source, self-hostable local memory tool, (2) ship a vendor-published Pi coding-agent extension with automatic capture and automatic recall without author-written memory injection, (3) isolate state cleanly in a scratch home, and (4) be chosen strictly by outcome-free star rank before any live experiment run.

1. **Primary pair — confirmed:** **`claude-mem` (`122,889` stars)** and **`Hindsight` (`73,093` stars)** remain the top two qualifying tools by GitHub stars. The evidence fully supports keeping them as the primary competitors (`C1`/`C1d` Hindsight, `C2`/`C2d` claude-mem).
2. **Fallback — evidence challenges `pi-memory`:** Two much higher-starred tools above `30,000` stars now ship official native local bidirectional Pi extensions: **`OpenViking` (`43,650` stars)** and **`agentmemory` (`30,924` stars)**. Both passed offline dry checks on pinned Pi `1.8.0`. If `claude-mem` fails Gate 3.4, **`OpenViking`** (or **`agentmemory`**) is a stronger, outcome-free R5 fallback than `pi-memory` (`237` stars, which also carries the same-day daily-log confound). Owner confirmation is recommended before locking the preregistration fallback order.

## 3. Gate 3.4 Readiness Summary

- **[claude-mem.md](./claude-mem.md) (`v17.4.1`, primary #1):** Offline dry check passed on Pi `1.8.0`; cross-repo Pi recall requires `CLAUDE_MEM_PROJECT_ENVIRONMENTS` (not `CLAUDE_MEM_CONTEXT_PROJECTS=all` alone) — ready for paid two-task smoke test.
- **[hindsight.md](./hindsight.md) (`v1.3.2` + `@vectorize-io/hindsight-coding-agents@0.9.1`, primary #2):** Offline dry check passed on Pi `1.8.0` with `hindsight-api` + `pg0` + local `BAAI/bge-small-en-v1.5` & `hs-rerank-1`; `codebaseSurvey: true` is a verified no-op on Pi (`src/core/survey.ts:33, 131-133`) — qualified at Gate 3.4.
- **[openviking.md](./openviking.md) (`v0.5.9`, #3 / recommended fallback):** Offline dry check passed on Pi `1.8.0` with local `openviking-server`; live local GGUF embedding path and OpenRouter extraction remain unverified — ready for paid smoke test if activated.
- **[agentmemory.md](./agentmemory.md) (`v0.9.36` + `@agentmemory/pi@0.1.1`, #4 / second fallback):** Offline dry check passed on Pi `1.8.0` (`CI=1` auto-installs `iii v0.25.1` into scratch `HOME`); live OpenRouter model override and local embedding download remain unverified — ready for paid smoke test if activated.
- **[pi-memory.md](./pi-memory.md) (`v0.4.2`, pre-declared fallback):** Offline dry check passed on Pi `1.8.0` (no daemon); `PI_MEMORY_EXIT_SUMMARY_MODEL` resolution and `EXIT_SUMMARY_MIN_MESSAGES=4` threshold remain unverified — ready for paid smoke test only if kept as fallback.

## 4. Paid Two-Task Smoke Tests Pending Owner Approval

All costs below use Experiment 31's verified rate card: primary coding model Claude Sonnet 5.5 (`$2/$10` per Mtok; ~$0.06 per task run measured in Experiments 29–31) and side extraction model `deepseek/deepseek-v4.1-flash-1017` via OpenRouter (`$0.02/$0.20` per Mtok; `<$0.01–$0.03` per two-task run).

**Common smoke-test design (Gate 3.4 / R9 item 2):** Run two short real tasks in two separate git repositories (`<SEQUENCE_WORK_ROOT>/repo-a` then `<SEQUENCE_WORK_ROOT>/repo-b`) under one scratch `HOME`. Task 1 states a distinctive coding preference; Task 2 solves a small task in `repo-b` without restating it. Pass requires: (a) Task 1 writes at least one memory using the intended side model, (b) Task 2 receives non-empty injected context from the tool in `C_k` (verified in the neutral `before_provider_request` log), (c) `C_kd` isolates `repo-b` from `repo-a` for per-repo default tools, and (d) zero writes to real home directories or port `4747` and zero leftover processes.

### 4.1 Primary Competitor #1: `claude-mem` (`C2` + `C2d`)

- **Runs:** 4 task runs (2 tasks `C2` + 2 tasks `C2d`).
- **Expected cost:** **~$0.26–$0.30 USD** (~$0.24 Sonnet + ~$0.02–$0.06 OpenRouter extraction).
- **Commands:**

```sh
# 1. Write C2 settings.json (from claude-mem.md Section 4) into <SCRATCH_HOME>/.claude-mem/settings.json
# 2. Start isolated worker and verify ai.provider === "openrouter"
env -i HOME="<SCRATCH_HOME>" PATH="<BUN_BIN>:<NODE_BIN>:<UVX_BIN>:/usr/bin:/bin" \
  CLAUDE_MEM_DATA_DIR="<SCRATCH_HOME>/.claude-mem" CLAUDE_MEM_WORKER_HOST="127.0.0.1" CLAUDE_MEM_WORKER_PORT="<PORT>" \
  CLAUDE_MEM_OPENROUTER_BASE_URL="<SIDE_RELAY_URL>" CLAUDE_MEM_OPENROUTER_API_KEY="<OPENROUTER_API_KEY>" \
  DO_NOT_TRACK=1 CLAUDE_MEM_TELEMETRY=0 CLAUDE_MEM_TELEMETRY_ERRORS=0 CLAUDE_MEM_AUTO_UPDATE=false \
  bun <TOOL_DIR>/claude-mem/node_modules/claude-mem/plugin/scripts/worker-service.cjs --daemon
curl -fsS http://127.0.0.1:<PORT>/api/health

# 3. Run Task 1 in <SEQUENCE_WORK_ROOT>/repo-a and Task 2 in <SEQUENCE_WORK_ROOT>/repo-b via Pi 1.8.0:
#    <PI_BIN> --mode rpc --no-extensions --no-skills --no-prompt-templates --no-context-files --no-mcp --no-themes --no-approve --no-session \
#      --agent-dir "<SCRATCH_HOME>/.pi/agent" \
#      -e <EXP32_DIR>/pi-ext/request-recorder.ts \
#      -e <TOOL_DIR>/claude-mem/node_modules/claude-mem/dist/pi-extension/index.js
# 4. Stop worker cleanly, inspect <SCRATCH_HOME>/.claude-mem/claude-mem.db + request-recorder log, then repeat in a fresh <SCRATCH_HOME> with C2d settings.json.
```

### 4.2 Primary Competitor #2: `Hindsight` (`C1` + `C1d`)

- **Runs:** 4 task runs (2 tasks `C1` + 2 tasks `C1d`).
- **Expected cost:** **~$0.26–$0.30 USD** (~$0.24 Sonnet + ~$0.02–$0.06 OpenRouter retain/reflect; local `BAAI/bge-small-en-v1.5` and `hs-rerank-1` are `$0`).
- **Commands:**

```sh
# 1. Write C1 coding-agent.json (from hindsight.md Section 4) into <SCRATCH_HOME>/.hindsight/coding-agent.json
# 2. Start isolated hindsight-api with dedicated pg0 port
env -i HOME="<SCRATCH_HOME>" PATH="<TOOL_DIR>/venv-hindsight/bin:/usr/bin:/bin:/usr/sbin:/sbin" \
  HF_HOME="<SCRATCH_HOME>/cache/hf" \
  HINDSIGHT_API_DATABASE_URL="pg0://exp32:<PG0_PORT>" \
  HINDSIGHT_API_LLM_PROVIDER="openrouter" \
  HINDSIGHT_API_LLM_MODEL="deepseek/deepseek-v4.1-flash-1017" \
  HINDSIGHT_API_LLM_API_KEY="<OPENROUTER_API_KEY>" \
  HINDSIGHT_API_EMBEDDINGS_PROVIDER="local" \
  HINDSIGHT_API_RERANKER_PROVIDER="local" \
  HINDSIGHT_API_OTEL_TRACES_ENABLED="false" \
  HINDSIGHT_API_RUN_MIGRATIONS="true" \
  <TOOL_DIR>/venv-hindsight/bin/hindsight-api --host 127.0.0.1 --port <PORT> &
curl -fsS http://127.0.0.1:<PORT>/health

# 3. Run Task 1 in <SEQUENCE_WORK_ROOT>/repo-a and Task 2 in <SEQUENCE_WORK_ROOT>/repo-b via Pi 1.8.0 with:
#    HINDSIGHT_CONFIG="<SCRATCH_HOME>/.hindsight/coding-agent.json"
#    -e <EXP32_DIR>/pi-ext/request-recorder.ts
#    -e <TOOL_DIR>/hindsight/node_modules/@vectorize-io/hindsight-coding-agents/dist/pi.js
# 4. Send SIGTERM to hindsight-api, verify bank contents + request-recorder log, then repeat in a fresh <SCRATCH_HOME> with C1d coding-agent.json.
```

### 4.3 Optional Fallback Smoke Tests (Only If Approved or If `claude-mem` Fails Gate 3.4)

| Tool | Runs | Expected cost | Launch summary |
| --- | --- | --- | --- |
| `OpenViking` (`C_k` + `C_kd`) | 4 task runs | **~$0.26–$0.35 USD** (watch `vlm.max_tokens` cap) | Start `openviking-server --host 127.0.0.1 --port <PORT> --config <SCRATCH_HOME>/.openviking/ov.conf`; load `-e <TOOL_DIR>/openviking-pi-ext/index.ts` with `OPENVIKING_CLI_CONFIG_FILE=<SCRATCH_HOME>/.openviking/ovcli.conf`. |
| `agentmemory` (`C_k` + `C_kd`) | 4 task runs | **~$0.26–$0.30 USD** | Start `CI=1 agentmemory < /dev/null` with `.env` from `agentmemory.md` Section 4; load `-e <TOOL_DIR>/agentmemory/node_modules/@agentmemory/pi/dist/index.mjs` with `AGENTMEMORY_URL=http://127.0.0.1:<REST_PORT>` and `AGENTMEMORY_PROJECT_NAME=exp32-seq` (`C_k`) or unset (`C_kd`); stop via `agentmemory stop --force`. |
| `pi-memory` (`C_k` only) | 2 task runs | **~$0.13–$0.15 USD** | No daemon; load `-e <TOOL_DIR>/pi-memory/node_modules/pi-memory/index.ts` with `PI_MEMORY_DIR=<SCRATCH_HOME>/.pi/agent/memory`, `PI_MEMORY_QMD_UPDATE=off`, and `PI_MEMORY_EXIT_SUMMARY_MODEL=openrouter/deepseek/deepseek-v4.1-flash-1017`. |

### 4.4 Total Smoke-Test Budget Summary

- **Minimum to clear Gate 3.4 for the primary pair (`claude-mem` + `Hindsight`, both `C_k` and `C_kd`):** **~$0.52–$0.60 USD** (8 task runs; add ~$0.12 USD if running a 2-task `Arm N` control alongside).
- **If a fallback must be qualified as well:** add **~$0.26–$0.35 USD** for `OpenViking`, **~$0.26–$0.30 USD** for `agentmemory`, or **~$0.13–$0.15 USD** for `pi-memory`.
