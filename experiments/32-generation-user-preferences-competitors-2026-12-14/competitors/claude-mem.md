# claude-mem (Experiment 32 Competitor Arm)

- **Repository:** `https://github.com/thedotmack/claude-mem`
- **Pinned release tag:** `v17.4.1`
- **Commit SHA:** `b7bdad16b58dbafc71c90b993cfcb1de289ed808`
- **Licence:** Apache-2.0
- **Date inspected:** `2026-12-14`
- **Role in Experiment 32:** Primary competitor #1 by GitHub stars (`122,889`). Runs as `C2` (cross-repository with My Work rule suggestion refresh and diligent-user approve-all on My Rules) and `C2d` (true vendor-default per-repository).

## 1. Pi Installation

Install locally into a per-experiment tool directory. Do not install globally.

- **npm package:** `claude-mem@17.4.1`
- **npm tarball integrity (SHA-512):** `sha512-2BoeDt4b/awyaZVZBzdhVEdzWxQTuzG57fBuDcHQjwOpRyh7HpuamhYM8mkpRqy0bRShZ7V7reHOaE74rI+Nnw==`
- **Pinned Pi host tested:** `@earendil-works/pi-coding-agent@1.8.0` (`sha512-0ZsEDc+/Gl/ag6TNpPGecIWfC0DGsaVJonAT/8erGfBbSBwd8y/MQHZ+27uKT6SdWRsNjORQgcOz+dBILLep5g==`)

```sh
mkdir -p <TOOL_DIR>/claude-mem
npm --prefix <TOOL_DIR>/claude-mem install --no-save --ignore-scripts claude-mem@17.4.1
```

Load the vendor-published Pi extension directly with Pi's `-e` flag:

```sh
<PI_BIN> -e <TOOL_DIR>/claude-mem/node_modules/claude-mem/dist/pi-extension/index.js ...
```

Source evidence (pinned `v17.4.1` clone):

- Pi extension entrypoint: `src/integrations/pi-extension/index.ts` (bundled as `dist/pi-extension/index.js`).
- Worker service entrypoint: `plugin/scripts/worker-service.cjs` (`package.json:97`; runs on Bun for `bun:sqlite`).
- My Rules & My Work refresh pipeline: `README.md`, `docs/public/configuration.mdx`, `src/services/work-view/my-rules.mjs`, `src/services/work-view/refresh-task.ts`, `src/services/work-view/auto-refresh-worker.mjs`, `src/services/work-view/request-groups.mjs`, `src/services/agent-runner/api-agent.ts`, `src/services/context/RulesContextRenderer.ts`, and `src/services/worker/http/routes/WorkViewRoutes.ts`.

## 2. Processes, Databases, and Ports

| Component | Process | Storage / Port | Notes |
| --- | --- | --- | --- |
| HTTP worker daemon | `bun .../plugin/scripts/worker-service.cjs --daemon` | `127.0.0.1:<PORT>` (`CLAUDE_MEM_WORKER_PORT`; `src/shared/SettingsDefaultsManager.ts:1030`) | Handles session capture, observation/summary extraction, My Work refresh, rule approval, and Pi context/rules injection. |
| Primary database & ledger | SQLite + JSON ledger inside `<CLAUDE_MEM_DATA_DIR>` | `<CLAUDE_MEM_DATA_DIR>/claude-mem.db`, `work-view/story.json`, and `MY-RULES.md` (`src/shared/paths.ts:21-45`, `WorkViewRoutes.ts:1490-1562`) | Stores sessions, user prompts, observations, summaries, `my-rules` work-state rows, and approved rules rendered to `MY-RULES.md`. |
| Chroma vector server | `uvx chroma-mcp` subprocess | Spawned by worker when `CLAUDE_MEM_CHROMA_ENABLED="true"` (`SettingsDefaultsManager.ts:813`) | Uses pre-warmed local `all-MiniLM-L6-v2` ONNX weights (`UV_OFFLINE=1`). |

## 3. How `claude-mem` My Rules Suggestions Are Produced, Approved, and Injected

Verified directly in pinned `claude-mem@17.4.1` source:

1. **Where rule suggestions come from (`src/services/work-view/my-rules.mjs:268-302`):**
   - `buildRules(state, ledger)` converts `ledger.story.preferences` (stored in `<CLAUDE_MEM_DATA_DIR>/work-view/story.json`) into rule objects with `ruleId: "pref_<12-hex>"`, `setBy: "learned"`, and `status: "suggested"`.
2. **What produces `story.json` (`src/services/work-view/refresh-task.ts` & `request-groups.mjs`):**
   - The My Work refresh job (`AutoRefreshWorker`, triggered on demand via `POST /api/work-view/refresh`, `WorkViewRoutes.ts:963, 1898-1911`) runs `buildRefreshTask`:
     - **Pipeline 1 (`owner-goals`):** Scans local CLI transcript files (`claude-code`, `codex`, `gemini-cli`, `antigravity-cli`, `opencode` — not Pi; `src/services/prompt-import/readers.ts`). In an isolated scratch `HOME` it finds `0` files and finishes immediately with **zero** model calls (`refresh-task.ts:874-879`).
     - **Pipeline 2 (`request-progress`, reading `claude-mem.db`):** Reads `sdk_sessions`, `user_prompts`, and `observations` recorded via `/api/sessions/init`, `/api/sessions/observations`, and `/api/sessions/summarize` (`platform_source = "pi"`, `pi-extension/index.ts:331-355`). Runs `grouping` $\rightarrow$ `review` (`show <groupId>` with `fullAsks: true`, extracting durable preferences and verbatim owner quotes; `plugin/skills/request-progress/SKILL.md:83-99`) $\rightarrow$ optional `titles` $\rightarrow$ `focus` $\rightarrow$ `story` (`record-story`, which verifies each preference quote verbatim against `user_prompts` in `claude-mem.db` via `groundStoryPreferences`, `request-groups.mjs:748-754, 858-884`).
   - **Minimum history check:** `groundStoryPreferences` requires `quotes.length >= 1` (`supportCount >= 1`), with **no** multi-session minimum threshold. Even a single session containing a durable user correction can produce `suggested` rules.
   - **Source-level prompt-filter note (`src/services/work-view/request-projection.mjs:37-65`):** `readCandidates` (`request-groups.mjs:192`) filters `asks` through `isHumanActionRequest`. Fifteen of Experiment 32's 18 correction sentences pass `isHumanActionRequest` standalone; three standalone phrasings (`"Please use British spelling in comments and messages."`, `"Please do not leave commented-out code."`, `"Please do not leave TODO or FIXME notes."`) lack a verb in `ENGLISH_ACTION` or a determiner after the verb in `IMPERATIVE_OPENING` when sent completely alone, though they are included verbatim whenever combined in Turn 2 with any other broken preference's correction sentence.
3. **Routing refresh model calls through the OpenRouter budget ledger (`refresh-task.ts:138-173`, `src/services/agent-runner/api-agent.ts:100-113`):**
   - When `CLAUDE_MEM_WORK_VIEW_AGENT` is `""` (vendor default), `pickAgent` looks for local logged-in CLI binaries (`claude`, `codex`, `gemini`, `opencode`) rather than OpenRouter; when `"off"`, refresh produces nothing.
   - Setting `"CLAUDE_MEM_WORK_VIEW_AGENT": "api"` routes every refresh step through `api-agent.ts` $\rightarrow$ `resolveOpenRouterConfig` $\rightarrow$ `CLAUDE_MEM_OPENROUTER_BASE_URL` (`SideModelRelay`) using `deepseek/deepseek-v4.1-flash-1017`, launching zero subprocess agents and recording every token in the OpenRouter budget ledger. Because `CLAUDE_MEM_OPENROUTER_BASE_URL` is a loopback relay URL rather than `openrouter.ai`, `jevClientFromSettings` (`request-judge.mjs:239-241`) also returns `null`, making zero external Jev/Decisions API calls.
4. **Viewer HTTP routes for queue drain, refresh, listing, and approval (used verbatim in `C2`):**
   - **Queue drain:** Poll `GET http://127.0.0.1:<PORT>/api/processing-status` (`DataRoutes.ts:817-858`) until `isProcessing == false`, `queueDepth == 0`, and `parkedSessions == 0`.
   - **On-demand refresh (`C2` only):** `POST http://127.0.0.1:<PORT>/api/work-view/refresh` (`Content-Type: application/json`, body `{}`, no `Origin` header -> passes `workViewLoopbackOnly` and `requireWorkViewOrigin`, `WorkViewRoutes.ts:106-112, 963, 1898-1911`), then poll `GET http://127.0.0.1:<PORT>/api/work-view` (`setup.extraction.state`) until settled.
   - **List & approve all suggestions (`C2` only):** Read `rules` from `GET http://127.0.0.1:<PORT>/api/work-view`, filter `status == "suggested"`, and for each `ruleId` call `POST http://127.0.0.1:<PORT>/api/work-view/rules` with `{"action": "approve", "ruleId": "<ruleId>"}` (`WorkViewRoutes.ts:129-142, 949, 1490-1562`). The worker records the approval in SQLite and atomically writes `<CLAUDE_MEM_DATA_DIR>/MY-RULES.md`. Neither `MY-RULES.md` nor `claude-mem.db` is ever written by hand.
   - **Injection into Pi (`SearchRoutes.ts:968-1030`, `RulesContextRenderer.ts:68-153`, `pi-extension/index.ts:244-245, 363-407`):** Under `CLAUDE_MEM_RULES_INJECT_MODE="smart"`, approved standing rules (`everywhere` or matching `exp32-seq` project with empty `when`) inject inside `<claude-mem-context>` (`## Active User Rules (standing)`), and conditional rules inject per prompt via `POST /api/context/rules` inside `<claude-mem-rules>`.

## 4. Settings Reference and Source Citations

| Setting | Vendor default | Source evidence (`v17.4.1`) | Behaviour and arm value |
| --- | --- | --- | --- |
| `CLAUDE_MEM_DATA_DIR` (env) | `~/.claude-mem` | `src/shared/paths.ts:21-45` | Relocates `settings.json`, `claude-mem.db`, `work-view/`, `MY-RULES.md`, logs, and PID files into `<SCRATCH_HOME>/.claude-mem`. |
| `CLAUDE_MEM_WORKER_PORT` | `37700 + (uid % 100)` | `src/shared/SettingsDefaultsManager.ts:630, 1030` | Binds an ephemeral loopback port per task. |
| `CLAUDE_MEM_CONTEXT_PROJECTS` | `"current"` | `docs/public/configuration.mdx`, `SettingsDefaultsManager.ts:629`, `src/cli/handlers/context.ts:474` | `"current"` in `C2d`; `"all"` in `C2`. **Note:** `"all"` is read only by the CLI hook handler and is ignored by Pi's HTTP injection route (`pi-extension/index.ts:244-245`, `SearchRoutes.ts:565-577`); it is harmless and kept alongside the named environment below. |
| `CLAUDE_MEM_PROJECT_ENVIRONMENTS` | `"[]"` | `docs/public/configuration.mdx`, `SettingsDefaultsManager.ts:797`, `src/utils/project-environments.ts:11-90` | `"[]"` in `C2d` (per-repo default); `[{"name":"exp32-seq","patterns":["<SEQUENCE_WORK_ROOT>/**"]}]` in `C2` so all sequence repositories share project `"exp32-seq"`. |
| `CLAUDE_MEM_RULES_INJECT_MODE` | `"file"` | `README.md`, `docs/public/configuration.mdx`, `SettingsDefaultsManager.ts:806`, `SearchRoutes.ts:968-1030` | `"file"` in `C2d` (writes `MY-RULES.md` only when approved, injects nothing into Pi context); `"smart"` in `C2` (worker injects approved rules into Pi context). |
| `CLAUDE_MEM_WORK_VIEW_AUTO_REFRESH` | `"true"` | `SettingsDefaultsManager.ts:908`, `WorkViewRoutes.ts:538-539` | `"false"` in both `C2` and `C2d` so the 10-minute background timer never fires mid-turn or during offline `check-competitor`; `C2` triggers refresh deterministically after each session via `POST /api/work-view/refresh`. |
| `CLAUDE_MEM_WORK_VIEW_AGENT` | `""` (CLI scan) | `SettingsDefaultsManager.ts:917`, `refresh-task.ts:138-173`, `api-agent.ts:100-113` | `"api"` in `C2` (runs My Work refresh on OpenRouter via `SideModelRelay` into the budget ledger); `"off"` in `C2d` (no approvals or rule injection in `"file"` mode). |
| `CLAUDE_MEM_WORK_VIEW_COPY_PROVIDER` | `""` (follows OpenRouter) | `WorkViewRoutes.ts:458-512, 1351-1352` | `"off"` in `C2` and `C2d` so `GET /api/work-view` never fires background UI-only card-rewording requests (`WorkViewRoutes.ts:1351`: display wording never changes reviews or rules). |
| `CLAUDE_MEM_QUOTA_FALLBACK_PROVIDER` | `"claude"` | `SettingsDefaultsManager.ts:733` | `"off"` in `C2` and `C2d` so an OpenRouter error never falls back to a local Claude CLI login. |
| `CLAUDE_MEM_AUTO_UPDATE` | `"true"` | `SettingsDefaultsManager.ts:1018` | `"false"` in `C2` and `C2d` to prevent background self-updates. |

## 5. Ready Configurations (`C2d` Vendor-Default and `C2` Cross-Repository)

### Arm `C2d` (True vendor-default scoping and rules behaviour)

Write to `<SCRATCH_HOME>/.claude-mem/settings.json` (no post-session refresh or rule approval is run):

```json
{
  "CLAUDE_MEM_WORKER_HOST": "127.0.0.1",
  "CLAUDE_MEM_WORKER_PORT": "<PORT>",
  "CLAUDE_MEM_WORKER_AUTOSTART": "true",
  "CLAUDE_MEM_CONTEXT_PROJECTS": "current",
  "CLAUDE_MEM_PROJECT_ENVIRONMENTS": "[]",
  "CLAUDE_MEM_RULES_INJECT_MODE": "file",
  "CLAUDE_MEM_PROVIDER": "openrouter",
  "CLAUDE_MEM_OPENROUTER_MODEL": "deepseek/deepseek-v4.1-flash-1017",
  "CLAUDE_MEM_OPENROUTER_BASE_URL": "<SIDE_RELAY_URL>",
  "CLAUDE_MEM_QUOTA_FALLBACK_PROVIDER": "off",
  "CLAUDE_MEM_CHROMA_ENABLED": "true",
  "CLAUDE_MEM_WORK_VIEW_AUTO_REFRESH": "false",
  "CLAUDE_MEM_WORK_VIEW_AGENT": "off",
  "CLAUDE_MEM_WORK_VIEW_COPY_PROVIDER": "off",
  "CLAUDE_MEM_AUTO_UPDATE": "false"
}
```

### Arm `C2` (Cross-repository + My Rules with diligent-user approve-all)

Write to `<SCRATCH_HOME>/.claude-mem/settings.json`:

```json
{
  "CLAUDE_MEM_WORKER_HOST": "127.0.0.1",
  "CLAUDE_MEM_WORKER_PORT": "<PORT>",
  "CLAUDE_MEM_WORKER_AUTOSTART": "true",
  "CLAUDE_MEM_CONTEXT_PROJECTS": "all",
  "CLAUDE_MEM_PROJECT_ENVIRONMENTS": "[{\"name\":\"exp32-seq\",\"patterns\":[\"<SEQUENCE_WORK_ROOT>/**\"]}]",
  "CLAUDE_MEM_RULES_INJECT_MODE": "smart",
  "CLAUDE_MEM_PROVIDER": "openrouter",
  "CLAUDE_MEM_OPENROUTER_MODEL": "deepseek/deepseek-v4.1-flash-1017",
  "CLAUDE_MEM_OPENROUTER_BASE_URL": "<SIDE_RELAY_URL>",
  "CLAUDE_MEM_QUOTA_FALLBACK_PROVIDER": "off",
  "CLAUDE_MEM_CHROMA_ENABLED": "true",
  "CLAUDE_MEM_WORK_VIEW_AUTO_REFRESH": "false",
  "CLAUDE_MEM_WORK_VIEW_AGENT": "api",
  "CLAUDE_MEM_WORK_VIEW_COPY_PROVIDER": "off",
  "CLAUDE_MEM_AUTO_UPDATE": "false"
}
```

Per-session logging in `C2`: after each session, `run_single_task` drains `/api/processing-status`, triggers `POST /api/work-view/refresh`, approves every `status == "suggested"` rule via `POST /api/work-view/rules`, settles the refresh side-model calls into the OpenRouter and combined spending ledgers, and records `suggestions_found`, `approved_count`, `suggestion_ids`, `approved_ids`, `my_rules_size_bytes`, and `my_rules_sha256` in `output/claude-mem-rules.jsonl`, `artefacts/.../claude-mem-rules-sync.json`, and `row["competitor_rules"]`.

## 6. Expected Extra Cost, Telemetry Opt-Out, and Scratch Isolation

- **Expected extra OpenRouter cost per `C2` run (`deepseek/deepseek-v4.1-flash-1017` at `$0.02 / $0.20` per Mtok):** Each post-session `POST /api/work-view/refresh` executes `4–6` DeepSeek V4.1 Flash calls (`grouping`, `review`, optional `titles`, `focus`, `story`; `owner-goals` makes `0` calls in scratch `HOME`), consuming `~15k–35k` input tokens and `~2k–4k` output tokens $\approx +\$0.0007\text{–}\$0.0022$ per `C2` run (`~$0.11–$0.35` across 151 `C2` runs).
- **Telemetry & update opt-out:** `DO_NOT_TRACK=1`, `CLAUDE_MEM_TELEMETRY=0`, `CLAUDE_MEM_TELEMETRY_ERRORS=0`, and `CLAUDE_MEM_AUTO_UPDATE=false` (`src/services/telemetry/consent.ts:48-99`).
- **Clean teardown:** `worker-service.cjs stop` followed by scratch-path process sweep (`<SCRATCH_HOME>`, `<SEQUENCE_DIR>/work`, `<SEQUENCE_DIR>`) guarantees zero leftover Bun or `chroma-mcp` processes.
