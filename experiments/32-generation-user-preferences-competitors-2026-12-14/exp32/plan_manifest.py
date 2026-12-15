"""Two-commit freeze gate verification (Section 13.2) and task manifest builder (Gate 3.5)."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import runlib

from exp32.paths import (
    DATASET,
    EXP29_DIR,
    HERE,
    HEX40_RE,
    KEEP_FIELDS,
    REPO_ROOT,
    ROWS_URL,
    TASKS_PATH,
    VOLATILE_GATE_KEYS,
    FreezeGateError,
    fail,
    now,
)
from exp32.host_utils import git, sha256_file


def canonical_plan_without_gate_keys(plan: dict) -> dict:
    """Copy of `plan` with volatile two-commit pointer fields set to None."""
    cleaned = json.loads(json.dumps(plan))
    for key in VOLATILE_GATE_KEYS:
        if key in cleaned:
            cleaned[key] = None
    return cleaned


def verify_pinned_sha256(plan: dict, exp_dir: Path = HERE, *, phase: str = "main") -> None:
    """Verify every pinned file SHA-256 listed in `plan['pinned_sha256']`.

    Also checks that `tasks.json` still carries a `tasks_sha256` equal to the canonical hash of
    its `repositories` block, so the inner and the raw pin cannot drift apart.
    """
    pins = plan.get("pinned_sha256") or {}
    for rel_file, expected in sorted(pins.items()):
        if not expected:
            if rel_file == "preferences-frozen.json" and phase in ("pilot", "smoke"):
                continue
            raise FreezeGateError(f"Unfilled SHA-256 pin for {rel_file} in plan.json")
        target = exp_dir / rel_file
        if not target.is_file():
            raise FreezeGateError(f"Missing pinned file {rel_file}")
        # Every pin is the raw file SHA-256, so `shasum -a 256 <file>` reproduces it. Keys may
        # point outside the experiment folder (`../spending.py`, Experiment 29 helpers).
        actual = sha256_file(target)
        if actual != expected:
            raise FreezeGateError(
                f"SHA-256 mismatch for {rel_file}: expected {expected}, got {actual}"
            )
        if rel_file == "tasks.json":
            manifest = json.loads(target.read_text(encoding="utf-8"))
            inner = manifest.get("tasks_sha256")
            if inner and inner != runlib.canonical_sha256(manifest["repositories"]):
                raise FreezeGateError("tasks.json tasks_sha256 does not match its repositories block")


def verify_two_commit_gate(
    plan: dict,
    *,
    exp_dir: Path = HERE,
    repo_root: Path = REPO_ROOT,
    phase: str = "main",
) -> None:
    """Enforce the Section 13.2 two-commit registration and amendment gate.

    Because no Git commit can contain its own SHA-1 inside `plan.json`, code and manifests
    freeze in commit C_0 (or A_0 for a results-blind amendment) with the pointer fields null,
    and an immediate pointer-only commit C_1 (or A_1) records `registered_commit` and
    `run_gate_commit = <SHA of C_0 or A_0>`.
    """
    reg_sha = plan.get("registered_commit")
    gate_sha = plan.get("run_gate_commit")
    if not isinstance(reg_sha, str) or not HEX40_RE.match(reg_sha):
        raise FreezeGateError(
            "plan.json `registered_commit` is unset or not a 40-character lowercase hex commit SHA."
        )
    if not isinstance(gate_sha, str) or not HEX40_RE.match(gate_sha):
        raise FreezeGateError(
            "plan.json `run_gate_commit` is unset or not a 40-character lowercase hex commit SHA."
        )

    for label, sha in (("registered_commit", reg_sha), ("run_gate_commit", gate_sha)):
        check = subprocess.run(
            ["git", "cat-file", "-e", f"{sha}^{{commit}}"],
            cwd=repo_root,
            capture_output=True,
            timeout=30,
        )
        if check.returncode != 0:
            raise FreezeGateError(f"{label} {sha} does not exist in git repository {repo_root}")

    if gate_sha != reg_sha:
        anc = subprocess.run(
            ["git", "merge-base", "--is-ancestor", reg_sha, gate_sha],
            cwd=repo_root,
            capture_output=True,
            timeout=30,
        )
        if anc.returncode != 0:
            raise FreezeGateError(
                f"run_gate_commit {gate_sha} is not a descendant of registered_commit {reg_sha}"
            )
        amendments = plan.get("amendments") or []
        if not amendments:
            raise FreezeGateError(
                "run_gate_commit differs from registered_commit without a numbered entry in plan.json `amendments`."
            )

    head_anc = subprocess.run(
        ["git", "merge-base", "--is-ancestor", gate_sha, "HEAD"],
        cwd=repo_root,
        capture_output=True,
        timeout=30,
    )
    if head_anc.returncode != 0:
        raise FreezeGateError(f"Current HEAD is not a descendant of run_gate_commit {gate_sha}")

    rel_exp = str(exp_dir.resolve().relative_to(repo_root.resolve()))
    dirty = git(["status", "--porcelain", "--", rel_exp], repo_root)
    if dirty is None or dirty.strip():
        raise FreezeGateError(
            f"Experiment directory {rel_exp} has uncommitted changes:\n{(dirty or '').strip()}"
        )

    diff_other = git(
        ["diff", gate_sha, "HEAD", "--", rel_exp, f":(exclude){rel_exp}/plan.json"],
        repo_root,
    )
    if diff_other is None or diff_other.strip():
        raise FreezeGateError(
            f"Files in {rel_exp} outside plan.json changed after run_gate_commit {gate_sha}."
        )

    gate_plan_raw = git(["show", f"{gate_sha}:{rel_exp}/plan.json"], repo_root)
    if gate_plan_raw is None:
        raise FreezeGateError(f"Could not read {rel_exp}/plan.json from run_gate_commit {gate_sha}")
    gate_plan = json.loads(gate_plan_raw)
    if canonical_plan_without_gate_keys(plan) != canonical_plan_without_gate_keys(gate_plan):
        raise FreezeGateError(
            "plan.json fields outside volatile registration pointer keys differ from run_gate_commit."
        )

    verify_pinned_sha256(plan, exp_dir=exp_dir, phase=phase)


def prior_experiment_instance_ids(experiments_root: Path = HERE.parent) -> set[str]:
    """Collect every SWE-bench `instance_id` used in Experiments 29 to 31 (main and pilot)."""
    used: set[str] = set()
    for prefix in ("29-*", "30-*", "31-*"):
        for folder in sorted(experiments_root.glob(prefix)):
            tpath = folder / "tasks.json"
            if not tpath.is_file():
                continue
            data = json.loads(tpath.read_text(encoding="utf-8"))
            for repo_block in (data.get("repositories") or {}).values():
                for split_name in ("main", "pilot"):
                    for row in repo_block.get(split_name) or []:
                        iid = row.get("instance_id")
                        if iid:
                            used.add(str(iid))
    return used


def build_exp32_manifest(
    all_rows: list[dict],
    plan: dict,
    *,
    excluded_ids: set[str],
    fetched_on: str,
) -> dict:
    """Build deterministic Experiment 32 `tasks.json` according to Owner Choice 2."""
    design = plan["design"]
    mode = (plan.get("owner_choices") or {}).get(
        "choice_2_task_set_mode", "fresh_draw_exclude_exp29_31"
    )
    if mode == "reuse_exp29":
        src = json.loads((EXP29_DIR / "tasks.json").read_text(encoding="utf-8"))
        repos = src["repositories"]
        return {
            "format": "persona-study-tasks/1",
            "mode": "reuse_exp29",
            "rule": src["rule"],
            "excluded_prior_count": 0,
            "dataset": DATASET,
            "split": "test",
            "fetched_on": fetched_on,
            "repositories": repos,
            "tasks_sha256": runlib.canonical_sha256(repos),
        }

    filtered = [
        r
        for r in all_rows
        if r["repo"] in design["repositories"] and r["instance_id"] not in excluded_ids
    ]
    base = runlib.build_manifest(filtered, design, DATASET, fetched_on)
    return {
        "format": base["format"],
        "mode": "fresh_draw_exclude_exp29_31",
        "rule": (
            base["rule"]
            + " Prior to window selection, exclude every instance_id present in Experiments 29 to 31."
        ),
        "excluded_prior_count": len(excluded_ids),
        "excluded_prior_instance_ids": sorted(excluded_ids),
        "dataset": base["dataset"],
        "split": base["split"],
        "fetched_on": base["fetched_on"],
        "repositories": base["repositories"],
        "tasks_sha256": base["tasks_sha256"],
    }


def cmd_manifest(plan: dict, *, overwrite: bool = False) -> int:
    """Fetch SWE-bench Verified metadata (no LLM calls, no Docker pulls) and write `tasks.json`."""
    if TASKS_PATH.exists() and not overwrite:
        return fail("tasks.json already exists. Pass --overwrite only before registration.")
    excluded = prior_experiment_instance_ids(HERE.parent)
    mode = (plan.get("owner_choices") or {}).get(
        "choice_2_task_set_mode", "fresh_draw_exclude_exp29_31"
    )
    rows = [] if mode == "reuse_exp29" else runlib.fetch_rows(ROWS_URL, KEEP_FIELDS)
    manifest = build_exp32_manifest(rows, plan, excluded_ids=excluded, fetched_on=now()[:10])
    runlib.write_atomic(TASKS_PATH, json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    print(f"tasks_sha256 {manifest['tasks_sha256']}")
    return 0
