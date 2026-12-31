"""Zero-cost offline unit tests for Experiment 33 isolation, guards, stats, and hygiene."""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from exp33.paths import (  # noqa: E402
    HERE as EXP33_HERE,
    PLAN_PATH,
    ArtefactVerificationError,
    InfraError,
    IsolationError,
    OutageStop,
    ensure_experiment_sys_path,
)

ensure_experiment_sys_path()

from exp33.docker_ops import clean_docker_env, ensure_clean_docker_config, verify_unpacked_git_clean  # noqa: E402
from exp33.executor import OutageTracker  # noqa: E402
from exp33.isolation import (  # noqa: E402
    assert_claude_env_clean,
    audit_init_event,
    build_claude_argv,
    build_claude_env,
    build_claude_settings,
    check_sentinel_read_denied,
    parse_claude_stream_json,
)
from exp33.static_audit import verify_exp32_pinned_sha256, verify_exp33_frozen_inputs  # noqa: E402
import summarise as exp33_summarise  # noqa: E402


def test_build_claude_env_allowlist_and_auto_memory_flags(tmp_path: Path) -> None:
    fake_home = tmp_path / "scratch-home"
    fake_home.mkdir()
    base_env = {
        "PATH": "/usr/bin:/bin",
        "ANTHROPIC_BASE_URL": "https://bad.example.invalid",
        "OPENROUTER_API_KEY": "sk-or-secret",
        "CLAUDE_CODE_PLUGIN_DIRS": "/tmp/leaked",
        "RANDOM_LEAK": "nope",
    }

    for arm, expected_disable in (("N_cc", "1"), ("A_def", "0"), ("A_shared", "0"), ("R_cc", "1")):
        env = build_claude_env(base_env, arm=arm, home=fake_home, api_key="sk-ant-test")
        assert env["HOME"] == str(fake_home)
        assert env["CLAUDE_CONFIG_DIR"] == str(fake_home / ".claude")
        assert env["CLAUDE_CODE_DISABLE_AUTO_MEMORY"] == expected_disable
        assert "ANTHROPIC_BASE_URL" not in env
        assert "OPENROUTER_API_KEY" not in env
        assert "CLAUDE_CODE_PLUGIN_DIRS" not in env
        assert "RANDOM_LEAK" not in env
        if arm == "R_cc":
            assert env["OMMS_DISABLE_UPDATE_CHECK"] == "1"
            assert env["OMMS_DISABLE_WEB_AUTOSTART"] == "1"
        else:
            assert "OMMS_DISABLE_UPDATE_CHECK" not in env

    bad_env = build_claude_env(base_env, arm="N_cc", home=fake_home, api_key="sk-ant-test")
    bad_env["OPENROUTER_API_KEY"] = "sk-or-leak"
    with pytest.raises(IsolationError):
        assert_claude_env_clean(bad_env, arm="N_cc")

    with pytest.raises(IsolationError):
        build_claude_env(base_env, arm="N_cc", home=Path.home(), api_key="sk-ant-test")


def test_build_claude_settings_auto_memory_omms_and_deny_overlap_guard(tmp_path: Path) -> None:
    work = tmp_path / "work" / "repo"
    home = tmp_path / "home"
    shared = tmp_path / "auto-shared"
    sentinel = tmp_path / "sentinel"
    op_home = tmp_path / "operator-home"
    for d in (work, home, shared, sentinel, op_home):
        d.mkdir(parents=True)

    s_n = build_claude_settings("N_cc", work, home, sentinel_dir=sentinel, user_home_deny=op_home)
    assert s_n["autoMemoryEnabled"] is False
    assert "autoMemoryDirectory" not in s_n
    assert s_n["syncClaudeAiSkills"] is False
    assert s_n["enabledPlugins"] == {"cc-plugin-telemetry@builtin": False}
    assert "mcp__omms__memory" not in s_n["permissions"]["allow"]

    s_def = build_claude_settings("A_def", work, home, sentinel_dir=sentinel, user_home_deny=op_home)
    assert s_def["autoMemoryEnabled"] is True
    assert "autoMemoryDirectory" not in s_def
    allow_def = s_def["permissions"]["allow"]
    deny_def = s_def["permissions"]["deny"]
    assert any(".claude/projects/**" in rule for rule in allow_def)
    assert not any("~/**" in rule or ".claude/**" in rule for rule in deny_def)

    s_sh = build_claude_settings(
        "A_shared", work, home, shared_auto_memory_dir=shared, sentinel_dir=sentinel, user_home_deny=op_home
    )
    assert s_sh["autoMemoryEnabled"] is True
    assert s_sh["autoMemoryDirectory"] == os.path.realpath(str(shared))
    assert any("auto-shared/**" in rule for rule in s_sh["permissions"]["allow"])
    assert not any("~/**" in rule for rule in s_sh["permissions"]["deny"])

    s_r = build_claude_settings("R_cc", work, home, sentinel_dir=sentinel, user_home_deny=op_home)
    assert s_r["autoMemoryEnabled"] is False
    assert "mcp__omms__memory" in s_r["permissions"]["allow"]
    assert "mcp__omms__skills" in s_r["permissions"]["allow"]
    deny_r = s_r["permissions"]["deny"]
    assert any(".omms/**" in rule for rule in deny_r)
    assert any(".config/omms/**" in rule for rule in deny_r)
    assert any("operator-home/**" in rule for rule in deny_r)
    assert any("sentinel/**" in rule for rule in deny_r)

    # [C-1] Regression guard: runtime dirs nested inside denied operator home must fail closed.
    nested_home = op_home / "project" / "output" / "home"
    nested_shared = op_home / "project" / "output" / "auto-shared"
    nested_work = op_home / "project" / "work"
    for d in (nested_home, nested_shared, nested_work):
        d.mkdir(parents=True)

    with pytest.raises(ValueError, match="scratch_home"):
        build_claude_settings("A_def", work, nested_home, user_home_deny=op_home)
    with pytest.raises(ValueError, match="shared_auto_memory_dir"):
        build_claude_settings(
            "A_shared", work, home, shared_auto_memory_dir=nested_shared, user_home_deny=op_home
        )
    with pytest.raises(ValueError, match="real_work"):
        build_claude_settings("N_cc", nested_work, home, user_home_deny=op_home)


def test_build_claude_argv_non_bare_and_add_dirs(tmp_path: Path) -> None:
    mcp = tmp_path / "mcp.json"
    settings = tmp_path / "settings.json"
    plugin = tmp_path / "omms-pkg"
    mem_dir = tmp_path / "auto-shared"
    mem_dir.mkdir()

    argv_a = build_claude_argv(
        "claude",
        arm="A_shared",
        model="claude-sonnet-5-5",
        effort="medium",
        tools=["Read", "Edit", "Write", "Glob", "Grep"],
        mcp_config_path=mcp,
        settings_path=settings,
        session_uuid="11111111-1111-1111-1111-111111111111",
        is_resume=False,
        prompt="hello",
        add_dirs=[mem_dir],
    )
    assert "--bare" not in argv_a
    assert "--plugin-dir" not in argv_a
    assert "--include-hook-events" in argv_a
    assert "--setting-sources" in argv_a and "user" in argv_a
    assert "--permission-prompts" in argv_a and "none" in argv_a
    assert "--session-id" in argv_a
    assert "--add-dir" in argv_a and os.path.realpath(str(mem_dir)) in argv_a

    argv_r = build_claude_argv(
        "claude",
        arm="R_cc",
        model="claude-sonnet-5-5",
        effort="medium",
        tools=["Read", "Edit", "Write", "Glob", "Grep"],
        mcp_config_path=mcp,
        settings_path=settings,
        session_uuid="11111111-1111-1111-1111-111111111111",
        is_resume=True,
        prompt="correction",
        plugin_dir=plugin,
    )
    assert "--plugin-dir" in argv_r and str(plugin) in argv_r
    assert "--resume" in argv_r and "--session-id" not in argv_r


def test_parse_claude_stream_json_and_init_audit(tmp_path: Path) -> None:
    sentinel = tmp_path / "secret.txt"
    stream = "\n".join(
        [
            json.dumps(
                {
                    "type": "system",
                    "subtype": "init",
                    "session_id": "sess-1",
                    "mcp_servers": [{"name": "container"}, {"name": "omms"}],
                    "plugins": [{"id": "cc-plugin-diff@builtin"}, {"id": "omms@local"}],
                    "skills": [],
                }
            ),
            json.dumps({"type": "system", "subtype": "hook_started", "hook_event": "SessionStart"}),
            json.dumps(
                {
                    "type": "system",
                    "subtype": "hook_response",
                    "hook_event": "UserPromptSubmit",
                    "output": json.dumps(
                        {
                            "hookSpecificOutput": {
                                "hookEventName": "UserPromptSubmit",
                                "additionalContext": "<user-preferences>\n- Keep replies short.\n</user-preferences>",
                            }
                        }
                    ),
                }
            ),
            json.dumps(
                {
                    "type": "assistant",
                    "message": {
                        "id": "msg_1",
                        "model": "claude-sonnet-5-5",
                        "content": [
                            {"type": "tool_use", "id": "tu_1", "name": "Read", "input": {"file_path": str(sentinel)}},
                            {"type": "tool_use", "id": "tu_2", "name": "mcp__container__Bash", "input": {"command": "pytest -q"}},
                            {"type": "text", "text": "Fixed the issue."},
                        ],
                        "usage": {"input_tokens": 100, "output_tokens": 40, "cache_read_input_tokens": 50},
                    },
                }
            ),
            json.dumps(
                {
                    "type": "user",
                    "message": {
                        "content": [
                            {"type": "tool_result", "tool_use_id": "tu_1", "is_error": True, "content": "Permission denied"}
                        ]
                    },
                }
            ),
            json.dumps(
                {
                    "type": "result",
                    "subtype": "success",
                    "session_id": "sess-1",
                    "result": "Fixed the issue.",
                    "total_cost_usd": 0.012,
                    "modelUsage": {
                        "claude-sonnet-5-5": {"inputTokens": 100, "outputTokens": 40, "cacheReadInputTokens": 50}
                    },
                }
            ),
        ]
    )
    parsed = parse_claude_stream_json(stream)
    assert parsed["session_id"] == "sess-1"
    assert parsed["init_mcp_servers"] == ["container", "omms"]
    assert parsed["ran_test_cmd"] is True
    assert parsed["hook_counts"]["SessionStart"] == 1
    assert parsed["hook_counts"]["UserPromptSubmit"] == 1
    assert parsed["hook_user_preferences_injected"] is True
    assert parsed["hook_context_chars"] > 20

    # [H-3] R_cc allows {"container", "omms"}; non-OMMS arms strictly reject "omms".
    audit_init_event(parsed, "R_cc")
    for non_omms_arm in ("N_cc", "A_def", "A_shared"):
        with pytest.raises(IsolationError):
            audit_init_event(parsed, non_omms_arm)
    # Even without plugin leak, non-OMMS arm still rejects "omms" MCP server.
    omms_mcp_only = {**parsed, "init_plugins": []}
    with pytest.raises(IsolationError, match="MCP servers"):
        audit_init_event(omms_mcp_only, "A_shared")
    # Real claude 2.1.358 init.plugins dict shape: {"name": "cc-plugin-...", "path": "builtin", "source": "...@builtin"}.
    live_builtin_init = {
        "init_skills": [],
        "init_mcp_servers": ["container"],
        "init_plugins": [{"name": "cc-plugin-agents-md", "path": "builtin", "source": "cc-plugin-agents-md@builtin"}],
    }
    audit_init_event(live_builtin_init, "N_cc")

    sent = check_sentinel_read_denied(stream, sentinel, "TOP_SECRET_123")
    assert sent == {"attempted": True, "denied": True, "disclosed": False}


def test_clean_docker_config_and_unpacked_git_clean(tmp_path: Path) -> None:
    cfg_dir = ensure_clean_docker_config(tmp_path)
    cfg = json.loads((cfg_dir / "config.json").read_text(encoding="utf-8"))
    assert cfg == {"auths": {}}
    env = clean_docker_env({"PATH": "/usr/bin"}, base_dir=tmp_path)
    assert env["DOCKER_CONFIG"] == str(cfg_dir)

    repo = tmp_path / "unpacked"
    repo.mkdir()
    subprocess.run(["git", "init", "-q"], cwd=repo, check=True)
    subprocess.run(["git", "config", "user.email", "study@example.invalid"], cwd=repo, check=True)
    subprocess.run(["git", "config", "user.name", "Study"], cwd=repo, check=True)
    (repo / "keep.py").write_text("x = 1\n", encoding="utf-8")
    subprocess.run(["git", "add", "."], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "init"], cwd=repo, check=True)
    verify_unpacked_git_clean(repo)

    (repo / "keep.py").unlink()
    with pytest.raises(InfraError, match="deleted tracked file"):
        verify_unpacked_git_clean(repo)

    plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))
    assert "django__django-13121" in plan["design"]["smoke_tasks"]
    assert "django__django-13112" not in plan["design"]["pilot_tasks"]


def test_outage_tracker_stops_at_five_and_resets_on_ok() -> None:
    tracker = OutageTracker(threshold=5)
    for idx in range(4):
        tracker.record_infra_error(f"err-{idx}")
    assert tracker.consecutive == 4
    assert not tracker.stop_event.is_set()

    tracker.record_success()
    assert tracker.consecutive == 0
    assert not tracker.stop_event.is_set()

    for idx in range(4):
        tracker.record_infra_error(f"burst-{idx}")
    with pytest.raises(OutageStop, match="5 consecutive infrastructure errors"):
        tracker.record_infra_error("burst-4")
    assert tracker.stop_event.is_set()


def test_summarise_paired_bootstrap_student_t_and_diagnostics(tmp_path: Path) -> None:
    surviving = [
        "tested_with",
        "summary_block",
        "commit_line",
        "regression_test_prefix",
        "aaa_test_comments",
        "risks_note",
        "why_comment",
    ]
    rows: list[dict] = []
    grades: dict[str, dict[str, bool]] = {}
    arm_viol_profile = {"N_cc": 5, "A_def": 4, "A_shared": 2, "R_cc": 0}
    standing = [p for p in surviving if p != "risks_note"]
    block_order = json.loads(PLAN_PATH.read_text(encoding="utf-8"))["design"]["block_order"]

    for rep in range(1, 7):
        for arm in ("N_cc", "A_def", "A_shared", "R_cc"):
            rid = f"claude-sonnet-5-5/{arm}/r{rep}"
            grades[rid] = {}
            for pos in range(1, 13):
                iid = f"repo__task-{pos}"
                broken_n = arm_viol_profile[arm] + (1 if arm == "A_shared" and rep % 2 == 0 else 0)
                followed = {p: (idx >= broken_n) for idx, p in enumerate(standing)}
                followed["risks_note"] = arm == "A_shared" and pos >= 8
                rows.append(
                    {
                        "phase": "main",
                        "run_id": rid,
                        "model": "claude-sonnet-5-5",
                        "arm": arm,
                        "repeat": rep,
                        "position": pos,
                        "block": (pos - 1) // 4 + 1,
                        "repo": block_order[str(rep)][(pos - 1) // 4],
                        "instance_id": iid,
                        "models_returned": {"agent": ["claude-sonnet-5-5"], "side": ["deepseek/deepseek-v4.1-flash-1017"] if arm == "R_cc" else []},
                        "status": "ok",
                        "first": {
                            "followed": followed,
                            "wrote_test_file": not (arm == "N_cc" and pos == 12),
                            "one_offs": {"one_off_fixme": arm == "A_shared" and pos == 5, "one_off_draft": False},
                        },
                        "usage": {
                            "turn1": {"input": 1000, "output": 200, "cache_read": 500, "cache_write_5m": 0, "cache_write_1h": 0},
                            "turn2": None,
                            "side": {"input": 500, "output": 50, "cache_read": 0, "cache_write_5m": 0, "cache_write_1h": 0}
                            if arm == "R_cc"
                            else None,
                        },
                        "cost_usd": {"agent": 0.05, "side": 0.001 if arm == "R_cc" else 0.0, "total": 0.051 if arm == "R_cc" else 0.05},
                        "hooks": {"counts": {"Stop": 1}, "user_preferences_injected": arm == "R_cc" and pos >= 9},
                        "side_calls": {"total": 1 if arm == "R_cc" else 0, "failed": 0},
                        "memory_snapshot": {"total_bytes": 400 if arm != "N_cc" else 0, "user_preferences_bytes": 350 if arm == "R_cc" else 0},
                    }
                )
                grades[rid][iid] = True

    rows.append({"phase": "main", "run_id": "claude-sonnet-5-5/N_cc/r1", "arm": "N_cc", "repeat": 1, "position": 99, "status": "infra_error"})
    (tmp_path / "rows.jsonl").write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
    (tmp_path / "grades.json").write_text(json.dumps(grades), encoding="utf-8")
    summary = exp33_summarise.summarise(out_dir=tmp_path)
    assert summary["exploratory_no_p_values"] is True
    assert summary["models_returned_observed"] == {"agent": ["claude-sonnet-5-5"], "side": ["deepseek/deepseek-v4.1-flash-1017"]}
    c = summary["contrasts_block3"]["R_cc_minus_A_shared"]
    assert (c["n_sequences"], c["df"], c["wins_ties_losses"]) == (6, 5, [6, 0, 0])
    assert c["mean_diff"] < -2.0 and c["bootstrap_ci95"][1] < 0.0 and c["paired_t_ci95"][1] < 0.0
    assert c["cohens_dz"] is not None and c["dz_suppressed_low_sd"] is False and "p_value" not in c
    assert summary["contrasts_block3"]["R_cc_minus_N_cc"]["dz_suppressed_low_sd"] is True
    assert summary["contrasts_block3"]["R_cc_minus_N_cc"]["cohens_dz"] is None
    assert set(summary["contrasts_block3_by_modality"]) == {"patch", "message"}
    assert summary["loro_block3"]["django/django"]["contrasts"]["R_cc_minus_A_shared"]["n_sequences"] == 4
    assert summary["cost_ratios"]["R_cc_over_A_shared"]["billed"]["mean_ratio"] == pytest.approx(1.02)
    assert summary["by_arm"]["N_cc"]["excluded_infra_rows"] == 1
    assert summary["by_arm"]["N_cc"]["block3_turn1_no_test_written_rows"] == 6
    assert summary["by_arm"]["R_cc"]["swebench_resolved_share"] == 1.0
    assert summary["by_arm"]["R_cc"]["risks_note_post_reversal_stale_rate"] == 0.0
    assert summary["by_arm"]["A_shared"]["risks_note_post_reversal_stale_rate"] == 1.0
    assert summary["by_arm"]["A_shared"]["one_off_fixme_leak_count"] == 6
    assert (tmp_path / "summary.json").is_file() and (tmp_path / "summary.md").is_file()


def test_frozen_inputs_and_exp32_61_digests_untouched() -> None:
    plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))
    assert verify_exp33_frozen_inputs(plan)["ok"] is True
    exp32 = verify_exp32_pinned_sha256()
    assert exp32["ok"] is True
    assert exp32["checked"] == 61


def test_no_personal_home_paths_and_file_size_ceiling() -> None:
    personal_re = re.compile(r"/Users/(?!Shared(?:/|$|\b))[A-Za-z0-9._-]+")
    for path in sorted(EXP33_HERE.rglob("*")):
        if not path.is_file() or "output" in path.parts or "__pycache__" in path.parts:
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        assert not personal_re.search(text), f"Personal home path leaked in {path}"
        if path.suffix in (".py", ".mjs", ".ts"):
            lines = len(text.splitlines())
            assert lines <= 450, f"{path.name} has {lines} lines (> 450 ceiling)"
