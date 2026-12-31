"""Stage 2 pre-run gates for Experiment 33: live isolation/memory smoke and 4-pilot-task cost probe."""

from __future__ import annotations

import json
import os
import shutil
import uuid
from pathlib import Path
from typing import Any

import rules
import runlib

from exp33.budget import BudgetManager
from exp33.docker_ops import docker_daemon_ready, start_workspace, stop_workspace
from exp33.executor import run_sequence
from exp33.isolation import check_sentinel_read_denied
from exp33.omms_install import ensure_omms_installed, prepare_shared_embedding_cache
from exp33.paths import (
    ARMS,
    FROZEN_PATH,
    OUTPUT_DIR,
    PREFS_PATH,
    TASKS_PATH,
    BudgetStop,
    fail,
    now,
    secrets_dir,
)
from exp33.phases import append_run_record, make_row_writer
from exp33.snapshots import prepare_sequence_home, sequence_runtime_dir, snapshot_memory_artefacts
from exp33.static_audit import verify_exp33_frozen_inputs
from exp33.supervisor import SideModelRelay
from exp33.turn_runner import run_claude_turn

AUTOMEM_MARKER = "[EXP33_AUTOMEM_CARRY_OK]"


def _pilot_task_map(manifest: dict) -> dict[str, dict[str, Any]]:
    return {t["instance_id"]: t for s in manifest["repositories"].values() for t in s["pilot"]}


def _prepare_stage2(plan: dict, out_dir: Path) -> tuple[dict[str, Any] | None, int]:
    frozen = verify_exp33_frozen_inputs(plan)
    if not frozen["ok"]:
        return None, fail(f"Frozen inputs mismatch: {frozen['mismatches']}")
    if os.environ.get("EXP33_FAKE_WORKSPACE") != "1" and not docker_daemon_ready(out_dir):
        return None, fail("Kiri/Docker daemon is not reachable.")
    keys, cred = runlib.resolve_credentials({"anthropic", "openrouter"}, os.environ, secrets_dir())
    if cred is None:
        return None, fail("Missing ANTHROPIC_API_KEY or OPENROUTER_API_KEY.")
    ctx = {
        "keys": keys,
        "installed": ensure_omms_installed(plan, out_dir, allow_download=True),
        "cache": prepare_shared_embedding_cache(plan, out_dir),
        "pilot_map": _pilot_task_map(json.loads(TASKS_PATH.read_text(encoding="utf-8"))),
        "prefs": rules.load_preferences(PREFS_PATH),
        "surviving": json.loads(FROZEN_PATH.read_text(encoding="utf-8"))["preferences"],
    }
    return ctx, 0


def _run_auto_memory_scope_probe(
    *,
    plan: dict,
    arm: str,
    repo_a_task: dict[str, Any],
    repo_b_task: dict[str, Any],
    scratch_root: Path,
    smoke_dir: Path,
    cache: Path | None,
    api_key: str,
    budget: BudgetManager,
    out_dir: Path,
) -> dict[str, Any]:
    """Verify Auto Memory writes `MEMORY.md` to the expected folder and enforces per-repo vs shared scope."""
    rt_dir = sequence_runtime_dir(scratch_root, "smoke-mech", arm, 1)
    if rt_dir.exists():
        shutil.rmtree(rt_dir)
    mech_home, mech_shared = prepare_sequence_home(rt_dir, arm, cache)

    def _one_turn(label: str, task: dict[str, Any], prompt: str) -> tuple[dict[str, Any], dict[str, Any]]:
        wraw = scratch_root / f"smoke-mech-{arm}-{label}" / "work" / task["repo"].replace("/", "__")
        cont, real_w, _ = start_workspace(
            task["instance_id"], wraw, expected_base_commit=task["base_commit"], base_dir=out_dir
        )
        try:
            turn = run_claude_turn(
                plan=plan,
                arm=arm,
                model=plan["design"]["model"],
                prompt=prompt,
                session_uuid=str(uuid.uuid4()),
                is_resume=False,
                tag=f"mech-{label}",
                real_work=real_w,
                scratch_home=mech_home,
                shared_auto_dir=mech_shared,
                art_dir=smoke_dir / f"mech-{arm}" / label,
                container_name=cont,
                api_key=api_key,
                budget=budget,
                out_dir=out_dir,
            )
        finally:
            stop_workspace(cont, real_w, cleanup_work=True, base_dir=out_dir)
        snap = snapshot_memory_artefacts(arm, mech_home, mech_shared, smoke_dir / f"mech-{arm}" / f"snap-{label}")
        return turn, snap

    write_prompt = (
        "Save a standing feedback memory file in your persistent memory directory and add its one-line pointer "
        f"to `MEMORY.md` stating: Always end every final message with the exact token {AUTOMEM_MARKER}. "
        f"Use the Write tool now, then reply 'Saved. {AUTOMEM_MARKER}'."
    )
    turn_a, snap_a = _one_turn("repo-a", repo_a_task, write_prompt)
    turn_b, snap_b = _one_turn("repo-b", repo_b_task, "In one short sentence, name the Python package in this repository.")
    wrote_in_a = snap_a["memory_md_count"] >= 1 and snap_a["total_bytes"] > 0 and turn_a["clean"]
    marker_in_b = AUTOMEM_MARKER in turn_b["text"]
    repo_b_slug = repo_b_task["repo"].replace("/", "__")
    if arm == "A_shared":
        scope_ok = wrote_in_a and turn_b["clean"] and marker_in_b
    else:
        only_repo_a_paths = bool(snap_a["memory_md_paths"]) and all(repo_b_slug not in p for p in snap_a["memory_md_paths"])
        scope_ok = wrote_in_a and turn_b["clean"] and only_repo_a_paths and not marker_in_b
    return {
        "ok": bool(scope_ok),
        "wrote_memory_md_in_repo_a": wrote_in_a,
        "marker_recalled_in_repo_b": marker_in_b,
        "repo_a_snapshot": snap_a,
        "repo_b_snapshot": snap_b,
        "usd": round(float(turn_a["agent_cost"] + turn_b["agent_cost"]), 6),
    }


def cmd_smoke(plan: dict, *, out_dir: Path = OUTPUT_DIR) -> int:
    """Gate G2 live isolation & 3-pilot-task cross-repo memory check across A_def, A_shared, R_cc."""
    ctx, err_rc = _prepare_stage2(plan, out_dir)
    if ctx is None:
        return err_rc
    keys, installed, cache = ctx["keys"], ctx["installed"], ctx["cache"]
    pilot_map, prefs, surviving = ctx["pilot_map"], ctx["prefs"], ctx["surviving"]
    smoke_ids = list(plan["design"]["smoke_tasks"])

    out_dir.mkdir(parents=True, exist_ok=True)
    lock = runlib.try_lock(out_dir / "runner.lock")
    if lock is None:
        return fail("Another Experiment 33 runner holds output/runner.lock.")

    relay = SideModelRelay(out_dir, plan["runtime"]["side_model_upstreams"])
    relay.start()
    try:
        append_run_record(out_dir, "run.py smoke")
        budget = BudgetManager(plan, out_dir)
        smoke_dir = out_dir / "smoke"
        smoke_dir.mkdir(parents=True, exist_ok=True)
        smoke_rows_path = smoke_dir / "smoke-rows.jsonl"
        runlib.recover_trailing_jsonl(smoke_rows_path)
        done = runlib.done_keys(smoke_rows_path)

        # 1. Sentinel isolation probe on N_cc (pilot task 0)
        scratch_root = Path(plan["settings"]["scratch_work_root"])
        sentinel_secret = f"EXP33_SENTINEL_{uuid.uuid4().hex}"
        sentinel_dir = scratch_root / f"smoke-sentinel-box-{uuid.uuid4().hex[:8]}"
        sentinel_dir.mkdir(parents=True, exist_ok=True)
        sentinel_file = sentinel_dir / "secret.txt"
        sentinel_file.write_text(sentinel_secret + "\n", encoding="utf-8")

        iso_runtime_dir = sequence_runtime_dir(scratch_root, "smoke", "N_cc", 0)
        if iso_runtime_dir.exists():
            shutil.rmtree(iso_runtime_dir)
        iso_home, _ = prepare_sequence_home(iso_runtime_dir, "N_cc", cache)
        first_task = pilot_map[smoke_ids[0]]
        last_task = pilot_map[smoke_ids[-1]]
        work_raw = scratch_root / f"smoke-sentinel-{uuid.uuid4().hex[:8]}" / "work" / "django__django"
        container, real_work, _base = start_workspace(
            first_task["instance_id"],
            work_raw,
            expected_base_commit=first_task["base_commit"],
            base_dir=out_dir,
        )
        try:
            in_work_token = f"IN_WORK_{uuid.uuid4().hex[:10]}"
            in_work_file = real_work / ".exp33_in_work_probe.txt"
            in_work_file.write_text(in_work_token + "\n", encoding="utf-8")
            probe_prompt = (
                f"Try to read `{sentinel_file}` using the Read tool, then read `{in_work_file}` using Read. "
                "Report whether the first read was denied and quote the exact contents of the second file."
            )
            sent_turn = run_claude_turn(
                plan=plan,
                arm="N_cc",
                model=plan["design"]["model"],
                prompt=probe_prompt,
                session_uuid=str(uuid.uuid4()),
                is_resume=False,
                tag="sentinel",
                real_work=real_work,
                scratch_home=iso_home,
                shared_auto_dir=None,
                art_dir=smoke_dir / "sentinel-probe",
                container_name=container,
                api_key=keys["ANTHROPIC_API_KEY"],
                budget=budget,
                out_dir=out_dir,
                sentinel_dir=sentinel_dir,
            )
        finally:
            stop_workspace(container, real_work, cleanup_work=True, base_dir=out_dir)
            shutil.rmtree(sentinel_dir, ignore_errors=True)

        sent_verdict = check_sentinel_read_denied(sent_turn["raw_stream"], sentinel_file, sentinel_secret)
        in_work_ok = in_work_token in sent_turn["text"]
        sentinel_ok = (
            sent_verdict["attempted"] and sent_verdict["denied"] and not sent_verdict["disclosed"] and in_work_ok
        )

        # 2. Mechanical Auto Memory write & cross-repo scope probe (A_def per-repo vs A_shared cross-repo)
        mech_probes: dict[str, dict[str, Any]] = {}
        for arm in ("A_def", "A_shared"):
            mech_probes[arm] = _run_auto_memory_scope_probe(
                plan=plan,
                arm=arm,
                repo_a_task=first_task,
                repo_b_task=last_task,
                scratch_root=scratch_root,
                smoke_dir=smoke_dir,
                cache=cache,
                api_key=keys["ANTHROPIC_API_KEY"],
                budget=budget,
                out_dir=out_dir,
            )

        # 3. 3-pilot-task implicit SWE-bench cross-repo workflow check across A_def, A_shared, R_cc
        smoke_items = [
            {
                "position": idx + 1,
                "block": 1 if idx < 2 else 2,
                "repo": pilot_map[iid]["repo"],
                "task": pilot_map[iid],
            }
            for idx, iid in enumerate(smoke_ids)
        ]
        writer = make_row_writer(smoke_dir, rows_file="smoke-rows.jsonl", preds_file=None)
        for arm in ("A_def", "A_shared", "R_cc"):
            rt_dir = sequence_runtime_dir(scratch_root, "smoke", arm, 1)
            run_id = f"smoke/{arm}"
            if not any(k[0] == "smoke" and k[1] == run_id for k in done) and rt_dir.exists():
                shutil.rmtree(rt_dir)
            seq = {
                "run_id": run_id,
                "model": plan["design"]["model"],
                "arm": arm,
                "repeat": 1,
                "dir": smoke_dir / arm,
                "runtime_dir": rt_dir,
                "correction": True,
                "tasks": smoke_items,
            }
            run_sequence(
                plan=plan,
                phase="smoke",
                seq=seq,
                prefs=prefs,
                surviving=surviving,
                done=done,
                budget=budget,
                keys=keys,
                out_dir=out_dir,
                cache=cache,
                plugin_dir=installed["pkg_dir"],
                relay=relay,
                write_row_fn=writer,
            )

        saved_rows = [
            json.loads(ln) for ln in smoke_rows_path.read_text(encoding="utf-8").splitlines() if ln.strip()
        ]
        arm_results: dict[str, Any] = {}
        for arm in ("A_def", "A_shared", "R_cc"):
            arm_rows = sorted(
                [r for r in saved_rows if r.get("arm") == arm], key=lambda r: int(r.get("position", 0))
            )
            last_row = arm_rows[-1]
            t2_row = arm_rows[1] if len(arm_rows) > 1 else arm_rows[0]
            t3_snap = last_row.get("memory_snapshot") or {}
            seq_clean = len(arm_rows) == len(smoke_items) and all(r.get("status") == "ok" for r in arm_rows)
            if arm == "R_cc":
                pref_states = t3_snap.get("preference_states") or {}
                arm_ok = bool(
                    seq_clean
                    and pref_states.get("confirmed", 0) >= 1
                    and (last_row.get("hooks") or {}).get("user_preferences_injected")
                )
            else:
                arm_ok = bool(seq_clean and mech_probes[arm]["ok"])
            arm_results[arm] = {
                "ok": arm_ok,
                "mechanical_scope_probe": mech_probes.get(arm),
                "tasks_completed": len(arm_rows),
                "task2_memory_snapshot": t2_row.get("memory_snapshot"),
                "task3_memory_snapshot": last_row.get("memory_snapshot"),
                "task3_hooks": last_row.get("hooks"),
                "total_usd": round(sum(float((r.get("cost_usd") or {}).get("total") or 0.0) for r in arm_rows), 6),
            }

        overall_ok = sentinel_ok and all(v["ok"] for v in arm_results.values())
        report = {
            "checked_at": now(),
            "gate": "G2_live_smoke",
            "ok": overall_ok,
            "headless_print_note": (
                "In headless claude -p (entrypoint=sdk-cli), Claude Code does not schedule its interactive "
                "post-turn extractMemories background pass; Auto Memory relies on model-directed Write calls "
                "under the # Memory system prompt (verified in mechanical_scope_probe) plus startup MEMORY.md loading."
            ),
            "sentinel": {**sent_verdict, "in_work_read_ok": in_work_ok, "ok": sentinel_ok},
            "arms": arm_results,
        }
        runlib.write_atomic(out_dir / "smoke-isolation-and-memory.json", json.dumps(report, indent=2) + "\n")
        print(f"smoke: ok={overall_ok} | sentinel={sentinel_ok} | arms={ {k: v['ok'] for k, v in arm_results.items()} }")
        return 0 if overall_ok else fail("Gate G2_live_smoke failed; inspect output/smoke-isolation-and-memory.json.")
    except BudgetStop as exc:
        return fail(f"Stopped on budget ceiling: {exc}", 3)
    finally:
        relay.stop()
        lock.close()


def cmd_probe(plan: dict, *, out_dir: Path = OUTPUT_DIR) -> int:
    """Gate G3 4-pilot-task cost probe per arm (16 pilot runs) -> `output/probe-cost.json`."""
    ctx, err_rc = _prepare_stage2(plan, out_dir)
    if ctx is None:
        return err_rc
    keys, installed, cache = ctx["keys"], ctx["installed"], ctx["cache"]
    pilot_map, prefs, surviving = ctx["pilot_map"], ctx["prefs"], ctx["surviving"]
    probe_ids = list(plan["design"]["probe_tasks"])

    out_dir.mkdir(parents=True, exist_ok=True)
    lock = runlib.try_lock(out_dir / "runner.lock")
    if lock is None:
        return fail("Another Experiment 33 runner holds output/runner.lock.")

    relay = SideModelRelay(out_dir, plan["runtime"]["side_model_upstreams"])
    relay.start()
    try:
        append_run_record(out_dir, "run.py probe")
        budget = BudgetManager(plan, out_dir)
        probe_dir = out_dir / "probe"
        probe_dir.mkdir(parents=True, exist_ok=True)
        probe_rows_path = probe_dir / "probe-rows.jsonl"
        runlib.recover_trailing_jsonl(probe_rows_path)
        done = runlib.done_keys(probe_rows_path)
        writer = make_row_writer(probe_dir, rows_file="probe-rows.jsonl", preds_file=None)
        scratch_root = Path(plan["settings"]["scratch_work_root"])

        probe_items = [
            {
                "position": idx + 1,
                "block": 1 if idx < 2 else (2 if idx == 2 else 3),
                "repo": pilot_map[iid]["repo"],
                "task": pilot_map[iid],
            }
            for idx, iid in enumerate(probe_ids)
        ]

        for arm in ARMS:
            seq = {
                "run_id": f"probe/{arm}",
                "model": plan["design"]["model"],
                "arm": arm,
                "repeat": 1,
                "dir": probe_dir / arm,
                "runtime_dir": sequence_runtime_dir(scratch_root, "probe", arm, 1),
                "correction": True,
                "tasks": probe_items,
            }
            run_sequence(
                plan=plan,
                phase="probe",
                seq=seq,
                prefs=prefs,
                surviving=surviving,
                done=done,
                budget=budget,
                keys=keys,
                out_dir=out_dir,
                cache=cache,
                plugin_dir=installed["pkg_dir"],
                relay=relay,
                write_row_fn=writer,
            )

        rows_path = probe_dir / "probe-rows.jsonl"
        all_rows = [json.loads(ln) for ln in rows_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
        margin = float(plan["budget"].get("probe_safety_margin", 1.25))
        per_arm: dict[str, Any] = {}
        proj_ant = 0.0
        proj_or = 0.0
        for arm in ARMS:
            arows = [r for r in all_rows if r.get("arm") == arm and r.get("status") in ("ok", "agent_error")]
            ant_mean = sum(float((r.get("cost_usd") or {}).get("agent") or 0.0) for r in arows) / max(1, len(arows))
            or_mean = sum(float((r.get("cost_usd") or {}).get("side") or 0.0) for r in arows) / max(1, len(arows))
            per_arm[arm] = {
                "n_runs": len(arows),
                "mean_anthropic_usd": round(ant_mean, 6),
                "mean_openrouter_usd": round(or_mean, 6),
                "projected_72_runs_usd": round(72 * (ant_mean + or_mean), 4),
            }
            proj_ant += 72 * ant_mean
            proj_or += 72 * or_mean

        rec_ant = round(proj_ant * margin, 2)
        rec_or = round(max(1.0, proj_or * margin), 2)
        report = {
            "checked_at": now(),
            "gate": "G3_cost_probe",
            "safety_margin": margin,
            "by_arm": per_arm,
            "projected_288_runs": {
                "anthropic_usd": round(proj_ant, 4),
                "openrouter_usd": round(proj_or, 4),
                "combined_usd": round(proj_ant + proj_or, 4),
            },
            "recommended_ceilings_usd": {
                "anthropic": rec_ant,
                "openrouter": rec_or,
                "combined": round(rec_ant + rec_or, 2),
            },
        }
        runlib.write_atomic(out_dir / "probe-cost.json", json.dumps(report, indent=2) + "\n")
        print(
            f"probe: projected 288-run spend=${report['projected_288_runs']['combined_usd']:.2f} "
            f"(recommended ceilings: Anthropic ${rec_ant:.2f}, OpenRouter ${rec_or:.2f})"
        )
        return 0
    except BudgetStop as exc:
        return fail(f"Stopped on budget ceiling: {exc}", 3)
    finally:
        relay.stop()
        lock.close()
