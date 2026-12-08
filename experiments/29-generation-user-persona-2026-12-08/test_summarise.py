"""Tests for summarise.py on small synthetic rows. No model call, no network."""

from __future__ import annotations

import json
import runpy
import shutil
import sys
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import summarise as s  # noqa: E402

REPOS = ("django/django", "scikit-learn/scikit-learn", "sphinx-doc/sphinx")
FROZEN = ["p1", "p2", "p3", "p4", "p5"]
POOL = FROZEN + ["extra"]


def make_row(phase="main", model="m1", arm="P", repeat=1, position=9, broken=(), status="ok",
             pool=POOL, cost=1.0, correction=False):
    block = (position - 1) // 4 + 1
    return {
        "phase": phase, "run_id": f"{model}/{arm}/r{repeat}", "model": model, "arm": arm,
        "repeat": repeat, "position": position, "block": block,
        # Block order rotates by repeat, as in the protocol.
        "repo": REPOS[(repeat - 1 + block - 1) % 3], "instance_id": f"task-{position}",
        "status": status, "first": {"followed": {p: p not in broken for p in pool}},
        "correction_sent": correction, "cost_usd": {"agent": cost, "capture": 0.0, "persona": 0.0, "total": cost},
        "usage": {"turn1": {"input": 10, "output": 5}, "turn2": None if not correction else {"input": 3}},
    }


def write_rows(path: Path, rows: list[dict]) -> Path:
    path.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
    return path


# ---------------------------------------------------------------- statistics


def test_sign_flip_p_n3_by_hand():
    # Sums of +-1 +-2 +-3: |sum| reaches 6 only for all plus and all minus, so 2 of 8.
    assert s.sign_flip_p([1, 2, 3]) == pytest.approx(2 / 8)


def test_sign_flip_p_n4_by_hand():
    # +-1 four times: |sum| >= 2 for 10 of the 16 patterns (1 + 4 + 4 + 1).
    assert s.sign_flip_p([1, 1, 1, -1]) == pytest.approx(10 / 16)
    # 3 + 1 + 1 + 1 = 6 only when every sign agrees: 2 of 16.
    assert s.sign_flip_p([3, 1, 1, 1]) == pytest.approx(2 / 16)
    assert s.sign_flip_p([0, 0, 0, 0]) == 1.0


def test_holm_worked_example():
    # Sorted 0.01, 0.03, 0.04 times 3, 2, 1 gives 0.03, 0.06, 0.04; the running max lifts 0.04 to 0.06.
    assert s.holm([0.01, 0.04, 0.03]) == pytest.approx([0.03, 0.06, 0.06])
    assert s.holm([0.04, 0.001]) == pytest.approx([0.04, 0.002])
    assert s.holm([0.6, 0.7]) == pytest.approx([1.0, 1.0])


def test_bootstrap_is_seeded_and_contains_mean():
    diffs = [-3, -1, 0, -2, 1, -4, -2, 0]
    first = s.paired_bootstrap_ci(diffs)
    assert first == s.paired_bootstrap_ci(diffs)
    assert first[0] <= sum(diffs) / len(diffs) <= first[1]
    assert first[0] < first[1]
    assert s.paired_bootstrap_ci([]) is None


# ---------------------------------------------------------------- pilot


PILOT_POSITIONS = 12  # 3 blocks of tasks_per_block = 4


def pilot_setup(tmp_path: Path, pool: list[str], rows: list[dict], models=None) -> tuple[Path, Path]:
    (tmp_path / "preferences.json").write_text(json.dumps({"preferences": [{"id": p} for p in pool]}))
    models = models or sorted({r["model"] for r in rows})
    (tmp_path / "plan.json").write_text(json.dumps({"design": {"models": models, "tasks_per_block": 4}}))
    return write_rows(tmp_path / "rows.jsonl", rows), tmp_path / "out"


def pilot_rows(model: str, broken_counts: dict[str, int], pool: list[str], n: int = PILOT_POSITIONS) -> list[dict]:
    """One arm-N pilot row per position for one model; a preference is broken in the first k rows."""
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
    pool = [f"p{i:02d}" for i in range(12, 0, -1)]  # pool order is the reverse of sorted order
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


# ---------------------------------------------------------------- main


def grid(broken_for, models=("m1", "m2"), cost_for=lambda arm: 1.0) -> list[dict]:
    """Every (model, arm, repeat, position) cell; broken_for(arm, position) lists broken ids."""
    return [make_row("main", m, a, rep, pos, broken_for(a, pos), cost=cost_for(a))
            for m in models for a in s.ARMS for rep in s.REPEATS for pos in s.POSITIONS]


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


def three_in_m(arm, pos):
    # M breaks 3 frozen preferences in block 3; P breaks none. "extra" is not frozen, so never counts.
    if arm == "M" and pos in s.BLOCK3:
        return ["p1", "p2", "p3"]
    return ["extra"] if arm == "P" else []


def test_main_persona_helps(tmp_path):
    code, summary = run_main(tmp_path, grid(three_in_m))
    assert code == 0
    for m in ("m1", "m2"):
        r = summary["h1"]["per_model"][m]
        assert r["n"] == 12 and r["mean"] == -3.0
        # Twelve equal differences: only all-plus and all-minus reach |sum| = 36, so p = 2 / 4096.
        assert r["p"] == pytest.approx(2 / 4096)
        assert r["p_holm"] == pytest.approx(4 / 4096)
        assert r["supported"] is True
        assert r["ci95"] == [-3.0, -3.0]
        assert set(r["leave_one_repository_out"]) == set(REPOS)
        assert all(e["n"] == 8 and e["mean"] == -3.0 for e in r["leave_one_repository_out"].values())
    assert summary["h1"]["verdict"] == "pass"
    assert summary["e2_inside_project"]["m1"]["n"] == 18
    curve = summary["e3_learning_curve"]["m1"]["M"]
    assert [c["mean_violations"] for c in curve] == [0.0] * 8 + [3.0] * 4
    md = (tmp_path / "output" / "summary.md").read_text()
    assert "H1 verdict: **pass**" in md


def test_main_no_difference(tmp_path):
    code, summary = run_main(tmp_path, grid(lambda arm, pos: ["p1"]))
    assert code == 0
    for r in summary["h1"]["per_model"].values():
        assert r["mean"] == 0.0 and r["p"] == 1.0 and r["supported"] is False
    assert summary["h1"]["verdict"] == "fail"


def test_main_counts_failed_side_calls(tmp_path):
    rows = grid(three_in_m)
    for r in rows:
        if r["model"] == "m1" and r["arm"] == "P" and r["position"] <= 2:
            r["side_calls"] = {"capture_outcomes": {"saved": 1, "failed": 1}, "persona_failed": 2}
    _, summary = run_main(tmp_path, rows)
    assert summary["side_calls"]["m1"]["P"] == {"persona_failed": 12, "capture_outcomes": {"saved": 6, "failed": 6}}
    assert summary["side_calls"]["m2"]["P"] == {"persona_failed": 0, "capture_outcomes": {}}
    md = (tmp_path / "output" / "summary.md").read_text()
    assert "Persona failed" in md and "failed=6, saved=6" in md


def test_main_missing_cell_withholds_verdict(tmp_path):
    rows = [r for r in grid(three_in_m)
            if not (r["model"] == "m2" and r["arm"] == "P" and r["repeat"] == 2 and r["position"] == 10)]
    code, summary = run_main(tmp_path, rows)
    assert code == 0
    assert summary["h1"]["verdict"] == "withheld"
    assert "m2/P/r2/p10" in summary["h1"]["reason"]
    assert summary["h1"]["per_model"]["m2"]["n"] == 11


def test_main_budget_fallback_cells_are_not_missing(tmp_path):
    # The fallback drops arm N and repeat 3 on m2. With the amendment in plan.json those cells are not expected.
    rows = [r for r in grid(three_in_m) if not (r["model"] == "m2" and (r["arm"] == "N" or r["repeat"] == 3))]
    code, summary = run_main(tmp_path, rows)
    assert summary["h1"]["verdict"] == "withheld"
    design = {"main_cells_exclude": [{"model": "m2", "arm": "N"}], "main_repeats_by_model": {"m2": 2}}
    (tmp_path / "plan.json").write_text(json.dumps({"design": design}))
    code, summary = run_main(tmp_path, rows)
    assert code == 0 and summary["missing_cells"] == []
    assert summary["h1"]["verdict"] == "pass"
    assert summary["h1"]["per_model"]["m2"]["n"] == 8 and summary["h1"]["per_model"]["m1"]["n"] == 12


def drop_pairs(rows: list[dict], model: str, keep: int) -> list[dict]:
    """Turn block-3 arm P rows of one model into infra errors until `keep` of the 12 pairs remain."""
    marked = 0
    for r in rows:
        if r["model"] == model and r["arm"] == "P" and r["position"] in s.BLOCK3 and marked < 12 - keep:
            r["status"] = "infra_error"
            marked += 1
    return rows


def test_min_pairs_needs_the_smallest_holm_p_below_alpha():
    # k models, n pairs: the smallest adjusted p is k * 2 / 2**n, which must be below 0.05.
    assert s.min_pairs(1) == 6   # 2/64 = 0.031; 2/32 = 0.0625 is not enough
    assert s.min_pairs(2) == 7   # 4/128 = 0.031; 4/64 = 0.0625 is not enough
    assert s.min_pairs(3) == 7   # 6/128 = 0.047


def test_main_too_few_pairs_withholds_verdict_naming_model_and_count(tmp_path):
    # Six pairs on m2: with two models the bound is 4/64 = 0.0625, which is not below 0.05.
    code, summary = run_main(tmp_path, drop_pairs(grid(three_in_m), "m2", 6))
    assert code == 0
    assert summary["h1"]["per_model"]["m2"]["n"] == 6 and summary["missing_cells"] == []
    assert summary["h1"]["verdict"] == "withheld"
    assert "m2" in summary["h1"]["reason"] and "6 " in summary["h1"]["reason"]
    assert "m1" not in summary["h1"]["reason"]


def test_main_just_enough_pairs_gives_a_verdict(tmp_path):
    code, summary = run_main(tmp_path, drop_pairs(grid(three_in_m), "m2", 7))
    assert code == 0 and summary["h1"]["per_model"]["m2"]["n"] == 7
    assert summary["h1"]["verdict"] == "pass"


def test_main_model_with_no_pairs_withholds_not_unclear(tmp_path):
    # Every H1 cell of m2 has a row, but none is usable. m1 alone must not decide the verdict.
    code, summary = run_main(tmp_path, drop_pairs(grid(three_in_m), "m2", 0))
    assert code == 0
    assert summary["missing_cells"] == [] and summary["h1"]["per_model"]["m2"]["n"] == 0
    assert summary["h1"]["per_model"]["m1"]["supported"] is True
    assert summary["h1"]["verdict"] == "withheld"
    assert "m2" in summary["h1"]["reason"] and "0 " in summary["h1"]["reason"]
    # Even when m2 has 0 pairs, m1's Holm p-value must still adjust for both models.
    r1 = summary["h1"]["per_model"]["m1"]
    assert r1["p_holm"] == pytest.approx(min(1.0, 2 * r1["p"]))


def test_main_wrong_direction_is_not_supported_and_fails(tmp_path):
    # Arm P breaks MORE than arm M in block 3: the p-value is as small as it gets, but the persona hurt.
    def p_worse(arm, pos):
        return ["p1", "p2", "p3"] if arm == "P" and pos in s.BLOCK3 else []

    code, summary = run_main(tmp_path, grid(p_worse))
    assert code == 0
    for r in summary["h1"]["per_model"].values():
        assert r["mean"] == 3.0
        assert r["p_holm"] < s.ALPHA
        assert r["supported"] is False
    assert summary["h1"]["verdict"] == "fail"


def test_main_missing_model_withholds_verdict(tmp_path):
    code, summary = run_main(tmp_path, grid(three_in_m, models=("m1",)))
    assert summary["h1"]["verdict"] == "withheld"
    assert summary["h1"]["per_model"]["m2"]["supported"] is False


def test_main_infra_errors_are_excluded_and_counted(tmp_path):
    rows = grid(three_in_m)
    for r in rows:
        if r["model"] == "m1" and r["arm"] == "M" and r["repeat"] == 1 and r["position"] in (9, 10):
            r["status"] = "infra_error"
            r["first"]["followed"] = {p: True for p in POOL}  # would hide a violation if counted
    # A retried cell: an infra error first, then a usable row for the same cell.
    rows.append({**rows[0], "status": "infra_error"})
    rows.append(dict(rows[0]))
    code, summary = run_main(tmp_path, rows)
    assert code == 0
    r = summary["h1"]["per_model"]["m1"]
    assert r["n"] == 10 and r["mean"] == -3.0
    assert summary["infra_errors"]["m1"]["M"] == {"rows": 2, "excluded_cells": 2}
    assert summary["infra_errors"]["m1"]["N"] == {"rows": 1, "excluded_cells": 0}
    assert summary["h1"]["verdict"] == "pass"


def test_e4_null_when_n_equals_o(tmp_path):
    code, summary = run_main(tmp_path, grid(lambda arm, pos: [] if arm == "P" else ["p1"]))
    e4 = summary["e4_gain_share"]["m1"]
    assert e4["share"] is None
    assert e4["per_preference"]["p1"]["share"] is None


def test_e4_share_value(tmp_path):
    broken = {"N": ["p1", "p2"], "P": ["p1"], "O": [], "M": []}
    _, summary = run_main(tmp_path, grid(lambda arm, pos: broken[arm]))
    assert summary["e4_gain_share"]["m1"]["share"] == pytest.approx(0.5)


def test_cost_ratio_is_one_when_costs_equal(tmp_path):
    _, summary = run_main(tmp_path, grid(three_in_m))
    ratios = summary["e1_cost"]["m1"]["ratios"]
    assert ratios["P/M"]["ratio"] == 1.0 and ratios["P/O"]["ratio"] == 1.0
    assert ratios["P/M"]["n"] == 36


def test_cost_ratio_direction(tmp_path):
    _, summary = run_main(tmp_path, grid(three_in_m, cost_for=lambda arm: 2.0 if arm == "P" else 1.0))
    assert summary["e1_cost"]["m1"]["ratios"]["P/M"]["ratio"] == pytest.approx(2.0)
    assert summary["e1_cost"]["m1"]["arms"]["P"]["cost_usd"]["total"] == 2.0
    assert summary["e1_cost"]["m1"]["arms"]["P"]["tokens"]["input"] == 10


def test_e5_grades(tmp_path):
    _, summary = run_main(tmp_path, grid(three_in_m))
    assert summary["e5_pass_rate"]["m1"] == {"pass_rate": None, "note": "not graded"}
    grades = {"m1/P/r1|task-1": True, "m1/P/r2|task-1": False}
    _, summary = run_main(tmp_path, grid(three_in_m), grades)
    assert summary["e5_pass_rate"]["m1"]["P"] == {"n_graded": 2, "pass_rate": 0.5}


def test_main_without_frozen_file_exits(tmp_path, capsys):
    rows_path = write_rows(tmp_path / "rows.jsonl", grid(three_in_m))
    assert s.main(["main", "--rows", str(rows_path), "--out", str(tmp_path / "out")], here=tmp_path) == 1
    assert "missing" in capsys.readouterr().err


# ---------------------------------------------------------------- analysis.py


def test_analysis_runs_without_results(tmp_path, capsys):
    shutil.copy(HERE / "analysis.py", tmp_path / "analysis.py")
    runpy.run_path(str(tmp_path / "analysis.py"))
    assert "no results yet" in capsys.readouterr().out


def test_analysis_runs_with_results(tmp_path, capsys):
    run_main(tmp_path, grid(three_in_m))
    shutil.copy(tmp_path / "rows.jsonl", tmp_path / "output" / "rows.jsonl")
    shutil.copy(HERE / "analysis.py", tmp_path / "analysis.py")
    runpy.run_path(str(tmp_path / "analysis.py"))
    out = capsys.readouterr().out
    assert "no results yet" not in out and "H1" in out


def test_main_reports_per_repeat_block3_means(tmp_path):
    code, summary = run_main(tmp_path, grid(three_in_m))
    assert code == 0
    rep_means = summary["h1"]["per_model"]["m1"]["per_repeat"]
    assert set(rep_means) == {"1", "2", "3"}
    assert all(v["n"] == 4 and v["mean"] == -3.0 for v in rep_means.values())
    md = (tmp_path / "output" / "summary.md").read_text()
    assert "Per-repeat block 3" in md


def test_pilot_deduplicates_repeated_usable_rows_by_position(tmp_path):
    pool = ["edge", "a", "b", "c", "d", "e"]
    always = {p: 12 for p in "abcde"}
    # edge broken on 5 of 12 positions (below 0.5); repeating position 1 broken must not lift it to 6/13 or 6/12.
    rows = pilot_rows("m1", {"edge": 5, **always}, pool)
    rows.append(make_row("pilot", "m1", "N", 1, 1, ["edge", *always], pool=pool))
    rows_path, out = pilot_setup(tmp_path, pool, rows)
    assert run_pilot(tmp_path, rows_path, out) == 0
    frozen = json.loads((tmp_path / s.FROZEN_NAME).read_text())
    assert frozen["pilot_rows"] == {"m1": 12}
    assert "edge" not in frozen["preferences"]

