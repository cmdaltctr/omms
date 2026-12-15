"""Arm sequence planning, oracle preference filtering, lifecycle stress, and sequence HOME prep."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import rules
import runlib

from exp32.competitor_meta import OMMS_ARMS, STATEFUL_ARMS, active_arms_for_model
from exp32.omms_install import load_omms_arm_config
from exp32.paths import EXP29_DIR, EXP29_EXT_DIR, FROZEN_PATH, PI_EXT_DIR, PREFS_PATH


def _assert_phase_uses_only_pilot_tasks(phase_label: str, sequences: list[dict], windows: dict) -> None:
    """Assert that every task in a pre-freeze phase is a PILOT task and never a MAIN task."""
    main_ids: set[str] = set()
    pilot_ids: set[str] = set()
    for repo_splits in windows.values():
        for row in repo_splits.get("main") or []:
            if row.get("instance_id"):
                main_ids.add(str(row["instance_id"]))
        for row in repo_splits.get("pilot") or []:
            if row.get("instance_id"):
                pilot_ids.add(str(row["instance_id"]))

    for seq in sequences:
        for item in seq["tasks"]:
            iid = str(item["task"]["instance_id"])
            if iid in main_ids:
                raise AssertionError(
                    f"{phase_label} sequence {seq['run_id']} pos={item['position']} "
                    f"selected MAIN task {iid!r}; {phase_label.lower()} must use PILOT tasks only."
                )
            if iid not in pilot_ids:
                raise AssertionError(
                    f"{phase_label} sequence {seq['run_id']} pos={item['position']} "
                    f"selected unknown task {iid!r} not in tasks.json pilot split."
                )


def assert_rehearsal_uses_only_pilot_tasks(sequences: list[dict], windows: dict) -> None:
    """Assert that every rehearsal task is a PILOT task and never a MAIN task."""
    _assert_phase_uses_only_pilot_tasks("Rehearsal", sequences, windows)


def assert_probe_uses_only_pilot_tasks(sequences: list[dict], windows: dict) -> None:
    """Assert that every probe task is a PILOT task and never a MAIN task."""
    _assert_phase_uses_only_pilot_tasks("Probe", sequences, windows)


def estimate_rehearsal_plan(
    plan: dict,
    sequences: list[dict],
    *,
    done: set | None = None,
    conventions_count: int | None = None,
) -> dict[str, Any]:
    """Compute run counts and estimated USD spend for a rehearsal run before starting."""
    done_set = done or set()
    fallback_est = (plan.get("budget") or {}).get("fallback_task_cost_estimate_usd") or {}
    rate = plan["rate_card"]
    total_runs = 0
    remaining_runs = 0
    est_by_provider: dict[str, float] = {}
    est_remaining_by_provider: dict[str, float] = {}
    side_unit = float(fallback_est.get("side", 0.003))
    arms_seen: list[str] = []
    models_seen: list[str] = []

    for seq in sequences:
        model = seq["model"]
        arm = seq["arm"]
        if model not in models_seen:
            models_seen.append(model)
        if arm not in arms_seen:
            arms_seen.append(arm)
        agent_prov = runlib.model_provider(model, rate)
        agent_unit = float(fallback_est.get(model, 0.065))
        for item in seq["tasks"]:
            pos = int(item["position"])
            total_runs += 1
            est_by_provider[agent_prov] = est_by_provider.get(agent_prov, 0.0) + agent_unit
            if arm in STATEFUL_ARMS:
                est_by_provider["openrouter"] = est_by_provider.get("openrouter", 0.0) + side_unit
            if (seq["phase"], seq["run_id"], pos) not in done_set:
                remaining_runs += 1
                est_remaining_by_provider[agent_prov] = (
                    est_remaining_by_provider.get(agent_prov, 0.0) + agent_unit
                )
                if arm in STATEFUL_ARMS:
                    est_remaining_by_provider["openrouter"] = (
                        est_remaining_by_provider.get("openrouter", 0.0) + side_unit
                    )

    return {
        "models": models_seen,
        "arms": arms_seen,
        "total_runs": total_runs,
        "remaining_runs": remaining_runs,
        "conventions_count": conventions_count,
        "estimated_total_usd": round(sum(est_by_provider.values()), 4),
        "estimated_remaining_usd": round(sum(est_remaining_by_provider.values()), 4),
        "estimated_by_provider_usd": {k: round(v, 4) for k, v in sorted(est_by_provider.items())},
        "estimated_remaining_by_provider_usd": {
            k: round(v, 4) for k, v in sorted(est_remaining_by_provider.items())
        },
    }


def plan_exp32_sequences(
    phase: str,
    plan: dict,
    windows: dict,
    *,
    output_dir: Path,
    omms_ext: Path | None,
    models_filter: list[str] | None = None,
    target_arms: list[str] | None = None,
    limit: int | None = None,
) -> list[dict]:
    """Build sequence specs grouped by `(model, repeat)` with rotated arms per repeat."""
    design = plan["design"]
    shell_ext = str(EXP29_EXT_DIR / "container-shell.ts")
    recorder_ext = str(PI_EXT_DIR / "request-recorder.ts")
    models = models_filter or list(design["models"])
    seqs: list[dict] = []

    if phase == "pilot":
        spec = design["pilot"]
        for model in models:
            for arm in spec["arms"]:
                run_id = f"pilot/{model}/{arm}/r1"
                tasks = []
                for block_idx, repo in enumerate(design["repositories"], start=1):
                    for task in windows[repo]["pilot"]:
                        tasks.append(
                            {
                                "position": len(tasks) + 1,
                                "block": block_idx,
                                "repo": repo,
                                "task": task,
                            }
                        )
                seqs.append(
                    {
                        "phase": "pilot",
                        "model": model,
                        "arm": arm,
                        "repeat": 1,
                        "run_id": run_id,
                        "shell_ext": shell_ext,
                        "omms_ext": None,
                        "recorder_ext": recorder_ext,
                        "dir": output_dir / "pilot" / model / f"{arm}-r1",
                        "correction": False,
                        "tasks": tasks[:limit] if limit else tasks,
                    }
                )
        return seqs

    if phase == "rehearsal":
        pilot_windows = {repo: windows[repo]["pilot"] for repo in design["repositories"]}
        for model in models:
            arms = target_arms or list(design["arms"])
            for arm in arms:
                run_id = f"rehearsal/{model}/{arm}/r1"
                tasks = runlib.sequence_tasks(
                    pilot_windows,
                    design["block_order"]["1"],
                    limit,
                )
                seqs.append(
                    {
                        "phase": "rehearsal",
                        "model": model,
                        "arm": arm,
                        "repeat": 1,
                        "run_id": run_id,
                        "shell_ext": shell_ext,
                        "omms_ext": str(omms_ext) if (omms_ext and arm in OMMS_ARMS) else None,
                        "recorder_ext": recorder_ext,
                        "dir": output_dir / "rehearsal" / model / f"{arm}-r1",
                        "correction": True,
                        "tasks": tasks,
                    }
                )
        assert_rehearsal_uses_only_pilot_tasks(seqs, windows)
        return seqs

    if phase == "probe":
        pspec = design["probe"]
        probe_limit = limit or int(pspec.get("positions", 2))
        pilot_windows = {repo: windows[repo]["pilot"] for repo in design["repositories"]}
        for model in models:
            arms = target_arms or active_arms_for_model(plan, model)
            for arm in arms:
                run_id = f"probe/{model}/{arm}/r1"
                tasks = runlib.sequence_tasks(
                    pilot_windows,
                    design["block_order"]["1"],
                    probe_limit,
                )
                seqs.append(
                    {
                        "phase": "probe",
                        "model": model,
                        "arm": arm,
                        "repeat": 1,
                        "run_id": run_id,
                        "shell_ext": shell_ext,
                        "omms_ext": str(omms_ext) if (omms_ext and arm in OMMS_ARMS) else None,
                        "recorder_ext": recorder_ext,
                        "dir": output_dir / "probe" / model / f"{arm}-r1",
                        "correction": True,
                        "tasks": tasks,
                    }
                )
        assert_probe_uses_only_pilot_tasks(seqs, windows)
        return seqs

    # Main phase: per model, repeats 1..R in order, arms rotated left by (r - 1).
    main_windows = {repo: windows[repo]["main"] for repo in design["repositories"]}
    repeats_by_model = design.get("main_repeats_by_model") or {}
    default_repeats = int(design["repeats"])
    for model in models:
        n_rep = int(repeats_by_model.get(model, default_repeats))
        base_arms = target_arms or active_arms_for_model(plan, model)
        for repeat in range(1, n_rep + 1):
            for arm in runlib.rotate(base_arms, repeat - 1):
                run_id = f"{model}/{arm}/r{repeat}"
                seqs.append(
                    {
                        "phase": "main",
                        "model": model,
                        "arm": arm,
                        "repeat": repeat,
                        "run_id": run_id,
                        "shell_ext": shell_ext,
                        "omms_ext": str(omms_ext) if (omms_ext and arm in OMMS_ARMS) else None,
                        "recorder_ext": recorder_ext,
                        "dir": output_dir / "main" / model / f"{arm}-r{repeat}",
                        "correction": True,
                        "tasks": runlib.sequence_tasks(
                            main_windows,
                            design["block_order"][str(repeat)],
                            limit,
                        ),
                    }
                )
    return seqs


def active_oracle_preferences(surviving: list[str], position: int, lifecycle_stress: dict | None) -> list[str]:
    """Oracle rules injected on Turn 1 in `Arm O`: drops a preference after `reverse_at_position`."""
    rev = (lifecycle_stress or {}).get("reversed_preference")
    if rev and position > int(rev["reverse_at_position"]):
        return [p for p in surviving if p != rev["id"]]
    return list(surviving)


def normalise_lifecycle_stress(stress: dict | None) -> dict | None:
    """Ensure `message` is populated from `textbook_message` for `runlib.turn2_directives`."""
    if not stress:
        return None
    copied = json.loads(json.dumps(stress))
    rev = copied.get("reversed_preference")
    if isinstance(rev, dict) and "message" not in rev and "textbook_message" in rev:
        rev["message"] = rev["textbook_message"]
    for item in copied.get("one_offs") or []:
        if isinstance(item, dict) and "message" not in item and "textbook_message" in item:
            item["message"] = item["textbook_message"]
    return copied


def load_surviving_preferences(phase: str, *, frozen_path: Path = FROZEN_PATH) -> list[str]:
    if phase == "pilot":
        return [p["id"] for p in rules.load_preferences(PREFS_PATH)]
    if phase == "rehearsal":
        if not frozen_path.is_file():
            raise RuntimeError(
                f"Pilot has not produced {frozen_path.name} yet. "
                "Run `run.py pilot` and `summarise.py pilot` before running rehearsal."
            )
        payload = json.loads(frozen_path.read_text(encoding="utf-8"))
        prefs = list(payload.get("preferences") or [])
        if payload.get("gate_g1_pass") is False or not prefs:
            raise RuntimeError(
                f"{frozen_path.name} has no surviving Gate G1 conventions (gate_g1_pass={payload.get('gate_g1_pass')}). "
                "Re-run `summarise.py pilot` after completing the pilot."
            )
        return prefs
    if frozen_path.is_file():
        return list(json.loads(frozen_path.read_text(encoding="utf-8"))["preferences"])
    exp29_frozen = EXP29_DIR / "preferences-frozen.json"
    return list(json.loads(exp29_frozen.read_text(encoding="utf-8"))["preferences"])


def prepare_sequence_home(
    seq: dict,
    plan: dict,
    cache: Path | None,
    *,
    side_relay_url: str | None,
) -> None:
    """Prepare isolated scratch `HOME` for one sequence; configure OMMS only for `R` and `R0`."""
    home = seq["dir"] / "home"
    agent_dir = home / ".pi" / "agent"
    agent_dir.mkdir(parents=True, exist_ok=True)
    (agent_dir / "auth.json").unlink(missing_ok=True)

    if seq["arm"] in OMMS_ARMS:
        cfg = load_omms_arm_config(
            seq["arm"],
            plan,
            memory_api_url_override=side_relay_url,
        )
        runlib.write_atomic(home / ".config" / "omms" / "omms.json", json.dumps(cfg, indent=2) + "\n")
        runlib.ensure_cache_link(home, cache)

    for sub in ("study", "sessions", "recorder"):
        (seq["dir"] / sub).mkdir(parents=True, exist_ok=True)
