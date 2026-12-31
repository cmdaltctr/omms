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
# # Experiment 33: Shipped OMMS Claude Code hooks against Claude Code Auto Memory
# Reads `output/summary.json` and `output/rows.jsonl` only. Makes zero API calls.
# Run `uv run --project experiments --no-sync python experiments/33-generation-user-preferences-claude-code-2026-12-30/summarise.py` first.

# %%
import json
from collections import Counter
from pathlib import Path

try:
    _ROOT = Path(__file__).resolve().parent
except NameError:
    _ROOT = Path.cwd()

OUT = _ROOT / "output"
SUMMARY = json.loads((OUT / "summary.json").read_text(encoding="utf-8")) if (OUT / "summary.json").is_file() else None
ROWS = (
    [json.loads(x) for x in (OUT / "rows.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    if (OUT / "rows.jsonl").is_file()
    else []
)


def fmt(x, digits=4):
    if x is None:
        return "n/a"
    if isinstance(x, list):
        return f"{fmt(x[0], digits)} to {fmt(x[1], digits)}"
    return f"{x:.{digits}f}" if isinstance(x, float) else str(x)


def show(title, head, body):
    widths = [max(len(str(v)) for v in col) for col in zip(head, *body)] if body else [len(h) for h in head]
    line = lambda row: "  ".join(str(v).ljust(w) for v, w in zip(row, widths))
    print(f"\n=== {title} ===\n" + line(head) + "\n" + "  ".join("-" * w for w in widths))
    for r in body:
        print(line(r))


# %%
if SUMMARY is None:
    counts = Counter((r.get("phase"), r.get("arm"), r.get("status")) for r in ROWS)
    print("output/summary.json not generated yet.")
    if counts:
        show(
            "Collected rows (outcomes hidden)",
            ["phase", "arm", "status", "count"],
            [[p, a, s, str(n)] for (p, a, s), n in sorted(counts.items())],
        )
else:
    print(f"Experiment: {SUMMARY['experiment_id']} (exploratory, zero confirmatory p-values)")
    print(f"Standing rules ({SUMMARY['standing_rule_count']}): {', '.join(SUMMARY['standing_rules'])}")

    c_rows = []
    for c in SUMMARY["contrasts_block3"].values():
        dz_str = "suppressed(<0.25)" if c.get("dz_suppressed_low_sd") else fmt(c.get("cohens_dz"))
        c_rows.append(
            [
                c["contrast"],
                str(c["n_sequences"]),
                "/".join(str(x) for x in c["wins_ties_losses"]),
                fmt(c["mean_diff"]),
                fmt(c["bootstrap_ci95"]),
                fmt(c["paired_t_ci95"]),
                dz_str,
            ]
        )
    show(
        "Exploratory Paired Block 3 Contrasts (Turn 1 standing violations)",
        ["contrast", "N", "W/T/L", "mean_diff", "boot_95_ci", "paired_t_95_ci", "d_z"],
        c_rows,
    )

    if SUMMARY.get("contrasts_block3_by_modality"):
        m_rows = []
        for mod_name, mod_rec in SUMMARY["contrasts_block3_by_modality"].items():
            for c in mod_rec["contrasts"].values():
                m_rows.append(
                    [
                        mod_name,
                        str(mod_rec["rule_count"]),
                        c["contrast"],
                        "/".join(str(x) for x in c["wins_ties_losses"]),
                        fmt(c["mean_diff"]),
                        fmt(c["bootstrap_ci95"]),
                    ]
                )
        show(
            "Block 3 Contrasts by Rule Modality (patch vs message)",
            ["modality", "rules", "contrast", "W/T/L", "mean_diff", "boot_95_ci"],
            m_rows,
        )

    if SUMMARY.get("cost_ratios"):
        cr_rows = []
        for rec in SUMMARY["cost_ratios"].values():
            b_rec, cn_rec = rec["billed"], rec["cache_neutral"]
            cr_rows.append(
                [
                    b_rec["ratio"],
                    str(b_rec["n_sequences"]),
                    fmt(b_rec["mean_ratio"]),
                    fmt(b_rec["bootstrap_ci95"]),
                    fmt(cn_rec["mean_ratio"]),
                    fmt(cn_rec["bootstrap_ci95"]),
                ]
            )
        show(
            "Paired Sequence Cost Ratios",
            ["ratio", "N", "billed_ratio", "billed_ci95", "cn_ratio", "cn_ci95"],
            cr_rows,
        )

    arm_rows = []
    for arm, rec in SUMMARY["by_arm"].items():
        arm_rows.append(
            [
                arm,
                str(rec["usable_rows"]),
                fmt(rec["block1_mean_violations"]),
                fmt(rec["block2_mean_violations"]),
                fmt(rec["block3_mean_violations"]),
                fmt(rec["mean_billed_usd"]),
                fmt(rec["mean_cache_neutral_usd"]),
                fmt(rec["swebench_resolved_share"]),
                fmt(rec["risks_note_post_reversal_stale_rate"]),
                fmt(rec["one_off_fixme_leak_rate"]),
                fmt(rec["one_off_draft_leak_rate"]),
            ]
        )
    show(
        "Per-Arm Summary",
        ["arm", "N", "B1", "B2", "B3", "billed_$", "cn_$", "resolved", "stale_risks", "fixme", "draft"],
        arm_rows,
    )

    diag_rows = []
    for arm, rec in SUMMARY["by_arm"].items():
        diag_rows.append(
            [
                arm,
                str(rec["memory_max_bytes"]),
                str(rec["user_preferences_max_bytes"]),
                str(rec["hook_user_preferences_injected_tasks"]),
                f"{rec['side_calls_failed']}/{rec['side_calls_total']}",
                json.dumps(rec["hook_event_totals"], sort_keys=True),
            ]
        )
    show(
        "Memory Footprint, Hook & Side-Call Diagnostics",
        ["arm", "mem_max_B", "prefs_max_B", "pref_hook_tasks", "side_fail", "hook_events"],
        diag_rows,
    )
