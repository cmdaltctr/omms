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
# # Experiment 30: robustness and model-scale generalisation of learned user preferences
# Reads `output/summary.json` and `output/rows.jsonl` only. It runs no experiment logic.
# Run `python summarise.py` first.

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
    statuses = Counter((r.get("phase"), r.get("model"), r.get("status")) for r in ROWS)
    print(f"Rows by phase, model and status: {dict(statuses)}")

# %% [markdown]
# ## Study A: methodological controls (`Arm U` shipped profile and `Arm O_sys` system-prompt oracle)

# %%
if SUMMARY:
    sa = SUMMARY["study_a"]
    show(
        "Study A Block 3 paired contrasts (Sonnet 5.5 vs Experiment 29 baseline)",
        ["Contrast", "Seqs", "Mean A", "Mean B", "Diff", "95% CI", "Cohen's dz"],
        [
            [k, v["n"], v["mean_a"], v["mean_b"], v["mean"], v["ci95"], v["cohens_dz"]]
            for k, v in sa["contrasts_block3"].items()
        ],
    )
    ua = sa["arm_u_profile_audit"]
    show(
        "Study A Arm U shipped-profile audit",
        ["Repeat", "Prompts", "Analysed", "Learned items", "OMMS inj", "Profile inj", "Block 3 profile inj"],
        [
            [
                rep,
                v["prompts_recorded"],
                v["total_prompts_analyzed"],
                v["total_learned_items"],
                v["omms_injected_tasks"],
                v["user_profile_injected_tasks"],
                v["block3_user_profile_injected"],
            ]
            for rep, v in ua["sequences"].items()
        ],
    )

# %% [markdown]
# ## Study B: naturalistic messy conversational developer corrections (`claude-sonnet-5-5`)

# %%
if SUMMARY:
    sb = SUMMARY["study_b"]
    show(
        "Study B Block 3 paired contrasts (naturalistic messy corrections)",
        ["Contrast", "Seqs", "Mean P", "Mean base", "Diff", "95% CI", "Cohen's dz"],
        [
            [k, v["n"], v["mean_a"], v["mean_b"], v["mean"], v["ci95"], v["cohens_dz"]]
            for k, v in sb["contrasts_block3"].items()
        ],
    )

# %% [markdown]
# ## Study C: 3-tier Anthropic model-scale synthesis (`Haiku 5.5`, `Exp 29 Sonnet 5.5`, `Opus 5.5`)

# %%
if SUMMARY:
    show(
        "3-tier Anthropic scale synthesis",
        ["Model", "Source", "Seqs", "B3 P", "B3 L", "B3 P-L", "95% CI", "E4 B3 gain", "E1 P/L CN", "E5 P pass"],
        [
            [
                r["model"],
                r["source"],
                r["sequences"],
                r["b3_mean_P"],
                r["b3_mean_L"],
                r["b3_P_minus_L"],
                r["b3_P_minus_L_ci95"],
                r["e4_b3_gain_share"],
                r["e1_P_over_L_cn"],
                r["e5_P_pass_rate"],
            ]
            for r in SUMMARY["study_c"]["scale_synthesis"]
        ],
    )
