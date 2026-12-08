# Experiment 29: does a learned user persona carry preferences into a new repository?

- **Status**: PLANNED (2026-12-08). `experiment.json` holds the status.
- **Category**: generation (the nearest of the six; the experiment measures what a coding agent writes)
- **Size**: Confirmatory; expert statistics; purpose: publication
- **Question**: Does a persona learned from a user's corrections cut the preference violations of a coding agent after the user moves to a new repository?
- **Files**: `protocol.md` and `plan.json` hold the plan. `report.md` holds the report. `CLAUDE.md` links here.

## Rules

- Read the repository `AGENTS.md`, `../AGENTS.md`, `protocol.md` and `plan.json` first.
- Python scripts, five of the five allowed: `rules.py`, `run.py`, `runlib.py`, `summarise.py`, `analysis.py`. Tests are outside the limit. The Pi extension in `pi-ext/` is TypeScript.
- Standard library only in Python. No new dependency.
- No product code changes. Nothing under `src/` or `web/` belongs to this experiment.
- The persona code must never read `preferences.json`, `preferences-frozen.json`, `rules.py` or any rule result.
- No paid model call, no Docker pull and no run without the operator's approval. Unit tests need none of them.
- Every run uses a scratch home under `output/`. Never read or write the real `~/.omms` store, real Pi sessions or real Pi settings. Never print or copy an API key.
- The agent's shell runs inside the task container with no network. Do not run a task with the shell on the host.
- Do not change `plan.json` after the first run. Record a change in its `amendments` list first.
- `tasks.json` and `preferences-frozen.json` are frozen inputs. Do not edit them by hand.
- Logs and committed files hold no personal names, home paths or keys. `output/` and `corpus/` stay out of Git.
- Stop when the budget ledger refuses a reservation. Do not raise the ceiling without the operator.
