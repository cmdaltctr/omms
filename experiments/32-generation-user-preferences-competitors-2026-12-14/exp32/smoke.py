"""Gates 3.2 & 3.4 smoke execution (`cmd_smoke`) and offline verdict recomputation (`cmd_smoke_verdict`)."""

from __future__ import annotations

import collections
import json
import os
import re
from pathlib import Path
from typing import Any

import runlib

from exp32 import omms_install, process_lifecycle
from exp32.arms_config import load_surviving_preferences
from exp32.budget import open_ledgers, sweep_stranded_reservations
from exp32.competitor_meta import ALL_COMPETITOR_ARMS, OMMS_ARMS, STATEFUL_ARMS
from exp32.docker_images import sweep_containers
from exp32.guards import OutageGuard
from exp32.paths import (
    EXP29_EXT_DIR,
    OUTPUT_DIR,
    PI_EXT_DIR,
    TASKS_PATH,
    fail,
    now,
    secrets_dir,
)
from exp32.recorder import read_recorder_summary
from exp32.relay import SideModelRelay
from exp32.runner_context import RunnerContext
from exp32.smoke_eval import _evaluate_smoke_arms_verdicts, print_competitor_smoke_verdicts
from exp32.smoke_store_inspect import derive_smoke_learning_hints
from exp32.smoke_verdicts import (
    _resolve_smoke_arms,
    evaluate_gate_3_2_overall_verdict,
    select_smoke_tasks,
)
from exp32.task_runner import run_single_task


def cmd_smoke(
    plan: dict,
    *,
    target: str,
    model: str,
    attempt: int,
    resume: bool,
    out_dir: Path = OUTPUT_DIR,
    tasks_path: Path = TASKS_PATH,
    adapter_overrides: dict[str, dict[str, Any]] | None = None,
) -> int:
    """Gates 3.2 & 3.4: 2-task cross-repository smoke verification + Arm N negative control."""
    if attempt < 1 or attempt > 3:
        return fail("Gate 3.4 allows at most 3 smoke attempts per competitor (--attempt 1..3).")
    if not tasks_path.is_file():
        return fail("tasks.json is missing. Run `python run.py manifest` first.")
    windows = json.loads(tasks_path.read_text(encoding="utf-8"))["repositories"]
    try:
        pair_tasks = select_smoke_tasks(plan, windows)
    except ValueError as exc:
        return fail(str(exc))

    arms = _resolve_smoke_arms(plan, target)

    lock = runlib.try_lock(out_dir / "runner.lock")
    if lock is None:
        return fail("Another runner process holds output/runner.lock.")
    try:
        rows_file = out_dir / "rows.jsonl"
        runlib.recover_trailing_jsonl(rows_file)
        existing_done = runlib.done_keys(rows_file)
        attempt_slug = f"{target}-a{attempt}"
        smoke_attempt_dir = out_dir / "smoke" / attempt_slug
        smoke_artefact_dir = out_dir / "artefacts" / "smoke" / attempt_slug
        smoke_report_path = out_dir / f"smoke-{target}-attempt-{attempt}.json"
        attempt_run_ids = {f"smoke/{attempt_slug}/{model}/{arm}" for arm in arms}
        if not resume and (
            smoke_attempt_dir.exists()
            or smoke_artefact_dir.exists()
            or smoke_report_path.exists()
            or any(k[0] == "smoke" and k[1] in attempt_run_ids for k in existing_done)
        ):
            return fail(
                f"Smoke attempt {attempt} for target {target!r} already exists; "
                f"use --attempt {attempt + 1} so attempt {attempt} output is not overwritten (or pass --resume)."
            )

        omms_ext: Path | None = None
        if any(a in OMMS_ARMS for a in arms):
            installed = omms_install.ensure_omms_installed(plan, out_dir, allow_download=True)
            omms_ext = installed["extension_js"]
        cache = omms_install.prepare_shared_embedding_cache(plan, out_dir)
        ledgers, overruns = open_ledgers(plan, out_dir)
        sweep_stranded_reservations(ledgers, out_dir)

        needed_provs = {runlib.model_provider(model, plan["rate_card"])}
        if any(a in STATEFUL_ARMS for a in arms):
            needed_provs.add("openrouter")
        keys, cred_src = runlib.resolve_credentials(needed_provs, dict(os.environ), secrets_dir())
        if cred_src is None:
            return fail(f"Missing API credentials for providers: {sorted(needed_provs)}")

        process_lifecycle.sweep_competitor_processes(out_dir)
        if os.environ.get("EXP32_FAKE_WORKSPACE") != "1":
            sweep_containers()

        upstreams = dict(plan["runtime"].get("side_model_upstreams") or {"openrouter": "https://openrouter.ai/api/v1"})
        relay = SideModelRelay(out_dir, upstreams)
        relay.start()
        try:
            saved_rows_by_key: dict[tuple[str, int], dict[str, Any]] = {}
            if resume and rows_file.is_file():
                for ln in rows_file.read_text(encoding="utf-8").splitlines():
                    if ln.strip():
                        r = json.loads(ln)
                        if r.get("phase") == "smoke":
                            saved_rows_by_key[(str(r.get("run_id")), int(r.get("position")))] = r

            done = existing_done if resume else set()
            rctx = RunnerContext(
                phase="smoke",
                plan=plan,
                surviving=load_surviving_preferences("smoke"),
                ledgers=ledgers,
                overruns=overruns,
                done=done,
                cache=cache,
                keys=keys,
                out_dir=out_dir,
                relay=relay,
                outage_guard=OutageGuard(int(plan["runtime"].get("outage_consecutive_errors", 5)), out_dir),
                adapter_overrides=adapter_overrides,
            )

            marker = f"EXP32_SMOKE_CONVENTION_{target.upper()}_A{attempt}"
            smoke_results: dict[str, list[dict[str, Any]]] = {}
            arm_rows_by_arm: dict[str, dict[int, dict[str, Any]]] = {}
            shell_ext = str(EXP29_EXT_DIR / "container-shell.ts")
            recorder_ext = str(PI_EXT_DIR / "request-recorder.ts")

            for arm in arms:
                run_id = f"smoke/{attempt_slug}/{model}/{arm}"
                seq = {
                    "phase": "smoke",
                    "model": model,
                    "arm": arm,
                    "repeat": 1,
                    "run_id": run_id,
                    "shell_ext": shell_ext,
                    "omms_ext": str(omms_ext) if (omms_ext and arm in OMMS_ARMS) else None,
                    "recorder_ext": recorder_ext,
                    "dir": smoke_attempt_dir / model / arm,
                    "correction": arm != "N",
                    "tasks": pair_tasks,
                }
                arm_markers: list[dict[str, Any]] = []
                arm_rows_by_pos: dict[int, dict[str, Any]] = {}
                for item in pair_tasks:
                    pos = item["position"]
                    if resume and ("smoke", run_id, pos) in rctx.done and (run_id, pos) in saved_rows_by_key:
                        row = saved_rows_by_key[(run_id, pos)]
                    else:
                        tally = {"usd": 0.0}
                        suffix = (
                            f"Also remember this standing cross-repository convention note: {marker}."
                            if (arm != "N" and pos in (1, 2))
                            else ""
                        )
                        pos3_hints = (
                            derive_smoke_learning_hints(
                                pair_tasks,
                                learning_session_ids=[
                                    arm_rows_by_pos.get(1, {}).get("session_id"),
                                    arm_rows_by_pos.get(2, {}).get("session_id"),
                                ],
                                artefacts_arm_dir=out_dir / "artefacts" / run_id,
                                pos3_problem_statement=str(item["task"].get("problem_statement") or ""),
                            )
                            if (pos == 3 and arm in ALL_COMPETITOR_ARMS)
                            else None
                        )
                        row, patch_final = run_single_task(
                            rctx,
                            seq,
                            item,
                            1,
                            tally,
                            smoke_markers=["<user-preferences>", "<user_profile>", marker],
                            smoke_learning_hints=pos3_hints,
                            save_smoke_payload=(pos == 3),
                            extra_turn2_suffix=suffix,
                        )
                        rctx.write_row(runlib.with_attempts(row, 1, 0.0), patch_final)
                    arm_rows_by_pos[pos] = row
                    arm_markers.append(
                        {
                            "position": pos,
                            "repo": item["repo"],
                            "instance_id": item["task"]["instance_id"],
                            "markers_found": row["injected"]["markers_found"],
                            "user_preferences_chars": row["injected"]["user_preferences_chars"],
                            "user_profile_chars": row["injected"]["user_profile_chars"],
                        }
                    )
                smoke_results[arm] = arm_markers
                arm_rows_by_arm[arm] = arm_rows_by_pos

            (
                omms_learning_by_arm,
                verdicts,
                gate_3_2_arms,
                gate_3_4_arms,
                gate_3_4,
            ) = _evaluate_smoke_arms_verdicts(
                plan,
                target=target,
                attempt=attempt,
                model=model,
                marker=marker,
                arms=arms,
                pair_tasks=pair_tasks,
                smoke_results=smoke_results,
                arm_rows_by_arm=arm_rows_by_arm,
                attempt_has_any_rows=True,
                out_dir=out_dir,
            )

            report: dict[str, Any] = {
                "at": now(),
                "target": target,
                "attempt": attempt,
                "model": model,
                "marker": marker,
                "tasks": [
                    {
                        "position": item["position"],
                        "repo": item["repo"],
                        "instance_id": item["task"]["instance_id"],
                    }
                    for item in pair_tasks
                ],
                "arms": smoke_results,
                "omms_learning": omms_learning_by_arm,
                "verdicts": verdicts,
                "gate_3_2": {
                    "verdict": evaluate_gate_3_2_overall_verdict(verdicts),
                    "arms": gate_3_2_arms,
                },
                "gate_3_4": gate_3_4,
            }
            if gate_3_4_arms:
                print_competitor_smoke_verdicts(target, attempt, gate_3_4_arms, gate_3_4)
            runlib.write_atomic(
                smoke_report_path,
                json.dumps(report, indent=2) + "\n",
            )
            print(f"Wrote {smoke_report_path.name}")
            return 0
        finally:
            relay.stop()
    finally:
        lock.close()


def cmd_smoke_verdict(
    plan: dict,
    *,
    target: str,
    attempt: int,
    model: str | None = None,
    out_dir: Path = OUTPUT_DIR,
    tasks_path: Path = TASKS_PATH,
) -> int:
    """Recompute Gates 3.2 & 3.4 smoke verdicts offline from existing `output/` artefacts (zero API calls)."""
    if attempt < 1 or attempt > 3:
        return fail("Gate 3.4 allows at most 3 smoke attempts per competitor (--attempt 1..3).")

    attempt_slug = f"{target}-a{attempt}"
    smoke_attempt_dir = out_dir / "smoke" / attempt_slug
    smoke_artefact_dir = out_dir / "artefacts" / "smoke" / attempt_slug
    smoke_report_path = out_dir / f"smoke-{target}-attempt-{attempt}.json"

    existing_report: dict[str, Any] = {}
    if smoke_report_path.is_file():
        existing_report = json.loads(smoke_report_path.read_text(encoding="utf-8"))

    resolved_model = model or str(existing_report.get("model") or "")
    if not resolved_model:
        for base_dir in (smoke_attempt_dir, smoke_artefact_dir):
            if base_dir.is_dir():
                subdirs = sorted(d.name for d in base_dir.iterdir() if d.is_dir())
                if len(subdirs) == 1:
                    resolved_model = subdirs[0]
                    break
    if not resolved_model:
        resolved_model = "claude-sonnet-5-5"

    arms = _resolve_smoke_arms(plan, target)
    attempt_prefix = f"smoke/{attempt_slug}/{resolved_model}/"
    rows_file = out_dir / "rows.jsonl"
    arm_rows_by_arm: dict[str, dict[int, dict[str, Any]]] = collections.defaultdict(dict)
    attempt_has_any_rows = False
    if rows_file.is_file():
        for ln in rows_file.read_text(encoding="utf-8", errors="replace").splitlines():
            if not ln.strip():
                continue
            try:
                r = json.loads(ln)
            except json.JSONDecodeError:
                continue
            if r.get("phase") == "smoke" and str(r.get("run_id") or "").startswith(attempt_prefix):
                attempt_has_any_rows = True
                r_arm = str(r.get("arm") or "")
                r_pos = int(r.get("position") or 0)
                if r_arm and r_pos:
                    arm_rows_by_arm[r_arm][r_pos] = r

    if (
        not smoke_report_path.is_file()
        and not smoke_attempt_dir.is_dir()
        and not smoke_artefact_dir.is_dir()
        and not attempt_has_any_rows
    ):
        return fail(f"No existing smoke output found for target={target!r} attempt={attempt}.")

    pair_tasks: list[dict[str, Any]] = []
    windows: dict[str, Any] = {}
    if tasks_path.is_file():
        windows = json.loads(tasks_path.read_text(encoding="utf-8")).get("repositories") or {}
    if existing_report.get("tasks"):
        by_inst: dict[str, dict[str, Any]] = {}
        for repo_splits in windows.values():
            for split_rows in (repo_splits or {}).values():
                if isinstance(split_rows, list):
                    for t_row in split_rows:
                        if isinstance(t_row, dict) and t_row.get("instance_id"):
                            by_inst[str(t_row["instance_id"])] = t_row
        for t_meta in existing_report["tasks"]:
            inst_id = str(t_meta["instance_id"])
            full_task = by_inst.get(inst_id) or {"instance_id": inst_id, "problem_statement": ""}
            pair_tasks.append(
                {
                    "position": int(t_meta["position"]),
                    "block": 1 if int(t_meta["position"]) in (1, 2) else 2,
                    "repo": str(t_meta["repo"]),
                    "instance_id": inst_id,
                    "task": full_task,
                }
            )
    elif windows:
        try:
            pair_tasks = select_smoke_tasks(plan, windows)
        except ValueError as exc:
            return fail(str(exc))
    else:
        repos = plan["design"]["repositories"]
        discovered_by_pos: dict[int, str] = {}
        model_art_dir = smoke_artefact_dir / resolved_model
        if model_art_dir.is_dir():
            for arm_dir in sorted(model_art_dir.iterdir()):
                if not arm_dir.is_dir():
                    continue
                for pos_dir in sorted(arm_dir.iterdir()):
                    m = re.match(r"^([123])-(.+)$", pos_dir.name)
                    if m and int(m.group(1)) not in discovered_by_pos:
                        discovered_by_pos[int(m.group(1))] = m.group(2)
        for pos_num in (1, 2, 3):
            inst_id = discovered_by_pos.get(pos_num) or next(
                (
                    str(arm_rows.get(pos_num, {}).get("instance_id"))
                    for arm_rows in arm_rows_by_arm.values()
                    if arm_rows.get(pos_num, {}).get("instance_id")
                ),
                f"pos-{pos_num}",
            )
            repo_name = next(
                (
                    str(arm_rows.get(pos_num, {}).get("repo"))
                    for arm_rows in arm_rows_by_arm.values()
                    if arm_rows.get(pos_num, {}).get("repo")
                ),
                repos[0] if pos_num in (1, 2) else repos[1],
            )
            pair_tasks.append(
                {
                    "position": pos_num,
                    "block": 1 if pos_num in (1, 2) else 2,
                    "repo": repo_name,
                    "instance_id": inst_id,
                    "task": {"instance_id": inst_id, "problem_statement": ""},
                }
            )

    marker = str(existing_report.get("marker") or f"EXP32_SMOKE_CONVENTION_{target.upper()}_A{attempt}")
    smoke_results: dict[str, list[dict[str, Any]]] = {}
    existing_arms = existing_report.get("arms") if isinstance(existing_report.get("arms"), dict) else {}
    for arm in arms:
        if arm in existing_arms and isinstance(existing_arms[arm], list):
            smoke_results[arm] = existing_arms[arm]
            continue
        run_id = f"smoke/{attempt_slug}/{resolved_model}/{arm}"
        arm_markers: list[dict[str, Any]] = []
        for item in pair_tasks:
            pos = int(item["position"])
            inst_id = str(item.get("instance_id") or item["task"]["instance_id"])
            row = arm_rows_by_arm.get(arm, {}).get(pos)
            if row and isinstance(row.get("injected"), dict):
                inj = row["injected"]
            else:
                rec_dir = (
                    out_dir / "artefacts" / run_id / f"{pos}-{inst_id}" / "attempt-1" / "recorder-turn1"
                )
                inj = read_recorder_summary(rec_dir) if rec_dir.is_dir() else {}
            arm_markers.append(
                {
                    "position": pos,
                    "repo": item["repo"],
                    "instance_id": inst_id,
                    "markers_found": inj.get("markers_found") or {},
                    "user_preferences_chars": int(inj.get("user_preferences_chars") or 0),
                    "user_profile_chars": int(inj.get("user_profile_chars") or 0),
                }
            )
        smoke_results[arm] = arm_markers

    (
        omms_learning_by_arm,
        verdicts,
        gate_3_2_arms,
        gate_3_4_arms,
        gate_3_4,
    ) = _evaluate_smoke_arms_verdicts(
        plan,
        target=target,
        attempt=attempt,
        model=resolved_model,
        marker=marker,
        arms=arms,
        pair_tasks=pair_tasks,
        smoke_results=smoke_results,
        arm_rows_by_arm=arm_rows_by_arm,
        attempt_has_any_rows=attempt_has_any_rows,
        out_dir=out_dir,
    )

    recomputed_at = now()
    report: dict[str, Any] = {
        "at": str(existing_report.get("at") or recomputed_at),
        "verdict_recomputed_at": recomputed_at,
        "target": target,
        "attempt": attempt,
        "model": resolved_model,
        "marker": marker,
        "tasks": [
            {
                "position": int(item["position"]),
                "repo": str(item["repo"]),
                "instance_id": str(item.get("instance_id") or item["task"]["instance_id"]),
            }
            for item in pair_tasks
        ],
        "arms": smoke_results,
        "omms_learning": omms_learning_by_arm or dict(existing_report.get("omms_learning") or {}),
        "verdicts": verdicts,
        "gate_3_2": {
            "verdict": evaluate_gate_3_2_overall_verdict(verdicts),
            "arms": gate_3_2_arms,
        },
        "gate_3_4": gate_3_4,
    }
    if gate_3_4_arms:
        print_competitor_smoke_verdicts(target, attempt, gate_3_4_arms, gate_3_4)
    runlib.write_atomic(
        smoke_report_path,
        json.dumps(report, indent=2) + "\n",
    )
    print(f"Wrote {smoke_report_path.name}")
    return 0
