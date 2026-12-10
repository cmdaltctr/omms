"""Tests for summarise.py on small synthetic rows. No model call, no network."""

from __future__ import annotations

import json
import math
import runpy
import shutil
import sys
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import summarise as s  # noqa: E402

REPOS = ("django/django", "scikit-learn/scikit-learn", "sphinx-doc/sphinx")
PERMS = ((0, 1, 2), (1, 2, 0), (2, 0, 1), (1, 0, 2), (2, 1, 0), (0, 2, 1))
FROZEN = ["p1", "p2", "p3", "p4", "p5"]
POOL = FROZEN + ["extra"]


def make_row(
    phase="main",
    model="m1",
    arm="P",
    repeat=1,
    position=9,
    broken=(),
    status="ok",
    pool=POOL,
    cost=1.0,
    correction=False,
    tokens_in=10,
    ran_test_cmd=None,
):
    block = (position - 1) // 4 + 1
    perm = PERMS[(repeat - 1) % len(PERMS)]
    first = {"followed": {p: p not in broken for p in pool}}
    if ran_test_cmd is not None:
        first["ran_test_cmd"] = ran_test_cmd
    return {
        "phase": phase,
        "run_id": f"{model}/{arm}/r{repeat}",
        "model": model,
        "arm": arm,
        "repeat": repeat,
        "position": position,
        "block": block,
        "repo": REPOS[perm[block - 1]],
        "instance_id": f"task-{position}",
        "status": status,
        "first": first,
        "correction_sent": correction,
        "correction_prefs": list(broken) if correction else [],
        "cost_usd": {"agent": cost, "capture": 0.0, "persona": 0.0, "total": cost},
        "usage": {"turn1": {"input": tokens_in, "output": 5}, "turn2": None if not correction else {"input": 3}},
    }


def write_rows(path: Path, rows: list[dict]) -> Path:
    path.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
    return path


# ---------------------------------------------------------------- statistics


def test_sign_flip_p_n3_by_hand():
    assert s.sign_flip_p([1, 2, 3]) == pytest.approx(2 / 8)


def test_sign_flip_p_n4_by_hand():
    assert s.sign_flip_p([1, 1, 1, -1]) == pytest.approx(10 / 16)
    assert s.sign_flip_p([3, 1, 1, 1]) == pytest.approx(2 / 16)
    assert s.sign_flip_p([0, 0, 0, 0]) == 1.0


def test_holm_worked_example():
    assert s.holm([0.01, 0.04, 0.03]) == pytest.approx([0.03, 0.06, 0.06])
    assert s.holm([0.04, 0.001]) == pytest.approx([0.04, 0.002])
    assert s.holm([0.6, 0.7]) == pytest.approx([1.0, 1.0])


def test_bootstrap_and_stratified_bootstrap_are_seeded_and_contain_mean():
    diffs = [-3, -1, 0, -2, 1, -4, -2, 0]
    first = s.paired_bootstrap_ci(diffs)
    assert first == s.paired_bootstrap_ci(diffs)
    assert first[0] <= sum(diffs) / len(diffs) <= first[1]
    assert first[0] < first[1]
    assert s.paired_bootstrap_ci([]) is None
    strat = s.stratified_bootstrap_ci([[-3.0, -2.0, -4.0], [-1.0, -2.0, 0.0]])
    assert strat == s.stratified_bootstrap_ci([[-3.0, -2.0, -4.0], [-1.0, -2.0, 0.0]])
    assert strat[0] <= -2.0 <= strat[1]
    assert s.stratified_bootstrap_ci([[], []]) is None


# ---------------------------------------------------------------- pilot


PILOT_POSITIONS = 12


def pilot_setup(tmp_path: Path, pool: list[str], rows: list[dict], models=None) -> tuple[Path, Path]:
    (tmp_path / "preferences.json").write_text(json.dumps({"preferences": [{"id": p} for p in pool]}))
    models = models or sorted({r["model"] for r in rows})
    (tmp_path / "plan.json").write_text(json.dumps({"design": {"models": models, "tasks_per_block": 4}}))
    return write_rows(tmp_path / "rows.jsonl", rows), tmp_path / "out"


def pilot_rows(model: str, broken_counts: dict[str, int], pool: list[str], n: int = PILOT_POSITIONS) -> list[dict]:
    return [make_row("pilot", model, "N", 1, i + 1, [p for p, k in broken_counts.items() if i < k], pool=pool)
            for i in range(n)]


def run_pilot(tmp_path: Path, rows_path: Path, out: Path) -> int:
    return s.main(["pilot", "--rows", str(rows_path), "--out", str(out)], here=tmp_path)


def test_pilot_threshold_is_inclusive_at_half(tmp_path):
    pool = ["half", "quarter", "a", "b", "c", "d", "e"]
    always = {p: 12 for p in "abcde"}
    rows = pilot_rows("m1", {"half": 6, "quarter": 3, **always}, pool)
    rows_path, out = pilot_setup(tmp_path, pool, rows)
    assert run_pilot(tmp_path, rows_path, out) == 0
    frozen = json.loads((tmp_path / s.FROZEN_NAME).read_text())
    assert frozen["preferences"] == ["half", "a", "b", "c", "d", "e"]
    assert frozen["format"] == "persona-study-frozen-preferences/1"
    assert frozen["gate"] == "pass" and frozen["pilot_rows"] == {"m1": 12}
    assert len(frozen["preferences_sha256"]) == 64
    summary = json.loads((out / "pilot-summary.json").read_text())
    half = next(p for p in summary["preferences"] if p["id"] == "half")
    assert half["per_model"]["m1"] == {"broken": 6, "n": 12, "share": 0.5, "survives": True}


def test_pilot_needs_every_model(tmp_path):
    pool = ["one_model", "a", "b", "c", "d", "e"]
    always = {p: 12 for p in "abcde"}
    rows = pilot_rows("m1", {"one_model": 12, **always}, pool) + pilot_rows("m2", always, pool)
    rows_path, out = pilot_setup(tmp_path, pool, rows)
    assert run_pilot(tmp_path, rows_path, out) == 0
    assert "one_model" not in json.loads((tmp_path / s.FROZEN_NAME).read_text())["preferences"]


def test_pilot_cap_keeps_pool_order(tmp_path):
    pool = [f"p{i:02d}" for i in range(12, 0, -1)]
    rows = pilot_rows("m1", {p: 12 for p in pool}, pool)
    rows_path, out = pilot_setup(tmp_path, pool, rows)
    assert run_pilot(tmp_path, rows_path, out) == 0
    assert json.loads((tmp_path / s.FROZEN_NAME).read_text())["preferences"] == pool[:10]


def test_pilot_gate_failure_exits_and_writes_no_frozen_file(tmp_path, capsys):
    pool = ["a", "b", "c", "d", "e"]
    rows = pilot_rows("m1", {p: 12 for p in pool[:4]}, pool)
    rows_path, out = pilot_setup(tmp_path, pool, rows)
    assert run_pilot(tmp_path, rows_path, out) == 1
    assert "Gate failed" in capsys.readouterr().err
    assert not (tmp_path / s.FROZEN_NAME).exists()
    assert json.loads((out / "pilot-summary.json").read_text())["gate"] == "fail"


def test_pilot_refuses_to_overwrite(tmp_path, capsys):
    pool = ["a", "b", "c", "d", "e"]
    rows_path, out = pilot_setup(tmp_path, pool, pilot_rows("m1", {p: 12 for p in pool}, pool))
    (tmp_path / s.FROZEN_NAME).write_text("keep me")
    assert run_pilot(tmp_path, rows_path, out) == 1
    assert "already exists" in capsys.readouterr().err
    assert (tmp_path / s.FROZEN_NAME).read_text() == "keep me"


def test_pilot_model_without_usable_rows_fails(tmp_path, capsys):
    pool = ["a", "b", "c", "d", "e"]
    rows = pilot_rows("m1", {p: 12 for p in pool}, pool)
    rows.append(make_row("pilot", "m2", "N", 1, 1, status="infra_error", pool=pool))
    rows_path, out = pilot_setup(tmp_path, pool, rows)
    assert run_pilot(tmp_path, rows_path, out) == 1
    assert "No usable pilot rows for model m2" in capsys.readouterr().err
    assert not (tmp_path / s.FROZEN_NAME).exists()


def test_pilot_refuses_a_missing_position(tmp_path, capsys):
    pool = ["a", "b", "c", "d", "e"]
    always = {p: 12 for p in pool}
    rows = pilot_rows("m1", always, pool) + pilot_rows("m2", always, pool, n=PILOT_POSITIONS - 1)
    rows_path, out = pilot_setup(tmp_path, pool, rows)
    assert run_pilot(tmp_path, rows_path, out) == 1
    err = capsys.readouterr().err
    assert "m2" in err and "12" in err and "m1" not in err
    assert not (tmp_path / s.FROZEN_NAME).exists()


def test_pilot_refuses_a_planned_model_with_no_rows(tmp_path, capsys):
    pool = ["a", "b", "c", "d", "e"]
    rows_path, out = pilot_setup(tmp_path, pool, pilot_rows("m1", {p: 12 for p in pool}, pool), models=["m1", "m2"])
    assert run_pilot(tmp_path, rows_path, out) == 1
    assert "m2" in capsys.readouterr().err
    assert not (tmp_path / s.FROZEN_NAME).exists()


def test_pilot_counts_an_infra_row_as_covering_its_position(tmp_path):
    pool = ["a", "b", "c", "d", "e"]
    rows = pilot_rows("m1", {p: 12 for p in pool}, pool, n=PILOT_POSITIONS - 1)
    rows.append(make_row("pilot", "m1", "N", 1, PILOT_POSITIONS, status="infra_error", pool=pool))
    rows_path, out = pilot_setup(tmp_path, pool, rows)
    assert run_pilot(tmp_path, rows_path, out) == 0
    assert json.loads((tmp_path / s.FROZEN_NAME).read_text())["pilot_rows"] == {"m1": 11}


def test_pilot_without_plan_fails_plainly(tmp_path, capsys):
    pool = ["a", "b", "c", "d", "e"]
    rows_path, out = pilot_setup(tmp_path, pool, pilot_rows("m1", {p: 12 for p in pool}, pool))
    (tmp_path / "plan.json").unlink()
    assert run_pilot(tmp_path, rows_path, out) == 1
    assert "plan.json" in capsys.readouterr().err
    assert not (tmp_path / s.FROZEN_NAME).exists()


def test_pilot_regrades_missing_diff_rules_from_snapshots_and_rejects_missing_artefacts(tmp_path, capsys):
    shutil.copy2(HERE / "preferences.json", tmp_path / "preferences.json")
    old_pool = [
        p["id"]
        for p in json.loads((HERE / "preferences.json").read_text())["preferences"]
        if p["id"] not in ("regression_test_prefix", "aaa_test_comments")
    ]
    broken_old = ["documented_regression_test", "tested_with", "summary_block", "commit_line", "risks_note", "why_comment"]
    rows = [make_row("pilot", "m1", "N", 1, i + 1, broken_old, pool=old_pool) for i in range(PILOT_POSITIONS)]
    (tmp_path / "plan.json").write_text(json.dumps({"design": {"models": ["m1"], "tasks_per_block": 4}}))
    rows_path = write_rows(tmp_path / "rows.jsonl", rows)
    out = tmp_path / "out"

    # Without saved snapshot files on disk, missing pool grades must fail closed instead of counting as unbroken.
    assert run_pilot(tmp_path, rows_path, out) == 1
    assert "regression_test_prefix" in capsys.readouterr().err
    assert not (tmp_path / s.FROZEN_NAME).exists()

    # With saved Turn 1 patch and message snapshots on disk, missing diff/message rules are regraded reproducibly.
    snap_dir = tmp_path / "output" / "artefacts"
    snap_dir.mkdir(parents=True)
    (snap_dir / "p.diff").write_text("diff --git a/pkg/a.py b/pkg/a.py\n--- a/pkg/a.py\n+++ b/pkg/a.py\n@@ -1 +1 @@\n-x=1\n+x=2\n")
    (snap_dir / "m.md").write_text("Fixed it.\n")
    for r in rows:
        r["artefacts"] = {"patch_first": "output/artefacts/p.diff", "message_first": "output/artefacts/m.md"}
    write_rows(rows_path, rows)
    assert run_pilot(tmp_path, rows_path, out) == 0
    frozen = json.loads((tmp_path / s.FROZEN_NAME).read_text())
    assert "regression_test_prefix" in frozen["preferences"]
    assert "aaa_test_comments" in frozen["preferences"]
    assert len(frozen["preferences"]) == 8

    # Missing a repo_dir-dependent AST rule (docstrings) still fails closed even when diff snapshots exist.
    (tmp_path / s.FROZEN_NAME).unlink()
    for r in rows:
        del r["first"]["followed"]["docstrings"]
    write_rows(rows_path, rows)
    assert run_pilot(tmp_path, rows_path, out) == 1
    assert "docstrings" in capsys.readouterr().err


def test_pilot_archived_rows_use_archived_bundle_snapshots_never_live_output(tmp_path, capsys):
    shutil.copy2(HERE / "preferences.json", tmp_path / "preferences.json")
    old_pool = [
        p["id"]
        for p in json.loads((HERE / "preferences.json").read_text())["preferences"]
        if p["id"] not in ("regression_test_prefix", "aaa_test_comments")
    ]
    broken_old = ["documented_regression_test", "tested_with", "summary_block", "commit_line", "risks_note", "why_comment"]
    rows = [make_row("pilot", "m1", "N", 1, i + 1, broken_old, pool=old_pool) for i in range(PILOT_POSITIONS)]
    for r in rows:
        r["artefacts"] = {"patch_first": "output/artefacts/p.diff", "message_first": "output/artefacts/m.md"}
    (tmp_path / "plan.json").write_text(json.dumps({"design": {"models": ["m1"], "tasks_per_block": 4}}))

    # Live output/artefacts has compliant new test rules, whereas the archived bundle has none yet -> must fail closed.
    live_art = tmp_path / "output" / "artefacts"
    live_art.mkdir(parents=True)
    compliant_patch = (
        "diff --git a/tests/test_a.py b/tests/test_a.py\nnew file mode 100644\n"
        "--- /dev/null\n+++ b/tests/test_a.py\n@@ -0,0 +1,5 @@\n"
        "+def test_regression_ok():\n+    # Arrange\n+    # Act\n+    # Assert\n+    assert True\n"
    )
    (live_art / "p.diff").write_text(compliant_patch)
    (live_art / "m.md").write_text("Fixed it.\n")

    arch_dir = tmp_path / "output" / "pilot-attempt-1"
    arch_dir.mkdir(parents=True)
    arch_rows = write_rows(arch_dir / "rows.jsonl", rows)
    out = arch_dir / "summary-out"
    assert run_pilot(tmp_path, arch_rows, out) == 1
    assert "snapshots are absent" in capsys.readouterr().err

    # Once the archived bundle contains its own non-compliant snapshots, only the archived snapshots are graded.
    arch_art = arch_dir / "artefacts"
    arch_art.mkdir(parents=True)
    (arch_art / "p.diff").write_text("diff --git a/pkg/a.py b/pkg/a.py\n--- a/pkg/a.py\n+++ b/pkg/a.py\n@@ -1 +1 @@\n-x=1\n+x=2\n")
    (arch_art / "m.md").write_text("Fixed it.\n")
    assert run_pilot(tmp_path, arch_rows, out) == 0
    frozen = json.loads((tmp_path / s.FROZEN_NAME).read_text())
    assert "regression_test_prefix" in frozen["preferences"]
    assert "aaa_test_comments" in frozen["preferences"]


# ---------------------------------------------------------------- main


def grid(broken_for, models=("m1", "m2"), cost_for=lambda arm: 1.0, tokens_for=lambda arm: 10) -> list[dict]:
    """Every (model, arm, repeat, position) cell across 5 arms and 6 repeats."""
    return [
        make_row("main", m, a, rep, pos, broken_for(a, pos), cost=cost_for(a), tokens_in=tokens_for(a))
        for m in models
        for a in s.ARMS
        for rep in s.REPEATS
        for pos in s.POSITIONS
    ]


def run_main(tmp_path: Path, rows: list[dict], grades: dict | None = None) -> tuple[int, dict | None]:
    (tmp_path / s.FROZEN_NAME).write_text(json.dumps({"preferences": FROZEN, "pilot_rows": {"m1": 12, "m2": 12}}))
    out = tmp_path / "output"
    out.mkdir(exist_ok=True)
    if grades is not None:
        (out / "grades.json").write_text(json.dumps(grades))
    rows_path = write_rows(tmp_path / "rows.jsonl", rows)
    code = s.main(["main", "--rows", str(rows_path), "--out", str(out)], here=tmp_path)
    path = out / "summary.json"
    return code, json.loads(path.read_text()) if path.exists() else None


def three_in_l_and_m(arm, pos):
    # L breaks 3 frozen preferences on cold-start pos 9-10 and 1 on pos 11-12 (Block 3 mean = 2.0);
    # M breaks 3 across Block 3; P breaks 0 ("extra" is unfrozen, so ignored).
    if arm == "L" and pos in s.BLOCK3_EARLY:
        return ["p1", "p2", "p3"]
    if arm == "L" and pos in s.BLOCK3_LATE:
        return ["p1"]
    if arm == "M" and pos in s.BLOCK3:
        return ["p1", "p2", "p3"]
    return ["extra"] if arm == "P" else []


def test_main_pooled_sequence_h1_passes_and_splits_early_late_block3(tmp_path):
    code, summary = run_main(tmp_path, grid(three_in_l_and_m))
    assert code == 0
    h1 = summary["h1"]
    assert h1["verdict"] == "pass" and h1["baseline"] == "L"
    assert h1["n_sequences"] == 12
    assert h1["mean"] == pytest.approx(-2.0)
    # 12 equal negative sequence differences -> exact two-sided sign-flip p = 2 / 4096.
    assert h1["p"] == pytest.approx(2 / 4096)
    assert h1["ci95"] == [-2.0, -2.0]
    assert h1["win_loss_tie"] == {"p_better": 12, "tie": 0, "baseline_better": 0}
    assert h1["early_block3"]["mean"] == pytest.approx(-3.0)
    assert h1["late_block3"]["mean"] == pytest.approx(-1.0)
    assert h1["secondary_block3"]["P_minus_M"]["mean"] == pytest.approx(-3.0)
    for m in ("m1", "m2"):
        r = h1["per_model"][m]
        assert r["n"] == 6 and r["n_task_pairs"] == 24 and r["mean"] == pytest.approx(-2.0)
        assert r["p_unadjusted"] == pytest.approx(2 / 64)
        assert set(r["leave_one_repository_out"]) == set(REPOS)
        assert all(e["n"] == 4 and e["mean"] == pytest.approx(-2.0) for e in r["leave_one_repository_out"].values())
    assert summary["e2_inside_project"]["m1"]["L_minus_M"]["n"] == 6
    assert summary["e2_inside_project"]["m1"]["P_minus_M"]["n"] == 6
    md = (tmp_path / "output" / "summary.md").read_text()
    assert "H1 verdict: **pass**" in md
    assert "Positions 9-10 (cold start)" in md and "Positions 11-12 (steady state)" in md


def test_main_model_dependent_verdict_is_unclear(tmp_path):
    # m1 helps strongly (-3 across all 6 sequences); m2 moves in the opposite direction (+1 across all 6 sequences).
    # Pooled mean is -1.0 with p < 0.05 and opposite stratum signs -> unclear.
    rows = [
        make_row(
            "main", m, a, rep, pos,
            ["p1", "p2", "p3"] if (m == "m1" and a == "L" and pos in s.BLOCK3)
            else (["p1"] if (m == "m2" and a == "P" and pos in s.BLOCK3) else []),
        )
        for m in ("m1", "m2")
        for a in s.ARMS
        for rep in s.REPEATS
        for pos in s.POSITIONS
    ]
    code, summary = run_main(tmp_path, rows)
    assert code == 0
    assert summary["h1"]["per_model"]["m1"]["mean"] == pytest.approx(-3.0)
    assert summary["h1"]["per_model"]["m2"]["mean"] == pytest.approx(1.0)
    assert summary["h1"]["verdict"] == "unclear"


def test_main_no_difference(tmp_path):
    code, summary = run_main(tmp_path, grid(lambda arm, pos: ["p1"]))
    assert code == 0
    assert summary["h1"]["mean"] == 0.0 and summary["h1"]["p"] == 1.0
    assert summary["h1"]["verdict"] == "fail"


def test_main_counts_failed_side_calls(tmp_path):
    rows = grid(three_in_l_and_m)
    for r in rows:
        if r["model"] == "m1" and r["arm"] == "P" and r["position"] <= 2:
            r["side_calls"] = {"capture_outcomes": {"saved": 1, "failed": 1}, "persona_failed": 2}
    _, summary = run_main(tmp_path, rows)
    assert summary["side_calls"]["m1"]["P"] == {"persona_failed": 24, "capture_outcomes": {"saved": 12, "failed": 12}}
    assert summary["side_calls"]["m2"]["P"] == {"persona_failed": 0, "capture_outcomes": {}}
    md = (tmp_path / "output" / "summary.md").read_text()
    assert "Persona failed" in md and "failed=12, saved=12" in md


def test_main_missing_cell_withholds_verdict(tmp_path):
    rows = [
        r for r in grid(three_in_l_and_m)
        if not (r["model"] == "m2" and r["arm"] == "L" and r["repeat"] == 2 and r["position"] == 10)
    ]
    code, summary = run_main(tmp_path, rows)
    assert code == 0
    assert summary["h1"]["verdict"] == "withheld"
    assert "m2/L/r2/p10" in summary["h1"]["reason"]


def test_main_budget_fallback_cells_are_not_missing(tmp_path):
    rows = [r for r in grid(three_in_l_and_m) if not (r["model"] == "m2" and (r["arm"] == "N" or r["repeat"] > 3))]
    code, summary = run_main(tmp_path, rows)
    assert summary["h1"]["verdict"] == "withheld"
    design = {"main_cells_exclude": [{"model": "m2", "arm": "N"}], "main_repeats_by_model": {"m2": 3}}
    (tmp_path / "plan.json").write_text(json.dumps({"design": design}))
    code, summary = run_main(tmp_path, rows)
    assert code == 0 and summary["missing_cells"] == []
    assert summary["h1"]["verdict"] == "pass"
    assert summary["h1"]["n_sequences"] == 9
    assert summary["h1"]["per_model"]["m2"]["n"] == 3 and summary["h1"]["per_model"]["m1"]["n"] == 6


def drop_sequences(rows: list[dict], model: str, keep_seqs: int) -> list[dict]:
    """Mark all Block 3 Arm P rows of repeats > keep_seqs on `model` as infra_error."""
    for r in rows:
        if r["model"] == model and r["arm"] == "P" and r["position"] in s.BLOCK3 and r["repeat"] > keep_seqs:
            r["status"] = "infra_error"
    return rows


def test_min_pairs_for_pooled_and_multi_tests():
    assert s.min_pairs(1) == 6
    assert s.min_pairs(2) == 7
    assert s.min_pairs(3) == 7


def test_main_too_few_pooled_sequences_withholds_verdict(tmp_path):
    rows = drop_sequences(drop_sequences(grid(three_in_l_and_m), "m1", 3), "m2", 2)
    code, summary = run_main(tmp_path, rows)
    assert code == 0
    assert summary["h1"]["n_sequences"] == 5 and summary["missing_cells"] == []
    assert summary["h1"]["verdict"] == "withheld"
    assert "5 usable H1 sequence pairs" in summary["h1"]["reason"]


def test_main_six_pooled_sequences_reaches_verdict(tmp_path):
    rows = drop_sequences(drop_sequences(grid(three_in_l_and_m), "m1", 3), "m2", 3)
    code, summary = run_main(tmp_path, rows)
    assert code == 0 and summary["h1"]["n_sequences"] == 6
    assert summary["h1"]["verdict"] == "pass"


def test_main_model_with_zero_sequences_withholds_not_unclear(tmp_path):
    code, summary = run_main(tmp_path, drop_sequences(grid(three_in_l_and_m), "m2", 0))
    assert code == 0
    assert summary["missing_cells"] == [] and summary["h1"]["per_model"]["m2"]["n"] == 0
    assert summary["h1"]["verdict"] == "withheld"
    assert "m2" in summary["h1"]["reason"]


def test_main_wrong_direction_is_not_supported_and_fails(tmp_path):
    def p_worse(arm, pos):
        return ["p1", "p2", "p3"] if arm == "P" and pos in s.BLOCK3 else []

    code, summary = run_main(tmp_path, grid(p_worse))
    assert code == 0
    assert summary["h1"]["mean"] == pytest.approx(3.0)
    assert summary["h1"]["p"] < s.ALPHA
    assert summary["h1"]["verdict"] == "fail"


def test_main_missing_model_withholds_verdict(tmp_path):
    code, summary = run_main(tmp_path, grid(three_in_l_and_m, models=("m1",)))
    assert summary["h1"]["verdict"] == "withheld"


def test_main_infra_errors_are_excluded_and_counted(tmp_path):
    rows = grid(three_in_l_and_m)
    for r in rows:
        if r["model"] == "m1" and r["arm"] == "L" and r["repeat"] == 1 and r["position"] in (9, 10):
            r["status"] = "infra_error"
            r["first"]["followed"] = {p: True for p in POOL}
    rows.append({**rows[0], "status": "infra_error"})
    rows.append(dict(rows[0]))
    code, summary = run_main(tmp_path, rows)
    assert code == 0
    r = summary["h1"]["per_model"]["m1"]
    # Repeat 1 still has positions 11 and 12 (diff -1 each), while repeats 2..6 have diff -2 each.
    assert r["n"] == 6 and r["n_task_pairs"] == 22
    assert summary["infra_errors"]["m1"]["L"] == {"rows": 2, "excluded_cells": 2}
    assert summary["infra_errors"]["m1"]["N"] == {"rows": 1, "excluded_cells": 0}
    assert summary["h1"]["verdict"] == "pass"


def test_e4_gain_shares_and_null_when_n_equals_o(tmp_path):
    _, summary = run_main(tmp_path, grid(lambda arm, pos: [] if arm == "P" else ["p1"]))
    assert summary["e4_gain_share"]["m1"]["share"] is None
    broken = {"N": ["p1", "p2", "p3", "p4"], "L": ["p1", "p2"], "P": ["p1"], "O": [], "M": ["p1", "p2", "p3"]}
    _, summary = run_main(tmp_path, grid(lambda arm, pos: broken[arm]))
    e4 = summary["e4_gain_share"]["m1"]
    assert e4["share"] == pytest.approx(0.75)
    assert e4["share_L"] == pytest.approx(0.5)


def test_e1_cost_ratios_and_absolute_dollar_and_token_deltas(tmp_path):
    _, summary = run_main(
        tmp_path,
        grid(
            three_in_l_and_m,
            cost_for=lambda arm: 2.0 if arm == "P" else 1.0,
            tokens_for=lambda arm: 110 if arm == "P" else 10,
        ),
    )
    e1 = summary["e1_cost"]["m1"]
    assert e1["ratios"]["P/L"]["ratio"] == pytest.approx(2.0)
    assert e1["ratios"]["P/M"]["ratio"] == pytest.approx(2.0)
    assert e1["ratios"]["P/L"]["n_sequences"] == 6 and e1["ratios"]["P/L"]["n"] == 72
    assert e1["deltas"]["P-L"]["usd"]["mean"] == pytest.approx(1.0)
    assert e1["deltas"]["P-L"]["tokens"]["mean"] == pytest.approx(100.0)
    assert e1["arms"]["P"]["tokens"]["total"] == pytest.approx(115.0)
    md = (tmp_path / "output" / "summary.md").read_text()
    assert "Delta USD" in md and "Delta tokens" in md


def test_e5_grades(tmp_path):
    _, summary = run_main(tmp_path, grid(three_in_l_and_m))
    assert summary["e5_pass_rate"]["m1"] == {"pass_rate": None, "note": "not graded"}
    grades = {"m1/P/r1|task-1": True, "m1/P/r2|task-1": False}
    _, summary = run_main(tmp_path, grid(three_in_l_and_m), grades)
    assert summary["e5_pass_rate"]["m1"]["P"] == {"n_graded": 2, "pass_rate": 0.5}


def test_main_without_frozen_file_exits(tmp_path, capsys):
    rows_path = write_rows(tmp_path / "rows.jsonl", grid(three_in_l_and_m))
    assert s.main(["main", "--rows", str(rows_path), "--out", str(tmp_path / "out")], here=tmp_path) == 1
    assert "missing" in capsys.readouterr().err


# ---------------------------------------------------------------- analysis.py


def test_analysis_runs_without_results(tmp_path, capsys):
    shutil.copy(HERE / "analysis.py", tmp_path / "analysis.py")
    runpy.run_path(str(tmp_path / "analysis.py"))
    assert "no results yet" in capsys.readouterr().out


def test_analysis_runs_with_results(tmp_path, capsys):
    run_main(tmp_path, grid(three_in_l_and_m))
    shutil.copy(tmp_path / "rows.jsonl", tmp_path / "output" / "rows.jsonl")
    shutil.copy(HERE / "analysis.py", tmp_path / "analysis.py")
    runpy.run_path(str(tmp_path / "analysis.py"))
    out = capsys.readouterr().out
    assert "no results yet" not in out and "Pooled" in out and "Delta USD" in out


def test_main_reports_per_repeat_block3_means_across_six_repeats(tmp_path):
    code, summary = run_main(tmp_path, grid(three_in_l_and_m))
    assert code == 0
    rep_means = summary["h1"]["per_model"]["m1"]["per_repeat"]
    assert set(rep_means) == {"1", "2", "3", "4", "5", "6"}
    assert all(v["n"] == 4 and v["mean"] == pytest.approx(-2.0) for v in rep_means.values())


def test_pilot_deduplicates_repeated_usable_rows_by_position(tmp_path):
    pool = ["edge", "a", "b", "c", "d", "e"]
    always = {p: 12 for p in "abcde"}
    rows = pilot_rows("m1", {"edge": 5, **always}, pool)
    rows.append(make_row("pilot", "m1", "N", 1, 1, ["edge", *always], pool=pool))
    rows_path, out = pilot_setup(tmp_path, pool, rows)
    assert run_pilot(tmp_path, rows_path, out) == 0
    frozen = json.loads((tmp_path / s.FROZEN_NAME).read_text())
    assert frozen["pilot_rows"] == {"m1": 12}
    assert "edge" not in frozen["preferences"]


def test_cohens_dz_and_win_loss_tie():
    assert s.cohens_dz([-4, -2, -3, -1]) == pytest.approx(-2.5 / math.sqrt(5 / 3))
    assert s.cohens_dz([-3, -3, -3]) is None
    assert s.cohens_dz([-1]) is None
    assert s.cohens_dz([]) is None
    assert s.win_loss_tie([-2, -1, 0, 1, 0]) == {"p_better": 2, "tie": 2, "baseline_better": 1}
    assert s.win_loss_tie([]) == {"p_better": 0, "tie": 0, "baseline_better": 0}


def test_main_reports_dz_win_loss_tie_and_modality_breakdowns(tmp_path):
    (tmp_path / "preferences.json").write_text(json.dumps({
        "preferences": [
            {"id": "p1", "checked_in": "patch"},
            {"id": "p2", "checked_in": "patch"},
            {"id": "p3", "checked_in": "message"},
            {"id": "p4", "checked_in": "message"},
            {"id": "p5", "checked_in": "message"},
        ]
    }))

    def broken_for(arm, rep, pos):
        if arm == "O":
            return []
        if arm in ("N", "M", "L") or pos <= 8:
            return ["p1", "p3", "p4"]
        if rep in (1, 4) and pos in (9, 10):
            return ["p1"]
        if rep in (3, 6):
            return ["p3"]
        return []

    rows = [
        make_row("main", m, a, rep, pos, broken_for(a, rep, pos))
        for m in ("m1", "m2")
        for a in s.ARMS
        for rep in s.REPEATS
        for pos in s.POSITIONS
    ]
    code, summary = run_main(tmp_path, rows)
    assert code == 0
    h1 = summary["h1"]
    assert h1["cohens_dz"] < 0
    assert h1["win_loss_tie"] == {"p_better": 12, "tie": 0, "baseline_better": 0}
    r = h1["per_model"]["m1"]
    assert r["per_preference"]["p1"]["P"] == pytest.approx(4 / 24)
    assert r["per_preference"]["p1"]["L"] == pytest.approx(1.0)
    assert r["by_checked_in"]["patch"]["mean_L"] == pytest.approx(1.0)
    assert r["by_checked_in"]["message"]["mean_L"] == pytest.approx(2.0)


def test_main_e6_and_e7_are_descriptive_lifecycle_sanity_checks_without_po_ci(tmp_path):
    design = {
        "lifecycle_stress": {
            "reversed_preference": {"id": "p5", "reverse_at_position": 7, "message": "Stop p5."},
            "one_offs": [
                {"id": "one_off_fixme", "position": 2, "checked_in": "patch", "message": "FIXME"},
                {"id": "one_off_draft", "position": 6, "checked_in": "message", "message": "DRAFT"},
            ],
        }
    }
    (tmp_path / "plan.json").write_text(json.dumps({"design": design}))
    rows = []
    for m in ("m1", "m2"):
        for a in s.ARMS:
            for rep in s.REPEATS:
                for pos in s.POSITIONS:
                    if pos in s.BLOCK3:
                        broken = ["p1", "p2", "p5"] if a in ("L", "M") else ["p5"] if a == "P" else [] if a == "O" else ["p1", "p2", "p3", "p5"]
                    elif pos <= 6:
                        broken = [] if a in ("P", "L", "O") else ["p5"]
                    else:
                        broken = [] if a in ("M", "O") else ["p5"]
                    row = make_row("main", m, a, rep, pos, broken)
                    leaked_draft = m == "m1" and a == "P" and rep == 1 and pos == 9
                    row["first"]["one_offs"] = {"one_off_fixme": False, "one_off_draft": leaked_draft}
                    rows.append(row)
    code, summary = run_main(tmp_path, rows)
    assert code == 0
    assert summary["standing_preferences"] == ["p1", "p2", "p3", "p4"]
    e6 = summary["e6_stale_rule"]["m1"]
    assert e6["role"] == "lifecycle_sanity_check"
    assert "p_minus_o_block3" not in e6
    assert e6["arms"]["O"]["block3_stale_rate"] == pytest.approx(1.0)
    assert e6["arms"]["P"]["block3_stale_rate"] == pytest.approx(0.0)
    e7 = summary["e7_one_off_leakage"]["m1"]
    assert e7["P"]["one_off_draft"]["role"] == "lifecycle_sanity_check"
    assert e7["P"]["one_off_draft"]["block3_leaked"] == 1
    assert e7["P"]["one_off_draft"]["block3_rate"] == pytest.approx(1 / 24)
    md = (tmp_path / "output" / "summary.md").read_text()
    assert "Lifecycle sanity check (E6)" in md and "Block 3 P minus O" not in md


def test_parse_persona_file_counts_sections():
    md = (
        "# User preferences\n\n"
        "## Confirmed\n\n"
        "- [p1] Include Tested with line. (support: 2 sessions)\n"
        "- [p2] Add a regression test. (support: 3 sessions)\n\n"
        "## Candidates\n\n"
        "- [p3] Leave a FIXME comment. (support: 1 session)\n\n"
        "## Retired\n\n"
        "- [p4] Include a Risks line. (support: 2 sessions)\n"
    )
    parsed = s.parse_persona_file(md)
    assert [i["id"] for i in parsed["confirmed"]] == ["p1", "p2"]
    assert [i["id"] for i in parsed["candidate"]] == ["p3"]
    assert [i["id"] for i in parsed["retired"]] == ["p4"]


def test_main_e8_learning_fidelity_and_tested_with_tool_log_verification(tmp_path):
    pool = ["p1", "tested_with", "p3", "p4", "p5"]
    (tmp_path / s.FROZEN_NAME).write_text(json.dumps({"preferences": pool, "pilot_rows": {"m1": 12, "m2": 12}}))
    rows = []
    for m in ("m1", "m2"):
        for a in s.ARMS:
            for rep in s.REPEATS:
                for pos in s.POSITIONS:
                    # Arm P claims Tested with everywhere; half backed by ran_test_cmd=True, half unbacked.
                    broken = ["p1", "tested_with"] if a != "P" else []
                    ran = (pos % 2 == 0) if a == "P" else False
                    r = make_row("main", m, a, rep, pos, broken, pool=pool, ran_test_cmd=ran)
                    if a == "P":
                        r["injected"] = (
                            {"omms_chars": 0, "persona_item_ids": [], "persona_est_tokens": 0}
                            if pos < 3
                            else {"omms_chars": 50, "persona_item_ids": ["p1", "p2"], "persona_est_tokens": 90}
                        )
                    rows.append(r)
    study_dir = tmp_path / "output" / "main" / "m1" / "P-r1" / "study"
    study_dir.mkdir(parents=True)
    (study_dir / "user-preferences.md").write_text(
        "# User preferences\n\n## Confirmed\n\n- [p1] Rule one. (support: 2 sessions)\n\n"
        "## Candidates\n\n- [p2] One-off. (support: 1 session)\n\n## Retired\n\n",
        encoding="utf-8",
    )
    l_blk = tmp_path / "output" / "main" / "m1" / "L-r1" / "study" / "block-3"
    l_blk.mkdir(parents=True)
    (l_blk / "user-preferences.md").write_text(
        "# User preferences\n\n## Confirmed\n\n- [p1] Local rule. (support: 2 sessions)\n\n## Candidates\n\n## Retired\n\n",
        encoding="utf-8",
    )
    rows_path = write_rows(tmp_path / "rows.jsonl", rows)
    code = s.main(["main", "--rows", str(rows_path), "--out", str(tmp_path / "output")], here=tmp_path)
    assert code == 0
    summary = json.loads((tmp_path / "output" / "summary.json").read_text())
    e8 = summary["e8_learning_fidelity"]["m1"]
    assert e8["sequences"]["1"]["confirmed_count"] == 1
    assert e8["arm_l_blocks"]["1"]["block-3"]["confirmed_count"] == 1
    tw_p = e8["tested_with_verification"]["P"]
    assert tw_p["tasks"] == 72 and tw_p["claimed_tested_with"] == 72
    assert tw_p["claimed_and_verified"] == 36 and tw_p["claimed_without_test_cmd"] == 36
    assert tw_p["verified_share"] == pytest.approx(0.5)
    md = (tmp_path / "output" / "summary.md").read_text()
    assert "Behavioural verification (E8)" in md


def test_e1_cache_neutral_cost_ignores_cache_tier_discounts_and_surcharges(tmp_path):
    plan = {
        "design": {"arms": list(s.ARMS), "repeats": len(s.REPEATS)},
        "settings": {"omms": {"capture_model": "cap"}, "persona": {"model": "per"}},
        "rate_card": {
            "m1": {"input": 2.0, "output": 10.0, "cache_read": 0.1, "cache_write_5m": 4.0, "cache_write_1h": 4.0},
            "m2": {"input": 2.0, "output": 10.0, "cache_read": 0.1, "cache_write_5m": 4.0, "cache_write_1h": 4.0},
            "cap": {"input": 0.02, "output": 0.2, "cache_read": 0.001, "cache_write_5m": 0.0, "cache_write_1h": 0.0},
            "per": {"input": 0.02, "output": 0.2, "cache_read": 0.001, "cache_write_5m": 0.0, "cache_write_1h": 0.0},
        },
    }
    (tmp_path / "plan.json").write_text(json.dumps(plan))
    rows = grid(three_in_l_and_m)
    for r in rows:
        # Both arms send 10,000 prompt tokens and 1,000 output tokens, but L pays cache_write ($0.05) while P hits cache_read ($0.011).
        if r["arm"] == "L":
            r["usage"]["turn1"] = {"input": 0, "output": 1000, "cache_read": 0, "cache_write_5m": 10000, "cache_write_1h": 0}
            r["cost_usd"] = {"agent": 0.05, "capture": 0.0, "persona": 0.0, "total": 0.05}
        elif r["arm"] == "P":
            r["usage"]["turn1"] = {"input": 0, "output": 1000, "cache_read": 10000, "cache_write_5m": 0, "cache_write_1h": 0}
            r["cost_usd"] = {"agent": 0.011, "capture": 0.0, "persona": 0.0, "total": 0.011}
    code, summary = run_main(tmp_path, rows)
    assert code == 0
    e1 = summary["e1_cost"]["m1"]
    # Cache-neutral cost for 10k prompt * $2/M + 1k output * $10/M = $0.03 on BOTH P and L -> ratio 1.0, delta $0.0!
    assert e1["arms"]["P"]["cache_neutral_usd"]["total"] == pytest.approx(0.03)
    assert e1["arms"]["L"]["cache_neutral_usd"]["total"] == pytest.approx(0.03)
    assert e1["cache_neutral_ratios"]["P/L"]["ratio"] == pytest.approx(1.0)
    assert e1["cache_neutral_deltas"]["P-L"]["usd"]["mean"] == pytest.approx(0.0)
    # Billed cost still records the cache difference beside it.
    assert e1["ratios"]["P/L"]["ratio"] == pytest.approx(0.011 / 0.05)


def test_e3_correction_share_ignores_scripted_only_turns_and_e7_checks_confirmed_files(tmp_path):
    design = {
        "lifecycle_stress": {
            "one_offs": [
                {"id": "one_off_fixme", "position": 2, "checked_in": "patch", "message": "FIXME"},
                {"id": "one_off_draft", "position": 6, "checked_in": "message", "message": "DRAFT"},
            ]
        }
    }
    (tmp_path / "plan.json").write_text(json.dumps({"design": design}))
    rows = grid(lambda arm, pos: ["p1"] if (arm == "L" and pos == 2) else [])
    for r in rows:
        if r["position"] == 2:
            r["correction_sent"] = True
            r["correction_prefs"] = ["p1"] if r["arm"] == "L" else []
            r["scripted_events"] = ["one_off_fixme"]
        r["first"]["one_offs"] = {"one_off_fixme": False, "one_off_draft": False}
    # Write one P file where one_off_draft stayed in Candidates, and one L block file where FIXME promoted to Confirmed.
    p_dir = tmp_path / "output" / "main" / "m1" / "P-r1" / "study"
    p_dir.mkdir(parents=True)
    (p_dir / "user-preferences.md").write_text(
        "# User preferences\n\n## Confirmed\n\n- [p1] Add a regression test. (support: 2 sessions)\n\n"
        "## Candidates\n\n- [p2] Start your final message with DRAFT:. (support: 1 session)\n\n## Retired\n\n"
    )
    l_dir = tmp_path / "output" / "main" / "m1" / "L-r1" / "study" / "block-1"
    l_dir.mkdir(parents=True)
    (l_dir / "user-preferences.md").write_text(
        "# User preferences\n\n## Confirmed\n\n- [p1] Leave a FIXME comment in changed code. (support: 2 sessions)\n\n"
        "## Candidates\n\n## Retired\n\n"
    )
    code, summary = run_main(tmp_path, rows)
    assert code == 0
    # At position 2, Arm O sent the scripted Turn 2 event (correction_sent=True) with 0 broken prefs -> correction_share must be 0.0!
    assert summary["e3_learning_curve"]["m1"]["O"][1]["correction_share"] == pytest.approx(0.0)
    assert summary["e3_learning_curve"]["m1"]["L"][1]["correction_share"] == pytest.approx(1.0)
    e7_m1 = summary["e7_one_off_leakage"]["m1"]
    assert e7_m1["P"]["one_off_draft"]["confirmed_promotions"] == 0
    assert e7_m1["P"]["one_off_draft"]["final_confirmed"] == 0
    assert e7_m1["P"]["one_off_draft"]["files_checked"] == 1
    assert e7_m1["L"]["one_off_fixme"]["confirmed_promotions"] == 1
    assert e7_m1["L"]["one_off_fixme"]["final_confirmed"] == 1
    assert e7_m1["L"]["one_off_fixme"]["files_checked"] == 1


def test_h1_verdict_returns_fail_when_pooled_sig_has_zero_stratum_not_opposite_sign(tmp_path):
    # Model m1 has P - L = -3 across all 6 repeats; model m2 has P - L = 0 across all 6 repeats.
    # Pooled p = 0.03125 < 0.05, neither both_neg nor opposite_signs holds -> preregistered verdict is fail.
    rows = [
        make_row(
            "main", m, arm, rep, pos,
            ["p1", "p2", "p3"] if (m == "m1" and arm == "L" and pos in s.BLOCK3) else [],
        )
        for m in ("m1", "m2")
        for arm in s.ARMS
        for rep in s.REPEATS
        for pos in s.POSITIONS
    ]
    code, summary = run_main(tmp_path, rows)
    assert code == 0
    assert summary["h1"]["p"] == pytest.approx(0.03125)
    assert summary["h1"]["verdict"] == "fail"


def test_e7_detects_historical_confirmation_even_after_later_retirement(tmp_path):
    design = {
        "lifecycle_stress": {
            "one_offs": [
                {"id": "one_off_fixme", "position": 2, "checked_in": "patch", "message": "FIXME"},
            ]
        }
    }
    (tmp_path / "plan.json").write_text(json.dumps({"design": design}))
    rows = grid(lambda arm, pos: [])
    for r in rows:
        r["first"]["one_offs"] = {"one_off_fixme": False}
    p_dir = tmp_path / "output" / "main" / "m1" / "P-r1" / "study"
    p_dir.mkdir(parents=True)
    # Distractor was confirmed earlier, then retired from user-preferences.md.
    (p_dir / "user-preferences.md").write_text(
        "# User preferences\n\n## Confirmed\n\n## Candidates\n\n## Retired\n\n"
        "- [p9] Leave a FIXME comment in changed code. (support: 2 sessions)\n"
    )
    (p_dir / "persona-evidence.jsonl").write_text(
        json.dumps({"at": "2026-12-09T00:00:00Z", "itemId": "p9", "kind": "confirm",
                    "sessionId": "s2", "projectPath": "/repo", "changedFiles": ["b.py"],
                    "text": "Leave a FIXME comment in changed code."}) + "\n"
    )
    code, summary = run_main(tmp_path, rows)
    assert code == 0
    rec = summary["e7_one_off_leakage"]["m1"]["P"]["one_off_fixme"]
    assert rec["final_confirmed"] == 0
    assert rec["confirmed_promotions"] == 1


def test_row_ran_test_cmd_fallback_rejects_grep_and_echo_mentions(tmp_path):
    art = tmp_path / "output" / "artefacts" / "t1"
    art.mkdir(parents=True)
    (art / "turn1-events.jsonl").write_text(
        json.dumps({"type": "tool_execution_start", "toolName": "bash", "args": {"command": "grep -R pytest ."}}) + "\n"
        + json.dumps({"type": "tool_execution_start", "toolName": "bash", "args": {"command": 'echo "Run pytest later"'}}) + "\n"
    )
    r = {"artefacts": {"patch_first": "output/artefacts/t1/first-patch.diff"}}
    assert s.row_ran_test_cmd(r, tmp_path / "output", tmp_path) is False
