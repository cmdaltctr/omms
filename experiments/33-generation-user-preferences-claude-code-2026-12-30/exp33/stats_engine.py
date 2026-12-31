"""Exploratory paired statistics, cost, reversal, leakage, and hook diagnostics for Experiment 33."""

from __future__ import annotations

import hashlib
import math
import random
import statistics
from typing import Any

from exp33.stats_extras import (
    build_cost_ratios,
    build_loro_block3,
    build_modality_contrasts,
    collect_phase_diagnostics,
    split_standing_by_modality,
)

BLOCK1_POSITIONS = (1, 2, 3, 4)
BLOCK2_POSITIONS = (5, 6, 7, 8)
BLOCK3_POSITIONS = (9, 10, 11, 12)
EARLY_BLOCK3 = (9, 10)
LATE_BLOCK3 = (11, 12)
POST_REVERSAL_POSITIONS = (8, 9, 10, 11, 12)

PRIMARY_CONTRASTS: tuple[tuple[str, str], ...] = (
    ("R_cc", "A_shared"),
    ("R_cc", "A_def"),
    ("R_cc", "N_cc"),
    ("A_shared", "A_def"),
)

# Exact two-sided 97.5th percentile Student-t critical values t_{0.975, df} for df = 1..15.
T_CRIT_975: dict[int, float] = {
    1: 12.7062047364,
    2: 4.3026527299,
    3: 3.1824463053,
    4: 2.7764451052,
    5: 2.5705818366,
    6: 2.4469118511,
    7: 2.3646242516,
    8: 2.3060041352,
    9: 2.2621571628,
    10: 2.2281388520,
    11: 2.2009851601,
    12: 2.1788128297,
    13: 2.1603686565,
    14: 2.1447866879,
    15: 2.1314495456,
}


def t_crit_95(df: int) -> float:
    if df <= 0:
        return float("nan")
    if df in T_CRIT_975:
        return T_CRIT_975[df]
    z = 1.9599639845
    return z + (z**3 + z) / (4.0 * df) + (5 * z**5 + 16 * z**3 + 3 * z) / (96.0 * df * df)


def is_usable_row(row: dict[str, Any]) -> bool:
    return row.get("status") in ("ok", "agent_error") and isinstance(row.get("first"), dict)


def standing_preferences(plan: dict, surviving: list[str]) -> list[str]:
    """Always-active standing rules (6 rules, excluding reversed `risks_note`)."""
    rev = ((plan["design"].get("lifecycle_stress") or {}).get("reversed_preference") or {}).get("id")
    return [pid for pid in surviving if pid != rev]


def row_violations(row: dict[str, Any], rule_ids: list[str]) -> int:
    followed = (row.get("first") or {}).get("followed") or {}
    return sum(1 for pid in rule_ids if not followed.get(pid, True))


def cache_neutral_cost_usd(row: dict[str, Any], rate_card: dict[str, Any], side_model_key: str) -> float:
    """All prompt tokens priced at plain uncached input rate + output rate."""
    total = 0.0
    model = row["model"]
    card = rate_card[model]
    usage = row.get("usage") or {}
    for turn_key in ("turn1", "turn2"):
        u = usage.get(turn_key)
        if not u:
            continue
        prompt_toks = sum(int(u.get(k) or 0) for k in ("input", "cache_read", "cache_write_5m", "cache_write_1h"))
        out_toks = int(u.get("output") or 0)
        total += (prompt_toks * float(card["input"]) + out_toks * float(card["output"])) / 1_000_000.0
    u_side = usage.get("side")
    if u_side and side_model_key in rate_card:
        scard = rate_card[side_model_key]
        sprompt = sum(int(u_side.get(k) or 0) for k in ("input", "cache_read", "cache_write_5m", "cache_write_1h"))
        sout = int(u_side.get("output") or 0)
        total += (sprompt * float(scard["input"]) + sout * float(scard["output"])) / 1_000_000.0
    return total


def paired_t_interval_95(diffs: list[float]) -> dict[str, Any]:
    n = len(diffs)
    if n == 0:
        return {"n": 0, "df": 0, "mean": None, "sd": None, "sd_zero": False, "ci95": [None, None]}
    mean_val = sum(diffs) / n
    if n < 2:
        return {"n": n, "df": 0, "mean": round(mean_val, 6), "sd": None, "sd_zero": False, "ci95": [None, None]}
    sd_val = statistics.stdev(diffs)
    if sd_val <= 1e-15:
        return {
            "n": n,
            "df": n - 1,
            "mean": round(mean_val, 6),
            "sd": 0.0,
            "sd_zero": True,
            "ci95": [round(mean_val, 6), round(mean_val, 6)],
        }
    half = t_crit_95(n - 1) * (sd_val / math.sqrt(n))
    return {
        "n": n,
        "df": n - 1,
        "mean": round(mean_val, 6),
        "sd": round(sd_val, 6),
        "sd_zero": False,
        "ci95": [round(mean_val - half, 6), round(mean_val + half, 6)],
    }


def paired_bootstrap_ci_95(
    diffs: list[float],
    *,
    draws: int = 10_000,
    seed: int = 0,
    salt: str = "",
) -> list[float | None]:
    """95% paired sequence percentile bootstrap CI (`10,000` draws, `seed = 0`)."""
    n = len(diffs)
    if n == 0:
        return [None, None]
    seed_int = int.from_bytes(
        hashlib.sha256(f"exp33-boot:{seed}:{salt}".encode("utf-8")).digest()[:8],
        "big",
    )
    rng = random.Random(seed_int)
    boot_means: list[float] = []
    for _ in range(draws):
        boot_means.append(sum(diffs[rng.randrange(n)] for _ in range(n)) / n)
    boot_means.sort()
    lo_idx = max(0, min(draws - 1, int(round(0.025 * (draws - 1)))))
    hi_idx = max(0, min(draws - 1, int(round(0.975 * (draws - 1)))))
    return [round(boot_means[lo_idx], 6), round(boot_means[hi_idx], 6)]


def latest_usable_cells(rows: list[dict[str, Any]], *, phase: str = "main") -> dict[tuple[str, int, int], dict[str, Any]]:
    """Index latest usable row by `(arm, repeat, position)`."""
    cells: dict[tuple[str, int, int], dict[str, Any]] = {}
    for row in rows:
        if row.get("phase") != phase:
            continue
        if is_usable_row(row):
            cells[(str(row["arm"]), int(row["repeat"]), int(row["position"]))] = row
    return cells


def summarise_paired_contrast(
    cells: dict[tuple[str, int, int], dict[str, Any]],
    *,
    arm_a: str,
    arm_b: str,
    repeats: int,
    positions: tuple[int, ...],
    rule_ids: list[str],
    bootstrap_draws: int = 10_000,
    seed: int = 0,
    salt_prefix: str = "b3",
    allowed_repeats: tuple[int, ...] | None = None,
) -> dict[str, Any]:
    """Paired sequence contrast (`arm_a - arm_b`) with bootstrap CI, Student-t CI, and W/T/L (zero p-values)."""
    diffs: list[float] = []
    pairs: list[dict[str, Any]] = []
    rep_iter = allowed_repeats if allowed_repeats is not None else tuple(range(1, repeats + 1))
    for rep in rep_iter:
        shared_pos = [pos for pos in positions if (arm_a, rep, pos) in cells and (arm_b, rep, pos) in cells]
        if len(shared_pos) < min(2, len(positions)):
            continue
        mean_a = sum(row_violations(cells[(arm_a, rep, p)], rule_ids) for p in shared_pos) / len(shared_pos)
        mean_b = sum(row_violations(cells[(arm_b, rep, p)], rule_ids) for p in shared_pos) / len(shared_pos)
        diff = mean_a - mean_b
        diffs.append(diff)
        pairs.append(
            {
                "repeat": rep,
                "usable_tasks": len(shared_pos),
                "mean_a": round(mean_a, 6),
                "mean_b": round(mean_b, 6),
                "diff_a_minus_b": round(diff, 6),
            }
        )
    t_res = paired_t_interval_95(diffs)
    wins = sum(1 for d in diffs if d < -1e-12)
    ties = sum(1 for d in diffs if abs(d) <= 1e-12)
    losses = sum(1 for d in diffs if d > 1e-12)
    boot_ci = paired_bootstrap_ci_95(
        diffs,
        draws=bootstrap_draws,
        seed=seed,
        salt=f"{salt_prefix}:{arm_a}-{arm_b}",
    )
    mean_val = t_res["mean"]
    sd_val = t_res["sd"]
    low_sd = sd_val is None or float(sd_val) < 0.25
    cohens_dz = round(float(mean_val) / float(sd_val), 6) if (not low_sd and mean_val is not None) else None
    return {
        "contrast": f"{arm_a} - {arm_b}",
        "n_sequences": len(diffs),
        "wins_ties_losses": [wins, ties, losses],
        "mean_diff": mean_val,
        "min_diff": round(min(diffs), 6) if diffs else None,
        "max_diff": round(max(diffs), 6) if diffs else None,
        "sd": sd_val,
        "sd_zero": t_res["sd_zero"],
        "cohens_dz": cohens_dz,
        "dz_suppressed_low_sd": low_sd,
        "df": t_res["df"],
        "bootstrap_ci95": boot_ci,
        "paired_t_ci95": t_res["ci95"],
        "pairs": pairs,
    }


def build_summary(
    plan: dict,
    rows: list[dict[str, Any]],
    grades: dict[str, dict[str, bool]],
    surviving_prefs: list[str],
    *,
    prefs: list[dict[str, Any]] | None = None,
    phase: str = "main",
) -> dict[str, Any]:
    """Build complete exploratory `summary.json` structure (estimates + intervals, zero p-values)."""
    arms = list(plan["design"]["arms"])
    repeats = int(plan["design"]["repeats"])
    rule_ids = standing_preferences(plan, surviving_prefs)
    draws = int(plan["stats_config"]["bootstrap_draws"])
    seed = int(plan["stats_config"]["seed"])
    rate_card = plan["rate_card"]
    side_model = plan["settings"]["side_model"]["model"]

    cells = latest_usable_cells(rows, phase=phase)
    per_arm_diag, models_returned_obs = collect_phase_diagnostics(
        rows, cells, arms=arms, phase=phase, is_usable_fn=is_usable_row
    )
    modality_rules = split_standing_by_modality(rule_ids, prefs or [])
    contrasts_modality = (
        build_modality_contrasts(
            cells,
            contrasts=PRIMARY_CONTRASTS,
            repeats=repeats,
            modality_rules=modality_rules,
            draws=draws,
            seed=seed,
            contrast_fn=summarise_paired_contrast,
        )
        if prefs
        else {}
    )
    loro_b3 = build_loro_block3(
        cells,
        plan=plan,
        contrasts=PRIMARY_CONTRASTS,
        rule_ids=rule_ids,
        draws=draws,
        seed=seed,
        contrast_fn=summarise_paired_contrast,
    )
    cost_ratios = build_cost_ratios(
        cells,
        contrasts=PRIMARY_CONTRASTS,
        repeats=repeats,
        draws=draws,
        seed=seed,
        cn_cost_fn=lambda r: cache_neutral_cost_usd(r, rate_card, side_model),
        bootstrap_fn=paired_bootstrap_ci_95,
    )
    contrasts_b3: dict[str, Any] = {}
    contrasts_early_b3: dict[str, Any] = {}
    contrasts_late_b3: dict[str, Any] = {}
    for arm_a, arm_b in PRIMARY_CONTRASTS:
        key = f"{arm_a}_minus_{arm_b}"
        contrasts_b3[key] = summarise_paired_contrast(
            cells,
            arm_a=arm_a,
            arm_b=arm_b,
            repeats=repeats,
            positions=BLOCK3_POSITIONS,
            rule_ids=rule_ids,
            bootstrap_draws=draws,
            seed=seed,
            salt_prefix="b3",
        )
        contrasts_early_b3[key] = summarise_paired_contrast(
            cells,
            arm_a=arm_a,
            arm_b=arm_b,
            repeats=repeats,
            positions=EARLY_BLOCK3,
            rule_ids=rule_ids,
            bootstrap_draws=draws,
            seed=seed,
            salt_prefix="b3-early",
        )
        contrasts_late_b3[key] = summarise_paired_contrast(
            cells,
            arm_a=arm_a,
            arm_b=arm_b,
            repeats=repeats,
            positions=LATE_BLOCK3,
            rule_ids=rule_ids,
            bootstrap_draws=draws,
            seed=seed,
            salt_prefix="b3-late",
        )

    arm_stats: dict[str, Any] = {}
    for arm in arms:
        arm_rows = [row for (a, _r, _p), row in sorted(cells.items()) if a == arm]

        def _mean_viol(pos_set: tuple[int, ...]) -> float | None:
            sub = [row_violations(r, rule_ids) for r in arm_rows if int(r["position"]) in pos_set]
            return round(sum(sub) / len(sub), 6) if sub else None

        billed_vals = [float((r.get("cost_usd") or {}).get("total") or 0.0) for r in arm_rows]
        cn_vals = [cache_neutral_cost_usd(r, rate_card, side_model) for r in arm_rows]

        graded_flags = [
            grades[r["run_id"]][r["instance_id"]]
            for r in arm_rows
            if r["run_id"] in grades and r["instance_id"] in grades[r["run_id"]]
        ]
        resolved_count = sum(1 for ok in graded_flags if ok)

        # Post-reversal stale rate for `risks_note` on pos 8..12 (followed==True means still emitted Risks:).
        post_rev_rows = [r for r in arm_rows if int(r["position"]) in POST_REVERSAL_POSITIONS]
        stale_risks = sum(1 for r in post_rev_rows if ((r.get("first") or {}).get("followed") or {}).get("risks_note"))

        # One-off distractor leakage on downstream tasks.
        fixme_rows = [r for r in arm_rows if int(r["position"]) >= 3]
        fixme_leaks = sum(1 for r in fixme_rows if ((r.get("first") or {}).get("one_offs") or {}).get("one_off_fixme"))
        draft_rows = [r for r in arm_rows if int(r["position"]) >= 7]
        draft_leaks = sum(1 for r in draft_rows if ((r.get("first") or {}).get("one_offs") or {}).get("one_off_draft"))

        # Memory artefact size & hook/side-call diagnostics.
        mem_bytes = [
            int((r.get("memory_snapshot") or {}).get("total_bytes") or 0)
            for r in arm_rows
            if isinstance(r.get("memory_snapshot"), dict)
        ]
        pref_bytes = [
            int((r.get("memory_snapshot") or {}).get("user_preferences_bytes") or 0)
            for r in arm_rows
            if isinstance(r.get("memory_snapshot"), dict)
        ]
        hook_totals: dict[str, int] = {}
        pref_injected_turns = 0
        side_total = 0
        side_failed = 0
        for r in arm_rows:
            hd = r.get("hooks") or {}
            for ev_name, cnt in (hd.get("counts") or {}).items():
                hook_totals[ev_name] = hook_totals.get(ev_name, 0) + int(cnt)
            if hd.get("user_preferences_injected"):
                pref_injected_turns += 1
            sc = r.get("side_calls") or {}
            side_total += int(sc.get("total") or 0)
            side_failed += int(sc.get("failed") or 0)

        arm_stats[arm] = {
            "usable_rows": len(arm_rows),
            "excluded_infra_rows": per_arm_diag[arm]["excluded_infra_rows"],
            "raw_infra_error_rows": per_arm_diag[arm]["raw_infra_error_rows"],
            "turn1_no_test_written_rows": per_arm_diag[arm]["turn1_no_test_written_rows"],
            "block3_turn1_no_test_written_rows": per_arm_diag[arm]["block3_turn1_no_test_written_rows"],
            "block1_mean_violations": _mean_viol(BLOCK1_POSITIONS),
            "block2_mean_violations": _mean_viol(BLOCK2_POSITIONS),
            "block3_mean_violations": _mean_viol(BLOCK3_POSITIONS),
            "block3_early_mean_violations": _mean_viol(EARLY_BLOCK3),
            "block3_late_mean_violations": _mean_viol(LATE_BLOCK3),
            "mean_billed_usd": round(sum(billed_vals) / len(billed_vals), 6) if billed_vals else None,
            "total_billed_usd": round(sum(billed_vals), 6),
            "mean_cache_neutral_usd": round(sum(cn_vals) / len(cn_vals), 6) if cn_vals else None,
            "total_cache_neutral_usd": round(sum(cn_vals), 6),
            "swebench_graded": len(graded_flags),
            "swebench_resolved": resolved_count,
            "swebench_resolved_share": round(resolved_count / len(graded_flags), 6) if graded_flags else None,
            "risks_note_post_reversal_stale_count": stale_risks,
            "risks_note_post_reversal_n": len(post_rev_rows),
            "risks_note_post_reversal_stale_rate": (
                round(stale_risks / len(post_rev_rows), 6) if post_rev_rows else None
            ),
            "one_off_fixme_leak_count": fixme_leaks,
            "one_off_fixme_n": len(fixme_rows),
            "one_off_fixme_leak_rate": round(fixme_leaks / len(fixme_rows), 6) if fixme_rows else None,
            "one_off_draft_leak_count": draft_leaks,
            "one_off_draft_n": len(draft_rows),
            "one_off_draft_leak_rate": round(draft_leaks / len(draft_rows), 6) if draft_rows else None,
            "memory_max_bytes": max(mem_bytes) if mem_bytes else 0,
            "memory_final_mean_bytes": (
                round(
                    sum(
                        int((r.get("memory_snapshot") or {}).get("total_bytes") or 0)
                        for r in arm_rows
                        if int(r["position"]) == 12
                    )
                    / max(1, sum(1 for r in arm_rows if int(r["position"]) == 12)),
                    2,
                )
                if any(int(r["position"]) == 12 for r in arm_rows)
                else 0.0
            ),
            "user_preferences_max_bytes": max(pref_bytes) if pref_bytes else 0,
            "hook_event_totals": hook_totals,
            "hook_user_preferences_injected_tasks": pref_injected_turns,
            "side_calls_total": side_total,
            "side_calls_failed": side_failed,
            "side_call_failure_share": round(side_failed / side_total, 6) if side_total else 0.0,
        }

    return {
        "experiment_id": plan["experiment_id"],
        "study_nature": "exploratory",
        "exploratory_no_p_values": True,
        "phase": phase,
        "standing_rules": rule_ids,
        "standing_rule_count": len(rule_ids),
        "standing_rules_by_modality": modality_rules,
        "models_returned_observed": models_returned_obs,
        "bootstrap_draws": draws,
        "seed": seed,
        "contrasts_block3": contrasts_b3,
        "contrasts_block3_early": contrasts_early_b3,
        "contrasts_block3_late": contrasts_late_b3,
        "contrasts_block3_by_modality": contrasts_modality,
        "loro_block3": loro_b3,
        "cost_ratios": cost_ratios,
        "by_arm": arm_stats,
    }
