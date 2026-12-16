"""Free competitor commands: cache warming, process sweeps, and offline start/Pi-load checks."""

from __future__ import annotations

import http.server
import json
import os
import shutil
import subprocess
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any

import runlib

from exp32 import host_utils, process_lifecycle
from exp32.competitor_session import CompetitorSession
from exp32.competitor_registry import build_adapter, competitor_health_timeout
from exp32.paths import OUTPUT_DIR, fail, pi_bin


def cmd_sweep_competitors(*, out_dir: Path = OUTPUT_DIR, force: bool = False) -> int:
    """Find and stop any leftover scratch competitor processes under `out_dir` (free)."""
    lock = None if force else runlib.try_lock(out_dir / "runner.lock")
    if not force and lock is None:
        return fail("Another runner process holds output/runner.lock (pass --force to sweep anyway).")
    try:
        res = process_lifecycle.sweep_competitor_processes(out_dir)
        summary = {
            "out_dir": str(out_dir),
            "found_count": len(res["found"]),
            "killed_count": len(res["killed"]),
            "remaining_count": len(res["remaining"]),
            "pids": [int(r["pid"]) for r in res["found"]],
        }
        print(json.dumps(summary, indent=2))
        return 0
    finally:
        if lock is not None:
            lock.close()


def cmd_warm_competitor(
    *,
    slug: str = "primary",
    force: bool = False,
    out_dir: Path = OUTPUT_DIR,
) -> int:
    """Pre-download local competitor models and embedded DB binaries into a shared read-only cache."""
    slugs = ("claude-mem", "hindsight") if slug == "primary" else (slug,)
    tools_root = out_dir / "tools"
    for s in slugs:
        receipt = build_adapter(s, tools_root=tools_root).warm(force=force)
        print(json.dumps(receipt, indent=2))
    return 0


def _start_offline_side_stub() -> tuple[http.server.ThreadingHTTPServer, str, list[str]]:
    """Start an isolated loopback OpenAI-compatible stub so boot/load probes make zero external LLM calls."""
    seen_requests: list[str] = []
    req_lock = threading.Lock()

    class _StubHandler(http.server.BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            return

        def do_GET(self) -> None:  # noqa: N802
            with req_lock:
                seen_requests.append(f"GET {self.path}")
            payload = json.dumps(
                {
                    "object": "list",
                    "data": [{"id": "deepseek/deepseek-v4.1-flash-1017", "object": "model"}],
                }
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def do_POST(self) -> None:  # noqa: N802
            length = int(self.headers.get("Content-Length") or "0")
            if length > 0:
                self.rfile.read(length)
            with req_lock:
                seen_requests.append(f"POST {self.path}")
            payload = json.dumps(
                {
                    "id": "chatcmpl-offline-stub",
                    "object": "chat.completion",
                    "model": "deepseek/deepseek-v4.1-flash-1017",
                    "choices": [
                        {
                            "index": 0,
                            "message": {"role": "assistant", "content": "ok"},
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
                }
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _StubHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/v1", seen_requests


def _verify_pi_rpc_offline_load(
    pi_exe: str,
    *,
    extensions: list[str],
    cwd: Path,
    env: dict[str, str],
    timeout_s: float = 45.0,
) -> dict[str, Any]:
    """Prove `pi --mode rpc` loads `extensions` offline with zero coding-model API calls."""
    argv = [
        pi_exe,
        "--mode",
        "rpc",
        "--no-session",
        "--no-extensions",
        *[tok for ext in extensions for tok in ("-e", ext)],
    ]
    proc = subprocess.run(
        argv,
        cwd=cwd,
        env=env,
        input='{"id":"chk-1","type":"get_state"}\n',
        capture_output=True,
        text=True,
        errors="replace",
        timeout=timeout_s,
    )
    rpc_resp: dict[str, Any] | None = None
    for ln in (proc.stdout or "").splitlines():
        stripped = ln.strip()
        if not stripped.startswith("{"):
            continue
        try:
            parsed = json.loads(stripped)
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict) and parsed.get("id") == "chk-1":
            rpc_resp = parsed
            break

    ok = (
        proc.returncode == 0
        and rpc_resp is not None
        and rpc_resp.get("type") == "response"
        and rpc_resp.get("command") == "get_state"
        and rpc_resp.get("success") is True
    )
    err_tail = host_utils.redact_log_secrets(
        ((proc.stderr or "") + "\n" + (proc.stdout or "")).strip()[-1000:],
        extra_secrets=("sk-or-dummy-offline-check",),
    )
    return {
        "ok": ok,
        "returncode": proc.returncode,
        "rpc_command": rpc_resp.get("command") if rpc_resp else None,
        "rpc_success": rpc_resp.get("success") if rpc_resp else None,
        "error_tail": "" if ok else err_tail,
    }


def _check_one_competitor(
    plan: dict,
    slug: str,
    *,
    out_dir: Path,
) -> dict[str, Any]:
    tools_root = out_dir / "tools"
    adapter = build_adapter(slug, tools_root=tools_root)
    arm = "C1" if slug == "hindsight" else "C2"
    seq_dir = out_dir / "check-competitor" / slug
    process_lifecycle.terminate_processes_for_paths([seq_dir])
    if seq_dir.exists():
        shutil.rmtree(seq_dir)
    home_dir = seq_dir / "home"
    work_dir = seq_dir / "work" / "django__django"
    work_dir.mkdir(parents=True, exist_ok=True)
    (seq_dir / "sessions").mkdir(parents=True, exist_ok=True)
    (home_dir / ".pi" / "agent").mkdir(parents=True, exist_ok=True)

    subprocess.run(["git", "init", "-q"], cwd=work_dir, check=True, timeout=30)
    subprocess.run(["git", "config", "user.email", "study-user@example.invalid"], cwd=work_dir, check=True, timeout=30)
    subprocess.run(["git", "config", "user.name", "Exp32 Offline Check"], cwd=work_dir, check=True, timeout=30)
    (work_dir / "README.md").write_text("offline check\n", encoding="utf-8")
    subprocess.run(["git", "add", "README.md"], cwd=work_dir, check=True, timeout=30)
    subprocess.run(["git", "commit", "-q", "-m", "chore: init"], cwd=work_dir, check=True, timeout=30)

    stub_srv, stub_base_url, stub_requests = _start_offline_side_stub()
    session: CompetitorSession | None = None
    log_path = seq_dir / f"competitor-{slug}.log"
    timeout_s = competitor_health_timeout(plan, slug)
    t0 = time.monotonic()
    startup_seconds = 0.0
    health_res: dict[str, Any] = {"ok": False, "detail": "not started"}
    pi_res: dict[str, Any] = {"ok": False}
    verified_settings: dict[str, Any] = {}
    extra_checks: dict[str, Any] = {}
    error_msg: str | None = None

    try:
        default_cfg = adapter.config_for(
            "vendor_default",
            seq_dir=seq_dir,
            block=1,
            repo="django/django",
            side_relay_url=stub_base_url,
        )
        session = adapter.start(
            arm=arm,
            mode="cross_repo",
            seq_dir=seq_dir,
            block=1,
            repo="django/django",
            side_relay_url=stub_base_url,
            extra_keys={"OPENROUTER_API_KEY": "sk-or-dummy-offline-check"},
            health_timeout_seconds=timeout_s,
            log_path=log_path,
        )
        startup_seconds = round(time.monotonic() - t0, 3)
        health_res = adapter.health_check(session)
        if not health_res.get("ok"):
            raise RuntimeError(f"health_check failed after start: {health_res}")

        port = session.metadata.get("port")
        if slug == "hindsight":
            c1_json = json.loads((home_dir / ".hindsight" / "coding-agent.json").read_text(encoding="utf-8"))
            c1d_json = next(iter(default_cfg["files"].values()))
            verified_settings = {
                "C1_bankId": c1_json.get("bankId"),
                "C1_apiUrl": c1_json.get("apiUrl"),
                "C1_autoInject": c1_json.get("autoInject"),
                "C1_retainSessions": c1_json.get("retainSessions"),
                "C1_autoSeed": c1_json.get("autoSeed"),
                "C1_codebaseSurvey": c1_json.get("codebaseSurvey"),
                "C1_gitIngest": c1_json.get("gitIngest"),
                "C1_pageTriggerType": c1_json.get("pageTriggerType"),
                "C1_autoUpdate": c1_json.get("autoUpdate"),
                "C1d_bankIdTemplate": c1d_json.get("bankIdTemplate"),
                "C1d_autoInject": c1d_json.get("autoInject"),
                "C1d_retainSessions": c1d_json.get("retainSessions"),
                "C1d_autoSeed": c1d_json.get("autoSeed"),
                "C1d_codebaseSurvey": c1d_json.get("codebaseSurvey"),
                "C1d_gitIngest": c1d_json.get("gitIngest"),
                "C1d_pageTriggerType": c1d_json.get("pageTriggerType"),
                "C1d_autoUpdate": c1d_json.get("autoUpdate"),
            }
            if (
                c1_json.get("bankId") != "exp32-seq"
                or c1_json.get("autoInject") != "reflect"
                or c1_json.get("retainSessions") is not True
                or c1_json.get("autoSeed") is not True
                or c1_json.get("codebaseSurvey") is not True
                or c1_json.get("gitIngest") != "message"
                or c1_json.get("pageTriggerType") != "auto-refresh"
                or c1d_json.get("bankIdTemplate") != "coding-agent::{gitProject}"
                or c1d_json.get("autoInject") != "reflect"
                or c1d_json.get("retainSessions") is not True
                or c1d_json.get("autoSeed") is not True
                or c1d_json.get("codebaseSurvey") is not True
                or c1d_json.get("gitIngest") != "message"
                or "pageTriggerType" in c1d_json
                or any(dead in c1_json for dead in ("autoRecall", "autoRetain", "hindsightApiUrl", "apiPort"))
                or any(dead in c1d_json for dead in ("autoRecall", "autoRetain", "hindsightApiUrl", "apiPort"))
            ):
                raise RuntimeError(f"Hindsight source-verified settings violated: {verified_settings}")
        elif slug == "claude-mem":
            c2_json = json.loads((home_dir / ".claude-mem" / "settings.json").read_text(encoding="utf-8"))
            c2d_json = next(iter(default_cfg["files"].values()))
            verified_settings = {
                "C2_CLAUDE_MEM_PROJECT_ENVIRONMENTS": c2_json.get("CLAUDE_MEM_PROJECT_ENVIRONMENTS"),
                "C2_CLAUDE_MEM_RULES_INJECT_MODE": c2_json.get("CLAUDE_MEM_RULES_INJECT_MODE"),
                "C2_CLAUDE_MEM_WORK_VIEW_AUTO_REFRESH": c2_json.get("CLAUDE_MEM_WORK_VIEW_AUTO_REFRESH"),
                "C2_CLAUDE_MEM_WORK_VIEW_AGENT": c2_json.get("CLAUDE_MEM_WORK_VIEW_AGENT"),
                "C2_CLAUDE_MEM_WORK_VIEW_COPY_PROVIDER": c2_json.get("CLAUDE_MEM_WORK_VIEW_COPY_PROVIDER"),
                "C2d_CLAUDE_MEM_PROJECT_ENVIRONMENTS": c2d_json.get("CLAUDE_MEM_PROJECT_ENVIRONMENTS"),
                "C2d_CLAUDE_MEM_CONTEXT_PROJECTS": c2d_json.get("CLAUDE_MEM_CONTEXT_PROJECTS"),
                "C2d_CLAUDE_MEM_RULES_INJECT_MODE": c2d_json.get("CLAUDE_MEM_RULES_INJECT_MODE"),
                "C2d_CLAUDE_MEM_WORK_VIEW_AGENT": c2d_json.get("CLAUDE_MEM_WORK_VIEW_AGENT"),
            }
            if (
                "exp32-seq" not in str(c2_json.get("CLAUDE_MEM_PROJECT_ENVIRONMENTS") or "")
                or c2_json.get("CLAUDE_MEM_RULES_INJECT_MODE") != "smart"
                or c2_json.get("CLAUDE_MEM_WORK_VIEW_AGENT") != "api"
                or c2d_json.get("CLAUDE_MEM_PROJECT_ENVIRONMENTS") != "[]"
                or c2d_json.get("CLAUDE_MEM_CONTEXT_PROJECTS") != "current"
                or c2d_json.get("CLAUDE_MEM_RULES_INJECT_MODE") != "file"
            ):
                raise RuntimeError(f"claude-mem source-verified settings violated: {verified_settings}")
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/readiness", timeout=5) as r_resp:
                readiness_body = json.loads(r_resp.read().decode("utf-8"))
            with urllib.request.urlopen(
                f"http://127.0.0.1:{port}/api/sessions/native-prompt-capability", timeout=5
            ) as c_resp:
                cap_body = json.loads(c_resp.read().decode("utf-8"))
            extra_checks = {"readiness": readiness_body, "native_prompt_capability": cap_body}
            if readiness_body.get("status") != "ready" or cap_body.get("dynamicRules") != 1:
                raise RuntimeError(f"claude-mem readiness/capability check failed: {extra_checks}")

        pi_exe = pi_bin()
        pi_env = {
            "HOME": str(home_dir),
            "XDG_CACHE_HOME": str(home_dir / ".cache"),
            "XDG_CONFIG_HOME": str(home_dir / ".config"),
            "XDG_DATA_HOME": str(home_dir / ".local" / "share"),
            "PATH": host_utils.build_isolated_path(
                pi_exe,
                host_utils.resolve_tool_binary("bun"),
                host_utils.resolve_tool_binary("node"),
                host_utils.resolve_tool_binary("uvx"),
            ),
            "LANG": os.environ.get("LANG", "en_GB.UTF-8"),
            **session.env,
        }
        pi_res = _verify_pi_rpc_offline_load(
            pi_exe,
            extensions=session.extensions,
            cwd=work_dir,
            env=pi_env,
        )
        if not pi_res.get("ok"):
            raise RuntimeError(f"Pi offline extension load failed: {pi_res}")

        if slug == "hindsight":
            diag_file = home_dir / ".hindsight" / "coding-agents-logs" / "diag.jsonl"
            if diag_file.is_file():
                diag_rows = [
                    json.loads(ln)
                    for ln in diag_file.read_text(encoding="utf-8", errors="replace").splitlines()
                    if ln.strip()
                ]
                extra_checks["diag_events"] = [
                    {
                        "event": r.get("event"),
                        "bank": r.get("bank"),
                        "noAnswer": r.get("noAnswer"),
                    }
                    for r in diag_rows
                ]
    except Exception as exc:
        error_msg = host_utils.redact_log_secrets(str(exc), extra_secrets=("sk-or-dummy-offline-check",))
    finally:
        try:
            if session is not None:
                adapter.stop(session)
            else:
                process_lifecycle.terminate_processes_for_paths([home_dir, seq_dir])
        finally:
            stub_srv.shutdown()
            stub_srv.server_close()

    leftovers = process_lifecycle.list_processes_for_paths([home_dir, seq_dir])
    ok = (
        error_msg is None
        and bool(health_res.get("ok"))
        and bool(pi_res.get("ok"))
        and len(leftovers) == 0
    )
    return {
        "slug": slug,
        "arm": arm,
        "ok": ok,
        "startup_seconds": startup_seconds,
        "health_timeout_seconds": timeout_s,
        "port": session.metadata.get("port") if session else None,
        "health": health_res,
        "pi_offline_rpc": pi_res,
        "source_verified_settings": verified_settings,
        "extra_checks": extra_checks,
        "offline_stub_requests": list(stub_requests),
        "leftover_processes": leftovers,
        "log_path": str(log_path),
        "error": error_msg,
    }


def cmd_check_competitor(
    plan: dict,
    *,
    slug: str = "primary",
    out_dir: Path = OUTPUT_DIR,
) -> int:
    """Start competitor in a scratch home, verify HTTP health + offline Pi load, stop, and assert zero leftovers."""
    lock = runlib.try_lock(out_dir / "runner.lock")
    if lock is None:
        return fail("Another runner process holds output/runner.lock.")
    try:
        process_lifecycle.sweep_competitor_processes(out_dir)
        slugs = ("hindsight", "claude-mem") if slug == "primary" else (slug,)
        all_ok = True
        for s in slugs:
            res = _check_one_competitor(plan, s, out_dir=out_dir)
            print(json.dumps(res, indent=2))
            if not res["ok"]:
                all_ok = False
        return 0 if all_ok else 2
    finally:
        lock.close()
