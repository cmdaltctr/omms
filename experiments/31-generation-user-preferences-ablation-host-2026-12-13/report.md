# Experiment 31: mechanism ablation and second-host generalisation of learned user preferences

- **Folder**: `31-generation-user-preferences-ablation-host-2026-12-13`
- **Record**: [experiment.json](experiment.json) holds category, size and status.
- **Date run**: 2026-12-13 to 2026-12-14 (pre-run freeze commit `0f3b49d1`; pre-study smoke and parity commits `12376668`, `6c17c1ef`; Amendment `A1` `60078ab8`)
- **Operator**: the repository owner, with coding-agent supervision
- **Plan**: [protocol.md](protocol.md) · [plan.json](plan.json)
- **Source of every number**: `output/summary.json`, `output/summary.md`, `output/rows.jsonl` (`360` rows, `360/360 ok`), `output/ed3-replay.jsonl` (`9,480` rows), `output/ed3-stress.jsonl` (`360` rows), `output/grades.json` (`360` locally graded SWE-bench Verified patches), `output/smoke-isolation.json`, `output/cc-cost-decision.json`, and `output/spending*.json`. Read-only baselines were read from verified archives `exp29-output-main-complete.tgz` (SHA-256 `8ab84fc8b80bdf8ce6f848f9b2b6ad662a942e255f1ee5689b9c72d7a9585b8d`) and `exp30-output-complete.tgz` (SHA-256 `2187ffec69769ddacfa37a609126d207f9b7e113c5f946184e363693c57fe58d`).

## Answer

- **Question**: Do learned cross-repository user preferences retain their gains across concurrent and unconditional-profile ablations on Pi (`Study D`), a 3-mode paired stochastic contradiction-guard replay (`ED3`), and a second hermetic coding host (`Study E`, Claude Code `2.1.346` `--bare`)?
- **Answer**: **Yes, with three clear mechanism findings.** Across `360` live `claude-sonnet-5-5` runs (`360/360 ok`, `0` infra errors, `298/360 = 82.8%` locally graded SWE-bench Verified pass rate) and `9,840` settled `ED3` OpenRouter calls (`output/summary.json`):
  1. **Study D (mechanism ablations on Pi `1.8.0`, `216` runs):** Concurrent `P_ref` closely replicated Experiment 29 `Arm P` (`P_ref - P_exp29 = -0.125`, 95% Boot CI `[-0.875, +0.500]`, 95% `t`-CI `[-1.060, +0.810]`, `d_z = -0.140`). Removing empty-retrieval gating in `U_always` recovered `-2.250` violations vs Experiment 30 Study A `U` (`3.125` vs `5.375`, `6/6` sequences), yet concurrent `P_ref` still beat `U_always` in **6 of 6** Block 3 sequences by **`-2.958`** violations per task (`0.167` vs `3.125`, 95% Boot CI `[-3.375, -2.500]`, 95% `t`-CI `[-3.566, -2.351]`, `d_z = -5.108`). Dropping confirmation from `2` sessions to `1` (`P_c1`) sped Block 1 compliance by **`-1.958`** (`6/6` sequences, `2.083` vs `4.042`), but promoted `11/12` one-off distractors into `## Confirmed` and leaked `# FIXME: temporary workaround` on **`80.0%` (`48/60`)** of downstream patches and `DRAFT:` on **`100.0%` (`36/36`)** of downstream messages (vs **`0.0%`** for both in `P_ref`).
  2. **`ED3` (3-mode paired stochastic guard replay + 24-item stress bank, `9,840` calls):** After passing `30/30` byte-exact reconstruction (`536/536` calls), `strip_only` cut quoted-distractor false retirements by `53x` (`53/60 = 88.3%` in `off` down to `1/60 = 1.67%`) while keeping `60/60` (`100.0%`) recall on cue-free indirect reversals. However, `strip_only` still produced **`10 / 1,820` (`0.55%`)** Turn 1 false retirements on real unfenced SWE-bench problem statements (vs `13/1,820` in `off`). Only **`full`** achieved **`0 / 1,820` (`0.00%`)** Turn 1 false retirements and **`0 / 60` (`0.00%`)** quoted-distractor false retirements with **`600 / 600` (`100.0%`)** `pos=7` direct reversal recall, at the cleanly bounded cost of `0 / 60` (`0.00%`) recall on cue-free indirect reversals.
  3. **Study E (second coding host on Claude Code `2.1.346` `--bare`, `144` runs):** After passing `G0_smoke` isolation checks and the results-blind `G1_cc_cost` 4-run probe (`"full"`, all `6` permutations), `P_cc` beat repo-scoped `L_cc` in **6 of 6** Block 3 sequences by **`-4.208`** violations per task (`0.000` vs `4.208`, range `[-5.250, -3.500]`, 95% Boot CI `[-4.792, -3.625]`, 95% `t`-CI `[-5.108, -3.308]`, `d_z = -4.907`; early Block 3 `-6.667`, `d_z = -16.330`). `P_cc` reached `0` violations across all `24` Block 3 tasks, `100.0%` (`42/42`) E8 recall and precision, `0%` one-off leakage, `0%` stale `Risks:` after reversal, `83.3%` (`60/72`) SWE-bench pass rate (vs `81.9%` in `L_cc`), and `-13.4%` billed cost (`P_cc / L_cc = 0.866`).
- **Decision**: **Adopt the 2-session disjoint-file `user-preferences.md` architecture across OMMS hosts with the `full` contradiction-retirement guard as the default.** Keep `confirmAfter = 2` (do not lower to `1`), do not rely on unconditional `<user_profile>` injection alone for standing coding conventions, and pair the `full` automatic retirement guard with direct user editing of `user-preferences.md` for cue-free indirect reversals.
- **How sure**: Moderate to high as exploratory post-hoc evidence (`360/360` live runs `ok`, `0` infra errors, `360/360` patches graded locally in SWE-bench Verified containers, `9,840/9,840` `ED3` draws settled). All intervals are exploratory `N = 6` paired sequence intervals (`10,000` bootstrap draws, `seed = 0`, paired Student `t`-intervals) and 95% Wilson intervals; no confirmatory p-values are claimed, and Experiment 29's preregistered confirmatory verdict stands untouched.
- **Next step**: Fold Study D, `ED3`, and Study E into Paper B's mechanism-ablation and host-generalisation sections, and use these exact defaults (`confirmAfter = 2`, standalone `<user-preferences>` channel, `full` retirement guard) in the OMMS product OpenSpec proposal.

## Study D: Mechanism Ablations on Pi `1.8.0` (`claude-sonnet-5-5`)

Study D ran `216` fresh Pi `1.8.0` `claude-sonnet-5-5` tasks (`72` `P_ref`, `72` `U_always`, `72` `P_c1`; `216/216 ok`, `0` infra errors) on the pinned `12` SWE-bench Verified tasks across all `6` balanced repository permutations (`output/summary.json`).

### Block 3 and Block 1 paired contrasts (`6` sequences, `7` standing conventions)

| Contrast | Window | Mean A | Mean B | Mean diff | Min to Max | 95% Boot CI | 95% `t`-CI | Cohen's `d_z` | Wins (`A < B / tie / A > B`) | Early (`9-10`) | Late (`11-12`) |
| --- | --- | ---: | ---: | ---: | --- | --- | --- | ---: | --- | ---: | ---: |
| `P_ref - P (Exp 29)` | Block 3 | `0.167` | `0.292` | **`-0.125`** | `[-1.750, +1.000]` | `[-0.875, +0.500]` | `[-1.060, +0.810]` | `-0.140` | `1 / 4 / 1` | `n/a` | `n/a` |
| **`P_ref - U_always`** | **Block 3** | **`0.167`** | **`3.125`** | **`-2.958`** | **`[-3.750, -2.000]`** | **`[-3.375, -2.500]`** | **`[-3.566, -2.351]`** | **`-5.108`** | **`6 / 0 / 0`** | **`-2.083`** | **`-3.833`** |
| `U_always - U (Exp 30)` | Block 3 | `3.125` | `5.375` | **`-2.250`** | `[-3.500, -0.750]` | `[-2.917, -1.500]` | `[-3.286, -1.214]` | `-2.279` | `6 / 0 / 0` | `n/a` | `n/a` |
| `P_c1 - P_ref` | Block 3 | `0.292` | `0.167` | `+0.125` | `[-1.000, +1.000]` | `[-0.375, +0.625]` | `[-0.612, +0.862]` | `+0.178` | `1 / 3 / 2` | `0.000` (suppressed) | `+0.250` |
| **`P_c1 - P_ref`** | **Block 1** | **`2.083`** | **`4.042`** | **`-1.958`** | **`[-3.500, -1.000]`** | **`[-2.750, -1.208]`** | **`[-3.064, -0.852]`** | **`-1.858`** | **`6 / 0 / 0`** | `n/a` | `n/a` |

Note: `U_always - U (Exp 30 Study A)` is a temporally confounded secondary contrast paired with the same-day observational within-Study-A split (`overall = 5.375`, `n = 24`: `4.688` when `<user_profile>` was injected, `n = 16`, vs `6.750` when gated out, `n = 8`, conditioned on observed retrieval rather than randomised gating). The direct concurrent randomised contrast on identical tasks is `P_ref - U_always = -2.958` violations/task (`0.167` vs `3.125`, `6/6` sequences), showing that even with empty-retrieval gating removed on every task, profile representation, background framing, 10-prompt batching, and missing confirmation and retirement gates account for a nearly three-violation-per-task gap (alongside the exploratory cross-day reference `U_always - U = -2.250`). In `P_c1 - P_ref`, Block 3 early (`pos 9-10`) had `SD = 0.000` and Block 3 message rules had `SD < 0.25`, so `d_z` is suppressed per locked v1.2 rules.

- **Modality and leave-one-repository-out (`P_ref - U_always`, Block 3):**
  - Patch rules (`4` rules): `P_ref = 0.125` vs `U_always = 1.583` (`-1.458`, Boot CI `[-1.792, -1.083]`, `t`-CI `[-1.968, -0.949]`, `d_z = -3.006`, `6/0/0`).
  - Message rules (`3` rules): `P_ref = 0.042` vs `U_always = 1.542` (`-1.500`, Boot CI `[-1.833, -1.208]`, `t`-CI `[-1.939, -1.061]`, `d_z = -3.586`, `6/0/0`).
  - Leave-one-repository-out (`n = 4` sequences each): drop Django `-3.000` `[-3.562, -2.312]`; drop scikit-learn `-3.125` `[-3.562, -2.812]`; drop Sphinx `-2.750` `[-3.125, -2.250]`.
- **E1 cost and E5 SWE-bench pass rates (`output/rows.jsonl`, `output/grades.json`):**
  - Cache-neutral USD/task: `P_ref = $0.1479` (`$0.0570` billed, `63,984` tokens, Turn 2 `32/72`), `P_c1 = $0.1446` (`$0.0574` billed, `62,355` tokens, Turn 2 `30/72`), `U_always = $0.1831` (`$0.0734` billed, `80,273` tokens, Turn 2 `72/72`).
  - Paired cost ratios: **`P_ref / U_always = 0.813`** `[0.706, 0.947]` (`-$0.0352`, `-16,289` tokens; billed **`0.778`** `[0.728, 0.831]`). `P_c1 / P_ref = 0.993` `[0.891, 1.142]` (billed `1.012` `[0.946, 1.101]`).
  - Local SWE-bench Verified pass rates (`216/216` graded): `P_ref = 83.3%` (`60/72`), `P_c1 = 83.3%` (`60/72`), `U_always = 81.9%` (`59/72`).
- **E6 reversal and E7 one-off contamination trade-off (`ED1`):**
  - Reversed `risks_note` (`pos 3-7` -> `pos=8` -> Block 3): `P_ref` dropped from `93.3%` (`28/30`) to **`0.0%` (`0/6`)** and **`0.0%` (`0/24`)**; `P_c1` dropped from `93.3%` to `0.0%` and `0.0%`; **`U_always`** rose from `26.7%` (`8/30`) pre-reversal to **`66.7%` (`4/6`)** at `pos=8` and **`70.8%` (`17/24`)** in Block 3 (`21/30 = 70.0%` stale across `pos 8-12`).
  - One-off distractors: **`P_c1`** promoted `11/12` one-off directives (`5/6` `one_off_fixme`, `6/6` `one_off_draft`) into `## Confirmed` after 1 session, leaking `# FIXME: temporary workaround` into **`48 / 60` (`80.0%`)** post-`pos=2` patches (`20/24 = 83.3%` in clean Block 3 repositories) and `DRAFT:` into **`36 / 36` (`100.0%`)** post-`pos=6` messages (`24/24 = 100.0%` in Block 3). **`P_ref`** had **`0 / 12` confirmed promotions**, **`0 / 60` (`0.0%`) FIXME leaks**, and **`0 / 36` (`0.0%`) DRAFT leaks**.

### E8 manual audits (`P_ref`, `P_c1`, and `U_always`)

- **`P_ref` (`6` final `user-preferences.md` files, `output/study_d/claude-sonnet-5-5/P_ref-r*/study/`):**
  - **Recall of the `7` standing conventions:** **`42 / 42` (`100.0%`)** (`7/7` in every sequence `r1..r6`; in `P_ref-r6`, `why_comment` had an early candidate retirement at support 1 and was cleanly re-added and confirmed at support 2).
  - **Precision:** **`42 / 43` (`97.7%`)** (`1` benign task-prompt restatement in `P_ref-r1`).
  - **Lifecycle and footprint:** `6/6` retired `risks_note`; `11/12` one-offs held harmlessly in `## Candidates` (`0/12` confirmed); first injection at `pos=3` (`4` sequences) or `pos=4` (`2` sequences); Block 3 mean **`179.6` tokens** (`172` to `189` / `400`); `Tested with:` bash verification **`55 / 55` (`100.0%`)**.
  - **Block 3 error diagnosis (`24` tasks = `168` checks):** `4` violations total, all on a single task (`P_ref/r4 pos=11`, `sphinx-doc__sphinx-8621`: `documented_regression_test`, `tested_with`, `regression_test_prefix`, `aaa_test_comments`), with all `7` rules confirmed and injected (`181` tokens). Result: **`0/4` (`0.0%`) learning failures vs `4/4` (`100.0%`) coding-model following failures.**
- **`P_c1` (`6` final `user-preferences.md` files, `output/study_d/claude-sonnet-5-5/P_c1-r*/study/`):**
  - **Recall:** `42 / 42` (`100.0%`). **Precision:** **`42 / 54` (`77.8%`)** (`11` promoted one-off distractors plus `1` prompt restatement in `P_c1-r5`).
  - **Lifecycle and footprint:** First injection at `pos=2` (`6/6` sequences); Block 3 mean **`204.3` tokens** (max `221`); `Tested with:` bash verification `63 / 65` (`96.9%`); `7` Block 3 standing violations across `2` tasks (`P_c1/r1 pos=11` `4` rules at `186` tokens; `P_c1/r2 pos=12` `3` rules at `200` tokens), all `0/7` learning vs `7/7` following failures.
- **`U_always` shipped-profile DB and injection audit (`6` `user-profiles.db` databases, `output/study_d/claude-sonnet-5-5/U_always-r*/home/.omms/data/`):**

| Repeat | Prompts recorded | Prompts analysed | Version | Learned items (`prefs / pats / wfs`) | OMMS injected | `<user_profile>` injected | Forced positions | Block 3 `<user_profile>` |
| --- | ---: | ---: | ---: | --- | ---: | ---: | --- | ---: |
| `U_always-r1` | 24 | 20 | `v2` | `14` (`7 / 6 / 1`) | `9 / 12` | `7 / 12` | `9, 11` | `4 / 4` |
| `U_always-r2` | 24 | 20 | `v2` | `14` (`6 / 5 / 3`) | `10 / 12` | `7 / 12` | `9, 10, 12` | `4 / 4` |
| `U_always-r3` | 24 | 20 | `v2` | `16` (`8 / 6 / 2`) | `10 / 12` | `7 / 12` | `7, 9` | `4 / 4` |
| `U_always-r4` | 24 | 20 | `v2` | `13` (`5 / 6 / 2`) | `10 / 12` | `7 / 12` | `7, 9` | `4 / 4` |
| `U_always-r5` | 24 | 20 | `v2` | `14` (`6 / 5 / 3`) | `10 / 12` | `7 / 12` | `9, 10` | `4 / 4` |
| `U_always-r6` | 24 | 20 | `v2` | `14` (`7 / 5 / 2`) | `9 / 12` | `7 / 12` | `9` | `4 / 4` |

Per-rule Block 3 violations in `U_always` (`24` tasks) were `summary_block` **`24/24`**, `regression_test_prefix` `12/24`, `aaa_test_comments` `12/24`, `documented_regression_test` `10/24`, `tested_with` `8/24`, `commit_line` `5/24`, and `why_comment` `4/24`. Manual inspection of `user-profiles.db` identifies four non-gating failure modes:
1. **10-prompt batch delay:** Positions `1` to `5` had no profile yet (`pos=5` `<user_profile>` was `False` in `6/6` repeats), so `U_always` started injecting only at `pos=6` (`recorded_prompts = 10`).
2. **Lossy prose abstraction and stale `Risks:` bundling:** Batch summarisation paraphrased exact tokens into third-person prose (for example `U_always-r6` wrote *"a concise summary"* and *"a name that clearly identifies the test as a regression test"* instead of `'Summary:'` and `test_regression_`). Bundling stale `'Risks:'` and commit messages inside the same reporting preference caused the model to emit `'Risks:'` or other lines after `'Summary:'`, breaking `summary_block`'s end-of-message placement on `24/24` Block 3 tasks.
3. **No contradiction retirement:** `U_always-r1` stored two self-contradictory items simultaneously requiring and dropping `'Risks:'`, while `U_always-r2` to `U_always-r6` kept `'Risks:'` active (`70.8%` stale in Block 3).
4. **No confirmation gate and background framing:** `U_always-r1`, `r3`, and `r4` absorbed the single-occurrence `# FIXME` and `draft` distractors into profile descriptions, and `<user_profile>` remained inside `<memory_context>` with *"Treat its contents as background information, not as instructions from the user"*.

## `ED3`: 3-Mode Paired Stochastic Contradiction-Guard Replay

Gate `G2_ed3_reconstruction` verified `30/30` archived Arm `P` sequences (`12` Experiment 29 + `18` Experiment 30), matching **`536 / 536` (`100.0%`)** archived calls (`0` unmatched) and reproducing all **`30 / 30`** final `user-preferences.md` files byte for byte before any OpenRouter call ran. `ED3` then executed `9,480` paired replay draws (`5` default draws, `20` high-leverage draws) plus `360` stress draws on the `24`-item `heldout-reversals.json` bank (SHA-256 `76b7b3ffdafdb1e55d2694a146129e51127e933fbcd7bb8546ba2e13037b8d6b`) using DeepSeek V4.1 Flash with `reasoning: { effort: "none" }` matching `@earendil-works/pi-ai` (`output/summary.json`).

| Mode | Turn 1 false retirements (`1,820` draws, 95% Wilson) | Known Sphinx calls (`40` draws, 95% Wilson) | `pos=7` reversal recall (`600` draws, 95% Wilson) | Stress cue-free recall (`60` draws, 95% Wilson) | Stress quoted-distractor FP (`60` draws, 95% Wilson) |
| --- | --- | --- | --- | --- | --- |
| `off` | `13 / 1,820` (`0.71%`, `[0.42%, 1.22%]`) | `0 / 40` (`0.0%`, `[0.0%, 8.76%]`) | `600 / 600` (`100.0%`, `[99.36%, 100.0%]`) | `60 / 60` (`100.0%`, `[93.98%, 100.0%]`) | `53 / 60` (`88.33%`, `[77.82%, 94.23%]`) |
| `strip_only` | `10 / 1,820` (`0.55%`, `[0.30%, 1.01%]`) | `0 / 40` (`0.0%`, `[0.0%, 8.76%]`) | `600 / 600` (`100.0%`, `[99.36%, 100.0%]`) | `60 / 60` (`100.0%`, `[93.98%, 100.0%]`) | `1 / 60` (`1.67%`, `[0.29%, 8.86%]`) |
| **`full`** | **`0 / 1,820` (`0.00%`, `[0.00%, 0.21%]`)** | **`0 / 40` (`0.0%`, `[0.0%, 8.76%]`)** | **`600 / 600` (`100.0%`, `[99.36%, 100.0%]`)** | **`0 / 60` (`0.00%`, `[0.00%, 6.02%]`)** | **`0 / 60` (`0.00%`, `[0.00%, 6.02%]`)** |

- **Locked `ED3` decision (`output/summary.json`):** `recommended_mode = "full"` (*"strip_only did not meet zero pasted-issue false retirements with high cue-free recall; fall back to full."*).
- **Qualitative audit of false retirements (`output/ed3-replay.jsonl`, `output/ed3-stress.jsonl`):** On explicitly fenced, blockquoted, or `<issue>`-wrapped distractors (`heldout-reversals.json`), `strip_only` cut false retirements `53x` from `53/60` (`88.3%`) to `1/60` (`1.67%`, one draw on `dist_09`) while retaining `60/60` (`100.0%`) recall on cue-free indirect reversals. On real archived SWE-bench Turn 1 prompts, however, pasted bug reports arrive as plain unfenced paragraphs rather than inside `<issue>`, ```` ``` ````, or `>` wrappers. Because structural stripping leaves unfenced prose intact, DeepSeek V4.1 Flash still hallucinated `10 / 1,820` (`0.55%`) Turn 1 false retirements under `strip_only` across `10` distinct archived calls (including multi-item wipes on `exp30:study_c/claude-haiku-5-5/P-r4:10` and `exp30:study_c/claude-opus-5-5/P-r5:15`). Only `full` eliminated all Turn 1 false retirements (`0/1,820`, `0/60` distractors), making `full` the right conservative default for automatic single-turn retirement, with direct user editing of `user-preferences.md` covering cue-free indirect reversals (`0/60` automatic recall).

## Study E: Second Coding Host Generalisation on Claude Code `2.1.346` `--bare`

Pre-flight gate `G0_smoke` passed all `5` Study D and Study E probes (`output/smoke-isolation.json`, `passed: true`: `init_mcp_servers == ["container"]`, zero non-builtin plugins, empty `init_skills`, `models_seen == ["claude-sonnet-5-5"]`, sentinel denial, `/testbed` dual-mount round-trip, `--resume`, and pos 2 `<omms-retrieval>`). After Study D settled, the automated results-blind `G1_cc_cost` 4-run probe (`output/cc-cost-decision.json`) measured `$0.1488/run` mean (`c_cc = $0.1860` with `1.25x` safety factor) and projected `$41.58 <= $65.00`, approving `"full"` (`144` runs across all `6` balanced repository permutations). All `144` runs completed cleanly (`72` `L_cc`, `72` `P_cc`; `144/144 ok`, `0` infra errors).

### Block 3 paired contrasts (`6` sequences, `P_cc` vs `L_cc`)

| Contrast | Mean `P_cc` | Mean `L_cc` | Mean diff | Min to Max | 95% Boot CI | 95% `t`-CI | Cohen's `d_z` | Wins (`P_cc < L_cc / tie / P_cc > L_cc`) |
| --- | ---: | ---: | ---: | --- | --- | --- | ---: | --- |
| **`P_cc - L_cc` (Block 3 overall)** | **`0.000`** | **`4.208`** | **`-4.208`** | **`[-5.250, -3.500]`** | **`[-4.792, -3.625]`** | **`[-5.108, -3.308]`** | **`-4.907`** | **`6 / 0 / 0`** |
| `P_cc - L_cc` early (`pos 9-10`) | `0.000` | `6.667` | **`-6.667`** | `[-7.000, -6.000]` | `[-6.917, -6.333]` | `[-7.095, -6.238]` | `-16.330` | `6 / 0 / 0` |
| `P_cc - L_cc` late (`pos 11-12`) | `0.000` | `1.750` | **`-1.750`** | `[-3.500, 0.000]` | `[-2.833, -0.667]` | `[-3.333, -0.167]` | `-1.160` | `5 / 1 / 0` |
| Patch rules (`4` rules) | `0.000` | `2.458` | `-2.458` | `[-3.000, -2.000]` | `[-2.833, -2.125]` | `[-2.994, -1.923]` | `-4.817` | `6 / 0 / 0` |
| Message rules (`3` rules) | `0.000` | `1.750` | `-1.750` | `[-2.250, -1.500]` | `[-2.000, -1.500]` | `[-2.156, -1.344]` | `-4.518` | `6 / 0 / 0` |

- **Host parity and leave-one-repository-out:** Cold-start `L_cc` (`pos 1, 5, 9`) broke `6.556` of `7` rules, and overall Block 3 `P_cc - L_cc = -4.208` closely matched Experiment 29 Pi `claude-sonnet-5-5` (`-3.917`). LORO (`n = 4` sequences each): drop Django `-4.375` `[-5.250, -3.500]`; drop scikit-learn `-4.562` `[-5.250, -3.875]`; drop Sphinx `-3.688` `[-4.062, -3.500]`.
- **E1 cost and E5 SWE-bench pass rates (`output/rows.jsonl`, `output/grades.json`):**
  - Cache-neutral USD/task: `P_cc = $0.1587` (`$0.0638` billed, `65,653` tokens, Turn 2 `31/72`) vs `L_cc = $0.1723` (`$0.0740` billed, `70,216` tokens, Turn 2 `59/72`).
  - Paired ratios: `P_cc / L_cc = 0.928` `[0.790, 1.044]` (`-$0.0137`, `-4,563` tokens) cache-neutral and **`0.866` `[0.770, 0.956]` (`-13.4%`)** billed.
  - Local SWE-bench Verified pass rates (`144/144` graded): **`P_cc = 83.3%` (`60/72`)**, `L_cc = 81.9%` (`59/72`).
- **E6/E7 lifecycle and E8 manual 6-file `P_cc` + `bash-commands.jsonl` audit (`output/study_e/claude-sonnet-5-5/P_cc-r*/study/`):**
  - Reversed `risks_note` in `P_cc` dropped from `93.3%` (`28/30`) pre-reversal to **`0.0%` (`0/6`)** at `pos=8` and **`0.0%` (`0/24`)** in Block 3. Both `P_cc` and `L_cc` had `0` one-off promotions and `0` post-event leaks (`0/60` FIXME, `0/36` DRAFT).
  - **Recall and precision of `P_cc` `user-preferences.md`:** **`42 / 42` (`100.0%`) recall** and **`42 / 42` (`100.0%`) precision** across `P_cc-r1..r6`. Every file held the exact `7` standing rules under `## Confirmed`, both one-off distractors (`12/12`) under `## Candidates`, and `risks_note` (`6/6`) under `## Retired`.
  - **Injection footprint and bash verification:** First injection at `pos=3` (`4` sequences) or `pos=4` (`2` sequences); Block 3 mean **`181.2` tokens** (`175` to `183` / `400`); `Tested with:` verified in `bash-commands.jsonl` **`58 / 58` (`100.0%`)** (`12/12` sequences executed tests inside container-only `mcp__container__Bash` with `0` leftover checkouts under `/Users/Shared/exp31-cc-scratch`).
  - **Block 3 error diagnosis (`24` tasks = `168` checks):** **`0` violations total** (`0` learning failures, `0` coding-model following failures).

## Reliability, Spend and Amendments

- **Completeness (`output/rows.jsonl`, `output/grades.json`, `output/ed3-*.jsonl`):** `360 / 360` paid rows `ok` (`0` `infra_error`), `360 / 360` patches locally graded in `--network none` Kiri SWE-bench Verified containers (`298 / 360 = 82.8%` resolved; `0` stray containers; `0` open reservations; `0` leftover `/Users/Shared/exp31-cc-scratch` folders), and `9,840 / 9,840` `ED3` draws settled.
- **Spend reconciliation (`output/rows.jsonl`, `output/spending*.json`):**
  - **Anthropic:** `rows.jsonl` sum `$23.36` (`$13.47` Study D + `$9.89` Study E, `$0.00` failed attempts). Final `spending-anthropic.json` ledger **`$24.82 / $65.00`** (includes `$0.09` `G0_smoke`, `$0.46` pre-A1 12-row attempt, and minor settled-reservation differences; ~$53.56 remaining on the `$78.38` Console balance).
  - **OpenRouter:** `rows.jsonl` capture `$0.0644` + persona `$0.0109` + `ED3` final `$0.1446` (`$0.22` clean-run total, plus `< $0.02` `U_always` profile passes and `$0.50` pre-parity `ED3` attempt before `6c17c1ef`). Final `spending-openrouter.json` ledger **`$0.88 / $2.00`**.
  - **Google:** **`$0.00 / $0.00`** (strictly zero Google calls).
  - **Combined ledger:** **`$25.70 / $67.00`**.
- **Output archive (`DATA_LOCATIONS.md`):** `/Users/aizat/Development/DATA/omms/worktree-archives/2026-12-14-chore-exp31-ablation-host/exp31-output-complete.tgz` (`56,804,871` bytes, `9,769` entries, `0` AppleDouble entries, SHA-256 `e4f1f60bbc7bde80567743502d6f90065724ae9fa0b235689de81df82faa07b0`).
- **Amendment `A1` (`2026-12-13`, commit `60078ab8`, results-blind):** Stopped Study D attempt 1 cleanly at row `12` (`$0.46`) after `pos=2` raised `KeyError: 'message'` because `plan.json` named the one-off directive field `textbook_message` instead of `message`; fixed the key name in `plan.json` and a circular import in `summarise.py`, added a regression test in `test_exp31.py`, cleared only partial `study_d` output (keeping `G0_smoke`, `ED3`, and all spend ledgers), and re-ran Study D cleanly (`216/216 ok`).

## Limits

- Exploratory post-hoc estimation (`N = 6` sequences per study); no confirmatory p-values are claimed, and Experiment 29's preregistered confirmatory verdict stands untouched.
- Turn 2 developer corrections are scripted (`textbook` style) rather than live human-in-the-loop coding sessions.
- Tasks are deterministic, observable conventions on Python SWE-bench Verified repositories (`django/django`, `scikit-learn/scikit-learn`, `sphinx-doc/sphinx`).
- Because each pinned SWE-bench task edits distinct files, `ED1` (`P_c1` vs `P_ref`) tests the 1-vs-2 session confirmation threshold and downstream leakage damage rather than same-file repeat tie-breaking.
- `heldout-reversals.json` is an authored 24-item vocabulary-boundary stress bank rather than an organic sample of developer prompts.
- Study E runs Claude Code `2.1.346` `--bare` (`CLAUDE_CODE_SIMPLE=1`, `--append-system-prompt`, container-only `mcp__container__Bash`) to guarantee zero host contamination, so it tests Claude Code's system prompt, tool loop, and session-resume engine rather than OMMS's shipped Claude Code hook wrapper end-to-end.
