# Robustness, methodological controls and model-scale generalisation of learned user preferences in AI coding agents

Status: research proposal and completed exploratory study record, version 1.1 (recorded 2026-12-13; pre-run freeze commit `0fc25a29403f91905389aad31caf461268b55eb5` on 2026-12-12; results-blind Amendments `A1` `407be2da`, `A2` `2b32bc73` and `A3` `40aec0fa`; Experiment 30 run-time code of record `03cf8955`, merged via PR #356 at `3b79ba0d`; post-run harness patch `P1` adding contradiction-guard hardening merged via PR #357 at `48e04f41`, affecting zero Experiment 30 runs). This document records the formal design, hypotheses, controls, budget rules and measured outcomes of **Studies A, B and C (Experiment 30)** as the exploratory follow-up companion to Confirmatory Experiment 29 ([`preregistration.md`](../../experiments/29-generation-user-persona-2026-12-08/preregistration.md), OSF `https://osf.io/jzfpq`, frozen at `6a02654aa8d3690fa0b1d06f8f9b488e6235e154`; historical design proposal in [`paper-b-user-preferences.md`](./paper-b-user-preferences.md)) and predecessor to the concluding mechanism-ablation and second-host proposal ([`paper-b-conclusion-user-preferences.md`](./paper-b-conclusion-user-preferences.md)). Experiment 29 and Experiment 30 results and verified output archives remain strictly read-only. Governing study artefacts live in [`experiments/30-generation-user-preferences-robustness-2026-12-12/`](../../experiments/30-generation-user-preferences-robustness-2026-12-12/report.md) (`protocol.md`, `plan.json`, `experiment.json`, `messy-corrections.json`, `report.md`).

## 1. The follow-up in one page

**Confirmatory baseline (Experiment 29).** Confirmatory Experiment 29 (`720` runs across `claude-sonnet-5-5` and `gemini-4-hydrogen`, `5` arms `N, M, L, P, O`, all $3! = 6$ repository permutations) passed primary hypothesis H1 (`12 / 12` paired Block 3 sequence wins, exact two-sided `p = 0.0004883`, pooled mean `P - L = -3.98` broken standing conventions per task, 95% CI `[-4.52, -3.40]`, Cohen's `d_z = -3.76`). User-scoped `user-preferences.md` (`Arm P`) captured `96.3%` (Sonnet) and `100.0%` (Gemini) of the static oracle's Block 3 gain, cut cache-neutral cost by `16.1%` to `21.1%` versus repo-scoped `Arm L` and `23.2%` to `27.4%` versus project-scoped episodic memory `Arm M`, preserved official SWE-bench Verified pass rates (`82.7%` overall), retired reversed `risks_note` cleanly (`0.0%` stale), and blocked both one-off distractors (`0.0%` leakage).

**Why Studies A, B and C were needed.** Experiment 29's own scope and limitations section left three concrete reviewer threats unmeasured:

1. **Methodological controls (Study A, `144` runs on `claude-sonnet-5-5`):**
   - _Shipped OMMS user profile (`Arm U`):_ Experiment 29 switched off OMMS's shipped similarity-gated `<user_profile>` channel in `M`, `L` and `P` by citing _MemPABench_ (arXiv 2610.30485) rather than measuring OMMS's real user-profile engine head to head against `user-preferences.md`.
   - _Oracle prompt-placement fairness (`Arm O_sys`):_ Experiment 29 placed static oracle rules in the user prompt (`Arm O`) while injecting `<user-preferences>` into the system prompt (`Arms L` and `P`), leaving a potential prompt-location confound on secondary E4 share-of-gain and `P/O` comparisons.
2. **Naturalistic messy developer corrections (Study B, `360` runs on `claude-sonnet-5-5`):**
   - Experiment 29 sent uniform one-sentence textbook corrections on Turn 2, so its `100.0%` E8 extraction recall (`84/84`) was explicitly labelled a best-case upper bound. Study B replaces textbook sentences with a frozen deterministic 4-variant conversational bank (`messy-corrections.json`) featuring casual wording, hedging, mild frustration, abbreviations and multi-paragraph bundling.
3. **Model-scale generalisation (Study C, `720` runs: `360` `claude-haiku-5-5` + `360` `claude-opus-5-5`):**
   - Experiment 29 tested two mid-to-frontier models (`claude-sonnet-5-5` and `gemini-4-hydrogen`). Study C holds the exact `user-preferences.md` learner (`deepseek/deepseek-v4.1-flash-1017`) fixed while sweeping coding-model capability down to a small fast tier (`claude-haiku-5-5`) and up to a flagship reasoning tier (`claude-opus-5-5`), paired with Experiment 29's `claude-sonnet-5-5` stratum to form a 3-tier Anthropic scale synthesis.

```mermaid
flowchart LR
  E29["Confirmatory Exp 29 (720 runs, read-only baseline: 360 Sonnet 5.5 + 360 Gemini 4 Hydrogen)"] --> SA["Study A: Methodological Controls (144 Sonnet runs: Arm U + Arm O_sys)"]
  E29 --> SB["Study B: Naturalistic Messy Corrections (360 Sonnet runs: N, M, L, P, O)"]
  E29 --> SC["Study C: Anthropic Scale Sweep (720 runs: 360 Haiku 5.5 + 360 Opus 5.5)"]
  SA --> T["Exp 30 Total: 1,224 new runs (1,944 cumulative with Exp 29)"]
  SB --> T
  SC --> T
```

**Scope note.** Experiment 30 used remaining Anthropic API credit (`$176.17` expiring `2026-12-15`) after Google credit was exhausted in Experiment 29, so all `1,224` new runs ran on Anthropic coding models with `deepseek/deepseek-v4.1-flash-1017` via OpenRouter for OMMS capture and preference extraction (`$0.00` Google).

## 2. Exploratory boundary and statistical discipline

Confirmatory Experiment 29's single preregistered p-value (`H1 PASS`, `p = 0.0004883`) stands untouched and all Experiment 29 files and outputs remain strictly read-only (read from verified archive `exp29-output-main-complete.tgz`, SHA-256 `8ab84fc8b80bdf8ce6f848f9b2b6ad662a942e255f1ee5689b9c72d7a9585b8d`).

Experiment 30 is strictly **exploratory post-hoc estimation** (`stats: "medium"`):

- No confirmatory p-values are claimed and no OSF preregistration was filed.
- Every contrast uses the `6` independent balanced repository-permutation sequences as the unit of resampling (`N = 6` paired sequences per contrast across `1,224` task runs, eliminating within-sequence task clustering).
- Because `N = 6` sequence pairs have only $C(11, 6) = 462$ distinct bootstrap resamples and $2^6 = 64$ sign-flip patterns (minimum exact two-sided `6/6` sign-flip proportion `2/64 = 0.03125`), uncertainty is reported with sequence win/loss/tie counts (`A < B / tie / A > B`) and sequence-level spread alongside 95% paired sequence bootstrap intervals (`10,000` draws, `seed = 0`) and paired Cohen's `d_z` (noting that `d_z` inflates when between-sequence standard deviation approaches zero). Supporting guardrails cover E1 cache-neutral (primary) and billed cost ratios/deltas, E4 share of possible gain, E5 official local SWE-bench Verified pass rates, E6/E7 descriptive lifecycle checks, and E8 automated + manual `user-preferences.md` audits.

| ID  | Study   | Exploratory question                                                                                                            | Primary comparison & metrics                                                                 |
| --- | ------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| EA1 | Study A | Does user-scoped `user-preferences.md` beat OMMS's shipped similarity-gated `<user_profile>` (`Arm U`)?                         | Block 3 `P (Exp 29) - U` on `claude-sonnet-5-5`; `user-profiles.db` & `<user_profile>` audit |
| EA2 | Study A | Does system-prompt oracle placement (`Arm O_sys`) match user-prompt `Arm O` and preserve E4 share of gain?                      | Block 3 `O_sys - O (Exp 29)` and recomputed E4 `(N - P) / (N - O_sys)`                       |
| EB1 | Study B | Do cross-repository gains and E8 extraction fidelity hold under casual, varied, multi-paragraph developer corrections?          | Block 3 `P - L` (plus `P - M`, `P - O`), E1, E5, E6/E7, manual 6-file E8 audit               |
| EC1 | Study C | Do violation cuts, cost savings and intact SWE-bench pass rates generalise from `Haiku 5.5` through `Sonnet 5.5` to `Opus 5.5`? | Block 3 `P - L`, cache-neutral `P/L`, E4, E5, manual 12-file E8 learning-vs-following split  |

## 3. Study designs and fixed execution controls

All three studies reuse Experiment 29's read-only pinned artefacts verbatim:

- **Tasks:** [`tasks.json`](../../experiments/29-generation-user-persona-2026-12-08/tasks.json) (SHA-256 `abc4c51f944942ae25333d8a8632b451bc655e4ebf559a5b985c69b61ac557ea`): 12 SWE-bench Verified Python tasks (`4` Django, `4` scikit-learn, `4` Sphinx) across all $3! = 6$ repository permutations.
- **Frozen conventions:** [`preferences.json`](../../experiments/29-generation-user-persona-2026-12-08/preferences.json) (SHA-256 `61897587cae7c5a2981d5de73886472ea2f72dd2c92d9925a988838eb8abc6cc`) and [`preferences-frozen.json`](../../experiments/29-generation-user-persona-2026-12-08/preferences-frozen.json) (SHA-256 `ca41ca8e8791a6e49d359db8280723ed6a11fb55aaa781d1908c4f3d13cb9740`): 4 code-patch obligations (`documented_regression_test`, `regression_test_prefix`, `aaa_test_comments`, `why_comment`) and 4 message conventions (`tested_with`, `summary_block`, `commit_line`, plus `risks_note` reversed at position 7), together with single-occurrence distractors `one_off_fixme` (position 2) and `one_off_draft` (position 6).
- **Fixed Pi harness and lifecycle:** Pi `1.8.0` headless (`-ne`), `--thinking medium`, tools `read,edit,write,bash,grep,find,ls`, `--network none` Kiri SWE-bench Verified containers via `container-shell.ts`, `deepseek/deepseek-v4.1-flash-1017` via OpenRouter for capture and extraction, `confirm_after_sessions = 2` with disjoint changed files (`projectPath + relativePath`), `400`-token system-prompt injection cap, and zero edits to shipped OMMS `src/` or `web/`.
- **Workspace hygiene fix:** Experiment 30's runner deletes `<seq_dir>/work/<repo>` inside `run_task`'s `finally:` block immediately after snapshotting Turn 1 and final patches, preventing `~26 GB` of leftover `/testbed` checkouts from accumulating on disk.

### 3.1 Study A: Methodological controls (`144` runs on `claude-sonnet-5-5`)

Study A runs `2` new arms (`72` runs each) and pairs them by `(repeat, position)` against Experiment 29's read-only `360` `claude-sonnet-5-5` runs (`N, M, L, P, O`):

- **`Arm U` (shipped OMMS similarity-gated user profile):** Loads `container-shell.ts`, the shipped OMMS Pi extension, and `study-extension.ts` (`STUDY_PERSONA=off`, logging `userProfileChars` alongside `ommsChars` in `injections.jsonl`). Scratch `omms.json` enables OMMS's shipped profile defaults (`userProfileAnalysisInterval: 10`, `injectProfile: true`, `userProfileAutoCleanupEnabled: false`) and sets `userEmailOverride: "study-user@example.invalid"` (RFC-2606 synthetic address) because `src/core/opening-context.ts` skips profile injection when `tags.user.userEmail` is null inside an isolated scratch `HOME`. Profile analysis runs on `deepseek/deepseek-v4.1-flash-1017` via OpenRouter (`< $0.01` total across all 6 sequences, noted as unbilled in `capture_attempts` because shipped OMMS does not log profile-pass tokens there).
- **`Arm O_sys` (system-prompt static oracle):** Loads `container-shell.ts` and `study-extension.ts` in `STUDY_PERSONA=inject_only` mode over a pre-seeded read-only `user-preferences.md` holding the 8 frozen oracle rules (`p1` to `p8`) under `## Confirmed`. It uses the exact same `selectForInjection`, `<user-preferences>` XML wrapper, system-prompt placement and 400-token budget as `Arm P`, with OMMS off and no user-prompt oracle text.

### 3.2 Study B: Naturalistic messy developer corrections (`360` runs on `claude-sonnet-5-5`)

Study B runs all 5 arms (`N, M, L, P, O`) across all 6 repository permutations (`360` runs) while replacing Experiment 29's uniform one-sentence Turn 2 corrections with [`messy-corrections.json`](../../experiments/30-generation-user-preferences-robustness-2026-12-12/messy-corrections.json) (SHA-256 `8a85341f6379e8c5ba1009dab561cf3f7389c73c19ccc70f5b53c6d4052f915c`, frozen before execution). Every surviving convention and lifecycle event has 4 varied conversational developer phrasings (informal openings, hedging, mild frustration, abbreviations and natural paragraph bundling when several conventions break together, with zero internal rule IDs or regex literals). Selection is deterministic per cell via `sha256(f"{repeat}:{position}:{item_id}") % 4`. One-off distractors use natural one-off phrasing (for example, _"just for this ticket"_ or _"for this reply only"_).

### 3.3 Study C: Anthropic model-scale sweep (`720` runs: `360` Haiku 5.5 + `360` Opus 5.5)

Study C runs all 5 arms (`N, M, L, P, O`) across all 6 permutations on `claude-haiku-5-5` (`360` runs) and `claude-opus-5-5` (`360` runs), keeping `deepseek/deepseek-v4.1-flash-1017` constant as the preference extractor so differences isolate coding-model scale from extraction capability.

To protect the `$165.00` Anthropic cap before committing to all `360` Opus runs, Study C enforced an automated **results-blind 5-run Opus cost gate (`G2_opus_probe`)** on Repeat 1 `pos=1` across `N, M, L, P, O`:

- Compute `projected = spent_so_far + 355 * (mean_opus_probe_usd * 1.25)` before inspecting any Opus violation score.
- If `projected <= $165.00`, run all `355` remaining Opus tasks (`360` total).
- Else if `spent_so_far + 175 * (mean_opus_probe_usd * 1.25) <= $165.00`, record a results-blind fallback amendment and run the first `3` balanced cyclic permutations (`180` total).
- Else stop cleanly without breaching `$165.00`.

## 4. Budget, rate cards and results-blind amendments

Verified token-tier prices (`2026-12-12`, USD per million tokens; `plan.json` `rate_card`):

| Model                               | Provider   |   Input |   Output | Cache read | Cache write (5m / 1h) | Long-prompt rule           |
| ----------------------------------- | ---------- | ------: | -------: | ---------: | --------------------: | -------------------------- |
| `claude-haiku-5-5`                  | Anthropic  | `$0.10` |  `$0.50` |    `$0.01` |    `$0.125` / `$0.20` | `5x` over `100,000` tokens |
| `claude-sonnet-5-5`                 | Anthropic  | `$2.00` | `$10.00` |    `$0.10` |     `$2.50` / `$4.00` | None                       |
| `claude-opus-5-5`                   | Anthropic  | `$4.00` | `$20.00` |    `$0.20` |     `$5.00` / `$8.00` | None                       |
| `deepseek/deepseek-v4.1-flash-1017` | OpenRouter | `$0.02` |  `$0.20` |   `$0.001` |     `$0.00` / `$0.00` | None                       |

- **Hard ceilings:** `$165.00` Anthropic (`$11.17` safety buffer below the `$176.17` credit expiring `2026-12-15`), `$0.00` Google, and `$1.00` OpenRouter (raised to `$2.00` in results-blind Amendment `A3` for stranded ledger reservations only; combined ceiling `$167.00`).
- **Actual settled spend (`output/rows.jsonl`):** **`$93.63`** Anthropic across all `1,224` rows (`$8.20` Study A, `$21.05` Study B, `$2.85` Study C Haiku, `$61.53` Study C Opus; **`~$96.07`** including `$2.44` on retried failed attempts, leaving **`~$80`** unused Anthropic credit), **`$0.1662`** OpenRouter (`$0.1488` capture + `$0.0174` persona), and **`$0.00`** Google.
- **Results-blind operational amendments (all applied prior to inspecting outcome scores):**
  - **`A1` (`2026-12-12`, commit `407be2da`):** After a host disconnect and Kiri VM restart caused `109` zero-cost `infra_error` rows after `75` valid Study A `ok` rows, archived the raw attempt under `output/kiri-disconnect-attempt-1/`, preserved all `75` valid rows and ledger calls, added retry backoff and a `DockerOutageStop` guard in `run.py` with a regression test, and resumed only invalidated cells.
  - **`A2` (`2026-12-13`, commit `2b32bc73`):** After the 5-run Opus probe passed `G2_opus_probe` (`$0.1041/run` mean, projected `$89.24 / $165.00`) and 4 parallel Opus workers hit Anthropic HTTP 429 concurrent-connection limits on two Repeat 1 `pos=2` tasks (`P/r1`, `L/r1`), capped `claude-opus-5-5` concurrency to `2` via `design.parallel_sequences_by_model`; `0` further Opus 429s occurred across the remaining `342` tasks.
  - **`A3` (`2026-12-13`, commit `40aec0fa`):** After Haiku at 4 workers hit one HTTP 429 (`P/r1 pos=11`) and `spending-openrouter.json` reached `$0.9849/$1.00` from stranded process-pause reservations (`$0.13` actual OpenRouter spend), capped `claude-haiku-5-5` concurrency to `2` and raised the OpenRouter ledger ceiling from `$1.00` to `$2.00` (`$165.00` Anthropic cap untouched); `0` further Haiku 429s occurred across the remaining `305` tasks.
- **Post-run harness patch `P1` (`2026-12-13`, PR #357 commits `e5cd0b32`..`00aa1b8b`, merged at `48e04f41`):** Applied strictly _after_ all `1,224` Experiment 30 runs and `1,221` local SWE-bench grades were finished and archived, adding the contradiction-retirement safeguard (`stripQuotedIssueText`, `buildGuardedLearningPrompt`, `guardContradictions`) to `experiments/30-.../pi-ext/study-extension.ts` and harness hardening to `run.py`. Zero Experiment 30 rows, scores or archives were altered; to reproduce Experiment 30's unguarded run-time behaviour (`buildLearningPrompt`), check out commit `03cf8955` (PR #356).

## 5. Measured outcomes and open questions bridging to Studies D and E

All `1,224` rows completed (`1,220` `ok`, `1` `agent_error`, `3` early pre-A2/A3 HTTP 429 `infra_error`, `0` failed persona side calls), all `1,221 / 1,221` completed patches were graded locally in `--network none` Kiri SWE-bench Verified containers (`988 / 1,221 = 80.9%` resolved), and outputs were archived to `~/Development/DATA/omms/worktree-archives/2026-12-13-chore-exp30-anthropic-robustness/exp30-output-complete.tgz` (SHA-256 `2187ffec69769ddacfa37a609126d207f9b7e113c5f946184e363693c57fe58d`).

### 5.1 Summary of Studies A, B and C (`experiments/30-.../report.md`)

| Study / Stratum                 | Key Block 3 contrast | Mean A vs Mean B       | Mean diff (`95% CI`)            | Wins (`< / = / >`) & `d_z` |                  E4 gain | Cache-neutral cost ratio       | SWE-bench pass (`P`) | E8 standing recall / precision                            |
| ------------------------------- | -------------------- | ---------------------- | ------------------------------- | -------------------------- | -----------------------: | ------------------------------ | -------------------: | --------------------------------------------------------- |
| Study A (`Sonnet 5.5`)          | `P (Exp 29) - U`     | `0.292` vs `5.375`     | **`-5.083`** `[-5.750, -4.500]` | `6 / 0 / 0` (`-6.005`)     | `95.7%` vs `19.9%` (`U`) | `P/U = 0.776` (`-22.4%`)       | `81.9%` (`U: 81.9%`) | `U` learned `12–18` items; `0/12` block-switch injections |
| Study A (`Sonnet 5.5`)          | `O_sys - O (Exp 29)` | `0.000` vs `0.042`     | **`-0.042`** `[-0.125, 0.000]`  | `1 / 5 / 0` (`-0.408`)     |       `95.7%` vs `96.3%` | `O_sys $0.1215` vs `O $0.1363` |       `O_sys: 83.3%` | Static oracle sanity verified                             |
| Study B (`Sonnet 5.5`, messy)   | `P - L`              | `0.042` vs `4.083`     | **`-4.042`** `[-4.625, -3.500]` | `6 / 0 / 0` (`-4.795`)     |                  `99.4%` | `P/L = 0.806` (`-19.4%`)       |              `81.9%` | `42/42` (`100.0%`) / `42/44` (`95.5%`)                    |
| Study C (`Haiku 5.5`)           | `P - L`              | `0.125` vs `3.847`     | **`-3.722`** `[-4.167, -3.292]` | `6 / 0 / 0` (`-6.251`)     |                 `102.0%` | `P/L = 0.943` (`-5.7%`)        |              `78.9%` | `40/42` (`95.2%`) / `40/41` (`97.6%`)                     |
| Exp 29 reference (`Sonnet 5.5`) | `P - L`              | `0.292` vs `4.208`     | **`-3.917`** `[-4.792, -2.917]` | `6 / 0 / 0` (`-2.971`)     |                  `96.3%` | `P/L = 0.839` (`-16.1%`)       |              `81.9%` | `42/42` (`100.0%`) / `42/44` (`95.5%`)                    |
| Study C (`Opus 5.5`)            | `P - L`              | **`0.000`** vs `3.917` | **`-3.917`** `[-4.333, -3.500]` | `6 / 0 / 0` (`-6.068`)     |                 `100.0%` | `P/L = 0.750` (`-25.0%`)       |              `83.1%` | `42/42` (`100.0%`) / `42/43` (`97.7%`)                    |

_Note on small-sample spread (`N = 6` sequences):_ Extreme `d_z` values (such as Study B `P - M` `d_z = -31.674` or Study A `P - U` `d_z = -6.005`) reflect near-zero between-sequence standard deviation rather than large sample size; sequence win counts (`6/0/0`) and raw mean differences remain the primary descriptive indicators.

Key diagnostic takeaways:

- **Why shipped `Arm U` failed:** Every `Arm U` sequence genuinely built an active `v2` profile (`12` to `18` learned items across `20` analysed prompts), yet broke `5.375 / 7` standing rules in Block 3 because: (1) `src/core/opening-context.ts` gates `formatContextForPrompt` on `promptResults.length > 0`, dropping `<user_profile>` on **12 of 12** block switches (`pos=5`, `pos=9`) and `8/24` Block 3 tasks; (2) when injected, `<user_profile>` sits inside `<memory_context>` framed as background information rather than user directives; and (3) batch profiling had no confirmation or contradiction-retirement gates, absorbing `# FIXME` distractors (`U-r5`, `U-r6`) and emitting stale `Risks:` on `83.3%` of `pos=8` tasks and `33.3%` of Block 3 tasks (vs `0.0%` in `Arm P`).
- **Why Study B improved precision on one-offs:** Conversational one-off cues (_"just for this ticket"_, _"for this reply only"_) let the extractor drop `12 / 12` distractors before they even entered `## Candidates`, while keeping `100.0%` standing recall (`42/42`).
- **One product defect uncovered in Study C E8:** In `2 / 18` Experiment 30 Arm `P` sequences (`Haiku P-r1 pos=12` and `Opus P-r3` Block 1; `2 / 30 = 6.7%` across Experiments 29 and 30 combined), pasted Sphinx issue text triggered spurious single-turn `contradict` events in the DeepSeek extractor. Post-run patch `P1` (PR #357, `48e04f41`) implemented a three-part contradiction safeguard (`stripQuotedIssueText`, `buildGuardedLearningPrompt`, and `guardContradictions`) with unit tests; Experiment 31 isolates it behind `STUDY_PERSONA_GUARD=off|on` for paired stochastic evaluation.

### 5.2 Residual gaps motivating Studies D and E

After `1,944` Pi runs across Experiments 29 and 30, two substantive reviewer objections remain open — both fit comfortably inside the remaining `~$75–$80` Anthropic credit expiring `2026-12-15` and are specified in [`paper-b-conclusion-user-preferences.md`](./paper-b-conclusion-user-preferences.md):

1. **Mechanism ablation (`Study D`):** Separating `Arm U`'s empty-retrieval gating from non-gating batch-profile design (`U_always`) against a concurrent `P_ref` Sonnet control, measuring the downstream patch and message leakage of immediate 1-session promotion (`P_c1`) relative to the 2-session gate, evaluating extractor substitution (`DeepSeek V4.1 Flash -> Claude Haiku 5.5`, capture held fixed) in `P_haiku`, and evaluating PR #357's contradiction guard via a paired multi-draw stochastic replay (guard ON vs guard OFF) across all `30` archived Arm `P` sequences plus a blind 24-item cue-free held-out reversal bank (`ED4`).
2. **Second coding host (`Study E`):** Testing whether cross-repository carry-over (`P` vs `L`) generalises beyond `Pi 1.8.0` to a second hermetic coding agent (`Claude Code 2.1.346` in `--bare` mode under a scrubbed `env -i` environment).
