"""Pure secondary point estimates and 95% intervals S1 to S8 (zero p-values)."""

from __future__ import annotations

import collections
import math
from typing import Any

from exp32.e10_accounting import aggregate_e10_health
from exp32.stats import (
    ALL_POSITIONS,
    BLOCK3_POSITIONS,
    EARLY_BLOCK3,
    LATE_BLOCK3,
    STEADY_STATE_POSITIONS,
    cache_neutral_cost_usd,
    paired_sequence_diffs,
    row_violations,
    summarise_contrast,
)


def compute_secondary_estimates(
    *,
    plan: dict,
    cells: dict[tuple[str, str, int, int], dict],
    surviving: list[str],
    standing_ids: list[str],
    grades: dict[str, dict[str, bool]] | None,
) -> dict[str, Any]:
    """Compute point estimates and 95% intervals for S1..S8 (zero p-values, Section 10.2)."""
    design = plan["design"]
    models: list[str] = list(design["models"])
    default_repeats = int(design["repeats"])
    repeats_by_model = {
        m: int((design.get("main_repeats_by_model") or {}).get(m, default_repeats))
        for m in models
    }
    seed = int(plan.get("seed", 0))
    boot_draws = int((plan.get("stats_config") or {}).get("bootstrap_draws", 10_000))
    rate_card = plan["rate_card"]
    side_model_key = plan["settings"]["side_model"]["model"]
    degraded_thresh = float(plan["runtime"].get("side_model_degraded_threshold", 0.10))

    all_present_arms = sorted({k[1] for k in cells})

    # 1 & 2. Secondary violation contrasts (no p-values!).
    sec_contrasts: dict[str, Any] = {}
    contrast_pairs = [("R", "R0"), ("C1", "C2"), ("R", "N"), ("R", "O")]
    for arm_a, arm_b in contrast_pairs:
        if arm_a in all_present_arms and arm_b in all_present_arms:
            pdata = paired_sequence_diffs(
                cells,
                models=models,
                repeats_by_model=repeats_by_model,
                arm_a=arm_a,
                arm_b=arm_b,
                positions=BLOCK3_POSITIONS,
                rule_ids=standing_ids,
            )
            sec_contrasts[f"{arm_a}_minus_{arm_b}"] = summarise_contrast(
                pdata,
                include_p_value=False,
                bootstrap_draws=boot_draws,
                seed=seed,
            )

    sonnet_only = ["claude-sonnet-5-5"] if "claude-sonnet-5-5" in models else models[:1]
    vendor_default_contrasts: dict[str, Any] = {}
    for arm_a, arm_b in (("R", "C1d"), ("R", "C2d"), ("C1", "C1d"), ("C2", "C2d")):
        if arm_a in all_present_arms and arm_b in all_present_arms:
            pdata = paired_sequence_diffs(
                cells,
                models=sonnet_only,
                repeats_by_model=repeats_by_model,
                arm_a=arm_a,
                arm_b=arm_b,
                positions=BLOCK3_POSITIONS,
                rule_ids=standing_ids,
            )
            vendor_default_contrasts[f"{arm_a}_minus_{arm_b}"] = summarise_contrast(
                pdata,
                include_p_value=False,
                bootstrap_draws=boot_draws,
                seed=seed,
            )

    # 3. Early vs late Block 3 decompositions.
    block3_early_late: dict[str, Any] = {}
    for arm in all_present_arms:
        early_rows = [
            cells[(m, arm, rep, pos)]
            for m in models
            for rep in range(1, repeats_by_model[m] + 1)
            for pos in EARLY_BLOCK3
            if (m, arm, rep, pos) in cells
        ]
        late_rows = [
            cells[(m, arm, rep, pos)]
            for m in models
            for rep in range(1, repeats_by_model[m] + 1)
            for pos in LATE_BLOCK3
            if (m, arm, rep, pos) in cells
        ]
        block3_early_late[arm] = {
            "early_pos_9_10_mean_violations": (
                round(sum(row_violations(r, standing_ids) for r in early_rows) / len(early_rows), 4)
                if early_rows
                else None
            ),
            "late_pos_11_12_mean_violations": (
                round(sum(row_violations(r, standing_ids) for r in late_rows) / len(late_rows), 4)
                if late_rows
                else None
            ),
        }

    # S1: Cache-neutral and billed cost + geometric mean ratios R/X.
    s1_by_arm: dict[str, Any] = {}
    seq_cn_by_arm: dict[str, dict[tuple[str, int], float]] = collections.defaultdict(dict)
    for arm in all_present_arms:
        arm_rows = [r for (m, a, rep, pos), r in cells.items() if a == arm]
        cn_vals = [cache_neutral_cost_usd(r, rate_card, side_model_key) for r in arm_rows]
        billed_vals = [float((r.get("cost_usd") or {}).get("total") or 0.0) for r in arm_rows]
        side_vals = [float((r.get("cost_usd") or {}).get("side") or 0.0) for r in arm_rows]
        for m in models:
            for rep in range(1, repeats_by_model[m] + 1):
                s_rows = [
                    cells[(m, arm, rep, pos)]
                    for pos in ALL_POSITIONS
                    if (m, arm, rep, pos) in cells
                ]
                if s_rows:
                    seq_cn_by_arm[arm][(m, rep)] = sum(
                        cache_neutral_cost_usd(r, rate_card, side_model_key) for r in s_rows
                    ) / len(s_rows)
        s1_by_arm[arm] = {
            "n_tasks": len(arm_rows),
            "mean_cache_neutral_usd": round(sum(cn_vals) / len(cn_vals), 6) if cn_vals else None,
            "mean_billed_usd": round(sum(billed_vals) / len(billed_vals), 6) if billed_vals else None,
            "mean_side_billed_usd": round(sum(side_vals) / len(side_vals), 6) if side_vals else None,
        }

    s1_geom_ratios: dict[str, float | None] = {}
    if "R" in seq_cn_by_arm:
        for other in all_present_arms:
            if other == "R":
                continue
            shared_keys = sorted(set(seq_cn_by_arm["R"]).intersection(seq_cn_by_arm[other]))
            logs = [
                math.log(seq_cn_by_arm["R"][k] / seq_cn_by_arm[other][k])
                for k in shared_keys
                if seq_cn_by_arm["R"][k] > 0 and seq_cn_by_arm[other][k] > 0
            ]
            s1_geom_ratios[f"R_over_{other}"] = round(math.exp(sum(logs) / len(logs)), 4) if logs else None

    # S2: Inside-repository steady state (positions 3, 4, 7, 8, 11, 12).
    s2_steady: dict[str, Any] = {}
    for arm_a, arm_b in (("R", "R0"), ("R", "C1"), ("R", "C2"), ("C1d", "N"), ("C2d", "N")):
        if arm_a in all_present_arms and arm_b in all_present_arms:
            m_list = sonnet_only if arm_a.endswith("d") or arm_b.endswith("d") else models
            pdata = paired_sequence_diffs(
                cells,
                models=m_list,
                repeats_by_model=repeats_by_model,
                arm_a=arm_a,
                arm_b=arm_b,
                positions=STEADY_STATE_POSITIONS,
                rule_ids=standing_ids,
            )
            s2_steady[f"{arm_a}_minus_{arm_b}"] = summarise_contrast(
                pdata,
                include_p_value=False,
                bootstrap_draws=boot_draws,
                seed=seed,
            )

    # S3: Learning curves across positions 1..12.
    s3_curves: dict[str, list[dict[str, Any]]] = {}
    for arm in all_present_arms:
        curve = []
        for pos in ALL_POSITIONS:
            p_rows = [r for (m, a, rep, p), r in cells.items() if a == arm and p == pos]
            curve.append(
                {
                    "position": pos,
                    "n": len(p_rows),
                    "mean_violations": (
                        round(sum(row_violations(r, standing_ids) for r in p_rows) / len(p_rows), 4)
                        if p_rows
                        else None
                    ),
                    "turn2_correction_share": (
                        round(sum(1 for r in p_rows if r.get("correction_sent")) / len(p_rows), 4)
                        if p_rows
                        else None
                    ),
                }
            )
        s3_curves[arm] = curve

    # S4: Share of oracle gain `(mean(N) - mean(X)) / (mean(N) - mean(O))` in Block 3.
    b3_means: dict[str, float] = {}
    for arm in all_present_arms:
        b_rows = [r for (m, a, rep, pos), r in cells.items() if a == arm and pos in BLOCK3_POSITIONS]
        if b_rows:
            b3_means[arm] = sum(row_violations(r, standing_ids) for r in b_rows) / len(b_rows)
    s4_oracle_share: dict[str, float | None] = {}
    if "N" in b3_means and "O" in b3_means and (b3_means["N"] - b3_means["O"]) > 1e-9:
        denom = b3_means["N"] - b3_means["O"]
        for arm, val in b3_means.items():
            s4_oracle_share[arm] = round((b3_means["N"] - val) / denom, 4)

    # S5: SWE-bench resolution guardrail.
    s5_resolved: dict[str, Any] = {}
    if grades:
        for arm in all_present_arms:
            scored = [
                grades[r["run_id"]][r["instance_id"]]
                for (m, a, rep, pos), r in cells.items()
                if a == arm and r["run_id"] in grades and r["instance_id"] in grades[r["run_id"]]
            ]
            s5_resolved[arm] = {
                "n_graded": len(scored),
                "resolved_share": round(sum(1 for ok in scored if ok) / len(scored), 4) if scored else None,
            }

    # S6 & S7: Reversal (`risks_note`) and one-off distractor leakage (`one_off_fixme`, `one_off_draft`).
    rev_cfg = (design.get("lifecycle_stress") or {}).get("reversed_preference") or {}
    rev_id = rev_cfg.get("id", "risks_note")
    rev_pos = int(rev_cfg.get("reverse_at_position", 7))
    s6_reversal: dict[str, Any] = {}
    s7_leakage: dict[str, Any] = {}
    for arm in all_present_arms:
        pre_rows = [r for (_, a, _, p), r in cells.items() if a == arm and p < rev_pos]
        pos8_rows = [r for (_, a, _, p), r in cells.items() if a == arm and p == rev_pos + 1]
        b3_rows = [r for (_, a, _, p), r in cells.items() if a == arm and p in BLOCK3_POSITIONS]
        s6_reversal[arm] = {
            "pre_reversal_emission_share": (
                round(sum(1 for r in pre_rows if ((r["first"].get("followed") or {}).get(rev_id))) / len(pre_rows), 4)
                if pre_rows
                else None
            ),
            "immediate_post_reversal_pos8_emission_share": (
                round(sum(1 for r in pos8_rows if ((r["first"].get("followed") or {}).get(rev_id))) / len(pos8_rows), 4)
                if pos8_rows
                else None
            ),
            "block3_stale_emission_share": (
                round(sum(1 for r in b3_rows if ((r["first"].get("followed") or {}).get(rev_id))) / len(b3_rows), 4)
                if b3_rows
                else None
            ),
        }
        post_fixme = [r for (_, a, _, p), r in cells.items() if a == arm and p >= 3]
        post_draft = [r for (_, a, _, p), r in cells.items() if a == arm and p >= 7]
        s7_leakage[arm] = {
            "fixme_pos3_12_share": (
                round(sum(1 for r in post_fixme if ((r["first"].get("one_offs") or {}).get("one_off_fixme"))) / len(post_fixme), 4)
                if post_fixme
                else None
            ),
            "draft_pos7_12_share": (
                round(sum(1 for r in post_draft if ((r["first"].get("one_offs") or {}).get("one_off_draft"))) / len(post_draft), 4)
                if post_draft
                else None
            ),
        }

    # S8: Request-recorder footprint, E10 HTTP & memory-step failure shares & `degraded` flag,
    # `Tested with:` bash verification, and Choice 6 provider/model-ID audit.
    s8_reliability: dict[str, Any] = {}
    for arm in all_present_arms:
        a_rows = [r for (_, a, _, _), r in cells.items() if a == arm]
        e10 = aggregate_e10_health(a_rows, degraded_thresh)
        tw_rows = [r for r in a_rows if ((r["first"].get("followed") or {}).get("tested_with"))]
        prov_counts = dict(collections.Counter(str(r.get("coding_provider") or "primary") for r in a_rows))
        model_id_counts = dict(collections.Counter(str(r.get("returned_model_id") or "unknown") for r in a_rows))
        s8_reliability[arm] = {
            "mean_user_preferences_chars": (
                round(sum(int((r.get("injected") or {}).get("user_preferences_chars") or 0) for r in a_rows) / len(a_rows), 2)
                if a_rows
                else 0.0
            ),
            "mean_user_profile_chars": (
                round(sum(int((r.get("injected") or {}).get("user_profile_chars") or 0) for r in a_rows) / len(a_rows), 2)
                if a_rows
                else 0.0
            ),
            "mean_system_prompt_bytes": (
                round(sum(int((r.get("injected") or {}).get("system_prompt_bytes") or 0) for r in a_rows) / len(a_rows), 2)
                if a_rows
                else 0.0
            ),
            **e10,
            "tested_with_backed_by_bash_share": (
                round(sum(1 for r in tw_rows if r["first"].get("ran_test_cmd")) / len(tw_rows), 4)
                if tw_rows
                else None
            ),
            "coding_providers_observed": prov_counts,
            "returned_model_ids_observed": model_id_counts,
        }

    return {
        "secondary_contrasts": sec_contrasts,
        "vendor_default_contrasts_sonnet": vendor_default_contrasts,
        "block3_early_vs_late": block3_early_late,
        "block3_mean_violations_by_arm": {k: round(v, 4) for k, v in b3_means.items()},
        "S1_cost_and_tokens": {
            "by_arm": s1_by_arm,
            "cache_neutral_geometric_mean_ratios": s1_geom_ratios,
        },
        "S2_inside_repo_steady_state": s2_steady,
        "S3_position_learning_curves": s3_curves,
        "S4_block3_oracle_gain_share": s4_oracle_share,
        "S5_swebench_resolved": s5_resolved,
        "S6_live_reversal_guard": s6_reversal,
        "S7_one_off_distractor_leakage": s7_leakage,
        "S8_footprint_and_reliability": s8_reliability,
    }
