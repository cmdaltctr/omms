# Experiment 32 Instructions

Follow [`../AGENTS.md`](../AGENTS.md) and the root [`../../AGENTS.md`](../../AGENTS.md).

## Scope and Read-Only Rules

- This folder holds **Confirmatory Experiment 32** (`omrs-experiment/1`, size `Confirmatory`, `purpose: "publication"`).
- Keep non-test Python scripts in this folder at **5 or fewer** (`power_sim.py`, `competitors.py`, `run.py`, `summarise.py`, `analysis.py`).
- Never edit finished earlier experiments (`29-*`, `30-*`, `31-*`); `run.py` and `summarise.py` import `rules.py`, `runlib.py`, and `spending.py` read-only.
- Never load `REPO_ROOT/dist/` for `Arm R` or `Arm R0`. Always install `om-memory-system@7.16.1` from its hash-verified npm tarball into `output/omms-7.16.1-install/`.
- Every runtime file, scratch `HOME`, model cache copy, request-recorder log, ledger, and checkpoint writes strictly under gitignored `output/`.

## Blinding, Freeze Gate, and Privacy

- **Outcome blindness during collection:** Do not inspect `output/rows.jsonl` convention grades or run `summarise.py main` while any active coding-model stratum is incomplete (for example, between the `claude-sonnet-5-5` stratum and the `gemini-4-hydrogen` stratum). Use `python run.py status` only.
- **Two-commit freeze gate:** Before running `python run.py main`, freeze all code and manifests in commit `C_0` (with `registered_commit`, `run_gate_commit`, and `osf_*` set to `null`), file on OSF, and record `<SHA of C_0>` in an immediate pointer-only commit `C_1`. Any post-registration results-blind amendment commits in `A_0` followed immediately by pointer-only `A_1` updating `run_gate_commit = <SHA of A_0>`.
- **Zero identifiers or secrets:** Never commit personal names, home directory paths, email addresses (other than RFC-2606 `study-user@example.invalid`), or API keys. Read credentials from environment variables or `OMMS_SECRETS_DIR` (`~/.config/omms/secrets`) and never print secret values.
