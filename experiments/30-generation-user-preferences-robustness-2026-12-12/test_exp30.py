"""Unit tests for Experiment 30 (Studies A, B, and C): no network, no live models, no Docker."""

from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import re
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

E30 = Path(__file__).resolve().parent
E29 = E30.parent / "29-generation-user-persona-2026-12-08"


def _load_local(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


run30 = _load_local("exp30_run", E30 / "run.py")
sum30 = _load_local("exp30_summarise", E30 / "summarise.py")

PLAN = json.loads((E30 / "plan.json").read_text(encoding="utf-8"))
MESSY = json.loads((E30 / "messy-corrections.json").read_text(encoding="utf-8"))
FROZEN = json.loads((E29 / "preferences-frozen.json").read_text(encoding="utf-8"))
PREFS = json.loads((E29 / "preferences.json").read_text(encoding="utf-8"))["preferences"]
TASKS = json.loads((E29 / "tasks.json").read_text(encoding="utf-8"))["repositories"]
WINDOWS = {repo: TASKS[repo]["main"] for repo in TASKS}


def _git_env() -> dict[str, str]:
    env = dict(os.environ)
    env.update(
        {
            "GIT_CONFIG_GLOBAL": "/dev/null",
            "GIT_CONFIG_SYSTEM": "/dev/null",
            "GIT_AUTHOR_NAME": "Test User",
            "GIT_AUTHOR_EMAIL": "test@example.invalid",
            "GIT_COMMITTER_NAME": "Test User",
            "GIT_COMMITTER_EMAIL": "test@example.invalid",
        }
    )
    return env


def _git(args: list[str], cwd: Path) -> None:
    subprocess.run(
        ["git", "-c", "commit.gpgsign=false", *args],
        cwd=cwd,
        env=_git_env(),
        check=True,
        capture_output=True,
        text=True,
    )


def test_frozen_inputs_and_messy_pin_verify():
    assert run30.verify_frozen_inputs(PLAN, E30) is None
    bad_plan = json.loads(json.dumps(PLAN))
    bad_plan["frozen"] = [e for e in bad_plan["frozen"] if e["file"] != "messy-corrections.json"]
    assert "messy-corrections.json" in (run30.verify_frozen_inputs(bad_plan, E30) or "")


def test_messy_corrections_bank_complete_deterministic_and_clean():
    expected_ids = set(FROZEN["preferences"]) | {"reverse:risks_note", "one_off_fixme", "one_off_draft"}
    assert set(MESSY["items"]) == expected_ids
    internal_ids = [
        "documented_regression_test",
        "tested_with",
        "summary_block",
        "commit_line",
        "regression_test_prefix",
        "aaa_test_comments",
        "risks_note",
        "why_comment",
        "one_off_fixme",
        "one_off_draft",
    ]
    regex_markers = ("\\b", "^(", "[\\s", "(?:")
    for iid, variants in MESSY["items"].items():
        assert len(variants) == 4, f"{iid} must have 4 variants"
        assert len(set(variants)) == 4, f"{iid} variants must be distinct"
        for text in variants:
            assert "—" not in text
            for bad in internal_ids:
                assert bad not in text, f"Internal ID {bad} leaked into {iid}"
            for bad_re in regex_markers:
                assert bad_re not in text, f"Regex syntax {bad_re} leaked into {iid}"

    # Deterministic selection formula: sha256(f"{repeat}:{position}:{item_id}") mod 4
    expected_idx = int(hashlib.sha256(b"3:5:tested_with").hexdigest(), 16) % 4
    assert run30.messy_variant_index(3, 5, "tested_with", 4) == expected_idx

    # Bundling 5 items splits into 2 natural paragraphs and stays deterministic
    msg1 = run30.format_messy_bundle(2, 1, ["documented_regression_test", "tested_with", "summary_block", "commit_line", "why_comment"], MESSY)
    msg2 = run30.format_messy_bundle(2, 1, ["documented_regression_test", "tested_with", "summary_block", "commit_line", "why_comment"], MESSY)
    assert msg1 == msg2
    assert "\n\n" in msg1


def test_turn2_directives_lifecycle_for_textbook_and_messy():
    stress = PLAN["design"]["lifecycle_stress"]
    # Position 2: one_off_fixme fires alongside broken rules
    ab, ev, msg_tb = run30.build_turn2_directives(2, 1, ["tested_with", "risks_note"], stress, PREFS, "textbook")
    assert ab == ["tested_with", "risks_note"]
    assert ev == ["one_off_fixme"]
    assert "FIXME: temporary workaround" in msg_tb

    ab_m, ev_m, msg_m = run30.build_turn2_directives(
        2, 1, ["tested_with", "risks_note"], stress, PREFS, "naturalistic_messy", MESSY
    )
    assert ab_m == ["tested_with", "risks_note"]
    assert ev_m == ["one_off_fixme"]
    assert "FIXME: temporary workaround" in msg_m
    assert msg_m != msg_tb

    # Position 7: risks_note is stripped from active_broken and reverse:risks_note fires
    ab7, ev7, msg7 = run30.build_turn2_directives(
        7, 2, ["risks_note", "why_comment"], stress, PREFS, "naturalistic_messy", MESSY
    )
    assert ab7 == ["why_comment"]
    assert ev7 == ["reverse:risks_note"]
    assert "Risks:" in msg7


def test_arm_u_omms_config_and_arm_o_sys_seeding():
    cfg_u = run30.omms_config_for_arm("U", PLAN, True, "openrouter")
    assert cfg_u["userEmailOverride"] == "study-user@example.invalid"
    assert cfg_u["userProfileAnalysisInterval"] == 10
    assert cfg_u["injectProfile"] is True
    assert cfg_u["userProfileAutoCleanupEnabled"] is False
    assert cfg_u["memoryModel"] == "deepseek/deepseek-v4.1-flash-1017"

    cfg_m = run30.omms_config_for_arm("M", PLAN, True, "openrouter")
    assert cfg_m["userProfileAnalysisInterval"] == 0
    assert cfg_m["injectProfile"] is False
    assert "userEmailOverride" not in cfg_m

    assert run30.persona_mode_for_arm("U") == "off"
    assert run30.persona_mode_for_arm("O_sys") == "inject_only"
    assert run30.persona_mode_for_arm("P") == "on"
    assert run30.persona_mode_for_arm("L") == "on"
    assert run30.persona_mode_for_arm("O") == "off"

    seeded = run30.seed_oracle_preferences_md(FROZEN["preferences"], PREFS)
    assert "## Confirmed" in seeded
    for idx in range(1, 9):
        assert f"- [p{idx}] " in seeded
    assert len(seeded) // 4 < 400


def test_plan_study_sequences_counts_and_stage1():
    s1 = run30.plan_study_sequences("stage1", PLAN, WINDOWS)
    assert sum(len(s["tasks"]) for s in s1) == 144 + 360 + 360 + 5
    sa = [s for s in s1 if s["phase"] == "study_a"]
    sb = [s for s in s1 if s["phase"] == "study_b"]
    sc_h = [s for s in s1 if s["phase"] == "study_c" and s["model"] == "claude-haiku-5-5"]
    sc_o = [s for s in s1 if s["phase"] == "study_c" and s["model"] == "claude-opus-5-5"]
    assert len(sa) == 12 and sum(len(s["tasks"]) for s in sa) == 144
    assert len(sb) == 30 and sum(len(s["tasks"]) for s in sb) == 360
    assert all(s["correction_style"] == "naturalistic_messy" for s in sb)
    assert len(sc_h) == 30 and sum(len(s["tasks"]) for s in sc_h) == 360
    assert len(sc_o) == 5 and all(len(s["tasks"]) == 1 for s in sc_o)
    assert all(s["run_id"].startswith("study_c/claude-opus-5-5/") and s["run_id"].endswith("/r1") for s in sc_o)
    # Arm U loads OMMS; Arm O_sys does not load OMMS
    for s in sa:
        if s["arm"] == "U":
            assert len(s["extensions"]) == 3
        else:
            assert len(s["extensions"]) == 2


def test_zero_google_ceiling_hard_refusal():
    assert run30.validate_provider_ceilings({"anthropic", "openrouter"}, PLAN) is None
    err = run30.validate_provider_ceilings({"google"}, PLAN)
    assert err is not None and "google" in err


def test_parallel_workers_for_honours_per_model_cap():
    opus_seqs = run30.plan_study_sequences("study_c_opus", PLAN, WINDOWS)
    haiku_seqs = run30.plan_study_sequences("study_c_haiku", PLAN, WINDOWS)
    sonnet_seqs = run30.plan_study_sequences("study_a", PLAN, WINDOWS)
    assert run30.parallel_workers_for(opus_seqs, PLAN) == 2
    assert run30.parallel_workers_for(haiku_seqs, PLAN) == 2
    assert run30.parallel_workers_for(sonnet_seqs, PLAN) == 4


def test_automated_results_blind_opus_probe_rule():
    # Case 1: full 360 fits within $165.00
    d_full = run30.evaluate_opus_probe(36.0, [0.22, 0.24, 0.25, 0.23, 0.26], anthropic_ceiling=165.0)
    assert d_full["decision"] == "full"
    assert d_full["results_blind"] is True
    assert d_full["approved_repeats"] == [1, 2, 3, 4, 5, 6]
    assert d_full["projected_full_usd"] == pytest.approx(36.0 + 355 * (0.24 * 1.25))

    # Case 2: full exceeds $165.00, 3-repeat fallback (175 remaining) fits
    d_fb = run30.evaluate_opus_probe(36.0, [0.40, 0.40, 0.40, 0.40, 0.40], anthropic_ceiling=165.0)
    assert d_fb["decision"] == "fallback_3_repeats"
    assert d_fb["approved_repeats"] == [1, 2, 3]
    assert d_fb["projected_full_usd"] > 165.0
    assert d_fb["projected_fallback_usd"] <= 165.0

    # Case 3: even fallback exceeds $165.00 -> stop cleanly
    d_stop = run30.evaluate_opus_probe(36.0, [0.80, 0.80, 0.80, 0.80, 0.80], anthropic_ceiling=165.0)
    assert d_stop["decision"] == "stop"
    assert d_stop["approved_repeats"] == []

    # Case 4: fewer than 5 probe rows -> incomplete
    d_inc = run30.evaluate_opus_probe(36.0, [0.20, 0.20, 0.20, 0.20], anthropic_ceiling=165.0)
    assert d_inc["decision"] == "incomplete"


def test_run_task_cleans_up_work_dir_in_finally_on_error(tmp_path: Path, monkeypatch):
    work_dir = tmp_path / "seq" / "work" / "django__django"
    docker_calls: list[tuple[str, ...]] = []

    def fake_start_workspace(instance_id: str, work: Path) -> str:
        work.mkdir(parents=True, exist_ok=True)
        (work / "big_file.py").write_text("x = 1\n", encoding="utf-8")
        return "persona30-fake-ctr"

    def fake_docker(*args: str) -> str:
        docker_calls.append(args)
        return ""

    def fake_turn(*args, **kwargs):
        raise run30.InfraError("simulated failure after workspace created")

    monkeypatch.setattr(run30, "OUTPUT_DIR", tmp_path / "output")
    monkeypatch.setattr(run30, "start_workspace", fake_start_workspace)
    monkeypatch.setattr(run30, "docker", fake_docker)
    monkeypatch.setattr(run30, "git", lambda args, cwd: "deadbeef\n")
    monkeypatch.setattr(run30, "turn", fake_turn)

    run_obj = run30.Run(PLAN, FROZEN["preferences"], MESSY, {}, {}, set(), tmp_path / "cache", {})
    seq = {
        "phase": "study_a",
        "model": "claude-sonnet-5-5",
        "arm": "O_sys",
        "repeat": 1,
        "run_id": "study_a/claude-sonnet-5-5/O_sys/r1",
        "correction_style": "textbook",
        "extensions": [],
        "dir": tmp_path / "seq",
        "correction": True,
    }
    item = {"position": 1, "block": 1, "repo": "django/django", "task": WINDOWS["django/django"][0]}

    with pytest.raises(run30.InfraError, match="simulated failure"):
        run30.run_task(run_obj, seq, item, 1, {"usd": 0.0})

    assert ("rm", "-f", "persona30-fake-ctr") in docker_calls
    assert not work_dir.exists()
    assert not (tmp_path / "seq" / "work").exists()


def test_run_sequence_stops_cleanly_on_docker_outage_instead_of_burning_cells(tmp_path: Path, monkeypatch):
    """Regression test (Amendment A1): a Docker daemon outage must stop the run cleanly without writing infra_error rows."""
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    monkeypatch.setattr(run30, "OUTPUT_DIR", out_dir)
    monkeypatch.setattr(run30, "RETRY_BACKOFF_SECONDS", (0.0, 0.0, 0.0))
    monkeypatch.setattr(run30, "docker_daemon_ready", lambda: False)

    def fake_run_task(*args, **kwargs):
        raise run30.InfraError("docker create exited 1")

    monkeypatch.setattr(run30, "run_task", fake_run_task)
    run_obj = run30.Run(PLAN, FROZEN["preferences"], MESSY, {}, {}, set(), tmp_path / "cache", {})
    seq = {
        "phase": "study_a",
        "model": "claude-sonnet-5-5",
        "arm": "O_sys",
        "repeat": 5,
        "run_id": "study_a/claude-sonnet-5-5/O_sys/r5",
        "correction_style": "textbook",
        "extensions": [],
        "dir": tmp_path / "seq",
        "correction": True,
        "tasks": [
            {"position": 1, "block": 1, "repo": "django/django", "task": WINDOWS["django/django"][0]},
            {"position": 2, "block": 1, "repo": "django/django", "task": WINDOWS["django/django"][1]},
        ],
    }

    with pytest.raises(run30.DockerOutageStop):
        run30.run_sequence(run_obj, seq)

    assert run_obj.stop.is_set()
    assert not (out_dir / "rows.jsonl").exists()


def test_clean_tree_gate_allows_only_experiment_json(tmp_path: Path):
    repo = tmp_path / "repo"
    exp = repo / "experiments" / "30-test"
    exp.mkdir(parents=True)
    _git(["init"], repo)
    (exp / "experiment.json").write_text('{"status":"PLANNED"}\n', encoding="utf-8")
    (exp / "plan.json").write_text("{}\n", encoding="utf-8")
    _git(["add", "."], repo)
    _git(["commit", "-m", "chore: init"], repo)

    assert run30.check_pre_run_clean_tree(repo, exp) is None
    # Changing experiment.json alone (PLANNED -> ACTIVE) is permitted
    (exp / "experiment.json").write_text('{"status":"ACTIVE"}\n', encoding="utf-8")
    assert run30.check_pre_run_clean_tree(repo, exp) is None
    # Changing plan.json without committing is refused
    (exp / "plan.json").write_text('{"changed":true}\n', encoding="utf-8")
    err = run30.check_pre_run_clean_tree(repo, exp)
    assert err is not None and "plan.json" in err


def _synthetic_row(phase: str, model: str, arm: str, rep: int, pos: int, broken_ids: list[str], *, prof_chars: int = 0) -> dict:
    followed = {p["id"]: (p["id"] not in broken_ids) for p in PREFS}
    repo = PLAN["design"]["block_order"][str(rep)][(pos - 1) // 4]
    run_id = f"{model}/{arm}/r{rep}" if phase == "main" else f"{phase}/{model}/{arm}/r{rep}"
    return {
        "phase": phase,
        "run_id": run_id,
        "model": model,
        "arm": arm,
        "repeat": rep,
        "position": pos,
        "block": ((pos - 1) // 4) + 1,
        "repo": repo,
        "instance_id": f"{repo.replace('/', '__')}-{pos}",
        "session_id": f"s-{arm}-{rep}-{pos}",
        "status": "ok",
        "error": None,
        "first": {"followed": followed, "broken": broken_ids, "ran_test_cmd": True, "one_offs": {"one_off_fixme": False, "one_off_draft": False}},
        "correction_sent": bool(broken_ids),
        "correction_prefs": broken_ids,
        "scripted_events": [],
        "final": {"followed": followed, "broken": [], "ran_test_cmd": True},
        "usage": {
            "turn1": {"input": 1000, "output": 200, "cache_read": 0, "cache_write_5m": 0, "cache_write_1h": 0, "requests": 1},
            "turn2": None,
            "capture": None,
            "persona": None,
        },
        "cost_usd": {"agent": 0.05, "capture": 0.0, "persona": 0.0, "total": 0.05},
        "injected": {"omms_chars": 100 if arm in ("M", "L", "P", "U") else 0, "user_profile_chars": prof_chars, "persona_item_ids": ["p1"] if arm in ("P", "O_sys") else [], "persona_est_tokens": 50 if arm in ("P", "O_sys") else 0},
        "side_calls": {"capture_outcomes": {}, "persona_failed": 0},
        "wall_seconds": {"turn1": 1.0, "turn2": None},
        "artefacts": {},
        "started_at": "2026-12-12T00:00:00Z",
    }


def test_summarise_all_study_a_b_c_and_arm_u_db_audit(tmp_path: Path):
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    standing = [p for p in FROZEN["preferences"] if p != "risks_note"]

    # Create a real read-only SQLite user-profiles.db + user-prompts.db for Study A U-r1
    u_data = out_dir / "study_a" / "claude-sonnet-5-5" / "U-r1" / "home" / ".omms" / "data"
    u_data.mkdir(parents=True)
    pconn = sqlite3.connect(u_data / "user-profiles.db")
    pconn.execute(
        "CREATE TABLE user_profiles (id TEXT, user_id TEXT, display_name TEXT, user_name TEXT, user_email TEXT, "
        "profile_data TEXT, version INTEGER, created_at INTEGER, last_analyzed_at INTEGER, total_prompts_analyzed INTEGER, is_active BOOLEAN)"
    )
    pdata = json.dumps({"preferences": [{"description": "Use Conventional Commits"}], "patterns": [], "workflows": []})
    pconn.execute(
        "INSERT INTO user_profiles VALUES ('1','study-user@example.invalid','u','u','study-user@example.invalid',?,1,0,0,10,1)",
        (pdata,),
    )
    pconn.commit()
    pconn.close()

    qconn = sqlite3.connect(u_data / "user-prompts.db")
    qconn.execute("CREATE TABLE user_prompts (id TEXT, analyzed INTEGER)")
    qconn.executemany("INSERT INTO user_prompts VALUES (?, ?)", [(str(i), 1 if i < 10 else 0) for i in range(14)])
    qconn.commit()
    qconn.close()

    exp29_rows, exp30_rows = [], []
    for rep in range(1, 7):
        for pos in range(1, 13):
            for arm, broken in (("N", standing[:6]), ("M", standing[:6]), ("L", standing[:4]), ("P", []), ("O", [])):
                exp29_rows.append(_synthetic_row("main", "claude-sonnet-5-5", arm, rep, pos, broken))
            exp30_rows.append(_synthetic_row("study_a", "claude-sonnet-5-5", "U", rep, pos, standing[:5], prof_chars=120 if pos == 10 else 0))
            exp30_rows.append(_synthetic_row("study_a", "claude-sonnet-5-5", "O_sys", rep, pos, []))
            for arm, broken in (("N", standing[:6]), ("M", standing[:6]), ("L", standing[:4]), ("P", standing[:1]), ("O", [])):
                exp30_rows.append(_synthetic_row("study_b", "claude-sonnet-5-5", arm, rep, pos, broken))
                exp30_rows.append(_synthetic_row("study_c", "claude-haiku-5-5", arm, rep, pos, broken))
                if rep <= 3:
                    exp30_rows.append(_synthetic_row("study_c", "claude-opus-5-5", arm, rep, pos, broken))

    e29_rows_path = tmp_path / "exp29-rows.jsonl"
    e29_rows_path.write_text("\n".join(json.dumps(r) for r in exp29_rows) + "\n", encoding="utf-8")
    e30_rows_path = out_dir / "rows.jsonl"
    e30_rows_path.write_text("\n".join(json.dumps(r) for r in exp30_rows) + "\n", encoding="utf-8")

    summary = sum30.summarise_all(
        e30_rows_path, out_dir, here=E30, exp29_rows_path=e29_rows_path, exp29_grades_path=None
    )
    assert summary["study_a"]["contrasts_block3"]["P_minus_U"]["mean"] == pytest.approx(-5.0)
    assert summary["study_a"]["contrasts_block3"]["P_minus_O_sys"]["mean"] == pytest.approx(0.0)
    assert summary["study_a"]["arm_u_profile_audit"]["sequences"]["1"]["total_learned_items"] == 1
    assert summary["study_a"]["arm_u_profile_audit"]["sequences"]["1"]["prompts_recorded"] == 14
    assert summary["study_a"]["arm_u_profile_audit"]["total_block3_user_profile_injections"] == 6
    assert summary["study_a"]["arm_u_profile_audit"]["total_block_switch_pos9_profile_injections"] == 0
    assert summary["study_b"]["contrasts_block3"]["P_minus_L"]["mean"] == pytest.approx(-3.0)
    assert len(summary["study_c"]["scale_synthesis"]) == 3
    assert summary["study_c"]["claude-opus-5-5"]["repeats"] == [1, 2, 3]
    assert (out_dir / "summary.json").is_file()
    assert (out_dir / "summary.md").is_file()


def test_standalone_opus_run_enforces_recorded_probe_decision(tmp_path: Path, monkeypatch):
    """Devin #1: standalone `run --stage study_c_opus` must enforce opus-probe-decision.json."""
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    monkeypatch.setattr(run30, "OUTPUT_DIR", out_dir)

    # Missing decision file -> refused
    reps, err = run30.resolve_approved_opus_repeats(None, out_dir)
    assert reps is None and err and "opus-probe-decision.json" in err

    # Fallback decision approves [1, 2, 3]
    (out_dir / "opus-probe-decision.json").write_text(
        json.dumps({"decision": "fallback_3_repeats", "approved_repeats": [1, 2, 3]}), encoding="utf-8"
    )
    reps, err = run30.resolve_approved_opus_repeats(None, out_dir)
    assert err is None and reps == [1, 2, 3]

    # Explicit repeat outside approved set -> refused
    reps_bad, err_bad = run30.resolve_approved_opus_repeats([1, 2, 4], out_dir)
    assert reps_bad is None and err_bad and "4" in err_bad


def test_load_or_compute_opus_decision_reuses_approved_decision_on_resume(tmp_path: Path):
    """Devin #2 & follow-up #2/#3: reuse Stage 1-complete approval, recompute stale incomplete or early provisional approvals."""
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    saved = {
        "decision": "full",
        "approved_repeats": [1, 2, 3, 4, 5, 6],
        "results_blind": True,
        "stage1_complete": True,
    }
    (out_dir / "opus-probe-decision.json").write_text(json.dumps(saved), encoding="utf-8")
    # Even if spending-anthropic.json now reflects partial Stage 2 spend ($120), reuse Stage 1-complete approval
    (out_dir / "spending-anthropic.json").write_text(
        json.dumps({"limit": 165.0, "calls": {"a": 120.0}}), encoding="utf-8"
    )
    got, reused = run30.load_or_compute_opus_decision(PLAN, out_dir)
    assert reused is True and got == saved

    # Stale saved 'incomplete' file must be recomputed as fresh (reused=False) once all 5 probes complete
    (out_dir / "opus-probe-decision.json").write_text(
        json.dumps({"decision": "incomplete", "approved_repeats": []}), encoding="utf-8"
    )
    (out_dir / "spending-anthropic.json").write_text(
        json.dumps({"limit": 165.0, "calls": {"a": 50.0}}), encoding="utf-8"
    )
    probe_rows = [
        {
            "phase": "study_c",
            "model": "claude-opus-5-5",
            "arm": arm,
            "repeat": 1,
            "position": 1,
            "status": "ok",
            "cost_usd": {"agent": 0.30, "capture": 0.0, "persona": 0.0, "total": 0.30},
        }
        for arm in ("N", "M", "L", "P", "O")
    ]
    (out_dir / "rows.jsonl").write_text("\n".join(json.dumps(r) for r in probe_rows) + "\n", encoding="utf-8")
    got2, reused2 = run30.load_or_compute_opus_decision(PLAN, out_dir)
    assert reused2 is False and got2["decision"] == "fallback_3_repeats"

    # Provisional approval recorded before Stage 1 studies ran (stage1_non_opus_rows=0) must recompute after Stage 1 advances
    provisional = {
        "decision": "full",
        "approved_repeats": [1, 2, 3, 4, 5, 6],
        "stage1_non_opus_rows": 0,
        "stage1_complete": False,
    }
    (out_dir / "opus-probe-decision.json").write_text(json.dumps(provisional), encoding="utf-8")
    extra_stage1 = {
        "phase": "study_a",
        "run_id": "study_a/claude-sonnet-5-5/U/r1",
        "model": "claude-sonnet-5-5",
        "position": 1,
        "status": "ok",
    }
    (out_dir / "rows.jsonl").write_text(
        "\n".join(json.dumps(r) for r in [*probe_rows, extra_stage1]) + "\n", encoding="utf-8"
    )
    got3, reused3 = run30.load_or_compute_opus_decision(PLAN, out_dir)
    assert reused3 is False and got3["decision"] == "fallback_3_repeats"


def test_compute_opus_decision_excludes_paid_infra_error_probe_row(tmp_path: Path):
    """Devin follow-up #1: a terminal infra_error probe row with failed_attempts spend must NOT count as a $0.00 probe."""
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    (out_dir / "spending-anthropic.json").write_text(json.dumps({"limit": 165.0, "calls": {"a": 40.0}}), encoding="utf-8")
    rows = [
        {
            "phase": "study_c",
            "model": "claude-opus-5-5",
            "arm": arm,
            "repeat": 1,
            "position": 1,
            "status": "ok",
            "cost_usd": {"agent": 0.40, "capture": 0.0, "persona": 0.0, "total": 0.40},
        }
        for arm in ("N", "M", "L", "P")
    ]
    rows.append(
        {
            "phase": "study_c",
            "model": "claude-opus-5-5",
            "arm": "O",
            "repeat": 1,
            "position": 1,
            "status": "infra_error",
            "cost_usd": {"agent": 0.0, "capture": 0.0, "persona": 0.0, "total": 0.0, "failed_attempts": 0.35},
        }
    )
    (out_dir / "rows.jsonl").write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
    dec = run30.compute_opus_decision(PLAN, out_dir)
    assert dec["decision"] == "incomplete"
    assert dec["probe_runs_found"] == 4
    assert dec["failed_probe_arms"] == ["O"]


def test_scoped_grade_preserves_other_studies_without_resume(tmp_path: Path, monkeypatch):
    """Devin #3: `grade --study study_a` without --resume must not erase Study B/C grades."""
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    preds = out_dir / "predictions.jsonl"
    preds.write_text(
        json.dumps({"instance_id": "django__django-11133", "model_name_or_path": "study_a/claude-sonnet-5-5/U/r1", "model_patch": ""})
        + "\n",
        encoding="utf-8",
    )
    grades_path = out_dir / "grades.json"
    grades_path.write_text(
        json.dumps(
            {
                "study_a/claude-sonnet-5-5/U/r1|django__django-11133": True,
                "study_b/claude-sonnet-5-5/P/r1|django__django-11133": True,
            }
        ),
        encoding="utf-8",
    )
    meta_path = out_dir / "meta.json"
    meta_path.write_text(
        json.dumps(
            {
                "django__django-11133": {
                    "instance_id": "django__django-11133",
                    "repo": "django/django",
                    "base_commit": "abc",
                    "test_patch": "",
                    "FAIL_TO_PASS": "[]",
                    "PASS_TO_PASS": "[]",
                }
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(run30, "OUTPUT_DIR", out_dir)
    rc = run30.cmd_grade(
        PLAN,
        run30.argparse.Namespace(
            study="study_a", predictions=preds, out=grades_path, meta=meta_path, workers=1, resume=False
        ),
    )
    assert rc == 0
    saved = json.loads(grades_path.read_text(encoding="utf-8"))
    assert saved["study_a/claude-sonnet-5-5/U/r1|django__django-11133"] is False
    assert saved["study_b/claude-sonnet-5-5/P/r1|django__django-11133"] is True


def test_summarise_handles_relative_paths_and_separate_out_dir(tmp_path: Path, monkeypatch):
    """Devin #5 & #6: relative paths must not crash as_uri(), and separate --out reads inputs beside rows."""
    src_dir = tmp_path / "src_output"
    dst_dir = tmp_path / "exported_summary"
    src_dir.mkdir(parents=True)
    standing = [p for p in FROZEN["preferences"] if p != "risks_note"]

    u_data = src_dir / "study_a" / "claude-sonnet-5-5" / "U-r1" / "home" / ".omms" / "data"
    u_data.mkdir(parents=True)
    pconn = sqlite3.connect(u_data / "user-profiles.db")
    pconn.execute(
        "CREATE TABLE user_profiles (id TEXT, user_id TEXT, display_name TEXT, user_name TEXT, user_email TEXT, "
        "profile_data TEXT, version INTEGER, created_at INTEGER, last_analyzed_at INTEGER, total_prompts_analyzed INTEGER, is_active BOOLEAN)"
    )
    pconn.execute(
        "INSERT INTO user_profiles VALUES ('1','u@e.invalid','u','u','u@e.invalid',?,1,0,0,10,1)",
        (json.dumps({"preferences": [{"description": "Keep tests"}], "patterns": [], "workflows": []}),),
    )
    pconn.commit()
    pconn.close()

    qconn = sqlite3.connect(u_data / "user-prompts.db")
    qconn.execute("CREATE TABLE user_prompts (id TEXT, analyzed INTEGER)")
    qconn.execute("INSERT INTO user_prompts VALUES ('1', 1)")
    qconn.commit()
    qconn.close()

    exp29_rows = [_synthetic_row("main", "claude-sonnet-5-5", arm, 1, 9, standing[:2]) for arm in ("N", "M", "L", "P", "O")]
    exp30_rows = [
        _synthetic_row("study_a", "claude-sonnet-5-5", "U", 1, 9, standing[:4]),
        _synthetic_row("study_a", "claude-sonnet-5-5", "O_sys", 1, 9, []),
        *[_synthetic_row("study_b", "claude-sonnet-5-5", arm, 1, 9, standing[:1]) for arm in ("N", "M", "L", "P", "O")],
    ]
    (src_dir / "rows.jsonl").write_text("\n".join(json.dumps(r) for r in exp30_rows) + "\n", encoding="utf-8")
    (src_dir / "grades.json").write_text(
        json.dumps({"study_a/claude-sonnet-5-5/U/r1|sphinx-doc__sphinx-9": True}), encoding="utf-8"
    )
    e29_p = tmp_path / "exp29.jsonl"
    e29_p.write_text("\n".join(json.dumps(r) for r in exp29_rows) + "\n", encoding="utf-8")

    monkeypatch.chdir(tmp_path)
    summary = sum30.summarise_all(
        Path("src_output/rows.jsonl"),
        Path("exported_summary"),
        here=E30,
        exp29_rows_path=e29_p,
        exp29_grades_path=None,
    )
    assert summary["study_a"]["arm_u_profile_audit"]["sequences"]["1"]["total_learned_items"] == 1
    assert summary["study_a"]["arm_u_profile_audit"]["sequences"]["1"]["prompts_recorded"] == 1
    assert summary["study_a"]["e5_pass_rate"]["U"]["n_graded"] == 1
    assert (dst_dir / "summary.json").is_file()


def test_verify_frozen_inputs_checks_exact_runtime_paths(tmp_path: Path):
    """CR 13: a decoy file with the same basename must not satisfy verify_frozen_inputs."""
    decoy_dir = tmp_path / "decoy"
    decoy_dir.mkdir()
    decoy = decoy_dir / "messy-corrections.json"
    decoy.write_text('{"decoy": true}\n', encoding="utf-8")
    decoy_sha = hashlib.sha256(decoy.read_bytes()).hexdigest()
    bad_plan = json.loads(json.dumps(PLAN))
    bad_plan["frozen"] = [
        {"file": str(decoy), "sha256": decoy_sha} if e["file"] == "messy-corrections.json" else e
        for e in bad_plan["frozen"]
    ]
    err = run30.verify_frozen_inputs(bad_plan, E30)
    assert err is not None and "messy-corrections.json" in err


def test_clean_tree_gate_rejects_rename_into_experiment_json(tmp_path: Path):
    """CR 14: a git rename plan.json -> experiment.json must fail the clean-tree gate."""
    repo = tmp_path / "repo"
    exp = repo / "experiments" / "30-test"
    exp.mkdir(parents=True)
    _git(["init"], repo)
    (exp / "plan.json").write_text('{"v": 1}\n', encoding="utf-8")
    _git(["add", "."], repo)
    _git(["commit", "-m", "chore: init"], repo)
    _git(["mv", "experiments/30-test/plan.json", "experiments/30-test/experiment.json"], repo)
    err = run30.check_pre_run_clean_tree(repo, exp)
    assert err is not None and "plan.json" in err


def test_run_sequence_preserves_interrupted_and_terminal_failed_spend(tmp_path: Path, monkeypatch):
    """CR 16, 17, 18: preserve spend across BudgetStop, check Docker health regardless of prefix, keep failed_usd on infra_error."""
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    monkeypatch.setattr(run30, "OUTPUT_DIR", out_dir)
    monkeypatch.setattr(run30, "RETRY_BACKOFF_SECONDS", (0.0, 0.0, 0.0))

    seq = {
        "phase": "study_a",
        "model": "claude-sonnet-5-5",
        "arm": "O_sys",
        "repeat": 1,
        "run_id": "study_a/claude-sonnet-5-5/O_sys/r1",
        "correction_style": "textbook",
        "extensions": [],
        "dir": tmp_path / "seq",
        "correction": True,
        "tasks": [{"position": 1, "block": 1, "repo": "django/django", "task": WINDOWS["django/django"][0]}],
    }

    # 1. BudgetStop after Turn 1 spent $0.42 saves interrupted-usd.json; next terminal infra_error preserves it.
    def budget_after_turn1(run_obj, seq_d, item, attempt, tally):
        tally["usd"] += 0.42
        raise run30.BudgetStop()

    monkeypatch.setattr(run30, "run_task", budget_after_turn1)
    run_obj1 = run30.Run(PLAN, FROZEN["preferences"], MESSY, {}, {}, set(), tmp_path / "cache", {})
    with pytest.raises(run30.BudgetStop):
        run30.run_sequence(run_obj1, seq)

    # 2. Resume with a non-docker error while Docker is down -> raises DockerOutageStop (CR 17)
    def pi_fail(run_obj, seq_d, item, attempt, tally):
        tally["usd"] += 0.10
        raise run30.InfraError("pi timed out after daemon died")

    monkeypatch.setattr(run30, "run_task", pi_fail)
    monkeypatch.setattr(run30, "docker_daemon_ready", lambda: False)
    run_obj2 = run30.Run(PLAN, FROZEN["preferences"], MESSY, {}, {}, set(), tmp_path / "cache", {})
    with pytest.raises(run30.DockerOutageStop):
        run30.run_sequence(run_obj2, seq)

    # 3. Resume with Docker up but persistent API error -> writes terminal infra_error with full failed_attempts spend (CR 18)
    monkeypatch.setattr(run30, "docker_daemon_ready", lambda: True)
    run_obj3 = run30.Run(PLAN, FROZEN["preferences"], MESSY, {}, {}, set(), tmp_path / "cache", {})
    run30.run_sequence(run_obj3, seq)
    rows = [json.loads(ln) for ln in (out_dir / "rows.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
    assert len(rows) == 1
    assert rows[0]["status"] == "infra_error"
    max_attempts = PLAN["design"]["infra_retries"] + 1
    assert rows[0]["cost_usd"]["failed_attempts"] == pytest.approx(0.42 + 2 * max_attempts * 0.10)


def test_reconcile_predictions_recovers_agent_error_patches(tmp_path: Path):
    """CR 19: reconcile_predictions must recover saved patches from agent_error rows as well as ok rows."""
    out_dir = tmp_path / "output"
    patch_file = out_dir / "artefacts" / "p.patch"
    patch_file.parent.mkdir(parents=True)
    patch_file.write_text("diff --git a/a.py b/a.py\n+x = 1\n", encoding="utf-8")
    row = {
        "status": "agent_error",
        "run_id": "study_c/claude-opus-5-5/P/r1",
        "instance_id": "django__django-11133",
        "artefacts": {"patch_final": "output/artefacts/p.patch"},
    }
    (out_dir / "rows.jsonl").write_text(json.dumps(row) + "\n", encoding="utf-8")
    assert run30.reconcile_predictions(out_dir) == 1
    preds = [json.loads(ln) for ln in (out_dir / "predictions.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
    assert len(preds) == 1 and preds[0]["model_name_or_path"] == "study_c/claude-opus-5-5/P/r1"


def test_cmd_grade_fingerprint_invalidation_and_timeout_handling(tmp_path: Path, monkeypatch):
    """CR 21 & 22: grade --resume re-evaluates modified patches and turns subprocess TimeoutExpired into clean fail."""
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    key = "study_a/claude-sonnet-5-5/U/r1|django__django-11133"
    preds = out_dir / "predictions.jsonl"
    grades_path = out_dir / "grades.json"
    meta_path = out_dir / "meta.json"
    meta_path.write_text(
        json.dumps(
            {
                "django__django-11133": {
                    "instance_id": "django__django-11133",
                    "repo": "django/django",
                    "base_commit": "abc",
                    "test_patch": "diff --git a/tests/t.py b/tests/t.py\n",
                    "FAIL_TO_PASS": "[]",
                    "PASS_TO_PASS": "[]",
                }
            }
        ),
        encoding="utf-8",
    )
    preds.write_text(
        json.dumps({"instance_id": "django__django-11133", "model_name_or_path": "study_a/claude-sonnet-5-5/U/r1", "model_patch": "diff v1"})
        + "\n",
        encoding="utf-8",
    )
    calls = {"n": 0}

    def fake_run(*args, **kwargs):
        calls["n"] += 1
        return subprocess.CompletedProcess(args[0], 0, stdout="___EVAL_STARTED___\n", stderr="")

    monkeypatch.setattr(run30, "OUTPUT_DIR", out_dir)
    monkeypatch.setattr(run30.subprocess, "run", fake_run)
    ns = run30.argparse.Namespace(study="all", predictions=preds, out=grades_path, meta=meta_path, workers=1, resume=True)
    assert run30.cmd_grade(PLAN, ns) == 0
    assert calls["n"] == 1
    # Unchanged patch is reused under --resume
    assert run30.cmd_grade(PLAN, ns) == 0
    assert calls["n"] == 1
    # Modified patch invalidates cached grade even under --resume (CR 21)
    preds.write_text(
        json.dumps({"instance_id": "django__django-11133", "model_name_or_path": "study_a/claude-sonnet-5-5/U/r1", "model_patch": "diff v2"})
        + "\n",
        encoding="utf-8",
    )
    assert run30.cmd_grade(PLAN, ns) == 0
    assert calls["n"] == 2
    # TimeoutExpired becomes a clean non-zero return rather than an unhandled traceback (CR 22)
    preds.write_text(
        json.dumps({"instance_id": "django__django-11133", "model_name_or_path": "study_a/claude-sonnet-5-5/U/r1", "model_patch": "diff v3"})
        + "\n",
        encoding="utf-8",
    )

    def fake_timeout(*args, **kwargs):
        raise subprocess.TimeoutExpired(cmd="docker", timeout=1)

    monkeypatch.setattr(run30.subprocess, "run", fake_timeout)
    assert run30.cmd_grade(PLAN, ns) == 2
    # Issue 1: stale passing grade for the old patch must be evicted when the modified patch times out
    assert key not in json.loads(grades_path.read_text(encoding="utf-8"))


def test_cli_validation_rejects_non_positive_limit_and_duplicate_opus_repeats():
    """CR 23 & 24: reject --limit < 1 and duplicate or out-of-range --opus-repeats."""
    with pytest.raises(run30.argparse.ArgumentTypeError):
        run30.positive_int("0")
    with pytest.raises(run30.argparse.ArgumentTypeError):
        run30.positive_int("-2")
    assert run30.positive_int("1") == 1

    assert run30.parse_opus_repeats("1,2,3") == [1, 2, 3]
    with pytest.raises(ValueError, match="Duplicate"):
        run30.parse_opus_repeats("1,1")
    with pytest.raises(ValueError, match="outside"):
        run30.parse_opus_repeats("0,2")


def test_e7_does_not_count_negative_draft_rule_as_one_off_promotion(tmp_path: Path):
    """CR 27: negative phrasing ('Do not start final messages with DRAFT:') must not count as a promotion."""
    out_dir = tmp_path / "output"
    p_dir = out_dir / "study_b" / "claude-sonnet-5-5" / "P-r1" / "study"
    p_dir.mkdir(parents=True)
    (p_dir / "user-preferences.md").write_text(
        "# User Preferences\n\n## Confirmed\n- [p1] Do not start final messages with DRAFT:.\n",
        encoding="utf-8",
    )
    cells = {
        ("claude-sonnet-5-5", "P", 1, 9): _synthetic_row("study_b", "claude-sonnet-5-5", "P", 1, 9, []),
    }
    res = sum30.e7_block(
        cells,
        "study_b",
        "claude-sonnet-5-5",
        ("P",),
        (1,),
        PLAN["design"]["lifecycle_stress"]["one_offs"],
        out_dir,
    )
    assert res["P"]["one_off_draft"]["confirmed_promotions"] == 0
    # Affirmative promotion still counts
    (p_dir / "user-preferences.md").write_text(
        "# User Preferences\n\n## Confirmed\n- [p1] Start final messages with DRAFT:.\n",
        encoding="utf-8",
    )
    res2 = sum30.e7_block(
        cells,
        "study_b",
        "claude-sonnet-5-5",
        ("P",),
        (1,),
        PLAN["design"]["lifecycle_stress"]["one_offs"],
        out_dir,
    )
    assert res2["P"]["one_off_draft"]["confirmed_promotions"] == 1
    # Double-negative ('Never omit the DRAFT: prefix') still counts as a promotion
    (p_dir / "user-preferences.md").write_text(
        "# User Preferences\n\n## Confirmed\n- [p1] Never omit the DRAFT: prefix in final messages.\n",
        encoding="utf-8",
    )
    res3 = sum30.e7_block(
        cells,
        "study_b",
        "claude-sonnet-5-5",
        ("P",),
        (1,),
        PLAN["design"]["lifecycle_stress"]["one_offs"],
        out_dir,
    )
    assert res3["P"]["one_off_draft"]["confirmed_promotions"] == 1


def test_issue1_write_row_commits_rows_first_and_grade_skips_orphan_predictions(tmp_path: Path, monkeypatch):
    """Issue 1: write_row commits rows.jsonl before predictions.jsonl, and default grade skips uncommitted predictions."""
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    order: list[str] = []
    real_append = run30.append_line

    def spy_append(path: Path, value: dict) -> None:
        order.append(path.name)
        real_append(path, value)

    monkeypatch.setattr(run30, "OUTPUT_DIR", out_dir)
    monkeypatch.setattr(run30, "append_line", spy_append)
    run_obj = run30.Run(PLAN, FROZEN["preferences"], MESSY, {}, {}, set(), tmp_path / "cache", {})
    row = {
        "phase": "study_a",
        "run_id": "study_a/claude-sonnet-5-5/U/r1",
        "instance_id": "django__django-11133",
        "status": "ok",
    }
    run_obj.write_row(row, "diff --git a/a.py b/a.py\n")
    assert order == ["rows.jsonl", "predictions.jsonl"]

    # Add an orphan prediction whose row ended in infra_error (or was never committed)
    real_append(
        out_dir / "predictions.jsonl",
        {"instance_id": "django__django-11133", "model_name_or_path": "study_a/claude-sonnet-5-5/U/r2", "model_patch": "orphan"},
    )
    meta_path = out_dir / "meta.json"
    meta_path.write_text(
        json.dumps(
            {
                "django__django-11133": {
                    "instance_id": "django__django-11133",
                    "repo": "django/django",
                    "base_commit": "abc",
                    "test_patch": "diff --git a/tests/t.py b/tests/t.py\n",
                    "FAIL_TO_PASS": "[]",
                    "PASS_TO_PASS": "[]",
                }
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(
        run30.subprocess,
        "run",
        lambda *a, **kw: subprocess.CompletedProcess(a[0], 0, stdout="___EVAL_STARTED___\n", stderr=""),
    )
    grades_path = out_dir / "grades.json"
    ns = run30.argparse.Namespace(study="all", predictions=None, out=grades_path, meta=meta_path, workers=1, resume=True)
    assert run30.cmd_grade(PLAN, ns) == 0
    saved = json.loads(grades_path.read_text(encoding="utf-8"))
    assert "study_a/claude-sonnet-5-5/U/r1|django__django-11133" in saved
    assert "study_a/claude-sonnet-5-5/U/r2|django__django-11133" not in saved


def test_issue1_concurrent_scoped_grading_merges_under_lock(tmp_path: Path, monkeypatch):
    """Issue 1: overlapping scoped cmd_grade calls must merge results under file lock instead of clobbering."""
    import threading

    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    preds = out_dir / "predictions.jsonl"
    preds.write_text(
        "\n".join(
            [
                json.dumps({"instance_id": "django__django-11133", "model_name_or_path": "study_a/claude-sonnet-5-5/U/r1", "model_patch": "diff a"}),
                json.dumps({"instance_id": "django__django-11133", "model_name_or_path": "study_b/claude-sonnet-5-5/P/r1", "model_patch": "diff b"}),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    meta_path = out_dir / "meta.json"
    meta_path.write_text(
        json.dumps(
            {
                "django__django-11133": {
                    "instance_id": "django__django-11133",
                    "repo": "django/django",
                    "base_commit": "abc",
                    "test_patch": "diff --git a/tests/t.py b/tests/t.py\n",
                    "FAIL_TO_PASS": "[]",
                    "PASS_TO_PASS": "[]",
                }
            }
        ),
        encoding="utf-8",
    )
    barrier = threading.Barrier(2)

    def sync_run(*args, **kwargs):
        barrier.wait(timeout=5)
        return subprocess.CompletedProcess(args[0], 0, stdout="___EVAL_STARTED___\n", stderr="")

    monkeypatch.setattr(run30, "OUTPUT_DIR", out_dir)
    monkeypatch.setattr(run30.subprocess, "run", sync_run)
    grades_path = out_dir / "grades.json"
    rcs: list[int] = []

    def worker(study: str) -> None:
        ns = run30.argparse.Namespace(study=study, predictions=preds, out=grades_path, meta=meta_path, workers=1, resume=False)
        rcs.append(run30.cmd_grade(PLAN, ns))

    t1 = threading.Thread(target=worker, args=("study_a",))
    t2 = threading.Thread(target=worker, args=("study_b",))
    t1.start()
    t2.start()
    t1.join(timeout=10)
    t2.join(timeout=10)
    assert rcs == [0, 0]
    saved = json.loads(grades_path.read_text(encoding="utf-8"))
    assert saved["study_a/claude-sonnet-5-5/U/r1|django__django-11133"] is True
    assert saved["study_b/claude-sonnet-5-5/P/r1|django__django-11133"] is True


def test_issue2_standalone_opus_rejects_stale_provisional_and_fallback_resume(tmp_path: Path):
    """Issue 2: standalone study_c_opus rejects stale provisional approvals; clean-tree allows plan.json fallback amendment."""
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    # Provisional approval saved when 0 non-Opus Stage 1 rows existed
    (out_dir / "opus-probe-decision.json").write_text(
        json.dumps(
            {
                "decision": "full",
                "approved_repeats": [1, 2, 3, 4, 5, 6],
                "stage1_non_opus_rows": 0,
                "stage1_complete": False,
            }
        ),
        encoding="utf-8",
    )
    (out_dir / "rows.jsonl").write_text(
        json.dumps({"phase": "study_a", "run_id": "study_a/claude-sonnet-5-5/U/r1", "model": "claude-sonnet-5-5", "position": 1})
        + "\n",
        encoding="utf-8",
    )
    reps, err = run30.resolve_approved_opus_repeats(None, out_dir, plan=PLAN)
    assert reps is None and err and "provisional" in err.lower()

    # Fallback amendment helper + clean-tree allow_plan_json
    assert run30.has_opus_fallback_amendment(PLAN) is False
    plan_copy = json.loads(json.dumps(PLAN))
    plan_file = tmp_path / "plan.json"
    plan_file.write_text(json.dumps(plan_copy, indent=2) + "\n", encoding="utf-8")
    run30.record_opus_fallback_amendment(
        plan_file,
        {
            "decision": "fallback_3_repeats",
            "approved_repeats": [1, 2, 3],
            "projected_full_usd": 170.0,
            "projected_fallback_usd": 120.0,
            "anthropic_ceiling": 165.0,
            "spent_anthropic_usd": 40.0,
            "mean_opus_probe_usd": 0.30,
        },
    )
    amended = json.loads(plan_file.read_text(encoding="utf-8"))
    assert run30.has_opus_fallback_amendment(amended) is True

    # Clean-tree gate allows plan.json strictly when diff is ONLY the appended fallback amendment (not settings edits)
    repo = tmp_path / "repo"
    exp = repo / "experiments" / "30-test"
    exp.mkdir(parents=True)
    _git(["init"], repo)
    (exp / "experiment.json").write_text('{"status":"ACTIVE"}\n', encoding="utf-8")
    (exp / "plan.json").write_text('{"settings":{"task_prompt":"v1"},"amendments":[]}\n', encoding="utf-8")
    _git(["add", "."], repo)
    _git(["commit", "-m", "chore: init"], repo)
    (exp / "plan.json").write_text(
        '{"settings":{"task_prompt":"v1"},"amendments":[{"approved_opus_repeats":[1,2,3]}]}\n', encoding="utf-8"
    )
    assert run30.check_pre_run_clean_tree(repo, exp) is not None
    assert run30.check_pre_run_clean_tree(repo, exp, allow_plan_json=True) is None
    # An unrelated settings edit alongside the fallback amendment MUST be rejected
    (exp / "plan.json").write_text(
        '{"settings":{"task_prompt":"tampered"},"amendments":[{"approved_opus_repeats":[1,2,3]}]}\n', encoding="utf-8"
    )
    assert run30.check_pre_run_clean_tree(repo, exp, allow_plan_json=True) is not None


def test_pr357_grade_rejects_missing_rows_and_preserves_unchanged_grades_on_failure(tmp_path: Path, monkeypatch):
    """PR #357 review: default grade rejects predictions with no rows.jsonl; failed regrade keeps unchanged grades."""
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    monkeypatch.setattr(run30, "OUTPUT_DIR", out_dir)
    preds = out_dir / "predictions.jsonl"
    preds.write_text(
        json.dumps({"instance_id": "django__django-11133", "model_name_or_path": "study_a/claude-sonnet-5-5/U/r1", "model_patch": "diff"})
        + "\n",
        encoding="utf-8",
    )
    # Default predictions without rows.jsonl must be rejected (zero committed rows)
    ns_default = run30.argparse.Namespace(study="all", predictions=None, out=out_dir / "grades.json", meta=out_dir / "meta.json", workers=1, resume=True)
    assert run30.cmd_grade(PLAN, ns_default) == 2

    # Unchanged grades must survive if non-resume regrading fails on a container error
    key = "study_a/claude-sonnet-5-5/U/r1|django__django-11133"
    grades_path = out_dir / "grades.json"
    fp_path = out_dir / "grades.fingerprints.json"
    grades_path.write_text(json.dumps({key: True}), encoding="utf-8")
    fp_path.write_text(json.dumps({key: hashlib.sha256(b"diff").hexdigest()}), encoding="utf-8")
    meta_path = out_dir / "meta.json"
    meta_path.write_text(
        json.dumps(
            {
                "django__django-11133": {
                    "instance_id": "django__django-11133",
                    "repo": "django/django",
                    "base_commit": "abc",
                    "test_patch": "diff --git a/tests/t.py b/tests/t.py\n",
                    "FAIL_TO_PASS": "[]",
                    "PASS_TO_PASS": "[]",
                }
            }
        ),
        encoding="utf-8",
    )

    def boom(*a, **kw):
        raise subprocess.TimeoutExpired(cmd="docker", timeout=1)

    monkeypatch.setattr(run30.subprocess, "run", boom)
    ns_regrade = run30.argparse.Namespace(study="all", predictions=preds, out=grades_path, meta=meta_path, workers=1, resume=False)
    assert run30.cmd_grade(PLAN, ns_regrade) == 2
    assert json.loads(grades_path.read_text(encoding="utf-8"))[key] is True

    # Once a fresh scoped regrade succeeds, omitted predictions within that study are pruned while other studies survive
    omitted = "study_a/claude-sonnet-5-5/U/r2|django__django-11133"
    other = "study_b/claude-sonnet-5-5/P/r1|django__django-11133"
    grades_path.write_text(json.dumps({key: True, omitted: True, other: True}), encoding="utf-8")
    monkeypatch.setattr(
        run30.subprocess,
        "run",
        lambda *a, **kw: subprocess.CompletedProcess(a[0], 0, stdout="___EVAL_STARTED___\n", stderr=""),
    )
    ns_scoped = run30.argparse.Namespace(study="study_a", predictions=preds, out=grades_path, meta=meta_path, workers=1, resume=False)
    assert run30.cmd_grade(PLAN, ns_scoped) == 0
    pruned = json.loads(grades_path.read_text(encoding="utf-8"))
    assert key in pruned and other in pruned and omitted not in pruned
