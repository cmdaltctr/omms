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
# # Experiment 29: do learned user preferences carry across repositories?
# Reads `output/summary.json` and `output/rows.jsonl` only. It runs no experiment logic.
# Run `python summarise.py main` first.

# %%
import json
from collections import Counter
from pathlib import Path

try:
    _ROOT = Path(__file__).resolve().parent
except NameError:  # inside Jupyter, where __file__ is undefined
    _ROOT = Path.cwd()

try:
    import matplotlib.pyplot as plt
except ImportError:  # plots are optional; the text tables carry the same numbers
    plt = None

OUT = _ROOT / "output"
SUMMARY = json.loads((OUT / "summary.json").read_text(encoding="utf-8")) if (OUT / "summary.json").exists() else None
ROWS = (
    [json.loads(x) for x in (OUT / "rows.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    if (OUT / "rows.jsonl").exists()
    else []
)
ARMS = tuple(SUMMARY["arms"]) if SUMMARY and "arms" in SUMMARY else ("N", "M", "L", "P", "O")


def fmt(x, digits=3):
    """Show None as n/a, floats rounded, and an interval as 'low to high'."""
    if x is None:
        return "n/a"
    if isinstance(x, list):
        return f"{fmt(x[0], digits)} to {fmt(x[1], digits)}"
    if isinstance(x, float) and 0 < abs(x) < 10**-digits:
        return f"{x:.2e}"
    return f"{x:.{digits}f}" if isinstance(x, float) else str(x)


def show(title, head, body):
    """Print a plain text table with fixed-width columns."""
    cells = [head] + [[fmt(c) for c in row] for row in body]
    widths = [max(len(r[i]) for r in cells) for i in range(len(head))]
    print(f"\n{title}")
    for row in cells:
        print("  ".join(c.ljust(w) for c, w in zip(row, widths)))


if SUMMARY is None:
    print("no results yet")
else:
    statuses = Counter((r.get("phase"), r.get("status")) for r in ROWS)
    print(f"Rows by phase and status: {dict(statuses)}")

# %% [markdown]
# ## H1: Block 3 sequence means, P against L (pooled across model strata)
# A negative mean means user-level preference carry-over broke fewer conventions than repo-scoped preferences.

# %%
if SUMMARY:
    h1 = SUMMARY["h1"]
    base = h1["baseline"]
    print(f"H1 verdict: {h1['verdict']}. {h1['reason']}")
    show(
        f"H1 pooled and per model (P minus {base})",
        ["Scope", "Sequences", f"Mean P-{base}", "95% interval", "Cohen's dz", "p"],
        [
            ["Pooled", h1["n_sequences"], h1["mean"], h1["ci95"], h1["cohens_dz"], h1["p"]],
            *[[m, r["n"], r["mean"], r["ci95"], r["cohens_dz"], r["p_unadjusted"]] for m, r in h1["per_model"].items()],
        ],
    )

# %% [markdown]
# ## Learning curve per arm
# Mean violations in the first answer at each of the 12 positions, by arm.

# %%
if SUMMARY:
    for model, arms in SUMMARY["e3_learning_curve"].items():
        show(
            f"Learning curve, {model} (mean violations)",
            ["Position", *ARMS],
            [[pos, *(arms[a][pos - 1]["mean_violations"] for a in ARMS)] for pos in range(1, 13)],
        )
        if plt is not None:
            fig, ax = plt.subplots(figsize=(7, 4))
            for a in ARMS:
                points = [(c["position"], c["mean_violations"]) for c in arms[a] if c["mean_violations"] is not None]
                ax.plot([p for p, _ in points], [v for _, v in points], marker="o", label=a)
            for edge in (4.5, 8.5):
                ax.axvline(edge, color="grey", linewidth=0.8, linestyle="--")
            ax.set_xlabel("Position in sequence")
            ax.set_ylabel("Mean violations, first answer")
            ax.set_title(f"Learning curve, {model}")
            ax.legend()
            plt.tight_layout()
            plt.show()

# %% [markdown]
# ## Cost per task (ratios and absolute dollar/token deltas)
# Mean cost in US dollars by arm, paired geometric mean ratios, and paired absolute deltas.

# %%
if SUMMARY:
    e1 = SUMMARY["e1_cost"]
    show(
        "Primary E1: cache-neutral cost per task (USD)",
        ["Model", "Arm", "Tasks", "Total", "Agent", "Capture", "Persona"],
        [[m, a, e["n"], *e["cache_neutral_usd"].values()] for m in e1 for a, e in e1[m]["arms"].items()],
    )
    show(
        "Primary E1: cache-neutral cost ratios",
        ["Model", "Comparison", "Sequences", "Ratio", "95% interval"],
        [[m, k, e["n_sequences"], e["ratio"], e["ci95"]] for m in e1 for k, e in e1[m]["cache_neutral_ratios"].items()],
    )
    show(
        "Billed cost per task (USD)",
        ["Model", "Arm", "Tasks", "Total", "Agent", "Capture", "Persona"],
        [[m, a, e["n"], *e["cost_usd"].values()] for m in e1 for a, e in e1[m]["arms"].items()],
    )
    show(
        "Paired billed cost and token deltas",
        ["Model", "Comparison", "Sequences", "Delta USD", "USD 95% CI", "Delta tokens"],
        [[m, k, e["n_sequences"], e["usd"]["mean"], e["usd"]["ci95"], fmt(e["tokens"]["mean"], 0)]
         for m in e1 for k, e in e1[m]["deltas"].items()],
    )

# %% [markdown]
# ## Leave one repository out
# H1 per model with each repository's Block 3 sequences removed in turn.

# %%
if SUMMARY:
    base = SUMMARY["h1"]["baseline"]
    show(
        "Leave-one-repository-out",
        ["Model", "Left out", "Sequences", f"Mean P-{base}", "95% interval"],
        [
            [m, repo, e["n"], e["mean"], e["ci95"]]
            for m, r in SUMMARY["h1"]["per_model"].items()
            for repo, e in r["leave_one_repository_out"].items()
        ],
    )
