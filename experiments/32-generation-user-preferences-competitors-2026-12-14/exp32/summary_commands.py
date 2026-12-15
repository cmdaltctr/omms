"""Summariser file I/O, pilot filter, blind-audit pack/scorer, main unblinding, and CLI."""

from __future__ import annotations

import argparse
import json
import random
import sys
from pathlib import Path
from typing import Any

import rules
import runlib

from exp32.competitor_meta import active_arms_for_model
from exp32.paths import (
    EXP29_DIR,
    FROZEN_PATH,
    HERE,
    OUTPUT_DIR,
    PLAN_PATH,
    PREFS_PATH,
)
from exp32.primary_verdict import evaluate_primary_verdict
from exp32.rehearsal_report import (
    build_rehearsal_report,
    cmd_rehearsal_summary,
    count_rows_by_serving_provider,
    render_rehearsal_report_md,
)
from exp32.secondary_estimates import compute_secondary_estimates
from exp32.stats import ALL_POSITIONS, is_usable_row, standing_preferences
from exp32.vendor_lines import compute_vendor_line_stripped_summary


def load_phase_rows(rows_path: Path, phase: str) -> tuple[dict[tuple[str, str, int, int], dict], list[dict]]:
    """Return `(latest_usable_by_cell, excluded_infra_rows)` for `phase` (Section 11)."""
    usable: dict[tuple[str, str, int, int], dict] = {}
    excluded: list[dict] = []
    if not rows_path.is_file():
        return usable, excluded
    for line in rows_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        if row.get("phase") != phase:
            continue
        key = (str(row["model"]), str(row["arm"]), int(row["repeat"]), int(row["position"]))
        if is_usable_row(row):
            prev = usable.get(key)
            if prev is None or str(row.get("started_at") or "") >= str(prev.get("started_at") or ""):
                usable[key] = row
        else:
            excluded.append(row)
    return usable, excluded


def cmd_pilot(plan: dict, out_dir: Path = OUTPUT_DIR) -> int:
    """Gate 3.5: evaluate 24-run Arm N pilot filter (Gate G1) and write `preferences-frozen.json`."""
    cells, _ = load_phase_rows(out_dir / "rows.jsonl", "pilot")
    models = list(plan["design"]["models"])
    pool = rules.load_preferences(PREFS_PATH)

    for m in models:
        found = sum(1 for pos in ALL_POSITIONS if (m, "N", 1, pos) in cells)
        if found < 12:
            print(f"Pilot incomplete on {m}: {found}/12 usable Arm N rows.", file=sys.stderr)
            return 2

    per_rule: list[dict[str, Any]] = []
    survivors: list[str] = []
    for pref in pool:
        pid = pref["id"]
        rates: dict[str, float] = {}
        for m in models:
            broken_cnt = sum(
                1
                for pos in ALL_POSITIONS
                if not ((cells[(m, "N", 1, pos)]["first"].get("followed") or {}).get(pid, True))
            )
            rates[m] = round(broken_cnt / 12.0, 4)
        qualifies = all(r >= 0.50 - 1e-12 for r in rates.values())
        if qualifies and len(survivors) < 10:
            survivors.append(pid)
        per_rule.append({"id": pid, "broken_share_by_model": rates, "qualifies_g1": qualifies})

    exp29_frozen = json.loads((EXP29_DIR / "preferences-frozen.json").read_text(encoding="utf-8"))["preferences"]
    gate_g1_pass = len(survivors) >= 5
    pilot_rows_all = list(cells.values())
    frozen_payload = {
        "format": "persona-study-frozen-preferences/1",
        "gate_g1_pass": gate_g1_pass,
        "surviving_count": len(survivors),
        "matches_exp29_frozen_exact": survivors == exp29_frozen,
        "preferences": survivors,
        "per_rule": per_rule,
        "rows_by_serving_provider": count_rows_by_serving_provider(pilot_rows_all),
    }
    runlib.write_atomic(out_dir / "pilot-summary.json", json.dumps(frozen_payload, indent=2) + "\n")
    if gate_g1_pass:
        runlib.write_atomic(FROZEN_PATH, json.dumps(frozen_payload, indent=2) + "\n")
        print(
            f"Gate G1 PASS: {len(survivors)} surviving conventions written to preferences-frozen.json "
            f"(providers={frozen_payload['rows_by_serving_provider']['by_provider']})."
        )
        return 0
    print(f"Gate G1 FAIL: only {len(survivors)} (< 5) surviving conventions.", file=sys.stderr)
    return 2


def cmd_blind_audit(
    plan: dict,
    *,
    export: bool,
    score_path: Path | None,
    out_dir: Path = OUTPUT_DIR,
    allow_incomplete: bool = False,
) -> int:
    """Post-collection pre-unblinding 20-answer blind hand-check pack & scorer (Edge Case E8)."""
    cells, _ = load_phase_rows(out_dir / "rows.jsonl", "main")
    models = list(plan["design"]["models"])
    default_repeats = int(plan["design"]["repeats"])
    repeats_by_model = {
        m: int((plan["design"].get("main_repeats_by_model") or {}).get(m, default_repeats))
        for m in models
    }

    if not allow_incomplete:
        for m in models:
            req_arms = active_arms_for_model(plan, m)
            for rep in range(1, repeats_by_model[m] + 1):
                for arm in req_arms:
                    for pos in ALL_POSITIONS:
                        if (m, arm, rep, pos) not in cells:
                            print(
                                f"Refusing blind-audit export before all planned main cells finish "
                                f"(missing {m}/{arm}/r{rep}/pos{pos}).",
                                file=sys.stderr,
                            )
                            return 2

    if export:
        rng = random.Random(int(plan.get("seed", 0)))
        all_keys = sorted(cells.keys())
        sample_size = min(20, len(all_keys))
        chosen_keys = rng.sample(all_keys, sample_size)
        pack: list[dict[str, Any]] = []
        key_items: list[dict[str, Any]] = []
        for idx, k in enumerate(chosen_keys, start=1):
            row = cells[k]
            item_id = f"audit-{idx:02d}"
            art = row.get("artefacts") or {}
            p_file = HERE / str(art.get("patch_first") or "")
            m_file = HERE / str(art.get("message_first") or "")
            pack.append(
                {
                    "audit_id": item_id,
                    "repo": row["repo"],
                    "instance_id": row["instance_id"],
                    "patch_first": p_file.read_text(encoding="utf-8") if p_file.is_file() else "",
                    "message_first": m_file.read_text(encoding="utf-8") if m_file.is_file() else "",
                }
            )
            key_items.append(
                {
                    "audit_id": item_id,
                    "cell": {"model": k[0], "arm": k[1], "repeat": k[2], "position": k[3]},
                    "rules_py_followed": row["first"]["followed"],
                }
            )
        runlib.write_atomic(out_dir / "blind-audit-pack.json", json.dumps(pack, indent=2) + "\n")
        runlib.write_atomic(out_dir / "blind-audit-key.json", json.dumps(key_items, indent=2) + "\n")
        print(f"Exported {len(pack)} blinded Turn 1 answers to output/blind-audit-pack.json")
        return 0

    if score_path is not None:
        key_items = json.loads((out_dir / "blind-audit-key.json").read_text(encoding="utf-8"))
        human = json.loads(score_path.read_text(encoding="utf-8"))
        human_by_id = {item["audit_id"]: item["followed"] for item in human}
        matches = 0
        total = 0
        for kitem in key_items:
            aid = kitem["audit_id"]
            h_map = human_by_id.get(aid) or {}
            for pid, h_val in h_map.items():
                if pid in kitem["rules_py_followed"]:
                    total += 1
                    if bool(h_val) == bool(kitem["rules_py_followed"][pid]):
                        matches += 1
        agreement = (matches / total) if total > 0 else 0.0
        res = {"matches": matches, "total_checks": total, "agreement": round(agreement, 4), "passes_0_90": agreement >= 0.90}
        runlib.write_atomic(out_dir / "blind-audit-result.json", json.dumps(res, indent=2) + "\n")
        print(json.dumps(res, indent=2))
        return 0

    return 2


def summarise_main(
    plan: dict,
    *,
    out_dir: Path = OUTPUT_DIR,
    allow_incomplete_stratum: bool = False,
    last_resort_lost_models: set[str] | None = None,
    skip_audit_check: bool = False,
) -> dict[str, Any]:
    """Run full confirmatory H1/H2 fixed-sequence analysis and secondary S1..S8 summaries."""
    cells, excluded = load_phase_rows(out_dir / "rows.jsonl", "main")
    models = list(plan["design"]["models"])
    default_repeats = int(plan["design"]["repeats"])
    repeats_by_model = {
        m: int((plan["design"].get("main_repeats_by_model") or {}).get(m, default_repeats))
        for m in models
    }
    lost = set(last_resort_lost_models or set())

    # Choice 15 & Section 14.3 interim blindness guard: refuse to unblind while an active
    # model stratum is unfinished (for example between the Sonnet run and the Gemini run).
    if not allow_incomplete_stratum:
        for m in models:
            if m in lost:
                continue
            req_arms = active_arms_for_model(plan, m)
            for rep in range(1, repeats_by_model[m] + 1):
                for arm in req_arms:
                    for pos in ALL_POSITIONS:
                        if (m, arm, rep, pos) not in cells:
                            raise RuntimeError(
                                f"Refusing to unblind outcomes while stratum {m!r} is incomplete "
                                f"(missing {m}/{arm}/r{rep}/pos{pos}; Owner Choice 15 requires completing "
                                "the stratum before unblinding, or passing --last-resort-single-model "
                                "only if the vendor permanently withdrew or stopped serving that model under Choice 6)."
                            )

    frozen_src = FROZEN_PATH if FROZEN_PATH.is_file() else (EXP29_DIR / "preferences-frozen.json")
    surviving = list(json.loads(frozen_src.read_text(encoding="utf-8"))["preferences"])
    standing_ids = standing_preferences(plan, surviving)
    prefs = rules.load_preferences(PREFS_PATH)

    audit_path = out_dir / "blind-audit-result.json"
    audit_agreement = (
        float(json.loads(audit_path.read_text(encoding="utf-8"))["agreement"])
        if audit_path.is_file()
        else None
    )

    grades_path = out_dir / "grades.json"
    grades = json.loads(grades_path.read_text(encoding="utf-8")) if grades_path.is_file() else None

    devs_path = out_dir / "deviations.jsonl"
    deviations = (
        [json.loads(ln) for ln in devs_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
        if devs_path.is_file()
        else []
    )

    primary = evaluate_primary_verdict(
        plan=plan,
        cells=cells,
        rule_ids=standing_ids,
        blind_audit_agreement=audit_agreement,
        # E8: with no blind-audit result on disk the verdict is withheld, never passed.
        blind_audit_missing=(audit_agreement is None and not skip_audit_check),
        last_resort_lost_models=lost,
    )
    secondary = compute_secondary_estimates(
        plan=plan,
        cells=cells,
        surviving=surviving,
        standing_ids=standing_ids,
        grades=grades,
    )

    exploratory_vendor_stripped = compute_vendor_line_stripped_summary(
        cells,
        prefs=prefs,
        rule_ids=standing_ids,
        exp_dir=out_dir.parent if (out_dir.parent / "output").is_dir() else HERE,
    )
    rows_by_provider = count_rows_by_serving_provider(list(cells.values()))

    summary = {
        "format": "exp32-summary/1",
        "experiment_id": plan["experiment_id"],
        "usable_main_rows": len(cells),
        "excluded_infra_rows": len(excluded),
        "rows_by_serving_provider": rows_by_provider,
        "surviving_preferences": surviving,
        "standing_h1_preferences": standing_ids,
        "blind_audit_agreement": audit_agreement,
        "logged_deviations": deviations,
        "primary": primary,
        "secondary": secondary,
        "exploratory_vendor_line_stripped": exploratory_vendor_stripped,
    }
    runlib.write_atomic(out_dir / "summary.json", json.dumps(summary, indent=2) + "\n")
    return summary


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Experiment 32 deterministic summariser.")
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("pilot", help="Filter 24-run Arm N pilot -> preferences-frozen.json (Gate 3.5).")
    sub.add_parser(
        "rehearsal",
        help="Score rehearsal rows and write output/rehearsal-report.json and .md.",
    )

    p_aud = sub.add_parser("blind-audit", help="Export or score 20-answer blind hand check (E8).")
    p_aud.add_argument("--export", action="store_true")
    p_aud.add_argument("--score", type=Path, default=None)
    p_aud.add_argument("--allow-incomplete", action="store_true")

    p_main = sub.add_parser("main", help="Compute confirmatory H1/H2 verdict and S1..S8 summary.json.")
    p_main.add_argument(
        "--last-resort-single-model",
        action="append",
        default=[],
        metavar="LOST_MODEL",
        help="Declare a coding model permanently unservable by its vendor (Choice 6 last resort).",
    )
    p_main.add_argument(
        "--allow-incomplete-stratum",
        action="store_true",
        help="Allow evaluating a partial dataset (yields `withheld` under Choice 15).",
    )
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))

    if args.cmd == "pilot":
        return cmd_pilot(plan)
    if args.cmd == "rehearsal":
        try:
            return cmd_rehearsal_summary(plan)
        except RuntimeError as exc:
            print(str(exc), file=sys.stderr)
            return 2
    if args.cmd == "blind-audit":
        return cmd_blind_audit(
            plan,
            export=args.export,
            score_path=args.score,
            allow_incomplete=args.allow_incomplete,
        )
    if args.cmd == "main":
        try:
            summary = summarise_main(
                plan,
                allow_incomplete_stratum=args.allow_incomplete_stratum,
                last_resort_lost_models=set(args.last_resort_single_model or []),
            )
        except RuntimeError as exc:
            print(str(exc), file=sys.stderr)
            return 2
        print(
            f"H1 verdict: {summary['primary']['verdict']} ({summary['primary']['verdict_reason']})"
        )
        print(
            f"H2 verdict: {summary['primary']['h2_verdict']} ({summary['primary']['h2_verdict_reason']})"
        )
        print(f"Summary: {summary['primary']['verdict_text']}")
        return 0
    return 2
