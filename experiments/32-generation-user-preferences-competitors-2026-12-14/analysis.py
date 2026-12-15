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
# # Experiment 32: confirmatory third-party competitor evaluation
# Reads `plan.json`, `output/summary.json`, and `output/rows.jsonl` only. Runs no experiment calls.
# Run `uv run --project experiments --no-sync python experiments/32-generation-user-preferences-competitors-2026-12-14/summarise.py main` first.

# %%
import json
from collections import Counter
from pathlib import Path

try:
    _ROOT = Path(__file__).resolve().parent
except NameError:
    _ROOT = Path.cwd()

OUT = _ROOT / "output"
PLAN = json.loads((_ROOT / "plan.json").read_text(encoding="utf-8")) if (_ROOT / "plan.json").is_file() else {}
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
    if isinstance(x, float) and 0 < abs(x) < 10**-digits:
        return f"{x:.2e}"
    return f"{x:.{digits}f}" if isinstance(x, float) else str(x)


def show(title, head, body):
    widths = [max(len(str(v)) for v in col) for col in zip(head, *body)] if body else [len(h) for h in head]
    line = lambda row: "  ".join(str(v).ljust(w) for v, w in zip(row, widths))
    print(f"\n=== {title} ===\n" + line(head) + "\n" + "  ".join("-" * w for w in widths))
    for r in body:
        print(line(r))


def primary_stage_rows(summary: dict, plan: dict) -> list[list[str]]:
    """Build primary H1 (competitor IUT) and secondary H2 (R vs R0 ablation) rows per Choice 10."""
    prim = summary["primary"]
    structure = (plan.get("owner_choices") or {}).get(
        "choice_10_test_structure",
        prim.get("test_structure", "fixed_sequence_iut_then_r0"),
    )
    rows_out: list[list[str]] = []
    for target, comp in (prim.get("h1_components") or {}).items():
        outcome_rec = (prim.get("three_outcome_by_competitor") or {}).get(target) or {}
        rows_out.append(
            [
                "H1 (IUT)",
                comp["contrast"],
                str(comp["n_sequences"]),
                "/".join(str(x) for x in comp["wins_ties_losses"]),
                fmt(comp["mean_diff"]),
                fmt(comp["stratified_bootstrap_ci95"]),
                fmt(comp["descriptive_paired_t_ci95"]),
                fmt(comp.get("exact_sign_flip_p"), 6),
                f"{outcome_rec.get('outcome', 'n/a')} ({outcome_rec.get('status', 'n/a')})",
            ]
        )

    if structure == "fixed_sequence_iut_then_r0" and prim.get("h2_r_vs_r0_ablation"):
        h2 = prim["h2_r_vs_r0_ablation"]
        h2_verdict = str(prim.get("h2_verdict") or "n/a")
        if h2_verdict == "pass" or h2_verdict.startswith("single-model ("):
            reading = "PASS"
        elif h2_verdict == "fail (gated by H1)":
            reading = "FAIL (gated by H1)"
        elif h2_verdict.startswith("withheld"):
            reading = f"WITHHELD ({h2_verdict})"
        else:
            reading = "FAIL (added benefit of userPreferences over user-profile not shown)"
        rows_out.append(
            [
                "H2 (ablation)",
                h2["contrast"],
                str(h2["n_sequences"]),
                "/".join(str(x) for x in h2["wins_ties_losses"]),
                fmt(h2["mean_diff"]),
                fmt(h2["stratified_bootstrap_ci95"]),
                fmt(h2["descriptive_paired_t_ci95"]),
                fmt(h2.get("exact_sign_flip_p"), 6),
                reading,
            ]
        )
    return rows_out


# %%
if SUMMARY is None:
    counts = Counter((r.get("phase"), r.get("model"), r.get("arm"), r.get("status")) for r in ROWS)
    print("output/summary.json not generated yet (study unblinding has not run).")
    if counts:
        show(
            "Collected rows (outcomes hidden)",
            ["phase", "model", "arm", "status", "count"],
            [[p, m, a, s, str(n)] for (p, m, a, s), n in sorted(counts.items())],
        )
else:
    prim = SUMMARY["primary"]
    print(f"Primary H1 verdict: {prim['verdict']} ({prim['verdict_reason']})")
    print(f"Secondary H2 verdict: {prim.get('h2_verdict', 'n/a')} ({prim.get('h2_verdict_reason', 'n/a')})")
    if prim.get("verdict_text"):
        print(f"Verdict summary: {prim['verdict_text']}")
    print(f"Test structure (Choice 10): {prim['test_structure']}")
    print(f"Strongest empirical competitor: {prim.get('strongest_empirical_competitor')}")

    show(
        "Primary Confirmatory Analysis (Block 3 Turn 1 standing violations)",
        ["stage", "contrast", "N", "W/T/L", "mean_diff", "boot_95_ci", "paired_t_95_ci", "sign_flip_p", "reading"],
        primary_stage_rows(SUMMARY, PLAN),
    )

    sec = SUMMARY["secondary"]
    sec_rows = []
    for key, c in sorted((sec.get("secondary_contrasts") or {}).items()):
        sec_rows.append(
            [
                c["contrast"],
                str(c["n_sequences"]),
                "/".join(str(x) for x in c["wins_ties_losses"]),
                fmt(c["mean_diff"]),
                fmt(c["stratified_bootstrap_ci95"]),
                fmt(c["descriptive_paired_t_ci95"]),
            ]
        )
    for key, c in sorted((sec.get("vendor_default_contrasts_sonnet") or {}).items()):
        sec_rows.append(
            [
                f"{c['contrast']} (Sonnet)",
                str(c["n_sequences"]),
                "/".join(str(x) for x in c["wins_ties_losses"]),
                fmt(c["mean_diff"]),
                fmt(c["stratified_bootstrap_ci95"]),
                fmt(c["descriptive_paired_t_ci95"]),
            ]
        )
    show(
        "Secondary Contrasts (point estimates & 95% intervals only; zero p-values)",
        ["contrast", "N", "W/T/L", "mean_diff", "boot_95_ci", "paired_t_95_ci"],
        sec_rows,
    )

    s1 = (sec.get("S1_cost_and_tokens") or {}).get("by_arm") or {}
    s4 = sec.get("S4_block3_oracle_gain_share") or {}
    s5 = sec.get("S5_swebench_resolved") or {}
    s8 = sec.get("S8_footprint_and_reliability") or {}
    b3 = sec.get("block3_mean_violations_by_arm") or {}
    arm_overview = []
    for arm in sorted(s1):
        arm_overview.append(
            [
                arm,
                fmt(b3.get(arm)),
                fmt(s4.get(arm)),
                fmt(s1[arm].get("mean_cache_neutral_usd")),
                fmt(s1[arm].get("mean_billed_usd")),
                fmt((s5.get(arm) or {}).get("resolved_share")),
                fmt((s8.get(arm) or {}).get("side_call_failure_share")),
                fmt((s8.get(arm) or {}).get("memory_step_failure_cell_share")),
                "YES" if (s8.get(arm) or {}).get("degraded_e10") else "no",
            ]
        )
    show(
        "Arm Summary (Block 3 violations, S4 oracle share, S1 cost, S5 SWE-bench, S8 E10 health)",
        ["arm", "b3_viol", "s4_gain", "cache_neutral_$", "billed_$", "s5_resolved", "side_fail", "mem_fail", "degraded"],
        arm_overview,
    )

    prov_summary = (SUMMARY.get("rows_by_serving_provider") or {}).get("by_provider") or {}
    if prov_summary:
        show(
            "Rows by Serving Provider",
            ["provider", "rows"],
            [[p, str(n)] for p, n in sorted(prov_summary.items())],
        )

    vs = SUMMARY.get("exploratory_vendor_line_stripped") or {}
    vs_by_arm = vs.get("by_arm") or {}
    if vs_by_arm:
        vs_rows = []
        for arm in sorted(vs_by_arm):
            rec = vs_by_arm[arm]
            vs_rows.append(
                [
                    arm,
                    f"{rec['messages_with_vendor_lines']}/{rec['n_tasks']}",
                    str(rec["total_vendor_lines_removed"]),
                    fmt(rec.get("raw_mean_violations_block3")),
                    fmt(rec.get("stripped_mean_violations_block3")),
                    fmt(rec.get("delta_block3_stripped_minus_raw")),
                ]
            )
        show(
            "Exploratory Only: Vendor-Line-Stripped Block 3 Turn 1 Violations (Not Primary Outcome)",
            ["arm", "msgs_with_vendor", "lines_removed", "raw_b3_viol", "stripped_b3_viol", "delta"],
            vs_rows,
        )
