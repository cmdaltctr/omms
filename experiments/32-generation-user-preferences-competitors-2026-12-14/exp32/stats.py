"""Pure statistical estimators, row scoring, and cache-neutral cost maths for Experiment 32."""

from __future__ import annotations

import hashlib
import math
import random
import statistics
from typing import Any

import power_sim

BLOCK3_POSITIONS = (9, 10, 11, 12)
EARLY_BLOCK3 = (9, 10)
LATE_BLOCK3 = (11, 12)
STEADY_STATE_POSITIONS = (3, 4, 7, 8, 11, 12)
ALL_POSITIONS = tuple(range(1, 13))

# Exact two-sided 97.5th percentile Student-t critical values t_{0.975, df} for df = 1..30.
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
    16: 2.1199052992,
    17: 2.1098155778,
    18: 2.1009220402,
    19: 2.0930240544,
    20: 2.0859634473,
    21: 2.0796138447,
    22: 2.0738730679,
    23: 2.0686576104,
    24: 2.0638985616,
    25: 2.0595385528,
    26: 2.0555294386,
    27: 2.0518305165,
    28: 2.0484071418,
    29: 2.0452296421,
    30: 2.0422724563,
}


def t_crit_95(df: int) -> float:
    if df <= 0:
        return float("nan")
    if df in T_CRIT_975:
        return T_CRIT_975[df]
    # Cornish-Fisher normal approximation for df > 30.
    z = 1.9599639845
    return z + (z**3 + z) / (4.0 * df) + (5 * z**5 + 16 * z**3 + 3 * z) / (96.0 * df * df)


def is_usable_row(row: dict) -> bool:
    return row.get("status") in ("ok", "agent_error") and isinstance(row.get("first"), dict)


def standing_preferences(plan: dict, surviving: list[str]) -> list[str]:
    """Always-active standing conventions for H1 (excludes `reversed_preference`, Section 8)."""
    rev = ((plan["design"].get("lifecycle_stress") or {}).get("reversed_preference") or {}).get("id")
    return [pid for pid in surviving if pid != rev]


def row_violations(row: dict, rule_ids: list[str]) -> int:
    followed = (row.get("first") or {}).get("followed") or {}
    return sum(1 for pid in rule_ids if not followed.get(pid, True))


def cache_neutral_cost_usd(row: dict, rate_card: dict, side_model_key: str) -> float:
    """Section 8 `cache_neutral_usd`: all prompt tokens priced at plain uncached input rate + output rate."""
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
    """Descriptive 95% paired Student-t interval (flags `sd_zero` when all differences tie)."""
    n = len(diffs)
    if n == 0:
        return {"n": 0, "df": 0, "mean": None, "sd": None, "sd_zero": False, "ci95": [None, None]}
    mean_val = sum(diffs) / n
    if n < 2:
        return {"n": n, "df": 0, "mean": mean_val, "sd": None, "sd_zero": False, "ci95": [None, None]}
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


def stratified_bootstrap_ci_95(
    by_stratum: dict[str, list[float]],
    *,
    draws: int = 10_000,
    seed: int = 0,
    salt: str = "",
) -> list[float | None]:
    """95% model-stratified paired sequence percentile bootstrap CI (`10,000` draws, `seed = 0`)."""
    active = {m: vals for m, vals in by_stratum.items() if vals}
    total_n = sum(len(v) for v in active.values())
    if total_n == 0:
        return [None, None]
    seed_int = int.from_bytes(
        hashlib.sha256(f"boot:{seed}:{salt}".encode("utf-8")).digest()[:8],
        "big",
    )
    rng = random.Random(seed_int)
    ordered_strata = [active[m] for m in sorted(active)]
    boot_means: list[float] = []
    for _ in range(draws):
        acc = 0.0
        for vals in ordered_strata:
            k = len(vals)
            for _j in range(k):
                acc += vals[rng.randrange(k)]
        boot_means.append(acc / total_n)
    boot_means.sort()
    lo_idx = max(0, min(draws - 1, int(round(0.025 * (draws - 1)))))
    hi_idx = max(0, min(draws - 1, int(round(0.975 * (draws - 1)))))
    return [round(boot_means[lo_idx], 6), round(boot_means[hi_idx], 6)]


def paired_sequence_diffs(
    cells: dict[tuple[str, str, int, int], dict],
    *,
    models: list[str],
    repeats_by_model: dict[str, int],
    arm_a: str,
    arm_b: str,
    positions: tuple[int, ...],
    rule_ids: list[str],
    min_usable_tasks: int = 2,
) -> dict[str, Any]:
    """Compute paired sequence differences `mean(arm_a) - mean(arm_b)` over symmetric usable positions (E6).

    `min_usable_tasks=2` applies to descriptive/secondary summaries only;
    primary confirmatory completeness in `primary_verdict.py` requires
    `missing == 0` across all 4 Block 3 positions.
    """
    by_stratum: dict[str, list[float]] = {m: [] for m in models}
    pair_records: list[dict[str, Any]] = []
    dropped_pairs: list[dict[str, Any]] = []

    for m in models:
        for rep in range(1, repeats_by_model[m] + 1):
            shared_pos = [
                pos
                for pos in positions
                if (m, arm_a, rep, pos) in cells and (m, arm_b, rep, pos) in cells
            ]
            # Descriptive floor only; primary_verdict.py enforces missing == 0.
            if len(shared_pos) < min_usable_tasks:
                dropped_pairs.append(
                    {"model": m, "repeat": rep, "shared_usable_positions": shared_pos}
                )
                continue
            mean_a = sum(row_violations(cells[(m, arm_a, rep, p)], rule_ids) for p in shared_pos) / len(shared_pos)
            mean_b = sum(row_violations(cells[(m, arm_b, rep, p)], rule_ids) for p in shared_pos) / len(shared_pos)
            diff = mean_a - mean_b
            by_stratum[m].append(diff)
            pair_records.append(
                {
                    "model": m,
                    "repeat": rep,
                    "usable_task_count": len(shared_pos),
                    "mean_a": round(mean_a, 6),
                    "mean_b": round(mean_b, 6),
                    "diff_a_minus_b": round(diff, 6),
                }
            )

    pooled = [d for m in models for d in by_stratum[m]]
    return {
        "arm_a": arm_a,
        "arm_b": arm_b,
        "by_stratum": by_stratum,
        "pooled_diffs": pooled,
        "pairs": pair_records,
        "dropped_pairs_e6": dropped_pairs,
    }


def summarise_contrast(
    pair_data: dict[str, Any],
    *,
    include_p_value: bool,
    bootstrap_draws: int = 10_000,
    seed: int = 0,
) -> dict[str, Any]:
    """Build Section 10.1 contrast summary (p-value computed ONLY for primary H1 contrasts!)."""
    arm_a, arm_b = pair_data["arm_a"], pair_data["arm_b"]
    pooled: list[float] = pair_data["pooled_diffs"]
    by_stratum: dict[str, list[float]] = pair_data["by_stratum"]
    n = len(pooled)
    wins = sum(1 for d in pooled if d < -1e-12)
    ties = sum(1 for d in pooled if abs(d) <= 1e-12)
    losses = sum(1 for d in pooled if d > 1e-12)
    non_zero = wins + losses

    t_pooled = paired_t_interval_95(pooled)
    sd_val = t_pooled["sd"]
    dz = (
        round(t_pooled["mean"] / sd_val, 4)
        if (sd_val is not None and sd_val >= 0.25 and t_pooled["mean"] is not None)
        else None
    )
    boot_ci = stratified_bootstrap_ci_95(
        by_stratum,
        draws=bootstrap_draws,
        seed=seed,
        salt=f"{arm_a}-{arm_b}",
    )

    per_stratum: dict[str, Any] = {}
    for m, s_diffs in by_stratum.items():
        st = paired_t_interval_95(s_diffs)
        s_sd = st["sd"]
        s_wins = sum(1 for d in s_diffs if d < -1e-12)
        s_ties = sum(1 for d in s_diffs if abs(d) <= 1e-12)
        s_losses = sum(1 for d in s_diffs if d > 1e-12)
        per_stratum[m] = {
            "n_sequences": len(s_diffs),
            "mean_diff": st["mean"],
            "min_diff": round(min(s_diffs), 6) if s_diffs else None,
            "max_diff": round(max(s_diffs), 6) if s_diffs else None,
            "wins_ties_losses": [s_wins, s_ties, s_losses],
            "bootstrap_ci95": stratified_bootstrap_ci_95(
                {m: s_diffs},
                draws=bootstrap_draws,
                seed=seed,
                salt=f"{arm_a}-{arm_b}:{m}",
            ),
            "paired_t_ci95": st["ci95"],
            "sd": s_sd,
            "sd_zero": st["sd_zero"],
            "cohens_dz": (
                round(st["mean"] / s_sd, 4)
                if (s_sd is not None and s_sd >= 0.25 and st["mean"] is not None)
                else None
            ),
        }

    out: dict[str, Any] = {
        "contrast": f"{arm_a} - {arm_b}",
        "n_sequences": n,
        "non_zero_sequences": non_zero,
        "wins_ties_losses": [wins, ties, losses],
        "mean_diff": t_pooled["mean"],
        "min_diff": round(min(pooled), 6) if pooled else None,
        "max_diff": round(max(pooled), 6) if pooled else None,
        "sd": sd_val,
        "sd_zero": t_pooled["sd_zero"],
        "cohens_dz": dz,
        "dz_suppressed_small_sd": bool(sd_val is not None and sd_val < 0.25),
        "stratified_bootstrap_ci95": boot_ci,
        "descriptive_paired_t_ci95": t_pooled["ci95"],
        "by_model": per_stratum,
        "pairs": pair_data["pairs"],
        "dropped_pairs_e6": pair_data["dropped_pairs_e6"],
    }
    if include_p_value:
        p_flip = power_sim.exact_sign_flip_pvalue(pooled) if pooled else 1.0
        active_strata = [v for v in by_stratum.values() if v]
        both_strata_neg = bool(active_strata) and all((sum(v) / len(v)) < -1e-12 for v in active_strata)
        mean_neg = (t_pooled["mean"] is not None) and (t_pooled["mean"] < -1e-12)
        out["exact_sign_flip_p"] = round(p_flip, 7)
        out["passes_section_9_2"] = bool(p_flip < 0.05 and mean_neg and both_strata_neg)
    return out
