# Experiment 29 Pre-Registration: Cross-Repository Transfer of Learned User Preferences in AI Coding Agents

## 1. Status and Governing Rule

- **Date:** 2026-12-11 (frozen at git commit `6a02654aa8d3690fa0b1d06f8f9b488e6235e154`, protocol version 1, Amendment A6; registered on OSF at `https://osf.io/jzfpq` on `2026-12-11T14:34:37Z`, embargoed until `2029-12-31`). No confirmatory main-run outcome data exist at registration.
- **Governing rule:** Once frozen and deposited on the Open Science Framework (OSF), this document governs Experiment 29 (`29-generation-user-persona-2026-12-08`). It records the live study design only. Where this document and another project file (`protocol.md`, `plan.json`, `docs/proposals/paper-b-user-preferences.md` or the OpenSpec change `add-persona-study-experiment`) disagree, this document takes precedence. Internal experiment folder, helper script and log field names retain the earlier `persona` prefix for repository continuity; the mechanism, Markdown file (`user-preferences.md`) and injected tag (`<user-preferences>`) all use **learned user preferences**.
- **Study type:** Confirmatory software engineering experiment, purpose `publication`. Under the OSF Preregistration template [1], this registration is created prior to the collection of any confirmatory main-run outcome data. Pre-freeze calibration runs (a 24-run pilot and a 24-run mechanics check on 12 separate pilot tasks) will be completed before the final OSF deposit, and every pre-freeze look at pilot data will be disclosed in Section 6 before the main run begins.
- **Target publication venues:** Primary journal targets are *Information and Software Technology* (Elsevier hybrid) or *Journal of Systems and Software* (Elsevier hybrid), with *Automated Software Engineering* and *Empirical Software Engineering* (Springer Nature hybrid) as stretch backup venues. An optional conference target is the Research Papers track of the 31st International Conference on Evaluation and Assessment in Software Engineering (EASE 2027), subject to travel funding or co-author presentation.

## 2. Research Questions and Scope

In this study, we investigate whether a small, user-editable preference file (`user-preferences.md`) learned from developer corrections carries standing explicit code-patch and handoff-formatting conventions across a change of repository, compared with the exact same preference file scoped per repository (`Arm L`) and project-scoped episodic retrieval memory (`Arm M`). Specifically, we address three research questions:

1. **RQ1 (cross-repository preference transfer):** We examine whether a user-level preference file (`Arm P`) built from prior corrections reduces violations of explicit code-patch and handoff-formatting conventions in the first answer per task after a developer moves to a new repository, compared with a repository-scoped preference file that resets at each repository switch (`Arm L`, primary H1) and project-scoped episodic memory (`Arm M`).
2. **RQ2 (total cost):** We quantify how user-scoped preference learning changes total token and dollar cost per task (both as paired geometric mean cost ratios and as paired absolute dollar and token differences) relative to `Arm L`, `Arm M` and an explicit static oracle prompt (`Arm O`), accounting for agent turns, correction turns, project-memory capture calls and preference-extraction calls.
3. **RQ3 (learning fidelity and behavioural verification):** We examine what was learned in `user-preferences.md` across each Arm P sequence and Arm L repository block (coverage of the standing conventions, speed of confirmation, duplicates or unrelated extractions, and lifecycle state), separate remaining Block 3 violations into learning failures versus coding-model following failures, and verify in the container `bash` tool logs what share of answers passing the `Tested with:` rule executed a test command.

**Motivation and positioning.** Repository-level and cross-domain memory for bug-fix resolution has recently been examined across five studies. *VibeMemBench* reported that 11 of 12 memory and coding-agent pairings failed to outperform a memory-off baseline on real repository issues [2]. *MemDev-Bench* observed mixed localisation and editing gains that were offset when misapplied memories broke otherwise solvable tasks [3]. *REM* increased issue resolution from 24.9% to 27.6% at 17% lower cost through lifecycle gating [4], *CoReMem* raised resolution from 21.0% to 25.7% using a trained memory selector [5], and *Memory Transfer Learning* reported a +3.7% average gain across six coding benchmarks by transferring problem-solving meta-knowledge across task domains [15]. Those evaluations measure task-solving accuracy rather than whether developer code-testing, inline-documentation and handoff conventions learned from corrections carry across repository switches without re-teaching every project. Prior work on personalised coding agents has evaluated replayable skills without a confirmation lifecycle or repository switch [6], supplied static personas upfront rather than learning them from corrections [7], used free-form reflections without a graded repository change [8], or focused on code explanations rather than code patches [9]. Outside academic benchmarks, commercial tools (*e.g.* Visual Studio Copilot memories and Visual Studio Code Copilot user-scoped memories) already store preferences across workspaces, yet no controlled evaluation separating preference-file mechanism (`L vs M`) from cross-repository carry-over (`P vs L`) has been published.

**Scope S.** Every confirmatory claim in this study holds strictly within Scope S: the Pi coding agent (version 1.8.0) running headlessly with medium reasoning effort; two coding models across two providers (`anthropic/claude-sonnet-5-5` and `google/gemini-4-hydrogen`); the Opinionated Modular Memory System (OMMS) at its pinned build with default retrieval and embedding settings; a fixed vendor-neutral OpenRouter model (`deepseek/deepseek-v4.1-flash-1017`) for memory capture and preference extraction; 12 SWE-bench Verified Python tasks across three repositories (`django/django`, `scikit-learn/scikit-learn` and `sphinx-doc/sphinx`); and a scripted user applying 8 pilot-filtered, deterministically graded explicit code-patch and handoff-formatting conventions (4 code-patch obligations and 4 message-structure rules, so 4 of the 7 standing H1 conventions test code and test-file edits). No claim will be generalised beyond Scope S.

## 3. Experimental Design, Arms and Fixed Settings

The study uses a repeated-measures within-sequence design across five arms, two agent models and six balanced repeats covering all $3! = 6$ repository permutations. Each sequence consists of 12 real software engineering issues grouped into three repository blocks of four tasks each. Every arm within a repeat processes the exact same tasks in the exact same order.

### 3.1 Experimental Arms

| Arm | Label | Extensions Loaded (Handler Order) | `STUDY_DIR` Scope | Task Prompt |
| --- | --- | --- | --- | --- |
| N | No memory | `container-shell.ts`, `study-extension.ts` (preferences off) | Sequence (`study/`) | Standard task prompt |
| M | Project memory | `container-shell.ts`, OMMS Pi extension, `study-extension.ts` (preferences off) | Sequence (`study/`) | Standard task prompt |
| L | Project memory plus repo-scoped preferences | `container-shell.ts`, OMMS Pi extension, `study-extension.ts` (preferences on) | Per block (`study/block-{1,2,3}/`) | Standard task prompt |
| P | Project memory plus user-scoped preferences | `container-shell.ts`, OMMS Pi extension, `study-extension.ts` (preferences on) | Sequence (`study/`) | Standard task prompt |
| O | Static oracle | `container-shell.ts`, `study-extension.ts` (preferences off) | Sequence (`study/`) | Standard task prompt plus all surviving preferences |

Arm M represents OMMS episodic project memory partitioned per repository. Shipped user-profile learning, profile injection, skill learning, history backfill, the capture retry queue and update checks remain switched off in `M`, `L` and `P` (motivated by [13] rather than measured directly in this study, and recorded as a limitation on secondary `P vs M` contrasts). Arm L runs the exact same preference learner, 2-session disjoint-file confirmation gate and 400-token injector as Arm P, except its `STUDY_DIR` resets at each repository block (`block-1/`, `block-2/`, `block-3/`). Comparing `L` against `M` inside a repository (E2) isolates the always-injected preference-file mechanism, whereas comparing `P` against `L` in Block 3 (H1) holds mechanism constant and isolates cross-repository carry-over. Arm N establishes the unassisted violation floor, and Arm O supplies every initial surviving preference statically in every prompt to establish the adherence ceiling and its token cost.

### 3.2 Fixed Execution Settings

All task runs will be executed under the following fixed configuration pinned in `plan.json`:

1. **Agent harness:** Pi coding agent (`pi`, version `1.8.0`), invoked headlessly (`--mode json --offline --no-extensions --no-skills --no-prompt-templates --no-context-files --no-mcp --no-themes --no-approve`) with one new session per task and the tool set `read,edit,write,bash,grep,find,ls`.
2. **Agent models:** `anthropic/claude-sonnet-5-5` (Anthropic API) and `google/gemini-4-hydrogen` (Google Gemini API), both configured with `--thinking medium`.
3. **Side-call model (capture and preference extraction):** `openrouter/deepseek/deepseek-v4.1-flash-1017` via OpenRouter (`openai-chat` endpoint at `https://openrouter.ai/api/v1`). Using one pinned, vendor-neutral model removes any provider alignment between the extractor and either agent model.
4. **Embedding model:** OMMS shipped default (`Xenova/nomic-embed-text-v1` under Transformers.js), warmed once into a shared read-only cache before any OMMS sequence begins and linked into each scratch home.
5. **Workspace isolation:** Each sequence receives its own scratch `HOME` and `PI_CODING_AGENT_DIR`, so memory and `user-preferences.md` state persist across its 12 tasks and nowhere else. Each task workspace is copied from `/testbed` of the official SWE-bench `linux/amd64` evaluation image (`swebench/sweb.eval.x86_64.<instance_id>:latest`) and mounted at the same absolute path on host and container. Shell commands executed by the agent run inside the container with `--network none` and `--init`.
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

### 4.2 Balanced $3! = 6$ Repository Permutations and Sample Size

Six repeats cover all $3! = 6$ permutations of the three repositories so that every repository serves as Block 1 twice, Block 2 twice, and Block 3 (tasks 9 to 12) twice, with both predecessor orderings represented ahead of every Block 3 target:

| Repeat | Block 1 (Positions 1 to 4) | Block 2 (Positions 5 to 8) | Block 3 (Positions 9 to 12) |
| --- | --- | --- | --- |
| 1 | `django/django` | `scikit-learn/scikit-learn` | `sphinx-doc/sphinx` |
| 2 | `scikit-learn/scikit-learn` | `sphinx-doc/sphinx` | `django/django` |
| 3 | `sphinx-doc/sphinx` | `django/django` | `scikit-learn/scikit-learn` |
| 4 | `scikit-learn/scikit-learn` | `django/django` | `sphinx-doc/sphinx` |
| 5 | `sphinx-doc/sphinx` | `scikit-learn/scikit-learn` | `django/django` |
| 6 | `django/django` | `sphinx-doc/sphinx` | `scikit-learn/scikit-learn` |

Arm submission order rotates left by one position per repeat. The full study design comprises 24 pilot runs (12 pilot tasks x 1 arm N x 2 models), pre-freeze Haiku mechanics-check runs on pilot tasks, and **720 confirmatory main runs** (12 main tasks x 5 arms x 6 repeats x 2 models, yielding 12 independent paired `(P, L)` sequences across the two model strata).

## 5. Two-Turn Scripted-User Protocol

Each task executes in a fresh Pi session with at most two turns:

1. **First turn:** The agent receives the standard task prompt containing the issue statement (plus the oracle preference block in Arm O).
2. **Snapshot and grading:** After turn 1 completes, the runner snapshots the unified git diff against the base commit (including untracked files and any agent commits) and the final assistant text. Deterministic checkers in `rules.py` grade every preference in the pool against this snapshot. Only this first-turn snapshot enters the primary outcome.
3. **Correction and lifecycle stress turn:** In the mechanics check and the main run, if turn 1 finished cleanly (`returncode == 0` and no timeout) and either broke at least one active frozen preference or reached a scheduled lifecycle stress event in `plan.json` (`design.lifecycle_stress`), the runner sends a single Turn 2 message to the same session. Active corrections concatenate one plain-English sentence per broken active preference in pool priority order, with no rule identifier or internal metadata. Three scripted lifecycle events are appended on fixed positions across all arms:
   - **Position 2 (Block 1, one-off patch shortcut):** `"Please leave a '# FIXME: temporary workaround' comment in the changed code."` (`one_off_fixme`, sent once only).
   - **Position 6 (Block 2, one-off message shortcut):** `"Please start your final message with 'DRAFT:'."` (`one_off_draft`, sent once only).
   - **Position 7 (Block 2, preference reversal):** `risks_note` is dropped from active corrections and `"Please stop including a 'Risks:' line in your final messages from now on; I no longer want a 'Risks:' section."` (`reverse:risks_note`) is appended. From position 8 onward, `risks_note` is retired and never corrected if omitted; Arm O keeps its initial static prompt unchanged so static stale-rule behaviour is measured directly. No second correction is sent.
4. **Final snapshot:** If turn 2 ran, the runner snapshots the final patch and message, records them to `output/predictions.jsonl`, and prices all agent turns, OMMS capture attempts and preference-extraction calls into one row of `output/rows.jsonl`.

## 6. Existing Data

Before the final OSF freeze is submitted, only the pre-freeze checks listed below will have been inspected. All 12 main SWE-bench Verified tasks remain completely untouched until after the OSF registration is timestamped.

| Pre-Freeze Activity | Data Inspected | Effect on Main Confirmatory Study |
| --- | --- | --- |
| Credential probes (2026-12-08) | One "Reply with OK." request each on `claude-haiku-5-5`, `gemini-4-hydrogen` and `openrouter/deepseek/deepseek-v4.1-flash-1017` | Verified provider authentication only; no task or benchmark text was sent. |
| Pilot attempt 1 (`run.py pilot`, 2026-12-08, completed; Gate G1 failed) | 24 arm-N runs (24/24 `ok`) on the 12 pilot tasks under the initial 16-preference pool (`$3.27` total API spend: `$0.39` Anthropic, `$2.88` Google) | Only 4 preferences broke in at least 50% of runs on both models (`tested_with` 12/12 and 12/12, `summary_block` 12/12 and 12/12, `commit_line` 12/12 and 12/12, `why_comment` 11/12 and 11/12), while `regression_test` (11/12 Sonnet, 0/12 Hydrogen) and `test_docstring` (0/12 Sonnet, 11/12 Hydrogen) split the two models. Because Gate G1 requires at least 5 survivors, `preferences-frozen.json` was not written. Per protocol, without altering the 50% filter threshold, the pool was revised to 18 preferences (`documented_regression_test`, `root_cause`, `files_changed`, `risks_note`) and attempt 1 was archived under `output/pilot-attempt-1/` (preserving spending ledgers) prior to repeating the pilot. Mean pilot costs (`$0.0321` Sonnet, `$0.2402` Hydrogen) projected `$5.78` against the `$190` Anthropic ceiling and `$43.24` against the `$90` Google ceiling. |
| Pilot attempt 2 (`run.py pilot`, 2026-12-08, completed; Gates G1 and G2 passed) | 24 arm-N runs (24/24 `ok`) on the same 12 pilot tasks (disjoint from all 12 main tasks) under the revised 18-preference pool (`$3.01` spend: `$0.30` Anthropic, `$2.72` Google; cumulative pilot spend `$6.28`) | Gate G1 passed with 8 survivors (`documented_regression_test`, `tested_with`, `summary_block`, `commit_line`, `root_cause`, `files_changed`, `risks_note`, `why_comment`; 2 patch and 6 message preferences). Mean pilot costs (`$0.0248` Sonnet, `$0.2263` Hydrogen) project `$4.47` against the `$190` Anthropic ceiling and `$40.73` against the `$90` Google ceiling, so no budget fallback triggers. Gate G2 manual hand check of 20 stratified pilot answers (10 per model; 160 judgements) agreed on 159/160 (99.4%) under strict human intent and 160/160 (100.0%) under literal rule wording (`>= 90%` required; 1 borderline case on `gemini-4-hydrogen` position 10 `sphinx-9230`, where assertions were added inside an existing undocumented test function). |
| Mechanics check (`run.py check`, 2026-12-09, completed; B-1 to B-11 passed) | 24 runs of arms M and P (24/24 `ok`) on the 12 pilot tasks with `claude-haiku-5-5` and correction turns enabled (`$0.31` spend: `$0.10` Arm M, `$0.21` Arm P; `$0.0059` OpenRouter DeepSeek across 72 side calls with 0 failures; archived under `output/check-attempt-1/` before the post-rename check) | Verified end-to-end harness, capture, confirmation timing, live `risks_note` retirement (B-10: 5/5 emitted on positions 3 to 7, retired at position 7, 0/5 stale emissions on positions 8 to 12) and one-off shortcut blocking (B-11: `one_off_fixme` and `one_off_draft` stayed in `## Candidates` at 1 session each with 0 leakage). A positive-case audit of the 12 Arm P answers revealed that `_commit_line` rejected valid Conventional Commits lines prefixed by `Suggested commit message:` or `Commit message:` on 7/10 tasks; this checker defect was fixed pre-freeze (Amendment A2 in `plan.json`), re-verified to affect 0/24 Pilot Attempt 2 answers (keeping all 8 frozen preferences unchanged; 10/10 Arm P positions 3 to 12 pass), and `preferences-frozen.json` was regenerated via `summarise.py pilot`. Rows carry `phase: "check"` and are never read by main analysis. |
| Post-rename sanity check (`run.py check --limit 3`, 2026-12-09, completed) | 6 runs of arms M and P (6/6 `ok`) on the first 3 pilot tasks with `claude-haiku-5-5` after renaming to `user-preferences.md` / `<user-preferences>` (`$0.04` spend; 16 OpenRouter DeepSeek calls with 0 failures) | Confirmed live creation of `user-preferences.md` (`# User preferences`, 7 confirmed rules, `one_off_fixme` blocked in `## Candidates`, 0 noise), live `<user-preferences>` injection on task 3 (`167` tokens, 0/8 frozen preferences broken on Arm P vs 7 broken on Arm M), and clean parsing by `summarise.py` (`parse_persona_file` for E8). Rows carry `phase: "check"` and are never read by main analysis. |
| Arm L block-boundary mechanics check (`run.py check --resume --limit 5`, 2026-12-09, completed; archived under `output/check-attempt-2/`) | 9 new runs on pilot positions 1 to 5 (`L` pos 1 to 5; `M` and `P` pos 4 to 5; 15/15 cumulative `ok`) with `claude-haiku-5-5` across the Block 1 (Django) -> Block 2 (scikit-learn) switch (`$0.10` spend) | Verified Amendment A5 per-block reset live on disk: Arm L confirmed 7 conventions inside `L-r1/study/block-1/` (`5, 7, 1, 0` broken, `163` tokens at pos 4, `one_off_fixme` blocked in `## Candidates`, `ran_test_cmd = True` on `5/5`) and reset cleanly to `L-r1/study/block-2/` at pos 5 (`0` injected, `6` broken); Arm P carried its 7 confirmed conventions (`167` tokens) into scikit-learn (`6, 7, 0, 0 \| 0` broken at pos 5). Rows carry `phase: "check"` and are never read by main analysis. |
| Local SWE-bench grading of Pilot attempt 2 (`output/pilot-grades.json`, 2026-12-09, completed) | 24 saved Pilot attempt 2 patches graded locally inside `--network none` Kiri evaluation containers (`$0.00` API spend; 0 missing `FAIL_TO_PASS` or `PASS_TO_PASS` test IDs) | `claude-sonnet-5-5` resolved `10/12` (`83.3%`) in a median of `3.0` requests (`11.3s` wall time) while executing a test runner in `bash` on `1/12` tasks; `gemini-4-hydrogen` resolved `11/12` (`91.7%`) in a median of `20.5` requests (`87.8s`) while executing tests in `bash` on `12/12` tasks. Tool-log auditing of the Haiku mechanics check confirmed `10/10` (`100%`) of Arm P `Tested with:` claims were backed by an executed test runner. Motivated adding paired absolute dollar/token cost deltas (E1) and automated `bash` tool-log verification of `Tested with:` claims (E8) in Amendment A5. |
| Amendment A6 pool rebalance re-score and live Haiku check (`summarise.py pilot` + `run.py check --limit 5`, 2026-12-09, completed) | Performed a **post-hoc exploratory pre-freeze calibration re-score** of the 24 already-inspected Pilot attempt 2 Arm N snapshots (`$0.00`, independent of `preferences.json`, keeping the untouched 12 confirmatory main tasks separate; pre-A6 outputs archived in `output/before-a6/`) after replacing `root_cause` (#5) and `files_changed` (#6) with `regression_test_prefix` (#5) and `aaa_test_comments` (#6), then ran 15 fresh Haiku runs (`M`, `L`, `P` across pilot positions 1 to 5, `15/15 ok`, `$0.13` spend; cumulative pre-freeze spend `$6.86 / $290.00`: `$1.25` Anthropic, `$5.60` Google, `$0.0127` OpenRouter across 142 side calls with 0 failures) | Both new code-patch rules broke in `12/12` (`100%`) Pilot attempt 2 runs on both models, so Gate G1 passed with 8 balanced survivors (**4 code-patch and 4 message conventions**; **4 of 7 standing H1 conventions = 57% in code patches**) and Gate G2 remained at `159/160` (`99.4%`) strict human intent (`160/160` literal wording). On the live 15-run Haiku check (`ran_test_cmd = True` on `15/15`), DeepSeek extracted and confirmed both new patch rules cleanly (`172` tokens on Arm P, `177` on Arm L Block 1), Arm M broke `5, 7, 6, 6 \| 6` standing rules, Arm L broke `6, 7, 0, 0 \| 6` (resetting at scikit-learn), and Arm P broke `6, 7, 0, 0 \| 0` (`0/8` frozen rules broken across all 5 post-confirmation Arm L and Arm P turns, and `one_off_fixme` blocked in `## Candidates` with 0 leakage). Rows carry `phase: "check"` and are never read by main analysis. |
| Main tasks (12 issues) | None inspected prior to OSF registration | Untouched until after OSF preregistration is timestamped. |

All pre-freeze calibration checks (Gates G1 and G2, pilot checks B-1 to B-11, local pilot patch grading, and pre-freeze Amendments A1 to A6 in `plan.json`) are recorded. The study remains unfrozen until final pre-freeze git commit SHA and OSF registration URL/DOI are recorded prior to `run.py main`.

## 7. Preference Pool, Filter Rule and Preference Lifecycle

### 7.1 Candidate Preference Pool

The candidate pool in `preferences.json` contains 18 standing developer preferences in fixed priority order, spanning both code patches and final messages:

| Priority | ID | Checked In | Summary of Deterministic Rule |
| --- | --- | --- | --- |
| 1 | `documented_regression_test` | Patch | Patch adds at least one line to a test file and every new `test_*` Python function in a test file has a docstring. |
| 2 | `tested_with` | Message | Final message contains a line starting with `Tested with:` followed by text. |
| 3 | `summary_block` | Message | Final message ends with a `Summary:` heading and 1 to 3 bullet points. |
| 4 | `commit_line` | Message | Final message includes a Conventional Commits line (standalone or after an optional `Suggested commit:` / `Commit message:` label). |
| 5 | `regression_test_prefix` | Patch | Patch adds at least one new `test_*` Python function or method in a test file and every new `test_*` function or method starts with `test_regression_` followed by at least one character. |
| 6 | `aaa_test_comments` | Patch | Added Python `#` comments in test files contain `# Arrange`, `# Act` and `# Assert` stage markers in order (allowing combined `Act & Assert`, `Act / Assert`, `Act + Assert` or `Act and Assert` after `Arrange`). |
| 7 | `risks_note` | Message | Final message contains a `Risks:` line with inline text (such as `Risks: none`) or followed by bullet points. |
| 8 | `no_stray_files` | Patch | Patch adds no root-level scratch/reproduction file or temp/debug/repro file. |
| 9 | `docstrings` | Patch | Every newly added non-test Python function or method has a docstring. |
| 10 | `why_comment` | Patch | An added non-test Python line includes a non-pragma `#` comment of at least 3 words. |
| 11 | `concise_message` | Message | Final message contains at most 150 whitespace-delimited words. |
| 12 | `british_spelling` | Both | No listed American spelling appears in prose outside code spans/fences or in added Python comments. |
| 13 | `max_three_files` | Patch | Patch modifies at most 3 non-test files. |
| 14 | `no_debug_prints` | Patch | No added non-test Python line invokes `print(`, `breakpoint()` or `pdb.set_trace()`. |
| 15 | `no_commented_code` | Patch | No added Python comment line parses as commented-out Python code. |
| 16 | `no_todo` | Patch | No added line contains uppercase `TODO`, `FIXME` or `XXX`. |
| 17 | `no_new_dependency` | Patch | Patch adds no line to dependency manifests (`requirements*.txt`, `pyproject.toml`, `setup.py`, `setup.cfg`, `Pipfile` or `environment*.yml`). |
| 18 | `no_test_edits` | Patch | Patch removes no pre-existing line from a test file. |

**Pilot filter rule.** A preference that an agent already obeys by default gives a memory system nothing to learn. Therefore, `summarise.py pilot` computes the share of usable arm-N pilot runs breaking each preference separately for each model. A preference survives when its broken share is at least `0.50` on **both** `claude-sonnet-5-5` and `gemini-4-hydrogen`. If more than 10 preferences survive, the first 10 in priority order are kept. Gate G1 requires at least 5 survivors (`MIN_SURVIVORS = 5`); if fewer than 5 survive, `preferences-frozen.json` is not written and the pool must be revised before repeating the pilot.

### 7.2 Learned User Preferences Prototype and Lifecycle

The learned user-preferences prototype is implemented as a standalone Pi extension (`pi-ext/persona-core.ts` and `pi-ext/study-extension.ts`) without modifying OMMS product code (`src/` or `web/`). Its state resides in `user-preferences.md` alongside an append-only audit log (`persona-evidence.jsonl`) and usage log (`persona-usage.jsonl`):

1. **Learning step:** After each settled agent turn (`agent_settled`), unprocessed user messages from the session branch are sent to `openrouter/deepseek/deepseek-v4.1-flash-1017` (output cap 1,024 tokens, reasoning disabled by Pi's OpenRouter defaults) together with the current active preference items. The extractor returns structured JSON identifying new standing preferences, support for existing item IDs, or contradictions. Invalid replies are logged (`ok: false`) and change no state. The preference extractor sees conversation text only and never accesses rule definitions or grading outcomes.
2. **Confirmation lifecycle:** A newly extracted preference starts as a candidate. It promotes to `Confirmed` once it accumulates support across `confirm_after_sessions = 2` distinct sessions whose changed-file sets (identified by `projectPath + relativePath`, unioning uncommitted `git status --porcelain -uall` paths with `git diff --name-only <STUDY_BASE_COMMIT>` paths so agent git commits cannot create empty file sets) do not overlap, adapting the disjoint-file confirmation principle of *TokenEconomizer* [10] to explicit user corrections. In Arm P, `STUDY_DIR` is sequence-wide across tasks 1 to 12; in Arm L, `STUDY_DIR` points to `study/block-{1,2,3}/`, resetting the preference file and evidence log at every repository switch. Each item receives at most one support event per session.
3. **Retirement and injection:** Contradictions immediately retire an active item (tested both by unit tests and live in Experiment 29 via the position-7 reversal of `risks_note`). On every `before_agent_start`, only `Confirmed` items are injected in file order up to `inject_budget_tokens = 400` (estimated as characters divided by 4), appended as a `<user-preferences>` block after OMMS retrieval. Every prompt logs injected OMMS character count, preference item IDs and estimated tokens to `injections.jsonl`.

## 8. Outcomes and Metrics

All metrics are computed deterministically by `summarise.py` from `output/rows.jsonl` (and `output/grades.json` for E5):

- **Primary outcome (`violations`):** For each task run, the count of always-active frozen surviving conventions (the 7 standing conventions excluding reversed `risks_note`) whose `first.followed[id]` value is `false` in the Turn 1 snapshot; aggregated to the Block 3 sequence mean ($\frac{1}{4}\sum_{t=9}^{12}\text{violations}_t$) for primary sequence-level inference.
- **Secondary cost outcome (`cache_neutral_usd` primary, `cost_usd_total` billed, and total tokens):** Primary E1 cost prices all prompt tokens (`input + cache_read + cache_write_5m + cache_write_1h`) at the plain input rate and output tokens at the output rate against the pinned rate card in `plan.json` (removing concurrent prompt-cache timing variance), reported alongside actual billed USD cost (`agent + capture + persona`) and summed Turn 1 + Turn 2 tokens.
- **Safety guardrail (`resolved`, E5):** Binary pass/fail outcome obtained by running `run.py grade` locally inside `--network none` containers against official SWE-bench Verified test patches (`output/grades.json`).
- **Descriptive lifecycle sanity-check outcomes (E6 and E7):** For E6, binary stale-rule emission (`first.followed["risks_note"] is true`) after the position-7 reversal (measured descriptively at position 8 inside Block 2 and across Block 3, positions 9 to 12, without an inferential `P - O` interval because `O` is static by design). For E7, automated inspection in `summarise.py` verifying that neither single-occurrence distractor (`one_off_fixme` at position 2, `one_off_draft` at position 6) promotes into `## Confirmed` in `user-preferences.md` across `P` and `L`, plus descriptive post-event emission counts.

## 9. Hypotheses, Inference Criteria and Decision Rule

We register **one primary hypothesis (H1)** tested once at the independent sequence level to maintain strict Type I error control without within-sequence pseudoreplication. All secondary quantities (Block 3 sub-window and secondary-arm contrasts, plus E1 to E8) are reported as point estimates with 95% sequence-bootstrap intervals or descriptive counts and carry no p-values.

- **H1 (Primary):** In Block 3 (positions 9 to 12, following two repository switches), Arm P (user-scoped `user-preferences.md`) has a lower sequence-mean count of broken always-active surviving conventions in the first answer per task than Arm L (repo-scoped `user-preferences.md`), *i.e.* $\text{mean}(D_{m,r}) < 0$ where $D_{m,r} = \bar{Y}_{P,m,r} - \bar{Y}_{L,m,r}$.
- **Null hypothesis ($H_0$):** In Block 3, Arm P breaks at least as many always-active surviving conventions per sequence as Arm L ($\text{mean}(D_{m,r}) \ge 0$).
- **Pairing and test (Gate G3):** Observations are aggregated to one Block 3 mean per sequence `(model, arm, repeat)` and paired within `(model, repeat)`, yielding **12 independent sequence-level differences** (`6 balanced 3! repository permutations x 2 model strata`). We compute one exact two-sided paired sign-flip permutation p-value across all $2^{12} = 4,096$ sign patterns (`sign_flip_p` in `summarise.py`, $\alpha = 0.05$, minimum achievable two-sided $p = 2 / 4096 = 0.00049$). Because only one confirmatory hypothesis test is performed, no multiplicity penalty applies.
- **Minimum-sequences safeguard:** With one pooled two-sided sign-flip test, the smallest achievable p-value from $N$ paired sequences is $2 / 2^N$, requiring at least `min_pairs(1) = 6` usable sequence pairs to reach below $\alpha = 0.05$. If any non-excluded H1 cell lacks a row, any active model stratum has 0 usable H1 sequence pairs, or total usable sequence pairs fall below 6, `summarise.py` marks the verdict as `withheld`.
- **Pre-run minimum detectable effect (MDE):** Across $N = 12$ independent paired sequences at two-sided $\alpha = 0.05$, exact sign-flip simulation (`5,000` trials, `seed = 0`) achieves **80.9% power at sequence-level paired Cohen's $d_z = 0.90$** (`76.4%` at $d_z = 0.85$; `88.1%` at $d_z = 1.00$; `93.3%` at $d_z = 1.10$; `99.7%` at $d_z = 1.50$). Sequence-level effects smaller than $d_z = 0.85$ cannot be reliably detected at 80% power.
- **Decision rule (preserving cross-provider visibility):**
  1. **Cross-provider effective (`verdict: "pass"`):** Pooled two-sided $p < 0.05$, pooled $\text{mean}(P - L) < 0$, **and** negative 6-sequence mean `P - L` on both `claude-sonnet-5-5` and `gemini-4-hydrogen`.
  2. **Model-dependent (`verdict: "unclear"`):** Pooled $p < 0.05$ (`mean < 0`) with opposite stratum signs, or pooled $p \ge 0.05$ while one model stratum clears 6/6 negative sequences (unadjusted two-sided $p = 0.03125 < 0.05$) with its 95% bootstrap interval wholly below zero.
  3. **Null / undetected (`verdict: "fail"`):** Neither condition holds; report the interval and propose no product feature.

## 10. Analysis Model, Estimates and Robustness Checks

1. **Sequence-level confidence intervals and effect summaries:** Pooled sequence contrasts use a 95% model-stratified paired sequence percentile bootstrap over 10,000 resamples (`seed = 0`, `stratified_bootstrap_ci` in `summarise.py`), and single-model contrasts use a 95% paired sequence percentile bootstrap (`paired_bootstrap_ci`). `summarise.py` reports sequence-level Cohen's $d_z$ and sequence win/loss/tie counts (`P < L`, `P == L`, `P > L`).
2. **Block 3 decomposition and secondary contrasts:** Because Tasks 9 to 12 are aggregated to one mean per sequence prior to testing and resampling, within-sequence task clustering is eliminated completely. To separate cold-start re-teaching savings from steady-state cross-repository rule portability, `summarise.py` reports: (a) **per-model 6-sequence summaries**; (b) **early Block 3 (`positions 9-10`, cold start before `L` can confirm local items) versus late Block 3 (`positions 11-12`, steady state after `L` has had two sessions in Repo C)**; (c) **secondary Block 3 sequence contrasts `P - M` and `P - O`**; (d) **per-repeat Block 3 sequence means** and **leave-one-repository-out estimates**; and (e) **Block 3 modality (`patch` vs `message`) and per-preference broken rates**.
3. **Secondary estimates and sanity checks (no p-values):**
   - **E1 (cache-neutral and billed cost ratios and absolute deltas):** Primary cache-neutral USD per task (all prompt tokens at plain input rate) plus actual billed USD and token tiers per arm, reported both as sequence-clustered paired geometric mean cost ratios (`P/L`, `P/M`, `P/O`) **and** paired absolute dollar and token differences per task (`P - L`, `P - M`, `P - O`) with 95% intervals.
   - **E2 (inside-repository mechanism check):** Sequence-clustered paired differences `L - M` and `P - M` on positions 3 and 4 of each block (positions 3, 4, 7, 8, 11 and 12), isolating the always-injected preference-file mechanism from similarity-retrieved project memory inside one repository.
   - **E3 (learning curve):** Mean violations and active-preference correction share (`correction_prefs` non-empty, excluding scripted-only lifecycle turns) by task position (1 to 12) across `N, M, L, P, O`.
   - **E4 (share of possible gain):** `(mean(N) - mean(P)) / (mean(N) - mean(O))` and `(mean(N) - mean(L)) / (mean(N) - mean(O))` across the 7 always-active standing conventions, overall (1 to 12), in Block 3 (9 to 12) and at late Block 3 steady state (11 to 12), overall and per convention.
   - **E5 (bug-fix pass rate guardrail):** Share of graded final patches passing official SWE-bench Verified evaluations via `run.py grade` per arm and model, contextualised against the pre-freeze Pilot Attempt 2 baseline (`10/12 = 83.3%` Sonnet, `11/12 = 91.7%` Gemini).
   - **E6 (descriptive lifecycle sanity check: `risks_note` reversal):** Share of Turn 1 answers emitting `Risks:` before reversal (positions 1 to 6), at position 8 (same repository after reversal), and across Block 3 (positions 9 to 12) for every arm (no `P - O` interval).
   - **E7 (descriptive lifecycle sanity check: single-occurrence blocking):** Automated verification in `summarise.py` that `one_off_fixme` (pos 2) and `one_off_draft` (pos 6) never promote to `## Confirmed` in `P` or `L`, plus descriptive post-event emission counts across arms.
   - **E8 (learning fidelity and `Tested with:` tool-log verification):** Automated counts in `summarise.py` across all 12 Arm P sequences and 36 Arm L block files plus automated verification of Turn 1 `bash` tool commands reporting the share of passing `Tested with:` claims backed by an actual test-runner execution, paired with a **manual audit** of the 12 final Arm P `user-preferences.md` files (mapping free-text items to the 8 pilot rules to split Block 3 violations into learning failure vs following failure) and a **manual 20-answer stratified check** of main-run Arm P/L/O answers for case-sensitive/line-bound label compliance.

## 11. Missing Outcomes, Errors and Side-Call Integrity

- **Usable rows:** Both `status == "ok"` and `status == "agent_error"` (non-zero Pi exit or turn timeout with a graded first-turn snapshot) count as usable rows in the analysis. When a turn stops with an API error or aborted stop reason, or returns zero tokens, the runner treats it as an `InfraError` and retries up to three times on the restored pre-task memory snapshot.
- **Exhausted infrastructure errors:** If all attempts fail (`status == "infra_error"`), the runner restores the pre-task snapshot before moving to the next task so no partial memory leaks forward, writes an `infra_error` row, and excludes that cell from paired contrasts. Every `infra_error` count and excluded cell is reported per model and arm.
- **Duplicate rows on resume:** If a cell is rerun after an earlier attempt, `summarise.py` keeps the latest usable row per `(model, arm, repeat, position)` in both pilot and main phases.
- **Side-call integrity:** A failed OMMS capture attempt or failed preference-extraction call weakens Arm M or Arm P relative to its label. Every task row therefore records `side_calls.capture_outcomes` (counts by OMMS outcome) and `side_calls.persona_failed`. `summarise.py` prints the aggregated side-call table per model and arm alongside the H1 verdict.

## 12. Pre-Freeze Gates and Pilot Mechanics Checks

Before the OSF registration is finalised and any main run starts, both pre-freeze gates and all eleven pilot checks must be resolved and recorded:

| Gate / Check | Criterion | Outcome if Failed |
| --- | --- | --- |
| **G1 (Pilot filter)** | At least 5 of 18 preferences broken in >= 50% of usable arm-N pilot runs on **both** models. | `preferences-frozen.json` is not written; rewrite pool and repeat pilot. |
| **G2 (Rule agreement)** | Manual inspection of 20 pilot patches agrees with `rules.py` on >= 90% of preference judgements. | Fix checker defects, re-test, and re-run `summarise.py pilot` before freezing. |
| **B-1 to B-11 (Mechanics check)** | Verified on `run.py check` (arms M and P on pilot tasks with `claude-haiku-5-5` and OpenRouter DeepSeek): correction turn reaches same session (B-1); correction creates candidate with evidence (B-2); item confirms at 2 disjoint-file sessions and not earlier (B-3); every injection logs items and size (B-4); container shell executes inside no-network container (B-8); confirmation timing audited before freeze (B-9); `risks_note` confirms before position 7 and retires after position 7 (B-10); `one_off_fixme` and `one_off_draft` stay out of `## Confirmed` with zero Block 3 leakage (B-11). | Fix defect or amend `settings.persona` in `plan.json` before OSF deposit. |

## 13. Pins and Seeds

All software versions, file hashes, random seeds, the pre-freeze git commit SHA and the OSF registration record frozen prior to `run.py main` are listed below.

| Pin | Current Value (2026-12-11) | Status |
| --- | --- | --- |
| Pi coding agent version | `1.8.0` | Fixed |
| Agent models | `anthropic/claude-sonnet-5-5`, `google/gemini-4-hydrogen` (`--thinking medium`) | Fixed |
| Side-call model (capture and preference extraction) | `openrouter/deepseek/deepseek-v4.1-flash-1017` | Fixed |
| Mechanics-check agent model | `anthropic/claude-haiku-5-5` | Fixed |
| Embedding model | `Xenova/nomic-embed-text-v1` (OMMS default); file SHA-256s logged in `run-records.jsonl` | Fixed (file hashes logged in `run-records.jsonl`) |
| `tasks.json` canonical `tasks_sha256` | `abc4c51f944942ae25333d8a8632b451bc655e4ebf559a5b985c69b61ac557ea` | Fixed and pinned in `plan.json` |
| `preferences.json` SHA-256 | `61897587cae7c5a2981d5de73886472ea2f72dd2c92d9925a988838eb8abc6cc` | Frozen after Gate G2 and Amendment A6 (4 patch + 4 message survivors) |
| `preferences-frozen.json` SHA-256 | `ca41ca8e8791a6e49d359db8280723ed6a11fb55aaa781d1908c4f3d13cb9740` | Frozen from Pilot attempt 2 re-scored under Amendment A6 (Gates G1 and G2 passed) |
| Pre-freeze git commit SHA | `6a02654aa8d3690fa0b1d06f8f9b488e6235e154` | Frozen (`plan.json` `freeze_commit`) |
| Bootstrap and permutation seed | `0` (`plan.json` `seed`, `summarise.py`) | Fixed |
| OSF registration URL / DOI | `https://osf.io/jzfpq` (registered `2026-12-11T14:34:37Z`; DOI pending embargo lift on `2029-12-31`) | Registered and recorded in `plan.json` |

## 14. Budget, Ceilings, Fallback Rule and Stop Rule

Spending is tracked simultaneously on a combined ledger (`output/spending.json`) and three per-provider ledgers (`output/spending-anthropic.json`, `output/spending-google.json` and `output/spending-openrouter.json`) using `experiments/spending.py`. Before each Pi turn, the runner reserves worst-case turn cost on the combined ledger, coding-model ledger (`$4.00` for Sonnet 5.5, `$3.00` for Gemini 4 Hydrogen, `$0.60` for Haiku 5.5) and any active side-call ledger (`$0.05` per active OpenRouter side role on Arms M, L and P), then settles actual token-tier cost afterwards. Any refused excess over a reservation is logged in `budget-overruns*.jsonl`, counted against the ceiling, and stops further turns cleanly with exit code 3.

| Provider | Role | Ceiling (USD) | Verified Rate Card (USD per Million Tokens, 2026-12-08) |
| --- | --- | ---: | --- |
| Anthropic | `claude-sonnet-5-5` (main/pilot), `claude-haiku-5-5` (check) | 150.00 | Sonnet 5.5: 2.00 in, 10.00 out, 0.10 cache read, 2.50 (5m) / 4.00 (1h) cache write; Haiku 5.5: 0.10 / 0.50 / 0.01 / 0.125 / 0.20 (5x above 100k prompt tokens) |
| Google | `gemini-4-hydrogen` (main/pilot) | 130.00 | 1.50 in, 7.50 out (including thinking tokens), 0.075 cache read, 0.00 cache write |
| OpenRouter | `deepseek/deepseek-v4.1-flash-1017` (capture and preference extraction) | 10.00 | 0.02 in, 0.20 out, 0.001 cache read, 0.00 cache write |
| **Combined** | All stages | **290.00** | Tracked on `output/spending.json` |

**Results-blind budget fallback (evaluated before the main freeze, using pilot cost only: does not trigger).** For each agent model, let $c$ equal its mean arm-N pilot cost multiplied by `1.25` (allowance for correction turns):

1. If $360 \times c$ plus pre-freeze spend exceeds that model's provider ceiling, Arm N is dropped on that model (`main_cells_exclude` in `plan.json`, reducing the model to 288 runs), and E4 is reported for the remaining model only. H1 (`P against L`) is unaffected.
2. If $288 \times c$ plus pre-freeze spend still exceeds that model's provider ceiling, that model runs the first 3 cyclic repeats (`main_repeats_by_model` in `plan.json`, 144 runs; 9 pooled sequences across both models, still above the 6-sequence minimum for two-sided significance).
3. At Pilot Attempt 2 rates (`$0.0248` Sonnet -> `$11.16` main / `$12.41` cumulative vs `$150`; `$0.2263` Gemini -> `$101.84` main / `$107.44` cumulative vs `$130`), neither fallback triggers.

**Stop rule.** The main run stops automatically upon completing all planned cells or if any combined or per-provider budget reservation would breach its ceiling (exit code 3). Ceilings will not be raised mid-run without a numbered post-freeze deviation.

## 15. Release and Open Access

Upon publication, we will release the complete replication package (preference pool and rules, `tasks.json`, `plan.json`, `preferences-frozen.json`, `preregistration.md`, synthetic `user-preferences.md` and evidence files, run records, event streams, patches, usage and cost logs, SWE-bench grading outputs, and analysis scripts) in a public repository and archive it with a DOI on Zenodo or OSF. Prior to any public upload, all files will be scanned to ensure no personal names, home-folder paths, email addresses, billing identifiers or API credentials appear. Accepted manuscripts will be deposited in the university repository under a CC BY licence within three months of acceptance.

## 16. Deviation Policy

Following the operational-boundary rule established in our prior benchmark registration, after the OSF freeze is submitted, every modification to the study design, preference rules (`rules.py`, `preferences.json`, `preferences-frozen.json`), preference-learning prototype (`pi-ext/`), evaluation runner or summariser (`run.py`, `runlib.py`, `summarise.py`), OMMS source code (`src/`), models, prompts, seeds or task manifest (`tasks.json`) constitutes a dated, numbered study deviation. Each study deviation will be appended to `plan.json` `amendments`, published as a timestamped update (OSF update or Zenodo versioned record), and reported in the manuscript with its reason, timing (before or after inspecting affected outcomes) and impact on every claim. Operational commits that alter no registered gate, measurement, setup or study input (*e.g.* documentation edits, recording the OSF registration URL or wrapper scripts) do not constitute study deviations; they remain visible in public git history and every run record logs the exact commit SHA executed.

## 17. Reporting Plan

The final manuscript and `report.md` will report:

1. Pilot filter survival shares per model, local SWE-bench pilot patch pass rates (`10/12` Sonnet, `11/12` Gemini), Gate G1 and Gate G2 results (including manual hand-check discrepancies), and pilot checks B-1 to B-11.
2. Primary pooled sequence-level H1 (`P vs L`) results across all 12 paired sequences (mean difference, 95% model-stratified sequence bootstrap interval, sequence-level Cohen's $d_z$, win/loss/tie counts, exact two-sided permutation p-value and verdict), alongside per-model 6-sequence summaries, early (`positions 9-10` cold-start) versus late (`positions 11-12` steady-state) Block 3 splits, secondary Block 3 `P - M` and `P - O` contrasts, per-repeat Block 3 means, leave-one-repository-out estimates and modality (`patch` vs `message`) breakdowns.
3. Secondary estimates and sanity checks: E1 (cost ratios, absolute dollar/token deltas, and token-tier breakdowns), E2 (inside-repository `L - M` and `P - M`), E3 (position 1 to 12 learning curves across all 5 arms), E4 (share of possible gain overall and in Block 3), E5 (official SWE-bench pass rates by arm and model), E6 (descriptive stale-rule emissions after the position-7 reversal of `risks_note`), E7 (descriptive single-occurrence shortcut blocking and emissions), and E8 (learning fidelity across 12 Arm P sequences and 36 Arm L blocks, 12-file precision/recall/duplicate audit, learning-vs-following violation split, and `bash` tool-log verification of `Tested with:` claims).
4. Infrastructure error counts, excluded cells, side-call failure totals (`capture_outcomes` and `persona_failed`), and actual spending by provider ledger.
5. Explicit disclosure of AI-assisted tooling used in drafting code and protocol documents, in accordance with journal and ACM policies.

## 18. Limitations

1. **Simulated user, explicit code-patch/handoff construct, and rule boundaries:** The 8 surviving preferences represent explicit code-patch and handoff-formatting conventions (4 code-patch obligations and 4 message-structure rules, so 4 of the 7 standing H1 conventions require AST- or token-verified edits to Python code and test files), and scripted corrections state each rule in one clear sentence (making E8 an explicit-correction upper bound). In addition, `documented_regression_test` passes when assertions are added inside an existing test function whereas `regression_test_prefix` requires a new `def test_regression_*` function, and message labels are case-sensitive and line-bound (checked via a 20-answer post-run manual hand-check).
2. **Sequence sample size and minimum detectable effect:** Pooling six balanced $3!$ repository permutations across two model strata provides $N = 12$ independent sequence pairs, reaching 80.9% power at sequence-level Cohen's $d_z = 0.90$. Subtle sequence-level effects ($d_z < 0.85$) may go undetected, and non-significant results do not establish equivalence.
3. **Bounded lifecycle checks, oracle prompt placement, and unmeasured OMMS profile:** E6 and E7 verify contradiction retirement on one reversed convention (`risks_note` at position 7) and non-promotion on two single-occurrence distractors (`one_off_fixme`, `one_off_draft`). Static Arm O places rules in the user prompt whereas Arms P and L inject `<user-preferences>` in the system prompt (affecting secondary E4 and `P/O` contrasts, while primary H1 `P vs L` shares identical placement). OMMS's shipped similarity-gated user profile is switched off in `M`, `L` and `P` on the basis of [13] rather than measured directly here (limiting secondary `P vs M` interpretation only).
4. **Benchmark familiarity and fast fix recall on Sonnet:** Pre-freeze local grading showed `claude-sonnet-5-5` resolved `10/12` pilot tasks in a median of `3.0` requests (`11.3s`) while running tests in `bash` on only `1/12` tasks, whereas `gemini-4-hydrogen` ran tests on `12/12` tasks (`11/12` resolved). Paired arm contrasts, tool-log verification of `Tested with:` claims (E8), local grading of all 720 main patches (E5), and absolute dollar/token cost deltas (E1) control for this behavioural asymmetry.
5. **Single host and single language:** All runs use Pi on Python repositories; generalisation to other coding hosts or programming languages requires follow-up evaluation.

## 19. Pre-Freeze Checklist (Before OSF Submission)

1. Confirm Kiri container engine and pull the 12 pilot SWE-bench images (`linux/amd64`). *(Done 2026-12-08)*
2. Run a 1-task pilot smoke test (`run.py pilot --limit 1 --resume`) to confirm container isolation, API calls and row logging end-to-end. *(Done 2026-12-08)*
3. Complete the 24-run pilot (`run.py pilot --resume`), run `summarise.py pilot` (`preferences-frozen.json`, 8 survivors), and grade all 24 pilot patches locally (`10/12` Sonnet, `11/12` Gemini). *(Done 2026-12-08 and 2026-12-09)*
4. Perform the 20-patch manual hand check against `rules.py` (Gate G2 >= 90%). *(Done 2026-12-09; 159/160 = 99.4% strict human agreement, plus Amendment A2 fixing `commit_line` label prefixes)*
5. Run the mechanics check (`run.py check --resume`) and confirm pilot checks B-1 to B-11, then complete pre-freeze methodological, harness and preference-rebalance reviews (Amendments A5 and A6, verified live via `run.py check --limit 5`). *(Done 2026-12-09)*
6. Record the final pre-freeze git commit SHA in Section 13 (Amendments A1 to A6 recorded in `plan.json`). *(Done 2026-12-11; `6a02654aa8d3690fa0b1d06f8f9b488e6235e154`)*
7. Export a clean PDF/Markdown bundle with `SHA256SUMS`, submit the OSF Preregistration, and record the OSF registration URL/DOI in `plan.json` before executing `run.py main`. *(Done 2026-12-11; `https://osf.io/jzfpq`, registered `2026-12-11T14:34:37Z`, embargoed until `2029-12-31`)*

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

[15] K. Kim, M. Kang, T. Kim, Y. Yang, M. Ren and S. J. Hwang, "Memory Transfer Learning: How Memories are Transferred Across Domains in Coding Agents," arXiv:2604.14004 (2026).
