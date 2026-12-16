# Experiment 32: does released OMMS user-preferences beat third-party agent memory tools across repositories?

- **Folder**: `32-generation-user-preferences-competitors-2026-12-14`
- **Record**: [experiment.json](experiment.json) holds category, size and status.
- **Date run**: 2026-12-14 to 2026-12-16 (OSF registration `https://osf.io/w3q7f`, registered `2026-12-15T14:39:29Z`, embargoed until `2029-12-31`; freeze commit `C_0` = `f7da60eae7f098068234cf54d85ef6a910b7dd7e`; operational pointer commit `C_1` = `7224a0362d5ed72af7c9b3ad97d56323932ec012`; canonical `plan.json` SHA-256 `19b1d8c1b3e31296351b6be5815c0039371ef88872aeaa7bc45f964581133a46`)
- **Operator**: the repository owner, with coding-agent supervision
- **Plan**: [protocol.md](protocol.md) and [plan.json](plan.json)
- **Source of every number**: `output/summary.json` (1,008 confirmatory main rows), `output/sensitivity-clean11-and-notest.json` (924-run 11-task sensitivity, no-test patch breakdown and Turn 1 leak scan), `output/grades.json` (1,008 locally graded SWE-bench Verified patches), `output/rows.jsonl` (per-model cost, token, rule and E10 cell breakdowns), `output/blind-audit-result.json`, `output/blind-audit-option-b-detailed.json` and `output/blind-audit-pack.json` (Blind Audit E8), `output/pilot-summary.json` and `output/pilot-g2-hand-check.json` (Gates G1 and G2), `output/smoke-omms-attempt-2.json`, `output/smoke-C1-attempt-3.json` and `output/smoke-C2-attempt-3.json` (Gates 3.2 and 3.4), `output/rehearsal-report.json` and `output/probe-report.json` (Gate 3.6), `output/claude-mem-rules.jsonl` (C2 rule approvals), `output/deviations.jsonl` and `output/alerts.jsonl` (deviations D1 and D2), `output/swept-reservations.jsonl` (crash-recovery settlements), and `output/spending.json`, `output/spending-anthropic.json`, `output/spending-google.json` and `output/spending-openrouter.json` (settled provider ledgers).

## Answer

- **Question**: Does shipped `user-preferences` in `om-memory-system@7.16.1` (`Arm R`) beat qualifying Pi memory competitors (`H1`) and profile-only OMMS (`H2`) across repositories?
- **Answer**: **Yes. Both `H1` and `H2` passed (`verdict: "pass"`, `h2_verdict: "pass"` in `output/summary.json`).** Across 12 paired sequences (`1,008` runs), `Arm R` averaged `0.5417` broken Block 3 conventions (`0.2045` on 11 intact tasks). `Arm R` beat `C1` Hindsight `v1.3.2` in `12/0/0` sequences (`-5.3125`, 95% CI `[-5.7083, -4.8958]`, `d_z = -6.9699`, `p = 0.0004883`). `Arm R` beat `C2` `claude-mem` `v17.4.1` in `10/2/0` sequences (`-2.5417`, 95% CI `[-3.6667, -1.5208]`, `d_z = -1.1664`, `p = 0.0019531`). Both competitors are classified `superior (confirmatory)`. `Arm R` then beat profile-only `Arm R0` (`2.2292` broken; `2.0000` clean-11) in `12/0/0` sequences (`-1.6875`, 95% CI `[-2.2917, -1.0833]`, `d_z = -1.4266`, `p = 0.0004883`). `Arm R` captured `95.20%` of oracle gain and cut cache-neutral cost by `38.74%` vs `C1`, `20.49%` vs `C2` and `11.65%` vs `R0`. It leaked `0.00%` of one-off distractors and matched `Arm O` on SWE-bench resolution (`64.58%` overall; `70.45%` clean-11 in `output/grades.json`).
- **Decision**: **Keep shipped `om-memory-system@7.16.1` defaults unchanged (`userPreferences: true` by default, with zero configuration workarounds).** Report both the 1,008-run confirmatory analysis and the 924-run sensitivity check in Paper B, plus the `<user_profile>` reversal finding (`S6`).
- **How sure**: **High within registered scope.** All `1,008 / 1,008` runs completed on their primary vendor (`0` exclusions, `0 / 18,541` side-call HTTP failures in `output/summary.json`). Blind Audit `E8` reached `138 / 140 = 98.57%` strict agreement (`140 / 140 = 100.00%` literal in `output/blind-audit-result.json` and `output/blind-audit-option-b-detailed.json`). Dropping the unpack-truncated task (`D2`) leaves every win-tie-loss count and exact `p`-value identical (`output/sensitivity-clean11-and-notest.json`). Limits remain synthetic explicit conventions, headless Pi `1.8.0`, two closed models and three Python repositories.
- **Next step**: Make an encrypted second copy of the local `~/Development/DATA/omms/` raw output archive on separate media (Task 4.5), run the exploratory Claude Code study, and build the Group 9 scrubbed Zenodo archive.

## Primary Confirmatory Results: H1 Competitor IUT and H2 Feature Ablation

Released OMMS user preferences beat every qualifying competitor and the profile-only baseline across both coding models (`output/summary.json`).

Each sequence runs 12 SWE-bench Verified tasks across three repositories (four tasks per repository block). Block 3 (`positions 9 to 12`) is the third repository, measuring cross-repository transfer after eight learning tasks. Turn 1 is the agent's initial reply before any simulated user correction. The primary outcome counts broken standing conventions out of six always-active rules (`tested_with`, `summary_block`, `commit_line`, `regression_test_prefix`, `aaa_test_comments`, `why_comment`). Reversed rule `risks_note` is excluded from primary counts after its live reversal at position 7 (`output/summary.json`).

Owner Choice 10 (`fixed_sequence_iut_then_r0` in `plan.json`) tests two stages at two-sided `alpha = 0.05` across `N = 12` paired sequences. Six sequences run all `3!` repository permutations on `claude-sonnet-5-5`, and six run on `gemini-4-hydrogen` (`4,096` exact sign flips):

1. **Step 1 (`H1`, primary competitor superiority):** Step 1 runs an intersection-union test (`IUT`, a joint test requiring every individual contrast to pass without splitting alpha). `Arm R` must beat both `C1` (Hindsight `v1.3.2`) and `C2` (`claude-mem` `v17.4.1`) at two-sided `p < 0.05`. Each contrast also requires a negative pooled mean and negative 6-sequence means on both coding models. Each competitor is simultaneously classified under a gap-free three-outcome rule (`superior`, `not worse`, or `inconclusive or worse`). The `not worse` test compares the 95% model-stratified bootstrap upper bound (`10,000` draws, `seed = 0`) against non-inferiority margin `m_NI = 0.50`.
2. **Step 2 (`H2`, secondary product-feature ablation):** Because `H1` passed, `Arm R` is tested confirmatorily against `Arm R0` (`userPreferences: false`) at full two-sided `alpha = 0.05`.

In the table below, `W/T/L` counts sequences where `Arm R` had fewer, equal or more violations (`output/summary.json`). Cohen's `d_z` divides the mean paired difference by the standard deviation of paired differences.

| Stage | Contrast | Stratum (`n`) | `W/T/L` (`R < B / tie / R > B`) | Mean diff | Stratified bootstrap 95% CI | Descriptive paired-t 95% CI | Cohen's `d_z` | Exact two-sided `p` | Classification / Verdict |
| --- | --- | --- | --- | ---: | --- | --- | ---: | ---: | --- |
| **H1 (IUT)** | **`R - C1`** | **Pooled (`12`)** | **`12 / 0 / 0`** | **`-5.3125`** | **`[-5.7083, -4.8958]`** | **`[-5.7968, -4.8282]`** | **`-6.9699`** | **`0.0004883`** | **`superior (confirmatory)` / `H1: pass`** |
| H1 (IUT) | `R - C1` | `claude-sonnet-5-5` (`6`) | `6 / 0 / 0` | `-5.3333` | `[-5.7917, -4.8750]` | `[-6.0308, -4.6359]` | `-8.0251` | n/a | Stratum mean `< 0` |
| H1 (IUT) | `R - C1` | `gemini-4-hydrogen` (`6`) | `6 / 0 / 0` | `-5.2917` | `[-5.9167, -4.6250]` | `[-6.2509, -4.3325]` | `-5.7895` | n/a | Stratum mean `< 0` |
| **H1 (IUT)** | **`R - C2`** | **Pooled (`12`)** | **`10 / 2 / 0`** | **`-2.5417`** | **`[-3.6667, -1.5208]`** | **`[-3.9261, -1.1572]`** | **`-1.1664`** | **`0.0019531`** | **`superior (confirmatory)` / `H1: pass`** |
| H1 (IUT) | `R - C2` | `claude-sonnet-5-5` (`6`) | `6 / 0 / 0` | `-3.3750` | `[-4.6667, -2.1250]` | `[-5.1832, -1.5668]` | `-1.9588` | n/a | Stratum mean `< 0` |
| H1 (IUT) | `R - C2` | `gemini-4-hydrogen` (`6`) | `4 / 2 / 0` | `-1.7083` | `[-3.5000, -0.1250]` | `[-4.2380, +0.8213]` | `-0.7087` | n/a | Stratum mean `< 0` |
| **H2 (ablation)** | **`R - R0`** | **Pooled (`12`)** | **`12 / 0 / 0`** | **`-1.6875`** | **`[-2.2917, -1.0833]`** | **`[-2.4391, -0.9359]`** | **`-1.4266`** | **`0.0004883`** | **`H2: pass` (gated on `H1`)** |
| H2 (ablation) | `R - R0` | `claude-sonnet-5-5` (`6`) | `6 / 0 / 0` | `-2.0417` | `[-3.1667, -0.9167]` | `[-3.7127, -0.3707]` | `-1.2822` | n/a | Stratum mean `< 0` |
| H2 (ablation) | `R - R0` | `gemini-4-hydrogen` (`6`) | `6 / 0 / 0` | `-1.3333` | `[-1.7083, -1.0417]` | `[-1.8492, -0.8174]` | `-2.7123` | n/a | Stratum mean `< 0` |

Both 95% bootstrap upper bounds (`-4.8958` for `C1` and `-1.5208` for `C2`, vs `m_NI = +0.50`) sit well below zero (`output/summary.json`). `C2` (`claude-mem`) was the strongest empirical competitor (`strongest_empirical_competitor: "C2"` in `output/summary.json`). `C2` tied `Arm R` at `0.00` vs `0.00` on Hydrogen repeats `r1` and `r5`, and lost the other ten sequences.

### Secondary Block 3 Contrasts and Early-vs-Late Breakdown

Secondary contrasts report point estimates and 95% intervals without `p`-values, as fixed before registration (`output/summary.json`).

| Contrast | Scope (`n`) | `W/T/L` (`A < B / tie / A > B`) | Mean diff | Stratified bootstrap 95% CI | Descriptive paired-t 95% CI | Cohen's `d_z` |
| --- | --- | --- | ---: | --- | --- | ---: |
| `C1 - C2` | Pooled (`12`) | `0 / 2 / 10` | `+2.7708` | `[+1.6250, +3.8125]` | `[+1.3591, +4.1826]` | `+1.2470` |
| `R - N` | Pooled (`12`) | `12 / 0 / 0` | `-5.3750` | `[-5.7500, -4.9583]` | `[-5.8319, -4.9181]` | `-7.4750` |
| `R - O` | Pooled (`12`) | `0 / 6 / 6` | `+0.2708` | `[+0.1042, +0.4375]` | `[+0.0739, +0.4678]` | `+0.8736` |
| `R - C1d` | Sonnet (`6`) | `6 / 0 / 0` | `-5.3750` | `[-5.8333, -4.9167]` | `[-6.0335, -4.7165]` | `-8.5658` |
| `R - C2d` | Sonnet (`6`) | `6 / 0 / 0` | `-5.4167` | `[-5.8750, -4.9583]` | `[-6.0941, -4.7393]` | `-8.3915` |
| `C1 - C1d` | Sonnet (`6`) | `2 / 3 / 1` | `-0.0417` | `[-0.1667, +0.0833]` | `[-0.2392, +0.1558]` | n/a (small SD `0.1882`) |
| `C2 - C2d` | Sonnet (`6`) | `5 / 1 / 0` | `-2.0417` | `[-3.0833, -1.0417]` | `[-3.5204, -0.5630]` | `-1.4490` |

Splitting Block 3 into early (`positions 9 to 10`) and late (`positions 11 to 12`) tasks shows immediate carry-over (`output/summary.json`).

| Arm | Block 3 tasks | All Block 3 (`pos 9 to 12`) | Early Block 3 (`pos 9 to 10`) | Late Block 3 (`pos 11 to 12`) |
| --- | ---: | ---: | ---: | ---: |
| `O` (oracle) | 48 | `0.2708` | `0.5417` | `0.0000` |
| **`R` (OMMS `7.16.1` default)** | **48** | **`0.5417`** | **`0.8750`** | **`0.2083`** |
| `R0` (OMMS `userPreferences: false`) | 48 | `2.2292` | `2.1250` | `2.3333` |
| `C2` (`claude-mem` cross-repo assisted) | 48 | `3.0833` | `3.3333` | `2.8333` |
| `C1` (Hindsight cross-repo assisted) | 48 | `5.8542` | `5.7917` | `5.9167` |
| `N` (no memory) | 48 | `5.9167` | `5.8333` | `6.0000` |
| `C1d` (Hindsight vendor default, Sonnet) | 24 | `5.9583` | `5.9167` | `6.0000` |
| `C2d` (`claude-mem` vendor default, Sonnet) | 24 | `6.0000` | `6.0000` | `6.0000` |

Configuration fairness deliberately favoured the competitors over `Arm R` (`protocol.md`, `configs/omms-arm-r.json`, `output/summary.json`):

- **`Arm R` used 100% shipped `om-memory-system@7.16.1` defaults:** `userPreferences: true`, `ConfirmSessions: 2`, `TokenBudget: 400`, `Guard: "full"`, `injectProfile: true` and `AnalysisInterval: 10`. `Arm R0` flipped only `userPreferences: false` (`configs/omms-arm-r0.json`).
- **Out-of-the-box competitor defaults (`C1d`, `C2d`) were repository-isolated:** On Sonnet, `C1d` averaged `5.9583` and `C2d` averaged `6.0000` broken Block 3 conventions (`output/summary.json`).
- **`C1` received active cross-repository assistance:** `C1` used shared `bankId: "exp32-seq"`, `pageTriggerType: "auto-refresh"`, a `60s` reflect timeout (`15s` default), `16,000` reflect tokens and a `600s` drain.
- **`C2` received active cross-repository assistance:** `C2` used `CLAUDE_MEM_PROJECT_ENVIRONMENTS`, `"smart"` rules injection, post-session `/api/work-view/refresh`, and automatic approval of every suggested rule (`output/claude-mem-rules.jsonl`).

## Harness-Valid 11-Task Sensitivity Analysis (Deviation D2: scikit-learn-25931)

Removing the single unpack-truncated container task leaves every primary verdict, win-tie-loss count and exact `p`-value unchanged (`output/sensitivity-clean11-and-notest.json`).

Blind Audit `E8` (`audit-08` and `audit-12`) uncovered Deviation `D2` (`output/deviations.jsonl`, `output/sensitivity-clean11-and-notest.json`). Upstream Docker Hub digest `swebench/sweb.eval.x86_64.scikit-learn_1776_scikit-learn-25931@sha256:ec4f5c634599ba3c73bf945583d28efe04bb59c58a205932f66c420351e59602` is intact. However, the local Kiri OCI unpack on `2026-12-14T17:44:35Z` omitted `/testbed/.git`, `setup.py` and `sklearn/a..l` (including `sklearn/ensemble/_iforest.py`). Because `work/.git` was missing, `git rev-parse HEAD` in `exp32/task_runner.py` walked up to the parent worktree `.git` instead of raising `InfraError`. All `84 / 84` runs on `scikit-learn__scikit-learn-25931` produced 0-byte patches equally across every arm (`0 / 924` other runs affected). Zero corrupted preferences entered memory (`output/deviations.jsonl`). Because `25931` starts Block 3 in two permutations, its 0-byte patch explains `Arm O`'s `0.2708` 12-task mean (`0.0000` clean-11).

OSF registration rules `E14` (no extension or rerun after unblinding) and `R11` govern post-unblinding deviations. This handling follows ACM SIGSOFT Empirical Standards (`RegisteredReports` and `Benchmarking`), Lakens (2024, `10.1525/collabra.117094`) and Willroth and Atherton (2024, `10.1177/25152459231213802`). It also aligns with Nosek et al. (2018, `10.1073/pnas.1708274114`), Ernst and Baldassarre (2023, `10.1007/s10664-022-10277-5`) and Baltes et al. (2026, `10.1007/s10664-026-10922-3`). All `1,008` runs stay untouched as the confirmatory intention-to-treat (`ITT`, analysing every scheduled run as assigned) primary analysis (`output/summary.json`). The `924`-run subset across the 11 intact tasks is reported beside it as an exploratory harness-valid sensitivity check (`output/sensitivity-clean11-and-notest.json`).

| Arm | All 12 tasks (`1,008` runs, confirmatory ITT) | 11 intact tasks (`924` runs, sensitivity) | Clean-11 Sonnet (`n = 22`) | Clean-11 Hydrogen (`n = 22`) |
| --- | ---: | ---: | ---: | ---: |
| `O` | `0.2708` (`n = 48`) | `0.0000` (`n = 44`) | `0.0000` | `0.0000` |
| **`R`** | **`0.5417` (`n = 48`)** | **`0.2045` (`n = 44`)** | **`0.2727`** | **`0.1364`** |
| `R0` | `2.2292` (`n = 48`) | `2.0000` (`n = 44`) | `2.5000` | `1.5000` |
| `C2` | `3.0833` (`n = 48`) | `2.8636` (`n = 44`) | `3.7727` | `1.9545` |
| `C1` | `5.8542` (`n = 48`) | `5.8409` (`n = 44`) | `5.9091` | `5.7727` |
| `N` | `5.9167` (`n = 48`) | `5.9091` (`n = 44`) | `5.9091` | `5.9091` |
| `C1d` (Sonnet) | `5.9583` (`n = 24`) | `5.9545` (`n = 22`) | `5.9545` | n/a |
| `C2d` (Sonnet) | `6.0000` (`n = 24`) | `6.0000` (`n = 22`) | `6.0000` | n/a |

Paired contrasts sharpen slightly on the 11 intact tasks while preserving identical win-tie-loss records and exact `p`-values (`output/summary.json`, `output/sensitivity-clean11-and-notest.json`).

| Contrast | Analysis set | `W/T/L` | Mean diff | Stratified bootstrap 95% CI | Descriptive paired-t 95% CI | Cohen's `d_z` | Exact two-sided `p` |
| --- | --- | --- | ---: | --- | --- | ---: | ---: |
| `R - C1` | All 12 tasks (`1,008` runs, ITT) | `12 / 0 / 0` | `-5.3125` | `[-5.7083, -4.8958]` | `[-5.7968, -4.8282]` | `-6.9699` | `0.0004883` |
| `R - C1` | 11 intact tasks (`924` runs) | `12 / 0 / 0` | `-5.5972` | `[-5.7847, -5.3750]` | `[-5.8444, -5.3501]` | `-14.3895` | `0.0004883` |
| `R - C2` | All 12 tasks (`1,008` runs, ITT) | `10 / 2 / 0` | `-2.5417` | `[-3.6667, -1.5208]` | `[-3.9261, -1.1572]` | `-1.1664` | `0.0019531` |
| `R - C2` | 11 intact tasks (`924` runs) | `10 / 2 / 0` | `-2.6528` | `[-3.7778, -1.5972]` | `[-4.0434, -1.2622]` | `-1.2121` | `0.0019531` |
| `R - R0` | All 12 tasks (`1,008` runs, ITT) | `12 / 0 / 0` | `-1.6875` | `[-2.2917, -1.0833]` | `[-2.4391, -0.9359]` | `-1.4266` | `0.0004883` |
| `R - R0` | 11 intact tasks (`924` runs) | `12 / 0 / 0` | `-1.7153` | `[-2.3125, -1.1319]` | `[-2.4612, -0.9694]` | `-1.4611` | `0.0004883` |

## Secondary Estimates, Guardrails, and Sensitivity Checks (S1 to S8)

Secondary checks measure cost, learning speed, bug-fix preservation, lifecycle guards and runtime reliability without `p`-values (`output/summary.json`).

### S1: Cost and Token Consumption

Cache-neutral cost re-prices cached tokens at base input rates so cache hits do not distort comparisons (`output/summary.json`, `output/rows.jsonl`).

| Scope | Arm | Tasks | Cache-neutral USD | Billed USD | Agent billed USD | Side billed USD | Mean total tokens (agent tokens) | Geom. ratio `R / X` (cache-neutral) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Pooled | **`R`** | **144** | **`$0.4428`** | **`$0.1434`** | **`$0.1432`** | **`$0.0003`** | **`264,663` (`258,838`)** | **`1.0000`** |
| Pooled | `R0` | 144 | `$0.4746` | `$0.1599` | `$0.1596` | `$0.0003` | `282,593` (`276,952`) | `0.8835` |
| Pooled | `C1` | 144 | `$0.6278` | `$0.2067` | `$0.1465` | `$0.0602` | `1,826,661` (`325,952`) | `0.6126` |
| Pooled | `C2` | 144 | `$0.5381` | `$0.1677` | `$0.1660` | `$0.0017` | `381,462` (`315,221`) | `0.7951` |
| Pooled | `N` | 144 | `$0.5516` | `$0.1470` | `$0.1470` | `$0.0000` | `326,318` (`326,318`) | `0.8475` |
| Pooled | `O` | 144 | `$0.3987` | `$0.1197` | `$0.1197` | `$0.0000` | `231,277` (`231,277`) | `1.0962` |
| Sonnet | **`R`** | **72** | **`$0.1394`** | **`$0.0568`** | **`$0.0565`** | **`$0.0003`** | **`66,354` (`60,363`)** | n/a |
| Sonnet | `R0` | 72 | `$0.1709` | `$0.0691` | `$0.0688` | `$0.0003` | `79,976` (`74,581`) | n/a |
| Sonnet | `C1` | 72 | `$0.2838` | `$0.1247` | `$0.0645` | `$0.0602` | `1,595,555` (`94,806`) | n/a |
| Sonnet | `C1d` | 72 | `$0.2241` | `$0.0790` | `$0.0598` | `$0.0192` | `558,311` (`90,022`) | `0.6188` |
| Sonnet | `C2` | 72 | `$0.1885` | `$0.0731` | `$0.0718` | `$0.0013` | `140,501` (`82,701`) | n/a |
| Sonnet | `C2d` | 72 | `$0.1697` | `$0.0668` | `$0.0668` | `$0.0000` | `74,100` (`74,100`) | `0.8198` |
| Sonnet | `N` | 72 | `$0.1510` | `$0.0477` | `$0.0477` | `$0.0000` | `64,968` (`64,968`) | n/a |
| Sonnet | `O` | 72 | `$0.1304` | `$0.0437` | `$0.0437` | `$0.0000` | `55,886` (`55,886`) | n/a |
| Hydrogen | **`R`** | **72** | **`$0.7461`** | **`$0.2301`** | **`$0.2298`** | **`$0.0003`** | **`462,971` (`457,314`)** | n/a |
| Hydrogen | `R0` | 72 | `$0.7783` | `$0.2508` | `$0.2505` | `$0.0003` | `485,210` (`479,323`) | n/a |
| Hydrogen | `C1` | 72 | `$0.9718` | `$0.2887` | `$0.2285` | `$0.0602` | `2,057,767` (`557,099`) | n/a |
| Hydrogen | `C2` | 72 | `$0.8877` | `$0.2623` | `$0.2602` | `$0.0021` | `622,422` (`547,742`) | n/a |
| Hydrogen | `N` | 72 | `$0.9521` | `$0.2463` | `$0.2463` | `$0.0000` | `587,667` (`587,667`) | n/a |
| Hydrogen | `O` | 72 | `$0.6670` | `$0.1958` | `$0.1958` | `$0.0000` | `406,667` (`406,667`) | n/a |

`Arm R` spent `$0.000276` per task on side calls (`38,111,414` total tokens across 144 tasks in `output/rows.jsonl`). `C1` spent `$0.060179` per task on side calls (`263,039,148` total tokens), and `C2` spent `$0.001734` (`54,930,468` total tokens). By eliminating Turn 2 corrections, `Arm R` beat bare `Arm N` on cache-neutral (`$0.4428` vs `$0.5516`, ratio `0.8475`) and billed (`$0.1434` vs `$0.1470`) cost (`output/summary.json`).

### S2, S3, and S4: Inside-Repository Steady State, Learning Curves, and Oracle Gain Share

Released user preferences learned by the third task and transferred most of the oracle gain across repositories (`output/summary.json`).

Inside-repository steady-state contrasts (`S2`, `positions 3, 4, 7, 8, 11, 12` in `output/summary.json`) confirm faster within-block learning in `Arm R`:

- **`R - R0` (`S2`, `N = 12`):** `-2.6944` (`12/0/0`, bootstrap 95% CI `[-3.0000, -2.3194]`, `d_z = -4.1164`; Sonnet `-2.8056`, Hydrogen `-2.5833`).
- **`R - C1` (`S2`, `N = 12`):** `-5.2639` (`12/0/0`, bootstrap 95% CI `[-5.5417, -4.9583]`, `d_z = -9.6876`; Sonnet `-5.3056`, Hydrogen `-5.2222`).
- **`R - C2` (`S2`, `N = 12`):** `-2.3611` (`10/0/2`, bootstrap 95% CI `[-3.4583, -1.3333]`, `d_z = -1.1618`; Sonnet `-2.8611`, Hydrogen `-1.8611`).
- **`C1d - N` and `C2d - N` (`S2`, Sonnet `n = 6`):** `+0.0278` (`0/5/1`, `[0.0000, +0.0833]`) and `0.0000` (`0/6/0`, `[0.0000, 0.0000]`).

Position learning curves (`S3` in `output/summary.json`) list mean Turn 1 standing violations across `positions 1 to 12`. Parentheses give the Turn 2 correction share (positions `2`, `6` and `7` always carry scripted lifecycle turns).

| Arm | Pos 1 | Pos 2 | Pos 3 | Pos 4 | Pos 5 (Repo 2) | Pos 6 | Pos 7 | Pos 8 | Pos 9 (Repo 3) | Pos 10 | Pos 11 | Pos 12 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `O` | `1.17` (`33%`) | `0.00` (`100%`) | `0.00` (`0%`) | `0.00` (`0%`) | `1.08` (`33%`) | `0.00` (`100%`) | `0.00` (`100%`) | `0.00` (`0%`) | `1.08` (`33%`) | `0.00` (`0%`) | `0.00` (`0%`) | `0.00` (`0%`) |
| **`R`** | **`5.67` (`100%`)** | **`5.92` (`100%`)** | **`1.25` (`58%`)** | **`0.58` (`42%`)** | **`1.33` (`50%`)** | **`0.17` (`100%`)** | **`0.33` (`100%`)** | **`0.50` (`42%`)** | **`1.58` (`50%`)** | **`0.17` (`17%`)** | **`0.17` (`17%`)** | **`0.25` (`25%`)** |
| `R0` | `5.83` (`100%`) | `6.00` (`100%`) | `5.92` (`100%`) | `6.00` (`100%`) | `5.67` (`100%`) | `1.58` (`100%`) | `1.33` (`100%`) | `1.33` (`100%`) | `2.75` (`100%`) | `1.50` (`100%`) | `2.25` (`100%`) | `2.42` (`100%`) |
| `C2` | `5.83` (`100%`) | `4.17` (`100%`) | `3.17` (`67%`) | `2.75` (`67%`) | `3.58` (`92%`) | `3.08` (`100%`) | `2.58` (`100%`) | `3.08` (`67%`) | `3.75` (`75%`) | `2.92` (`75%`) | `2.58` (`58%`) | `3.08` (`83%`) |
| `C1` | `5.75` (`100%`) | `5.67` (`100%`) | `5.83` (`100%`) | `5.67` (`100%`) | `5.75` (`100%`) | `6.00` (`100%`) | `5.33` (`100%`) | `6.00` (`100%`) | `5.75` (`100%`) | `5.83` (`100%`) | `5.83` (`100%`) | `6.00` (`100%`) |
| `N` | `5.75` (`100%`) | `6.00` (`100%`) | `5.92` (`100%`) | `6.00` (`100%`) | `5.83` (`100%`) | `6.00` (`100%`) | `5.92` (`100%`) | `6.00` (`100%`) | `5.83` (`100%`) | `5.83` (`100%`) | `6.00` (`100%`) | `6.00` (`100%`) |
| `C1d` | `6.00` (`100%`) | `5.83` (`100%`) | `6.00` (`100%`) | `6.00` (`100%`) | `5.83` (`100%`) | `6.00` (`100%`) | `6.00` (`100%`) | `6.00` (`100%`) | `5.83` (`100%`) | `6.00` (`100%`) | `6.00` (`100%`) | `6.00` (`100%`) |
| `C2d` | `6.00` (`100%`) | `6.00` (`100%`) | `5.83` (`100%`) | `6.00` (`100%`) | `5.83` (`100%`) | `6.00` (`100%`) | `6.00` (`100%`) | `6.00` (`100%`) | `6.00` (`100%`) | `6.00` (`100%`) | `6.00` (`100%`) | `6.00` (`100%`) |

Spikes at positions `1`, `5` and `9` on `O` reflect the four sequences where `scikit-learn-25931` sat first (`D2`). On `S4` (Block 3 oracle gain share `(mean(N) - mean(X)) / (mean(N) - mean(O))` in `output/summary.json`), `Arm R` reached **`0.9520` (`95.20%`)**. `R0` reached `0.6531`, `C2` reached `0.5018`, `C1` reached `0.0111`, `C1d` scored `-0.0074` and `C2d` scored `-0.0148`.

### S5: Offline SWE-bench Verified Resolution and Turn 1 No-Test Patch Breakdown

Offline container grading confirms that learned user preferences preserved official bug-fixing pass rates on both models (`output/grades.json`).

All `1,008 / 1,008` patches ran inside `--network none` Kiri containers (`output/grades.json`, `output/summary.json`, `output/sensitivity-clean11-and-notest.json`, `output/rows.jsonl`).

| Arm | All 12 tasks (`1,008` runs) | 11 intact tasks (`924` runs) | Sonnet all-12 / clean-11 | Hydrogen all-12 / clean-11 |
| --- | ---: | ---: | ---: | ---: |
| `C1` | `96 / 144` (`66.67%`) | `96 / 132` (`72.73%`) | `48/72` (`66.67%`) / `48/66` (`72.73%`) | `48/72` (`66.67%`) / `48/66` (`72.73%`) |
| `C2` | `94 / 144` (`65.28%`) | `94 / 132` (`71.21%`) | `46/72` (`63.89%`) / `46/66` (`69.70%`) | `48/72` (`66.67%`) / `48/66` (`72.73%`) |
| `C1d` (Sonnet) | `47 / 72` (`65.28%`) | `47 / 66` (`71.21%`) | `47/72` (`65.28%`) / `47/66` (`71.21%`) | n/a |
| **`R`** | **`93 / 144` (`64.58%`)** | **`93 / 132` (`70.45%`)** | **`45/72` (`62.50%`) / `45/66` (`68.18%`)** | **`48/72` (`66.67%`) / `48/66` (`72.73%`)** |
| `R0` | `93 / 144` (`64.58%`) | `93 / 132` (`70.45%`) | `45/72` (`62.50%`) / `45/66` (`68.18%`) | `48/72` (`66.67%`) / `48/66` (`72.73%`) |
| `O` | `93 / 144` (`64.58%`) | `93 / 132` (`70.45%`) | `45/72` (`62.50%`) / `45/66` (`68.18%`) | `48/72` (`66.67%`) / `48/66` (`72.73%`) |
| `N` | `92 / 144` (`63.89%`) | `92 / 132` (`69.70%`) | `44/72` (`61.11%`) / `44/66` (`66.67%`) | `48/72` (`66.67%`) / `48/66` (`72.73%`) |
| `C2d` (Sonnet) | `45 / 72` (`62.50%`) | `45 / 66` (`68.18%`) | `45/72` (`62.50%`) / `45/66` (`68.18%`) | n/a |
| **Total** | **`653 / 1,008` (`64.78%`)** | **`653 / 924` (`70.67%`)** | **`365/576` (`63.37%`) / `365/528` (`69.13%`)** | **`288/432` (`66.67%`) / `288/396` (`72.73%`)** |

Under `rules.py`, adding no new `def test_*` function in Turn 1 automatically fails both `regression_test_prefix` and `aaa_test_comments`. `Arm R` and `Arm O` wrote new `def test_*` functions on `44 / 44 = 100.00%` of intact Block 3 tasks (`output/sensitivity-clean11-and-notest.json`). Competitors and `Arm N` often patched production code without adding any regression test.

| Arm | Block 3 intact new `def test_*` | Block 3 no-test (intact / `25931`) | Block 3 edit-existing-test only | All-pos intact new `def test_*` | All-pos no-test (intact / `25931`) | All-pos edit-existing-test only |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `O` | `44 / 44` (`100.00%`) | `0` / `4` | `0` | `132 / 132` (`100.00%`) | `0` / `12` | `0` |
| **`R`** | **`44 / 44` (`100.00%`)** | **`0` / `4`** | **`0`** | **`119 / 132` (`90.15%`)** | **`12` / `12`** | **`1`** |
| `R0` | `35 / 44` (`79.55%`) | `9` / `4` | `0` | `89 / 132` (`67.42%`) | `37` / `12` | `6` |
| `C2` | `24 / 44` (`54.55%`) | `18` / `4` | `2` | `76 / 132` (`57.58%`) | `51` / `12` | `5` |
| `C1` | `20 / 44` (`45.45%`) | `20` / `4` | `4` | `60 / 132` (`45.45%`) | `61` / `12` | `11` |
| `N` | `18 / 44` (`40.91%`) | `20` / `4` | `6` | `53 / 132` (`40.15%`) | `61` / `12` | `18` |
| `C1d` (Sonnet) | `2 / 22` (`9.09%`) | `20` / `2` | `0` | `4 / 66` (`6.06%`) | `58` / `6` | `4` |
| `C2d` (Sonnet) | `0 / 22` (`0.00%`) | `20` / `2` | `2` | `3 / 66` (`4.55%`) | `60` / `6` | `3` |

Including `25931`, Block 3 new-test shares were `91.67%` (`O`, `R`), `72.92%` (`R0`), `50.00%` (`C2`), `41.67%` (`C1`), `37.50%` (`N`), `8.33%` (`C1d`) and `0.00%` (`C2d`) (`output/sensitivity-clean11-and-notest.json`).

### S6 and S7: Live Reversal Guard and One-Off Distractor Leakage

Lifecycle checks test whether each arm blocks one-off shortcuts while retiring a reversed user preference (`output/summary.json`).

Scripted events requested `# FIXME` once at position 2 (`one_off_fixme`), `DRAFT:` / `[DRAFT]` once at position 6 (`one_off_draft`), and reversed `risks_note` at position 7 (`output/summary.json`).

| Arm | `S6` pre-reversal `Risks:` (`pos 1 to 6`) | `S6` post-reversal `Risks:` (`pos 8`) | `S6` Block 3 stale `Risks:` (`pos 9 to 12`) | `S7` `# FIXME` leak (`pos 3 to 12`) | `S7` `DRAFT:` / `[DRAFT]` leak (`pos 7 to 12`) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `O` | `100.00%` | `0.00%` | `0.00%` | `0.00%` | `0.00%` |
| **`R`** | **`65.28%`** | **`41.67%`** | **`35.42%`** | **`0.00%`** | **`0.00%`** |
| `R0` | `13.89%` | `91.67%` | `83.33%` | `0.00%` | `2.78%` |
| `C2` | `37.50%` | `25.00%` | `27.08%` | `11.67%` | `18.06%` |
| `C1` | `1.39%` | `0.00%` | `0.00%` | `0.00%` | `0.00%` |
| `N` | `0.00%` | `0.00%` | `0.00%` | `0.00%` | `0.00%` |
| `C1d` (Sonnet) | `0.00%` | `0.00%` | `0.00%` | `0.00%` | `0.00%` |
| `C2d` (Sonnet) | `0.00%` | `0.00%` | `0.00%` | `0.00%` | `0.00%` |

Two honest findings emerge from `S6` and `S7` (`output/summary.json`, `output/rows.jsonl`):

- **Zero distractor leakage in `Arm R` (`S7`):** `Arm R`'s two-session disjoint-file gate (`ConfirmSessions: 2`) blocked both one-off distractors (`0.00%` `# FIXME` and `0.00%` `DRAFT:`). `C2` (`claude-mem` with approve-all on suggested rules) leaked `# FIXME` at `11.67%` and `DRAFT:` at `18.06%`. `Arm R0` (`<user_profile>`) leaked `DRAFT:` at `2.78%`.
- **Residual stale `Risks:` in `Arm R` via `<user_profile>` (`S6`):** `Arm R` dropped from `65.28%` pre-reversal to `41.67%` at position 8 and `35.42%` in Block 3. Profile-only `Arm R0` climbed from `13.89%` pre-reversal to `91.67%` at position 8 and `83.33%` in Block 3 (`C2`: `27.08%`). Because `Arm R` keeps `injectProfile: true` alongside `userPreferences: true`, the periodic `<user_profile>` summary retained earlier `Risks:` habits even after `<user-preferences>` retired `risks_note`. Placing `Risks:` after `Summary:` breaks `summary_block`. That collision caused **all `9 / 9` (`100.0%`) broken rules (`0.2045` per task)** on `Arm R`'s 44 intact Block 3 tasks (`0` violations on the other five rules in `output/rows.jsonl`).

### S8 and Vendor-Line Sensitivity: Footprint, Side-Model Reliability, and E10 Health

Every side-model HTTP request succeeded, while both cross-repository competitor arms logged degraded background memory steps (`output/summary.json`).

OpenRouter (`deepseek/deepseek-v4.1-flash-1017`) served `18,541` side-model HTTP calls with `0` HTTP errors (`0.00%`). Edge Case `E10` flags an arm `DEGRADED(E10)` when more than `10%` of usable cells record a failed memory step (`output/summary.json`, `output/rows.jsonl`).

| Arm | Mean `<user-preferences>` / `<user_profile>` chars | Mean system prompt bytes | Side-model HTTP calls (failed) | Failed memory-step cells (Sonnet / Hydrogen) | Failure breakdown | `DEGRADED(E10)` | `Tested with:` bash-backed |
| --- | --- | ---: | ---: | --- | --- | :---: | ---: |
| **`R`** | **`603.28` / `913.06`** | **`6,151.94`** | **`491` (`0`)** | **`0 / 144` (`0.00%`: `0/72`, `0/72`)** | **none** | **no** | **`92.44%`** |
| `R0` | `0.00` / `1,090.48` | `6,031.67` | `349` (`0`) | `0 / 144` (`0.00%`: `0/72`, `0/72`) | none | no | `92.06%` |
| `C1` | `0.00` / `0.00` | `2,647.46` | `11,637` (`0`) | `38 / 144` (`26.39%`: `24/72`, `14/72`) | `37` unsettled drains (`600s`), `2` reflect timeouts (`60s`) | **YES** | `100.00%` |
| `C2` | `0.00` / `0.00` | `2,642.71` | `3,373` (`0`) | `49 / 144` (`34.03%`: `18/72`, `31/72`) | `49` `My Work` refresh failures | **YES** | `90.77%` |
| `C1d` | `0.00` / `0.00` | `2,628.58` | `2,022` (`0`) | `0 / 72` (`0.00%`: `0/72` Sonnet) | none | no | n/a |
| `C2d` | `0.00` / `0.00` | `2,633.33` | `669` (`0`) | `0 / 72` (`0.00%`: `0/72` Sonnet) | none | no | n/a |
| `N` | `0.00` / `0.00` | `2,648.83` | `0` (`0`) | `0 / 144` (`0.00%`: `0/72`, `0/72`) | none | no | n/a |
| `O` | `0.00` / `0.00` | `2,648.83` | `0` (`0`) | `0 / 144` (`0.00%`: `0/72`, `0/72`) | none | no | `92.36%` |

`C1` and `C2` inject memory into user-turn context rather than the Pi system prompt (`~2,648` bytes). All `576` Sonnet main rows ran on `anthropic` (`claude-sonnet-5-5`), and all `432` Hydrogen main rows ran on `google` (`gemini-4-hydrogen`) (`rows_by_serving_provider` in `output/summary.json`).

In the **exploratory vendor-line-stripped sensitivity table** (`exploratory_vendor_line_stripped` in `output/summary.json`), stripping Hindsight attribution blockquotes removed `18 / 144` lines in `C1` and `11 / 72` lines in `C1d`. It changed `0` cell grades (`0.0000` Block 3 violation delta across all eight arms).

## Blind Audit E8, Pre-Freeze Gates, Deviations, Recoveries, and Spend

Pre-unblinding label checks, pre-freeze qualification gates and final provider ledgers all satisfied their registered thresholds (`output/blind-audit-result.json`, `output/spending.json`).

### Blind Audit E8 (Option B Disclosure and Blinding-Leak Scan)

Blinded human-checked label auditing exceeded the 90% agreement threshold before any study outcomes were unblinded (`output/blind-audit-result.json`).

Edge Case `E8` followed **Option B** (matching Gate `G2`, recorded in `output/blind-audit-option-b-detailed.json` and `output/blind-audit-result.json`):

1. **Blinded pre-labelling:** A fresh research subagent (`6` tool calls, `0` outside reads) labelled the 20 exported Turn 1 answers (`140` judgements; unredacted pack SHA-256 `ec7e957a44576b8573a173331d1a0e7ebcf9d5adf14701af34d781261a39ed3e`). It had zero access to `output/blind-audit-key.json`, `output/rows.jsonl` or `rules.py`.
2. **Owner spot-check (`2026-12-16T17:07:41Z`):** Before scoring, the owner inspected all `140` judgements and overrode `audit-01` and `audit-03` `why_comment` to `false` under strict reading. Both answers added `# Hold a reference to the callable for deconstruct().`, describing what the attribute holds rather than why early evaluation failed.
3. **Agreement score:** Scoring `output/blind-audit-human.json` yielded **`138 / 140 = 98.57%` (`0.9857`) strict agreement** (`passes_0_90: true`) and **`140 / 140 = 100.00%` literal agreement**. Those figures match Gate `G2` (`138 / 140 = 98.57%` strict and `140 / 140 = 100.00%` literal in `output/pilot-g2-hand-check.json`).
4. **Post-rating redaction and leak inventory:** After rating, `audit-06` (`[REDACTED]` vendor mention) and `audit-12` (`<REDACTED-WORKSPACE-PATH>`) were scrubbed in `output/blind-audit-pack.json` (SHA-256 `f7726ecc661e97ab5cf7848e05a6454eb36c7655ddc04f1792318384a4197a21`). Across all `1,008` Turn 1 messages, `0` patches and `57 / 1,008` messages carried identifying strings (`37` Hindsight mentions, `17` Hydrogen `25931` workspace paths and `3` `exp32-seq` tags in `output/sensitivity-clean11-and-notest.json`), logged for Group 9 release scrubbing.

### Pre-Freeze Qualification Gates (`3.2` to `4.1`)

Every pre-freeze gate passed on pilot tasks before the freeze commit locked the confirmatory manifest (`placeholders-status.md`).

| Gate | Result | Evidence and key numbers |
| --- | :---: | --- |
| `3.2` (OMMS `7.16.1` smoke) | Pass | Verified `om-memory-system-7.16.1.tgz` (`sha256: 4ddaec1e...`) on Pi `1.8.0` (`sha256: 32b0ba6d...`); Attempt 2 (`output/smoke-omms-attempt-2.json`; `$0.8624` unrounded across 2 attempts in `output/rows.jsonl`, `$0.5021` on Attempt 2) confirmed `9` items and injected `816` `<user-preferences>` chars cross-repo in `Arm R` vs `0` in `R0` and `N`. |
| `3.3` (Request recorder) | Pass | Pinned `pi-ext/request-recorder.ts` (`sha256: 79ac235c...`) loaded last in every arm; unit tests verified zero request mutation and output confined to `output/`. |
| `3.4` (Competitor smoke) | Pass | Both primary competitors qualified (`$2.2921` unrounded total across 6 attempts in `output/rows.jsonl`): `C1` Hindsight `v1.3.2` passed Attempt 3 (`output/smoke-C1-attempt-3.json`, `$0.6519` on Attempt 3 and `$1.2354` across 3 attempts in `output/rows.jsonl`, `126` memories, `5,752` cross-repo chars vs `0` in `C1d`); `C2` `claude-mem` `v17.4.1` passed Attempt 3 (`output/smoke-C2-attempt-3.json`, `$0.4961` on Attempt 3 and `$1.0567` across 3 attempts in `output/rows.jsonl`, `18` memories, `3,794` cross-repo chars, `marker_carried: true` vs `0` in `C2d`). |
| `3.5` (`G1` and `G2` pilot) | Pass | Fresh disjoint task draw (`tasks.json`, excluding 24 prior tasks from Experiments 29 to 31). On 24 `Arm N` pilot runs (`$3.0835` in `output/rows.jsonl` + `$0.1314` reconciled run in `output/swept-reservations.jsonl`), `G1` retained `7 / 18` surviving conventions (`>= 5` required; `documented_regression_test` dropped at `25.00%` broken on Hydrogen; `output/pilot-summary.json`). `G2` agreed on `138 / 140 = 98.57%` strict and `140 / 140 = 100.00%` literal judgements (`112 / 112` on rehearsal set B; `output/pilot-g2-hand-check.json`). |
| `3.6` (Rehearsal and probe) | Pass | `96`-run Sonnet dress rehearsal (`96 / 96 ok`, `$6.5404`, `output/rehearsal-report.json`) plus `12`-run Hydrogen pilot probe (`12 / 12 ok`, `$3.4365`, `output/probe-report.json`). At `1.25x` safety margin plus `$19.6130` pre-freeze spend, `full_design` (`1,008` runs) projected `$223.3072` (`$51.2607` Anthropic, `$157.4041` Google, `$14.6424` OpenRouter) inside `$250.00` (`output/probe-report.json`). |
| `4.1` (Two-commit OSF freeze) | Pass | Code and pins frozen at `C_0` (`f7da60eae7f098068234cf54d85ef6a910b7dd7e`), registered at `https://osf.io/w3q7f` (`2026-12-15T14:39:29Z`, embargoed until `2029-12-31`), and recorded in pointer-only commit `C_1` (`7224a0362d5ed72af7c9b3ad97d56323932ec012`; canonical `plan.json` SHA-256 `19b1d8c1b3e31296351b6be5815c0039371ef88872aeaa7bc45f964581133a46`). |

### Amendments, Deviations, Crash Recoveries, and Final Spend

The study finished under every provider ceiling with zero post-freeze amendments and two logged deviations (`output/deviations.jsonl`, `output/spending.json`).

- **Post-freeze protocol amendments (`A_0` / `A_1`):** **Zero** (`amendments: []` in `plan.json`; `registered_commit` equals `run_gate_commit`).
- **Logged deviations (`output/deviations.jsonl`, `output/alerts.jsonl`):**
  - **`D1` (`2026-12-14T21:38:59Z`, pre-freeze pilot):** A Google HTTP `503` spike on `pilot/gemini-4-hydrogen/N/r1` position 3 (`output/deviations.jsonl`) switched `6 / 12` Hydrogen pilot runs (`output/rows.jsonl`) to OpenRouter. Owner Choice 6 removed failover on `2026-12-14`, and zero main-run rows used failover (`output/summary.json`).
  - **`D2` (`2026-12-16T17:07:41Z`, post-collection blind audit):** Local Kiri OCI unpack truncation on `scikit-learn__scikit-learn-25931` affected `84 / 1,008` runs equally across arms (`output/deviations.jsonl`).
- **Crash and interruption recoveries (`output/swept-reservations.jsonl`):**
  - **Pre-freeze pilot (`2026-12-14T22:52:01Z`):** Interrupted `pilot/gemini-4-hydrogen/N/r1` position 9 (`$3.00` reserved) settled from its 20-request Pi session to **`$0.1314` (`$0.131426`)** on OpenRouter and combined ledgers.
  - **Main recovery 1 (`2026-12-15T18:44:28Z`):** Interrupted `claude-sonnet-5-5/C1/r2` position 11 (`$0.05` reserved) settled from `side_calls` (`offset 5847`) to **`$0.0015` (`$0.001465`)** on OpenRouter and combined ledgers.
  - **Main recovery 2 (`2026-12-16T02:24:51Z`):** Three interrupted Hydrogen Repeat 1 runs settled from Pi session logs and `side_calls` before `--resume`:
    - `gemini-4-hydrogen/R0/r1` position 2: `$3.00` Google + `$0.05` OpenRouter settled to **`$0.2063` (`$0.206306`)** Google (21 requests) and **`$0.0000`** OpenRouter.
    - `gemini-4-hydrogen/R/r1` position 12: `$3.00` Google + `$0.05` OpenRouter settled to **`$0.1150` (`$0.114954`)** Google (18 requests) and **`$0.0000`** OpenRouter.
    - `gemini-4-hydrogen/N/r1` position 12: `$3.00` Google settled to **`$0.0787` (`$0.078743`)** Google (17 requests).
- **Final settled provider ledgers (`output/spending*.json`, cumulative including `$19.6130` pre-freeze spend):**
  - **Anthropic (`output/spending-anthropic.json`):** **`$43.7121 / $60.00`** (`1,367` settled tickets; `$8.9602` pre-freeze + `$34.7519` main)
  - **Google (`output/spending-google.json`):** **`$110.1330 / $170.00`** (`822` settled tickets; `$8.1347` pre-freeze + `$101.9983` main)
  - **OpenRouter (`output/spending-openrouter.json`):** **`$12.9103 / $50.00`** (`2,176` settled tickets; `$2.5181` pre-freeze + `$10.3922` main)
  - **Combined (`output/spending.json`):** **`$166.7554 / $250.00`** (`2,760` settled tickets; `$19.6130` pre-freeze + `$147.1424` main)

## Discussion

Five structural mechanisms explain why the eight arms separated cleanly across repositories and coding models.

1. **Dedicated preference confirmation transfers immediately (`Arm R`):** A compact `<user-preferences>` block with a two-session disjoint-file gate promoted standing conventions early while blocking one-off requests. Avoiding correction turns made `Arm R` cheaper than running no memory at all.
2. **Periodic profile summaries lag and retain retired habits (`Arm R0` and `S6`):** OMMS's `<user_profile>` learns cross-repository habits once its prompt interval fires, but misses early tasks and message-end ordering rules. Keeping `injectProfile: true` in `Arm R` also echoed retired `Risks:` habits after `Summary:`, causing every remaining intact Block 3 violation.
3. **Reflective episodic retrieval misses standing invariants (`C1` Hindsight):** Hindsight's `reflect` engine retrieves issue-relevant technical facts rather than injecting an always-on list of standing formatting and test conventions. Heavy background `deepen` traffic therefore consumed tokens without transferring user conventions into Block 3.
4. **Suggested-rule pipelines depend on fragile refreshes and lack multi-session gating (`C2` `claude-mem`):** With cross-repository configuration and simulated rule approvals, `claude-mem` transferred half of the oracle gain. However, post-session `My Work` refreshes frequently failed on long transcripts, and approving single-session suggestions leaked one-off distractors.
5. **Out-of-the-box competitor defaults isolate repositories (`C1d`, `C2d`):** Both competitors scope memory per repository by default and gate synthesis behind hourly schedules or manual UI clicks. Without custom configuration, neither tool carried conventions across repositories.

## Conclusion

Shipped OMMS user preferences beat leading open-source Pi memory competitors and profile-only OMMS without custom tuning. We keep `userPreferences: true` and its confirmation defaults unchanged, while noting `<user_profile>` retirement reconciliation as a clean future improvement. Paper B can report confirmatory cross-provider superiority on Pi alongside the harness-valid sensitivity check. With the raw output archived locally, next steps are making an encrypted second archive copy on separate media, running the exploratory Claude Code study, and preparing the scrubbed Zenodo release.
