"""Pre-flight verification for SWE-bench and container-backed benchmark images.

Runs three zero-cost checks before freezing a plan or starting paid turns:
1. Container runtime / Kiri Linux VM liveness (`docker run --rm <image> true`).
2. Workspace `.git` presence and `base_commit` (`HEAD` or `HEAD~1`) with `GIT_CEILING_DIRECTORIES`.
3. Target Python package import and existence of pre-existing gold-patch files in `/testbed`.
"""

from __future__ import annotations

import os
import re
import subprocess
from collections.abc import Callable, Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any, Optional

REPO_PACKAGE_MAP: dict[str, str] = {
    "astropy/astropy": "astropy",
    "django/django": "django",
    "matplotlib/matplotlib": "matplotlib",
    "mwaskom/seaborn": "seaborn",
    "pallets/flask": "flask",
    "psf/requests": "requests",
    "pydata/xarray": "xarray",
    "pylint-dev/pylint": "pylint",
    "pytest-dev/pytest": "pytest",
    "scikit-learn/scikit-learn": "sklearn",
    "sphinx-doc/sphinx": "sphinx",
    "sympy/sympy": "sympy",
}

_COMMIT_SHA_RE = re.compile(r"^[0-9a-f]{7,40}$")

RunnerFn = Callable[
    [Sequence[str], Optional[Mapping[str, str]], Optional[Path], int],
    subprocess.CompletedProcess[str],
]


class ContainerPreflightError(RuntimeError):
    """Raised when a container runtime, image, or unpacked task checkout fails pre-flight."""


class _ImageIntegrityError(ContainerPreflightError):
    """Raised when the container runtime is alive (`true` succeeded) but `/testbed` is corrupted."""


def _default_runner(
    argv: Sequence[str],
    env: Mapping[str, str] | None,
    cwd: Path | None,
    timeout_seconds: int,
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        list(argv),
        capture_output=True,
        text=True,
        cwd=str(cwd) if cwd is not None else None,
        env=dict(env) if env is not None else None,
        stdin=subprocess.DEVNULL,
        timeout=timeout_seconds,
        check=False,
    )


def _run_checked(
    runner: RunnerFn,
    argv: Sequence[str],
    env: Mapping[str, str] | None,
    cwd: Path | None,
    timeout_seconds: int,
    label: str,
) -> subprocess.CompletedProcess[str]:
    try:
        return runner(argv, env, cwd, timeout_seconds)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise ContainerPreflightError(f"{label} failed: {type(exc).__name__}: {exc}") from None


def _normalise_commit(commit: str | None) -> str | None:
    if commit is None:
        return None
    cleaned = commit.strip().lower()
    if not cleaned:
        return None
    if not _COMMIT_SHA_RE.fullmatch(cleaned):
        raise ContainerPreflightError(f"Invalid git commit SHA for pre-flight check: {commit!r}")
    return cleaned


def _normalise_package_name(import_package: str | None) -> str | None:
    if import_package is None:
        return None
    cleaned = import_package.strip()
    if not cleaned:
        return None
    parts = cleaned.split(".")
    if not all(part.isidentifier() for part in parts):
        raise ContainerPreflightError(f"Invalid Python package name for pre-flight check: {import_package!r}")
    return cleaned


def _normalise_required_paths(required_paths: Sequence[str] | None) -> list[str]:
    if required_paths is None:
        return []
    if isinstance(required_paths, (str, bytes)):
        raise ContainerPreflightError("required_paths must be a sequence of path strings, not a single string.")
    out: list[str] = []
    for raw in required_paths:
        if not isinstance(raw, str):
            raise ContainerPreflightError(f"Invalid required path entry: {raw!r}")
        cleaned = raw.strip().lstrip("/")
        if cleaned:
            out.append(cleaned)
    return out


def swebench_image_name(instance_id: str) -> str:
    """Return the canonical SWE-bench Verified OCI image tag for `instance_id`."""
    return f"swebench/sweb.eval.x86_64.{instance_id.replace('__', '_1776_')}:latest"


def default_package_for_repo(repo: str | None) -> str | None:
    """Map an `owner/name` repository slug to its top-level Python import name."""
    if not repo:
        return None
    slug = repo.strip()
    if slug in REPO_PACKAGE_MAP:
        return REPO_PACKAGE_MAP[slug]
    tail = slug.split("/")[-1].strip()
    return tail.replace("-", "_") if tail else None


def existing_paths_from_patch(patch_text: str | None) -> list[str]:
    """Return deduplicated pre-existing repo-relative paths modified or deleted by a unified diff."""
    if not patch_text:
        return []
    seen: dict[str, None] = {}
    in_header = True
    is_new_file = False
    for raw_line in patch_text.splitlines():
        if raw_line.startswith("diff --git "):
            in_header = True
            is_new_file = False
        elif raw_line.startswith("@@ "):
            in_header = False
        elif in_header and raw_line.startswith("new file mode "):
            is_new_file = True
        elif in_header and raw_line.startswith("--- "):
            token = raw_line[4:].strip().split("\t", 1)[0]
            if is_new_file or token == "/dev/null":
                continue
            rel = token[2:] if token.startswith("a/") else token.lstrip("/")
            if rel and rel != "dev/null":
                seen.setdefault(rel, None)
    return list(seen.keys())


def verify_workspace_git_checkout(
    work: Path,
    expected_base_commit: str | None = None,
    *,
    git_bin: str = "git",
    timeout_seconds: int = 30,
    runner: RunnerFn = _default_runner,
) -> str:
    """Verify unpacked `work` has its own `.git` and matches `expected_base_commit` (`HEAD` or `HEAD~1`)."""
    expected_lc = _normalise_commit(expected_base_commit)
    resolved_work = work.resolve()
    git_entry = resolved_work / ".git"
    if not git_entry.exists():
        raise ContainerPreflightError(
            f"Workspace {resolved_work} is missing .git (truncated container unpack)."
        )
    clean_env = {
        k: v
        for k, v in os.environ.items()
        if k not in {"GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"}
    }
    clean_env["GIT_CEILING_DIRECTORIES"] = str(resolved_work.parent)
    proc = _run_checked(
        runner,
        [git_bin, "log", "-n", "2", "--format=%H"],
        clean_env,
        resolved_work,
        timeout_seconds,
        f"git log in {resolved_work}",
    )
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise ContainerPreflightError(
            f"git rev-parse HEAD failed in {resolved_work} (exit {proc.returncode}): {detail}"
        )
    commits = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
    if not commits:
        raise ContainerPreflightError(f"git log returned empty output in {resolved_work}.")
    head = commits[0]
    if expected_lc and all(c.lower() != expected_lc for c in commits):
        raise ContainerPreflightError(
            f"Workspace HEAD mismatch in {resolved_work}: expected {expected_lc} at HEAD or HEAD~1, got {commits}."
        )
    return head


def _shell_single_quote(value: str) -> str:
    return "'" + value.replace("'", "'\"'\"'") + "'"


def _build_in_container_probe(
    *,
    expected_commit_lc: str | None,
    validated_package: str | None,
    required_paths: Sequence[str],
) -> str:
    script_lines = [
        "set -eu",
        "test -e /testbed/.git || { echo 'MISSING_GIT:/testbed/.git'; exit 21; }",
        "head_sha=$(GIT_CEILING_DIRECTORIES=/ git -C /testbed rev-parse HEAD)",
        "parent_sha=$(GIT_CEILING_DIRECTORIES=/ git -C /testbed rev-parse HEAD~1 2>/dev/null || true)",
    ]
    if expected_commit_lc:
        quoted_expected = _shell_single_quote(expected_commit_lc)
        script_lines.append(
            f"head_lc=$(printf '%s' \"$head_sha\" | tr 'A-Z' 'a-z'); "
            f"parent_lc=$(printf '%s' \"$parent_sha\" | tr 'A-Z' 'a-z'); "
            f"[ \"$head_lc\" = {quoted_expected} ] || [ \"$parent_lc\" = {quoted_expected} ] "
            f"|| {{ echo \"BASE_COMMIT_MISMATCH:$head_sha\"; exit 22; }}"
        )
    for rel in required_paths:
        quoted_full = _shell_single_quote(f"/testbed/{rel}")
        quoted_rel = _shell_single_quote(rel)
        script_lines.append(
            f"test -e {quoted_full} || {{ printf 'MISSING_PATH:%s\\n' {quoted_rel}; exit 23; }}"
        )
    if validated_package:
        quoted_pkg = _shell_single_quote(validated_package)
        script_lines.append(
            "py_bin=/opt/miniconda3/envs/testbed/bin/python; "
            "[ -x \"$py_bin\" ] || py_bin=$(command -v python3 || command -v python); "
            f"\"$py_bin\" -c 'import importlib, sys; importlib.import_module(sys.argv[1])' {quoted_pkg} "
            f"|| {{ printf 'IMPORT_FAILED:%s\\n' {quoted_pkg}; exit 24; }}"
        )
    script_lines.append("printf '%s\\n' \"$head_sha\"")
    return "\n".join(script_lines)


def preflight_task_image(
    image: str,
    *,
    base_commit: str | None = None,
    import_package: str | None = None,
    gold_patch: str | None = None,
    required_paths: Sequence[str] = (),
    platform: str = "linux/amd64",
    docker_bin: str = "docker",
    docker_host: str | None = None,
    repair_on_failure: bool = False,
    timeout_seconds: int = 120,
    runner: RunnerFn = _default_runner,
) -> dict[str, Any]:
    """Run the 3-point container pre-flight check on `image`, optionally re-pulling once on `/testbed` corruption."""
    expected_lc = _normalise_commit(base_commit)
    validated_pkg = _normalise_package_name(import_package)
    norm_req = _normalise_required_paths(required_paths)
    paths_to_check = list(dict.fromkeys([*norm_req, *existing_paths_from_patch(gold_patch)]))

    env = dict(os.environ)
    if docker_host:
        env["DOCKER_HOST"] = docker_host

    def _check_once() -> str:
        vm_cmd = [docker_bin, "run", "--rm", "--platform", platform, "--network", "none", image, "true"]
        vm_res = _run_checked(
            runner,
            vm_cmd,
            env,
            None,
            timeout_seconds,
            f"Container runtime / Kiri VM check for {image}",
        )
        if vm_res.returncode != 0:
            detail = (vm_res.stderr or vm_res.stdout or "").strip()
            raise ContainerPreflightError(
                f"Container runtime / Kiri VM liveness failed for {image} (exit {vm_res.returncode}): {detail}"
            )

        probe_script = _build_in_container_probe(
            expected_commit_lc=expected_lc,
            validated_package=validated_pkg,
            required_paths=paths_to_check,
        )
        probe_cmd = [
            docker_bin,
            "run",
            "--rm",
            "--platform",
            platform,
            "--network",
            "none",
            image,
            "sh",
            "-c",
            probe_script,
        ]
        probe_res = _run_checked(
            runner,
            probe_cmd,
            env,
            None,
            timeout_seconds,
            f"In-container /testbed check for {image}",
        )
        if probe_res.returncode != 0:
            detail = (probe_res.stdout or "").strip()
            err = (probe_res.stderr or "").strip()
            combined = f"{detail} {err}".strip()
            raise _ImageIntegrityError(
                f"Image /testbed integrity failed for {image} (exit {probe_res.returncode}): {combined}"
            )
        lines = [ln.strip() for ln in probe_res.stdout.splitlines() if ln.strip()]
        return lines[-1] if lines else ""

    try:
        head_sha = _check_once()
        return {
            "image": image,
            "ok": True,
            "repaired": False,
            "head_commit": head_sha,
            "checked_paths": paths_to_check,
            "import_package": validated_pkg,
        }
    except _ImageIntegrityError:
        if not repair_on_failure:
            raise

    # VM liveness succeeded (`true` exited 0) and `/testbed` failed: remove corrupted image and re-pull once.
    _run_checked(runner, [docker_bin, "rmi", "-f", image], env, None, timeout_seconds, f"docker rmi {image}")
    pull_res = _run_checked(
        runner,
        [docker_bin, "pull", "--platform", platform, image],
        env,
        None,
        max(timeout_seconds, 600),
        f"docker pull {image}",
    )
    if pull_res.returncode != 0:
        detail = (pull_res.stderr or pull_res.stdout or "").strip()
        raise ContainerPreflightError(
            f"Failed to re-pull corrupted image {image} (exit {pull_res.returncode}): {detail}"
        )
    head_sha = _check_once()
    return {
        "image": image,
        "ok": True,
        "repaired": True,
        "head_commit": head_sha,
        "checked_paths": paths_to_check,
        "import_package": validated_pkg,
    }


def _iter_manifest_tasks(tasks_or_manifest: Mapping[str, Any] | Iterable[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    if isinstance(tasks_or_manifest, Mapping):
        repos = tasks_or_manifest.get("repositories")
        if isinstance(repos, Mapping):
            collected: list[Mapping[str, Any]] = []
            for splits in repos.values():
                if isinstance(splits, Mapping):
                    for items in splits.values():
                        if isinstance(items, Sequence):
                            collected.extend(x for x in items if isinstance(x, Mapping))
                elif isinstance(splits, Sequence):
                    collected.extend(x for x in splits if isinstance(x, Mapping))
            return collected
        raise ContainerPreflightError("Unsupported tasks manifest mapping: expected 'repositories' key.")
    return list(tasks_or_manifest)


def preflight_task_manifest(
    tasks_or_manifest: Mapping[str, Any] | Iterable[Mapping[str, Any]],
    *,
    gold_patches: Mapping[str, str] | None = None,
    platform: str = "linux/amd64",
    docker_bin: str = "docker",
    docker_host: str | None = None,
    repair_on_failure: bool = False,
    timeout_seconds: int = 120,
    runner: RunnerFn = _default_runner,
) -> list[dict[str, Any]]:
    """Verify every unique task image in a task list or `tasks.json` manifest once."""
    seen_ids: set[str] = set()
    results: list[dict[str, Any]] = []
    for task in _iter_manifest_tasks(tasks_or_manifest):
        instance_id = str(task["instance_id"])
        if instance_id in seen_ids:
            continue
        seen_ids.add(instance_id)
        image = str(task.get("image") or swebench_image_name(instance_id))
        pkg = str(task.get("import_package") or "") or default_package_for_repo(task.get("repo"))
        patch = (gold_patches or {}).get(instance_id) or task.get("patch")
        raw_req = task.get("required_paths")
        req_paths = _normalise_required_paths(raw_req)
        res = preflight_task_image(
            image,
            base_commit=task.get("base_commit"),
            import_package=pkg,
            gold_patch=patch,
            required_paths=req_paths,
            platform=platform,
            docker_bin=docker_bin,
            docker_host=docker_host,
            repair_on_failure=repair_on_failure,
            timeout_seconds=timeout_seconds,
            runner=runner,
        )
        res["instance_id"] = instance_id
        results.append(res)
    return results
