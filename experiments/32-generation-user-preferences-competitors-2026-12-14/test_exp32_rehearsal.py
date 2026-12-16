"""Offline unit tests for Experiment 32 rehearsal, vendor-line stripping, retry policy, and sweep recovery."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
EXP29_DIR = HERE.parent / "29-generation-user-persona-2026-12-08"
for _p in (str(HERE.parent), str(EXP29_DIR), str(HERE)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import rules  # noqa: E402
import run as exp32_run  # noqa: E402
import summarise as exp32_sum  # noqa: E402
from exp32 import sequence_runner  # noqa: E402
from exp32.guards import OutageGuard  # noqa: E402
from exp32.paths import AccountBlockStop, InfraError, ProviderUnavailableStop  # noqa: E402
from exp32.relay import SideModelRelay  # noqa: E402
from exp32.retry_policy import (  # noqa: E402
    ERROR_CLASS_ACCOUNT_BLOCK,
    ERROR_CLASS_TRANSIENT,
    classify_provider_error,
    compute_backoff_seconds,
    parse_retry_after_seconds,
)


def _load_plan() -> dict:
    return json.loads((HERE / "plan.json").read_text(encoding="utf-8"))


def _load_tasks() -> dict:
    return json.loads((HERE / "tasks.json").read_text(encoding="utf-8"))


def test_no_fallback_routes_and_no_provider_switch_helper():
    plan = _load_plan()
    for m in plan["design"]["models"]:
        assert "fallback_routes" not in (plan["models"][m] or {})
    assert not hasattr(exp32_run.RunnerContext, "try_switch_coding_provider")


def test_rehearsal_plan_uses_only_pilot_tasks_all_8_arms_and_reads_frozen_count(tmp_path: Path):
    plan = _load_plan()
    windows = _load_tasks()["repositories"]
    out_dir = tmp_path / "out"

    seqs = exp32_run.plan_exp32_sequences(
        "rehearsal",
        plan,
        windows,
        output_dir=out_dir,
        omms_ext=tmp_path / "omms.js",
        models_filter=["claude-sonnet-5-5"],
    )
    assert [s["arm"] for s in seqs] == ["N", "O", "R", "R0", "C1", "C2", "C1d", "C2d"]
    assert all(s["phase"] == "rehearsal" and s["repeat"] == 1 and s["correction"] is True for s in seqs)
    assert all(len(s["tasks"]) == 12 for s in seqs)
    assert all(str(s["dir"]).startswith(str(out_dir / "rehearsal")) for s in seqs)

    # Assert main tasks never appear, and assert fails loudly if a main task is smuggled in.
    exp32_run.assert_rehearsal_uses_only_pilot_tasks(seqs, windows)
    bad_seqs = json.loads(json.dumps(seqs, default=str))
    bad_seqs[0]["tasks"][0]["task"] = windows["django/django"]["main"][0]
    with pytest.raises(AssertionError, match="MAIN task"):
        exp32_run.assert_rehearsal_uses_only_pilot_tasks(bad_seqs, windows)

    # Reads exact surviving count from preferences-frozen.json (7), fails cleanly when missing.
    surviving = exp32_run.load_surviving_preferences("rehearsal")
    assert len(surviving) == 7
    with pytest.raises(RuntimeError, match="Pilot has not produced"):
        exp32_run.load_surviving_preferences("rehearsal", frozen_path=tmp_path / "missing.json")

    est = exp32_run.estimate_rehearsal_plan(plan, seqs, conventions_count=len(surviving))
    assert est["total_runs"] == 96
    assert est["remaining_runs"] == 96
    assert est["conventions_count"] == 7
    assert est["estimated_total_usd"] > 0.0
    assert "anthropic" in est["estimated_by_provider_usd"]
    assert "openrouter" in est["estimated_by_provider_usd"]


def test_error_classification_and_backoff_policy():
    # Transient errors
    c_429 = classify_provider_error("HTTP 429 Too Many Requests: requests per minute limit, Retry-After: 45")
    assert c_429["kind"] == ERROR_CLASS_TRANSIENT
    assert c_429["status_code"] == 429
    assert c_429["retry_after_seconds"] == 45.0

    c_503 = classify_provider_error('API error: {"error":{"code":503,"message":"This model is currently experiencing high demand."}}')
    assert c_503["kind"] == ERROR_CLASS_TRANSIENT
    assert c_503["status_code"] == 503

    c_529 = classify_provider_error("HTTP 529 overloaded_error")
    assert c_529["kind"] == ERROR_CLASS_TRANSIENT

    c_unknown = classify_provider_error("weird undocumented upstream glitch xyz")
    assert c_unknown["kind"] == ERROR_CLASS_TRANSIENT
    assert c_unknown["reason"] == "unknown_default_transient"

    # Account-level blocks
    for msg in (
        "HTTP 402 Payment Required: insufficient credits",
        "Your credit balance is too low to access the Anthropic API.",
        "Error 429: You exceeded your current quota, please check your plan and billing details.",
        "Monthly usage limit reached; spend cap exceeded.",
        "HTTP 401 Unauthorized: invalid_api_key",
        "API key has been revoked",
        "HTTP 403 Forbidden: billing disabled on this account",
    ):
        cls = classify_provider_error(msg)
        assert cls["kind"] == ERROR_CLASS_ACCOUNT_BLOCK, f"expected account_block for: {msg}"

    # Retry-After parsing and growing backoff
    assert parse_retry_after_seconds("Please try again in 2 minutes") == 120.0
    assert compute_backoff_seconds(1) == 30.0
    assert compute_backoff_seconds(2) == 60.0
    assert compute_backoff_seconds(3, retry_after_seconds=180.0) == 180.0
    assert compute_backoff_seconds(6) == 900.0
    assert compute_backoff_seconds(9) == 900.0
    assert compute_backoff_seconds(6, remaining_seconds=500.0) is None


def _make_fake_rctx(
    tmp_path: Path,
    plan: dict,
    *,
    phase: str = "rehearsal",
    sleeps: list[float] | None = None,
    clock: list[float] | None = None,
    real_clock: bool = False,
    outage_threshold: int = 5,
) -> tuple[exp32_run.RunnerContext, dict, Path]:
    out_dir = tmp_path / "out"
    out_dir.mkdir(parents=True, exist_ok=True)
    ledgers, overruns = exp32_run.open_ledgers(plan, out_dir)
    relay = SideModelRelay(out_dir, {"openrouter": "https://openrouter.ai/api/v1"})
    sleep_log = sleeps if sleeps is not None else []
    clock_box = clock if clock is not None else [0.0]

    def _sleep(sec: float) -> None:
        sleep_log.append(sec)
        clock_box[0] += sec

    rows_path = out_dir / "rehearsal" / "rows.jsonl" if phase == "rehearsal" else out_dir / "rows.jsonl"
    preds_path = out_dir / "rehearsal" / "predictions.jsonl" if phase == "rehearsal" else out_dir / "predictions.jsonl"
    rctx = exp32_run.RunnerContext(
        phase=phase,
        plan=plan,
        surviving=exp32_run.load_surviving_preferences("rehearsal"),
        ledgers=ledgers,
        overruns=overruns,
        done=set(),
        cache=None,
        keys={"ANTHROPIC_API_KEY": "test-dummy-not-a-key"},
        out_dir=out_dir,
        relay=relay,
        outage_guard=OutageGuard(outage_threshold, out_dir),
        rows_path=rows_path,
        predictions_path=preds_path,
        # `real_clock` passes None for both, exactly as `cmd_run_phase` does in a live run.
        sleep_fn=None if real_clock else _sleep,
        monotonic_fn=None if real_clock else (lambda: clock_box[0]),
    )
    seq_dir = out_dir / "rehearsal" / "claude-sonnet-5-5" / "N-r1"
    (seq_dir / "home").mkdir(parents=True, exist_ok=True)
    seq = {
        "phase": phase,
        "model": "claude-sonnet-5-5",
        "arm": "N",
        "repeat": 1,
        "run_id": f"{phase}/claude-sonnet-5-5/N/r1",
        "dir": seq_dir,
        "correction": True,
        "tasks": [
            {
                "position": 1,
                "block": 1,
                "repo": "django/django",
                "task": {"instance_id": "django__django-13109", "problem_statement": "Fix bug"},
            },
            {
                "position": 2,
                "block": 1,
                "repo": "django/django",
                "task": {"instance_id": "django__django-13112", "problem_statement": "Fix bug 2"},
            },
        ],
    }
    return rctx, seq, out_dir


def _ok_row(phase: str, seq: dict, pos: int) -> dict:
    return {
        "phase": phase,
        "run_id": seq["run_id"],
        "model": seq["model"],
        "coding_provider": "anthropic",
        "arm": seq["arm"],
        "repeat": 1,
        "position": pos,
        "block": 1,
        "repo": "django/django",
        "instance_id": f"django__django-1310{pos}",
        "status": "ok",
        "first": {"followed": {}, "broken": [], "ran_test_cmd": True},
        "final": {"followed": {}, "broken": [], "ran_test_cmd": True},
        "cost_usd": {"agent": 0.05, "side": 0.0, "side_by_provider": {}, "total": 0.05},
        "side_calls": {"total": 0, "failed": 0, "capture_outcomes": {}},
        "wall_seconds": {"turn1": 1.0, "turn2": None},
        "started_at": "2026-12-14T22:00:00Z",
    }


def test_transient_error_retries_same_vendor_then_succeeds(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EXP32_DISABLE_OS_NOTIFY", "1")
    plan = _load_plan()
    sleeps: list[float] = []
    clock = [0.0]
    rctx, seq, _ = _make_fake_rctx(tmp_path, plan, sleeps=sleeps, clock=clock)

    calls = {"n": 0}

    def fake_run_single_task(ctx, s, item, attempt, tally):
        calls["n"] += 1
        pos = item["position"]
        if pos == 1 and attempt == 1:
            raise InfraError("HTTP 429 rate_limit_error; Retry-After: 45")
        if pos == 1 and attempt == 2:
            raise InfraError("HTTP 503 service unavailable")
        return _ok_row("rehearsal", s, pos), "diff --git a/x b/x\n"

    monkeypatch.setattr(sequence_runner, "run_single_task", fake_run_single_task)
    ok = sequence_runner.run_sequence(rctx, seq)
    assert ok is True
    assert sleeps == [45.0, 60.0]
    assert calls["n"] == 4  # 3 attempts on pos 1 + 1 attempt on pos 2
    assert ("rehearsal", seq["run_id"], 1) in rctx.done
    assert ("rehearsal", seq["run_id"], 2) in rctx.done


def test_account_block_pauses_cleanly_alerts_topup_leaves_no_reservation_and_resumes(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("EXP32_DISABLE_OS_NOTIFY", "1")
    plan = _load_plan()
    sleeps: list[float] = []
    rctx, seq, out_dir = _make_fake_rctx(tmp_path, plan, sleeps=sleeps)
    marker_file = seq["dir"] / "home" / "state.txt"
    marker_file.write_text("before-pos2", encoding="utf-8")

    def fake_fail_pos2(ctx, s, item, attempt, tally):
        pos = item["position"]
        if pos == 1:
            marker_file.write_text("after-pos1", encoding="utf-8")
            return _ok_row("rehearsal", s, 1), ""
        # Mutate home state and reserve/settle to verify snapshot restore + zero stranded reservation
        marker_file.write_text("corrupted-pos2", encoding="utf-8")
        tickets = ctx.reserve(model=s["model"], arm=s["arm"], run_id=s["run_id"], position=2)
        ctx.settle(tickets, agent_provider="anthropic", agent_cost=0.0)
        raise InfraError("HTTP 402 Payment Required: Your credit balance is too low")

    monkeypatch.setattr(sequence_runner, "run_single_task", fake_fail_pos2)
    with pytest.raises(AccountBlockStop) as exc_info:
        sequence_runner.run_sequence(rctx, seq)

    assert exc_info.value.provider == "anthropic"
    assert sleeps == []  # did NOT retry an account-level block
    assert marker_file.read_text(encoding="utf-8") == "after-pos1"  # pre-task snapshot restored
    assert exp32_run.load_open_reservations(out_dir) == []  # zero stranded reservations
    assert rctx.ledgers["anthropic"].used == 0.0
    assert ("rehearsal", seq["run_id"], 1) in rctx.done
    assert ("rehearsal", seq["run_id"], 2) not in rctx.done  # no row written for blocked position

    alerts = [json.loads(ln) for ln in (out_dir / "alerts.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
    assert any("TOP-UP NEEDED" in a["message"] and "anthropic" in a["message"] for a in alerts)
    paused = exp32_run.load_paused_sequences(out_dir)
    assert paused[seq["run_id"]]["pause_reason"] == "account_block"
    assert paused[seq["run_id"]]["failed_position"] == 2

    # Simulate top-up after >2h and resume: MUST continue from position 2 (not restart from pos 1).
    paused[seq["run_id"]]["first_failure_at"] = "2026-12-14T18:00:00Z"
    exp32_run.save_paused_sequences(out_dir, paused)
    rctx.stop_event.clear()

    resumed_positions: list[int] = []

    def fake_resume(ctx, s, item, attempt, tally):
        resumed_positions.append(item["position"])
        return _ok_row("rehearsal", s, item["position"]), ""

    monkeypatch.setattr(sequence_runner, "run_single_task", fake_resume)
    assert sequence_runner.run_sequence(rctx, seq) is True
    assert resumed_positions == [2]
    assert ("rehearsal", seq["run_id"], 2) in rctx.done
    assert exp32_run.load_paused_sequences(out_dir) == {}


def test_transient_1h_limit_pauses_with_provider_unavailable_alert(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("EXP32_DISABLE_OS_NOTIFY", "1")
    plan = _load_plan()
    sleeps: list[float] = []
    clock = [0.0]
    rctx, seq, out_dir = _make_fake_rctx(tmp_path, plan, sleeps=sleeps, clock=clock)

    def always_503(ctx, s, item, attempt, tally):
        raise InfraError("HTTP 503 Service Unavailable")

    monkeypatch.setattr(sequence_runner, "run_single_task", always_503)
    with pytest.raises(ProviderUnavailableStop) as exc_info:
        sequence_runner.run_sequence(rctx, seq)

    assert exc_info.value.provider == "anthropic"
    assert sum(sleeps) < 3600.0 and len(sleeps) >= 6
    alerts = [json.loads(ln) for ln in (out_dir / "alerts.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
    assert any("PROVIDER UNAVAILABLE" in a["message"] and "anthropic" in a["message"] for a in alerts)
    paused = exp32_run.load_paused_sequences(out_dir)
    assert paused[seq["run_id"]]["pause_reason"] == "provider_unavailable"
    assert ("rehearsal", seq["run_id"], 1) not in rctx.done


def test_vendor_line_stripping_and_rehearsal_report(tmp_path: Path):
    plan = _load_plan()
    prefs = rules.load_preferences(HERE / "preferences.json")

    msg_with_hindsight = (
        "Fixed the bug.\n"
        "Tested with: pytest tests/test_x.py\n"
        "Suggested commit: fix: handle edge case\n"
        "Risks: none\n\n"
        "Summary:\n"
        "- Fixed null handling\n"
        "- Added regression test\n\n"
        "> 🧠 **From Hindsight memory (Conventions)** — Use Summary: with <= 3 bullets.\n"
        "> Continuation line of attribution.\n"
    )
    raw_grade = rules.grade("", msg_with_hindsight, None, prefs)
    assert raw_grade["summary_block"] is False  # trailing Hindsight blockquote broke summary_block

    stripped = exp32_sum.strip_vendor_lines(msg_with_hindsight)
    assert stripped["matched_count"] == 2
    assert "hindsight_attribution" in stripped["matched_rules"]
    clean_grade = rules.grade("", stripped["cleaned_message"], None, prefs)
    assert clean_grade["summary_block"] is True

    # Build minimal synthetic rehearsal dataset across R, R0, C1, C2 and verify report sections (a)-(f).
    out_dir = tmp_path / "output"
    reh_dir = out_dir / "rehearsal"
    reh_dir.mkdir(parents=True)
    art_dir = out_dir / "artefacts"
    art_dir.mkdir(parents=True)

    rows = []
    for arm in ("R", "R0", "C1", "C2"):
        for pos in (1, 9, 10):
            msg = msg_with_hindsight if (arm == "C1" and pos >= 9) else (
                "Fixed.\nTested with: pytest\nfix: bug\nRisks: none\n\nSummary:\n- Done\n"
            )
            mpath = art_dir / f"{arm}-pos{pos}-first.md"
            mpath.write_text(msg, encoding="utf-8")
            fg = rules.grade("", msg, None, prefs)
            fg["regression_test_prefix"] = arm == "R"
            fg["aaa_test_comments"] = arm == "R"
            fg["why_comment"] = True
            row = {
                "phase": "rehearsal",
                "run_id": f"rehearsal/claude-sonnet-5-5/{arm}/r1",
                "model": "claude-sonnet-5-5",
                "coding_provider": "anthropic",
                "arm": arm,
                "repeat": 1,
                "position": pos,
                "block": 1 if pos == 1 else 3,
                "repo": "django/django" if pos == 1 else "sphinx-doc/sphinx",
                "instance_id": f"inst-{pos}",
                "status": "ok",
                "first": {"followed": fg, "broken": [k for k, v in fg.items() if not v], "ran_test_cmd": True},
                "final": {"followed": fg, "broken": [], "ran_test_cmd": True},
                "correction_sent": pos == 1,
                "scripted_events": [],
                "usage": {"turn1": {"input": 1000, "output": 200, "cache_read": 0, "cache_write_5m": 0, "cache_write_1h": 0}, "turn2": None, "side": {"input": 100, "output": 50, "cache_read": 0, "cache_write_5m": 0, "cache_write_1h": 0}},
                "cost_usd": {"agent": 0.06, "side": 0.002, "side_by_provider": {"openrouter": 0.002}, "total": 0.062},
                "injected": {
                    "user_preferences_chars": 500 if (arm == "R" and pos >= 9) else 0,
                    "user_profile_chars": 0,
                    "system_prompt_bytes": 4000,
                    "competitor_source": "hindsight" if arm == "C1" else ("claude-mem" if arm == "C2" else None),
                    "competitor_memory_chars": 1200 if arm in ("C1", "C2") else 0,
                    "competitor_raw_chars": 1500 if arm in ("C1", "C2") else 0,
                },
                "side_calls": {"total": 10, "failed": 1 if arm == "C2" else 0, "capture_outcomes": {}},
                "wall_seconds": {"turn1": 12.5, "turn2": 5.0 if pos == 1 else None},
                "artefacts": {"message_first": str(mpath.relative_to(tmp_path)), "patch_first": ""},
                "started_at": f"2026-12-14T22:0{pos}:00Z",
            }
            if arm in ("R", "R0"):
                row["omms_diagnostics"] = {
                    "confirmed_rule_count_before": 6 if (arm == "R" and pos >= 9) else 0,
                    "confirmed_rule_count_after": 6 if arm == "R" else 0,
                    "user_preferences_injected": arm == "R" and pos >= 9,
                }
            if arm == "C1":
                row["competitor_diagnostics"] = {
                    "slug": "hindsight",
                    "stored_memories_count": 42,
                    "pages_present_count": 5,
                    "pages_present": ["Conventions and patterns"],
                }
            if arm == "C2":
                row["competitor_diagnostics"] = {"slug": "claude-mem", "stored_memories_count": 15}
                row["competitor_rules"] = {"suggestions_found": 4, "approved_count": 4, "active_rules_count": 4}
            rows.append(row)

    (reh_dir / "rows.jsonl").write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
    rc = exp32_sum.cmd_rehearsal_summary(plan, out_dir=out_dir, exp_dir=tmp_path, check_processes=False)
    assert rc == 0
    rep = json.loads((out_dir / "rehearsal-report.json").read_text(encoding="utf-8"))
    md = (out_dir / "rehearsal-report.md").read_text(encoding="utf-8")

    assert rep["rows_by_serving_provider"]["by_provider"] == {"anthropic": 12}
    assert len(rep["surviving_preferences"]) == 7
    assert len(rep["standing_preferences"]) == 6
    fr = rep["fault_report"]
    assert len(fr["a_broken_standing_by_arm_position"]["C1"]) == 3
    assert fr["b_convention_pass_rates_by_arm"]["why_comment"]["R"]["flag"] == "always_pass"
    assert fr["b_convention_pass_rates_by_arm"]["regression_test_prefix"]["R0"]["flag"] == "always_fail"
    # C1 had 2 Block 3 messages with trailing Hindsight attribution breaking summary_block; stripping fixes both!
    c1_va = fr["c_vendor_added_text"]["by_arm"]["C1"]
    assert c1_va["messages_with_vendor_lines"] == 2
    assert c1_va["delta_block3_stripped_minus_raw"] == -1.0
    assert fr["d_competitor_diagnostics_by_arm_position"]["C1"][0]["pages_present_count"] == 5
    assert fr["d_competitor_diagnostics_by_arm_position"]["C2"][0]["rules_approved"] == 4
    assert fr["e_omms_diagnostics_by_arm_position"]["R"][1]["user_preferences_injected"] is True
    assert fr["f_operations_and_health"]["by_arm"]["C2"]["side_call_failure_share"] == 0.1
    assert "## (c) Vendor-Added Text" in md


def test_sweep_stranded_reservations_recovers_actual_session_cost(tmp_path: Path):
    plan = _load_plan()
    out_dir = tmp_path / "out"
    ledgers, _ = exp32_run.open_ledgers(plan, out_dir)

    sess_dir = out_dir / "pilot" / "gemini-4-hydrogen" / "N-r1" / "sessions"
    sess_dir.mkdir(parents=True)
    sess_file = sess_dir / "2026-12-14T21-50-38-225Z_test-interrupted-sid.jsonl"
    sess_file.write_text(
        json.dumps(
            {
                "type": "message",
                "message": {
                    "role": "assistant",
                    "usage": {"input": 10000, "output": 1000, "cacheRead": 0, "cacheWrite": 0},
                },
            }
        )
        + "\n",
        encoding="utf-8",
    )

    t_or = ledgers["openrouter"].reserve(3.0)
    t_all = ledgers[None].reserve(3.0)
    exp32_run.save_open_reservations(
        out_dir,
        [
            {
                "key": "openrouter",
                "ticket": t_or,
                "run_id": "pilot/gemini-4-hydrogen/N/r1",
                "position": 9,
                "reserved_usd": 3.0,
                "call_started": True,
                "at": "2026-12-14T21:50:38Z",
            },
            {
                "key": "__all__",
                "ticket": t_all,
                "run_id": "pilot/gemini-4-hydrogen/N/r1",
                "position": 9,
                "reserved_usd": 3.0,
                "call_started": True,
                "at": "2026-12-14T21:50:38Z",
            },
        ],
    )

    swept = exp32_run.sweep_stranded_reservations(
        ledgers,
        out_dir,
        rate_card=plan["rate_card"],
        side_model_key=plan["settings"]["side_model"]["model"],
    )
    expected_usd = (10000 * 1.5 + 1000 * 7.5) / 1_000_000.0  # 0.0225
    assert len(swept) == 2
    assert all(s["resolution"] == "recovered_from_session" for s in swept)
    assert abs(ledgers["openrouter"].used - expected_usd) < 1e-9
    assert abs(ledgers[None].used - expected_usd) < 1e-9


def test_none_clocks_run_a_real_retry_through_run_sequence(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Regression: cmd_run_phase passes None clocks; the retry path then called None (rehearsal 2026-12-14)."""
    monkeypatch.setenv("EXP32_DISABLE_OS_NOTIFY", "1")
    rctx, seq, _ = _make_fake_rctx(tmp_path, _load_plan(), real_clock=True)
    monkeypatch.setattr(sequence_runner, "compute_backoff_seconds", lambda *a, **k: 0.01)
    calls = {"n": 0}

    def flaky(ctx, s, item, attempt, tally):
        calls["n"] += 1
        if item["position"] == 1 and attempt == 1:
            raise InfraError("HTTP 429 rate_limit_error: Number of concurrent connections has exceeded your rate limit")
        return _ok_row("rehearsal", s, item["position"]), ""

    monkeypatch.setattr(sequence_runner, "run_single_task", flaky)
    assert sequence_runner.run_sequence(rctx, seq) is True
    assert calls["n"] == 3  # the failed attempt, its retry, then position 2


def test_backoff_wait_wakes_as_soon_as_another_sequence_requests_a_stop(tmp_path: Path):
    """M7: a live backoff must not hold shutdown for the whole pause (up to 15 minutes)."""
    import threading
    import time

    rctx, _, _ = _make_fake_rctx(tmp_path, _load_plan(), real_clock=True)
    threading.Timer(0.1, rctx.stop_event.set).start()
    started = time.monotonic()
    assert rctx.wait(60.0) is True
    assert time.monotonic() - started < 5.0


def test_outage_stop_fires_through_run_sequence_for_unrecognised_faults_only(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    """B4: `record_infra_failure` was never called, so OutageStop (E7) could not fire."""
    from exp32.paths import OutageStop

    monkeypatch.setenv("EXP32_DISABLE_OS_NOTIFY", "1")
    plan = _load_plan()
    fault = "docker exec failed: container vanished"
    assert classify_provider_error(fault)["reason"] == "unknown_default_transient"

    rctx, seq, out_dir = _make_fake_rctx(tmp_path / "a", plan, outage_threshold=3)
    calls = {"n": 0}

    def always_broken(ctx, s, item, attempt, tally):
        calls["n"] += 1
        raise InfraError(fault)

    monkeypatch.setattr(sequence_runner, "run_single_task", always_broken)
    with pytest.raises(OutageStop):
        sequence_runner.run_sequence(rctx, seq)
    assert calls["n"] == 3
    assert rctx.stop_event.is_set()
    manifest = json.loads((out_dir / "outage-attempt-1" / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["consecutive_infra_errors"] == 3
    assert manifest["trigger_position"] == 1
    assert rctx.done == set()  # no row is written for the broken position

    # Recognised provider errors follow the one-hour same-vendor retry window, not the outage guard.
    rctx2, seq2, out2 = _make_fake_rctx(tmp_path / "b", plan, outage_threshold=3)
    n2 = {"n": 0}

    def rate_limited_then_ok(ctx, s, item, attempt, tally):
        n2["n"] += 1
        if item["position"] == 1 and attempt <= 4:
            raise InfraError("HTTP 429 rate_limit_error")
        return _ok_row("rehearsal", s, item["position"]), ""

    monkeypatch.setattr(sequence_runner, "run_single_task", rate_limited_then_ok)
    assert sequence_runner.run_sequence(rctx2, seq2) is True
    assert not (out2 / "outage-attempt-1").exists()

    # A success between two unrecognised faults resets the count.
    rctx3, seq3, out3 = _make_fake_rctx(tmp_path / "c", plan, outage_threshold=3)

    def two_faults_per_position(ctx, s, item, attempt, tally):
        if attempt <= 2:
            raise InfraError(fault)
        return _ok_row("rehearsal", s, item["position"]), ""

    monkeypatch.setattr(sequence_runner, "run_single_task", two_faults_per_position)
    assert sequence_runner.run_sequence(rctx3, seq3) is True
    assert not (out3 / "outage-attempt-1").exists()


def test_probe_plan_uses_only_pilot_tasks_and_guard_rejects_a_main_task(tmp_path: Path):
    """B1: the Hydrogen probe ran two MAIN tasks because the probe plan read the main window."""
    from exp32 import arms_config

    plan = _load_plan()
    windows = _load_tasks()["repositories"]
    main_ids = {r["instance_id"] for sp in windows.values() for r in sp["main"]}
    pilot_ids = {r["instance_id"] for sp in windows.values() for r in sp["pilot"]}

    seqs = exp32_run.plan_exp32_sequences(
        "probe",
        plan,
        windows,
        output_dir=tmp_path / "out",
        omms_ext=tmp_path / "omms.js",
    )
    assert seqs
    used = {t["task"]["instance_id"] for s in seqs for t in s["tasks"]}
    assert used and used <= pilot_ids
    assert used.isdisjoint(main_ids)

    bad = json.loads(json.dumps([{**seqs[0], "dir": str(seqs[0]["dir"])}], default=str))
    bad[0]["tasks"][0]["task"]["instance_id"] = sorted(main_ids)[0]
    with pytest.raises(Exception, match="Probe"):
        arms_config.assert_probe_uses_only_pilot_tasks(bad, windows)


def test_allocate_free_port_never_hands_the_same_port_to_two_threads():
    """M7: three parallel sequences start competitor daemons at the same moment."""
    import concurrent.futures

    from exp32 import host_utils

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        ports = list(pool.map(lambda _i: host_utils.allocate_free_port(), range(64)))
    assert len(set(ports)) == len(ports)


def test_paused_sequences_file_survives_concurrent_saves(tmp_path: Path):
    """M7: a fixed `.tmp` name let two threads clobber each other's half-written file."""
    import concurrent.futures

    out_dir = tmp_path / "out"
    out_dir.mkdir()

    def save(i: int) -> None:
        for n in range(25):
            exp32_run.save_paused_sequences(out_dir, {f"run-{i}": {"n": n, "pad": "x" * 4000}})
            assert isinstance(exp32_run.load_paused_sequences(out_dir), dict)

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(save, range(6)))
    final = json.loads((out_dir / "paused-sequences.json").read_text(encoding="utf-8"))
    assert len(final) == 1
    assert not list(out_dir.glob(".paused-sequences.json.*.tmp"))


def test_crash_recovery_charges_turn2_only_and_keeps_coding_cost_off_the_side_ledger(tmp_path: Path):
    """M7: a Turn 2 crash stranded the full reservation; a side ticket was charged coding-model cost."""
    import datetime
    import os

    from exp32 import budget

    plan = _load_plan()
    rate = plan["rate_card"]
    out_dir = tmp_path / "out"
    sessions = out_dir / "rehearsal" / "claude-sonnet-5-5" / "N-r1" / "sessions"
    sessions.mkdir(parents=True)
    now_dt = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0)
    t1 = now_dt - datetime.timedelta(seconds=300)  # Turn 1 started the session file
    opened = now_dt - datetime.timedelta(seconds=60)  # the Turn 2 reservation opened later

    def stamp(dt: datetime.datetime) -> str:
        return dt.strftime("%Y-%m-%dT%H:%M:%S.000Z")

    def assistant(dt: datetime.datetime, tokens_in: int) -> str:
        usage = {"input": tokens_in, "output": 100, "cacheRead": 0, "cacheWrite": 0}
        return json.dumps({"timestamp": stamp(dt), "message": {"role": "assistant", "usage": usage}})

    sfile = sessions / f"{t1.strftime('%Y-%m-%dT%H-%M-%S')}-000Z_01a276cb-e978-760c-b3ab-04ad0984cfb2.jsonl"
    sfile.write_text(
        assistant(t1 + datetime.timedelta(seconds=5), 900_000) + "\n"  # Turn 1, already settled
        + assistant(opened + datetime.timedelta(seconds=10), 1_000) + "\n",  # Turn 2, interrupted
        encoding="utf-8",
    )
    os.utime(sfile, None)

    base = {
        "run_id": "rehearsal/claude-sonnet-5-5/N/r1",
        "model": "claude-sonnet-5-5",
        "position": 3,
        "session_dir": str(sessions),
        "opened_at": stamp(opened),
    }
    turn2_only = float(
        rules_price([{"input": 1_000, "output": 100, "cache_read": 0, "cache_write_5m": 0, "cache_write_1h": 0}], rate)
    )
    agent_cost, meta = budget.recover_session_cost_usd(out_dir, {**base, "key": "anthropic"}, rate_card=rate)
    assert meta["requests"] == 1
    assert agent_cost == pytest.approx(turn2_only)

    side_rec = {**base, "key": "openrouter", "role": "side"}
    side_cost, _ = budget.recover_session_cost_usd(out_dir, side_rec, rate_card=rate)
    assert side_cost == 0.0  # no side call was recorded, and no coding-model cost leaks in

    # `reserve()` labels each ticket, so the sweep can tell a side ticket from a coding ticket.
    rctx, seq, live_out = _make_fake_rctx(tmp_path / "live", plan)
    rctx.reserve(model="claude-sonnet-5-5", arm="R", run_id=seq["run_id"], position=1)
    roles = {r["key"]: r["role"] for r in exp32_run.load_open_reservations(live_out)}
    assert roles == {"__all__": "agent", "anthropic": "agent", "openrouter": "side"}

    total, _ = budget.recover_session_cost_usd(out_dir, {**base, "key": "__all__"}, rate_card=rate)
    assert total == pytest.approx(turn2_only)


def rules_price(reqs: list[dict], rate: dict) -> float:
    import runlib

    return runlib.price(reqs, "claude-sonnet-5-5", rate)


def test_memory_step_failures_are_counted_apart_from_http_failures(tmp_path: Path):
    """B3 / M5: HTTP 200 hid Hindsight reflect timeouts, page-refresh crashes and unsettled drains."""
    from exp32 import e10_accounting

    log = tmp_path / "competitor-hindsight.log"
    log.write_text(
        "2026-12-15 00:12:18,416 - INFO - hindsight_api.engine.memory_engine - "
        "[REFLECT exp32-se-23413-63f26e] Cancelled after 15.0s: client disconnected\n"
        "2026-12-15 00:13:35,406 - ERROR - hindsight_api.engine.memory_engine - Task execution failed: "
        "refresh_mental_model, error: OutputTooLongError: LLM output exceeded token limits\n"
        "    raise OutputTooLongError(\n",
        encoding="utf-8",
    )
    hs = e10_accounting.compute_row_memory_step_failures(hs_ops_sync={"settled": False}, hs_log_path=log)
    assert (hs["hindsight_ops_unsettled"], hs["hindsight_reflect_timeouts"], hs["hindsight_output_too_long"]) == (1, 1, 1)
    assert hs["total"] == 3 and hs["any_failed"] is True

    cm = e10_accounting.compute_row_memory_step_failures(
        cm_rules_sync={"refresh_trigger_status": 202, "refresh_state": "failed", "refresh_error": "schema"},
    )
    assert cm["claude_mem_refresh_failed"] == 1
    clean = e10_accounting.compute_row_memory_step_failures(
        hs_ops_sync={"settled": True},
        cm_rules_sync={"refresh_trigger_status": 202, "refresh_state": "completed"},
    )
    assert clean["total"] == 0

    def row(failures: dict | None) -> dict:
        side = {"total": 10, "failed": 0}
        if failures is not None:
            side["memory_step_failures"] = failures
        return {"side_calls": side}

    rows = [row(hs), row(clean), row(clean), row(clean), row(clean)]
    health = e10_accounting.aggregate_e10_health(rows, 0.10)
    assert health["side_call_failure_share"] == 0.0  # the HTTP view alone still shows nothing wrong
    assert health["memory_step_failed_cells"] == 1
    assert health["memory_step_failure_cell_share"] == 0.2
    assert health["degraded_e10"] is True
    assert e10_accounting.aggregate_e10_health([row(clean)] * 5, 0.10)["degraded_e10"] is False


def test_snapshot_omms_preferences_reads_markdown_rules(tmp_path: Path):
    """Regression: the rehearsal report showed 0 confirmed rules while user-preferences.md held 6."""
    from exp32 import position_diagnostics

    data = tmp_path / "home" / ".omms" / "data"
    data.mkdir(parents=True)
    (data / "user-preferences.md").write_text(
        "# User preferences\n\n## Confirmed\n\n- [p1] A. (support: 3 sessions)\n- [p2] B. (support: 2 sessions)\n\n"
        "## Candidates\n\n- [p8] C. (support: 1 session)\n\n## Retired\n\n- [p6] D. (support: 3 sessions)\n",
        encoding="utf-8",
    )
    snap = position_diagnostics.snapshot_omms_preferences(tmp_path)
    assert snap["confirmed_rule_count"] == 2
    assert snap["candidate_rule_count"] == 1
    assert snap["source"] == "home/.omms/data/user-preferences.md"


def test_concurrent_connections_429_short_initial_backoff_and_runner_loop(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    """Concurrent-connection 429s start short (15s, 30s, 60s), then follow the normal schedule."""
    msg = (
        'API error: 429 {"type":"error","error":{"type":"rate_limit_error",'
        '"message":"Number of concurrent connections has exceeded your rate limit. Please try again later."}}'
    )
    cls = classify_provider_error(msg)
    assert cls["kind"] == ERROR_CLASS_TRANSIENT
    assert cls["status_code"] == 429
    assert cls["reason"] == "http_429_concurrent_connections"

    expected = [15.0, 30.0, 60.0, 120.0, 300.0, 600.0, 900.0, 900.0]
    got = [compute_backoff_seconds(i, error_reason=cls["reason"]) for i in range(1, 9)]
    assert got == expected

    # Verify runner loop applies the short schedule end-to-end on the same vendor.
    monkeypatch.setenv("EXP32_DISABLE_OS_NOTIFY", "1")
    plan = _load_plan()
    sleeps: list[float] = []
    clock = [0.0]
    rctx, seq, _ = _make_fake_rctx(tmp_path, plan, sleeps=sleeps, clock=clock)

    def fake_concurrent_429(ctx, s, item, attempt, tally):
        pos = item["position"]
        if pos == 1 and attempt <= 4:
            raise InfraError(msg)
        return _ok_row("rehearsal", s, pos), ""

    monkeypatch.setattr(sequence_runner, "run_single_task", fake_concurrent_429)
    assert sequence_runner.run_sequence(rctx, seq) is True
    assert sleeps == [15.0, 30.0, 60.0, 120.0]


def test_probe_decision_uses_rehearsal_rows_for_missing_sonnet_cells(tmp_path: Path):
    """When probe rows exist only for Hydrogen, probe-decision uses Sonnet rehearsal rows."""
    plan = _load_plan()
    out_dir = tmp_path / "out"
    (out_dir / "rehearsal").mkdir(parents=True)

    probe_rows = [
        {
            "phase": "probe",
            "model": "gemini-4-hydrogen",
            "coding_provider": "google",
            "arm": a,
            "status": "ok",
            "cost_usd": {"agent": 0.25, "side_by_provider": {"openrouter": 0.002}},
        }
        for a in ("N", "O", "R", "R0", "C1", "C2")
    ]
    rehearsal_rows = [
        {
            "phase": "rehearsal",
            "model": "claude-sonnet-5-5",
            "coding_provider": "anthropic",
            "arm": a,
            "status": "ok",
            "cost_usd": {"agent": 0.05, "side_by_provider": {"openrouter": 0.001}},
        }
        for a in ("N", "O", "R", "R0", "C1", "C2", "C1d", "C2d")
    ]
    (out_dir / "rows.jsonl").write_text("\n".join(json.dumps(r) for r in probe_rows) + "\n", encoding="utf-8")
    (out_dir / "rehearsal" / "rows.jsonl").write_text(
        "\n".join(json.dumps(r) for r in rehearsal_rows) + "\n", encoding="utf-8"
    )

    rc = exp32_run.cmd_probe_decision(plan, out_dir=out_dir)
    assert rc == 0
    rep = json.loads((out_dir / "probe-report.json").read_text(encoding="utf-8"))
    assert rep["decision"] == "full_design"
    assert rep["cost_sample_sources"]["claude-sonnet-5-5"]["source"] == "rehearsal"
    assert rep["cost_sample_sources"]["claude-sonnet-5-5"]["rows"] == 8
    assert rep["cost_sample_sources"]["gemini-4-hydrogen"]["source"] == "probe"
    assert rep["cost_sample_sources"]["gemini-4-hydrogen"]["rows"] == 6
    # 576 Sonnet runs * $0.05 * 1.25 = $36.00 (proves rehearsal $0.05 was used, not fallback $0.065 -> $46.80).
    assert rep["selected"]["projected_by_provider_usd"]["anthropic"] == 36.0


def test_e10_ignores_recovered_warning_otl_and_wires_into_rehearsal_report(tmp_path: Path):
    """B3/M5: recovered WARNING OutputTooLongError retries are not failures; rehearsal report wires E10."""
    from exp32 import e10_accounting, rehearsal_report

    warn_only = tmp_path / "warn-only.log"
    warn_only.write_text(
        "2026-12-15 00:12:18,416 - WARNING - hindsight_api.engine.reflect - "
        "LLM error on iteration 1: hindsight_api.OutputTooLongError: retrying\n",
        encoding="utf-8",
    )
    assert e10_accounting.inspect_hindsight_log_failures(warn_only) == {
        "reflect_timeouts": 0,
        "output_too_long_errors": 0,
    }

    real_fail = tmp_path / "real-fail.log"
    real_fail.write_text(
        "2026-12-15 00:12:18,416 - WARNING - hindsight_api.engine.reflect - "
        "LLM error on iteration 1: hindsight_api.OutputTooLongError: retrying\n"
        "2026-12-15 00:13:35,406 - ERROR - hindsight_api.engine.memory_engine - "
        "Task execution failed: refresh_mental_model, error: OutputTooLongError: token limit\n",
        encoding="utf-8",
    )
    assert e10_accounting.inspect_hindsight_log_failures(real_fail)["output_too_long_errors"] == 1

    # Rehearsal report must flag degraded_e10 on memory-step failures even when HTTP failures are 0.
    plan = _load_plan()
    out_dir = tmp_path / "out"
    (out_dir / "rehearsal").mkdir(parents=True)
    frozen = json.loads((HERE / "preferences-frozen.json").read_text(encoding="utf-8"))["preferences"]
    row = _ok_row("rehearsal", {"model": "claude-sonnet-5-5", "arm": "C1", "repeat": 1, "run_id": "rehearsal/claude-sonnet-5-5/C1/r1"}, 1)
    row["first"] = {"followed": {pid: True for pid in frozen}, "broken": [], "ran_test_cmd": True}
    row["side_calls"] = {
        "total": 10,
        "failed": 0,
        "memory_step_failures": {
            "total": 1,
            "any_failed": True,
            "hindsight_ops_unsettled": 1,
            "hindsight_reflect_timeouts": 0,
            "hindsight_output_too_long": 0,
            "claude_mem_refresh_failed": 0,
            "claude_mem_rules_sync_errors": 0,
        },
    }
    row["cost_usd"] = {"agent": 0.05, "side": 0.01, "total": 0.06}
    (out_dir / "rehearsal" / "rows.jsonl").write_text(json.dumps(row) + "\n", encoding="utf-8")
    report = rehearsal_report.build_rehearsal_report(plan, out_dir=out_dir, check_processes=False)
    c1_health = report["fault_report"]["f_operations_and_health"]["by_arm"]["C1"]
    assert c1_health["side_call_failure_share"] == 0.0
    assert c1_health["memory_step_failed_cells"] == 1
    assert c1_health["degraded_e10"] is True


def test_claude_mem_refresh_failed_state_sets_refresh_ok_false(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    """M5: claude-mem returning state='failed' with empty error must still set refresh_ok=False."""
    from exp32 import e10_accounting, host_utils, tool_claude_mem

    def fake_http(url: str, *, method: str = "GET", body=None, timeout: float = 15.0):
        if url.endswith("/api/processing-status"):
            return 200, {"isProcessing": False, "queueDepth": 0}
        if url.endswith("/api/work-view/refresh") and method == "POST":
            return 202, {"state": "failed", "error": None}
        if url.endswith("/api/work-view") and method == "GET":
            return 200, {"rules": []}
        return 200, {}

    monkeypatch.setattr(host_utils, "_http_json_request", fake_http)
    res = tool_claude_mem.refresh_and_approve_claude_mem_rules(
        "http://127.0.0.1:19999",
        tmp_path,
        queue_timeout_seconds=1.0,
        refresh_timeout_seconds=2.0,
    )
    assert res["refresh_state"] == "failed"
    assert res["refresh_ok"] is False
    msf = e10_accounting.compute_row_memory_step_failures(cm_rules_sync=res)
    assert msf["claude_mem_refresh_failed"] == 1
    assert msf["any_failed"] is True


def test_outage_stop_triggers_on_local_competitor_timeout_and_phase_exits_4(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    """B4: local competitor daemon timeout triggers OutageStop (with alert) and cmd_run_phase exits 4."""
    from exp32 import phase_runner
    from exp32.paths import OutageStop

    monkeypatch.setenv("EXP32_DISABLE_OS_NOTIFY", "1")
    plan = _load_plan()
    rctx, seq, out_dir = _make_fake_rctx(tmp_path / "outage", plan, outage_threshold=2)

    def local_timeout(ctx, s, item, attempt, tally):
        # Message matches retry_policy's timeout regex, so without local_fault=True it bypassed OutageStop.
        raise InfraError("Timed out after 240s waiting for hindsight health", local_fault=True)

    monkeypatch.setattr(sequence_runner, "run_single_task", local_timeout)
    with pytest.raises(OutageStop):
        sequence_runner.run_sequence(rctx, seq)
    alerts = [json.loads(ln) for ln in (out_dir / "alerts.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
    assert any(a.get("title") == "OUTAGE STOP" for a in alerts)

    # Also verify cmd_run_phase converts OutageStop into exit code 4.
    from exp32 import omms_install

    monkeypatch.setattr(phase_runner, "sweep_containers", lambda: None)
    monkeypatch.setattr(omms_install, "ensure_omms_installed", lambda p, o, allow_download=True: {"extension_js": tmp_path / "omms.js"})
    monkeypatch.setattr(omms_install, "prepare_shared_embedding_cache", lambda p, o: tmp_path / "cache")
    monkeypatch.setattr(phase_runner.runlib, "resolve_credentials", lambda provs, env, sdir: ({p: "dummy" for p in provs}, {p: "env" for p in provs}))
    monkeypatch.setattr(
        phase_runner,
        "execute_barriered_sequences",
        lambda *a, **kw: (_ for _ in ()).throw(OutageStop("2 consecutive local faults")),
    )
    out2 = tmp_path / "phase_out"
    out2.mkdir()
    rc = phase_runner.cmd_run_phase(
        "rehearsal",
        plan,
        model_filter="claude-sonnet-5-5",
        out_dir=out2,
        skip_commit_gate=True,
    )
    assert rc == 4


def test_parallel_stop_preserves_account_block_over_sibling_abort(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    """M7: under max_workers=3, sibling threads waking on stop_event must not mask AccountBlockStop as BudgetStop."""
    import threading

    from exp32.paths import AccountBlockStop

    monkeypatch.setenv("EXP32_DISABLE_OS_NOTIFY", "1")
    plan = _load_plan()
    rctx, seq0, _out = _make_fake_rctx(tmp_path / "par", plan)
    seqs = []
    for arm in ("N", "O", "R"):
        s = {**seq0, "arm": arm, "run_id": f"rehearsal/claude-sonnet-5-5/{arm}/r1", "dir": tmp_path / "par" / arm}
        s["dir"].mkdir(parents=True, exist_ok=True)
        seqs.append(s)

    block_done = threading.Event()

    def run_task(ctx, s, item, attempt, tally):
        if s["arm"] == "O":
            # Trigger AccountBlockStop (exit 6).
            raise InfraError("HTTP 402 insufficient credit balance")
        # Sibling N (submitted first!) waits until stop_event is set, then tries to reserve().
        block_done.wait(timeout=3.0)
        ctx.reserve(model=s["model"], arm=s["arm"], run_id=s["run_id"], position=item["position"])
        return _ok_row("rehearsal", s, item["position"]), ""

    orig_request_stop = rctx.request_stop

    def spy_request_stop(exc):
        orig_request_stop(exc)
        block_done.set()

    monkeypatch.setattr(rctx, "request_stop", spy_request_stop)
    monkeypatch.setattr(sequence_runner, "run_single_task", run_task)
    with pytest.raises(AccountBlockStop):
        sequence_runner.execute_barriered_sequences(rctx, seqs, max_workers=3)


def test_turn2_subsecond_crash_and_reserve_side_crash_recovery(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    """M7: sub-second Turn 2 crash never double-charges Turn 1; reserve_side recovers without a Pi session."""
    import datetime
    import os

    from exp32 import budget, pi_runner

    plan = _load_plan()
    rate = plan["rate_card"]
    side_model = plan["settings"]["side_model"]["model"]

    # 1. Sub-second Turn 1 -> Turn 2 gap (0.2s): Turn 1's 900k request must NOT be double-charged.
    out_dir = tmp_path / "subsec"
    sessions = out_dir / "rehearsal" / "claude-sonnet-5-5" / "N-r1" / "sessions"
    sessions.mkdir(parents=True)
    now_dt = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0)
    t1_ts = now_dt - datetime.timedelta(milliseconds=200)
    t2_opened = now_dt
    t2_ts = now_dt + datetime.timedelta(seconds=2)

    def ms_stamp(dt: datetime.datetime) -> str:
        return dt.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"

    def asst(dt: datetime.datetime, tokens_in: int) -> str:
        usage = {"input": tokens_in, "output": 100, "cacheRead": 0, "cacheWrite": 0}
        return json.dumps({"timestamp": ms_stamp(dt), "message": {"role": "assistant", "usage": usage}})

    sfile = sessions / f"{t1_ts.strftime('%Y-%m-%dT%H-%M-%S')}-000Z_11111111-2222-3333-4444-555555555555.jsonl"
    sfile.write_text(asst(t1_ts, 900_000) + "\n" + asst(t2_ts, 2_000) + "\n", encoding="utf-8")
    os.utime(sfile, None)

    rec = {
        "key": "anthropic",
        "role": "agent",
        "run_id": "rehearsal/claude-sonnet-5-5/N/r1",
        "model": "claude-sonnet-5-5",
        "position": 1,
        "session_dir": str(sessions),
        "opened_at": t2_opened.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "prior_request_count": 1,
    }
    expected_t2 = float(
        rules_price([{"input": 2_000, "output": 100, "cache_read": 0, "cache_write_5m": 0, "cache_write_1h": 0}], rate)
    )
    recovered, meta = budget.recover_session_cost_usd(out_dir, rec, rate_card=rate, side_model_key=side_model)
    assert meta["requests"] == 1
    assert recovered == pytest.approx(expected_t2)

    # 2. reserve_side() crash with NO Pi session file: recovers from side-model-calls.jsonl and keeps role='side'.
    rctx, seq, side_out = _make_fake_rctx(tmp_path / "side_crash", plan)
    side_tickets = rctx.reserve_side(run_id=seq["run_id"], position=1, side_provider="openrouter")
    rctx.mark_call_started(side_tickets)
    # Append one side-model call after the reservation opened (zero Pi sessions exist in side_out).
    side_usage = {"input": 50_000, "output": 5_000, "cache_read": 0, "cache_write_5m": 0, "cache_write_1h": 0}
    (side_out / "side-model-calls.jsonl").write_text(
        json.dumps(
            {
                "at": t2_opened.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "run_id": seq["run_id"],
                "position": 1,
                "provider": "openrouter",
                "requested_model": side_model,
                "usage": side_usage,
            }
        )
        + "\n",
        encoding="utf-8",
    )
    import runlib

    expected_side = float(runlib.price([side_usage], side_model, rate, long_prompt=False))
    swept = budget.sweep_stranded_reservations(
        rctx.ledgers, side_out, rate_card=rate, side_model_key=side_model
    )
    by_key = {e["key"]: e for e in swept}
    assert by_key["openrouter"]["resolution"] == "recovered_from_session"
    assert by_key["openrouter"]["role"] == "side"
    assert by_key["openrouter"]["settled_usd"] == pytest.approx(expected_side)
    assert rctx.ledgers["openrouter"].used == pytest.approx(expected_side)

    # 3. pi_runner BaseException path settles agent and side costs on their own ledgers separately.
    rctx3, seq3, out3 = _make_fake_rctx(tmp_path / "kb", plan)
    seq3 = {**seq3, "arm": "R", "dir": tmp_path / "kb" / "seq"}
    (seq3["dir"] / "sessions").mkdir(parents=True)
    art3 = tmp_path / "kb" / "art"
    art3.mkdir(parents=True)

    def interrupt_after_side(*args, **kwargs):
        rctx3.relay._records.append(
            {
                "run_id": seq3["run_id"],
                "position": 1,
                "provider": "openrouter",
                "requested_model": side_model,
                "usage": side_usage,
            }
        )
        raise KeyboardInterrupt("simulated ctrl-c")

    monkeypatch.setattr(pi_runner.subprocess, "run", interrupt_after_side)
    with pytest.raises(KeyboardInterrupt):
        pi_runner.execute_pi_turn(
            rctx3,
            seq3,
            position=1,
            turn_num=1,
            work_dir=tmp_path / "kb",
            container_name="fake",
            base_commit="abc",
            prompt="hello",
            session_id=None,
            extensions=[],
            extra_env={},
            side_provider="openrouter",
            art_dir=art3,
        )
    assert rctx3.ledgers["anthropic"].used == pytest.approx(0.0)
    assert rctx3.ledgers["openrouter"].used == pytest.approx(expected_side)
    assert rctx3.ledgers[None].used == pytest.approx(expected_side)
