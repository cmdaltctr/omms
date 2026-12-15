# pi-memory (Experiment 32 Pre-Declared Fallback)

- **Repository:** `https://github.com/jayzeng/pi-memory`
- **Pinned release tag:** `v0.4.2`
- **Commit SHA:** `39e6b998a2279c8fad4a2c6c64e26828c1d6023e`
- **Licence:** MIT
- **Date inspected:** `2026-12-14`
- **Role in Experiment 32:** Pre-declared fallback in `design.md` R5 (`237` stars) if `claude-mem` fails Gate 3.4. **Note:** Two >30,000-star tools (`OpenViking` and `agentmemory`) now qualify under R5 and are stronger fallback candidates; see `README.md`.

## 1. Pi Installation

Install locally into a per-experiment tool directory. Do not install globally.

- **npm package:** `pi-memory@0.4.2`
- **npm tarball integrity (SHA-512):** `sha512-voH+1MalADyVN23p79g4atdtPxzr1bDcfk1y0uCJL0xfodiSzNA5V5CcmODBTtHlrQzDT+AgasYPlgNWg8YPRQ==`
- **Pinned Pi host tested:** `@earendil-works/pi-coding-agent@1.8.0` (`sha512-0ZsEDc+/Gl/ag6TNpPGecIWfC0DGsaVJonAT/8erGfBbSBwd8y/MQHZ+27uKT6SdWRsNjORQgcOz+dBILLep5g==`)

```sh
mkdir -p <TOOL_DIR>/pi-memory
npm --prefix <TOOL_DIR>/pi-memory install --no-save --ignore-scripts pi-memory@0.4.2
```

Load the vendor-published Pi extension with Pi's `-e` flag:

```sh
<PI_BIN> -e <TOOL_DIR>/pi-memory/node_modules/pi-memory/index.ts ...
```

Source evidence:

- Single-file extension entrypoint: `index.ts`.
- Lifecycle hooks: `before_agent_start` (`index.ts:1540-1584`) and `session_shutdown` (`index.ts:1465-1529`).

## 2. Processes, Databases, and Ports

| Component | Process | Storage / Port | Notes |
| --- | --- | --- | --- |
| Daemon / HTTP server | **None** | **None** | Runs entirely in-process inside Pi. |
| File store | Plain Markdown files | `<PI_MEMORY_DIR>` (default `$HOME/.pi/agent/memory`; `index.ts:45-58`) | Stores `MEMORY.md`, `SCRATCHPAD.md`, `daily/YYYY-MM-DD.md`, and `recovery/`. |
| Optional `qmd` indexer | External subprocess if `qmd` is installed | Controlled by `PI_MEMORY_QMD_UPDATE` (`index.ts:489-495`) | Defaults to `"background"`. Set `PI_MEMORY_QMD_UPDATE=off` to keep runs deterministic and prevent external indexer subprocesses. |

## 3. Storage Location and Cross-Repository Scoping

| Setting | Source evidence | Behaviour |
| --- | --- | --- |
| `PI_MEMORY_DIR` (env) | `index.ts:45-58` | Overrides `$HOME/.pi/agent/memory`. **Single global directory:** `pi-memory` has no per-repository isolation mode; all repositories sharing `PI_MEMORY_DIR` share the same `MEMORY.md` and `daily/YYYY-MM-DD.md` files. |
| `before_agent_start` injection | `index.ts:159, 1540-1584` | Injects `MEMORY.md`, `SCRATCHPAD.md`, and today's + yesterday's `daily/YYYY-MM-DD.md` into `systemPrompt` up to `CONTEXT_MAX_CHARS = 16_000`. |
| `PI_MEMORY_SNAPSHOT` (env) | `index.ts:1408-1411` | Default `"stable"` (keeps the injected memory snapshot stable across turns within one session for prompt-cache reuse, refreshing on long-term write or day rollover). |
| `PI_MEMORY_QMD_UPDATE` (env) | `index.ts:489-495` | Set `"off"` to disable optional `qmd` indexing. |
| `PI_MEMORY_EXIT_SUMMARY_MODEL` (env) | `index.ts:392-409` | Format `"provider/model-id"`. Overrides which model runs the `session_shutdown` summary when the session has at least `EXIT_SUMMARY_MIN_MESSAGES = 4` messages (`index.ts:162, 433`). Falls back to the session's coding model if unset or unresolved in Pi's `modelRegistry`. |

**Methodological confound note:** Because `pi-memory` injects `daily/YYYY-MM-DD.md` verbatim into the system prompt on the same calendar day, all 12 tasks in a single-day sequence share raw same-day exit summaries rather than solely long-term memory. As `pi-memory` has no per-repository mode, it has only one arm (`C_k` = `C_kd`).

## 4. Ready Configuration (`C_k` / Vendor-Default — Identical)

Pass these environment variables to Pi for every task in one sequence:

```sh
PI_MEMORY_DIR="<SCRATCH_HOME>/.pi/agent/memory"
PI_MEMORY_SNAPSHOT="stable"
PI_MEMORY_QMD_UPDATE="off"
PI_MEMORY_EXIT_SUMMARY_MODEL="openrouter/deepseek/deepseek-v4.1-flash-1017"
```

Note: Because `pi-memory` has no per-repository scoping option, `C_kd` and `C_k` are identical. To isolate one sequence from another, point `PI_MEMORY_DIR` at a fresh directory per sequence.

## 5. Autonomous Model Calls, Overrides, and Network Egress

- **Session-exit summary LLM:** On `session_shutdown`, if `messages.length >= 4` (`index.ts:162, 433`), `pi-memory` calls Pi's `complete()` (`index.ts:467`) to write a summary into `daily/YYYY-MM-DD.md`.
  - **Default:** Uses the session's active coding model (e.g. Claude Sonnet 5.5).
  - **Override for side-model parity:** Set `PI_MEMORY_EXIT_SUMMARY_MODEL="openrouter/deepseek/deepseek-v4.1-flash-1017"` (`index.ts:392-404`) and ensure Pi's `modelRegistry` has the `openrouter` provider configured with `OPENROUTER_API_KEY`.
- **Embeddings:** None (when `PI_MEMORY_QMD_UPDATE=off`).
- **What leaves the machine:** One `complete()` call at session exit sent to the configured exit-summary provider (OpenRouter if overridden, otherwise the coding model's provider).

## 6. Telemetry and Auto-Update Opt-Out

- `pi-memory` contains no telemetry, analytics, or auto-update code.
- Setting `PI_MEMORY_QMD_UPDATE=off` prevents spawning `qmd`.

## 7. Scratch `HOME` Isolation

Run Pi inside `env -i` with `HOME="<SCRATCH_HOME>"`, `PI_CODING_AGENT_DIR="<SCRATCH_HOME>/.pi/agent"`, and `PI_MEMORY_DIR="<SCRATCH_HOME>/.pi/agent/memory"`. No background daemon is started and nothing touches `~/.pi`, `~/.omms`, `~/.config/omms`, or port `4747`.

## 8. Offline Dry Check (`2026-12-14`)

- **Result:** Passed with zero paid model calls.
- **Verified:**
  - Pinned Pi `1.8.0` RPC loaded `pi-memory/index.ts` cleanly with `PI_MEMORY_DIR` and `PI_MEMORY_QMD_UPDATE=off`.
  - Initialised `<SCRATCH_HOME>/.pi/agent/memory/daily/` and `recovery/` with no errors and no background processes.

## 9. Unverified Settings and Behaviours

- **Unverified:** Whether Pi `1.8.0`'s `modelRegistry` resolves `PI_MEMORY_EXIT_SUMMARY_MODEL="openrouter/deepseek/deepseek-v4.1-flash-1017"` without a custom `models.json` entry (if unresolved, `pi-memory` logs a warning and silently falls back to the coding model at `index.ts:409`).
- **Unverified:** Whether a single-turn RPC task reaches `EXIT_SUMMARY_MIN_MESSAGES = 4` messages (typically 1 user + 1 assistant + tool calls >= 4; a short two-message turn would skip exit summarisation completely).
- **Unverified:** Live injection of `daily/YYYY-MM-DD.md` or `MEMORY.md` on Task 2 in `before_provider_request` (requires paid smoke test).
