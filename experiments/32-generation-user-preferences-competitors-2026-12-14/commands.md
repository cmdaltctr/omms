# Experiment 32 Paid Execution Commands and Expected Costs

Run all commands below from the repository root inside this worktree. API keys are read automatically from environment variables (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`) or `~/.config/omms/secrets/{anthropic,gemini,openrouter}.key` (override path with `OMMS_SECRETS_DIR`) and are never printed. No main-study calls have been made prior to Gate 4.1 OSF registration.

## Cost Basis (Measured in Experiments 29 to 31)

| Model / Role | Billed Provider | Measured Unit Cost Basis | With `1.25x` Planning Margin |
| --- | --- | --- | --- |
| `claude-sonnet-5-5` (coding agent, Turn 1 + Turn 2) | Anthropic | `~$0.060 / run` (Exp 29: `$21.58 / 360`; Exp 31 Study D: `$13.48 / 216 = $0.062 / run`) | `$0.075 – $0.081 / run` |
| `gemini-4-hydrogen` (coding agent, Turn 1 + Turn 2) | Google | `~$0.310 / run` (Exp 29: `~$111.60 / 360` actual) | `$0.388 / run` |
| `deepseek/deepseek-v4.1-flash-1017` (OMMS `R` / `R0` side calls) | OpenRouter | `~$0.0002 – $0.002 / run` (Exp 29: `$0.12 / 720`; Exp 31: `$0.88` incl. `9,840` replay calls) | `$0.003 / run` |
| `deepseek/deepseek-v4.1-flash-1017` (Competitor `C1`/`C1d`/`C2`/`C2d` extraction, reflect, seeding & refresh) | OpenRouter | `C1 $0.0513–$0.0579 / run`, `C1d $0.0217 / run`, `C2 $0.0012–$0.0014 / run` (measured on rehearsal + Hydrogen probe; early `$0.005–$0.018` pre-rehearsal estimate was superseded) | `C1 $0.064–$0.072 / run` |

*Competitor seeding & refresh budget note:* Every extra LLM call added by Hindsight `autoSeed: true` (`gitIngest: "message"` + 5 seeded taxonomy pages), Hindsight `C1` `pageTriggerType: "auto-refresh"`, and `claude-mem` `C2` `POST /api/work-view/refresh` (`CLAUDE_MEM_WORK_VIEW_AGENT="api"`) routes through the harness `SideModelRelay` and settles into `output/spending-openrouter.json` and `output/spending.json`. Across the entire study (`smoke` + `probe` + `main`), these seeding and refresh steps were first estimated at `~+$0.40 – $1.15` total OpenRouter spend. That estimate was wrong: measured on the rehearsal and probe, `run.py probe-decision` projects `$14.64` total OpenRouter spend for the full design, mostly Hindsight `C1`. The OpenRouter ceiling is `$50.00`.

*Docker image note:* Running the fresh 24 SWE-bench Verified tasks in `tasks.json` (`choice_2_task_set_mode = "fresh_draw_exclude_exp29_31"`) pulls their official `swebench/sweb.eval.x86_64.*` containers once (`$0.00` provider cost, multi-GB disk/network). If zero new Docker pulls are desired, switching `choice_2_task_set_mode` to `"reuse_exp29"` before registration uses the 12 Experiment 29 images already cached locally.

---

## Step 0 — Pull SWE-bench Verified Task Images (`$0.00`)

On this machine Docker is provided by Kiri (`DOCKER_HOST=unix://$HOME/.kiri/run/docker.sock`). Export `DOCKER_HOST` once in the shell before pulling images, and keep the same `DOCKER_HOST` set for the `smoke`, `pilot`, `rehearsal`, `probe`, and `main` (and `grade`) commands so every container check and workspace launch reaches the Kiri daemon:

```bash
export DOCKER_HOST="unix://$HOME/.kiri/run/docker.sock"
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py pull-images
```

- Pulls all `24` `tasks.json` images with `--platform linux/amd64`, three at a time, skipping images already present locally, and prints `present=<n> pulled=<n> failed=<n> total=24` (`$0.00` model spend).

---

## Step 1 — Gate 3.2 & Gate 3.4: Two-Task Cross-Repository Smoke Tests (`claude-sonnet-5-5`)

First stage the pinned competitor packages locally into `output/tools/`, pre-warm their shared read-only local model caches under `output/tools/cache/`, and verify offline daemon start, Pi `1.8.0` extension loading, and clean teardown (`$0.00` model spend):

```bash
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py install-competitor --slug primary
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py warm-competitor --slug primary
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py check-competitor --slug hindsight
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py check-competitor --slug claude-mem
# Optional manual sweep if an earlier run was forcibly killed:
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py sweep-competitors
```

Run the Gate 3.2 OMMS (`N`, `R`, `R0`) and Gate 3.4 competitor (`C1`/`C1d` Hindsight, `C2`/`C2d` `claude-mem`) cross-repository smoke checks (3 tasks per arm: 2 learning sessions in Repo A + 1 cross-repo Turn 1 check in Repo B, saving the neutral `before_provider_request` payload under `output/artefacts/`):

```bash
# Gate 3.2: Released om-memory-system@7.16.1 R vs R0 + Arm N control (9 runs)
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py smoke --target omms --model claude-sonnet-5-5 --attempt 1

# Gate 3.4a: Hindsight v1.3.2 C1 + C1d + Arm N control (9 runs; up to --attempt 3 if needed)
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py smoke --target C1 --model claude-sonnet-5-5 --attempt 1

# Gate 3.4b: claude-mem v17.4.1 C2 + C2d + Arm N control (9 runs; up to --attempt 3 if needed)
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py smoke --target C2 --model claude-sonnet-5-5 --attempt 1

# Optional offline recomputation of per-arm verdicts from saved output/ artefacts ($0.00):
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py smoke-verdict --target C1 --attempt 1
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py smoke-verdict --target C2 --attempt 1
```

- **Expected cost (Step 1, single pass across all 3 commands = 27 runs):**
  - **Anthropic (`claude-sonnet-5-5`):** **`~$1.62`** (`$2.05` with 25% margin)
  - **OpenRouter (`deepseek/deepseek-v4.1-flash-1017`):** **`~$0.05 – $0.20`**
  - *(If a competitor requires retries up to 3 attempts or fallback staging via `--slug openviking` / `agentmemory` / `pi-memory`, budget up to `~$1.50` extra Anthropic + `~$0.15` OpenRouter.)*
- **After Step 1:** Set `design.competitors.C1.qualified` and `design.competitors.C2.qualified` (`true`/`false`) in `plan.json`.

---

## Step 2 — Gate 3.5: 24-Run `Arm N` Pilot Convention Filter (`claude-sonnet-5-5` + `gemini-4-hydrogen`)

Runs Turn 1 only (no correction turn) on `Arm N` across the `12` disjoint pilot tasks on both coding models (`24` runs total), then filters the 18-rule pool (`>= 5` rules broken in `>= 50%` on both models) into `preferences-frozen.json`:

```bash
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py pilot --skip-commit-gate
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/summarise.py pilot
```

- **Expected cost (Step 2 = 24 Turn-1-only runs, ~0.75x full 2-turn cost):**
  - **Anthropic (`claude-sonnet-5-5`, 12 runs):** **`~$0.55 – $0.72`**
  - **Google (`gemini-4-hydrogen`, 12 runs):** **`~$2.80 – $3.72`**
  - **OpenRouter:** **`$0.00`** (`Arm N` makes zero side-model calls)
  - **Step 2 subtotal:** **`~$3.35 – $4.44`**
- **After Step 2:** Pilot Gate G1 passed with **7 surviving conventions** (`6` standing H1 conventions once `risks_note` is reversed at position 7; `documented_regression_test` failed G1 on `gemini-4-hydrogen` at `25%`). The 20-answer Gate G2 hand check is done (`98.6%`, `output/pilot-g2-hand-check.json`; `>= 90%` required) and keep `"preferences-frozen.json": "<sha256>"` pinned in `plan.json` `pinned_sha256`.

---

## Step 2.5 — Pre-Freeze Dress Rehearsal (`claude-sonnet-5-5`, 96 Runs on Pilot Tasks)

Runs one complete `12`-position sequence (Repeat 1 block order) across all `8` active Sonnet arms (`N, O, R, R0, C1, C2, C1d, C2d`) using the `12` **pilot** tasks from `tasks.json` (never a main task; asserted before start) and the `7` surviving conventions from `preferences-frozen.json`, with Turn 2 corrections and lifecycle events (one-off requests at positions `2` and `6`, `risks_note` reversal at position `7`), following the exact `main` execution path while writing only to `output/rehearsal/` (`output/rehearsal/rows.jsonl` and `output/rehearsal/predictions.jsonl`):

```bash
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py rehearsal --model claude-sonnet-5-5
# If paused on exit 6 (TOP-UP NEEDED) or exit 7 (PROVIDER UNAVAILABLE), resume from the paused position:
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py rehearsal --model claude-sonnet-5-5 --resume
# Score rehearsal rows and write output/rehearsal-report.{json,md} ($0.00):
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/summarise.py rehearsal
```

- **Expected cost (Step 2.5 = 96 runs: 8 arms × 12 pilot tasks; printed before the first call):**
  - **Anthropic (`claude-sonnet-5-5`, 96 runs):** **`~$5.76 – $6.24`** measured basis (`$7.20 – $7.80` with 25% margin)
  - **OpenRouter (`deepseek/deepseek-v4.1-flash-1017`, 72 stateful runs):** **`~$0.20 – $0.90`** (`$1.15` with 25% margin)
  - **Google:** **`$0.00`**
  - **Step 2.5 subtotal:** **`~$5.96 – $7.14`** (`$8.35 – $8.95` with 25% margin)
- **Outputs:** `summarise.py rehearsal` prints the real scoring tables and writes `output/rehearsal-report.json` and `output/rehearsal-report.md` covering (a) broken standing conventions per arm × position, (b) per convention × arm pass rates with always-pass/always-fail flags, (c) vendor-added attribution line counts and side-by-side stripped re-scoring, (d) competitor store/injection/rules/pages diagnostics, (e) OMMS confirmed rule counts and `<user-preferences>` injection, and (f) infra errors, side-model failure shares, cost, wall time, and leftover processes.

---

## Step 3 — Gate 3.6: Multi-Arm Cost, Latency, Rate-Limit, and Model-ID Probe

Runs positions `1..2` of Repeat 1 across all active arms on `gemini-4-hydrogen` (`6 arms x 2 tasks = 12 runs`, all `ok` on Google; `claude-sonnet-5-5` cost figures are supplied from the `96`-run Step 2.5 dress rehearsal, a larger sample than a 2-position probe), verifying API-returned model IDs (E4), side-model latencies, and the deterministic Section 14.2 / E5 budget projection:

```bash
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py probe --model gemini-4-hydrogen --skip-commit-gate
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py probe-decision
```

- **Measured cost (Step 3 = 12 Hydrogen pilot-task runs; Sonnet supplied by Step 2.5 rehearsal):**
  - **Anthropic (`claude-sonnet-5-5`):** **`$0.00`** (supplied by 96-run Step 2.5 rehearsal)
  - **Google (`gemini-4-hydrogen`, 12 runs):** **`$3.3171`**
  - **OpenRouter (`deepseek/deepseek-v4.1-flash-1017`, 8 stateful runs):** **`$0.1194`**
  - **Step 3 subtotal:** **`$3.4365`**

---

## Step 4 — Gates 3.9 & 4.1: Finalise Ceilings, Freeze `C_0`, File OSF Registration, and Record `C_1` (`$0.00`)

1. Fill remaining post-probe placeholders in the OSF text (see `placeholders-status.md`), confirm `plan.json` `budget.provider_ceilings_usd` and `pinned_sha256`, and keep the pre-freeze `output/` ledgers in place: pre-freeze spend counts inside the registered ceilings and `run.py main` continues on the same ledgers. `experiments/spending.py` refuses a ledger whose stored `limit` differs from `plan.json`, so when a ceiling changes before freeze, set the `limit` field of the existing `output/spending-<provider>.json` to the new ceiling (done on `2026-12-15` for Google `170.0` and OpenRouter `50.0`); change nothing else in a ledger. Then confirm `run.py status` and `run.py probe-decision` run.
2. Commit `C_0` with `registered_commit`, `run_gate_commit`, `osf_url`, `osf_doi`, and `osf_registered_at` set to `null`.
3. Submit the OSF registration pinned to `<SHA of C_0>` (embargoed until manuscript submission, matching Experiment 29 per Owner Choice 14).
4. Write `<SHA of C_0>` into `registered_commit` and `run_gate_commit` (plus `osf_url` and `osf_registered_at`) in `plan.json` and create pointer-only commit `C_1`.

---

## Step 5 — Main Study Stratum 1: `claude-sonnet-5-5` (Run BEFORE `2026-12-16 00:00 UTC` Credit Expiry)

Executes all `6` balanced repository-permutation repeats across the active Sonnet arms (`N, O, R, R0, C1, C2, C1d, C2d` = `576` runs when both competitors qualify; `432` runs if 1 qualifies; `288` runs under E9 fallback):

```bash
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py main --model claude-sonnet-5-5 --concurrency 3
# If interrupted or paused (exit 6 TOP-UP NEEDED / exit 7 PROVIDER UNAVAILABLE), resume from the paused position:
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py main --model claude-sonnet-5-5 --concurrency 3 --resume
# Check grade-hidden progress and ledger spend only (NEVER inspect grades yet):
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py status
```

- **Concurrency & provider-error pause behaviour (`runtime.max_parallel_sequences: 3`; 2026-12-14 / 2026-12-15 owner rules — no cross-provider failover):** Coding models stay strictly on their own vendor (`anthropic` for Sonnet, `google` for Hydrogen) with max `3` parallel sequences (lowered from `4` after Anthropic concurrent-connection 429s during rehearsal). Transient errors (`429`, `500`, `502`, `503`, `529`, overload, timeout, reset) retry the same vendor up to 1 hour (standard schedule `30s, 1m, 2m, 5m, 10m, 15m`, then every `15m`; `"concurrent connections"` 429s start shorter: `15s, 30s, 60s`, then `2m, 5m, 10m, 15m`, honouring `Retry-After`), then restore the pre-task snapshot, alert `PROVIDER UNAVAILABLE`, and exit `7`. Account-level blocks (spend cap, monthly quota, low credit, invalid/revoked key) stop retrying immediately, restore the pre-task snapshot, alert `TOP-UP NEEDED`, and exit `6`. Top up or wait, then re-run with `--resume`.

- **Expected cost (Step 5, 2 qualifying competitors = 576 runs, from `run.py probe-decision`):**
  - **Anthropic (`claude-sonnet-5-5`, 576 runs):** **`$33.84` measured rehearsal basis / `$42.30` with 25% margin** (`$51.26` incl. `$8.96` pre-freeze spend)
  - **OpenRouter (`deepseek/deepseek-v4.1-flash-1017`, 432 stateful runs):** **`~$5.40` measured basis / `$6.75` with 25% margin** (mostly Hindsight `C1`/`C1d`)
  - **Google:** **`$0.00`**

---

## Step 6 — Main Study Stratum 2: `gemini-4-hydrogen` (Run After Sonnet Stratum Completes)

Executes all `6` balanced repository-permutation repeats across the active Hydrogen arms (`N, O, R, R0, C1, C2` = `432` runs when both competitors qualify; `360` runs if 1 qualifies; `288` runs under E9 fallback):

```bash
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py main --model gemini-4-hydrogen --concurrency 3 --resume
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py status
```

- **Expected cost (Step 6, 2 qualifying competitors = 432 runs, from `run.py probe-decision`):**
  - **Google (`gemini-4-hydrogen`, 432 runs):** **`$119.42` measured probe basis / `$149.27` with 25% margin** (`$157.40` incl. `$8.13` pre-freeze spend)
  - **OpenRouter (`deepseek/deepseek-v4.1-flash-1017`, 288 stateful runs):** **`~$4.30` measured basis / `$5.37` with 25% margin** (mostly Hindsight `C1`)
  - **Anthropic:** **`$0.00`**

---

## Step 7 — Post-Collection Blind Audit, Offline SWE-bench Grading, and Confirmatory Unblinding (`$0.00`)

Run strictly **after** both coding-model strata complete (`1,008 / 1,008` planned cells):

```bash
# 1. Export and score the 20-answer blind hand check (Edge Case E8)
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/summarise.py blind-audit --export
# After writing human labels to output/blind-audit-human.json:
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/summarise.py blind-audit --score experiments/32-generation-user-preferences-competitors-2026-12-14/output/blind-audit-human.json

# 2. Offline --network none SWE-bench Verified test-suite grading ($0.00)
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/run.py grade --phase main

# 3. Confirmatory H1 (competitors IUT) -> H2 (R vs R0 ablation) fixed-sequence sign-flip analysis, S1..S8 tables, and exploratory vendor-line-stripped table ($0.00)
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/summarise.py main
uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/analysis.py
```

---

## Combined Cost Summary Across All Paid Steps (2 Qualifying Competitors)

| Provider | Pre-Freeze Spend (actual ledgers) | Main Run (measured basis) | Main Run (with `1.25x` margin) | Total Projected (`run.py probe-decision`) | Registered Ceiling |
| --- | ---: | ---: | ---: | ---: | ---: |
| **Anthropic** (`claude-sonnet-5-5`) | `$8.9602` | `$33.8404` | `$42.3005` | **`$51.2607`** *(Sonnet main before `2026-12-16 00:00 UTC`)* | `$60.00` |
| **Google** (`gemini-4-hydrogen`) | `$8.1347` | `$119.4155` | `$149.2694` | **`$157.4041`** | `$170.00` |
| **OpenRouter** (`deepseek/deepseek-v4.1-flash-1017`) | `$2.5181` | `$9.6994` | `$12.1243` | **`$14.6424`** | `$50.00` |
| **All Providers Combined** | **`$19.6130`** | **`$162.9553`** | **`$203.6942`** | **`$223.3072`** *(inside `$250.00` binding ceiling)* | **`$250.00`** |
