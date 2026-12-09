# Tasks

Every path below is under `experiments/29-generation-user-persona-2026-12-08/` unless it starts with another folder. No task runs a paid model call as part of the experiment. Spikes that made a few cents of calls are listed with their evidence.

## 1. Plan and records

- [x] 1.1 Write the research plan `docs/proposals/paper-b-user-preferences.md` (updated to version 3 / Amendment A5).
- [x] 1.2 Write `protocol.md`, `plan.json`, `experiment.json` (status `PLANNED`), `report.md` (pending), `AGENTS.md` and the `CLAUDE.md` link.
- [x] 1.3 Write `preferences.json`: the pool of 14 preferences with rule text, correction sentence and oracle sentence.
- [x] 1.4 Add Experiment 29 to the index in `experiments/EXP_README.md` as `PLANNED`.

## 2. Spikes

- [x] 2.1 Pi spike: prove a clean headless run, the JSON usage shape, a second turn in the same session, extension loading with `-e`, the settled event, access to user messages, and a model call from an extension. Record the findings in `design.md`. **Closed (2026-12-08 and 2026-12-09):** credential probes, Pilot Attempts 1 and 2 (48/48 `ok`), and the 24-run mechanics check (`run.py check`, 24/24 `ok`, 72 OpenRouter DeepSeek calls with 0 failures, Turn 2 logged on 24/24 tasks; pilot checks B-1 to B-4 and B-9 to B-11 in `report.md`) proved live model replies, cache-tier usage, second turns in the same session, and persona extraction end-to-end.
- [x] 2.2 Container spike: prove that Pi on the host can run its shell inside a SWE-bench task container with no network and a shared repository folder. Record the `docker run` recipe and timings in `design.md`. **Closed (2026-12-08 and 2026-12-09):** Pilot Attempts 1 and 2 and the mechanics check (72/72 `ok` across Django, scikit-learn and Sphinx under Kiri `--network none` containers; pilot check B-8 in `report.md`) proved real Pi turns executing test suites inside the task containers with 0 leftover containers.

## 3. Rule checkers

- [x] 3.1 Write `rules.py`: unified diff parser, one rule per preference, `grade`, `correction_message`, `oracle_block`.
- [x] 3.2 Write `test_rules.py`: a following and a breaking case for each of the 14 preferences, the edge cases in the design, and proof that the tests fail when a rule is broken.

## 4. Persona prototype

- [x] 4.1 Write `pi-ext/persona-core.ts`: parse and render `user-preferences.md`, the evidence record, the lifecycle (candidate, confirmed after 3 sessions with non-overlapping files, retired on contradiction), the injection choice under the token budget, the learning prompt, and validation of the model's reply.
- [x] 4.2 Write `pi-ext/persona-core.test.ts`: round trip of the file, confirmation at exactly 3 sessions, no confirmation with overlapping files, one support per session, retirement, hand-deleted items stay gone, budget cut-off, malformed model reply changes nothing; with proof that the tests fail when the logic is broken.
- [x] 4.3 Write `pi-ext/study-extension.ts`: inject before each prompt when the persona is on, learn after each prompt from unprocessed user messages, log injections, persona model usage and the size of the OMMS block.
- [x] 4.4 Write `pi-ext/container-shell.ts`: run the agent's shell in the container named by `STUDY_CONTAINER`.

## 5. Runner

- [x] 5.1 `run.py manifest`: read SWE-bench Verified, apply the window rule, write `tasks.json`.
- [x] 5.2 Sequence plan: arms, models, repeats, block rotation, arm order rotation, one scratch home per sequence.
- [x] 5.3 Workspace: start and stop the task container, share the repository folder, reset it per task.
- [x] 5.4 Two-turn protocol: task prompt, snapshot, grade, one correction to the same session, final snapshot, `predictions.jsonl`.
- [x] 5.5 Usage and cost: per-turn token tiers from Pi's event stream, OMMS capture attempts, persona usage, priced with the rate card in `plan.json`.
- [x] 5.6 Safety: run record before the first paid request, budget reservation per turn, ceiling stop, checkpoint per task, `--resume`, infrastructure retries, atomic writes.
- [x] 5.7 Mechanics check: `run.py check` runs arms M and P on the pilot tasks with corrections, and needs the frozen preferences.
- [x] 5.8 Side-call health: each row counts OMMS capture outcomes and failed persona calls.
- [x] 5.9 Review fixes in the runner: memory snapshot and restore per task, patch against the base commit, capture priced without the long-prompt rule, any error in an attempt is an infrastructure failure, one runner per output folder, required checksum pins, no credential link when `ANTHROPIC_API_KEY` is set, refused overruns booked.
- [x] 5.10 Write `test_run.py` with a fake `pi` and a fake `docker`: a full dry sequence for each arm, the correction path, resume after a stop, the ceiling stop, the manifest rule on a small fixture, and cost arithmetic against hand-computed values.

## 6. Summariser and analysis

- [x] 6.1 Write `summarise.py pilot`: the filter and `preferences-frozen.json`.
- [x] 6.2 Write `summarise.py main`: H1 with the sign-flip test, bootstrap interval and Holm; E1 to E5; leave-one-repository-out; verdict withheld on missing cells; cells removed by a budget amendment are not missing; side-call totals per model and arm.
- [x] 6.3 Write `test_summarise.py`, with proof that the tests fail when the logic is broken.
- [x] 6.4 Write `analysis.py` in Jupytext percent format.

## 7. Verification

- [x] 7.1 Run every Python test in the folder and the TypeScript test; record the commands and their last output lines.
- [x] 7.2 Run one end-to-end dry sequence with the fakes: `run.py` writes rows, `summarise.py pilot` and `summarise.py main` read them.
- [x] 7.3 Check that no file under `src/`, `web/`, `tests/` or `hooks/` changed, and that `bun run check` passes.
- [x] 7.4 Search the new files for personal names, home paths, emails and keys; fix every hit.
- [x] 7.5 Independent review of the diff; fix each finding that scores 4 or more.
- [x] 7.6 Run `openspec validate add-persona-study-experiment --strict` and Prettier on the new Markdown outside `experiments/`.

## Verification record (2026-12-08, updated 2026-12-09 for Amendment A5)

| Command                                                                                                            | Last line                                                    |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| `uv run --no-project --with pytest==8.4.2 python -m pytest experiments/29-generation-user-persona-2026-12-08 -q`   | `303 passed`                                                 |
| `bash scripts/run-tests-isolated.sh experiments/29-generation-user-persona-2026-12-08/pi-ext/persona-core.test.ts` | `30 pass, 0 fail`                                            |
| `bun run check`                                                                                                    | exit 0 (`src/` and `web/` clean; `experiments/` is excluded) |
| `openspec validate add-persona-study-experiment --strict`                                                          | `Change ... is valid`                                        |

The independent review gave 15 findings, each scored 8 or more. All 15 are fixed, each with a test that failed first. No pilot, check or main run was made.
