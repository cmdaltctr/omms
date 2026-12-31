"""Zero-cost offline integration tests for Experiment 33 (MCP, supervisor, launcher, retries)."""

from __future__ import annotations

import http.server
import json
import os
import stat
import subprocess
import sys
import threading
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from exp33.paths import (  # noqa: E402
    CC_MCP_SCRIPT,
    OUTPUT_DIR,
    PLAN_PATH,
    ArtefactVerificationError,
    InfraError,
    ensure_experiment_sys_path,
    node_bin,
)

ensure_experiment_sys_path()

from exp33 import executor as exp33_executor  # noqa: E402
from exp33.budget import BudgetManager  # noqa: E402
from exp33.global_guard import verify_global_omms_copies  # noqa: E402
from exp33.omms_install import assert_not_worktree_dist, ensure_omms_installed  # noqa: E402
from exp33.phases import record_or_verify_pre_main_manifest  # noqa: E402
from exp33.supervisor import OmmsWebSupervisor, SideModelRelay  # noqa: E402
from exp33.turn_runner import run_claude_turn  # noqa: E402


def test_container_bash_mcp_stdio_protocol() -> None:
    reqs = "\n".join(
        [
            json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2024-11-05"}}),
            json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}),
            json.dumps({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "Bash", "arguments": {"command": "echo hi"}}}),
        ]
    ) + "\n"
    proc = subprocess.run(
        [node_bin(), str(CC_MCP_SCRIPT)],
        input=reqs,
        capture_output=True,
        text=True,
        env={"PATH": os.environ.get("PATH", "/usr/bin:/bin")},
        timeout=15,
    )
    assert proc.returncode == 0, proc.stderr
    replies = [json.loads(ln) for ln in proc.stdout.splitlines() if ln.strip()]
    assert [r["id"] for r in replies] == [1, 2, 3]
    assert replies[0]["result"]["serverInfo"]["name"] == "container"
    assert [t["name"] for t in replies[1]["result"]["tools"]] == ["Bash"]
    assert replies[2]["result"]["isError"] is True
    assert "STUDY_CONTAINER is not set" in replies[2]["result"]["content"][0]["text"]


def test_verify_global_omms_copies_fails_on_mismatch(tmp_path: Path) -> None:
    pinned = tmp_path / "pinned"
    (pinned / "dist" / "cli").mkdir(parents=True)
    (pinned / "package.json").write_text(json.dumps({"version": "7.16.1"}), encoding="utf-8")
    (pinned / "dist" / "cli" / "index.js").write_text("console.log('pinned-7.16.1');\n", encoding="utf-8")

    # Matching global copy passes.
    good_global = tmp_path / "global-good"
    (good_global / "dist" / "cli").mkdir(parents=True)
    (good_global / "package.json").write_text(json.dumps({"version": "7.16.1"}), encoding="utf-8")
    (good_global / "dist" / "cli" / "index.js").write_text("console.log('pinned-7.16.1');\n", encoding="utf-8")
    res = verify_global_omms_copies(pinned, expected_version="7.16.1", candidate_roots=[good_global])
    assert res["ok"] is True
    assert len(res["global_copies_checked"]) == 1

    # Wrong version fails closed.
    bad_ver = tmp_path / "global-bad-ver"
    (bad_ver / "dist" / "cli").mkdir(parents=True)
    (bad_ver / "package.json").write_text(json.dumps({"version": "7.17.0"}), encoding="utf-8")
    (bad_ver / "dist" / "cli" / "index.js").write_text("console.log('pinned-7.16.1');\n", encoding="utf-8")
    with pytest.raises(ArtefactVerificationError, match="does not match pinned"):
        verify_global_omms_copies(pinned, expected_version="7.16.1", candidate_roots=[bad_ver])

    # Same version but different dist/cli/index.js SHA-256 fails closed.
    bad_sha = tmp_path / "global-bad-sha"
    (bad_sha / "dist" / "cli").mkdir(parents=True)
    (bad_sha / "package.json").write_text(json.dumps({"version": "7.16.1"}), encoding="utf-8")
    (bad_sha / "dist" / "cli" / "index.js").write_text("console.log('tampered');\n", encoding="utf-8")
    with pytest.raises(ArtefactVerificationError, match="does not match pinned"):
        verify_global_omms_copies(pinned, expected_version="7.16.1", candidate_roots=[bad_sha])


def _start_mock_openrouter() -> tuple[http.server.ThreadingHTTPServer, threading.Thread, int, list[dict]]:
    calls: list[dict] = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: object) -> None:
            return

        def do_POST(self) -> None:  # noqa: N802
            length = int(self.headers.get("Content-Length") or "0")
            raw = self.rfile.read(length).decode("utf-8", "replace")
            calls.append({"path": self.path, "bytes": len(raw)})
            reply = {
                "id": "mock-or-1",
                "model": "deepseek/deepseek-v4.1-flash-1017",
                "choices": [
                    {
                        "index": 0,
                        "message": {"role": "assistant", "content": '{"items":[]}'},
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 120, "completion_tokens": 12},
            }
            body = json.dumps(reply).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    return srv, thread, port, calls


def test_fake_claude_and_real_omms_supervisor_drain_roundtrip(tmp_path: Path) -> None:
    plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))
    installed = ensure_omms_installed(plan, OUTPUT_DIR, allow_download=True)
    pkg_dir = installed["pkg_dir"]
    assert_not_worktree_dist(pkg_dir / "dist" / "services" / "web-server.js")

    mock_srv, mock_thread, mock_port, mock_calls = _start_mock_openrouter()
    out_dir = tmp_path / "out"
    out_dir.mkdir()
    relay = SideModelRelay(out_dir, {"openrouter": f"http://127.0.0.1:{mock_port}/v1"})
    relay.start()

    scratch_home = tmp_path / "seq-home"
    for sub in (".claude/projects/demo", ".config/omms", ".local/share", ".local/state", ".cache", "tmp"):
        (scratch_home / sub).mkdir(parents=True, exist_ok=True)
    work = tmp_path / "work"
    work.mkdir()
    op_home = tmp_path / "op-home"
    op_home.mkdir()

    token, relay_url = relay.register_context(phase="test", run_id="test/R_cc/r1", arm="R_cc", position=1)
    sup = OmmsWebSupervisor(
        pkg_dir=pkg_dir,
        scratch_home=scratch_home,
        relay_url=relay_url,
        openrouter_api_key="sk-or-mock-key-not-real",
        log_path=tmp_path / "supervisor.log",
    )
    try:
        sup.start(health_timeout=30.0)
        # Invoke the EXACT `hooks/hooks.json` launcher command (`bin/omms-launch.mjs --at-least-own-version`).
        launcher_mjs = pkg_dir / "bin" / "omms-launch.mjs"
        fake_claude = tmp_path / "fake-claude.py"
        fake_claude.write_text(
            f"""#!{sys.executable}
import json, os, pathlib, subprocess
home = pathlib.Path(os.environ["HOME"])
sess = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
tpath = home / ".claude" / "projects" / "demo" / f"{{sess}}.jsonl"
tpath.write_text(
    json.dumps({{"type": "user", "uuid": "u1", "message": {{"role": "user", "content": "Always include Tested with:"}}}}) + "\\n" +
    json.dumps({{"type": "assistant", "uuid": "a1", "message": {{"role": "assistant", "content": [{{"type": "text", "text": "Done."}}]}}}}) + "\\n"
)
ret_in = json.dumps({{"session_id": sess, "cwd": os.getcwd(), "prompt": "fix bug"}})
p1 = subprocess.run(
    [{node_bin()!r}, {str(launcher_mjs)!r}, "--at-least-own-version", "claude-hook", "user-prompt-submit"],
    input=ret_in, text=True, capture_output=True, timeout=15,
)
assert p1.returncode == 0, p1.stderr
stop_in = json.dumps({{"session_id": sess, "cwd": os.getcwd(), "transcript_path": str(tpath), "last_assistant_message": "Done.", "stop_hook_active": False}})
p2 = subprocess.run(
    [{node_bin()!r}, {str(launcher_mjs)!r}, "--at-least-own-version", "claude-hook", "stop"],
    input=stop_in, text=True, capture_output=True, timeout=15,
)
assert p2.returncode == 0, p2.stderr
print(json.dumps({{"type": "system", "subtype": "init", "session_id": sess, "mcp_servers": [{{"name": "container"}}, {{"name": "omms"}}], "plugins": [{{"id": "omms@local"}}], "skills": []}}))
print(json.dumps({{"type": "system", "subtype": "hook_started", "hook_event": "UserPromptSubmit"}}))
print(json.dumps({{"type": "system", "subtype": "hook_response", "hook_event": "UserPromptSubmit", "output": p1.stdout.strip()}}))
print(json.dumps({{"type": "system", "subtype": "hook_started", "hook_event": "Stop"}}))
print(json.dumps({{"type": "assistant", "message": {{"id": "m1", "model": "claude-sonnet-5-5", "content": [{{"type": "text", "text": "Done."}}], "usage": {{"input_tokens": 50, "output_tokens": 10}}}}}}))
print(json.dumps({{"type": "result", "subtype": "success", "session_id": sess, "result": "Done.", "total_cost_usd": 0.0002, "modelUsage": {{"claude-sonnet-5-5": {{"inputTokens": 50, "outputTokens": 10}}}}}}))
""",
            encoding="utf-8",
        )
        fake_claude.chmod(fake_claude.stat().st_mode | stat.S_IXUSR)

        budget = BudgetManager(plan, out_dir)
        art = tmp_path / "art"
        art.mkdir()
        res = run_claude_turn(
            plan=plan,
            arm="R_cc",
            model="claude-sonnet-5-5",
            prompt="fix bug",
            session_uuid="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
            is_resume=False,
            tag="turn1",
            real_work=work,
            scratch_home=scratch_home,
            shared_auto_dir=None,
            art_dir=art,
            container_name="fake-container",
            api_key="sk-ant-fake",
            budget=budget,
            out_dir=out_dir,
            plugin_dir=pkg_dir,
            supervisor=sup,
            relay=relay,
            relay_token=token,
            user_home_deny=op_home,
            claude_executable=str(fake_claude),
        )
        assert res["clean"] is True
        assert res["parsed"]["init_mcp_servers"] == ["container", "omms"]
        assert res["parsed"]["hook_counts"]["UserPromptSubmit"] == 1
        assert res["parsed"]["hook_counts"]["Stop"] == 1
        assert len(mock_calls) >= 1
        side_log = out_dir / "side-model-calls.jsonl"
        assert side_log.is_file()
        assert len(side_log.read_text(encoding="utf-8").splitlines()) >= 1
    finally:
        sup.stop()
        relay.stop()
        mock_srv.shutdown()
        mock_srv.server_close()
        mock_thread.join(timeout=5)


def test_run_sequence_skips_supervisor_when_done_and_accumulates_failed_usd(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))
    plan["design"]["infra_retries"] = 1
    plan["settings"]["scratch_work_root"] = str(tmp_path / "scratch-root")
    out_dir = tmp_path / "out"
    out_dir.mkdir()
    budget = BudgetManager(plan, out_dir)
    seq = {
        "run_id": "claude-sonnet-5-5/R_cc/r1",
        "model": "claude-sonnet-5-5",
        "arm": "R_cc",
        "repeat": 1,
        "dir": out_dir / "seqs" / "R_cc-r1",
        "runtime_dir": tmp_path / "runtime" / "R_cc-r1",
        "tasks": [
            {
                "position": 1,
                "block": 1,
                "repo": "django/django",
                "task": {"instance_id": "django__django-13109", "problem_statement": "x"},
            }
        ],
    }

    # [C-2] When every task in the sequence is already done, supervisor must never start.
    class _FailSupervisor:
        def __init__(self, *args: object, **kwargs: object) -> None:
            raise AssertionError("OmmsWebSupervisor should not boot for completed sequence")

    monkeypatch.setattr(exp33_executor, "OmmsWebSupervisor", _FailSupervisor)
    written: list[dict] = []
    done = {("main", seq["run_id"], 1)}
    rows = exp33_executor.run_sequence(
        plan=plan,
        phase="main",
        seq=seq,
        prefs=[],
        surviving=[],
        done=done,
        budget=budget,
        keys={"ANTHROPIC_API_KEY": "sk-ant-x", "OPENROUTER_API_KEY": "sk-or-x"},
        out_dir=out_dir,
        cache=None,
        plugin_dir=tmp_path,
        relay=None,
        write_row_fn=lambda row, patch: written.append(row),
    )
    assert rows == []
    assert written == []

    # [M-1] Failed attempts must accumulate Turn 1 settled USD into `cost_usd.failed_attempts`.
    seq_n = {**seq, "run_id": "claude-sonnet-5-5/N_cc/r1", "arm": "N_cc", "runtime_dir": tmp_path / "runtime" / "N_cc-r1"}
    monkeypatch.setattr(exp33_executor, "RETRY_BACKOFF_SECONDS", (0,))

    def _failing_run_task(**kwargs: object) -> tuple[dict, str]:
        acc = kwargs.get("settled_usd_acc")
        if isinstance(acc, list):
            acc.append(0.025)
        raise InfraError("simulated turn2 outage")

    monkeypatch.setattr(exp33_executor, "run_task", _failing_run_task)
    monkeypatch.setattr(exp33_executor, "assert_clean_ancestors", lambda p: None)
    monkeypatch.setattr("exp33.snapshots.assert_clean_ancestors", lambda p: None)

    rows_fail = exp33_executor.run_sequence(
        plan=plan,
        phase="main",
        seq=seq_n,
        prefs=[],
        surviving=[],
        done=set(),
        budget=budget,
        keys={"ANTHROPIC_API_KEY": "sk-ant-x"},
        out_dir=out_dir,
        cache=None,
        plugin_dir=None,
        relay=None,
        write_row_fn=lambda row, patch: written.append(row),
    )
    assert len(rows_fail) == 1
    assert rows_fail[0]["status"] == "infra_error"
    assert rows_fail[0]["attempts"] == 2
    assert rows_fail[0]["cost_usd"]["failed_attempts"] == pytest.approx(0.05)


def test_pre_main_code_manifest_locks_and_detects_drift(tmp_path: Path) -> None:
    fake_exp = tmp_path / "exp"
    (fake_exp / "exp33").mkdir(parents=True)
    (fake_exp / "cc-harness").mkdir(parents=True)
    (fake_exp / "plan.json").write_text("{}", encoding="utf-8")
    (fake_exp / "run.py").write_text("x = 1\n", encoding="utf-8")
    (fake_exp / "exp33" / "mod.py").write_text("y = 2\n", encoding="utf-8")
    out = fake_exp / "output"
    first = record_or_verify_pre_main_manifest(out, exp_root=fake_exp)
    assert first["file_count"] == 3
    assert record_or_verify_pre_main_manifest(out, exp_root=fake_exp)["files"] == first["files"]
    (fake_exp / "exp33" / "mod.py").write_text("y = 99\n", encoding="utf-8")
    with pytest.raises(ArtefactVerificationError, match="drift detected"):
        record_or_verify_pre_main_manifest(out, exp_root=fake_exp)
