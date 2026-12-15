"""Pure confirmatory H1/H2 fixed-sequence verdict and Section 9.3 three-outcome classification."""

from __future__ import annotations

from typing import Any

from exp32.competitor_meta import active_arms_for_model
from exp32.stats import BLOCK3_POSITIONS, paired_sequence_diffs, summarise_contrast

VERDICT_TEXT_H1_PASS_H2_FAIL = (
    "OMMS beats the competitors, but the added benefit of `userPreferences` "
    "over the existing user-profile feature is not shown."
)


def classify_three_outcomes(
    contrast_summary: dict[str, Any],
    *,
    margin_ni: float,
    bound_estimator: str,
    confirmatory_mode: bool,
    gate_passed: bool = True,
) -> dict[str, Any]:
    """Section 9.3 three-outcome classification (`superior`, `not worse`, `inconclusive or worse`)."""
    boot_upper = contrast_summary["stratified_bootstrap_ci95"][1]
    t_upper = contrast_summary["descriptive_paired_t_ci95"][1]
    upper_bound = t_upper if bound_estimator == "paired_t" else boot_upper
    comp_sup = bool(contrast_summary.get("passes_section_9_2", False))

    if comp_sup:
        ungated = "superior"
    elif upper_bound is not None and upper_bound < margin_ni:
        ungated = "not worse"
    else:
        ungated = "inconclusive or worse"

    if gate_passed and comp_sup:
        gated = "superior"
    elif upper_bound is not None and upper_bound < margin_ni:
        gated = "not worse"
    else:
        gated = "inconclusive or worse"

    return {
        "outcome": gated,
        "ungated_component_outcome": ungated,
        "status": "confirmatory" if confirmatory_mode else "descriptive",
        "margin_ni": margin_ni,
        "bound_estimator": bound_estimator,
        "upper_bound_95": upper_bound,
        "bootstrap_upper_95": boot_upper,
        "paired_t_upper_95": t_upper,
    }


def _check_strata_completeness(
    cells: dict[tuple[str, str, int, int], dict],
    models: list[str],
    repeats_by_model: dict[str, int],
    required_arms: list[str],
) -> tuple[dict[str, bool], dict[str, int]]:
    stratum_complete: dict[str, bool] = {}
    missing_cells_by_model: dict[str, int] = {}
    for m in models:
        missing = 0
        for rep in range(1, repeats_by_model[m] + 1):
            for arm in required_arms:
                for pos in BLOCK3_POSITIONS:
                    if (m, arm, rep, pos) not in cells:
                        missing += 1
        missing_cells_by_model[m] = missing
        stratum_complete[m] = missing == 0
    return stratum_complete, missing_cells_by_model


def _evaluate_stage_verdict(
    *,
    models: list[str],
    repeats_by_model: dict[str, int],
    stratum_complete: dict[str, bool],
    lost_models: set[str],
    allow_single_model: bool,
    contrasts: list[dict[str, Any]],
    blind_audit_agreement: float | None,
    pass_reason: str,
    fail_reason: str,
    blind_audit_missing: bool = False,
) -> tuple[str, str]:
    """Evaluate the ordered 4-verdict rule (Section 9.5) for one stage's contrast list."""
    if blind_audit_missing:
        return ("withheld pending audit", "blind_audit_result_missing")
    if blind_audit_agreement is not None and blind_audit_agreement < 0.90 - 1e-12:
        return (
            "withheld pending audit",
            f"blind_audit_agreement_{blind_audit_agreement:.3f}_below_0.90",
        )

    active_complete = [m for m in models if stratum_complete[m] and m not in lost_models]
    unexplained_incomplete = [m for m in models if not stratum_complete[m] and m not in lost_models]

    if not active_complete or unexplained_incomplete:
        return (
            "withheld",
            f"incomplete_stratum_requires_rerun_under_choice_15:{unexplained_incomplete or models}",
        )
    if len(active_complete) < len(models) and not allow_single_model:
        return ("withheld", "single_model_verdict_disabled_by_choice_6")
    if any(c["n_sequences"] < 6 for c in contrasts):
        return ("withheld", "fewer_than_6_usable_paired_sequences")
    if len(active_complete) == 1 and any(c["non_zero_sequences"] < 6 for c in contrasts):
        return ("withheld", "single_model_stratum_has_ties_k_nz_below_6")

    if len(active_complete) == len(models) and all(c["passes_section_9_2"] for c in contrasts):
        return ("pass", pass_reason)

    if (
        len(active_complete) == 1
        and repeats_by_model[active_complete[0]] == 6
        and all(c["wins_ties_losses"][0] == 6 and c["passes_section_9_2"] for c in contrasts)
    ):
        surviving_model = active_complete[0]
        return (
            f"single-model ({surviving_model})",
            f"last_resort_single_model_6_of_6_on_{surviving_model}",
        )

    return ("fail", fail_reason)


def evaluate_primary_verdict(
    *,
    plan: dict,
    cells: dict[tuple[str, str, int, int], dict],
    rule_ids: list[str],
    blind_audit_agreement: float | None = None,
    blind_audit_missing: bool = False,
    last_resort_lost_models: set[str] | None = None,
) -> dict[str, Any]:
    """Evaluate Section 9.5 ordered four-verdict rule under Choice 10 (H1 competitors -> H2 R vs R0).

    Primary (H1, tested first): Arm R vs every qualifying competitor shared arm (C1, C2) via IUT at alpha=0.05.
    Secondary in fixed sequence (H2, tested only if H1 passes): Arm R vs Arm R0 feature ablation at alpha=0.05.
    Under Edge Case E9 (zero qualifying competitors), H1 falls back to Arm R vs Arm R0 alone.
    """
    design = plan["design"]
    choices = plan.get("owner_choices") or {}
    models: list[str] = list(design["models"])
    default_repeats = int(design["repeats"])
    repeats_by_model = {
        m: int((design.get("main_repeats_by_model") or {}).get(m, default_repeats))
        for m in models
    }

    comp_arms = [
        a
        for a in ("C1", "C2")
        if any(a in active_arms_for_model(plan, m) for m in models)
    ]
    e9_fallback = len(comp_arms) == 0
    primary_targets = ["R0"] if e9_fallback else comp_arms

    test_structure = choices.get("choice_10_test_structure", "fixed_sequence_iut_then_r0")
    use_fixed_seq = (test_structure == "fixed_sequence_iut_then_r0") and not e9_fallback
    margin_ni = float(choices.get("choice_1_not_worse_margin", 0.50))
    bound_est = str(choices.get("choice_17_not_worse_bound_estimator", "stratified_bootstrap"))
    lost_models = set(last_resort_lost_models or set())
    seed = int(plan.get("seed", 0))
    boot_draws = int((plan.get("stats_config") or {}).get("bootstrap_draws", 10_000))
    allow_single_model = choices.get(
        "choice_6_model_loss_policy",
        "no_failover_retry_vendor_pause_on_account_block",
    ) in (
        "no_failover_retry_vendor_pause_on_account_block",
        "switch_provider_same_model_then_single_model",
        "single_model_allowed",
    )

    # Completeness for H1 ({R} U C, or {R, R0} under E9) and H2 ({R, R0}).
    h1_required_arms = sorted({"R", *primary_targets})
    stratum_complete_h1, missing_h1 = _check_strata_completeness(
        cells, models, repeats_by_model, h1_required_arms
    )
    stratum_complete_h2, missing_h2 = _check_strata_completeness(
        cells, models, repeats_by_model, ["R", "R0"]
    )
    all_req_arms = sorted({"R", *primary_targets, *(["R0"] if use_fixed_seq else [])})
    _, missing_all = _check_strata_completeness(cells, models, repeats_by_model, all_req_arms)

    active_complete_h1 = [m for m in models if stratum_complete_h1[m] and m not in lost_models]
    reduced_repeats = any(repeats_by_model[m] < 6 for m in active_complete_h1)
    two_full_strata_h1 = (
        len(active_complete_h1) == len(models)
        and all(repeats_by_model[m] == 6 for m in models)
    )

    eval_models_h1 = active_complete_h1 if active_complete_h1 else models
    h1_components: dict[str, dict[str, Any]] = {}
    for target in primary_targets:
        pdata = paired_sequence_diffs(
            cells,
            models=eval_models_h1,
            repeats_by_model=repeats_by_model,
            arm_a="R",
            arm_b=target,
            positions=BLOCK3_POSITIONS,
            rule_ids=rule_ids,
        )
        h1_components[target] = summarise_contrast(
            pdata,
            include_p_value=True,
            bootstrap_draws=boot_draws,
            seed=seed,
        )

    h1_verdict, h1_reason = _evaluate_stage_verdict(
        models=models,
        repeats_by_model=repeats_by_model,
        stratum_complete=stratum_complete_h1,
        lost_models=lost_models,
        allow_single_model=allow_single_model,
        contrasts=list(h1_components.values()),
        blind_audit_agreement=blind_audit_agreement,
        blind_audit_missing=blind_audit_missing,
        pass_reason="e9_r_vs_r0_passed" if e9_fallback else "h1_all_competitors_passed",
        fail_reason="e9_r_vs_r0_not_rejected" if e9_fallback else "h1_competitor_iut_not_rejected",
    )
    h1_passed = h1_verdict == "pass" or h1_verdict.startswith("single-model (")

    # Section 9.3 three-outcome reading for each H1 competitor (no longer gated by R vs R0).
    three_outcomes: dict[str, dict[str, Any]] = {}
    for target, csum in h1_components.items():
        three_outcomes[target] = classify_three_outcomes(
            csum,
            margin_ni=margin_ni,
            bound_estimator=bound_est,
            confirmatory_mode=(two_full_strata_h1 and not h1_verdict.startswith("withheld")),
            gate_passed=True,
        )

    strongest_competitor = (
        max(h1_components, key=lambda k: h1_components[k]["exact_sign_flip_p"])
        if h1_components
        else None
    )

    # Step 2 (H2): Arm R vs Arm R0 feature ablation, evaluated confirmatorily only if H1 passes.
    h2_summary: dict[str, Any] | None = None
    h2_verdict = "not_applicable"
    h2_reason = "single_stage_or_e9_fallback"
    h2_passed = False

    if use_fixed_seq:
        active_complete_h2 = [m for m in models if stratum_complete_h2[m] and m not in lost_models]
        eval_models_h2 = active_complete_h2 if active_complete_h2 else models
        p_r0 = paired_sequence_diffs(
            cells,
            models=eval_models_h2,
            repeats_by_model=repeats_by_model,
            arm_a="R",
            arm_b="R0",
            positions=BLOCK3_POSITIONS,
            rule_ids=rule_ids,
        )
        h2_summary = summarise_contrast(
            p_r0,
            include_p_value=True,
            bootstrap_draws=boot_draws,
            seed=seed,
        )
        if h1_verdict.startswith("withheld"):
            h2_verdict = h1_verdict
            h2_reason = "h2_withheld_because_h1_withheld"
        elif not h1_passed:
            h2_verdict = "fail (gated by H1)"
            h2_reason = "h2_gated_by_h1_competitor_iut_not_rejected"
        else:
            h2_verdict, h2_reason = _evaluate_stage_verdict(
                models=models,
                repeats_by_model=repeats_by_model,
                stratum_complete=stratum_complete_h2,
                lost_models=lost_models,
                allow_single_model=allow_single_model,
                contrasts=[h2_summary],
                blind_audit_agreement=blind_audit_agreement,
                blind_audit_missing=blind_audit_missing,
                pass_reason="h2_r_vs_r0_ablation_passed",
                fail_reason="h2_r_vs_r0_ablation_not_rejected",
            )
            # In single-model H1 mode, H2 cannot exceed single-model on that same surviving model.
            if h1_verdict.startswith("single-model (") and h2_verdict == "pass":
                surviving_model = active_complete_h1[0]
                h2_verdict = f"single-model ({surviving_model})"
                h2_reason = f"h2_single_model_on_{surviving_model}"
            h2_passed = h2_verdict == "pass" or h2_verdict.startswith("single-model (")

    # Plain-language combined verdict text.
    if h1_verdict.startswith("withheld"):
        verdict_text = f"Primary H1 verdict is {h1_verdict} ({h1_reason})."
    elif not use_fixed_seq:
        if h1_passed:
            verdict_text = (
                "OMMS with `userPreferences` beats Arm R0 (E9 fallback H1 passed)."
                if e9_fallback
                else "OMMS beats all qualifying competitors (single-stage H1 passed)."
            )
        else:
            verdict_text = (
                "E9 fallback H1 (Arm R vs Arm R0) did not pass."
                if e9_fallback
                else "H1 (OMMS vs qualifying competitors) did not pass."
            )
    elif h1_passed and h2_passed:
        verdict_text = (
            "OMMS beats the competitors (H1 passed), and the added benefit of `userPreferences` "
            "over the existing user-profile feature is shown (H2 passed)."
        )
    elif h1_passed and h2_verdict == "fail":
        verdict_text = VERDICT_TEXT_H1_PASS_H2_FAIL
    elif h1_passed and h2_verdict.startswith("withheld"):
        verdict_text = (
            f"OMMS beats the competitors (H1 {h1_verdict}), while the H2 `userPreferences` "
            f"ablation verdict is {h2_verdict}."
        )
    else:
        verdict_text = (
            "H1 (OMMS vs qualifying competitors) did not pass; confirmatory testing stops at H1 "
            "(H2 is gated by H1)."
        )

    return {
        "verdict": h1_verdict,
        "verdict_reason": h1_reason,
        "verdict_text": verdict_text,
        "test_structure": test_structure,
        "e9_fallback_to_r0": e9_fallback,
        "primary_competitors": primary_targets,
        "strongest_empirical_competitor": strongest_competitor,
        "stratum_complete": stratum_complete_h1,
        "stratum_complete_h2": stratum_complete_h2,
        "missing_block3_cells_by_model": missing_all,
        "missing_h1_block3_cells_by_model": missing_h1,
        "missing_h2_block3_cells_by_model": missing_h2,
        "active_complete_models": active_complete_h1,
        "reduced_repeats_mode": reduced_repeats,
        "h1_verdict": h1_verdict,
        "h1_passed": h1_passed,
        "h1_components": h1_components,
        "h2_verdict": h2_verdict,
        "h2_verdict_reason": h2_reason,
        "h2_passed": h2_passed,
        "h2_r_vs_r0_ablation": h2_summary if use_fixed_seq else None,
        "three_outcome_by_competitor": three_outcomes,
    }
