# ---
# jupyter:
#   jupytext:
#     cell_metadata_filter: -all
#     formats: ipynb,py:percent
#     text_representation:
#       extension: .py
#       format_name: percent
#       format_version: '1.3'
#   kernelspec:
#     display_name: Python 3
#     language: python
#     name: python3
# ---

# %% [markdown]
# # Experiment 31: mechanism ablation and second-host generalisation
# Reads `output/summary.json` and `output/rows.jsonl` only. It runs no experiment logic.
# Run `uv run --project experiments --no-sync python experiments/31-generation-user-preferences-ablation-host-2026-12-13/summarise.py` first.

# %%
import json
from collections import Counter
from pathlib import Path

try:
    _ROOT = Path(__file__).resolve().parent
except NameError:
    _ROOT = Path.cwd()

OUT = _ROOT / "output"
SUMMARY = json.loads((OUT / "summary.json").read_text(encoding="utf-8")) if (OUT / "summary.json").exists() else None
ROWS = (
    [json.loads(x) for x in (OUT / "rows.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    if (OUT / "rows.jsonl").exists()
    else []
)


def fmt(x, digits=3):
    if x is None:
        return "n/a"
    if isinstance(x, list):
        return f"{fmt(x[0], digits)} to {fmt(x[1], digits)}"
    if isinstance(x, float) and 0 < abs(x) < 10**-digits:
        return f"{x:.2e}"
    return f"{x:.{digits}f}" if isinstance(x, float) else str(x)


def show(title, head, body):
    cells = [head] + [[fmt(c) for c in row] for row in body]
    widths = [max(len(r[i]) for r in cells) for i in range(len(head))]
    print(f"\n{title}")
    for row in cells:
        print("  ".join(c.ljust(w) for c, w in zip(row, widths)))


if SUMMARY is None:
    print("no results yet")
else:
    statuses = Counter((r.get("phase"), r.get("arm"), r.get("status")) for r in ROWS)
    print(f"Rows by phase, arm and status: {dict(statuses)}")

# %% [markdown]
# ## Study D: mechanism ablation on Pi 1.8.0 (`P_ref`, `P_c1`, `U_always`)

# %%
if SUMMARY:
    sd = SUMMARY["study_d"]
    show(
        "Study D Block 3 paired contrasts",
        ["Contrast", "Seqs", "Diff", "Min-Max", "95% Boot CI", "95% t-CI", "Cohen's dz"],
        [
            [k, v["n"], v["mean"], v["min_max"], v["ci95"], v["t_ci95"], v["cohens_dz"]]
            for k, v in sd["contrasts_block3"].items()
        ],
    )

# %% [markdown]
# ## ED3: 3-mode paired stochastic contradiction-guard replay and 24-item stress bank

# %%
if SUMMARY:
    ed3 = SUMMARY["ed3"]
    show(
        "ED3 replay and stress bank",
        ["Mode", "T1 false", "Sphinx false", "Pos7 recall", "Cue-free recall", "Distractor false"],
        [
            [
                m,
                ed3["replay"]["modes"][m]["turn1_false_retire_rate"],
                ed3["replay"]["modes"][m]["sphinx_false_retire_rate"],
                ed3["replay"]["modes"][m]["pos7_reversal_recall"],
                ed3["stress"]["modes"][m]["cue_free_reversal_recall"],
                ed3["stress"]["modes"][m]["quoted_distractor_false_rate"],
            ]
            for m in ("off", "strip_only", "full")
        ],
    )
    print("ED3 decision:", ed3["decision"])

# %% [markdown]
# ## Study E: second coding host generalisation on Claude Code 2.1.346 `--bare`

# %%
if SUMMARY:
    se = SUMMARY["study_e"]
    show(
        "Study E Block 3 paired contrasts (P_cc vs L_cc)",
        ["Contrast", "Seqs", "Diff", "Min-Max", "95% Boot CI", "95% t-CI", "Cohen's dz"],
        [
            [k, v["n"], v["mean"], v["min_max"], v["ci95"], v["t_ci95"], v["cohens_dz"]]
            for k, v in se["contrasts_block3"].items()
        ],
    )
