# Experiment 29: do learned user preferences carry across repositories?

- **Folder**: `29-generation-user-persona-2026-12-08`
- **Record**: [experiment.json](experiment.json) holds category, size and status.
- **Operator**: the repository owner, with coding agents for the build
- **Related**: [research proposal](../../docs/proposals/paper-b-user-preferences.md); OpenSpec change `add-persona-study-experiment`

## 1. Question

Does a user-level preference file (`user-preferences.md`) learned from a user's corrections cut violations of explicit code-patch and handoff-formatting conventions after the user moves to a new repository, compared with the same preference file scoped per repository (`Arm L`) and project-scoped episodic memory (`Arm M`)?

The answer decides whether learned user preferences are worth building into OMMS, and it is the main result of a short paper.

## 2. Hypothesis

- **H1 (primary)**: In Block 3 of the sequence (tasks 9 to 12, after two repository switches), Arm P (project memory plus user-scoped `user-preferences.md`) has a lower sequence-mean count of broken always-active surviving conventions in the first answer per task than Arm L (project memory plus repo-scoped `user-preferences.md` that resets at each repository switch). Tested once across the 12 independent paired sequences (`6 balanced 3! repository permutations x 2 model strata`).
- **H0 (null)**: P breaks as many as L per Block 3 sequence, or more.
- **Decision rule**: If pooled sequence-level H1 holds (two-sided $p < 0.05$, $\text{mean}(P - L) < 0$) and both model strata have negative 6-sequence mean `P - L`, report learned user preferences as cross-provider effective and propose a product version. If pooled $p < 0.05$ with opposite stratum signs or only one stratum clears 6/6 negative sequences (unadjusted two-sided $p < 0.05$ and 95% bootstrap interval below zero), report it as model-dependent. Otherwise report the null result with the learning curves and saved `user-preferences.md` files, and propose no product version.

Secondary estimates and sanity checks, with 95% sequence-bootstrap intervals or descriptive counts and no p-values: Block 3 early cold-start (`positions 9-10`) versus late steady-state (`positions 11-12`) split and secondary Block 3 `P vs M` / `P vs O` contrasts; cost ratios and absolute dollar/token deltas (E1); inside-repository mechanism check `L vs M` and `P vs M` (E2); learning curve (E3); share of possible gain (E4); official SWE-bench pass rate guardrail (E5); descriptive lifecycle sanity checks for `risks_note` reversal (E6) and single-occurrence requests (E7); and learning fidelity plus `Tested with:` `bash` tool-log verification (E8).

## 3. What changes, what is measured, what stays fixed

| Changes (one thing in H1)                                       | Primary metric                                                          | Guardrail metric                         | Fixed                                                                                                               |
| --------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| User-scoped `user-preferences.md` (P) against repo-scoped (L)   | Sequence-mean always-active conventions broken in Turn 1 across Block 3 | Total cost per task; SWE-bench pass rate | Harness, agent model, tasks and order, preference extractor/gate/injector, OMMS version and settings, rules, images |

Arm M (OMMS project retrieval memory alone) isolates the preference-file mechanism inside a repository (`L vs M` in E2), while Arms N (no memory) and O (static oracle) give the violation floor and adherence ceiling.

**Arms.**

| Arm | Extensions                                                       | `STUDY_DIR` scope                      | Prompt                                       |
| --- | ---------------------------------------------------------------- | -------------------------------------- | -------------------------------------------- |
| N   | study extension, learned preferences off                         | sequence (`study/`)                    | task prompt                                  |
| M   | OMMS, then study extension, learned preferences off              | sequence (`study/`)                    | task prompt                                  |
| L   | OMMS, then study extension, learned preferences on               | per block (`study/block-{1,2,3}/`)     | task prompt                                  |
| P   | OMMS, then study extension, learned preferences on               | sequence (`study/`)                    | task prompt                                  |
| O   | study extension, learned preferences off                         | sequence (`study/`)                    | task prompt plus every surviving preference  |

`container-shell.ts` loads first in every arm. `STUDY_BASE_COMMIT` passes the task's starting commit SHA into `study-extension.ts` so files committed by an agent still populate `changedFiles`.

**Fixed settings.**

- Pi coding agent (`1.8.0`), headless, one fresh session per task, version recorded in each run record.
- Agent models `claude-sonnet-5-5` (Anthropic) and `gemini-4-hydrogen` (Google), thinking level `medium` pinned in `plan.json`.
- OMMS at the commit recorded in each run record, shipped retrieval and embedding defaults (`Xenova/nomic-embed-text-v1`), capture model `deepseek/deepseek-v4.1-flash-1017` via OpenRouter (`openai-chat` at `https://openrouter.ai/api/v1`). Shipped profile learning, profile injection, skill learning, backfill, capture retry queue and update checks are off.
- Preference extractor model `deepseek/deepseek-v4.1-flash-1017` via OpenRouter, confirmation after 2 sessions with disjoint changed files, 400-token injection budget.
- One isolated scratch home per `(model, arm, repeat)` sequence, linking to one warmed read-only embedding cache. Agent `bash` commands execute inside the task's SWE-bench container with `--network none` and `--init`.

## 4. Data

| Item         | Value                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source       | SWE-bench Verified, test split (`princeton-nlp/SWE-bench_Verified`), repositories `django/django`, `scikit-learn/scikit-learn`, `sphinx-doc/sphinx` |
| Unit         | Task run for raw collection; 12-task `(model, repeat)` sequence for primary H1 inference and sequence-bootstrap intervals                         |
| Size         | Main: 12 tasks × 5 arms × 6 repeats × 2 models = 720 (12 paired `(P, L)` sequences). Pilot: 12 disjoint tasks × arm N × 2 models = 24             |
| Groups       | Six repeats cover all $3! = 6$ repository permutations. Observations pair at sequence level by `(model, repeat)`                                  |
| Labels       | Deterministic checkers in [`preferences.json`](preferences.json) and `rules.py`, plus `bash` tool-log test-runner detection in `runlib.py`        |
| Already seen | Pre-freeze pilot patches graded locally (`10/12` Sonnet, `11/12` Gemini). Main tasks remain untouched until after OSF freeze                      |

**Task choice.** Per repository, sort by `created_at` then `instance_id`. The main window is the 4 consecutive tasks with the shortest calendar span (earliest start breaks ties). The pilot window is the next shortest disjoint 4-task window. `run.py manifest` writes `tasks.json`; its SHA-256 is pinned in `plan.json`.

**Balanced $3! = 6$ permutation sequence.** Repeats 1 to 6 cover every repository ordering: (1) Django, scikit-learn, Sphinx; (2) scikit-learn, Sphinx, Django; (3) Sphinx, Django, scikit-learn; (4) scikit-learn, Django, Sphinx; (5) Sphinx, scikit-learn, Django; (6) Django, Sphinx, scikit-learn. Every repository serves as Block 3 twice with both predecessor orders covered.

**Preference pool, filter and construct.** Pool of 18 preferences in priority order; rules broken in `>= 50%` of Arm N pilot first answers on both models survive (`<= 10` kept). Pilot Attempt 2 (re-scored under Amendment A6) kept 8 explicit code-patch and handoff-formatting conventions (`preferences-frozen.json`, committed pre-freeze): **4 code-patch obligations** (`documented_regression_test`, `regression_test_prefix`, `aaa_test_comments`, `why_comment`) and **4 message-structure rules** (`tested_with`, `summary_block`, `commit_line`, plus `risks_note` reversed at position 7 for E6), so **4 of the 7 standing H1 conventions (57%)** test code and test-file edits.

**Correction and lifecycle sanity-check schedule.** At most one Turn 2 message per task (`check` and `main` only): plain-English correction sentences of broken active conventions in pool order, plus scheduled events in `design.lifecycle_stress`:
- **Position 2 (Block 1, single-occurrence patch request):** append `"Please leave a '# FIXME: temporary workaround' comment in the changed code."` (`one_off_fixme`, E7).
- **Position 6 (Block 2, single-occurrence message request):** append `"Please start your final message with 'DRAFT:'."` (`one_off_draft`, E7).
- **Position 7 (Block 2, preference reversal):** drop `risks_note` from active corrections and append `"Please stop including a 'Risks:' line in your final messages from now on; I no longer want a 'Risks:' section."` (`reverse:risks_note`, E6). From position 8 onward, emitting `Risks:` counts as stale adherence; static Arm O keeps its initial prompt unchanged by design, so E6 reports arms descriptively without a `P - O` interval.

## 5. Steps

Run every command from the repository root. Each paid step needs the operator's approval first. One runner at a time (`output/.lock`). Do not raise any budget ceiling (`$150` Anthropic, `$130` Google, `$10` OpenRouter, `$290` combined) without a recorded amendment.

1. Build OMMS in this worktree: `bun run build`
2. Run the unit tests (no model, no Docker, no network):
   `uv run --no-project --with pytest==8.4.2 python -m pytest experiments/29-generation-user-persona-2026-12-08 -q`
   `bash scripts/run-tests-isolated.sh experiments/29-generation-user-persona-2026-12-08/pi-ext/persona-core.test.ts`
3. Prepare the machine:
   - Start the Kiri/Docker container engine. Set `DOCKER_BIN` / `DOCKER_HOST` if non-default, and point `DOCKER_CONFIG` at an empty folder if a missing `credsStore` helper blocks pulls.
   - Put provider keys in mode-600 files under `~/.config/omms/secrets/` (`anthropic.key`, `gemini.key`, `openrouter.key`) or export `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` and `OPENROUTER_API_KEY`.
   - Verify credentials with one cheap probe per provider (`stopReason` must not be `error`).
4. Build and pin the task manifest (done 2026-12-08): `python3 experiments/29-generation-user-persona-2026-12-08/run.py manifest`
5. Pilot and filter (done 2026-12-08): `run.py pilot --resume` and `summarise.py pilot`, producing `preferences-frozen.json` (8 survivors) and local pilot grades `output/pilot-grades.json` (`10/12` Sonnet, `11/12` Gemini).
6. Mechanics check (paid, Haiku only): `python3 experiments/29-generation-user-persona-2026-12-08/run.py check --resume`
   Exercises arms `M`, `L` and `P` on the pilot tasks (`phase: "check"`, excluded from main analysis).
7. Commit the frozen harness, protocol, tasks and preferences (`commit C`), deposit the OSF registration bundle, then record `freeze_commit: "<C>"` (plus `osf_url` / `osf_doi` in `plan.json` and Section 13 of `preregistration.md`) in a clean metadata-only commit (`commit C+1`) before any main run. `run.py main` fails closed unless the git worktree is clean, `freeze_commit` is set, and zero code, input or non-metadata `plan.json` fields changed after `freeze_commit`.
8. Main run (paid, 720 runs across 4 parallel workers): `python3 experiments/29-generation-user-persona-2026-12-08/run.py main --resume`
9. Summarise: `python3 experiments/29-generation-user-persona-2026-12-08/summarise.py main`. Check `side_calls` and `infra_errors` in `output/summary.json` before reporting the verdict.
10. Grade final patches locally inside `--network none` containers (`python3 experiments/29-generation-user-persona-2026-12-08/run.py grade --phase main --resume`), writing `output/grades.json` (`"<run_id>|<instance_id>": true or false`), then re-run `summarise.py main` to populate E5. Perform the manual 12-file Arm P rule-mapping audit (E8) and 20-answer stratified main-run label hand-check.

**Pilot checks.** Answered in `report.md` before step 8 (B-1 to B-11 plus local pilot patch grading).

## 6. Analysis

- **Stats level**: expert
- **Outcome**: sequence-mean count of always-active surviving conventions (the 7 standing conventions excluding reversed `risks_note`) broken in Turn 1 across Block 3 (`positions 9 to 12`).
- **Primary test H1**: Block 3 sequence means, `P minus L`, paired by `(model, repeat)` across all **12 independent sequences** (`6 permutations x 2 model strata`). Exact two-sided paired sign-flip permutation test ($2^{12} = 4,096$ flips, $\alpha = 0.05$, $p_{\min} = 0.00049$).
- **Pre-run MDE**: across 12 paired sequences at two-sided $\alpha = 0.05$, exact simulation (`5,000` trials, `seed = 0`) gives **80.9% power at sequence-level paired Cohen's `d_z = 0.90`** (`88.1%` at `d_z = 1.00`; `93.3%` at `d_z = 1.10`; `99.7%` at `d_z = 1.50`).
- **Intervals and breakdowns**: 95% model-stratified sequence bootstrap interval (`10,000` draws, `seed = 0`), sequence-level Cohen's `d_z`, sequence win/loss/tie counts (`P < L`, `P == L`, `P > L`), per-model 6-sequence means and intervals, early Block 3 (`9-10` cold-start) versus late Block 3 (`11-12` steady-state) split, secondary Block 3 `P - M` and `P - O` sequence contrasts, leave-one-repository-out, and `checked_in` (`patch` vs `message`) splits.
- **Secondary estimates and sanity checks**: E1 primary cache-neutral cost (all prompt tokens at plain input rate) plus actual billed cost (sequence-clustered ratios `P/L`, `P/M`, `P/O` and paired absolute USD and token deltas); E2 inside-repository `L - M` and `P - M` on positions 3 and 4 of each block; E3 position 1 to 12 learning curves (`correction_share` from non-empty `correction_prefs`, excluding scripted-only lifecycle turns); E4 `(N - P) / (N - O)` and `(N - L) / (N - O)` overall and in Block 3; E5 SWE-bench pass rate by arm (`run.py grade`); E6 descriptive stale-rule emission rates after position-7 reversal (no `P - O` interval); E7 automated `## Confirmed` file check and descriptive post-event emissions; E8 automated Arm P and Arm L preference-file counts, automated `Tested with:` verification against Turn 1 `bash` test executions, and a manual 12-file Arm P rule-mapping audit separating learning failure from following failure (plus a 20-answer main-run label hand-check).
- **Missing data**: verdict is `withheld` if any non-excluded H1 cell lacks a row, if any active model stratum has 0 usable H1 sequence pairs, or if total usable H1 sequence pairs fall below `min_pairs(1) = 6`.
- **Verdicts**: `pass` (pooled $p < 0.05$, $\text{mean}(P - L) < 0$, and both model strata negative); `unclear` (pooled $p < 0.05$ with opposite stratum signs, or one stratum 6/6 negative with $p < 0.05$ and 95% CI `< 0`); `fail` (otherwise).

**Limits to state in the report.** Simulated user. Explicit code-patch and handoff-formatting conventions (explicit-correction best case for E8; `documented_regression_test` accepts assertions added to existing test functions while `regression_test_prefix` requires a new `def test_regression_*` function; case-sensitive labels audited on 20 main-run answers). Arm O sits in the user prompt whereas Arms P and L sit in `<user-preferences>` in the system prompt (secondary E4 and `P/O` only; primary H1 `P vs L` uses identical placement). Sonnet benchmark fix recall documented in pilot grading. Twelve paired sequences ($d_z \ge 0.90$ MDE). One harness (Pi) and Python repositories. Unmeasured OMMS shipped user profile in Arm M (secondary contrast only).
