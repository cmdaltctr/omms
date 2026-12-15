"""Docker container execution, SWE-bench workspace lifecycle, patch capture, and image pulls."""

from __future__ import annotations

import concurrent.futures
import json
import os
import shutil
import subprocess
import sys
import uuid
from pathlib import Path
from typing import Any

import runlib

from exp32.paths import (
    DOCKER_TIMEOUT,
    NAME_PREFIX,
    TASKS_PATH,
    InfraError,
    docker_bin,
    fail,
)
from exp32.host_utils import git


def docker(*args: str) -> str:
    try:
        out = subprocess.run(
            [docker_bin(), *args],
            capture_output=True,
            text=True,
            timeout=DOCKER_TIMEOUT,
            stdin=subprocess.DEVNULL,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        raise InfraError(f"docker {args[0]} failed: {type(error).__name__}", local_fault=True) from None
    if out.returncode != 0:
        raise InfraError(f"docker {args[0]} exited {out.returncode}", local_fault=True)
    return out.stdout.strip()


def sweep_containers() -> None:
    names = docker("ps", "-a", "--filter", f"name=^{NAME_PREFIX}", "--format", "{{.Names}}")
    for name in names.split():
        docker("rm", "-f", name)


def start_workspace(instance_id: str, work: Path) -> str:
    """Populate `work` from SWE-bench `/testbed` and launch a `--network none` task container."""
    if os.environ.get("EXP32_FAKE_WORKSPACE") == "1":
        if work.exists():
            shutil.rmtree(work)
        work.mkdir(parents=True, exist_ok=True)
        subprocess.run(["git", "init", "-q"], cwd=work, check=True)
        subprocess.run(["git", "config", "user.email", "study-user@example.invalid"], cwd=work, check=True)
        subprocess.run(["git", "config", "user.name", "Study Workspace"], cwd=work, check=True)
        (work / "module.py").write_text("def solve():\n    return 1\n", encoding="utf-8")
        (work / "tests").mkdir(exist_ok=True)
        (work / "tests" / "test_module.py").write_text(
            "def test_existing():\n    assert True\n",
            encoding="utf-8",
        )
        subprocess.run(["git", "add", "."], cwd=work, check=True)
        subprocess.run(["git", "commit", "-q", "-m", "base"], cwd=work, check=True)
        return "fake-container"

    image = runlib.image_name(instance_id)
    if work.exists():
        shutil.rmtree(work)
    work.parent.mkdir(parents=True, exist_ok=True)
    copier = f"{NAME_PREFIX}cp-{uuid.uuid4().hex[:12]}"
    docker("create", "--name", copier, image)
    try:
        docker("cp", f"{copier}:/testbed", str(work))
    finally:
        docker("rm", "-f", copier)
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
        f"{work}:/testbed",
        "-v",
        f"{work}:{work}",
        "-w",
        str(work),
        image,
        "sleep",
        "infinity",
    )
    return name


def stop_workspace(container_name: str | None, work: Path, *, cleanup_work: bool = True) -> None:
    if container_name and container_name != "fake-container":
        try:
            docker("rm", "-f", container_name)
        except InfraError:
            pass
    if cleanup_work and work.exists():
        shutil.rmtree(work, ignore_errors=True)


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


def cmd_pull_images(*, tasks_path: Path = TASKS_PATH, max_workers: int = 3) -> int:
    """Pull all SWE-bench task images in `tasks.json` (`--platform linux/amd64`, 3 at a time, free)."""
    if not tasks_path.is_file():
        return fail("tasks.json is missing. Run `python run.py manifest` first.")
    manifest = json.loads(tasks_path.read_text(encoding="utf-8"))
    images = task_images_from_manifest(manifest)
    summary = pull_task_images(images, max_workers=max_workers, platform="linux/amd64")
    for item in summary["failed_images"]:
        print(f"failed {item['image']}: {item['error']}", file=sys.stderr)
    print(
        f"present={summary['present']} pulled={summary['pulled']} "
        f"failed={summary['failed']} total={summary['total']}"
    )
    return 0 if summary["failed"] == 0 else 2


def task_images_from_manifest(manifest: dict) -> list[str]:
    """Ordered unique SWE-bench Verified container image names across all repositories and splits."""
    seen: set[str] = set()
    images: list[str] = []
    for splits in (manifest.get("repositories") or {}).values():
        for split_name in ("main", "pilot"):
            for row in (splits or {}).get(split_name) or []:
                iid = row.get("instance_id")
                if iid:
                    img = runlib.image_name(str(iid))
                    if img not in seen:
                        seen.add(img)
                        images.append(img)
    return images


def pull_task_images(
    images: list[str],
    *,
    max_workers: int = 3,
    platform: str = "linux/amd64",
    environ: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Pull missing SWE-bench images `max_workers` at a time, honouring `DOCKER_HOST`."""
    env = dict(os.environ if environ is None else environ)
    dkr = env.get("DOCKER_BIN") or docker_bin()

    def _is_present(image: str) -> bool:
        try:
            proc = subprocess.run(
                [dkr, "image", "inspect", image],
                env=env,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=60,
            )
            return proc.returncode == 0
        except (OSError, subprocess.TimeoutExpired):
            return False

    def _pull_one(image: str) -> tuple[str, bool, str]:
        try:
            proc = subprocess.run(
                [dkr, "pull", "--platform", platform, image],
                env=env,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=DOCKER_TIMEOUT,
            )
            if proc.returncode == 0:
                return (image, True, "")
            lines = (proc.stderr or proc.stdout or f"exit {proc.returncode}").strip().splitlines()
            return (image, False, lines[-1] if lines else f"exit {proc.returncode}")
        except (OSError, subprocess.TimeoutExpired) as exc:
            return (image, False, type(exc).__name__)

    present: list[str] = []
    missing: list[str] = []
    for img in images:
        if _is_present(img):
            present.append(img)
        else:
            missing.append(img)

    pulled: list[str] = []
    failed: list[dict[str, str]] = []
    workers = max(1, int(max_workers))
    if missing:
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            futures = [pool.submit(_pull_one, img) for img in missing]
            for fut in futures:
                img, ok, err = fut.result()
                if ok:
                    pulled.append(img)
                else:
                    failed.append({"image": img, "error": err})

    return {
        "present": len(present),
        "pulled": len(pulled),
        "failed": len(failed),
        "total": len(images),
        "present_images": present,
        "pulled_images": pulled,
        "failed_images": failed,
    }
