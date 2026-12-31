"""Docker/Kiri container lifecycle, clean DOCKER_CONFIG helper, preflight, and offline grading."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import threading
import uuid
from pathlib import Path
from typing import Any

import runlib
from _lib.container_preflight import preflight_task_manifest, verify_workspace_git_checkout

from exp33.isolation import assert_clean_ancestors
from exp33.paths import (
    DOCKER_TIMEOUT,
    NAME_PREFIX,
    OUTPUT_DIR,
    ROWS_URL,
    TASKS_PATH,
    TURN_TIMEOUT,
    InfraError,
    docker_bin,
    fail,
    now,
)


_DOCKER_CFG_LOCK = threading.Lock()


def ensure_clean_docker_config(base_dir: Path | None = None) -> Path:
    """Create a scratch DOCKER_CONFIG folder containing `{"auths": {}}` to avoid credsStore failures."""
    cfg_dir = (base_dir or OUTPUT_DIR) / ".docker-config"
    with _DOCKER_CFG_LOCK:
        cfg_dir.mkdir(parents=True, exist_ok=True)
        cfg_file = cfg_dir / "config.json"
        if not cfg_file.is_file():
            runlib.write_atomic(cfg_file, json.dumps({"auths": {}}, indent=2) + "\n")
    return cfg_dir


def clean_docker_env(base_env: dict[str, str] | None = None, *, base_dir: Path | None = None) -> dict[str, str]:
    """Return environment with DOCKER_CONFIG set to a clean scratch folder without credsStore."""
    env = dict(os.environ if base_env is None else base_env)
    env["DOCKER_CONFIG"] = str(ensure_clean_docker_config(base_dir))
    return env


def git(args: list[str], cwd: Path) -> str | None:
    try:
        out = subprocess.run(
            ["git", *args],
            cwd=cwd,
            capture_output=True,
            text=True,
            errors="replace",
            timeout=120,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    return out.stdout if out.returncode == 0 else None


def docker(*args: str, base_dir: Path | None = None) -> str:
    env = clean_docker_env(base_dir=base_dir)
    try:
        out = subprocess.run(
            [docker_bin(), *args],
            env=env,
            capture_output=True,
            text=True,
            timeout=DOCKER_TIMEOUT,
            stdin=subprocess.DEVNULL,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        raise InfraError(f"docker {args[0]} failed: {type(error).__name__}", local_fault=True) from None
    if out.returncode != 0:
        detail = (out.stderr or out.stdout or "").strip()[:200]
        raise InfraError(f"docker {args[0]} exited {out.returncode}: {detail}", local_fault=True)
    return out.stdout.strip()


def docker_daemon_ready(base_dir: Path | None = None) -> bool:
    env = clean_docker_env(base_dir=base_dir)
    try:
        out = subprocess.run(
            [docker_bin(), "info"],
            env=env,
            capture_output=True,
            text=True,
            timeout=15,
            stdin=subprocess.DEVNULL,
        )
        return out.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def sweep_containers(base_dir: Path | None = None) -> None:
    names = docker("ps", "-a", "--filter", f"name=^{NAME_PREFIX}", "--format", "{{.Names}}", base_dir=base_dir)
    for name in names.split():
        docker("rm", "-f", name, base_dir=base_dir)


def verify_unpacked_git_clean(real_work: Path) -> None:
    """Assert zero deleted tracked files after `docker cp` unpack using GIT_CEILING_DIRECTORIES."""
    clean_env = {
        k: v
        for k, v in os.environ.items()
        if k not in {"GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"}
    }
    clean_env["GIT_CEILING_DIRECTORIES"] = str(real_work.parent)
    proc = subprocess.run(
        ["git", "status", "--porcelain"],
        cwd=real_work,
        env=clean_env,
        capture_output=True,
        text=True,
        errors="replace",
        timeout=60,
        check=False,
    )
    if proc.returncode != 0:
        raise InfraError(f"git status failed in {real_work}: {(proc.stderr or '').strip()[:200]}", local_fault=True)
    deleted = [ln for ln in proc.stdout.splitlines() if len(ln) >= 2 and "D" in ln[:2]]
    if deleted:
        raise InfraError(
            f"Truncated container unpack in {real_work}: {len(deleted)} deleted tracked file(s), "
            f"first={deleted[0]!r}",
            local_fault=True,
        )


def start_workspace(
    instance_id: str,
    work: Path,
    *,
    expected_base_commit: str | None = None,
    base_dir: Path | None = None,
) -> tuple[str, Path, str]:
    """Unpack `/testbed` into `work`, run clean-ancestor + git checkout checks, start `--network none` container."""
    if os.environ.get("EXP33_FAKE_WORKSPACE") == "1":
        if work.exists():
            shutil.rmtree(work)
        work.mkdir(parents=True, exist_ok=True)
        real_work = Path(os.path.realpath(work))
        assert_clean_ancestors(real_work)
        subprocess.run(["git", "init", "-q"], cwd=real_work, check=True)
        subprocess.run(["git", "config", "user.email", "study-user@example.invalid"], cwd=real_work, check=True)
        subprocess.run(["git", "config", "user.name", "Study Workspace"], cwd=real_work, check=True)
        (real_work / "module.py").write_text("def solve():\n    return 1\n", encoding="utf-8")
        (real_work / "tests").mkdir(exist_ok=True)
        (real_work / "tests" / "test_module.py").write_text("def test_existing():\n    assert True\n", encoding="utf-8")
        subprocess.run(["git", "add", "."], cwd=real_work, check=True)
        subprocess.run(["git", "commit", "-q", "-m", "base"], cwd=real_work, check=True)
        head = verify_workspace_git_checkout(real_work, expected_base_commit=None)
        verify_unpacked_git_clean(real_work)
        return "fake-container", real_work, head

    image = runlib.image_name(instance_id)
    if work.exists():
        shutil.rmtree(work)
    work.parent.mkdir(parents=True, exist_ok=True)
    copier = f"{NAME_PREFIX}cp-{uuid.uuid4().hex[:12]}"
    docker("create", "--name", copier, image, base_dir=base_dir)
    try:
        docker("cp", f"{copier}:/testbed", str(work), base_dir=base_dir)
    finally:
        docker("rm", "-f", copier, base_dir=base_dir)

    real_work = Path(os.path.realpath(work))
    assert_clean_ancestors(real_work)
    head = verify_workspace_git_checkout(real_work, expected_base_commit=expected_base_commit)
    verify_unpacked_git_clean(real_work)

    name = f"{NAME_PREFIX}{uuid.uuid4().hex[:12]}"
    docker(
        "run",
        "-d",
        "--init",
        "--platform",
        "linux/amd64",
        "--name",
        name,
        "--network",
        "none",
        "-v",
        f"{real_work}:/testbed",
        "-v",
        f"{real_work}:{real_work}",
        "-w",
        str(real_work),
        image,
        "sleep",
        "infinity",
        base_dir=base_dir,
    )
    return name, real_work, head


def stop_workspace(
    container_name: str | None,
    work: Path,
    *,
    cleanup_work: bool = True,
    base_dir: Path | None = None,
) -> None:
    if container_name and container_name != "fake-container":
        try:
            docker("rm", "-f", container_name, base_dir=base_dir)
        except InfraError:
            pass
    if cleanup_work and work.exists():
        shutil.rmtree(work, ignore_errors=True)
        parent = work.parent
        if parent.is_dir() and not any(parent.iterdir()):
            parent.rmdir()


def snapshot_patch(work: Path, base: str) -> str:
    if git(["add", "-A", "-N"], work) is None:
        raise InfraError("git add -N failed", local_fault=True)
    patch = git(
        [
            "diff",
            "--no-ext-diff",
            "--no-color",
            "--no-textconv",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            base,
        ],
        work,
    )
    git(["reset", "-q"], work)
    if patch is None:
        raise InfraError("git diff failed", local_fault=True)
    return patch


def select_exp33_tasks(plan: dict, manifest: dict) -> list[dict[str, Any]]:
    """Return the 12 main tasks plus the 4 designated pilot tasks for Experiment 33."""
    pilot_wanted = set(plan["design"]["pilot_tasks"])
    selected: list[dict[str, Any]] = []
    for repo in plan["design"]["repositories"]:
        splits = manifest["repositories"][repo]
        selected.extend(splits["main"])
        for t in splits["pilot"]:
            if t["instance_id"] in pilot_wanted:
                selected.append(t)
    return selected


def cmd_preflight_images(plan: dict, *, out_dir: Path = OUTPUT_DIR) -> int:
    """Run the 3-point Kiri pre-flight check with real gold patches on all 16 tasks (`$0.00`)."""
    manifest = json.loads(TASKS_PATH.read_text(encoding="utf-8"))
    tasks = select_exp33_tasks(plan, manifest)
    needed_ids = {t["instance_id"] for t in tasks}
    gold_patches = {
        r["instance_id"]: r["patch"]
        for r in runlib.fetch_rows(ROWS_URL, ("instance_id", "patch"))
        if r["instance_id"] in needed_ids
    }
    cfg_dir = ensure_clean_docker_config(out_dir)
    old_dc = os.environ.get("DOCKER_CONFIG")
    os.environ["DOCKER_CONFIG"] = str(cfg_dir)
    try:
        results = preflight_task_manifest(
            tasks,
            gold_patches=gold_patches,
            platform="linux/amd64",
            docker_bin=docker_bin(),
            docker_host=os.environ.get("DOCKER_HOST"),
            repair_on_failure=True,
        )
    finally:
        if old_dc is None:
            os.environ.pop("DOCKER_CONFIG", None)
        else:
            os.environ["DOCKER_CONFIG"] = old_dc

    out_dir.mkdir(parents=True, exist_ok=True)
    report = {
        "checked_at": now(),
        "total": len(results),
        "ok": sum(1 for r in results if r.get("ok")),
        "tasks": results,
    }
    runlib.write_atomic(out_dir / "preflight-images.json", json.dumps(report, indent=2) + "\n")
    print(f"preflight-images: {report['ok']}/{report['total']} ok -> output/preflight-images.json")
    return 0 if report["ok"] == report["total"] else 2


def cmd_grade(plan: dict, *, resume: bool = True, out_dir: Path = OUTPUT_DIR) -> int:
    """Grade `output/predictions.jsonl` offline inside `--network none` Kiri containers (`$0.00`)."""
    preds_path = out_dir / "predictions.jsonl"
    rows_path = out_dir / "rows.jsonl"
    grades_path = out_dir / "grades.json"
    if not preds_path.is_file() or not rows_path.is_file():
        return fail(f"Missing {preds_path} or {rows_path}.")

    rows = [
        json.loads(ln)
        for ln in rows_path.read_text(encoding="utf-8").splitlines()
        if ln.strip() and json.loads(ln).get("phase") == "main"
    ]
    preds: dict[tuple[str, str], str] = {}
    for ln in preds_path.read_text(encoding="utf-8").splitlines():
        if ln.strip():
            p = json.loads(ln)
            preds[(p["model_name_or_path"], p["instance_id"])] = p["model_patch"]

    needed_ids = {r["instance_id"] for r in rows}
    eval_meta = {
        r["instance_id"]: r
        for r in runlib.fetch_rows(ROWS_URL, runlib.EVAL_FIELDS)
        if r["instance_id"] in needed_ids
    }

    grades: dict[str, dict[str, bool]] = (
        json.loads(grades_path.read_text(encoding="utf-8")) if (resume and grades_path.is_file()) else {}
    )
    env = clean_docker_env(base_dir=out_dir)

    for row in rows:
        rid, iid = row["run_id"], row["instance_id"]
        if iid in grades.get(rid, {}):
            continue
        meta = eval_meta.get(iid)
        if not meta:
            continue
        patch_text = preds.get((rid, iid), "")
        tfiles = runlib.test_patch_files(meta["test_patch"])
        f2p = json.loads(meta["FAIL_TO_PASS"]) if isinstance(meta["FAIL_TO_PASS"], str) else meta["FAIL_TO_PASS"]
        p2p = json.loads(meta["PASS_TO_PASS"]) if isinstance(meta["PASS_TO_PASS"], str) else meta["PASS_TO_PASS"]

        with tempfile.TemporaryDirectory(prefix="exp33-grade-") as tmp_str:
            tmp = Path(tmp_str)
            (tmp / "model.patch").write_text(patch_text, encoding="utf-8")
            (tmp / "test.patch").write_text(meta["test_patch"], encoding="utf-8")
            (tmp / "eval.sh").write_text(
                runlib.build_eval_script(meta["repo"], meta["base_commit"], tfiles),
                encoding="utf-8",
            )
            cname = f"{NAME_PREFIX}grade-{uuid.uuid4().hex[:12]}"
            image = runlib.image_name(iid)
            try:
                proc = subprocess.run(
                    [
                        docker_bin(),
                        "run",
                        "--rm",
                        "--init",
                        "--platform",
                        "linux/amd64",
                        "--name",
                        cname,
                        "--network",
                        "none",
                        "-v",
                        f"{tmp}:/mnt/patches:ro",
                        image,
                        "bash",
                        "/mnt/patches/eval.sh",
                    ],
                    env=env,
                    stdin=subprocess.DEVNULL,
                    capture_output=True,
                    text=True,
                    timeout=TURN_TIMEOUT,
                )
                log_text = (proc.stdout or "") + "\n" + (proc.stderr or "")
            finally:
                subprocess.run([docker_bin(), "rm", "-f", cname], env=env, capture_output=True)

        resolved = (
            "___PATCH_APPLY_FAILED___" not in log_text
            and "___EVAL_STARTED___" in log_text
            and runlib.grade_eval_log(meta["repo"], log_text, f2p, p2p, bool(patch_text.strip()))
        )
        grades.setdefault(rid, {})[iid] = resolved
        runlib.write_atomic(grades_path, json.dumps(grades, indent=2) + "\n")

    total_graded = sum(len(v) for v in grades.values())
    print(f"Graded {total_graded} task predictions into output/grades.json (outcomes hidden).")
    return 0
