"""Deterministic Monte Carlo power and MDE simulation for Experiment 32 (Gate 3.7).

Reproduces the continuous paired-sequence sign-flip power check (seed = 0), tabulates
single-contrast, two-competitor intersection-union (IUT), and fixed-sequence (Choice 10)
power curves, and evaluates the discrete floor-clamped / tied-sequence violation regime
for both `superior` and `not worse` (Delta_NW = +0.50 violations/task).

Standard library only; writes or verifies `power-table.json`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_OUT = HERE / "power-table.json"
ALPHA = 0.05
DELTA_NW = 0.50
# Experiment 32 has six standing conventions (`risks_note` is reversed and not standing).
K_STANDING_RULES = 6
N_PER_STRATUM = 6
N_TOTAL = 2 * N_PER_STRATUM


def _subset_sums(values: list[float]) -> list[float]:
    """All 2^k signed sums (+v_i or -v_i) of `values`, sorted ascending."""
    sums = [0.0]
    for v in values:
        sums = [s + v for s in sums] + [s - v for s in sums]
    sums.sort()
    return sums


def exact_sign_flip_pvalue(diffs: list[float]) -> float:
    """Exact two-sided paired sign-flip p-value across all 2^N assignments.

    Uses an exact meet-in-the-middle split (2^(N/2) + 2^(N/2)) with a 1e-12 floating-point
    tie tolerance matching brute-force enumeration across all 4,096 sign vectors at N = 12.
    """
    n = len(diffs)
    if n == 0:
        return 1.0
    obs = abs(sum(diffs))
    if obs <= 1e-15:
        return 1.0
    threshold = obs - 1e-12
    mid = n // 2
    left = _subset_sums(diffs[:mid])
    right = _subset_sums(diffs[mid:])
    m_right = len(right)

    # Count pairs (l, r) with l + r >= threshold (descending sweep on r).
    ge_count = 0
    j = m_right - 1
    for l_val in left:
        while j >= 0 and l_val + right[j] >= threshold:
            j -= 1
        ge_count += m_right - 1 - j

    # Count pairs (l, r) with l + r <= -threshold (descending sweep on r).
    le_count = 0
    j = m_right - 1
    neg_threshold = -threshold
    for l_val in left:
        while j >= 0 and l_val + right[j] > neg_threshold:
            j -= 1
        le_count += j + 1

    extreme = ge_count + le_count
    return min(1.0, extreme / (1 << n))


def exact_sign_flip_pvalue_bruteforce(diffs: list[float]) -> float:
    """Reference brute-force 2^N sign-flip p-value used by unit tests."""
    n = len(diffs)
    obs = abs(sum(diffs))
    if obs <= 1e-15:
        return 1.0
    threshold = obs - 1e-12
    extreme = 0
    for mask in range(1 << n):
        total = 0.0
        for idx, val in enumerate(diffs):
            total += val if ((mask >> idx) & 1) == 0 else -val
        if abs(total) >= threshold:
            extreme += 1
    return extreme / (1 << n)


def is_superior(diffs: list[float], alpha: float = ALPHA) -> tuple[bool, bool]:
    """Return (sign_flip_neg_significant, full_section_9_2_superior).

    Section 9.2 requires:
      (a) pooled mean difference < 0 (Arm R has fewer violations),
      (b) exact two-sided sign-flip p < alpha,
      (c) both 6-sequence model stratum means < 0 (same beneficial sign).
    """
    mean_all = sum(diffs) / len(diffs)
    if mean_all >= 0.0:
        return False, False
    p_val = exact_sign_flip_pvalue(diffs)
    sig_neg = p_val < alpha
    if not sig_neg:
        return False, False
    s1 = sum(diffs[:N_PER_STRATUM]) / N_PER_STRATUM
    s2 = sum(diffs[N_PER_STRATUM:]) / N_PER_STRATUM
    return True, (s1 < 0.0 and s2 < 0.0)


def stratified_bootstrap_upper95(diffs: list[float], rng: random.Random, draws: int = 1000) -> float:
    """Upper 97.5th percentile bound of the 95% model-stratified bootstrap CI for mean(diffs)."""
    s1 = diffs[:N_PER_STRATUM]
    s2 = diffs[N_PER_STRATUM:]
    means: list[float] = []
    for _ in range(draws):
        tot = 0.0
        for _ in range(N_PER_STRATUM):
            tot += s1[rng.randrange(N_PER_STRATUM)] + s2[rng.randrange(N_PER_STRATUM)]
        means.append(tot / N_TOTAL)
    means.sort()
    idx = min(draws - 1, max(0, int(round(0.975 * (draws - 1)))))
    return means[idx]


def simulate_single_contrast(dz_values: list[float], trials: int, seed: int) -> list[dict]:
    """Continuous normal paired-sequence power across standardized effect sizes d_z."""
    rows: list[dict] = []
    for dz in dz_values:
        # Independent stream per (seed, trials, dz) derived deterministically from seed
        # while keeping the 5,000-trial check reproducible too.
        stream_seed = int.from_bytes(
            hashlib.sha256(f"single:{seed}:{trials}:{dz:.4f}".encode("utf-8")).digest()[:8],
            "big",
        )
        rng = random.Random(stream_seed)
        sig_hits = 0
        sup_hits = 0
        for _ in range(trials):
            diffs = [rng.gauss(-dz, 1.0) for _ in range(N_TOTAL)]
            sig_neg, full_sup = is_superior(diffs)
            if sig_neg:
                sig_hits += 1
            if full_sup:
                sup_hits += 1
        rows.append(
            {
                "d_z": round(dz, 4),
                "trials": trials,
                "power_sign_flip_only": round(sig_hits / trials, 4),
                "power_full_superior_rule": round(sup_hits / trials, 4),
            }
        )
    return rows


def interpolate_mde_80(curve: list[dict], key: str = "power_full_superior_rule") -> float:
    """Linear interpolation of d_z where simulated power crosses 0.80."""
    for prev, curr in zip(curve, curve[1:]):
        p0, p1 = prev[key], curr[key]
        if p0 <= 0.80 <= p1 and p1 > p0:
            frac = (0.80 - p0) / (p1 - p0)
            return round(prev["d_z"] + frac * (curr["d_z"] - prev["d_z"]), 4)
    return float("nan")


def simulate_two_competitor_iut(
    pairs: list[tuple[float, float]],
    rhos: list[float],
    trials: int,
    seed: int,
) -> list[dict]:
    """Joint IUT power for (R vs C1) AND (R vs C2) under correlated normal paired differences."""
    out: list[dict] = []
    for dz1, dz2 in pairs:
        for rho in rhos:
            stream_seed = int.from_bytes(
                hashlib.sha256(f"iut:{seed}:{trials}:{dz1:.3f}:{dz2:.3f}:{rho:.2f}".encode("utf-8")).digest()[:8],
                "big",
            )
            rng = random.Random(stream_seed)
            scale_orth = math.sqrt(max(0.0, 1.0 - rho * rho))
            both_sup = 0
            c1_sup = 0
            c2_sup = 0
            for _ in range(trials):
                d1: list[float] = []
                d2: list[float] = []
                for _ in range(N_TOTAL):
                    z1 = rng.gauss(0.0, 1.0)
                    z2 = rng.gauss(0.0, 1.0)
                    d1.append(-dz1 + z1)
                    d2.append(-dz2 + rho * z1 + scale_orth * z2)
                _, sup1 = is_superior(d1)
                _, sup2 = is_superior(d2)
                if sup1:
                    c1_sup += 1
                if sup2:
                    c2_sup += 1
                if sup1 and sup2:
                    both_sup += 1
            out.append(
                {
                    "d_z_c1": round(dz1, 3),
                    "d_z_c2": round(dz2, 3),
                    "rho": round(rho, 2),
                    "trials": trials,
                    "power_c1": round(c1_sup / trials, 4),
                    "power_c2": round(c2_sup / trials, 4),
                    "power_joint_iut": round(both_sup / trials, 4),
                }
            )
    return out


def simulate_fixed_sequence_choice10(
    dz_comp_values: list[float],
    dz_r0_values: list[float],
    rho: float,
    trials: int,
    seed: int,
) -> list[dict]:
    """Fixed-sequence Choice 10 (2026-12-15): test H1 (R vs C1 and C2 IUT) first, then H2 (R vs R0).

    Uses equicorrelated standard normal noise across (d_c1, d_c2, d_r0) with shared-Arm-R
    correlation `rho` between every contrast pair.
    """
    out: list[dict] = []
    scale_shared = math.sqrt(max(0.0, rho))
    scale_orth = math.sqrt(max(0.0, 1.0 - rho))
    for dz_comp in dz_comp_values:
        for dz_r0 in dz_r0_values:
            stream_seed = int.from_bytes(
                hashlib.sha256(
                    f"choice10_h1_then_h2:{seed}:{trials}:{dz_comp:.3f}:{dz_r0:.3f}:{rho:.2f}".encode(
                        "utf-8"
                    )
                ).digest()[:8],
                "big",
            )
            rng = random.Random(stream_seed)
            h1_1comp = 0
            h1_2comp = 0
            h2_ungated = 0
            h2_given_h1_1comp = 0
            h2_given_h1_2comp = 0
            for _ in range(trials):
                d_c1: list[float] = []
                d_c2: list[float] = []
                d_r0: list[float] = []
                for _ in range(N_TOTAL):
                    zs = rng.gauss(0.0, 1.0)
                    z1 = rng.gauss(0.0, 1.0)
                    z2 = rng.gauss(0.0, 1.0)
                    z0 = rng.gauss(0.0, 1.0)
                    d_c1.append(-dz_comp + scale_shared * zs + scale_orth * z1)
                    d_c2.append(-dz_comp + scale_shared * zs + scale_orth * z2)
                    d_r0.append(-dz_r0 + scale_shared * zs + scale_orth * z0)
                _, sup_c1 = is_superior(d_c1)
                _, sup_c2 = is_superior(d_c2)
                _, sup_r0 = is_superior(d_r0)
                if sup_c1:
                    h1_1comp += 1
                if sup_c1 and sup_c2:
                    h1_2comp += 1
                if sup_r0:
                    h2_ungated += 1
                    if sup_c1:
                        h2_given_h1_1comp += 1
                    if sup_c1 and sup_c2:
                        h2_given_h1_2comp += 1
            out.append(
                {
                    "d_z_competitors": round(dz_comp, 3),
                    "d_z_r_vs_r0": round(dz_r0, 3),
                    "rho": round(rho, 2),
                    "trials": trials,
                    "power_h1_primary_1_competitor": round(h1_1comp / trials, 4),
                    "power_h1_primary_2_competitors": round(h1_2comp / trials, 4),
                    "power_h2_ablation_ungated": round(h2_ungated / trials, 4),
                    "power_h1_and_h2_1_competitor": round(h2_given_h1_1comp / trials, 4),
                    "power_h1_and_h2_2_competitors": round(h2_given_h1_2comp / trials, 4),
                }
            )
    return out


def discrete_tie_table() -> list[dict]:
    """Exact minimum achievable two-sided sign-flip p-value when (12 - k_nz) sequences tie at 0."""
    rows: list[dict] = []
    for k_nz in range(N_TOTAL + 1):
        # Construct k_nz favourable differences (-0.25) and (12 - k_nz) exact zeroes,
        # split as evenly as possible across the two 6-sequence strata.
        k_s1 = (k_nz + 1) // 2
        k_s2 = k_nz - k_s1
        diffs = (
            [-0.25] * k_s1
            + [0.0] * (N_PER_STRATUM - k_s1)
            + [-0.25] * k_s2
            + [0.0] * (N_PER_STRATUM - k_s2)
        )
        p_min = 1.0 if k_nz == 0 else min(1.0, 2.0 / (1 << k_nz))
        p_calc = exact_sign_flip_pvalue(diffs)
        _, sup = is_superior(diffs)
        rows.append(
            {
                "non_zero_sequences_k_nz": k_nz,
                "tied_zero_sequences": N_TOTAL - k_nz,
                "min_two_sided_sign_flip_p": round(p_min, 7),
                "verified_sign_flip_p": round(p_calc, 7),
                "can_reject_at_alpha_0_05": p_min < ALPHA,
                "meets_full_superior_when_split_across_strata": sup,
            }
        )
    return rows


def simulate_discrete_floor_regime(trials: int, bootstrap_draws: int, seed: int) -> list[dict]:
    """Discrete Block 3 violation regime (4 tasks/sequence, integer violation counts >= 0).

    Models near-floor standing-rule violation counts per Block 3 task (out of K = 6 standing rules)
    under Binomial(K=6, p_rule), evaluating all three Section 9.3 classifications:
      - `superior`: mean(D) < 0, p_flip < 0.05, both stratum means < 0
      - `not_worse`: not superior AND upper 95% stratified bootstrap CI bound < +0.50
      - `inconclusive_or_worse`: otherwise
    """
    k_rules = K_STANDING_RULES
    tasks_per_block3 = 4
    # (label, expected violations per task for Arm R, for the competitor); p_rule = expected / K.
    scenarios = [
        ("equal_near_floor", 0.32, 0.32),
        ("small_edge_0.25_viol_per_task", 0.24, 0.49),
        ("modest_edge_0.50_viol_per_task", 0.24, 0.74),
        ("moderate_edge_0.75_viol_per_task", 0.24, 0.99),
        ("clear_edge_1.00_viol_per_task", 0.24, 1.24),
        ("competitor_better_by_0.60_viol_per_task", 0.84, 0.24),
    ]
    out: list[dict] = []
    for label, ev_r, ev_c in scenarios:
        p_r, p_c = ev_r / k_rules, ev_c / k_rules
        stream_seed = int.from_bytes(
            hashlib.sha256(f"discrete:{seed}:{trials}:{label}".encode("utf-8")).digest()[:8],
            "big",
        )
        rng = random.Random(stream_seed)
        sup_count = 0
        nw_count = 0
        inc_count = 0
        nz_sum = 0
        for _ in range(trials):
            diffs: list[float] = []
            for _ in range(N_TOTAL):
                v_r = sum(
                    1
                    for _t in range(tasks_per_block3)
                    for _rule in range(k_rules)
                    if rng.random() < p_r
                ) / tasks_per_block3
                v_c = sum(
                    1
                    for _t in range(tasks_per_block3)
                    for _rule in range(k_rules)
                    if rng.random() < p_c
                ) / tasks_per_block3
                diffs.append(v_r - v_c)
            nz_sum += sum(1 for d in diffs if abs(d) > 1e-12)
            _, sup = is_superior(diffs)
            if sup:
                sup_count += 1
            else:
                u95 = stratified_bootstrap_upper95(diffs, rng, draws=bootstrap_draws)
                if u95 < DELTA_NW:
                    nw_count += 1
                else:
                    inc_count += 1
        out.append(
            {
                "scenario": label,
                "arm_r_expected_violations_per_task": round(k_rules * p_r, 3),
                "competitor_expected_violations_per_task": round(k_rules * p_c, 3),
                "true_mean_diff_r_minus_c": round(k_rules * (p_r - p_c), 3),
                "trials": trials,
                "bootstrap_draws": bootstrap_draws,
                "mean_non_zero_sequences": round(nz_sum / trials, 2),
                "prob_superior": round(sup_count / trials, 4),
                "prob_not_worse": round(nw_count / trials, 4),
                "prob_inconclusive_or_worse": round(inc_count / trials, 4),
            }
        )
    return out


def build_power_table(seed: int = 0) -> dict:
    """Compute the full deterministic Experiment 32 power and MDE artefact."""
    dz_grid = [0.00, 0.40, 0.50, 0.60, 0.70, 0.75, 0.80, 0.85, 0.90, 0.95, 1.00, 1.10, 1.25, 1.50]
    curve_10k = simulate_single_contrast(dz_grid, trials=10_000, seed=seed)
    check_5k = simulate_single_contrast([0.60, 0.80, 0.85, 0.90, 1.00], trials=5_000, seed=seed)
    by_dz_10k = {row["d_z"]: row for row in curve_10k}

    mde_80_sign_flip = interpolate_mde_80(curve_10k, key="power_sign_flip_only")
    mde_80_full_rule = interpolate_mde_80(curve_10k, key="power_full_superior_rule")

    # Extrapolated violation-unit MDEs across plausible paired between-sequence SD benchmarks
    # from Experiment 29 (0.50 tight competitor variance, 0.86 pooled P-M, 1.15 wider Hydrogen).
    sd_benchmarks = [0.50, 0.75, 0.86, 1.00, 1.15]
    violation_mdes = [
        {
            "paired_sd_violations_per_task": sd,
            "mde_80_sign_flip_violations_per_task": round(mde_80_sign_flip * sd, 3),
            "mde_80_full_rule_violations_per_task": round(mde_80_full_rule * sd, 3),
        }
        for sd in sd_benchmarks
    ]

    iut_table = simulate_two_competitor_iut(
        pairs=[(0.80, 0.80), (0.90, 0.90), (1.00, 1.00), (1.10, 1.10), (1.25, 1.25), (1.25, 0.90), (1.50, 1.50)],
        rhos=[0.0, 0.5, 0.8],
        trials=10_000,
        seed=seed,
    )
    choice10_table = simulate_fixed_sequence_choice10(
        dz_comp_values=[0.90, 1.00, 1.25, 1.50],
        dz_r0_values=[0.60, 0.80, 0.90, 1.25, 1.50, 2.00],
        rho=0.5,
        trials=10_000,
        seed=seed,
    )
    ties = discrete_tie_table()
    discrete_floor = simulate_discrete_floor_regime(trials=2_000, bootstrap_draws=1_000, seed=seed)

    return {
        "format": "exp32-power-table/1",
        "assumptions": "Sequence pairs are simulated as independent Normal draws; the six sequences "
        "of a model share 12 tasks, so the figures are approximate. The discrete regime uses the "
        "six standing conventions and one contrast, not the two-competitor H1 test.",
        "script": "power_sim.py",
        "seed": seed,
        "design_parameters": {
            "total_paired_sequences": N_TOTAL,
            "strata": 2,
            "sequences_per_stratum": N_PER_STRATUM,
            "sign_flip_permutations": 1 << N_TOTAL,
            "alpha_two_sided": ALPHA,
            "not_worse_margin_violations_per_task": DELTA_NW,
        },
        "headline_figures": {
            "mde_80_dz_sign_flip_only": mde_80_sign_flip,
            "mde_80_dz_full_superior_rule": mde_80_full_rule,
            "power_at_dz_0_60_sign_flip_only": by_dz_10k[0.60]["power_sign_flip_only"],
            "power_at_dz_0_60_full_superior_rule": by_dz_10k[0.60]["power_full_superior_rule"],
            "power_at_dz_0_80_sign_flip_only": by_dz_10k[0.80]["power_sign_flip_only"],
            "power_at_dz_0_80_full_superior_rule": by_dz_10k[0.80]["power_full_superior_rule"],
            "power_at_dz_0_90_sign_flip_only": by_dz_10k[0.90]["power_sign_flip_only"],
            "power_at_dz_0_90_full_superior_rule": by_dz_10k[0.90]["power_full_superior_rule"],
            "power_at_dz_1_00_sign_flip_only": by_dz_10k[1.00]["power_sign_flip_only"],
            "power_at_dz_1_00_full_superior_rule": by_dz_10k[1.00]["power_full_superior_rule"],
            "min_non_zero_sequences_for_alpha_0_05": 6,
        },
        "single_contrast_10000_trials": curve_10k,
        "single_contrast_5000_trial_cross_check": check_5k,
        "extrapolated_violation_unit_mde_80": violation_mdes,
        "two_competitor_iut_10000_trials": iut_table,
        "choice_10_fixed_sequence_10000_trials": choice10_table,
        "discrete_tied_sequence_exact_bounds": ties,
        "discrete_floor_clamped_2000_trials": discrete_floor,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Generate or verify Experiment 32 power-table.json.")
    parser.add_argument("--seed", type=int, default=0, help="Deterministic PRNG seed (default: 0).")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="Target JSON path.")
    parser.add_argument("--verify", action="store_true", help="Verify existing output matches deterministic rerun.")
    args = parser.parse_args(argv)

    table = build_power_table(seed=args.seed)
    rendered = json.dumps(table, indent=2) + "\n"
    digest = hashlib.sha256(rendered.encode("utf-8")).hexdigest()

    if args.verify:
        if not args.out.is_file():
            raise SystemExit(f"Missing {args.out}")
        existing = args.out.read_text(encoding="utf-8")
        if existing != rendered:
            raise SystemExit(f"Mismatch in {args.out}: deterministic rerun produced different bytes.")
        print(f"Verified {args.out.name} (sha256={digest})")
        return 0

    args.out.write_text(rendered, encoding="utf-8")
    print(f"Wrote {args.out.name} (sha256={digest})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
