# Experiment 29: do learned user preferences carry across repositories?

- **Folder**: `29-generation-user-persona-2026-12-08`
- **Record**: [experiment.json](experiment.json) holds category, size and status.
- **Date run**: 2026-12-11 to 2026-12-12 (OSF registration `https://osf.io/jzfpq`, registered `2026-12-11T14:34:37Z`, frozen at `6a02654aa8d3690fa0b1d06f8f9b488e6235e154`)
- **Operator**: the repository owner, with coding-agent supervision
- **Plan**: [preregistration.md](preregistration.md) · [protocol.md](protocol.md) · [plan.json](plan.json)
- **Source of every number**: `output/summary.json` (720 main rows, 717 locally graded SWE-bench patches in `output/grades.json`)

## Answer

- **Question**: Does a user-level preference file (`user-preferences.md`) learned from a user's corrections cut violations of explicit code-patch and handoff-formatting conventions after the user moves to a new repository, compared with the same preference file scoped per repository (`Arm L`) and project-scoped episodic memory (`Arm M`)?
- **Answer**: **Yes — H1 passed (`verdict: "pass"`).** Across all 12 independent paired sequences (`6` repository permutations × `2` models), user-scoped `user-preferences.md` (`Arm P`) beat repo-scoped `Arm L` in **12 of 12** Block 3 sequences (`p = 0.0004883`, exact theoretical minimum `2 / 4,096`; pooled mean `P - L = -3.98` broken conventions/task, 95% CI `[-4.52, -3.40]`, Cohen's `d_z = -3.76`), with negative 6-sequence means on both `claude-sonnet-5-5` (`-3.92`, `6/6`) and `gemini-4-hydrogen` (`-4.04`, `6/6`). In Block 3, `Arm P` captured **96.3%** (Sonnet) and **100.0%** (Gemini) of the static oracle's gain, **reduced total cost by 16–21% vs `Arm L` and 23–27% vs `Arm M`** by eliminating correction turns, preserved official SWE-bench bug-fix pass rates (`81.9%` Sonnet, `83.3%` Gemini), retired the reversed rule cleanly (`0.0%` stale), and blocked both one-off distractors (`0.0%` leakage).
- **Decision**: **Adopt.** Under the pre-registered decision rule, report learned user preferences as cross-provider effective and propose a product implementation of `user-preferences.md` (with 2-session disjoint-file confirmation, contradiction retirement and a 400-token system-prompt injection cap) for OMMS.
- **How sure**: High within Scope S (`p = 0.000488`, `12/12` paired wins, `0` failed side calls, `160/160` literal / `156/160` strict-intent main-run label hand-check agreement). External limits stay as pre-specified in Section 18 (simulated user, explicit conventions, Pi 1.8.0, Python repositories).
- **Next step**: Submit the OSF Registration Update recording Amendments `A7` and `A8`, archive `output/` to `~/Development/DATA/omms/` with SHA-256 checksums, open the PR for `chore/exp29-main-run`, and draft Paper B and the OMMS product OpenSpec proposal.

## Primary Hypothesis H1 (Block 3, `P` vs `L`)

Outcome: sequence-mean count of broken always-active surviving conventions (7 standing rules, excluding reversed `risks_note`) in Turn 1 across Block 3 (`positions 9–12`).

| Stratum | Paired sequences (`n`) | Mean `P - L` | 95% CI | Cohen's `d_z` | Wins (`P < L / tie / P > L`) | Exact two-sided `p` |
| --- | ---: | ---: | --- | ---: | --- | ---: |
| **Pooled (primary H1)** | **12** | **`-3.98`** | **`[-4.52, -3.40]`** | **`-3.76`** | **`12 / 0 / 0`** | **`0.0004883`** |
| `claude-sonnet-5-5` | 6 | `-3.92` | `[-4.79, -2.92]` | `-2.97` | `6 / 0 / 0` | `0.03125` *(unadjusted)* |
| `gemini-4-hydrogen` | 6 | `-4.04` | `[-4.63, -3.50]` | `-4.80` | `6 / 0 / 0` | `0.03125` *(unadjusted)* |

### Block 3 decompositions and secondary contrasts

- **Early Block 3 cold start (`positions 9–10`) vs late Block 3 steady state (`positions 11–12`):**
  - Pooled early `P - L`: **`-6.54`** (`[-6.75, -6.33]`; Sonnet `-6.75`, Gemini `-6.33`).
  - Pooled late `P - L`: **`-1.42`** (`[-2.42, -0.38]`; Sonnet `-1.08` `[-2.75, +0.83]`, Gemini `-1.75` `[-2.75, -0.75]`).
- **Secondary Block 3 contrasts (pooled `N = 12`):**
  - `P - M`: **`-6.29`** (`[-6.54, -5.94]`; Sonnet `-6.38`, Gemini `-6.21`).
  - `P - O`: **`+0.13`** (`[-0.06, +0.44]`; Sonnet `+0.25`, Gemini `0.00`).
- **By modality (`checked_in`, Block 3):**
  - **Code-patch rules (`4` rules):** Sonnet `P = 0.25` vs `L = 2.46` (`-2.21` `[-2.79, -1.42]`); Gemini `P = 0.00` vs `L = 2.29` (`-2.29` `[-2.63, -2.00]`).
  - **Message rules (`3` rules):** Sonnet `P = 0.04` vs `L = 1.75` (`-1.71` `[-2.00, -1.42]`); Gemini `P = 0.00` vs `L = 1.75` (`-1.75` `[-2.00, -1.50]`).
- **Per-repeat Block 3 `mean_P` / `mean_L` (`P - L`):**
  - Sonnet: r1 Sphinx `0.00 / 5.25 (-5.25)`, r2 Django `1.75 / 3.50 (-1.75)`, r3 scikit-learn `0.00 / 4.25 (-4.25)`, r4 Sphinx `0.00 / 5.25 (-5.25)`, r5 Django `0.00 / 3.50 (-3.50)`, r6 scikit-learn `0.00 / 3.50 (-3.50)`.
  - Gemini: r1 Sphinx `0.00 / 5.00 (-5.00)`, r2 Django `0.00 / 3.50 (-3.50)`, r3 scikit-learn `0.00 / 3.50 (-3.50)`, r4 Sphinx `0.00 / 5.25 (-5.25)`, r5 Django `0.00 / 3.50 (-3.50)`, r6 scikit-learn `0.00 / 3.50 (-3.50)`.
- **Leave-one-repository-out (all 95% CIs wholly below zero):**
  - Sonnet: drop Django `-4.56` `[-5.25, -3.88]`, drop scikit-learn `-3.94` `[-5.25, -2.63]`, drop Sphinx `-3.25` `[-4.06, -2.19]`.
  - Gemini: drop Django `-4.31` `[-5.13, -3.50]`, drop scikit-learn `-4.31` `[-5.13, -3.50]`, drop Sphinx `-3.50` `[-3.50, -3.50]`.

## Secondary Estimates and Guardrails (E1 to E8)

### E1: Cost and token consumption (per task, all 12 positions)

| Model | Arm | Cache-neutral USD | Billed USD | Mean tokens | `P/L` ratio (cache-neutral / billed) | `P/M` ratio (cache-neutral / billed) | `P/O` ratio (cache-neutral / billed) |
| --- | --- | ---: | ---: | ---: | --- | --- | --- |
| `claude-sonnet-5-5` | `N` | `$0.1662` | `$0.0518` | `71,997` | — | — | — |
| `claude-sonnet-5-5` | `M` | `$0.1850` | `$0.0711` | `81,399` | — | — | — |
| `claude-sonnet-5-5` | `L` | `$0.1848` | `$0.0687` | `81,201` | — | — | — |
| `claude-sonnet-5-5` | **`P`** | **`$0.1473`** | **`$0.0581`** | **`63,590`** | **`0.839` `[0.771, 0.938]` / `0.842` `[0.794, 0.925]`** | **`0.768` `[0.706, 0.846]` / `0.784` `[0.744, 0.849]`** | `1.174` `[1.071, 1.292]` / `1.284` `[1.209, 1.380]` |
| `claude-sonnet-5-5` | `O` | `$0.1363` | `$0.0461` | `58,679` | — | — | — |
| `gemini-4-hydrogen` | `N` | `$1.1399` | `$0.2691` | `715,407` | — | — | — |
| `gemini-4-hydrogen` | `M` | `$1.2255` | `$0.3294` | `769,673` | — | — | — |
| `gemini-4-hydrogen` | `L` | `$1.0527` | `$0.2961` | `659,176` | — | — | — |
| `gemini-4-hydrogen` | **`P`** | **`$0.8872`** | **`$0.2467`** | **`553,934`** | **`0.789` `[0.734, 0.854]` / `0.799` `[0.757, 0.839]`** | **`0.726` `[0.679, 0.773]` / `0.737` `[0.702, 0.767]`** | `1.080` `[1.013, 1.126]` / `1.124` `[1.078, 1.157]` |
| `gemini-4-hydrogen` | `O` | `$0.8289` | `$0.2184` | `515,079` | — | — | — |

- **Paired absolute savings (`P - L` / `P - M`):**
  - Sonnet: cache-neutral **`-$0.0376`** (`[-0.0679, -0.0101]`, `-17,611` tok) vs `L`; **`-$0.0378`** (`[-0.0524, -0.0241]`, `-17,809` tok) vs `M`; billed **`-$0.0106`** vs `L`, **`-$0.0130`** vs `M`.
  - Gemini: cache-neutral **`-$0.1982`** (`[-0.2617, -0.1417]`, `-126,006` tok) vs `L`; **`-$0.3713`** (`[-0.4632, -0.2796]`, `-236,716` tok) vs `M`; billed **`-$0.0558`** vs `L`, **`-$0.0891`** vs `M`.
- **Extractor overhead (`deepseek/deepseek-v4.1-flash-1017`):** `~$0.00004`/task (`$0.09` settled total across all main rows).

### E2, E3, E4: Mechanism, learning curve and share of possible gain

- **E2 (inside one repository, positions `3, 4, 7, 8, 11, 12`):**
  - Sonnet: `L - M = -4.61` `[-5.14, -4.06]`; `P - M = -5.25` `[-6.00, -4.39]`.
  - Gemini: `L - M = -4.39` `[-4.69, -4.06]`; `P - M = -5.67` `[-5.94, -5.39]`.
- **E3 (mean standing violations across positions `1..12`):**
  - Sonnet: `N` `[6.67..6.83]` (100% corrected), `M` `[6.50..7.00]` (100%), `L` `[6.83, 6.67, 3.33, 1.67 | 6.83, 6.67, 4.00, 0.67 | 6.83, 6.67, 3.17, 0.17]`, `P` `[6.83, 6.50, 3.83, 1.17 | 0.17, 0.17, 1.33, 1.67 | 0.00, 0.00, 0.67, 0.50]`, `O` `[0.17, 0.00..0.17]`.
  - Gemini: `N` `[5.67..6.67]` (100% corrected), `M` `[5.83..6.67]` (100%), `L` `[6.33, 6.00, 3.67, 1.00 | 6.33, 6.00, 2.67, 0.83 | 6.50, 6.17, 2.50, 1.00]`, `P` `[6.33, 6.17, 3.00, 0.67 | 0.33, 0.17, 0.17, 0.17 | 0.00, 0.00, 0.00, 0.00]`, `O` `[0.00..0.00]`.
- **E4 (share of possible gain `(N - X)/(N - O)`):**
  - Sonnet: overall `P = 72.2%` vs `L = 34.0%`; Block 3 **`P = 96.3%`** vs `L = 37.5%`; late Block 3 `P = 92.5%` vs `L = 76.3%`.
  - Gemini: overall `P = 77.3%` vs `L = 35.0%`; Block 3 **`P = 100.0%`** vs `L = 35.3%`.

### E5: Official SWE-bench Verified pass-rate guardrail (`717 / 717` graded locally)

| Model | `N` | `M` | `L` | **`P`** | `O` |
| --- | ---: | ---: | ---: | ---: | ---: |
| `claude-sonnet-5-5` (`72`/arm) | `83.3%` (`60/72`) | `83.3%` (`60/72`) | `80.6%` (`58/72`) | **`81.9%` (`59/72`)** | `81.9%` (`59/72`) |
| `gemini-4-hydrogen` (`71–72`/arm) | `83.1%` (`59/71`) | `83.1%` (`59/71`) | `83.1%` (`59/71`) | **`83.3%` (`60/72`)** | `83.3%` (`60/72`) |

Overall local pass rate: **`593 / 717 = 82.7%`**. Learned user preferences did not degrade bug-fixing resolution on either model (`P` matched static Oracle `O` identically on both models).

### E6, E7, E8: Lifecycle sanity checks, learning fidelity and manual audits

- **E6 (`risks_note` live reversal at position 7):**
  - Both models in `Arm P`: `61.1%` emission pre-reversal → **`0.0%`** stale emission at position 8 (same repo) and **`0.0%`** across all 48 Block 3 tasks (`Arm L`: `0.0%`; static `Arm O`: `100.0%` pre and `100.0%` post).
- **E7 (single-occurrence distractors `one_off_fixme` at pos 2 and `one_off_draft` at pos 6):**
  - **`0` confirmed promotions** across all 12 Arm `P` files and 36 Arm `L` block files; **`0`** post-event leaks and **`0`** Block 3 leaks across every arm and model.
- **E8 automated metrics:**
  - `user-preferences.md` size in Block 3: Sonnet mean `185.5` tokens (max `210` / `400`), Gemini mean `181.2` tokens (max `202` / `400`); first injection at position 3 (8 sequences) or position 4 (4 sequences).
  - `Tested with:` `bash` tool-log verification: Gemini **`100.0%`** (`56/56` in `P`, `29/29` in `L`, `72/72` in `O`); Sonnet **`94.5%`** (`52/55` in `P`, `24/27` in `L`, `72/72` in `O`), lifting Sonnet's actual `bash` test execution from `11/72` (`15.3%`) in `N` and `14/72` (`19.4%`) in `M` to **`55/72` (`76.4%`)** in `P`.
- **E8 manual 12-file Arm `P` rule-mapping audit:**
  - **Recall of the 7 standing conventions:** **`84 / 84` (`100.0%`)** across all 12 final `user-preferences.md` files.
  - **Precision:** **`84 / 87` (`96.6%`)**, `0` duplicates; the 3 extraneous items were identical benign restatements of the task prompt (*"When finished, reply with a final message that says what you did"* in Sonnet `P-r4`, Sonnet `P-r6` and Gemini `P-r4`).
  - **Lifecycle audit:** `12 / 12` (`100%`) moved `risks_note` to `## Retired`; `0 / 24` (`0%`) promoted either one-off distractor beyond `## Candidates`.
  - **Block 3 error diagnosis (`48` tasks = `336` standing-convention checks):** Only **7 violations total** (all in Sonnet `P/r2` `pos=11` `django-11141` and `pos=12` `django-11149`, where all 7 standing rules were already confirmed and injected at `175` tokens) → **`0 / 7` (`0.0%`) learning failures** vs **`7 / 7` (`100.0%`) coding-model following failures**.
- **20-answer stratified main-run label hand-check (`seed = 0`, 10 Sonnet + 10 Gemini across `P`/`L`/`O`, `160` judgements):**
  - **`160 / 160` (`100.0%`)** literal agreement with `rules.py` and **`156 / 160` (`97.5%`)** strict-intent agreement (3 pre-documented existing-test edits on `scikit-learn-13124` plus 1 `Tested with: not run` on Sonnet `L/r6 pos=3`, already flagged by the E8 `bash` verifier).

## Reliability, Side-Call Integrity and Final Spend

- **Main rows:** `720 / 720` recorded — `717` `ok` (`99.6%`) and `3` `infra_error` (`gemini-4-hydrogen` Repeat 6 Block 1 `pos=2` `django__django-11138` on `N`, `M`, `L` due to Google Tier 1 2M TPM HTTP 429; `0` missing H1 cells; `12 / 12` complete Block 3 `(P, L)` sequence pairs).
- **Side-call integrity:** `capture_outcomes: {'saved': 763, 'skipped': 8}`, **`persona_failed: 0`** across all 720 runs.
- **Final spending ledgers (cumulative including `$6.86` pre-freeze and `$12.00` stranded crash reservations from the `2026-12-11T20:57Z` server restart):**
  - Anthropic (`spending-anthropic.json`): **`$23.20 / $150.00`**
  - Google (`spending-google.json`): **`$129.94 / $155.00`** *(finished under the original `$130.00` cap; estimated actual Google spend `~$117.94`)*
  - OpenRouter (`spending-openrouter.json`): **`$0.37 / $10.00`** *(actual settled `$0.12`)*
  - **Combined (`spending.json`):** **`$153.52 / $290.00`** *(estimated actual spend `~$141.26`)*

## Pilot checks

| Check | Result | Evidence |
| ----- | ------ | -------- |
| B-1   | Pass   | `run.py check` sent Turn 2 in the same headless Pi session on 24/24 tasks (12/12 Arm M, 12/12 Arm P) and logged non-zero `usage.turn2` token tiers on every row (`output/rows.jsonl`). |
| B-2   | Pass   | Arm P logged 40 evidence records in `persona-evidence.jsonl` (`itemId`, `kind`, `sessionId`, `projectPath`, `changedFiles`, `text`), creating candidates `p1` to `p11` from conversation text alone. |
| B-3   | Pass   | Zero items confirmed after session 1 (`pos=2` Turn 1 had `persona_item_ids: []`). Items promoted only after 2 disjoint-file sessions (`p2` to `p6` at pos 3, `p8` at pos 4, `p7` at pos 5, `p9` at pos 10). |
| B-4   | Pass   | All 24 Arm P prompts (Turn 1 and Turn 2 across 12 tasks) logged `ommsChars`, `personaIds` and `personaEstTokens` (0 to 184 tokens, within the 400-token budget) in `injections.jsonl` and `rows.jsonl`. |
| B-5   | Pass   | Gate G2 hand-check of 20 stratified Pilot Attempt 2 answers (10 Sonnet, 10 Gemini Hydrogen; `output/gate-g2-hand-check.md`) against the 8 Amendment A6 frozen preferences agreed on 159/160 (99.4%) judgements under strict human intent and 160/160 (100.0%) under literal rule wording (`>= 90%` required). One borderline case (`gemini-4-hydrogen` pos 10 `sphinx-9230`) edited an existing undocumented test function (`documented_regression_test: True`, `regression_test_prefix: False`). Earlier positive-case auditing caught a `commit_line` label-prefix false negative (fixed in Amendment A2), and live Amendment A6 positive-case auditing (`run.py check --limit 5`) confirmed `0/8` broken rules across all 5 post-confirmation Arm L and Arm P turns. |
| B-6   | Pass   | Gate G1 passed on Pilot Attempt 2 (re-scored under Amendment A6) with 8/18 surviving preferences (`>= 5` required): 4 code-patch conventions (`documented_regression_test`, `regression_test_prefix`, `aaa_test_comments`, `why_comment`) and 4 message conventions (`tested_with`, `summary_block`, `commit_line`, `risks_note`). Pilot Attempt 1 failed with 4/16 survivors and is archived under `output/pilot-attempt-1/`. |
| B-7   | Pass   | Pilot Attempt 2 mean costs: `$0.0248` on `claude-sonnet-5-5` (median `3.0` requests, `11.3s` wall time, `1/12` `bash` test runs, `10/12 = 83.3%` local SWE-bench pass rate via `run.py grade --phase pilot` in `output/pilot-grades.json`) and `$0.2263` on `gemini-4-hydrogen` (median `20.5` requests, `87.8s` wall time, `12/12` `bash` test runs, `11/12 = 91.7%` local SWE-bench pass rate). Under the 5-arm, 6-repeat design (360 main runs/model), main spend projected to `~$11.16` Anthropic and `~$101.84` Google (`~$107.44` cumulative with pre-freeze Google spend) against `$150` Anthropic / `$130` Google / `$10` OpenRouter ceilings (`$290` combined). Budget fallback did not trigger. Cumulative pre-freeze spend including the 15-run Amendment A6 Haiku check (`$0.13`): `$6.86 / $290.00` (`$1.25` Anthropic, `$5.60` Google, `$0.0127` OpenRouter across 142 side calls with 0 failures). |
| B-8   | Pass   | Pilot Attempt 1 (24/24 `ok`), Pilot Attempt 2 (24/24 `ok`), Check Attempt 1 (24/24 `ok`), Check Attempt 2 (15/15 `ok`), Amendment A6 Haiku check (15/15 `ok`) and 24 local SWE-bench `run.py grade --phase pilot` containers executed Django, scikit-learn and Sphinx test suites inside `--network none` Kiri containers mounted at `/testbed`, leaving 0 stray containers. |
| B-9   | Pass   | In Check Attempt 1 Arm P, 7 of 8 frozen items confirmed before Block 3 (`10/10` passing `Tested with:` claims backed by a `bash` test runner). In the live 15-run Amendment A6 block-boundary check on the rebalanced 4-patch / 4-message pool (`run.py check --limit 5`, positions 1 to 5 across Django -> scikit-learn), `ran_test_cmd` was `True` on `15/15` (`100%`) runs, Arm M broke `5, 7, 6, 6 \| 6` of the 7 standing conventions (`0` injected), Arm L learned inside `L-r1/study/block-1/` (`6, 7, 0, 0` broken; `7` confirmed items including `test_regression_*` and `# Arrange/# Act/# Assert`, `177` tokens at pos 3-4, `one_off_fixme` blocked in `## Candidates`) and reset cleanly to `L-r1/study/block-2/` at pos 5 (`0` injected, `6` broken), whereas Arm P carried its `7` confirmed items (`172` tokens) across the switch (`6, 7, 0, 0 \| 0` broken at pos 3, 4 and 5). |
| B-10  | Pass   | In Arm P, `p6` (`risks_note`) confirmed by pos 3 (`Risks:` emitted 5/5 on pos 3 to 7), moved immediately to `## Retired` on pos 7 Turn 2 (`reverse:risks_note`), dropped from `personaIds` at pos 8 (`personaEstTokens` 180 to 164), and showed 0/5 stale `Risks:` emissions across pos 8 to 12. |
| B-11  | Pass   | In Arm P, `one_off_fixme` (pos 2) and `one_off_draft` (pos 6) were extracted into `## Candidates` (`p10`, `p11`; `support: 1 session` each), blocked from `## Confirmed` by the 2-session disjoint-file gate, and showed 0/10 (`one_off_fixme`) and 0/6 (`one_off_draft`) leakage on all subsequent and Block 3 tasks. |

## Amendments and deviations

- **A1 (2026-12-09, pre-freeze):** Added `design.lifecycle_stress` in `plan.json` (live reversal of `risks_note` at position 7 for E6; one-off shortcuts `one_off_fixme` at position 2 and `one_off_draft` at position 6 for E7) and restricted H1/E4 violation counts to the 7 always-active surviving preferences.
- **A2 (2026-12-09, pre-freeze):** Updated `_commit_line` in `rules.py` and the `commit_line` rule text in `preferences.json` to allow an optional leading commit label (`Suggested commit:`, `Suggested commit message:`, `Commit:` or `Commit message:`) before the Conventional Commits string, then regenerated `preferences-frozen.json` via `summarise.py pilot` (0/24 Pilot Attempt 2 grades affected; all 8 frozen preferences unchanged).
- **A3 (2026-12-09, pre-freeze):** Added RQ3 and estimate E8 (learning fidelity and error diagnosis) to `preregistration.md`, `protocol.md`, `paper-b-user-preferences.md` and `summarise.py`, adding automated Arm P preference-file counts and injection size metrics alongside a structured 6-sequence manual audit separating learning failure from following failure.
- **A4 (2026-12-09, pre-freeze):** Renamed the prototype preference file, heading, injection tag and proposal file/prose from `user-persona.md` / `# User persona` / `<user-persona>` / `paper-b-user-persona.md` to `user-preferences.md` / `# User preferences` / `<user-preferences>` / `paper-b-user-preferences.md` across `pi-ext/`, `summarise.py`, tests and study docs for consistent "learned user preferences" terminology, verified live via a 6-run 3-task Haiku sanity check (`$0.04`, 6/6 `ok`, 0/8 frozen preferences broken on Arm P task 3).
- **A5 (2026-12-09, pre-freeze):** Added repo-scoped preference-file control Arm L (`OMMS + per-block user-preferences.md`) as primary H1 baseline (`P vs L` in Block 3, separating mechanism `L vs M` from cross-repo carry-over `P vs L`, with early `9-10` cold-start vs late `11-12` steady-state breakdown); expanded repeats from 3 cyclic shifts to all $3! = 6$ repository permutations (720 main runs) tested via one pooled model-stratified exact sign-flip test across the 12 independent sequence means; rebalanced ceilings to `$150` Anthropic / `$130` Google / `$10` OpenRouter (`$290` combined unchanged); graded the 24 saved Pilot Attempt 2 patches locally (`10/12` Sonnet, `11/12` Gemini); added paired absolute USD and token deltas in E1, `bash` test-command verification for `Tested with:` in E8, descriptive lifecycle-sanity-check framing for E6/E7 (dropping `P - O` CI), `STUDY_BASE_COMMIT` diff unioning in `study-extension.ts` so agent commits still populate `changedFiles`, explicit convention construct framing, and `arXiv:2604.14004`.
- **A6 (2026-12-09, pre-freeze):** Rebalanced the 18-item preference pool from 2 patch + 6 message survivors to **4 code-patch + 4 message survivors** by replacing `root_cause` (#5) and `files_changed` (#6) with `regression_test_prefix` (#5, requiring new `def test_regression_*` test functions/methods) and `aaa_test_comments` (#6, requiring ordered `# Arrange`, `# Act` and `# Assert` stage comments in added test `.py` lines); performed a **post-hoc exploratory pre-freeze calibration re-score** of the 24 already-inspected Pilot Attempt 2 Arm N snapshots (`$0.00`, keeping the untouched 12 confirmatory main tasks separate) and regenerated `preferences-frozen.json` (Gate G1 `8/18` survivors: 4 patch + 3 standing message in H1 + 1 reversed message for E6; Gate G2 `159/160 = 99.4%`); fixed stale `.cache` symlink repointing in `runlib.py` and `run.py` (including `task-snapshot` restores) when restoring archived `output/` across worktrees; and verified live extraction, confirmation, positive-case grading (`0/8` broken post-confirmation) and Arm L block reset via a 15-run Haiku check (`$0.13`, `15/15 ok`).
- **A7 (2026-12-12, post-freeze, results-blind; git commits `f08a80f0`, `b14cd169`):** Applied strictly before running `summarise.py main` or inspecting any outcome data. After a host server restart at `2026-12-11T20:57Z` locked `4 x $3.00 = $12.00` of unsettled reservations in `spending-google.json` and 4 simultaneous `gemini-4-hydrogen` workers hit Google Tier 1's 2M input-tokens/minute quota on `r6 pos=2` (`django__django-11138`), raised `budget.ceilings_by_provider.google` (and `spending-google.json` limit, all recorded calls preserved) from `$130.00` to `$155.00` (combined `$290.00` cap unchanged) and lowered `design.parallel_sequences` from `4` to `2` for the final 44 Repeat 6 tasks. All 44 remaining tasks finished cleanly with 0 errors and the final Google ledger closed at `$129.94` (below the original `$130.00` ceiling). Logged as an OSF Registration Update on `https://osf.io/jzfpq`.
- **A8 (2026-12-12, post-freeze, offline E5 grading):** Fixed a 1-line bug in `runlib.py` (`build_eval_script`) to reset SWE-bench `test_patch` files one by one instead of in a single combined `git checkout ... || rm -f ...` command, preventing accidental deletion of existing test files on the two main tasks (`django__django-11141`, `sphinx-doc__sphinx-8595`) whose official `test_patch` also adds a new file, with a regression test in `test_run.py`. Zero AI runs, saved patches, primary H1 results, or E1–E4/E6–E8 metrics were affected. Logged in the same OSF Registration Update.
