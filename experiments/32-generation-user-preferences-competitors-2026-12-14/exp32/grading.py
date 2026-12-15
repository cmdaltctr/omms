"""Offline `--network none` SWE-bench container grading (`cmd_grade`)."""

from __future__ import annotations

import json
import subprocess
import tempfile
import uuid
from pathlib import Path

import runlib

from exp32.paths import (
    NAME_PREFIX,
    OUTPUT_DIR,
    ROWS_URL,
    TURN_TIMEOUT,
    docker_bin,
    fail,
)


def cmd_grade(plan: dict, *, phase: str = "main", out_dir: Path = OUTPUT_DIR) -> int:
    """Grade `predictions.jsonl` offline inside `--network none` SWE-bench containers -> `grades.json`."""
    if phase == "rehearsal":
        preds_path = out_dir / "rehearsal" / "predictions.jsonl"
        rows_path = out_dir / "rehearsal" / "rows.jsonl"
        grades_path = out_dir / "rehearsal" / "grades.json"
    else:
        preds_path = out_dir / "predictions.jsonl"
        rows_path = out_dir / "rows.jsonl"
        grades_path = out_dir / "grades.json"
    if not preds_path.is_file() or not rows_path.is_file():
        return fail(f"Missing {preds_path} or {rows_path}.")

    rows = [
        json.loads(ln)
        for ln in rows_path.read_text(encoding="utf-8").splitlines()
        if ln.strip() and json.loads(ln).get("phase") == phase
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
        json.loads(grades_path.read_text(encoding="utf-8")) if grades_path.is_file() else {}
    )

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

        with tempfile.TemporaryDirectory(prefix="exp32-grade-") as tmp_str:
            tmp = Path(tmp_str)
            (tmp / "model.patch").write_text(patch_text, encoding="utf-8")
            (tmp / "test.patch").write_text(meta["test_patch"], encoding="utf-8")
            script = runlib.build_eval_script(meta["repo"], meta["base_commit"], tfiles)
            (tmp / "eval.sh").write_text(script, encoding="utf-8")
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
                    stdin=subprocess.DEVNULL,
                    capture_output=True,
                    text=True,
                    timeout=TURN_TIMEOUT,
                )
                log_text = (proc.stdout or "") + "\n" + (proc.stderr or "")
            finally:
                subprocess.run([docker_bin(), "rm", "-f", cname], capture_output=True)

        resolved = (
            "___PATCH_APPLY_FAILED___" not in log_text
            and "___EVAL_STARTED___" in log_text
            and runlib.grade_eval_log(meta["repo"], log_text, f2p, p2p, bool(patch_text.strip()))
        )
        grades.setdefault(rid, {})[iid] = resolved
        runlib.write_atomic(grades_path, json.dumps(grades, indent=2) + "\n")

    # Hidden-outcome rule: print count of graded tasks only, never pass/fail rates.
    total_graded = sum(len(v) for v in grades.values())
    print(f"Graded {total_graded} task predictions into output/grades.json (outcomes hidden).")
    return 0
