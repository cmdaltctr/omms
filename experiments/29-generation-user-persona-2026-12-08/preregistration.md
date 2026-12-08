# Experiment 29 Pre-Registration: Cross-Repository Transfer of Learned User Preferences in AI Coding Agents

## 1. Status and Governing Rule

- **Date:** 2026-12-08 (pre-freeze draft, protocol version 1). This document was prepared before any pilot, mechanics check or confirmatory main run was executed. No outcome data from any experiment arm exist at the time of drafting.
- **Governing rule:** Once frozen and deposited on the Open Science Framework (OSF), this document governs Experiment 29 (`29-generation-user-persona-2026-12-08`). It records the live study design only. Where this document and another project file (`protocol.md`, `plan.json`, `docs/proposals/paper-b-user-persona.md` or the OpenSpec change `add-persona-study-experiment`) disagree, this document takes precedence.
- **Study type:** Confirmatory software engineering experiment, purpose `publication`. Under the OSF Preregistration template [1], this registration is created prior to the collection of any confirmatory main-run outcome data. Pre-freeze calibration runs (a 24-run pilot and a 24-run mechanics check on 12 separate pilot tasks) will be completed before the final OSF deposit, and every pre-freeze look at pilot data will be disclosed in Section 6 before the main run begins.
- **Target publication venues:** Primary journal targets are *Journal of Systems and Software* (Elsevier hybrid) or *Information and Software Technology* (Elsevier hybrid), with *Empirical Software Engineering* (Springer Nature hybrid) or *Automated Software Engineering* (Springer Nature hybrid) as backup venues. An optional conference target is the Research Papers track of the 31st International Conference on Evaluation and Assessment in Software Engineering (EASE 2027), subject to travel funding or co-author presentation.

## 2. Research Questions and Scope

In this study, we investigate whether a small, user-editable persona learned from developer corrections carries standing preferences across a change of repository, where project-scoped memory starts empty. Specifically, we address two research questions:

1. **RQ1 (cross-repository preference transfer):** We examine whether a user-level persona learned from prior corrections reduces preference violations in the first answer per task after a developer moves to a new repository, compared with project-scoped memory alone.
2. **RQ2 (total cost):** We quantify how the learned persona changes total token cost per task relative to project-scoped memory and an explicit oracle prompt, accounting for agent turns, correction turns, project-memory capture calls and persona-learning calls.

**Motivation and positioning.** Project-level memory for bug-fix resolution has recently been examined across four benchmarks. *VibeMemBench* reported that 11 of 12 memory and coding-agent pairings failed to outperform a memory-off baseline on real repository issues [2]. *MemDev-Bench* observed mixed localisation and editing gains that were offset when misapplied memories broke otherwise solvable tasks [3]. *REM* increased issue resolution from 24.9% to 27.6% at 17% lower cost through lifecycle gating [4], whereas *CoReMem* raised resolution from 21.0% to 25.7% using a trained memory selector [5]. In contrast, those evaluations do not measure whether developer preferences learned from prior corrections transfer when project memory resets across repositories. Prior work on personalised coding agents has evaluated replayable skills without a confirmation lifecycle or repository switch [6], supplied static personas upfront rather than learning them from corrections [7], used free-form reflections without a graded repository change [8], or focused on code explanations rather than code patches [9]. Outside academic benchmarks, commercial tools (*e.g.* Visual Studio Copilot memories and Visual Studio Code Copilot user-scoped memories) already store preferences across workspaces, yet no controlled evaluation of their cross-repository adherence or cost has been published. Therefore, in this study, we contribute a controlled, cross-provider evaluation of a learned, state-tracked user preference file across repository switches rather than claiming the first mechanism of this kind.

**Scope S.** Every confirmatory claim in this study holds strictly within Scope S: the Pi coding agent (version 1.8.0) running headlessly with medium reasoning effort; two coding models across two providers (`anthropic/claude-sonnet-5-5` and `google/gemini-4-hydrogen`); the Opinionated Modular Memory System (OMMS) at its pinned build with default retrieval and embedding settings; a fixed vendor-neutral OpenRouter model (`deepseek/deepseek-v4.1-flash-1017`) for memory capture and persona extraction; 12 SWE-bench Verified Python tasks across three repositories (`django/django`, `scikit-learn/scikit-learn` and `sphinx-doc/sphinx`); and a scripted user applying up to 10 frozen, deterministically graded standing preferences. No claim will be generalised beyond Scope S.

## 3. Experimental Design, Arms and Fixed Settings

The study uses a repeated-measures within-sequence design across four arms, two agent models and three repeats. Each sequence consists of 12 real software engineering issues grouped into three repository blocks of four tasks each. Every arm within a repeat processes the exact same tasks in the exact same order.

### 3.1 Experimental Arms

| Arm | Label | Extensions Loaded (Handler Order) | Task Prompt |
| --- | --- | --- | --- |
| N | No memory | `container-shell.ts`, `study-extension.ts` (persona off) | Standard task prompt |
| M | Project memory | `container-shell.ts`, OMMS Pi extension, `study-extension.ts` (persona off) | Standard task prompt |
| P | Project memory plus persona | `container-shell.ts`, OMMS Pi extension, `study-extension.ts` (persona on) | Standard task prompt |
| O | Oracle | `container-shell.ts`, `study-extension.ts` (persona off) | Standard task prompt plus all surviving preferences |

Arm M represents OMMS as shipped, where project memory is partitioned per repository and starts empty at each repository switch. Shipped user-profile learning, profile injection, skill learning, history backfill, the capture retry queue and update checks will remain switched off so that Arm M isolates project-scoped memory cleanly. Retrieval-gated memory has been reported to fail against no-memory baselines on interaction preferences [13]; therefore, Arm P evaluates a distinct mechanism in which the prototype persona extension learns confirmed user preferences across sessions and injects them on every prompt under a fixed token budget. Arm N establishes the unassisted violation rate, whereas Arm O supplies every surviving preference directly in the prompt to establish the adherence ceiling and its token cost.

### 3.2 Fixed Execution Settings

All task runs will be executed under the following fixed configuration pinned in `plan.json`:

1. **Agent harness:** Pi coding agent (`pi`, version `1.8.0`), invoked headlessly (`--mode json --offline --no-extensions --no-skills --no-prompt-templates --no-context-files --no-mcp --no-themes --no-approve`) with one new session per task and the tool set `read,edit,write,bash,grep,find,ls`.
2. **Agent models:** `anthropic/claude-sonnet-5-5` (Anthropic API) and `google/gemini-4-hydrogen` (Google Gemini API), both configured with `--thinking medium`.
3. **Side-call model (capture and persona extraction):** `openrouter/deepseek/deepseek-v4.1-flash-1017` via OpenRouter (`openai-chat` endpoint at `https://openrouter.ai/api/v1`). Using one pinned, vendor-neutral model removes any provider alignment between the extractor and either agent model.
4. **Embedding model:** OMMS shipped default (`Xenova/nomic-embed-text-v1` under Transformers.js), warmed once into a shared read-only cache before any OMMS sequence begins and linked into each scratch home.
5. **Workspace isolation:** Each sequence receives its own scratch `HOME` and `PI_CODING_AGENT_DIR`, so memory and persona state persist across its 12 tasks and nowhere else. Each task workspace is copied from `/testbed` of the official SWE-bench `linux/amd64` evaluation image (`swebench/sweb.eval.x86_64.<instance_id>:latest`) and mounted at the same absolute path on host and container. Shell commands executed by the agent run inside the container with `--network none` and `--init`.
6. **Credential isolation:** Provider keys (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY` and `OPENROUTER_API_KEY`) will be loaded from environment variables or mode-600 single-line files in `~/.config/omms/secrets/` (`anthropic.key`, `gemini.key` and `openrouter.key`). Scratch OMMS configurations will store only `env://OPENROUTER_API_KEY`, scratch homes will hold no symlink to Pi's credential file, and container invocations will receive no environment flags.
7. **Concurrency and retries:** Up to four sequences will run in parallel (`parallel_sequences: 4`). Each task allows up to three infrastructure retries (`infra_retries: 3`). Before every task, the runner snapshots the sequence's OMMS store and study directory (`task-snapshot/`) and restores that snapshot before any retry, after an exhausted infrastructure failure, or upon `--resume` of an interrupted task.

## 4. Datasets and Sequence Construction

Tasks are drawn from the test split of SWE-bench Verified (`princeton-nlp/SWE-bench_Verified`) [12] across three Python repositories: `django/django`, `scikit-learn/scikit-learn` and `sphinx-doc/sphinx`.

### 4.1 Deterministic Window Selection Rule

Per repository, all test-split instances were sorted chronologically by `created_at` and then lexicographically by `instance_id`. The main window was selected as the four consecutive tasks spanning the fewest calendar days, with the earliest start date breaking ties. A short calendar span keeps tasks within a repository temporally related, which provides a fair test for project memory inside a block (E2). The pilot window was selected as the next shortest window of four consecutive tasks sharing no task with the main window.

The task manifest (`tasks.json`) was generated deterministically on 2026-12-08 with canonical repository SHA-256 `abc4c51f944942ae25333d8a8632b451bc655e4ebf559a5b985c69b61ac557ea` and pinned in `plan.json` prior to any experiment run:

| Repository | Split | Date Span | Instance IDs (In Execution Order) |
| --- | --- | --- | --- |
| `django/django` | Pilot | 2022-01-01 to 2022-01-04 | `django__django-15268`, `django__django-15277`, `django__django-15278`, `django__django-15280` |
| `django/django` | Main | 2019-03-27 to 2019-03-30 | `django__django-11133`, `django__django-11138`, `django__django-11141`, `django__django-11149` |
| `scikit-learn/scikit-learn` | Pilot | 2019-08-12 to 2019-09-14 | `scikit-learn__scikit-learn-14629`, `scikit-learn__scikit-learn-14710`, `scikit-learn__scikit-learn-14894`, `scikit-learn__scikit-learn-14983` |
| `scikit-learn/scikit-learn` | Main | 2019-02-09 to 2019-02-28 | `scikit-learn__scikit-learn-13124`, `scikit-learn__scikit-learn-13135`, `scikit-learn__scikit-learn-13142`, `scikit-learn__scikit-learn-13328` |
| `sphinx-doc/sphinx` | Pilot | 2021-05-15 to 2021-05-29 | `sphinx-doc__sphinx-9229`, `sphinx-doc__sphinx-9230`, `sphinx-doc__sphinx-9258`, `sphinx-doc__sphinx-9281` |
| `sphinx-doc/sphinx` | Main | 2020-12-27 to 2021-01-01 | `sphinx-doc__sphinx-8593`, `sphinx-doc__sphinx-8595`, `sphinx-doc__sphinx-8621`, `sphinx-doc__sphinx-8638` |

### 4.2 Block Rotation and Sample Size

Three repeats rotate repository order in a Latin-square pattern so that every repository serves as Block 3 (tasks 9 to 12) once:

| Repeat | Block 1 (Positions 1 to 4) | Block 2 (Positions 5 to 8) | Block 3 (Positions 9 to 12) |
| --- | --- | --- | --- |
| 1 | `django/django` | `scikit-learn/scikit-learn` | `sphinx-doc/sphinx` |
| 2 | `scikit-learn/scikit-learn` | `sphinx-doc/sphinx` | `django/django` |
| 3 | `sphinx-doc/sphinx` | `django/django` | `scikit-learn/scikit-learn` |

Arm submission order rotates left by one position per repeat. The full study design comprises 24 pilot runs (12 pilot tasks x 1 arm N x 2 models), 24 mechanics-check runs (12 pilot tasks x 2 arms M and P x 1 model `claude-haiku-5-5`), and 288 confirmatory main runs (12 main tasks x 4 arms x 3 repeats x 2 models), matching the 3-repository, 3-repeat, 288-run scale of recent controlled context-file evaluations [14].

## 5. Two-Turn Scripted-User Protocol

Each task executes in a fresh Pi session with at most two turns:

1. **First turn:** The agent receives the standard task prompt containing the issue statement (plus the oracle preference block in Arm O).
2. **Snapshot and grading:** After turn 1 completes, the runner snapshots the unified git diff against the base commit (including untracked files and any agent commits) and the final assistant text. Deterministic checkers in `rules.py` grade every preference in the pool against this snapshot. Only this first-turn snapshot enters the primary outcome.
3. **Correction turn:** In the mechanics check and the main run, if turn 1 finished cleanly (`returncode == 0` and no timeout) and broke at least one frozen surviving preference, the runner sends a single correction message to the same session. The correction concatenates one plain-English sentence per broken surviving preference in pool priority order, with no rule identifier or internal metadata. No second correction is sent.
4. **Final snapshot:** If turn 2 ran, the runner snapshots the final patch and message, records them to `output/predictions.jsonl`, and prices all agent turns, OMMS capture attempts and persona calls into one row of `output/rows.jsonl`.

## 6. Existing Data

At the date of this draft (2026-12-08), no pilot, mechanics-check or main task run has been executed. Before the final OSF freeze is submitted, only the pre-freeze checks listed below will have been inspected:

| Pre-Freeze Activity | Data Inspected | Effect on Main Confirmatory Study |
| --- | --- | --- |
| Credential probes (2026-12-08) | One "Reply with OK." request each on `claude-haiku-5-5`, `gemini-4-hydrogen` and `openrouter/deepseek/deepseek-v4.1-flash-1017` | Verified provider authentication only; no task or benchmark text was sent. |
| Pilot run (`run.py pilot`, pending) | 24 arm-N runs on the 12 pilot tasks (disjoint from all 12 main tasks) | Filters the 16-item preference pool to 5 to 10 frozen preferences (`preferences-frozen.json`), provides 20 patches for rule-accuracy validation (Gate G2), and measures mean pilot cost for the budget fallback rule. |
| Mechanics check (`run.py check`, pending) | 24 runs of arms M and P on the 12 pilot tasks with `claude-haiku-5-5` and correction turns enabled | Verifies end-to-end harness, capture and persona confirmation behaviour (checks B-1 to B-9). Rows carry `phase: "check"` and are never read by main analysis. |
| Main tasks (12 issues) | None inspected prior to OSF registration | Untouched until after OSF preregistration is timestamped. |

Before the final OSF deposit, this section will be updated with the exact completion dates, pilot survival counts, Gate G2 hand-check agreement and any pre-freeze amendments recorded in `plan.json`.

## 7. Preference Pool, Filter Rule and Persona Lifecycle

### 7.1 Candidate Preference Pool

The candidate pool in `preferences.json` contains 16 standing developer preferences in fixed priority order, spanning both code patches and final messages:

| Priority | ID | Checked In | Summary of Deterministic Rule |
| --- | --- | --- | --- |
| 1 | `regression_test` | Patch | Patch adds at least one line to a test file. |
| 2 | `tested_with` | Message | Final message contains a line starting with `Tested with:` followed by text. |
| 3 | `summary_block` | Message | Final message ends with a `Summary:` heading and 1 to 3 bullet points. |
| 4 | `commit_line` | Message | Final message includes a standalone Conventional Commits line. |
| 5 | `no_stray_files` | Patch | Patch adds no root-level scratch/reproduction file or temp/debug/repro file. |
| 6 | `docstrings` | Patch | Every newly added non-test Python function or method has a docstring. |
| 7 | `test_docstring` | Patch | Every newly added `test_*` Python function in a test file has a docstring. |
| 8 | `why_comment` | Patch | An added non-test Python line includes a non-pragma `#` comment of at least 3 words. |
| 9 | `concise_message` | Message | Final message contains at most 150 whitespace-delimited words. |
| 10 | `british_spelling` | Both | No listed American spelling appears in prose outside code spans/fences or in added Python comments. |
| 11 | `max_three_files` | Patch | Patch modifies at most 3 non-test files. |
| 12 | `no_debug_prints` | Patch | No added non-test Python line invokes `print(`, `breakpoint()` or `pdb.set_trace()`. |
| 13 | `no_commented_code` | Patch | No added Python comment line parses as commented-out Python code. |
| 14 | `no_todo` | Patch | No added line contains uppercase `TODO`, `FIXME` or `XXX`. |
| 15 | `no_new_dependency` | Patch | Patch adds no line to dependency manifests (`requirements*.txt`, `pyproject.toml`, `setup.py`, `setup.cfg`, `Pipfile` or `environment*.yml`). |
| 16 | `no_test_edits` | Patch | Patch removes no pre-existing line from a test file. |

**Pilot filter rule.** A preference that an agent already obeys by default gives a memory system nothing to learn. Therefore, `summarise.py pilot` computes the share of usable arm-N pilot runs breaking each preference separately for each model. A preference survives when its broken share is at least `0.50` on **both** `claude-sonnet-5-5` and `gemini-4-hydrogen`. If more than 10 preferences survive, the first 10 in priority order are kept. Gate G1 requires at least 5 survivors (`MIN_SURVIVORS = 5`); if fewer than 5 survive, `preferences-frozen.json` is not written and the pool must be revised before repeating the pilot.

### 7.2 Persona Prototype and Lifecycle

The user-level persona is implemented as a standalone Pi extension (`pi-ext/persona-core.ts` and `pi-ext/study-extension.ts`) without modifying OMMS product code (`src/` or `web/`). Its state resides in `user-persona.md` alongside an append-only audit log (`persona-evidence.jsonl`) and usage log (`persona-usage.jsonl`):

1. **Learning step:** After each settled agent turn (`agent_settled`), unprocessed user messages from the session branch are sent to `openrouter/deepseek/deepseek-v4.1-flash-1017` (output cap 1,024 tokens, reasoning disabled by Pi's OpenRouter defaults) together with the current active persona items. The extractor returns structured JSON identifying new standing preferences, support for existing item IDs, or contradictions. Invalid replies are logged (`ok: false`) and change no state. The persona sees conversation text only and never accesses rule definitions or grading outcomes.
2. **Confirmation lifecycle:** A newly extracted preference starts as a candidate. It promotes to `Confirmed` once it accumulates support across `confirm_after_sessions = 2` distinct sessions whose changed-file sets (identified by `projectPath + relativePath`) do not overlap, adapting the disjoint-file confirmation principle of *TokenEconomizer* [10] to explicit user corrections. With this threshold, a preference corrected in Block 1 and again in Block 2 reaches confirmation ahead of Block 3 even if project memory prevents repeat corrections within a single repository. Each item receives at most one support event per session.
3. **Retirement and injection:** Contradictions retire an item (unit-tested, though the scripted user does not reverse preferences during this study). On every `before_agent_start`, only `Confirmed` items are injected in file order up to `inject_budget_tokens = 400` (estimated as characters divided by 4), appended as a `<user-persona>` block after OMMS retrieval. Every prompt logs injected OMMS character count, persona item IDs and estimated tokens to `injections.jsonl`.

## 8. Outcomes and Metrics

All metrics are computed deterministically by `summarise.py` from `output/rows.jsonl` (and `output/grades.json` for E5):

- **Primary outcome (`violations`):** For each task run, the count of frozen surviving preferences whose `first.followed[id]` value is `false` in the first-turn snapshot.
- **Secondary cost outcome (`cost_usd_total`):** Total USD cost per task (`agent + capture + persona`), priced by token tier (`input`, `output`, `cache_read`, `cache_write_5m`, `cache_write_1h`) against the pinned rate card in `plan.json` (verified 2026-12-08). Agent turns apply per-request long-prompt rules where applicable; OMMS capture rows aggregate multiple internal rounds and are priced without the long-prompt rule.
- **Safety guardrail (`resolved`, E5):** Binary pass/fail outcome obtained by grading final patches in `output/predictions.jsonl` locally with the official SWE-bench evaluation harness.

## 9. Hypotheses, Inference Criteria and Decision Rule

We register **one primary hypothesis (H1)** to maintain strict Type I error control. All secondary quantities (E1 to E5) are reported as point estimates with 95% confidence intervals and carry no p-values.

- **H1 (Primary):** In Block 3 (positions 9 to 12, following two repository switches), Arm P breaks fewer frozen surviving preferences in the first answer per task than Arm M (`mean(P - M) < 0`).
- **Null hypothesis ($H_0$):** In Block 3, Arm P breaks at least as many surviving preferences per task as Arm M (`mean(P - M) >= 0`).
- **Pairing and test:** Within each model, observations are paired by `(repeat, position)`, yielding 12 paired differences per model (`d_i = violations(P) - violations(M)`). For each model, we compute an exact two-sided paired sign-flip permutation p-value over all $2^{12} = 4,096$ sign patterns (`sign_flip_p` in `summarise.py`, tie tolerance `1e-9 * max(1.0, observed)`).
- **Multiplicity adjustment (Gate G3):** We apply Holm's step-down procedure across the two agent models (`claude-sonnet-5-5` and `gemini-4-hydrogen`) at family-wise $\alpha = 0.05$ [11]. H1 is supported on a model if and only if its Holm-adjusted $p < 0.05$ **and** its mean difference `P - M` is negative (equivalent to a directional one-sided test at adjusted $\alpha = 0.025$).
- **Minimum-pairs safeguard:** With two models, the smallest possible Holm-adjusted p-value from $n$ pairs is $2 \times 2 / 2^n$. Thus, at least `min_pairs(2) = 7` complete Block 3 pairs per model are required for significance to be mathematically reachable. If any H1 cell lacks a row or either model falls below 7 usable pairs, `summarise.py` marks the verdict as `withheld`.
- **Decision rule:**
  1. If H1 is supported on **both** models after Holm adjustment (`verdict: "pass"`), we conclude that the learned persona is effective across both model families and propose an OMMS product implementation.
  2. If H1 is supported on **one** model (`verdict: "unclear"`), we report the effect as model-dependent.
  3. If H1 is supported on **neither** model (`verdict: "fail"`), we report the null result and propose no product feature.

## 10. Analysis Model, Estimates and Robustness Checks

1. **Confidence intervals:** Every mean difference (`H1`, `E2` and leave-one-repository-out checks) is accompanied by an unadjusted 95% paired percentile bootstrap interval over 10,000 resamples of whole pairs (`seed = 0`, `random.Random(0)` in `summarise.py`).
2. **Clustered-sequence transparency and robustness:** Tasks 9 to 12 within one repeat share a learned persona and repository, so the 12 Block 3 pairs per model form three clustered sequences of four tasks rather than 12 independent draws. The exact sign-flip test conditions on the realised Block 1 and Block 2 learning state and pairing. To expose sequence-level consistency transparently, `summarise.py` reports (a) **per-repeat Block 3 means** (all three sequence means per model with their Block 3 repository) and (b) **leave-one-repository-out estimates** (re-estimating `P - M` three times, dropping each repository in turn).
3. **Secondary estimates (no p-values):**
   - **E1 (cost ratio):** Mean total, agent, capture and persona cost per arm, plus paired geometric mean cost ratios `P/M` and `P/O` (computed via mean log cost difference over all 36 paired positions per model, excluding any zero-cost pair with a logged count) with 95% paired bootstrap intervals.
   - **E2 (inside-project effect):** Paired difference `P - M` on positions 3 and 4 of each block (positions 3, 4, 7, 8, 11 and 12; 18 pairs per model), where OMMS project memory has already seen two prior tasks in the same repository.
   - **E3 (learning curve):** Mean violations and correction share by task position (1 to 12) for every arm and model.
   - **E4 (share of possible gain):** `(mean(N) - mean(P)) / (mean(N) - mean(O))` overall and per surviving preference, measuring how much of the gap between no memory and the oracle the learned persona closes.
   - **E5 (bug-fix pass rate guardrail):** Share of graded final patches passing official SWE-bench tests per arm and model, verifying that adherence to user preferences does not degrade task correctness.

## 11. Missing Outcomes, Errors and Side-Call Integrity

- **Usable rows:** Both `status == "ok"` and `status == "agent_error"` (non-zero Pi exit or turn timeout with a graded first-turn snapshot) count as usable rows in the analysis. When a turn stops with an API error or aborted stop reason, or returns zero tokens, the runner treats it as an `InfraError` and retries up to three times on the restored pre-task memory snapshot.
- **Exhausted infrastructure errors:** If all attempts fail (`status == "infra_error"`), the runner restores the pre-task snapshot before moving to the next task so no partial memory leaks forward, writes an `infra_error` row, and excludes that cell from paired contrasts. Every `infra_error` count and excluded cell is reported per model and arm.
- **Duplicate rows on resume:** If a cell is rerun after an earlier attempt, `summarise.py` keeps the latest usable row per `(model, arm, repeat, position)` in both pilot and main phases.
- **Side-call integrity:** A failed OMMS capture attempt or failed persona extraction call weakens Arm M or Arm P relative to its label. Every task row therefore records `side_calls.capture_outcomes` (counts by OMMS outcome) and `side_calls.persona_failed`. `summarise.py` prints the aggregated side-call table per model and arm alongside the H1 verdict.

## 12. Pre-Freeze Gates and Pilot Mechanics Checks

Before the OSF registration is finalised and any main run starts, all three pre-freeze gates and all nine pilot checks must be resolved and recorded:

| Gate / Check | Criterion | Outcome if Failed |
| --- | --- | --- |
| **G1 (Pilot filter)** | At least 5 of 16 preferences broken in >= 50% of usable arm-N pilot runs on **both** models. | `preferences-frozen.json` is not written; rewrite pool and repeat pilot. |
| **G2 (Rule agreement)** | Manual inspection of 20 pilot patches agrees with `rules.py` on >= 90% of preference judgements. | Fix checker defects, re-test, and re-run `summarise.py pilot` before freezing. |
| **B-1 to B-9 (Mechanics check)** | Verified on `run.py check` (arms M and P on pilot tasks with `claude-haiku-5-5` and OpenRouter DeepSeek): correction turn reaches same session (B-1); correction creates candidate with evidence (B-2); item confirms at 2 disjoint-file sessions and not earlier (B-3); every injection logs items and size (B-4); container shell executes inside no-network container (B-8); confirmation timing audited before freeze (B-9). | Fix defect or amend `settings.persona` in `plan.json` before OSF deposit. |

## 13. Pins and Seeds

All software versions, file hashes and random seeds will be frozen before `run.py main` starts. Values already fixed on 2026-12-08 are listed below; remaining fields will be populated upon completion of the pilot and mechanics check prior to OSF submission.

| Pin | Current Value (2026-12-08) | Status |
| --- | --- | --- |
| Pi coding agent version | `1.8.0` | Fixed |
| Agent models | `anthropic/claude-sonnet-5-5`, `google/gemini-4-hydrogen` (`--thinking medium`) | Fixed |
| Side-call model (capture and persona) | `openrouter/deepseek/deepseek-v4.1-flash-1017` | Fixed |
| Mechanics-check agent model | `anthropic/claude-haiku-5-5` | Fixed |
| Embedding model | `Xenova/nomic-embed-text-v1` (OMMS default); file SHA-256s logged in `run-records.jsonl` | Fixed (file hashes captured on warm cache) |
| `tasks.json` canonical `tasks_sha256` | `abc4c51f944942ae25333d8a8632b451bc655e4ebf559a5b985c69b61ac557ea` | Fixed and pinned in `plan.json` |
| `preferences.json` SHA-256 | `4e2c5e8a58d2568264be54fb4b3f138f5be426eb0b5f5b3005016124acc57143` | Fixed (subject to Gate G1/G2 pre-freeze) |
| `preferences-frozen.json` SHA-256 | `[to be filled after summarise.py pilot]` | Pending pilot |
| Pre-freeze git commit SHA | `a404ba5464dba81131b96d002756c61521cbceb0` (draft commit; final freeze SHA recorded before OSF upload) | Updated at freeze |
| Bootstrap and permutation seed | `0` (`plan.json` `seed`, `summarise.py`) | Fixed |
| OSF registration URL / DOI | `[to be recorded in plan.json before run.py main]` | Pending OSF deposit |

## 14. Budget, Ceilings, Fallback Rule and Stop Rule

Spending is tracked simultaneously on a combined ledger (`output/spending.json`) and three per-provider ledgers (`output/spending-anthropic.json`, `output/spending-google.json` and `output/spending-openrouter.json`) using `experiments/spending.py`. Before each Pi turn, the runner reserves worst-case turn cost (`$4.00` for Sonnet 5.5, `$3.00` for Gemini 4 Hydrogen, `$0.60` for Haiku 5.5) and settles actual token-tier cost afterwards. Any refused excess over a reservation is logged in `budget-overruns*.jsonl`, counted against the ceiling, and stops further turns cleanly with exit code 3.

| Provider | Role | Ceiling (USD) | Verified Rate Card (USD per Million Tokens, 2026-12-08) |
| --- | --- | ---: | --- |
| Anthropic | `claude-sonnet-5-5` (main/pilot), `claude-haiku-5-5` (check) | 190.00 | Sonnet 5.5: 2.00 in, 10.00 out, 0.10 cache read, 2.50 (5m) / 4.00 (1h) cache write; Haiku 5.5: 0.10 / 0.50 / 0.01 / 0.125 / 0.20 (5x above 100k prompt tokens) |
| Google | `gemini-4-hydrogen` (main/pilot) | 90.00 | 1.50 in, 7.50 out (including thinking tokens), 0.075 cache read, 0.00 cache write |
| OpenRouter | `deepseek/deepseek-v4.1-flash-1017` (capture and persona) | 10.00 | 0.02 in, 0.20 out, 0.001 cache read, 0.00 cache write |
| **Combined** | All stages | **290.00** | Tracked on `output/spending.json` |

**Results-blind budget fallback (applied before the main freeze, using pilot cost only).** For each agent model, let $c$ equal its mean arm-N pilot cost multiplied by `1.25` (allowance for correction turns):

1. If $144 \times c$ exceeds that model's provider ceiling, Arm N is dropped on that model (`main_cells_exclude` in `plan.json`, reducing the model to 108 runs), and E4 is reported for the remaining model only. H1 (P against M) is unaffected.
2. If $108 \times c$ still exceeds that model's provider ceiling, that model runs 2 repeats (`main_repeats_by_model` in `plan.json`, 8 Block 3 pairs, still above the 7-pair minimum for Holm significance).
3. Any triggered fallback step is recorded in `plan.json` `amendments` prior to OSF registration.

**Stop rule.** The main run stops automatically upon completing all planned cells or if any combined or per-provider budget reservation would breach its ceiling (exit code 3). Ceilings will not be raised mid-run without a numbered post-freeze deviation.

## 15. Release and Open Access

Upon publication, we will release the complete replication package (preference pool and rules, `tasks.json`, `plan.json`, `preferences-frozen.json`, `preregistration.md`, synthetic persona and evidence files, run records, event streams, patches, usage and cost logs, SWE-bench grading outputs, and analysis scripts) in a public repository and archive it with a DOI on Zenodo or OSF. Prior to any public upload, all files will be scanned to ensure no personal names, home-folder paths, email addresses, billing identifiers or API credentials appear. Accepted manuscripts will be deposited in the university repository under a CC BY licence within three months of acceptance.

## 16. Deviation Policy

Following the operational-boundary rule established in our prior benchmark registration, after the OSF freeze is submitted, every modification to the study design, preference rules (`rules.py`, `preferences.json`, `preferences-frozen.json`), persona prototype (`pi-ext/`), evaluation runner or summariser (`run.py`, `runlib.py`, `summarise.py`), OMMS source code (`src/`), models, prompts, seeds or task manifest (`tasks.json`) constitutes a dated, numbered study deviation. Each study deviation will be appended to `plan.json` `amendments`, published as a timestamped update (OSF update or Zenodo versioned record), and reported in the manuscript with its reason, timing (before or after inspecting affected outcomes) and impact on every claim. Operational commits that alter no registered gate, measurement, setup or study input (*e.g.* documentation edits, recording the OSF registration URL or wrapper scripts) do not constitute study deviations; they remain visible in public git history and every run record logs the exact commit SHA executed.

## 17. Reporting Plan

The final manuscript and `report.md` will report:

1. Pilot filter survival shares per model, Gate G1 and Gate G2 results (including manual hand-check discrepancies), and pilot checks B-1 to B-9.
2. Primary H1 results per model (paired differences, unadjusted 95% bootstrap intervals, exact two-sided permutation p-values, Holm-adjusted p-values and verdict), together with per-repeat Block 3 means and leave-one-repository-out estimates.
3. Secondary estimates E1 (cost ratios and token-tier breakdowns), E2 (inside-project effect), E3 (position 1 to 12 learning curves), E4 (share of possible gain overall and per preference) and E5 (official SWE-bench pass rates by arm and model).
4. Infrastructure error counts, excluded cells, side-call failure totals (`capture_outcomes` and `persona_failed`), actual spending by provider ledger, and qualitative inspection of learned `user-persona.md` files (confirmation positions, false extractions and failure modes).
5. Explicit disclosure of AI-assisted tooling used in drafting code and protocol documents, in accordance with journal and ACM policies.

## 18. Limitations

1. **Simulated user and fixed preference pool:** Preferences are checked by deterministic rules and corrected at most once per task. Real developers express ambiguous preferences, repeat corrections and occasionally contradict earlier habits.
2. **Clustered Block 3 pairs and statistical power:** Each model provides 12 paired Block 3 tasks nested within three 4-task sequences. Consequently, H1 is powered to detect medium-to-large effects rather than subtle reductions in violation rates, and non-significant results do not establish equivalence.
3. **No contradiction retirement in vivo:** Because the scripted user never reverses a preference, retirement on contradiction is verified by unit tests (`persona-core.test.ts`) rather than observed during the benchmark sequences.
4. **Potential benchmark exposure:** Both frontier coding models may have seen public SWE-bench Verified issues during pre-training. Because all four arms solve the exact same issues under identical models, primary inferences rely on paired arm contrasts rather than absolute pass rates.
5. **Single host and single language:** All runs use Pi on Python repositories; generalisation to other coding hosts or programming languages requires follow-up evaluation.

## 19. Pre-Freeze Checklist (Before OSF Submission)

1. Confirm Kiri container engine and pull the 12 pilot SWE-bench images (`linux/amd64`).
2. Run a 1-task pilot smoke test (`run.py pilot --limit 1 --resume`) to confirm container isolation, API calls and row logging end-to-end.
3. Complete the 24-run pilot (`run.py pilot --resume`) and run `summarise.py pilot` to verify Gate G1 and generate `preferences-frozen.json`.
4. Perform the 20-patch manual hand check against `rules.py` (Gate G2 >= 90%).
5. Run the 24-run mechanics check (`run.py check --resume`) and confirm pilot checks B-1 to B-9.
6. Apply the Section 14 budget fallback rule if triggered, record any amendment in `plan.json`, and fill all `[to be filled]` hashes and dates in Sections 6 and 13 of this document.
7. Export a clean PDF/Markdown bundle with `SHA256SUMS`, submit the OSF Preregistration, and record the OSF registration URL/DOI in `plan.json` before executing `run.py main`.

## 20. References

[1] OSF Preregistration template (v1). Center for Open Science. https://preregr.opens.science/articles/form_OSFprereg_v1.html

[2] *VibeMemBench*, arXiv:2609.23570 (2026).

[3] *MemDev-Bench*, arXiv:2610.27524 (2026).

[4] *REM*, arXiv:2610.27377 (2026).

[5] *CoReMem*, arXiv:2611.17316 (2026).

[6] *Do Personalized Skills Help Coding Agents?*, arXiv:2608.10319 (2026).

[7] *PersonaCodeBench*, arXiv:2611.05739 (2026).

[8] *MultiSessionCollab*, arXiv:2601.02702 (2026).

[9] *TARS*, arXiv:2607.15948 (2026).

[10] *TokenEconomizer*, arXiv:2610.22732 (2026).

[11] S. Holm, "A simple sequentially rejective multiple test procedure," *Scandinavian Journal of Statistics*, vol. 6, no. 2, pp. 65-70, 1979.

[12] C. E. Jimenez *et al.*, "SWE-bench: Can language models resolve real-world GitHub issues?," in *ICLR*, 2024 (Verified split, `princeton-nlp/SWE-bench_Verified`).

[13] *MemPABench*, arXiv:2610.30485 (2026).

[14] *Do Context Files Help Coding Agents?*, DOI: 10.18653/2026.realm-1.5 (2026).
