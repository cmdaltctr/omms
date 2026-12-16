"""Gate 3.6 / Edge Case E5 deterministic probe budget evaluator and CLI command."""

from __future__ import annotations

import collections
import json
from pathlib import Path
from typing import Any

import runlib

from exp32.competitor_meta import STATEFUL_ARMS, active_arms_for_model
from exp32.paths import OUTPUT_DIR


def evaluate_probe_budget(
    *,
    probe_rows: list[dict],
    plan: dict,
    spent_by_provider: dict[str, float],
    safety_margin: float = 1.25,
) -> dict[str, Any]:
    """Deterministic Gate 3.6 / Section 14.2 (Edge Case E5) budget fallback evaluator.

    Protected arms (`R`, `R0`, and qualifying `C1`, `C2` for Choice 10 fixed-sequence H1 -> H2)
    are never dropped. Applies the registered narrowing order without inspecting outcomes:
      1. `full_design`: all active arms and 6 repeats on both models
      2. `drop_vendor_default_arms`: drop secondary `C1d` and `C2d`
      3. `drop_arm_n`: drop `Arm N` on any over-ceiling model (or both)
      4. `drop_arm_n_and_o`: also drop `Arm O` on any over-ceiling model (or both)
      5. `reduce_repeats_to_3`: run first 3 balanced cyclic permutations (Repeats 1..3)
      6. `stop_budget_insufficient`: refuse to start main run
    """
    bcfg = plan["budget"]
    comb_limit = float(bcfg["ceiling_usd"])
    prov_limits = {k: float(v) for k, v in (bcfg.get("provider_ceilings_usd") or {}).items()}
    rate = plan["rate_card"]
    tasks_per_seq = len(plan["design"]["repositories"]) * int(plan["design"]["tasks_per_block"])

    by_cell: dict[tuple[str, str], list[dict]] = collections.defaultdict(list)
    for r in probe_rows:
        if r.get("status") in ("ok", "agent_error") and r.get("cost_usd"):
            by_cell[(r["model"], r["arm"])].append(r)

    fallback_est = bcfg.get("fallback_task_cost_estimate_usd") or {}

    def cell_cost_per_task(model: str, arm: str) -> dict[str, float]:
        agent_prov = runlib.model_provider(model, rate)
        rows = by_cell.get((model, arm)) or []
        if rows:
            per_prov: dict[str, float] = collections.defaultdict(float)
            for row in rows:
                c = row["cost_usd"]
                c_prov = str(row.get("coding_provider") or agent_prov)
                per_prov[c_prov] += float(c.get("agent") or 0.0)
                side_by_p = c.get("side_by_provider") or {}
                if side_by_p:
                    for sp, sv in side_by_p.items():
                        per_prov[sp] += float(sv or 0.0)
                else:
                    per_prov["openrouter"] += float(c.get("side") or c.get("capture") or 0.0)
            return {p: (tot / len(rows)) * safety_margin for p, tot in per_prov.items()}
        est_agent = float(fallback_est.get(model, 0.35)) * safety_margin
        out = {agent_prov: est_agent}
        if arm in STATEFUL_ARMS:
            out["openrouter"] = out.get("openrouter", 0.0) + float(fallback_est.get("side", 0.003)) * safety_margin
        return out

    full_reps = int(plan["design"]["repeats"])
    candidates = [
        ("full_design", set(), full_reps),
        ("drop_vendor_default_arms", {"C1d", "C2d"}, full_reps),
        ("drop_arm_n", {"C1d", "C2d", "N"}, full_reps),
        ("drop_arm_n_and_o", {"C1d", "C2d", "N", "O"}, full_reps),
        ("reduce_repeats_to_3", {"C1d", "C2d", "N", "O"}, 3),
    ]

    evaluations: list[dict[str, Any]] = []
    chosen: dict[str, Any] | None = None

    for name, drop_arms, reps in candidates:
        proj_prov: dict[str, float] = collections.defaultdict(float, spent_by_provider)
        total_runs = 0
        for model in plan["design"]["models"]:
            arms = [a for a in active_arms_for_model(plan, model) if a not in drop_arms]
            for arm in arms:
                total_runs += reps * tasks_per_seq
                per_task = cell_cost_per_task(model, arm)
                for prov, usd in per_task.items():
                    proj_prov[prov] += usd * reps * tasks_per_seq
        proj_combined = sum(proj_prov.values())
        fits_combined = proj_combined <= comb_limit + 1e-9
        fits_providers = all(
            proj_prov.get(p, 0.0) <= cap + 1e-9 for p, cap in prov_limits.items()
        )
        rec = {
            "option": name,
            "dropped_arms": sorted(drop_arms),
            "repeats": reps,
            "planned_main_runs": total_runs,
            "projected_by_provider_usd": {k: round(v, 4) for k, v in sorted(proj_prov.items())},
            "projected_combined_usd": round(proj_combined, 4),
            "fits": fits_combined and fits_providers,
        }
        evaluations.append(rec)
        if chosen is None and rec["fits"]:
            chosen = rec

    if chosen is None:
        return {
            "decision": "stop_budget_insufficient",
            "requires_amendment": True,
            "safety_margin": safety_margin,
            "evaluations": evaluations,
        }
    return {
        "decision": chosen["option"],
        "requires_amendment": chosen["option"] != "full_design",
        "selected": chosen,
        "safety_margin": safety_margin,
        "evaluations": evaluations,
    }


def _load_cost_sample_rows(out_dir: Path) -> tuple[list[dict], dict[str, dict[str, Any]]]:
    """Load probe rows from `rows.jsonl` and supplement missing (model, arm) cells from rehearsal rows."""
    rows_path = out_dir / "rows.jsonl"
    probe_rows = (
        [
            json.loads(ln)
            for ln in rows_path.read_text(encoding="utf-8").splitlines()
            if ln.strip() and json.loads(ln).get("phase") == "probe"
        ]
        if rows_path.is_file()
        else []
    )
    probe_cells = {
        (r["model"], r["arm"])
        for r in probe_rows
        if r.get("status") in ("ok", "agent_error") and r.get("cost_usd")
    }

    rehearsal_path = out_dir / "rehearsal" / "rows.jsonl"
    rehearsal_rows = (
        [
            json.loads(ln)
            for ln in rehearsal_path.read_text(encoding="utf-8").splitlines()
            if ln.strip() and json.loads(ln).get("phase") == "rehearsal"
        ]
        if rehearsal_path.is_file()
        else []
    )
    supplemental = [
        r
        for r in rehearsal_rows
        if r.get("status") in ("ok", "agent_error")
        and r.get("cost_usd")
        and (r["model"], r["arm"]) not in probe_cells
    ]
    combined = [*probe_rows, *supplemental]

    sources_by_model: dict[str, dict[str, Any]] = {}
    for src_name, src_rows in (("probe", probe_rows), ("rehearsal", supplemental)):
        for r in src_rows:
            if r.get("status") not in ("ok", "agent_error") or not r.get("cost_usd"):
                continue
            m = str(r["model"])
            entry = sources_by_model.setdefault(m, {"source": src_name, "rows": 0, "arms": set()})
            entry["rows"] += 1
            entry["arms"].add(str(r["arm"]))
    formatted_sources = {
        m: {"source": v["source"], "rows": v["rows"], "arms": sorted(v["arms"])}
        for m, v in sorted(sources_by_model.items())
    }
    return combined, formatted_sources


def cmd_probe_decision(plan: dict, out_dir: Path = OUTPUT_DIR) -> int:
    sample_rows, sample_sources = _load_cost_sample_rows(out_dir)
    spent_by_prov: dict[str, float] = {}
    for prov in (plan["budget"].get("provider_ceilings_usd") or {}):
        sp = out_dir / f"spending-{prov}.json"
        if sp.is_file():
            data = json.loads(sp.read_text(encoding="utf-8"))
            spent_by_prov[prov] = sum(float(v) for v in (data.get("calls") or {}).values())
    report = evaluate_probe_budget(
        probe_rows=sample_rows,
        plan=plan,
        spent_by_provider=spent_by_prov,
        safety_margin=float(plan["budget"].get("probe_safety_margin", 1.25)),
    )
    report["cost_sample_sources"] = sample_sources
    runlib.write_atomic(out_dir / "probe-report.json", json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))
    return 0 if report["decision"] != "stop_budget_insufficient" else 3
