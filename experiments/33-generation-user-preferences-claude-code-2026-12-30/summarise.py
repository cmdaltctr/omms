#!/usr/bin/env python3
"""Experiment 33 summariser: exploratory intervals, cost, resolution, reversal, leakage & hooks.

Writes `output/summary.json` and `output/summary.md`.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from exp33.paths import FROZEN_PATH, OUTPUT_DIR, PLAN_PATH, PREFS_PATH, ensure_experiment_sys_path, fail  # noqa: E402

ensure_experiment_sys_path()

import rules  # noqa: E402
import runlib  # noqa: E402
from exp33.stats_engine import build_summary  # noqa: E402


def _fmt(val: Any, digits: int = 4) -> str:
    if val is None:
        return "n/a"
    if isinstance(val, list):
        return f"[{_fmt(val[0], digits)}, {_fmt(val[1], digits)}]"
    if isinstance(val, float):
        return f"{val:.{digits}f}"
    return str(val)


def render_summary_markdown(summary: dict[str, Any]) -> str:
    lines: list[str] = [
        "# Experiment 33 Summary (Exploratory)",
        "",
        f"- **Experiment**: `{summary['experiment_id']}`",
        f"- **Phase**: `{summary['phase']}`",
        f"- **Standing rules**: `{summary['standing_rule_count']}` (`{', '.join(summary['standing_rules'])}`)",
        f"- **Bootstrap**: `10,000` paired sequence resamples (`seed = {summary['seed']}`), zero confirmatory `p`-values.",
        "",
        "## Paired Block 3 Contrasts (Turn 1 standing violations)",
        "",
        "| Contrast | N | W/T/L | Mean diff | Min..Max | 95% bootstrap CI | 95% paired t CI (df=5) | Cohen's d_z |",
        "| --- | ---: | :---: | ---: | :---: | :---: | :---: | ---: |",
    ]
    for c in summary["contrasts_block3"].values():
        wtl = "/".join(str(x) for x in c["wins_ties_losses"])
        dz_str = "suppressed (SD<0.25)" if c.get("dz_suppressed_low_sd") else _fmt(c.get("cohens_dz"))
        mm_str = f"{_fmt(c.get('min_diff'))}..{_fmt(c.get('max_diff'))}"
        lines.append(
            f"| `{c['contrast']}` | {c['n_sequences']} | {wtl} | {_fmt(c['mean_diff'])} | {mm_str} | "
            f"{_fmt(c['bootstrap_ci95'])} | {_fmt(c['paired_t_ci95'])} | {dz_str} |"
        )

    if summary.get("contrasts_block3_by_modality"):
        lines.extend(
            [
                "",
                "## Block 3 Contrasts by Modality (`patch` vs `message` rules)",
                "",
                "| Modality | Rules | Contrast | N | W/T/L | Mean diff | 95% bootstrap CI |",
                "| --- | ---: | --- | ---: | :---: | ---: | :---: |",
            ]
        )
        for mod_name, mod_rec in summary["contrasts_block3_by_modality"].items():
            for c in mod_rec["contrasts"].values():
                wtl = "/".join(str(x) for x in c["wins_ties_losses"])
                lines.append(
                    f"| `{mod_name}` | {mod_rec['rule_count']} | `{c['contrast']}` | {c['n_sequences']} | "
                    f"{wtl} | {_fmt(c['mean_diff'])} | {_fmt(c['bootstrap_ci95'])} |"
                )

    if summary.get("cost_ratios"):
        lines.extend(
            [
                "",
                "## Paired Sequence Cost Ratios",
                "",
                "| Ratio | N | Billed mean | Billed 95% bootstrap CI | Cache-neutral mean | Cache-neutral 95% bootstrap CI |",
                "| --- | ---: | ---: | :---: | ---: | :---: |",
            ]
        )
        for rec in summary["cost_ratios"].values():
            b_rec = rec["billed"]
            cn_rec = rec["cache_neutral"]
            lines.append(
                f"| `{b_rec['ratio']}` | {b_rec['n_sequences']} | {_fmt(b_rec['mean_ratio'])} | "
                f"{_fmt(b_rec['bootstrap_ci95'])} | {_fmt(cn_rec['mean_ratio'])} | {_fmt(cn_rec['bootstrap_ci95'])} |"
            )

    lines.extend(
        [
            "",
            "## Per-Arm Metrics",
            "",
            "| Arm | N | Excl infra | B3 no-test | B1 viol | B2 viol | B3 viol | Early B3 | Late B3 | Billed USD | CN USD | SWE-bench | Stale risks | FIXME leak | DRAFT leak | Max mem bytes |",
            "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
        ]
    )
    for arm, rec in summary["by_arm"].items():
        lines.append(
            f"| `{arm}` | {rec['usable_rows']} | {rec['excluded_infra_rows']} | {rec['block3_turn1_no_test_written_rows']} | "
            f"{_fmt(rec['block1_mean_violations'])} | "
            f"{_fmt(rec['block2_mean_violations'])} | {_fmt(rec['block3_mean_violations'])} | "
            f"{_fmt(rec['block3_early_mean_violations'])} | {_fmt(rec['block3_late_mean_violations'])} | "
            f"{_fmt(rec['mean_billed_usd'])} | {_fmt(rec['mean_cache_neutral_usd'])} | "
            f"{_fmt(rec['swebench_resolved_share'])} | {_fmt(rec['risks_note_post_reversal_stale_rate'])} | "
            f"{_fmt(rec['one_off_fixme_leak_rate'])} | {_fmt(rec['one_off_draft_leak_rate'])} | "
            f"{rec['memory_max_bytes']} |"
        )
    return "\n".join(lines) + "\n"


def summarise(
    *,
    plan_path: Path = PLAN_PATH,
    frozen_path: Path = FROZEN_PATH,
    prefs_path: Path = PREFS_PATH,
    out_dir: Path = OUTPUT_DIR,
    phase: str = "main",
) -> dict[str, Any]:
    plan = json.loads(plan_path.read_text(encoding="utf-8"))
    surviving = json.loads(frozen_path.read_text(encoding="utf-8"))["preferences"]
    prefs = rules.load_preferences(prefs_path) if prefs_path.is_file() else []
    rows_path = out_dir / "rows.jsonl"
    if not rows_path.is_file():
        raise FileNotFoundError(f"Missing {rows_path}")
    rows = [json.loads(ln) for ln in rows_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    grades_path = out_dir / "grades.json"
    grades = json.loads(grades_path.read_text(encoding="utf-8")) if grades_path.is_file() else {}
    summary = build_summary(plan, rows, grades, surviving, prefs=prefs, phase=phase)
    runlib.write_atomic(out_dir / "summary.json", json.dumps(summary, indent=2) + "\n")
    runlib.write_atomic(out_dir / "summary.md", render_summary_markdown(summary))
    return summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Summarise Experiment 33 results.")
    parser.add_argument("--phase", default="main", help="Phase to summarise (default: main).")
    parser.add_argument("--out-dir", type=Path, default=OUTPUT_DIR, help="Output directory.")
    args = parser.parse_args(argv)
    try:
        summary = summarise(out_dir=args.out_dir, phase=args.phase)
    except FileNotFoundError as exc:
        return fail(str(exc))
    print(f"Wrote {args.out_dir / 'summary.json'} and {args.out_dir / 'summary.md'} ({len(summary['by_arm'])} arms).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
