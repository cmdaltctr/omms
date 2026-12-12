# Experiment 30: robustness and model-scale generalisation of learned user preferences

- **Folder**: `30-generation-user-preferences-robustness-2026-12-12`
- **Record**: [experiment.json](experiment.json) holds category, size and status.
- **Date run**: not run
- **Operator**: the repository owner, with coding-agent supervision
- **Plan**: [protocol.md](protocol.md) · [plan.json](plan.json)
- **Source of every number**: `output/summary.json` (pending)

## Answer

- **Question**: Do cross-repository learned user preferences (`Arm P`) remain effective across shipped OMMS profile and system-prompt oracle controls (Study A), naturalistic messy developer corrections (Study B), and Anthropic model scale from `claude-haiku-5-5` to `claude-opus-5-5` (Study C)?
- **Answer**: Pending execution. Gate 2 approved on 2026-12-12 (`Standard` size, Studies A + B + C, `$165.00` Anthropic / `$0.00` Google / `$1.00` OpenRouter hard caps); no paid turns run yet.
- **Decision**: Pending.
- **How sure**: Not applicable yet (exploratory post-hoc companion to Confirmatory Experiment 29).
- **Next step**: Implement and unit-test the Experiment 30 harness (`messy-corrections.json`, `pi-ext/`, `run.py`, `summarise.py`, `analysis.py`, `test_exp30.py`), commit the pre-run freeze locally, and execute Studies A + B + C end to end with local Docker grading, reporting, archive, CI, PR, and merge.
