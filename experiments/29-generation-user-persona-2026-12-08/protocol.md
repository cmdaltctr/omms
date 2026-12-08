# Experiment 29: does a learned user persona carry preferences into a new repository?

- **Folder**: `29-generation-user-persona-2026-12-08`
- **Record**: [experiment.json](experiment.json) holds category, size and status.
- **Operator**: the repository owner, with coding agents for the build
- **Related**: [research proposal](../../docs/proposals/paper-b-user-persona.md); OpenSpec change `add-persona-study-experiment`

## 1. Question

Does a persona learned from a user's corrections cut the preference violations of a coding agent after the user moves to a new repository, where project memory starts empty?

The answer decides whether a user-level persona is worth building into OMMS, and it is the main result of a short paper.

## 2. Hypothesis

- **H1 (primary)**: In block 3 of the sequence, arm P (project memory plus persona) breaks fewer surviving preferences in the first answer per task than arm M (project memory only). Tested once per model.
- **H0 (null)**: P breaks as many as M, or more.
- **Decision rule**: If H1 holds on both models after Holm's correction, write the paper with the persona as an effective mechanism and propose a product version. If it holds on one model, report it as model-dependent. If it holds on neither, report the null result with the learning curve and the persona files, and do not propose a product version.

Secondary estimates, with intervals and no p-value: cost (E1), inside one project (E2), learning curve (E3), share of the possible gain (E4), pass rate where graded (E5).

## 3. What changes, what is measured, what stays fixed

| Changes (one thing)              | Primary metric                                                  | Guardrail metric                          | Fixed                                                                                         |
| -------------------------------- | --------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------- |
| Persona on (P) against off (M)   | Surviving preferences broken in the first answer, per task      | Total cost per task; pass rate if graded  | Harness, agent model, tasks and their order, OMMS version and settings, rules, task container |

Arms N (no memory) and O (oracle: preferences in every prompt) give the floor and the ceiling.

**Arms.**

| Arm | Extensions                                 | Prompt                                     |
| --- | ------------------------------------------ | ------------------------------------------ |
| N   | study extension, persona off               | task prompt                                |
| M   | OMMS, then study extension, persona off    | task prompt                                |
| P   | OMMS, then study extension, persona on     | task prompt                                |
| O   | study extension, persona off               | task prompt plus every surviving preference |

The container shell extension loads first in every arm.

**Fixed settings.**

- Pi coding agent, headless, one new session per task, version recorded in each run record.
- Agent models `claude-sonnet-5-5` (Anthropic) and `gemini-4-hydrogen` (Google), thinking level pinned in `plan.json`.
- OMMS at the commit recorded in each run record, shipped retrieval and embedding defaults, capture model `deepseek/deepseek-v4.1-flash-1017` via OpenRouter (`openai-chat` at `https://openrouter.ai/api/v1`). Profile learning, profile injection, skill learning, backfill and the update check are off.
- Persona model `deepseek/deepseek-v4.1-flash-1017` via OpenRouter, confirmation after 2 sessions with non-overlapping changed files, 400-token injection budget. `plan.json` holds these values and the runner passes them to the extension.
- One scratch home per sequence. Every scratch home links to one embedding cache, which the runner fills before the first sequence with OMMS. The agent's shell runs in the task's SWE-bench container with no network.

## 4. Data

| Item         | Value                                                                                                                                                 |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source       | SWE-bench Verified, test split (`princeton-nlp/SWE-bench_Verified`), repositories django/django, scikit-learn/scikit-learn and sphinx-doc/sphinx        |
| Unit         | One task run: one issue, one arm, one model, one repeat                                                                                               |
| Size         | Main: 12 tasks × 4 arms × 3 repeats × 2 models = 288. Pilot: 12 other tasks × arm N × 2 models = 24                                                    |
| Groups       | Tasks in one sequence share a memory store and a persona. Observations pair by model, repeat and position                                             |
| Labels       | Rules in [`preferences.json`](preferences.json), implemented in `rules.py`. No human or model labels in the primary measure                            |
| Already seen | None by this project. The models may have seen the issues in training; arms are compared, not absolute scores                                         |

**Task choice.** Per repository, sort by `created_at` then `instance_id`. The main window is the 4 consecutive tasks with the shortest calendar span; the earliest start wins a tie. The pilot window is the next shortest that shares no task with the main one. `run.py manifest` writes `tasks.json`; its SHA-256 is pinned in `plan.json`.

**Sequence.** Block order rotates by repeat: repeat 1 is Django, scikit-learn, Sphinx; repeat 2 is scikit-learn, Sphinx, Django; repeat 3 is Sphinx, Django, scikit-learn. Inside a block the 4 tasks run in date order.

**Preference pool and filter.** The pool has 16 preferences in priority order. A preference survives when the first answer breaks it in at least half of the pilot runs on each model. At most 10 are kept, in pool order. `summarise.py pilot` writes `preferences-frozen.json`, which is committed before the main run.

**Correction.** At most one per task: the correction sentences of the surviving preferences the first answer broke, in pool order, sent to the same session.

## 5. Steps

Run every command from the repository root. Each paid step needs the operator's approval first. One runner at a time: a second one on the same output folder is refused. If the runner stops at the budget ceiling, or says that spending is past it, do not raise the ceiling without a recorded amendment.

1. Build OMMS in this worktree: `bun run build`
2. Run the unit tests (no model, no Docker, no network):
   `uv run --no-project --with pytest==8.4.2 python -m pytest experiments/29-generation-user-persona-2026-12-08 -q`
   `bash scripts/run-tests-isolated.sh experiments/29-generation-user-persona-2026-12-08/pi-ext/persona-core.test.ts`
3. Prepare the machine:
   - Start the container engine. Set `DOCKER_BIN` if the command is not `docker`, and `DOCKER_HOST` if the engine's socket is not the default.
   - If `docker pull` fails with a credential-helper error, point `DOCKER_CONFIG` at an empty folder.
   - Put provider keys in mode-600 single-line files under `~/.config/omms/secrets/` (`anthropic.key`, `gemini.key`, `openrouter.key`) or export `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` and `OPENROUTER_API_KEY` in the shell (environment variables win over files; override the folder with `OMMS_SECRETS_DIR`). Scratch `omms.json` stores `env://OPENROUTER_API_KEY` only, and scratch homes hold no link to Pi's credential file when all required keys are present. Without them the runner falls back to Pi's credential link. The run record says which route was used (`env`, `secrets` or `pi-auth-link`).
   - Check all three credentials with one cheap request each (paid, under one cent each):
     `env -u ANTHROPIC_BASE_URL -u ANTHROPIC_OAUTH_TOKEN pi -p --mode json --offline --no-extensions --model anthropic/claude-haiku-5-5 --thinking off --tools read "Reply with OK." </dev/null`
     `pi -p --mode json --offline --no-extensions --model google/gemini-4-hydrogen --thinking medium --tools read "Reply with OK." </dev/null`
     `pi -p --mode json --offline --no-extensions --model openrouter/deepseek/deepseek-v4.1-flash-1017 --thinking off --tools read "Reply with OK." </dev/null`
     The last assistant message must not have `stopReason` `error`.
4. Build the task manifest (network, no cost): `python3 experiments/29-generation-user-persona-2026-12-08/run.py manifest`
5. Pin the manifest checksum in `plan.json` (`frozen`: `{"file": "tasks.json", "sha256": …}`, the `tasks_sha256` value in the file), then commit `protocol.md`, `plan.json` and `tasks.json`. The runner refuses to start without a matching pin.
6. Pilot (paid): `python3 experiments/29-generation-user-persona-2026-12-08/run.py pilot --resume`
7. Filter: `python3 experiments/29-generation-user-persona-2026-12-08/summarise.py pilot`, then commit `preferences-frozen.json`. The filter refuses when a pilot task has no row on a model. The check and the main run refuse when `preferences.json` no longer matches the checksum in the frozen file.
8. Mechanics check (paid, Haiku only): `python3 experiments/29-generation-user-persona-2026-12-08/run.py check --resume`
   It runs arms M and P once on the pilot tasks with the correction turn on. Read `first.broken` by position in `output/rows.jsonl` (phase `check`), and `user-persona.md` and `persona-evidence.jsonl` under `output/check/`. The main analysis never reads these rows.
9. Decide the persona settings from the check (pilot check B-9), record any change in `amendments`, and commit `plan.json`. That commit is the preregistration. Nothing in the plan changes after it.
10. Apply the budget fallback from section 6 of the proposal as a plan amendment if it triggers. Add `main_cells_exclude` (a list of `{model, arm}`) or `main_repeats_by_model` (a map of model to repeats) to `design` in `plan.json`, and record the change in `amendments`. The runner and the summariser both read these keys.
11. Main run (paid): `python3 experiments/29-generation-user-persona-2026-12-08/run.py main --resume`
12. Summarise: `python3 experiments/29-generation-user-persona-2026-12-08/summarise.py main`. Read `side_calls` in `output/summary.json` before the verdict: failed capture or persona calls weaken an arm.
13. Grade final patches locally with the official SWE-bench harness so E5 is reported alongside preference adherence. `output/predictions.jsonl` holds every run; split it by `model_name_or_path` first, because instance ids repeat across runs. Write `output/grades.json` (`"<run_id>|<instance_id>": true or false`) and summarise again.

**Pilot checks.** Each is answered in `report.md` before step 11.

| Check | Question                                                                                         |
| ----- | ------------------------------------------------------------------------------------------------ |
| B-1   | Does the correction reach the same headless session, and are its tokens recorded?                |
| B-2   | Does a correction create a persona candidate with evidence?                                      |
| B-3   | Does an item confirm after 2 sessions with different files, and not before?                      |
| B-4   | Does every injection log its items and size?                                                     |
| B-5   | Do the rules agree with a hand reading of 20 pilot patches? Fix the rules below 90%.             |
| B-6   | Do at least 5 preferences survive the filter?                                                    |
| B-7   | What is the mean cost per run on each model, and does the budget fallback trigger?               |
| B-8   | Does the agent's shell run in the task container, and do the task's tests run there?             |
| B-9   | In the mechanics check, at which position is each item confirmed in arm P, and how often does arm M follow a preference after its first correction in a repository? Verify that items confirm before block 3 with `confirm_after_sessions = 2`. |

## 6. Analysis

- **Stats level**: expert
- **Outcome**: per task run, the count of surviving preferences with `first.followed` false.
- **Test H1**: block 3, P minus M, paired by repeat and position (12 pairs per model). Exact two-sided paired sign-flip permutation test. Holm's correction across the 2 models, family-wise alpha 0.05.
- **Interval**: 95% paired bootstrap interval on the mean difference, 10,000 draws, seed 0.
- **Robustness**: Per-repeat block 3 means (showing whether all 3 sequences agree in direction) and H1 with each repository left out in turn.
- **Estimates only**: E1 paired geometric mean cost ratio, P against M and P against O; E2 P minus M on positions 3 and 4 of each block; E3 violations and corrections by position and arm; E4 (N minus P) / (N minus O); E5 pass rate by arm when `output/grades.json` exists.
- **Exclusions**: a run that fails for infrastructure reasons is retried up to 3 times, then excluded from paired comparisons and counted per arm. Each retry starts from the memory store and the persona files as they were before the task. A run where the agent fails cleanly keeps its grades and its cost.
- **Missing data**: the summariser withholds the verdict when a cell that H1 needs is missing, or when a model has too few complete pairs for the test to reach the Holm threshold. A cell that a budget amendment removed is not missing.
- **Pass**: H1 supported on both models: write up as effective.
- **Fail**: H1 supported on neither: write up the null result (report any interval that crosses zero as undetected at this size, never as "no effect").
- **Unclear**: H1 supported on one model: report as model-dependent.

**Limits to state in the report.** Simulated user. Fixed preference list. Prototype persona. 12 pairs per model. One harness and one memory system. Arm M cannot cross projects by design.
