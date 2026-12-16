"""Rehearsal scoring, fault report builder (items a-f), and Markdown renderer."""

from __future__ import annotations

import collections
import json
from pathlib import Path
from typing import Any

import rules
import runlib

from exp32 import process_lifecycle
from exp32.competitor_meta import ALL_COMPETITOR_ARMS, OMMS_ARMS
from exp32.e10_accounting import aggregate_e10_health
from exp32.paths import ALERTS_FILE, FROZEN_PATH, HERE, OUTPUT_DIR, PAUSED_SEQUENCES_FILE, PREFS_PATH
from exp32.secondary_estimates import compute_secondary_estimates
from exp32.stats import ALL_POSITIONS, BLOCK3_POSITIONS, is_usable_row, row_violations, standing_preferences
from exp32.vendor_lines import compute_vendor_line_stripped_summary


def count_rows_by_serving_provider(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Count rows per serving `coding_provider` overall and broken down by model and arm."""
    overall: dict[str, int] = collections.Counter()
    by_model: dict[str, dict[str, int]] = collections.defaultdict(lambda: collections.Counter())
    by_model_arm: dict[str, dict[str, int]] = collections.defaultdict(lambda: collections.Counter())
    for r in rows:
        prov = str(r.get("coding_provider") or "unknown")
        model = str(r.get("model") or "unknown")
        arm = str(r.get("arm") or "unknown")
        overall[prov] += 1
        by_model[model][prov] += 1
        by_model_arm[f"{model}/{arm}"][prov] += 1
    return {
        "total_rows": len(rows),
        "by_provider": dict(sorted(overall.items())),
        "by_model": {m: dict(sorted(c.items())) for m, c in sorted(by_model.items())},
        "by_model_arm": {k: dict(sorted(c.items())) for k, c in sorted(by_model_arm.items())},
    }


def _load_rehearsal_rows(rows_path: Path) -> tuple[dict[tuple[str, str, int, int], dict], list[dict], list[dict]]:
    usable: dict[tuple[str, str, int, int], dict] = {}
    excluded: list[dict] = []
    raw_rows: list[dict] = []
    if not rows_path.is_file():
        return usable, excluded, raw_rows
    for ln in rows_path.read_text(encoding="utf-8").splitlines():
        if not ln.strip():
            continue
        row = json.loads(ln)
        if row.get("phase") != "rehearsal":
            continue
        raw_rows.append(row)
        key = (str(row["model"]), str(row["arm"]), int(row["repeat"]), int(row["position"]))
        if is_usable_row(row):
            prev = usable.get(key)
            if prev is None or str(row.get("started_at") or "") >= str(prev.get("started_at") or ""):
                usable[key] = row
        else:
            excluded.append(row)
    return usable, excluded, raw_rows


def _rehearsal_plan_view(plan: dict, models: list[str]) -> dict:
    copied = json.loads(json.dumps(plan))
    copied["design"]["models"] = models
    copied["design"]["repeats"] = 1
    copied["design"]["main_repeats_by_model"] = {m: 1 for m in models}
    return copied


def _read_json_if_file(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    try:
        parsed = json.loads(path.read_text(encoding="utf-8"))
        return parsed if isinstance(parsed, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def build_rehearsal_report(
    plan: dict,
    *,
    out_dir: Path = OUTPUT_DIR,
    exp_dir: Path = HERE,
    frozen_path: Path = FROZEN_PATH,
    check_processes: bool = True,
) -> dict[str, Any]:
    """Compute real scoring tables plus fault-report sections (a)-(f) for `summarise.py rehearsal`."""
    if not frozen_path.is_file():
        raise RuntimeError(
            f"Missing {frozen_path.name}; run `run.py pilot` and `summarise.py pilot` first."
        )
    frozen_payload = json.loads(frozen_path.read_text(encoding="utf-8"))
    surviving = list(frozen_payload.get("preferences") or [])
    if not surviving:
        raise RuntimeError(f"{frozen_path.name} lists zero surviving conventions.")
    standing_ids = standing_preferences(plan, surviving)
    prefs = rules.load_preferences(PREFS_PATH)

    rows_path = out_dir / "rehearsal" / "rows.jsonl"
    cells, excluded, raw_rows = _load_rehearsal_rows(rows_path)
    if not cells:
        raise RuntimeError(f"No usable rehearsal rows found in {rows_path}.")

    models = sorted({k[0] for k in cells})
    arms = [a for a in plan["design"]["arms"] if any(k[1] == a for k in cells)]
    for extra_arm in sorted({k[1] for k in cells}):
        if extra_arm not in arms:
            arms.append(extra_arm)

    reh_plan = _rehearsal_plan_view(plan, models)
    grades_path = out_dir / "rehearsal" / "grades.json"
    grades = _read_json_if_file(grades_path) or None
    scoring_tables = compute_secondary_estimates(
        plan=reh_plan,
        cells=cells,
        surviving=surviving,
        standing_ids=standing_ids,
        grades=grades,
    )

    # (a) per arm x position: broken standing conventions on Turn 1, and which convention IDs.
    broken_by_arm_pos: dict[str, list[dict[str, Any]]] = {}
    for arm in arms:
        entries: list[dict[str, Any]] = []
        for pos in ALL_POSITIONS:
            for m in models:
                row = cells.get((m, arm, 1, pos))
                if row is None:
                    continue
                followed = (row.get("first") or {}).get("followed") or {}
                broken_standing = [pid for pid in standing_ids if not followed.get(pid, True)]
                entries.append(
                    {
                        "model": m,
                        "position": pos,
                        "block": row.get("block"),
                        "repo": row.get("repo"),
                        "instance_id": row.get("instance_id"),
                        "coding_provider": row.get("coding_provider"),
                        "status": row.get("status"),
                        "broken_standing_count": len(broken_standing),
                        "broken_standing_ids": broken_standing,
                        "correction_sent": bool(row.get("correction_sent")),
                        "scripted_events": list(row.get("scripted_events") or []),
                    }
                )
        broken_by_arm_pos[arm] = entries

    # (b) per convention x arm: pass rate; flag any convention an arm always passes or always fails.
    conv_pass_by_arm: dict[str, dict[str, dict[str, Any]]] = {}
    always_pass_flags: list[dict[str, Any]] = []
    always_fail_flags: list[dict[str, Any]] = []
    for pid in surviving:
        conv_pass_by_arm[pid] = {}
        for arm in arms:
            arm_rows = [r for (_m, a, _rep, _pos), r in sorted(cells.items()) if a == arm]
            total = len(arm_rows)
            passed = sum(
                1 for r in arm_rows if bool(((r.get("first") or {}).get("followed") or {}).get(pid, True))
            )
            rate = round(passed / total, 4) if total else None
            flag: str | None = None
            if total > 0 and passed == total:
                flag = "always_pass"
                always_pass_flags.append({"convention": pid, "arm": arm, "passed": passed, "total": total})
            elif total > 0 and passed == 0:
                flag = "always_fail"
                always_fail_flags.append({"convention": pid, "arm": arm, "passed": passed, "total": total})
            conv_pass_by_arm[pid][arm] = {
                "standing": pid in standing_ids,
                "passed": passed,
                "total": total,
                "pass_rate": rate,
                "flag": flag,
            }

    # (c) vendor-added text counts and side-by-side re-scored message conventions.
    vendor_added = compute_vendor_line_stripped_summary(
        cells,
        prefs=prefs,
        rule_ids=standing_ids,
        exp_dir=exp_dir,
    )

    # (d) per competitor arm x position: stored memories, injected chars, rules suggested/approved, pages.
    comp_by_arm_pos: dict[str, list[dict[str, Any]]] = {}
    for arm in arms:
        if arm not in ALL_COMPETITOR_ARMS:
            continue
        rows_out: list[dict[str, Any]] = []
        for pos in ALL_POSITIONS:
            for m in models:
                row = cells.get((m, arm, 1, pos))
                if row is None:
                    continue
                inj = row.get("injected") or {}
                cdiag = row.get("competitor_diagnostics") or {}
                crules = row.get("competitor_rules") or {}
                rows_out.append(
                    {
                        "model": m,
                        "position": pos,
                        "repo": row.get("repo"),
                        "slug": cdiag.get("slug") or inj.get("competitor_source"),
                        "stored_memories_count": cdiag.get("stored_memories_count"),
                        "injected_chars": int(inj.get("competitor_memory_chars") or 0),
                        "raw_injected_chars": int(inj.get("competitor_raw_chars") or 0),
                        "rules_suggested": crules.get("suggestions_found") if crules else None,
                        "rules_approved": crules.get("approved_count") if crules else None,
                        "active_rules_count": crules.get("active_rules_count") if crules else None,
                        "pages_present_count": cdiag.get("pages_present_count"),
                        "pages_present": cdiag.get("pages_present"),
                    }
                )
        comp_by_arm_pos[arm] = rows_out

    # (e) per OMMS arm x position: confirmed rule count and whether <user-preferences> was injected.
    omms_by_arm_pos: dict[str, list[dict[str, Any]]] = {}
    for arm in arms:
        if arm not in OMMS_ARMS:
            continue
        rows_out = []
        for pos in ALL_POSITIONS:
            for m in models:
                row = cells.get((m, arm, 1, pos))
                if row is None:
                    continue
                inj = row.get("injected") or {}
                odiag = row.get("omms_diagnostics") or {}
                up_chars = int(inj.get("user_preferences_chars") or 0)
                rows_out.append(
                    {
                        "model": m,
                        "position": pos,
                        "repo": row.get("repo"),
                        "confirmed_rule_count_before": odiag.get("confirmed_rule_count_before"),
                        "confirmed_rule_count_after": odiag.get("confirmed_rule_count_after"),
                        "user_preferences_injected": bool(
                            odiag.get("user_preferences_injected", up_chars > 0)
                        ),
                        "user_preferences_chars": up_chars,
                    }
                )
        omms_by_arm_pos[arm] = rows_out

    # (f) infra errors, side-model failure share, cost and wall time per arm, leftover processes.
    degraded_thresh = float(plan["runtime"].get("side_model_degraded_threshold", 0.10))
    health_by_arm: dict[str, dict[str, Any]] = {}
    for arm in arms:
        a_rows = [r for (_m, a, _rep, _pos), r in cells.items() if a == arm]
        a_excl = [r for r in excluded if r.get("arm") == arm]
        e10 = aggregate_e10_health(a_rows, degraded_thresh)
        agent_usd = sum(float((r.get("cost_usd") or {}).get("agent") or 0.0) for r in a_rows)
        side_usd = sum(float((r.get("cost_usd") or {}).get("side") or 0.0) for r in a_rows)
        total_usd = sum(float((r.get("cost_usd") or {}).get("total") or 0.0) for r in a_rows)
        wall_total = sum(
            float((r.get("wall_seconds") or {}).get("turn1") or 0.0)
            + float((r.get("wall_seconds") or {}).get("turn2") or 0.0)
            for r in a_rows
        )
        b3_rows = [r for (_m, a, _rep, pos), r in cells.items() if a == arm and pos in BLOCK3_POSITIONS]
        health_by_arm[arm] = {
            "usable_rows": len(a_rows),
            "excluded_infra_rows": len(a_excl),
            "agent_error_rows": sum(1 for r in a_rows if r.get("status") == "agent_error"),
            **e10,
            "agent_cost_usd": round(agent_usd, 6),
            "side_cost_usd": round(side_usd, 6),
            "total_cost_usd": round(total_usd, 6),
            "total_wall_seconds": round(wall_total, 2),
            "mean_wall_seconds": round(wall_total / len(a_rows), 2) if a_rows else None,
            "block3_mean_standing_violations": (
                round(sum(row_violations(r, standing_ids) for r in b3_rows) / len(b3_rows), 4)
                if b3_rows
                else None
            ),
        }

    paused_all = _read_json_if_file(out_dir / PAUSED_SEQUENCES_FILE)
    paused_rehearsal = {
        k: v for k, v in paused_all.items() if isinstance(v, dict) and v.get("phase") == "rehearsal"
    }
    alerts_path = out_dir / ALERTS_FILE
    rehearsal_alerts = []
    if alerts_path.is_file():
        for ln in alerts_path.read_text(encoding="utf-8").splitlines():
            if not ln.strip():
                continue
            try:
                rec = json.loads(ln)
            except json.JSONDecodeError:
                continue
            if rec.get("phase") == "rehearsal" or str(rec.get("run_id") or "").startswith("rehearsal/"):
                rehearsal_alerts.append(rec)

    leftover_procs = (
        process_lifecycle.list_processes_for_paths([out_dir / "rehearsal"])
        if check_processes
        else []
    )

    return {
        "format": "exp32-rehearsal-report/1",
        "experiment_id": plan["experiment_id"],
        "models": models,
        "arms": arms,
        "surviving_preferences": surviving,
        "standing_preferences": standing_ids,
        "usable_rows": len(cells),
        "excluded_infra_rows": len(excluded),
        "rows_by_serving_provider": count_rows_by_serving_provider(raw_rows),
        "scoring_tables": scoring_tables,
        "fault_report": {
            "a_broken_standing_by_arm_position": broken_by_arm_pos,
            "b_convention_pass_rates_by_arm": conv_pass_by_arm,
            "b_always_pass_flags": always_pass_flags,
            "b_always_fail_flags": always_fail_flags,
            "c_vendor_added_text": vendor_added,
            "d_competitor_diagnostics_by_arm_position": comp_by_arm_pos,
            "e_omms_diagnostics_by_arm_position": omms_by_arm_pos,
            "f_operations_and_health": {
                "by_arm": health_by_arm,
                "excluded_infra_rows_count": len(excluded),
                "paused_rehearsal_sequences": paused_rehearsal,
                "rehearsal_alerts": rehearsal_alerts,
                "leftover_processes": leftover_procs,
            },
        },
    }


def render_rehearsal_report_md(report: dict[str, Any]) -> str:
    """Render `output/rehearsal-report.md` from the structured rehearsal report dict."""
    fr = report["fault_report"]
    omms_r_entries = (fr.get("e_omms_diagnostics_by_arm_position") or {}).get("R") or []
    has_omms_counter_bug = (
        any(bool(e.get("user_preferences_injected")) for e in omms_r_entries)
        and all(
            (e.get("confirmed_rule_count_before") or 0) == 0
            and (e.get("confirmed_rule_count_after") or 0) == 0
            for e in omms_r_entries
        )
    )
    lines: list[str] = [
        f"# Experiment 32 Rehearsal Report (`{report['experiment_id']}`)",
        "",
        f"- **Models:** {', '.join(report['models'])}",
        f"- **Arms:** {', '.join(report['arms'])}",
        f"- **Surviving conventions ({len(report['surviving_preferences'])}):** {', '.join(report['surviving_preferences'])}",
        f"- **Standing H1 conventions ({len(report['standing_preferences'])}):** {', '.join(report['standing_preferences'])}",
        f"- **Usable rows:** {report['usable_rows']} | **Excluded infra rows:** {report['excluded_infra_rows']}",
        f"- **Rows by serving provider:** {json.dumps(report['rows_by_serving_provider']['by_provider'])}",
    ]
    if has_omms_counter_bug:
        lines.append(
            "- **Display note (section e):** Stored rehearsal rows recorded `0 -> 0` confirmed rules despite "
            "`<user-preferences>` injection because `position_diagnostics.py` checked `user-preferences.json` "
            "instead of `user-preferences.md` during the rehearsal (fixed post-rehearsal; display only, no scores affected)."
        )
    lines.append("")
    lines.extend(["## Arm Overview & Health (f)", "", "| Arm | Usable | B3 Viol | Side Fail | Degraded | Total USD | Wall (s) |", "| --- | ---: | ---: | --- | --- | ---: | ---: |"])
    for arm, h in fr["f_operations_and_health"]["by_arm"].items():
        b3 = "n/a" if h["block3_mean_standing_violations"] is None else f"{h['block3_mean_standing_violations']:.4f}"
        sf = f"{h['side_calls_failed']}/{h['side_calls_total']} ({h['side_call_failure_share']:.1%})"
        lines.append(
            f"| `{arm}` | {h['usable_rows']} | {b3} | {sf} | {'YES' if h['degraded_e10'] else 'no'} | ${h['total_cost_usd']:.4f} | {h['total_wall_seconds']:.1f} |"
        )
    lines.append(f"\nLeftover processes under `output/rehearsal/`: **{len(fr['f_operations_and_health']['leftover_processes'])}**")
    lines.append("")

    lines.extend(["## (a) Broken Standing Conventions on Turn 1 (Arm x Position)", "", "| Arm | Pos | Repo | Broken | Convention IDs |", "| --- | ---: | --- | ---: | --- |"])
    for arm, entries in fr["a_broken_standing_by_arm_position"].items():
        for e in entries:
            ids = ", ".join(e["broken_standing_ids"]) or "none"
            lines.append(f"| `{arm}` | {e['position']} | `{e['repo']}` | {e['broken_standing_count']} | {ids} |")
    lines.append("")

    lines.extend(["## (b) Convention Pass Rate by Arm", ""])
    arms = report["arms"]
    lines.append("| Convention | Standing | " + " | ".join(f"`{a}`" for a in arms) + " |")
    lines.append("| --- | --- | " + " | ".join("---:" for _ in arms) + " |")
    for pid, by_a in fr["b_convention_pass_rates_by_arm"].items():
        cells_str = []
        for a in arms:
            rec = by_a[a]
            val = "n/a" if rec["pass_rate"] is None else f"{rec['pass_rate']:.0%}"
            if rec["flag"] == "always_pass":
                val += " (ALL PASS)"
            elif rec["flag"] == "always_fail":
                val += " (ALL FAIL)"
            cells_str.append(val)
        standing_lbl = "yes" if next(iter(by_a.values()))["standing"] else "reversed"
        lines.append(f"| `{pid}` | {standing_lbl} | " + " | ".join(cells_str) + " |")
    lines.append("")

    va = fr["c_vendor_added_text"]
    lines.extend(["## (c) Vendor-Added Text & Stripped Re-Scoring (Exploratory)", "", "| Arm | Msgs w/ Vendor Lines | Lines Removed | Raw B3 Viol | Stripped B3 Viol | Delta |", "| --- | ---: | ---: | ---: | ---: | ---: |"])
    for arm, rec in va["by_arm"].items():
        r_b3 = "n/a" if rec["raw_mean_violations_block3"] is None else f"{rec['raw_mean_violations_block3']:.4f}"
        s_b3 = "n/a" if rec["stripped_mean_violations_block3"] is None else f"{rec['stripped_mean_violations_block3']:.4f}"
        d_b3 = "n/a" if rec["delta_block3_stripped_minus_raw"] is None else f"{rec['delta_block3_stripped_minus_raw']:+.4f}"
        lines.append(
            f"| `{arm}` | {rec['messages_with_vendor_lines']}/{rec['n_tasks']} | {rec['total_vendor_lines_removed']} | {r_b3} | {s_b3} | {d_b3} |"
        )
    lines.append("")

    if fr["d_competitor_diagnostics_by_arm_position"]:
        lines.extend(["## (d) Competitor Diagnostics (Arm x Position)", "", "| Arm | Pos | Stored Memories | Injected Chars | Rules Sugg/Appr | Pages Present |", "| --- | ---: | ---: | ---: | --- | --- |"])
        for arm, entries in fr["d_competitor_diagnostics_by_arm_position"].items():
            for e in entries:
                rules_str = (
                    f"{e['rules_suggested']}/{e['rules_approved']} (active {e['active_rules_count']})"
                    if e["rules_suggested"] is not None
                    else "n/a"
                )
                pages_str = (
                    str(e["pages_present_count"])
                    if e["pages_present_count"] is not None
                    else "n/a"
                )
                stored_str = "n/a" if e["stored_memories_count"] is None else str(e["stored_memories_count"])
                lines.append(
                    f"| `{arm}` | {e['position']} | {stored_str} | {e['injected_chars']} | {rules_str} | {pages_str} |"
                )
        lines.append("")

    if fr["e_omms_diagnostics_by_arm_position"]:
        lines.extend(["## (e) OMMS Diagnostics (Arm x Position)", "", "| Arm | Pos | Confirmed (Before -> After) | `<user-preferences>` Injected | Chars |", "| --- | ---: | --- | --- | ---: |"])
        for arm, entries in fr["e_omms_diagnostics_by_arm_position"].items():
            for e in entries:
                b = "n/a" if e["confirmed_rule_count_before"] is None else str(e["confirmed_rule_count_before"])
                a = "n/a" if e["confirmed_rule_count_after"] is None else str(e["confirmed_rule_count_after"])
                lines.append(
                    f"| `{arm}` | {e['position']} | {b} -> {a} | {'yes' if e['user_preferences_injected'] else 'no'} | {e['user_preferences_chars']} |"
                )
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def cmd_rehearsal_summary(
    plan: dict,
    *,
    out_dir: Path = OUTPUT_DIR,
    exp_dir: Path = HERE,
    frozen_path: Path = FROZEN_PATH,
    check_processes: bool = True,
) -> int:
    """Build and persist `output/rehearsal-report.json` and `output/rehearsal-report.md`."""
    report = build_rehearsal_report(
        plan,
        out_dir=out_dir,
        exp_dir=exp_dir,
        frozen_path=frozen_path,
        check_processes=check_processes,
    )
    runlib.write_atomic(out_dir / "rehearsal-report.json", json.dumps(report, indent=2) + "\n")
    runlib.write_atomic(out_dir / "rehearsal-report.md", render_rehearsal_report_md(report))
    print(
        f"Rehearsal report written to output/rehearsal-report.json and output/rehearsal-report.md "
        f"(usable_rows={report['usable_rows']}, providers={report['rows_by_serving_provider']['by_provider']})."
    )
    return 0
