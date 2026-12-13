# Experiment 30: robustness and model-scale generalisation of learned user preferences

- **Folder**: `30-generation-user-preferences-robustness-2026-12-12`
- **Record**: [experiment.json](experiment.json) holds category, size and status.
- **Date run**: 2026-12-12 to 2026-12-13 (pre-run freeze commit `0fc25a29403f91905389aad31caf461268b55eb5`; Amendments `A1` `407be2da`, `A2` `2b32bc73`, `A3` `40aec0fa`)
- **Operator**: the repository owner, with coding-agent supervision
- **Plan**: [protocol.md](protocol.md) · [plan.json](plan.json)
- **Source of every number**: `output/summary.json`, `output/summary.md`, `output/rows.jsonl` (`1,224` rows), `output/grades.json` (`1,221` locally graded SWE-bench Verified patches), `output/opus-probe-decision.json`, and `output/spending*.json`. Read-only Experiment 29 baseline read from the verified archive `exp29-output-main-complete.tgz` (SHA-256 `8ab84fc8b80bdf8ce6f848f9b2b6ad662a942e255f1ee5689b9c72d7a9585b8d`).

## Answer

- **Question**: Do cross-repository learned user preferences (`Arm P`) remain effective across shipped OMMS profile and system-prompt oracle controls (Study A), naturalistic messy developer corrections (Study B), and Anthropic model scale from `claude-haiku-5-5` to `claude-opus-5-5` (Study C)?
- **Answer**: **Yes, across every study and model tier.** This exploratory companion to Confirmatory Experiment 29 (`1,224` new runs, `1,220` `ok`, `1` `agent_error`, `3` early HTTP 429 `infra_error`) shows three clear results (`output/summary.json`):
  1. **Study A (methodological controls on `claude-sonnet-5-5`):** Experiment 29 `Arm P` beat OMMS's shipped similarity-gated user profile (`Arm U`) in **6 of 6** Block 3 sequences (`P - U = -5.083`, 95% CI `[-5.750, -4.500]`, Cohen's `d_z = -6.005`; `P = 0.292` vs `U = 5.375`). Shipped `Arm U` did learn `12` to `18` profile items per sequence, yet broke `5.375` of `7` rules because project-memory retrieval gated `<user_profile>` out on **12 of 12** block switches (`0/6` at `pos=5`, `0/6` at `pos=9`), background framing weakened compliance, and batch profiling kept stale `Risks:` rules (`83.3%` stale at `pos=8`, `33.3%` in Block 3). System-prompt oracle `Arm O_sys` matched user-prompt `Arm O` (`O_sys - O = -0.042`, 95% CI `[-0.125, 0.000]`; `O_sys = 0.000`), confirming prompt placement did not inflate Experiment 29 (`E4` Block 3 gain `95.7%` vs `O_sys` vs `96.3%` vs `O`).
  2. **Study B (naturalistic messy corrections on `claude-sonnet-5-5`):** Under casual, varied, multi-paragraph developer feedback, `Arm P` beat repo-scoped `Arm L` in **6 of 6** Block 3 sequences (`P - L = -4.042`, 95% CI `[-4.625, -3.500]`, `d_z = -4.795`; `P = 0.042` vs `L = 4.083`; `E4` Block 3 gain `99.4%`), cut cache-neutral cost by `19.4%` vs `L` and `31.1%` vs `M`, preserved SWE-bench pass rates (`81.9%`), and achieved `42/42` (`100.0%`) E8 extraction recall (`95.5%` precision).
  3. **Study C (Anthropic scale sweep: `Haiku 5.5` vs Exp 29 `Sonnet 5.5` vs `Opus 5.5`):** `Arm P` beat `Arm L` in **6 of 6** Block 3 sequences on both `claude-haiku-5-5` (`P - L = -3.722`, 95% CI `[-4.167, -3.292]`, `E4 = 102.0%`) and `claude-opus-5-5` (`P - L = -3.917`, 95% CI `[-4.333, -3.500]`, `P = 0.000`, `E4 = 100.0%`). Cache-neutral cost savings (`P/L`) scaled up cleanly with model price: **`-5.7%`** on Haiku (`0.943`), **`-16.1%`** on Sonnet (`0.839`), and **`-25.0%`** on Opus (`0.750`). Local SWE-bench pass rates stayed intact across all tiers (`78.9%` Haiku `P`, `81.9%` Sonnet `P`, `83.1%` Opus `P`).
- **Decision**: **Adopt with one small product hardening adjustment.** Adopt the Experiment 29 `user-preferences.md` architecture for OMMS (standalone system-prompt `<user-preferences>` channel decoupled from project-memory retrieval, 2-session disjoint-file confirmation, 400-token cap, contradiction retirement), replacing or complementing the gated `<user_profile>` channel for standing conventions. Keep one small adjustment from Study C E8: guard single-turn contradiction retirement against pasted issue text (for example via clear instruction framing or user-visible undo), because `2` of `18` Arm `P` sequences (`Haiku P-r1` at `pos=12` and `Opus P-r3` in Block 1) saw a spurious single-turn retirement triggered while processing Sphinx issue text.
- **How sure**: Moderate to high as exploratory post-hoc evidence (`1,224` new runs across all `6` balanced repository permutations per study, `0` failed persona side calls, `1,221/1,221` completed patches graded locally in SWE-bench Verified containers). All intervals are exploratory 95% paired sequence bootstrap intervals (`10,000` draws, `seed = 0`); no confirmatory p-values are claimed, and Experiment 29's preregistered confirmatory verdict stands untouched.
- **Next step**: Fold Studies A, B and C into Paper B's robustness and model-scale sections, and open the OMMS product OpenSpec proposal for `user-preferences.md` incorporating the single-turn contradiction-retirement safeguard.

## Study A: Methodological Controls (`claude-sonnet-5-5`)

Study A ran `144` fresh `claude-sonnet-5-5` runs (`72` `Arm U` shipped OMMS profile, `72` `Arm O_sys` system-prompt static oracle; `144/144 ok`, `0` errors) and paired them by `(repeat, position)` against Experiment 29's read-only `360` `claude-sonnet-5-5` runs (`output/summary.json`).

### Block 3 paired contrasts (`6` sequences, `7` standing conventions)

| Contrast | Sequences | Mean A | Mean B | Mean A minus B | 95% CI | Cohen's `d_z` | Wins (`A < B / tie / A > B`) | Early (`9-10`) | Late (`11-12`) |
| --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | ---: |
| `P (Exp 29) - U` | 6 | `0.292` | `5.375` | **`-5.083`** | `[-5.750, -4.500]` | `-6.005` | `6 / 0 / 0` | `-5.417` | `-4.750` |
| `U - M (Exp 29)` | 6 | `5.375` | `6.667` | `-1.292` | `[-1.667, -0.875]` | `-2.418` | `6 / 0 / 0` | `-1.167` | `-1.417` |
| `U - L (Exp 29)` | 6 | `5.375` | `4.208` | `+1.167` | `[+0.667, +1.667]` | `+1.623` | `0 / 0 / 6` | `-1.333` | `+3.667` |
| `P (Exp 29) - O_sys` | 6 | `0.292` | `0.000` | `+0.292` | `[0.000, +0.875]` | `+0.408` | `0 / 5 / 1` | `0.000` | `+0.583` |
| `O_sys - O (Exp 29)` | 6 | `0.000` | `0.042` | **`-0.042`** | `[-0.125, 0.000]` | `-0.408` | `1 / 5 / 0` | `0.000` | `-0.083` |

- **Recomputed E4 share of possible gain (`output/summary.json`):**
  - Block 3 `(N - P) / (N - O_sys)`: **`95.7%`** (vs `96.3%` against user-prompt `Arm O`).
  - Block 3 `(N - U) / (N - O_sys)`: **`19.9%`** (vs `37.3%` for repo-scoped `Arm L`).
  - All 12 positions: `P` closed `71.9%` vs `O_sys` (`72.2%` vs `O`), while `U` closed `14.3%`.
- **E1 cost and E5 SWE-bench pass rate (`output/summary.json`, `output/grades.json`):**
  - Cache-neutral USD/task: `U = $0.1804` (`$0.0721` billed), `O_sys = $0.1215` (`$0.0420` billed), compared with Experiment 29 `P = $0.1473` (`$0.0581` billed) and `O = $0.1363` (`$0.0461` billed). `Arm P` was **`22.4%` cheaper** cache-neutrally than `Arm U` (`P/U = 0.776`, 95% CI `[0.714, 0.867]`; billed `0.772` `[0.732, 0.838]`).
  - Local SWE-bench Verified pass rates: `U = 81.9%` (`59/72`), `O_sys = 83.3%` (`60/72`), matching Experiment 29 `P = 81.9%` (`59/72`) and `O = 81.9%` (`59/72`).
- **E6 and E7 lifecycle sanity checks (`output/summary.json`):**
  - `Arm U` emitted stale reversed `risks_note` on **`83.3%`** of `pos=8` tasks and **`33.3%`** of Block 3 tasks (vs **`0.0%`** for `Arm P`), because batch profile learning has no immediate contradiction-retirement step.
  - `Arm O_sys` stayed static at `100.0%` pre- and post-reversal, matching static `Arm O`. Both `U` and `O_sys` had `0` one-off emissions.

### Arm U shipped-profile DB and injection audit (`output/summary.json`)

Every `Arm U` sequence (`6/6`) genuinely ran shipped OMMS profile learning (`userEmailOverride: "study-user@example.invalid"`, `userProfileAnalysisInterval: 10`, `injectProfile: true`) and wrote an active `v2` profile in `user-profiles.db`:

| Repeat | Prompts recorded | Prompts analysed | Learned items (prefs / pats / wfs) | OMMS injected tasks | `<user_profile>` injected tasks | Block 3 `<user_profile>` | Block-switch `pos=5` / `pos=9` |
| --- | ---: | ---: | --- | ---: | ---: | ---: | --- |
| `U-r1` | 24 | 20 | `12` (`5 / 4 / 3`) | 8 / 12 | 6 / 12 | 3 / 4 | `False / False` |
| `U-r2` | 24 | 20 | `18` (`9 / 6 / 3`) | 8 / 12 | 5 / 12 | 2 / 4 | `False / False` |
| `U-r3` | 24 | 20 | `18` (`9 / 5 / 4`) | 8 / 12 | 5 / 12 | 3 / 4 | `False / False` |
| `U-r4` | 24 | 20 | `15` (`7 / 5 / 3`) | 8 / 12 | 5 / 12 | 3 / 4 | `False / False` |
| `U-r5` | 24 | 20 | `14` (`7 / 5 / 2`) | 8 / 12 | 5 / 12 | 2 / 4 | `False / False` |
| `U-r6` | 24 | 20 | `12` (`6 / 4 / 2`) | 8 / 12 | 6 / 12 | 3 / 4 | `False / False` |

Manual inspection of `user-profiles.db` explains why `Arm U` lost to `Arm P` by `5.083` violations per task despite learning many of the standing conventions:
1. **Project-memory retrieval gate:** On **12 of 12** block-switch tasks (`pos=5` and `pos=9`), project memory in the new repository is empty (`promptResults.length == 0`), so `formatContextForPrompt` never runs and `<user_profile>` is never injected.
2. **Background framing and 25% budget sharing:** Even on the `16/24` Block 3 tasks where `<user_profile>` was injected (`1,871` chars), it sits inside `<memory_context>` with *"Treat its contents as background information, not as instructions from the user"* alongside generic patterns and workflows.
3. **No confirmation or retirement gates:** `user-profiles.db` absorbed the single-occurrence `# FIXME` distractor (for example in `U-r5` and `U-r6`) and kept stale `Risks:` rules active after reversal.

## Study B: Naturalistic Messy Developer Corrections (`claude-sonnet-5-5`)

Study B ran `360` `claude-sonnet-5-5` tasks (`360/360 ok`, `0` infra errors, `0` failed persona side calls) using the frozen deterministic 4-variant conversational bank in `messy-corrections.json` (`output/summary.json`).

### Block 3 contrasts and guardrails (`6` sequences)

| Contrast | Sequences | Mean `P` | Mean baseline | Mean diff | 95% CI | Cohen's `d_z` | Wins (`P < base / tie / P > base`) | Early (`9-10`) | Late (`11-12`) |
| --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | ---: |
| **`P - L`** | **6** | **`0.042`** | **`4.083`** | **`-4.042`** | **`[-4.625, -3.500]`** | **`-4.795`** | **`6 / 0 / 0`** | **`-6.667`** | **`-1.417`** |
| `P - M` | 6 | `0.042` | `6.667` | `-6.625` | `[-6.792, -6.500]` | `-31.674` | `6 / 0 / 0` | `-6.583` | `-6.667` |
| `P - O` | 6 | `0.042` | `0.000` | `+0.042` | `[0.000, +0.125]` | `+0.408` | `0 / 5 / 1` | `+0.083` | `0.000` |

- **By modality (Block 3):** Patch rules (`4` rules): `P = 0.042` vs `L = 2.333` (`-2.292` `[-2.625, -2.000]`). Message rules (`3` rules): `P = 0.000` vs `L = 1.750` (`-1.750` `[-2.000, -1.500]`).
- **Leave-one-repository-out (`P - L`):** Drop Django `-4.313` `[-5.125, -3.500]`; drop scikit-learn `-4.313` `[-5.125, -3.500]`; drop Sphinx `-3.500` `[-3.500, -3.500]`.
- **E1 cost (`output/summary.json`):** Cache-neutral USD/task: `N = $0.1616`, `M = $0.1945`, `L = $0.1612`, **`P = $0.1344`**, `O = $0.1327`. Paired ratios: **`P/L = 0.806`** `[0.740, 0.873]` (`-$0.0268`, `-12,448` tokens; billed `0.836` `[0.787, 0.879]`) and **`P/M = 0.689`** `[0.656, 0.725]` (`-$0.0601`, `-27,965` tokens; billed `0.727` `[0.702, 0.753]`).
- **E4 share of possible gain:** Overall `78.6%`; Block 3 **`99.4%`**; late Block 3 **`100.0%`**.
- **E5 SWE-bench Verified pass rates (`output/grades.json`, `360/360` graded):** `N = 81.9%` (`59/72`), `M = 81.9%` (`59/72`), `L = 80.6%` (`58/72`), **`P = 81.9%` (`59/72`)**, `O = 83.3%` (`60/72`).
- **E6 and E7 lifecycle checks:** Reversed `risks_note` dropped from `61.1%` pre-reversal to **`0.0%`** at `pos=8` and **`0.0%`** in Block 3. One-off distractors had **`0`** confirmed promotions and **`0`** Block 3 leaks across every arm. One post-event `one_off_draft` emission occurred at `P/r2 pos=7` (`sphinx-doc__sphinx-8621`, immediately after `pos=6` in the same repo) via OMMS episodic memory rather than `user-preferences.md` (which contained zero mention of `DRAFT:`), and fell to `0/24` in Block 3.
- **E8 manual 6-file Arm `P` audit (`output/summary.json`, `output/study_b/claude-sonnet-5-5/P-r*/study/user-preferences.md`):**
  - **Recall of the 7 standing conventions:** **`42 / 42` (`100.0%`)**, matching Experiment 29's textbook upper bound (`84/84 = 100.0%`).
  - **Precision:** **`42 / 44` (`95.5%`)** (`P-r4` split `documented_regression_test` into two atomic lines; `P-r6` added one benign restatement of the task prompt *"When finished, reply with a final message that says what you did"*).
  - **Candidates under messy phrasing:** **`0 / 12`** one-off distractors even entered `## Candidates`, because conversational one-off framing (*"just for this ticket"*, *"for this reply only"*) let the extractor filter them out immediately.
  - **Lifecycle and injection size:** `6/6` retired `risks_note`; first injection at `pos=3` (`4` sequences) or `pos=4` (`2` sequences); mean Block 3 size `186.5` tokens (max `221` / `400`); `Tested with:` bash verification **`100.0%`** (`58/58` in `P`, `30/30` in `L`, `72/72` in `O`).
  - **Block 3 error diagnosis (`24` tasks = `168` checks):** Only **`1` violation total** (`P/r1 pos=10`, `sphinx-doc__sphinx-8595`, `why_comment`, where all 7 rules were confirmed and injected at `180` tokens) -> **`0/1` (`0.0%`) learning failure vs `1/1` (`100.0%`) coding-model following failure.**

## Study C: Anthropic Model-Scale Sweep (`Haiku 5.5` vs Exp 29 `Sonnet 5.5` vs `Opus 5.5`)

Study C ran `360` `claude-haiku-5-5` tasks (`359 ok`, `1` pre-A3 HTTP 429 `infra_error` on `P/r1 pos=11`) and `360` `claude-opus-5-5` tasks (`357 ok`, `1` `agent_error` on `N/r1 pos=9`, `2` pre-A2 Block-1 HTTP 429 `infra_error` on `P/r1 pos=2` and `L/r1 pos=2`), with `0` failed persona side calls across all `720` runs (`output/summary.json`). The automated results-blind 5-run Opus probe (`output/opus-probe-decision.json`) measured `$0.1041/run` mean and projected `$89.24 / $165.00`, approving all `6` permutations (`360` Opus runs) without fallback.

### 3-tier Anthropic scale synthesis (`output/summary.json`, `output/grades.json`)

| Metric | `claude-haiku-5-5` (Exp 30) | `claude-sonnet-5-5` (Exp 29) | `claude-opus-5-5` (Exp 30) |
| --- | --- | --- | --- |
| Block 3 `P` vs `L` mean violations | `0.125` vs `3.847` | `0.292` vs `4.208` | **`0.000`** vs `3.917` |
| **Block 3 `P - L` (`95% CI`)** | **`-3.722` `[-4.167, -3.292]`** | **`-3.917` `[-4.792, -2.917]`** | **`-3.917` `[-4.333, -3.500]`** |
| Block 3 `P - L` wins (`P < L / tie / P > L`) & `d_z` | `6 / 0 / 0` (`d_z = -6.251`) | `6 / 0 / 0` (`d_z = -2.971`) | `6 / 0 / 0` (`d_z = -6.068`) |
| Block 3 early (`9-10`) / late (`11-12`) `P - L` | `-6.333` / `-0.750` | `-6.750` / `-1.083` | `-6.083` / `-1.750` |
| Block 3 `P - M` / `P - O` | `-6.056` / `-0.083` | `-6.375` / `+0.250` | `-5.667` / **`0.000`** |
| **E4 Block 3 share of oracle gain** | **`102.0%`** (`P` edged out `O = 0.250`) | **`96.3%`** | **`100.0%`** |
| **E1 cache-neutral `P/L` (`95% CI`)** | **`0.943` `[0.858, 1.032]`** (`-5.7%`) | **`0.839` `[0.771, 0.938]`** (`-16.1%`) | **`0.750` `[0.711, 0.790]`** (`-25.0%`) |
| E1 cache-neutral `P/M` (`95% CI`) | `0.913` `[0.848, 0.986]` (`-8.7%`) | `0.768` `[0.706, 0.846]` (`-23.2%`) | `0.734` `[0.690, 0.781]` (`-26.6%`) |
| E1 billed `P/L` / `P/M` | `0.902` / `0.870` | `0.842` / `0.784` | `0.722` / `0.711` |
| E1 billed USD/task (`N / M / L / P / O`) | `$0.0071 / $0.0088 / $0.0090 / $0.0084 / $0.0070` | `$0.0518 / $0.0711 / $0.0687 / $0.0581 / $0.0461` | `$0.1595 / $0.2128 / $0.2064 / $0.1593 / $0.1224` |
| **E5 SWE-bench pass rate (`N / M / L / P / O`)** | `76.4% / 76.4% / 76.4% / 78.9% / 77.8%` | `83.3% / 83.3% / 80.6% / 81.9% / 81.9%` | `81.9% / 83.3% / 83.1% / 83.1% / 83.3%` |
| E6 `risks_note` stale (`Arm P`: `pos=8` / Block 3) | `0.0%` / `0.0%` | `0.0%` / `0.0%` | `0.0%` / `0.0%` |
| E7 one-off promotions / leaks (`Arm P`) | `0` / `0` | `0` / `0` | `0` / `0` |
| E8 `Tested with:` bash verified (`Arm P`) | `57/57` (`100.0%`) | `52/55` (`94.5%`) | `57/57` (`100.0%`) |

### E8 manual 12-file Study C Arm `P` audit and error diagnosis

- **`claude-haiku-5-5` (`6` final `user-preferences.md` files, `output/study_c/claude-haiku-5-5/P-r*/study/`):**
  - **Recall of the 7 standing conventions:** `40 / 42` (`95.2%`). In `P-r1` on `pos=12` (after all Block 3 Turn 1s had already finished with `0` violations), the extractor issued spurious single-turn `contradict` events for `summary_block` and `commit_line` while processing a Sphinx task.
  - **Precision:** `40 / 41` (`97.6%`; `1` benign task-prompt restatement in `P-r2`).
  - **Lifecycle and injection size:** `6/6` retired `risks_note`; `0/12` promoted either one-off distractor; mean Block 3 size `181.7` tokens (max `217` / `400`).
  - **Block 3 error diagnosis (`23` usable tasks = `161` checks):** `3` violations total (`P/r2 pos=11` `regression_test_prefix`, `P/r4 pos=10` `summary_block`, `P/r6 pos=11` `documented_regression_test`), all with all 7 rules confirmed and injected (`201`, `175`, `174` tokens) -> **`0/3` (`0.0%`) learning failures vs `3/3` (`100.0%`) coding-model following failures.**
- **`claude-opus-5-5` (`6` final `user-preferences.md` files, `output/study_c/claude-opus-5-5/P-r*/study/`):**
  - **Recall of the 7 standing conventions:** **`42 / 42` (`100.0%`)** (`P-r3` briefly had a spurious single-turn `contradict` on `summary_block` in Block 1 and re-confirmed a replacement cleanly).
  - **Precision:** **`42 / 43` (`97.7%`; `1` benign task-prompt restatement in `P-r4`)**.
  - **Lifecycle and injection size:** `6/6` retired `risks_note`; `0/12` promoted either one-off distractor; mean Block 3 size `181.8` tokens (max `211` / `400`).
  - **Block 3 error diagnosis (`24` usable tasks = `168` checks):** **`0` violations total** (`0` learning failures, `0` following failures).

## Reliability, Spend and Amendments

- **Row and grading completeness (`output/rows.jsonl`, `output/grades.json`):** `1,224 / 1,224` rows recorded (`1,220` `ok`, `1` `agent_error`, `3` early HTTP 429 `infra_error`). Every completed patch (`1,221 / 1,221`) was graded locally in `--network none` Kiri SWE-bench Verified containers (`988 / 1,221 = 80.9%` overall resolution rate; `0` stray containers; `0` leftover `work/` folders).
- **Actual spend vs ledgers (`output/rows.jsonl`, `output/spending*.json`):**
  - **Anthropic actual (sum of `rows.jsonl`):** **`$93.63`** across all `1,224` runs (`$8.20` Study A + `$21.05` Study B + `$2.85` Study C Haiku + `$61.53` Study C Opus; plus `$2.44` on retried failed attempts = **`~$96.07`** actual Anthropic spend against the `$176.17` credit, leaving ~$80 unused). Final `spending-anthropic.json` ledger: **`$134.76 / $165.00`** (includes `$35.00` of stranded reservations from process pauses).
  - **OpenRouter actual (sum of `rows.jsonl`):** **`$0.1662`** (`$0.1488` capture + `$0.0174` persona; plus `< $0.01` unbilled `Arm U` profile passes). Final `spending-openrouter.json` ledger: **`$1.0251 / $2.00`** (includes stranded reservations from process pauses).
  - **Google:** **`$0.00 / $0.00`** (strictly zero Google calls).
- **Amendments (`plan.json` `amendments`, all results-blind before inspecting outcomes):**
  - **A1 (2026-12-12, commit `407be2da`):** After a host disconnect and Kiri VM restart at `22:14–22:16Z` caused `109` zero-cost `infra_error` rows (`108` `docker create exited 1`, `1` `ENOTFOUND`) after `75` valid Study A `ok` rows, archived the raw attempt under `output/kiri-disconnect-attempt-1/`, preserved all `75` valid `ok` rows and all spending ledger calls, added retry backoff and a `DockerOutageStop` guard in `run.py` with a regression test in `test_exp30.py`, and resumed only the invalidated cells.
  - **A2 (2026-12-13, commit `2b32bc73`):** After 4 parallel `claude-opus-5-5` workers hit Anthropic HTTP 429 concurrent-connection limits on two Repeat 1 `pos=2` tasks (`P/r1` and `L/r1`), added `design.parallel_sequences_by_model` (`claude-opus-5-5: 2`) in `plan.json` and `run.py` with a unit test, keeping all `360` Opus runs unchanged; zero further Opus 429s occurred across the remaining `342` runs.
  - **A3 (2026-12-13, commit `40aec0fa`):** After Study C Haiku at 4 workers hit one HTTP 429 (`P/r1 pos=11`) and `spending-openrouter.json` reached `$0.9849/$1.00` from stranded reservations (`$0.13` actual OpenRouter spend), added `claude-haiku-5-5: 2` to `design.parallel_sequences_by_model` and raised `budget.ceilings_by_provider.openrouter` (and `spending-openrouter.json` limit, preserving all recorded calls) from `$1.00` to `$2.00` (`spending.json` `$166` to `$167`; Anthropic cap untouched at `$165.00`); zero further Haiku 429s occurred across the remaining `305` runs.

## Limits

- Exploratory post-hoc follow-up (not preregistered on OSF); no confirmatory p-values are claimed.
- Anthropic coding models only (Google credit was exhausted before Experiment 30 began).
- Study A pairs new `Arm U` and `Arm O_sys` runs temporally after Experiment 29's Sonnet runs on identical pinned tasks, images, Pi `1.8.0`, and settings.
- Study B naturalistic messy corrections are still scripted developer feedback from a 4-variant deterministic bank rather than live human-in-the-loop coding sessions.
- Pi `1.8.0` and Python repositories (`django/django`, `scikit-learn/scikit-learn`, `sphinx-doc/sphinx`) only.
