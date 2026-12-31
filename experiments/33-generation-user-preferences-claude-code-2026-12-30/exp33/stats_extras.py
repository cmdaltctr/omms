"""Pre-specified exploratory diagnostics for Experiment 33: modality split, LORO, cost ratios, and provenance."""

from __future__ import annotations

from typing import Any, Callable

ALL_POSITIONS: tuple[int, ...] = tuple(range(1, 13))
BLOCK3_POSITIONS: tuple[int, ...] = (9, 10, 11, 12)


def split_standing_by_modality(
    standing_rules: list[str],
    prefs: list[dict[str, Any]],
) -> dict[str, list[str]]:
    """Split standing preference IDs into `patch` vs `message` rules from `preferences.json`."""
    by_id = {str(p["id"]): str(p.get("checked_in") or "") for p in prefs}
    patch_rules = [pid for pid in standing_rules if by_id.get(pid) == "patch"]
    message_rules = [pid for pid in standing_rules if by_id.get(pid) == "message"]
    other_rules = [pid for pid in standing_rules if pid not in patch_rules and pid not in message_rules]
    out = {"patch": patch_rules, "message": message_rules}
    if other_rules:
        out["other"] = other_rules
    return out


def build_modality_contrasts(
    cells: dict[tuple[str, int, int], dict[str, Any]],
    *,
    contrasts: tuple[tuple[str, str], ...],
    repeats: int,
    modality_rules: dict[str, list[str]],
    draws: int,
    seed: int,
    contrast_fn: Callable[..., dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    """Paired Block 3 sequence contrasts split by rule modality (`patch` vs `message`)."""
    out: dict[str, dict[str, Any]] = {}
    for modality, rule_ids in modality_rules.items():
        if not rule_ids:
            continue
        mod_map: dict[str, Any] = {}
        for arm_a, arm_b in contrasts:
            key = f"{arm_a}_minus_{arm_b}"
            mod_map[key] = contrast_fn(
                cells,
                arm_a=arm_a,
                arm_b=arm_b,
                repeats=repeats,
                positions=BLOCK3_POSITIONS,
                rule_ids=rule_ids,
                bootstrap_draws=draws,
                seed=seed,
                salt_prefix=f"b3-{modality}",
            )
        out[modality] = {"rules": rule_ids, "rule_count": len(rule_ids), "contrasts": mod_map}
    return out


def build_loro_block3(
    cells: dict[tuple[str, int, int], dict[str, Any]],
    *,
    plan: dict[str, Any],
    contrasts: tuple[tuple[str, str], ...],
    rule_ids: list[str],
    draws: int,
    seed: int,
    contrast_fn: Callable[..., dict[str, Any]],
) -> dict[str, Any]:
    """Leave-One-Repository-Out sensitivity on Block 3 (`n = 4` permutations when each Block 3 repo is dropped)."""
    repeats = int(plan["design"]["repeats"])
    repos = list(plan["design"]["repositories"])
    block_order = plan["design"]["block_order"]
    out: dict[str, Any] = {}
    for dropped_repo in repos:
        kept_repeats = tuple(
            rep for rep in range(1, repeats + 1) if str(block_order[str(rep)][2]) != dropped_repo
        )
        repo_contrasts: dict[str, Any] = {}
        for arm_a, arm_b in contrasts:
            key = f"{arm_a}_minus_{arm_b}"
            repo_contrasts[key] = contrast_fn(
                cells,
                arm_a=arm_a,
                arm_b=arm_b,
                repeats=repeats,
                positions=BLOCK3_POSITIONS,
                rule_ids=rule_ids,
                bootstrap_draws=draws,
                seed=seed,
                salt_prefix=f"loro-{dropped_repo}",
                allowed_repeats=kept_repeats,
            )
        out[dropped_repo] = {
            "dropped_block3_repository": dropped_repo,
            "kept_repeats": list(kept_repeats),
            "contrasts": repo_contrasts,
        }
    return out


def _summarise_ratio_vector(
    ratios: list[float],
    *,
    label: str,
    draws: int,
    seed: int,
    salt: str,
    bootstrap_fn: Callable[..., list[float | None]],
) -> dict[str, Any]:
    if not ratios:
        return {
            "ratio": label,
            "n_sequences": 0,
            "mean_ratio": None,
            "min_ratio": None,
            "max_ratio": None,
            "bootstrap_ci95": [None, None],
        }
    return {
        "ratio": label,
        "n_sequences": len(ratios),
        "mean_ratio": round(sum(ratios) / len(ratios), 6),
        "min_ratio": round(min(ratios), 6),
        "max_ratio": round(max(ratios), 6),
        "bootstrap_ci95": bootstrap_fn(ratios, draws=draws, seed=seed, salt=salt),
    }


def build_cost_ratios(
    cells: dict[tuple[str, int, int], dict[str, Any]],
    *,
    contrasts: tuple[tuple[str, str], ...],
    repeats: int,
    draws: int,
    seed: int,
    cn_cost_fn: Callable[[dict[str, Any]], float],
    bootstrap_fn: Callable[..., list[float | None]],
) -> dict[str, Any]:
    """Paired sequence-total cost ratios (`arm_a / arm_b`) for billed and cache-neutral USD."""
    out: dict[str, Any] = {}
    for arm_a, arm_b in contrasts:
        billed_ratios: list[float] = []
        cn_ratios: list[float] = []
        for rep in range(1, repeats + 1):
            shared = [p for p in ALL_POSITIONS if (arm_a, rep, p) in cells and (arm_b, rep, p) in cells]
            if len(shared) < 2:
                continue
            billed_a = sum(float((cells[(arm_a, rep, p)].get("cost_usd") or {}).get("total") or 0.0) for p in shared)
            billed_b = sum(float((cells[(arm_b, rep, p)].get("cost_usd") or {}).get("total") or 0.0) for p in shared)
            if billed_b > 1e-12:
                billed_ratios.append(billed_a / billed_b)
            cn_a = sum(cn_cost_fn(cells[(arm_a, rep, p)]) for p in shared)
            cn_b = sum(cn_cost_fn(cells[(arm_b, rep, p)]) for p in shared)
            if cn_b > 1e-12:
                cn_ratios.append(cn_a / cn_b)
        key = f"{arm_a}_over_{arm_b}"
        label = f"{arm_a} / {arm_b}"
        out[key] = {
            "billed": _summarise_ratio_vector(
                billed_ratios,
                label=label,
                draws=draws,
                seed=seed,
                salt=f"cost-billed:{arm_a}/{arm_b}",
                bootstrap_fn=bootstrap_fn,
            ),
            "cache_neutral": _summarise_ratio_vector(
                cn_ratios,
                label=label,
                draws=draws,
                seed=seed,
                salt=f"cost-cn:{arm_a}/{arm_b}",
                bootstrap_fn=bootstrap_fn,
            ),
        }
    return out


def collect_phase_diagnostics(
    rows: list[dict[str, Any]],
    usable_cells: dict[tuple[str, int, int], dict[str, Any]],
    *,
    arms: list[str],
    phase: str,
    is_usable_fn: Callable[[dict[str, Any]], bool],
) -> tuple[dict[str, dict[str, int]], dict[str, list[str]]]:
    """Count excluded infra cells, no-test Turn 1 answers, and observed API-returned model IDs."""
    latest_all: dict[tuple[str, int, int], dict[str, Any]] = {}
    raw_infra_by_arm: dict[str, int] = {a: 0 for a in arms}
    for row in rows:
        if row.get("phase") != phase:
            continue
        arm = str(row.get("arm") or "")
        if arm in raw_infra_by_arm and row.get("status") == "infra_error":
            raw_infra_by_arm[arm] += 1
        if arm in raw_infra_by_arm and "repeat" in row and "position" in row:
            latest_all[(arm, int(row["repeat"]), int(row["position"]))] = row

    per_arm_counts: dict[str, dict[str, int]] = {}
    agent_models: set[str] = set()
    side_models: set[str] = set()

    for arm in arms:
        excluded_final = sum(
            1 for (a, _r, _p), row in latest_all.items() if a == arm and not is_usable_fn(row)
        )
        arm_usable = [row for (a, _r, _p), row in usable_cells.items() if a == arm]
        no_test_all = sum(
            1 for r in arm_usable if (r.get("first") or {}).get("wrote_test_file") is False
        )
        no_test_b3 = sum(
            1
            for r in arm_usable
            if int(r["position"]) in BLOCK3_POSITIONS and (r.get("first") or {}).get("wrote_test_file") is False
        )
        per_arm_counts[arm] = {
            "excluded_infra_rows": excluded_final,
            "raw_infra_error_rows": raw_infra_by_arm[arm],
            "turn1_no_test_written_rows": no_test_all,
            "block3_turn1_no_test_written_rows": no_test_b3,
        }
        for r in arm_usable:
            mr = r.get("models_returned") or {}
            agent_models.update(str(m) for m in (mr.get("agent") or []) if m)
            side_models.update(str(m) for m in (mr.get("side") or []) if m)

    return per_arm_counts, {"agent": sorted(agent_models), "side": sorted(side_models)}
