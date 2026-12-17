"""Tests for container and Kiri Docker pre-flight verification."""

from __future__ import annotations

import importlib
import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def module():
    return importlib.import_module("_lib.container_preflight")


SAMPLE_PATCH = """diff --git a/sklearn/ensemble/_iforest.py b/sklearn/ensemble/_iforest.py
index 1111111..2222222 100644
--- a/sklearn/ensemble/_iforest.py
+++ b/sklearn/ensemble/_iforest.py
@@ -1,3 +1,4 @@
--- legacy flag comment inside hunk body that must not be parsed as a file path
+# fix
diff --git a/sklearn/ensemble/_obsolete.py b/sklearn/ensemble/_obsolete.py
deleted file mode 100644
index 4444444..0000000
--- a/sklearn/ensemble/_obsolete.py
+++ /dev/null
@@ -1,2 +0,0 @@
-old = 1
--- another deleted double-dash line inside hunk body
diff --git a/sklearn/ensemble/tests/test_new.py b/sklearn/ensemble/tests/test_new.py
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/sklearn/ensemble/tests/test_new.py
@@ -0,0 +1,2 @@
+def test_ok():
+    pass
diff --git a/sklearn/ensemble/_iforest.py b/sklearn/ensemble/_iforest.py
--- a/sklearn/ensemble/_iforest.py
+++ b/sklearn/ensemble/_iforest.py
"""


def _git(cwd: Path, *args: str) -> str:
    out = subprocess.run(
        ["git", *args],
        cwd=str(cwd),
        capture_output=True,
        text=True,
        check=True,
    )
    return out.stdout.strip()


def _init_repo(path: Path, content: str = "x = 1\n") -> str:
    path.mkdir(parents=True, exist_ok=True)
    _git(path, "init", "-q")
    _git(path, "config", "user.email", "study-user@example.invalid")
    _git(path, "config", "user.name", "Study Workspace")
    (path / "pkg.py").write_text(content, encoding="utf-8")
    _git(path, "add", "pkg.py")
    _git(path, "commit", "-q", "-m", "init")
    return _git(path, "rev-parse", "HEAD")


def test_patch_paths_ignore_hunk_lines_and_include_deleted_files():
    cp = module()
    assert cp.existing_paths_from_patch(SAMPLE_PATCH) == [
        "sklearn/ensemble/_iforest.py",
        "sklearn/ensemble/_obsolete.py",
    ]
    assert cp.existing_paths_from_patch("") == []
    assert cp.default_package_for_repo("scikit-learn/scikit-learn") == "sklearn"
    assert cp.default_package_for_repo("sphinx-doc/sphinx") == "sphinx"
    assert cp.default_package_for_repo("django/django") == "django"
    assert cp.swebench_image_name("scikit-learn__scikit-learn-25931") == (
        "swebench/sweb.eval.x86_64.scikit-learn_1776_scikit-learn-25931:latest"
    )


def test_input_validation_rejects_malformed_commits_packages_and_string_paths(tmp_path: Path):
    cp = module()
    with pytest.raises(cp.ContainerPreflightError, match="Invalid git commit SHA"):
        cp.preflight_task_image("img:latest", base_commit="abc1234; echo pwned")
    with pytest.raises(cp.ContainerPreflightError, match="Invalid Python package name"):
        cp.preflight_task_image("img:latest", import_package='sklearn"); import os; #')
    with pytest.raises(cp.ContainerPreflightError, match="sequence of path strings"):
        cp.preflight_task_image("img:latest", required_paths="sklearn/ensemble/_iforest.py")  # type: ignore[arg-type]
    with pytest.raises(cp.ContainerPreflightError, match="sequence of path strings"):
        cp.preflight_task_manifest(
            [{"instance_id": "django__django-13343", "required_paths": "django/urls/resolvers.py"}]
        )
    with pytest.raises(cp.ContainerPreflightError, match="Invalid git commit SHA"):
        cp.verify_workspace_git_checkout(tmp_path, expected_base_commit="not-a-hex-sha")


def test_verify_workspace_git_checkout_blocks_missing_git_and_parent_walk(tmp_path: Path):
    cp = module()
    parent_sha = _init_repo(tmp_path / "outer_omms_repo")

    # Truncated unpack inside a parent git checkout (Experiment 32 D2 scenario): no .git in work/.
    truncated_work = tmp_path / "outer_omms_repo" / "output" / "main" / "work"
    truncated_work.mkdir(parents=True)
    with pytest.raises(cp.ContainerPreflightError, match=r"missing \.git"):
        cp.verify_workspace_git_checkout(truncated_work, expected_base_commit=parent_sha)

    # Empty .git folder (corrupted repo) must also fail and never walk up to outer_omms_repo.
    (truncated_work / ".git").mkdir()
    with pytest.raises(cp.ContainerPreflightError, match="git rev-parse HEAD failed"):
        cp.verify_workspace_git_checkout(truncated_work, expected_base_commit=parent_sha)

    # Subprocess timeout wraps cleanly in ContainerPreflightError.
    def timeout_runner(argv, env, cwd, timeout):
        raise subprocess.TimeoutExpired(argv, timeout)

    with pytest.raises(cp.ContainerPreflightError, match="TimeoutExpired"):
        cp.verify_workspace_git_checkout(truncated_work, runner=timeout_runner)

    # Valid task checkout passes exact base_commit (both at HEAD and after a synthetic SWE-bench setup commit).
    valid_work = tmp_path / "outer_omms_repo" / "output" / "valid_work"
    task_sha = _init_repo(valid_work, content="task = 2\n")
    assert task_sha != parent_sha
    assert cp.verify_workspace_git_checkout(valid_work, expected_base_commit=task_sha.upper()) == task_sha
    _git(valid_work, "commit", "-q", "--allow-empty", "-m", "SWE-bench")
    swebench_head = _git(valid_work, "rev-parse", "HEAD")
    assert cp.verify_workspace_git_checkout(valid_work, expected_base_commit=task_sha) == swebench_head
    with pytest.raises(cp.ContainerPreflightError, match="HEAD mismatch"):
        cp.verify_workspace_git_checkout(valid_work, expected_base_commit="0" * 40)


def test_preflight_task_image_does_not_rmi_when_vm_stopped_and_catches_corrupted_testbed():
    cp = module()
    calls: list[tuple[list[str], dict[str, str]]] = []

    def vm_stopped_runner(argv, env, cwd, timeout):
        calls.append((list(argv), dict(env or {})))
        return subprocess.CompletedProcess(argv, 125, "", "Kiri VM is not running")

    # Even with repair_on_failure=True, a stopped Kiri VM must NOT run destructive `docker rmi -f`.
    with pytest.raises(cp.ContainerPreflightError, match="Kiri VM liveness failed"):
        cp.preflight_task_image(
            "swebench/sweb.eval.x86_64.django_1776_django-13343:latest",
            docker_host="unix:///tmp/fake-kiri.sock",
            repair_on_failure=True,
            runner=vm_stopped_runner,
        )
    assert len(calls) == 1
    assert calls[0][1]["DOCKER_HOST"] == "unix:///tmp/fake-kiri.sock"
    assert calls[0][0][-1] == "true"

    def truncated_image_runner(argv, env, cwd, timeout):
        if argv[-1] == "true":
            return subprocess.CompletedProcess(argv, 0, "", "")
        return subprocess.CompletedProcess(argv, 23, "MISSING_PATH:sklearn/ensemble/_iforest.py\n", "")

    with pytest.raises(cp.ContainerPreflightError, match="MISSING_PATH:sklearn/ensemble/_iforest.py"):
        cp.preflight_task_image(
            "swebench/sweb.eval.x86_64.scikit-learn_1776_scikit-learn-25931:latest",
            base_commit="e3d1f9ac39e4bf0f31430e779acc50fb05fe1b64",
            import_package="sklearn",
            gold_patch=SAMPLE_PATCH,
            runner=truncated_image_runner,
        )


def test_preflight_task_image_auto_repairs_via_rmi_and_repull_and_wraps_pull_timeout():
    cp = module()
    events: list[str] = []
    repaired = {"pulled": False}
    sha40 = "e3d1f9ac39e4bf0f31430e779acc50fb05fe1b64"

    def repair_runner(argv, env, cwd, timeout):
        cmd = list(argv)
        if cmd[1] == "rmi":
            events.append("rmi")
            return subprocess.CompletedProcess(cmd, 0, "untagged", "")
        if cmd[1] == "pull":
            events.append("pull")
            repaired["pulled"] = True
            return subprocess.CompletedProcess(cmd, 0, "pulled", "")
        if cmd[-1] == "true":
            events.append("vm_true")
            return subprocess.CompletedProcess(cmd, 0, "", "")
        events.append("probe")
        if not repaired["pulled"]:
            return subprocess.CompletedProcess(cmd, 21, "MISSING_GIT:/testbed/.git\n", "")
        assert "importlib.import_module(sys.argv[1])" in cmd[-1]
        assert "'sklearn'" in cmd[-1]
        assert "test -e '/testbed/sklearn/ensemble/_iforest.py'" in cmd[-1]
        return subprocess.CompletedProcess(cmd, 0, f"{sha40}\n", "")

    result = cp.preflight_task_image(
        "swebench/sweb.eval.x86_64.scikit-learn_1776_scikit-learn-25931:latest",
        base_commit=sha40,
        import_package="sklearn",
        gold_patch=SAMPLE_PATCH,
        repair_on_failure=True,
        runner=repair_runner,
    )
    assert result["ok"] is True
    assert result["repaired"] is True
    assert result["head_commit"] == sha40
    assert result["checked_paths"] == [
        "sklearn/ensemble/_iforest.py",
        "sklearn/ensemble/_obsolete.py",
    ]
    assert events == ["vm_true", "probe", "rmi", "pull", "vm_true", "probe"]

    def pull_timeout_runner(argv, env, cwd, timeout):
        cmd = list(argv)
        if cmd[-1] == "true":
            return subprocess.CompletedProcess(cmd, 0, "", "")
        if cmd[1] == "rmi":
            return subprocess.CompletedProcess(cmd, 0, "", "")
        if cmd[1] == "pull":
            raise subprocess.TimeoutExpired(cmd, timeout)
        return subprocess.CompletedProcess(cmd, 21, "MISSING_GIT:/testbed/.git\n", "")

    with pytest.raises(cp.ContainerPreflightError, match="docker pull .* failed: TimeoutExpired"):
        cp.preflight_task_image(
            "swebench/sweb.eval.x86_64.scikit-learn_1776_scikit-learn-25931:latest",
            repair_on_failure=True,
            runner=pull_timeout_runner,
        )


def test_preflight_task_manifest_deduplicates_nested_repositories():
    cp = module()
    seen_images: list[str] = []
    sha40 = "ece18207cbb64dd89014e279ac636a6c9829828e"

    def ok_runner(argv, env, cwd, timeout):
        if argv[-1] == "true":
            seen_images.append(argv[-2])
            return subprocess.CompletedProcess(argv, 0, "", "")
        return subprocess.CompletedProcess(argv, 0, f"{sha40}\n", "")

    manifest = {
        "repositories": {
            "django/django": {
                "main": [
                    {
                        "instance_id": "django__django-13343",
                        "repo": "django/django",
                        "base_commit": sha40,
                    },
                    {
                        "instance_id": "django__django-13343",
                        "repo": "django/django",
                        "base_commit": sha40,
                    },
                ],
                "pilot": [
                    {
                        "instance_id": "scikit-learn__scikit-learn-25931",
                        "repo": "scikit-learn/scikit-learn",
                        "base_commit": sha40,
                    }
                ],
            }
        }
    }
    res = cp.preflight_task_manifest(
        manifest,
        gold_patches={"scikit-learn__scikit-learn-25931": SAMPLE_PATCH},
        runner=ok_runner,
    )
    assert [r["instance_id"] for r in res] == [
        "django__django-13343",
        "scikit-learn__scikit-learn-25931",
    ]
    assert res[1]["import_package"] == "sklearn"
    assert res[1]["checked_paths"] == [
        "sklearn/ensemble/_iforest.py",
        "sklearn/ensemble/_obsolete.py",
    ]
    assert len(seen_images) == 2
