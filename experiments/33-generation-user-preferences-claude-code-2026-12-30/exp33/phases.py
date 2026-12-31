"""Main study runner (`cmd_main`), blind status (`cmd_status`), and shared phase helpers."""

from __future__ import annotations

import collections
import concurrent.futures
import json
import os
import threading
from pathlib import Path
from typing import Any

import rules
import runlib

from exp33.budget import BudgetManager
from exp33.docker_ops import docker_daemon_ready, git
from exp33.executor import OutageTracker, run_sequence
from exp33.omms_install import ensure_omms_installed, prepare_shared_embedding_cache, sha256_file
from exp33.paths import (
    CC_HARNESS_DIR,
    FROZEN_PATH,
    HERE,
    OUTPUT_DIR,
    PLAN_PATH,
    PREFS_PATH,
    REPO_ROOT,
    RUN_RECORDS_FILE,
    TASKS_PATH,
    ArtefactVerificationError,
    BudgetStop,
    OutageStop,
    fail,
    now,
    secrets_dir,
)
from exp33.snapshots import sequence_runtime_dir
from exp33.static_audit import verify_exp33_frozen_inputs
from exp33.supervisor import SideModelRelay


PRE_MAIN_MANIFEST_FILE = "pre-main-code-manifest.json"


def collect_pre_main_code_hashes(exp_root: Path = HERE) -> dict[str, str]:
    """Hash all frozen plan, protocol, entry-point, harness, and `exp33/` modules."""
    tracked: list[Path] = [
        exp_root / "plan.json",
        exp_root / "protocol.md",
        exp_root / "run.py",
        exp_root / "summarise.py",
        exp_root / "analysis.py",
        *sorted((exp_root / "cc-harness").glob("*.mjs")),
        *sorted((exp_root / "exp33").glob("*.py")),
    ]
    return {
        path.relative_to(exp_root).as_posix(): sha256_file(path)
        for path in tracked
        if path.is_file()
    }


def record_or_verify_pre_main_manifest(out_dir: Path, *, exp_root: Path = HERE) -> dict[str, Any]:
    """Lock code and plan SHA-256 digests before `main` starts and fail closed on mid-run drift."""
    out_dir.mkdir(parents=True, exist_ok=True)
    mpath = out_dir / PRE_MAIN_MANIFEST_FILE
    current = collect_pre_main_code_hashes(exp_root)
    if not mpath.exists():
        commit = (git(["rev-parse", "HEAD"], REPO_ROOT) or "unknown").strip()
        payload = {
            "format": "exp33-pre-main-code-manifest/1",
            "recorded_at": now(),
            "git_commit": commit,
            "file_count": len(current),
            "files": current,
        }
        runlib.write_atomic(mpath, json.dumps(payload, indent=2) + "\n")
        return payload

    saved = json.loads(mpath.read_text(encoding="utf-8"))
    saved_files = saved.get("files") or {}
    drifted = sorted(
        rel for rel in set(saved_files) | set(current) if saved_files.get(rel) != current.get(rel)
    )
    if drifted:
        raise ArtefactVerificationError(
            f"Pre-main code manifest drift detected across {len(drifted)} file(s): {drifted}"
        )
    return saved


def append_run_record(out_dir: Path, command: str) -> None:
    commit = (git(["rev-parse", "HEAD"], REPO_ROOT) or "unknown").strip()
    dirty = bool((git(["status", "--porcelain"], REPO_ROOT) or "").strip())
    runlib.append_line(
        out_dir / RUN_RECORDS_FILE,
        {
            "started_at": now(),
            "git_commit": commit,
            "dirty_tree": dirty,
            "plan_sha256": sha256_file(PLAN_PATH),
            "command": command,
        },
    )


def make_row_writer(out_dir: Path, rows_file: str = "rows.jsonl", preds_file: str | None = "predictions.jsonl"):
    lock = threading.Lock()

    def _write(row: dict[str, Any], patch: str | None) -> None:
        with lock:
            if preds_file and patch is not None:
                runlib.append_line(
                    out_dir / preds_file,
                    {
                        "instance_id": row["instance_id"],
                        "model_name_or_path": row["run_id"],
                        "model_patch": patch,
                    },
                )
            runlib.append_line(out_dir / rows_file, row)

    return _write


def cmd_main(plan: dict, *, resume: bool = True, workers: int | None = None, out_dir: Path = OUTPUT_DIR) -> int:
    """Run the 288-task main study (`4 arms x 6 repeats x 12 tasks`) with checkpoints and resume."""
    frozen = verify_exp33_frozen_inputs(plan)
    if not frozen["ok"]:
        return fail(f"Frozen inputs mismatch: {frozen['mismatches']}")
    if os.environ.get("EXP33_FAKE_WORKSPACE") != "1" and not docker_daemon_ready(out_dir):
        return fail("Kiri/Docker daemon is not reachable.")

    keys, cred = runlib.resolve_credentials({"anthropic", "openrouter"}, os.environ, secrets_dir())
    if cred is None:
        return fail("Missing ANTHROPIC_API_KEY or OPENROUTER_API_KEY.")

    out_dir.mkdir(parents=True, exist_ok=True)
    rows_path = out_dir / "rows.jsonl"
    if rows_path.exists() and not resume:
        return fail("output/rows.jsonl already exists; pass --resume to continue.")
    runlib.recover_trailing_jsonl(rows_path)

    installed = ensure_omms_installed(plan, out_dir, allow_download=True)
    cache = prepare_shared_embedding_cache(plan, out_dir)
    manifest = json.loads(TASKS_PATH.read_text(encoding="utf-8"))
    windows = {repo: list(manifest["repositories"][repo]["main"]) for repo in plan["design"]["repositories"]}
    prefs = rules.load_preferences(PREFS_PATH)
    surviving = json.loads(FROZEN_PATH.read_text(encoding="utf-8"))["preferences"]

    lock = runlib.try_lock(out_dir / "runner.lock")
    if lock is None:
        return fail("Another Experiment 33 runner holds output/runner.lock.")

    try:
        record_or_verify_pre_main_manifest(out_dir)
    except ArtefactVerificationError as exc:
        lock.close()
        return fail(str(exc))

    relay = SideModelRelay(out_dir, plan["runtime"]["side_model_upstreams"])
    relay.start()
    try:
        append_run_record(out_dir, "run.py main --resume" if resume else "run.py main")
        budget = BudgetManager(plan, out_dir)
        outage = OutageTracker(int(plan["runtime"].get("outage_consecutive_errors", 5)))
        done = runlib.done_keys(rows_path)
        writer = make_row_writer(out_dir)

        scratch_root = Path(plan["settings"]["scratch_work_root"])
        sequences: list[dict[str, Any]] = []
        arms = list(plan["design"]["arms"])
        for rep in range(1, int(plan["design"]["repeats"]) + 1):
            order = plan["design"]["block_order"][str(rep)]
            for arm in runlib.rotate(arms, rep - 1):
                sequences.append(
                    {
                        "run_id": f"{plan['design']['model']}/{arm}/r{rep}",
                        "model": plan["design"]["model"],
                        "arm": arm,
                        "repeat": rep,
                        "dir": out_dir / "main" / f"{arm}-r{rep}",
                        "runtime_dir": sequence_runtime_dir(scratch_root, "main", arm, rep),
                        "correction": True,
                        "tasks": runlib.sequence_tasks(windows, order),
                    }
                )

        max_workers = max(1, int(workers or plan["runtime"].get("max_parallel_sequences", 3)))
        with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
            futs = [
                pool.submit(
                    run_sequence,
                    plan=plan,
                    phase="main",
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
                    outage=outage,
                )
                for seq in sequences
            ]
            for fut in concurrent.futures.as_completed(futs):
                fut.result()
        return 0
    except BudgetStop as exc:
        return fail(f"Stopped cleanly on budget ceiling: {exc}", 3)
    except OutageStop as exc:
        return fail(f"Stopped cleanly on consecutive infrastructure outage: {exc}", 4)
    finally:
        relay.stop()
        lock.close()


def cmd_status(plan: dict, *, out_dir: Path = OUTPUT_DIR) -> int:
    """Print strictly blind progress: row counts, hook health, side-call health, and ledger spend."""
    rows: list[dict[str, Any]] = []
    for rpath in (
        out_dir / "rows.jsonl",
        out_dir / "probe" / "probe-rows.jsonl",
        out_dir / "smoke" / "smoke-rows.jsonl",
    ):
        if rpath.is_file():
            rows.extend(json.loads(ln) for ln in rpath.read_text(encoding="utf-8").splitlines() if ln.strip())

    grouped: dict[tuple[str, str], list[dict[str, Any]]] = collections.defaultdict(list)
    for r in rows:
        grouped[(str(r.get("phase")), str(r.get("arm")))].append(r)

    print("=== Experiment 33 Status (outcomes hidden) ===")
    if not grouped:
        print("rows: 0")
    for (phase, arm), g_rows in sorted(grouped.items()):
        ok_cnt = sum(1 for r in g_rows if r.get("status") == "ok")
        err_cnt = sum(1 for r in g_rows if r.get("status") == "agent_error")
        side_tot = sum(int((r.get("side_calls") or {}).get("total") or 0) for r in g_rows)
        side_fail = sum(int((r.get("side_calls") or {}).get("failed") or 0) for r in g_rows)
        pref_inj = sum(1 for r in g_rows if (r.get("hooks") or {}).get("user_preferences_injected"))
        print(
            f"  {phase:5s} | {arm:8s} | rows={len(g_rows):3d} (ok={ok_cnt:3d}, agent_err={err_cnt:2d}) "
            f"| side_fail={side_fail}/{side_tot} | pref_hook_inj={pref_inj}"
        )

    for sp_file in sorted(out_dir.glob("spending*.json")):
        data = json.loads(sp_file.read_text(encoding="utf-8"))
        used = sum(float(v) for v in (data.get("calls") or {}).values())
        lim = float(data.get("limit") or 0.0)
        print(f"  ledger {sp_file.name:26s}: ${used:7.4f} / ${lim:7.2f}")
    return 0
