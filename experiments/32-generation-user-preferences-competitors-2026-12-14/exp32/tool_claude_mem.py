"""claude-mem v17.4.1 competitor adapter, queue drain, and My Work rules approval."""

from __future__ import annotations

import json
import shutil
import subprocess
import time
import urllib.error
from pathlib import Path
from typing import Any

from exp32 import host_utils, process_lifecycle
from exp32.competitor_base import CompetitorAdapter
from exp32.competitor_meta import CompetitorStartError


class ClaudeMemAdapter(CompetitorAdapter):
    slug = "claude-mem"
    default_health_timeout = 90.0

    def _extra_unresolved_gaps(self, meta: dict[str, Any], tdir: Path) -> list[str]:
        worker_rel = meta.get("worker_relpath")
        if not worker_rel or not (tdir / str(worker_rel)).is_file():
            return [f"not_installed:{tdir / str(worker_rel or 'worker-service.cjs')}"]
        return []

    def _warm_tool(
        self,
        root: Path,
        cdir: Path,
        receipt_path: Path,
        *,
        force: bool,
    ) -> dict[str, Any] | None:
        uv_cache = cdir / "uv-cache"
        uv_python = cdir / "uv-python"
        chroma_onnx = cdir / "chroma-onnx-models"
        if not force and receipt_path.is_file() and chroma_onnx.is_dir():
            return json.loads(receipt_path.read_text(encoding="utf-8"))

        cdir.mkdir(parents=True, exist_ok=True)
        host_utils._set_tree_writable(chroma_onnx, True)
        uv_cache.mkdir(parents=True, exist_ok=True)
        uv_python.mkdir(parents=True, exist_ok=True)

        uvx_bin = host_utils.resolve_tool_binary("uvx")
        uv_offline_ok = False
        if uvx_bin:
            warm_home = cdir / "warm-home"
            if warm_home.exists():
                shutil.rmtree(warm_home)
            warm_home.mkdir(parents=True, exist_ok=True)
            uvx_prefix = [
                uvx_bin,
                "--python",
                "3.13",
                "--with",
                "onnxruntime>=1.20",
                "--with",
                "protobuf<7",
                "--with",
                "chromadb==1.5.9",
                "--with",
                "pydantic<2.14",
                "--exclude-newer",
                "2026-11-25T00:00:00Z",
                "--from",
                "chroma-mcp==0.2.6",
            ]
            warm_env = {
                "HOME": str(warm_home),
                "PATH": host_utils.build_isolated_path(uvx_bin),
                "UV_CACHE_DIR": str(uv_cache),
                "UV_PYTHON_INSTALL_DIR": str(uv_python),
            }
            try:
                subprocess.run(
                    [*uvx_prefix, "chroma-mcp", "--help"],
                    cwd=warm_home,
                    env=warm_env,
                    stdin=subprocess.DEVNULL,
                    capture_output=True,
                    text=True,
                    check=True,
                    timeout=600,
                )
                subprocess.run(
                    [
                        *uvx_prefix,
                        "python",
                        "-c",
                        "from chromadb.utils.embedding_functions import DefaultEmbeddingFunction; "
                        "DefaultEmbeddingFunction()(['warm'])",
                    ],
                    cwd=warm_home,
                    env=warm_env,
                    stdin=subprocess.DEVNULL,
                    capture_output=True,
                    text=True,
                    check=True,
                    timeout=600,
                )
                built_chroma = warm_home / ".cache" / "chroma" / "onnx_models"
                if built_chroma.is_dir():
                    if chroma_onnx.exists():
                        shutil.rmtree(chroma_onnx)
                    shutil.move(str(built_chroma), str(chroma_onnx))
                off_chk = subprocess.run(
                    [*uvx_prefix, "chroma-mcp", "--help"],
                    cwd=warm_home,
                    env={**warm_env, "UV_OFFLINE": "1"},
                    stdin=subprocess.DEVNULL,
                    capture_output=True,
                    text=True,
                    timeout=60,
                )
                uv_offline_ok = off_chk.returncode == 0
            finally:
                process_lifecycle.terminate_processes_for_paths([warm_home])
                shutil.rmtree(warm_home, ignore_errors=True)
        chroma_onnx.mkdir(parents=True, exist_ok=True)
        host_utils._set_tree_writable(chroma_onnx, False)
        receipt = {
            "slug": self.slug,
            "models": list(self.pinned_meta().get("local_models") or []),
            "uv_cache_dir": str(uv_cache),
            "uv_python_dir": str(uv_python),
            "chroma_onnx_models_cache": str(chroma_onnx),
            "uv_offline_verified": uv_offline_ok,
            "read_only": True,
        }
        receipt_path.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
        return receipt

    def _build_tool_config(
        self,
        mode: str,
        *,
        seq_dir: Path,
        block: int,
        repo: str,
        side_relay_url: str | None,
        port: int | None,
        aux_port: int | None,
    ) -> dict[str, Any]:
        # Source-verified against claude-mem@17.4.1:
        # - Pi's HTTP injection route ignores CLAUDE_MEM_CONTEXT_PROJECTS="all" (kept as harmless)
        #   and resolves cross-repo sharing via CLAUDE_MEM_PROJECT_ENVIRONMENTS matching <work_root>/**.
        # - Arm C2 sets CLAUDE_MEM_WORK_VIEW_AGENT="api" so post-session POST /api/work-view/refresh
        #   routes every step through CLAUDE_MEM_OPENROUTER_BASE_URL (SideModelRelay) into the ledger,
        #   keeps CLAUDE_MEM_WORK_VIEW_AUTO_REFRESH="false" so the 10-min background timer never races
        #   teardown or offline checks, sets CLAUDE_MEM_WORK_VIEW_COPY_PROVIDER="off" (card wording is
        #   display-only and never affects rules), and sets CLAUDE_MEM_RULES_INJECT_MODE="smart".
        # - Arm C2d keeps true vendor defaults (context projects "current", project environments "[]",
        #   rules inject mode "file", no rule approvals).
        meta = self.load_spec()
        tdir = self.tool_dir()
        home_dir = seq_dir / "home"
        work_root = seq_dir / "work"
        http_port = port or host_utils.allocate_free_port()
        api_base = side_relay_url or "https://openrouter.ai/api/v1"
        data_dir = home_dir / ".claude-mem"
        proj_envs = (
            json.dumps([{"name": "exp32-seq", "patterns": [f"{work_root}/**"]}])
            if mode == "cross_repo"
            else "[]"
        )
        settings_json = {
            "CLAUDE_MEM_WORKER_HOST": "127.0.0.1",
            "CLAUDE_MEM_WORKER_PORT": str(http_port),
            "CLAUDE_MEM_WORKER_AUTOSTART": "true",
            "CLAUDE_MEM_CONTEXT_PROJECTS": "all" if mode == "cross_repo" else "current",
            "CLAUDE_MEM_PROJECT_ENVIRONMENTS": proj_envs,
            "CLAUDE_MEM_RULES_INJECT_MODE": "smart" if mode == "cross_repo" else "file",
            "CLAUDE_MEM_PROVIDER": "openrouter",
            "CLAUDE_MEM_OPENROUTER_MODEL": "deepseek/deepseek-v4.1-flash-1017",
            "CLAUDE_MEM_OPENROUTER_BASE_URL": api_base,
            "CLAUDE_MEM_QUOTA_FALLBACK_PROVIDER": "off",
            "CLAUDE_MEM_CHROMA_ENABLED": "true",
            "CLAUDE_MEM_WORK_VIEW_AUTO_REFRESH": "false",
            "CLAUDE_MEM_WORK_VIEW_AGENT": "api" if mode == "cross_repo" else "off",
            "CLAUDE_MEM_WORK_VIEW_COPY_PROVIDER": "off",
            "CLAUDE_MEM_AUTO_UPDATE": "false",
        }
        env = {
            "CLAUDE_MEM_DATA_DIR": str(data_dir),
            "CLAUDE_MEM_WORKER_HOST": "127.0.0.1",
            "CLAUDE_MEM_WORKER_PORT": str(http_port),
            "CLAUDE_MEM_OPENROUTER_BASE_URL": api_base,
            "OPENAI_BASE_URL": api_base,
            "OPENROUTER_BASE_URL": api_base,
            "DO_NOT_TRACK": "1",
            "CLAUDE_MEM_TELEMETRY": "0",
            "CLAUDE_MEM_TELEMETRY_ERRORS": "0",
            "CLAUDE_MEM_AUTO_UPDATE": "false",
        }
        return {
            "slug": self.slug,
            "mode": mode,
            "port": http_port,
            "state_dir": data_dir,
            "state_root": data_dir,
            "pi_extension": str(tdir / meta["pi_extension_relpath"]),
            "worker_cjs": str(tdir / meta["worker_relpath"]),
            "env": env,
            "files": {str(data_dir / "settings.json"): settings_json},
            "provider": "openrouter",
            "side_model": "deepseek/deepseek-v4.1-flash-1017",
            "health_url": f"http://127.0.0.1:{http_port}/api/health",
        }

    def _launch_daemon(
        self,
        *,
        cfg: dict[str, Any],
        state_dir: Path,
        home_dir: Path,
        daemon_env: dict[str, str],
        effective_log: Path,
        log_fh: Any,
        bun_bin: str | None,
        node_bin: str | None,
        uvx_bin: str | None,
    ) -> tuple[subprocess.Popen | None, list[str] | None]:
        if not bun_bin:
            raise CompetitorStartError(
                self.slug,
                "Bun runtime not found (required by claude-mem worker daemon bun:sqlite)",
                log_path=effective_log,
            )
        daemon_env["BUN_PATH"] = bun_bin
        cdir = self.cache_dir()
        receipt_file = cdir / "warm-receipt.json"
        if receipt_file.is_file():
            try:
                receipt = json.loads(receipt_file.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                receipt = {}
            if (cdir / "uv-cache").is_dir():
                daemon_env["UV_CACHE_DIR"] = str((cdir / "uv-cache").resolve())
            if (cdir / "uv-python").is_dir():
                daemon_env["UV_PYTHON_INSTALL_DIR"] = str((cdir / "uv-python").resolve())
            if receipt.get("uv_offline_verified"):
                daemon_env["UV_OFFLINE"] = "1"
            if (cdir / "chroma-onnx-models").is_dir():
                chroma_parent = home_dir / ".cache" / "chroma"
                chroma_parent.mkdir(parents=True, exist_ok=True)
                chroma_link = chroma_parent / "onnx_models"
                if chroma_link.is_symlink() or chroma_link.is_file():
                    chroma_link.unlink()
                if not chroma_link.exists():
                    chroma_link.symlink_to((cdir / "chroma-onnx-models").resolve())

        bin_dir = state_dir / "bin"
        bin_dir.mkdir(parents=True, exist_ok=True)
        launcher = bin_dir / "worker-service.cjs"
        if launcher.is_symlink() or launcher.exists():
            launcher.unlink()
        launcher.symlink_to(Path(cfg["worker_cjs"]).resolve())

        proc = subprocess.Popen(
            [bun_bin, str(launcher), "--daemon"],
            cwd=home_dir,
            env=daemon_env,
            stdin=subprocess.DEVNULL,
            stdout=log_fh,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
        return proc, [bun_bin, str(launcher), "stop"]

    def _check_health_body(self, body: str) -> dict[str, Any] | None:
        if body.strip().startswith("{"):
            parsed = json.loads(body)
            if parsed.get("initialized") is False:
                return {"ok": False, "detail": "claude-mem worker still initialising (initialized=false)"}
            ai_prov = (parsed.get("ai") or {}).get("provider")
            if ai_prov and ai_prov != "openrouter":
                return {
                    "ok": False,
                    "detail": f"claude-mem health reported ai.provider={ai_prov!r} != 'openrouter'",
                }
        return None


def drain_claude_mem_queue(
    base_url: str,
    *,
    timeout_seconds: float = 120.0,
    poll_interval: float = 0.25,
) -> dict[str, Any]:
    """Wait until `claude-mem` worker's `/api/processing-status` reports zero active work."""
    root = base_url.rstrip("/")
    t0 = time.monotonic()
    deadline = t0 + max(0.05, float(timeout_seconds))
    last_status: dict[str, Any] = {}
    drained = False
    while True:
        try:
            code, payload = host_utils._http_json_request(
                f"{root}/api/processing-status",
                method="GET",
                timeout=min(10.0, max(1.0, deadline - time.monotonic())),
            )
            if code == 200:
                last_status = payload
                is_proc = bool(payload.get("isProcessing"))
                q_depth = int(payload.get("queueDepth") or 0)
                parked = int(payload.get("parkedSessions") or 0)
                if not is_proc and q_depth == 0 and parked == 0:
                    drained = True
                    break
        except (OSError, urllib.error.URLError, ValueError):
            pass
        now_m = time.monotonic()
        if now_m >= deadline:
            break
        time.sleep(min(float(poll_interval), max(0.01, deadline - now_m)))

    return {
        "drained": drained,
        "elapsed_seconds": round(time.monotonic() - t0, 3),
        "is_processing": bool(last_status.get("isProcessing")) if last_status else None,
        "queue_depth": int(last_status.get("queueDepth") or 0) if last_status else None,
    }


def _extract_work_view_refresh_info(snapshot: dict[str, Any]) -> dict[str, Any]:
    setup = snapshot.get("setup")
    if isinstance(setup, dict) and isinstance(setup.get("extraction"), dict):
        return dict(setup["extraction"])
    refresh = snapshot.get("refresh")
    if isinstance(refresh, dict):
        return dict(refresh)
    return {}


def refresh_and_approve_claude_mem_rules(
    base_url: str,
    data_dir: Path,
    *,
    queue_timeout_seconds: float = 120.0,
    refresh_timeout_seconds: float = 300.0,
    poll_interval: float = 0.5,
) -> dict[str, Any]:
    """Drain worker queue, refresh My Work rules, approve all suggestions, and hash `MY-RULES.md`."""
    root = base_url.rstrip("/")
    queue_res = drain_claude_mem_queue(
        root,
        timeout_seconds=queue_timeout_seconds,
        poll_interval=min(0.25, float(poll_interval)),
    )

    prev_started: str | None = None
    prev_finished: str | None = None
    try:
        pre_code, pre_snap = host_utils._http_json_request(
            f"{root}/api/work-view", method="GET", timeout=15.0
        )
        if pre_code == 200:
            pre_ext = _extract_work_view_refresh_info(pre_snap)
            prev_started = pre_ext.get("startedAt")
            prev_finished = pre_ext.get("finishedAt")
    except (OSError, urllib.error.URLError, ValueError):
        pass

    t_ref0 = time.monotonic()
    ref_deadline = t_ref0 + max(0.1, float(refresh_timeout_seconds))
    trigger_status, trigger_body = host_utils._http_json_request(
        f"{root}/api/work-view/refresh",
        method="POST",
        body={},
        timeout=min(30.0, max(2.0, ref_deadline - t_ref0)),
    )
    refresh_state = str(trigger_body.get("state") or ("error" if trigger_status >= 400 else "idle"))
    refresh_error: str | None = (
        str(trigger_body["error"]) if trigger_body.get("error") is not None else None
    )

    if trigger_status in (200, 202) and refresh_state == "running":
        saw_running = False
        while True:
            now_m = time.monotonic()
            if now_m >= ref_deadline:
                refresh_state = "timeout"
                break
            time.sleep(min(float(poll_interval), max(0.01, ref_deadline - now_m)))
            try:
                s_code, snap_poll = host_utils._http_json_request(
                    f"{root}/api/work-view",
                    method="GET",
                    timeout=min(15.0, max(1.0, ref_deadline - time.monotonic())),
                )
            except (OSError, urllib.error.URLError, ValueError):
                continue
            if s_code != 200:
                continue
            ext = _extract_work_view_refresh_info(snap_poll)
            cur_state = ext.get("state")
            cur_started = ext.get("startedAt")
            cur_finished = ext.get("finishedAt")
            if cur_state == "running":
                saw_running = True
                continue
            if saw_running or (
                cur_state is not None
                and (cur_started != prev_started or cur_finished != prev_finished)
            ):
                refresh_state = str(cur_state or "ok")
                refresh_error = str(ext["error"]) if ext.get("error") is not None else None
                break
            # Still inside AutoRefreshWorker.runNow's brief `readNeeds()` window, or `readNeeds()`
            # found nothing due without rewriting `refresh.json`. Re-probing `POST /refresh` checks
            # `autoRefresh.busy` without starting a duplicate refresh when busy.
            p_code, p_body = host_utils._http_json_request(
                f"{root}/api/work-view/refresh",
                method="POST",
                body={},
                timeout=min(15.0, max(1.0, ref_deadline - time.monotonic())),
            )
            p_state = str(p_body.get("state") or "")
            if p_code in (200, 202) and p_state != "running":
                refresh_state = p_state or "idle"
                if p_body.get("error") is not None:
                    refresh_error = str(p_body["error"])
                break

    refresh_elapsed = round(time.monotonic() - t_ref0, 3)

    snap_code, final_snap = host_utils._http_json_request(
        f"{root}/api/work-view", method="GET", timeout=15.0
    )
    rules_list = (final_snap.get("rules") or []) if snap_code == 200 else []
    suggestion_ids: list[str] = []
    for item in rules_list:
        if isinstance(item, dict) and item.get("status") == "suggested" and item.get("ruleId"):
            suggestion_ids.append(str(item["ruleId"]))

    approved_ids: list[str] = []
    approval_errors: list[dict[str, Any]] = []
    latest_snap = final_snap
    for rule_id in suggestion_ids:
        a_code, a_body = host_utils._http_json_request(
            f"{root}/api/work-view/rules",
            method="POST",
            body={"action": "approve", "ruleId": rule_id},
            timeout=15.0,
        )
        if 200 <= a_code < 300:
            approved_ids.append(rule_id)
            if isinstance(a_body.get("rules"), list):
                latest_snap = a_body
        else:
            approval_errors.append(
                {
                    "rule_id": rule_id,
                    "http_status": a_code,
                    "error": str(a_body.get("error") or f"HTTP {a_code}")[:200],
                }
            )

    active_rules_count = sum(
        1
        for r in (latest_snap.get("rules") or [])
        if isinstance(r, dict) and r.get("status") == "on"
    )
    my_rules_path = data_dir / "MY-RULES.md"
    if my_rules_path.is_file():
        my_rules_exists = True
        my_rules_size = int(my_rules_path.stat().st_size)
        my_rules_sha: str | None = host_utils.sha256_file(my_rules_path)
    else:
        my_rules_exists = False
        my_rules_size = 0
        my_rules_sha = None

    refresh_ok = (
        trigger_status in (200, 202) and refresh_state not in ("error", "failed", "timeout") and not refresh_error
    )
    return {
        "queue_drained": queue_res["drained"],
        "queue_elapsed_seconds": queue_res["elapsed_seconds"],
        "refresh_trigger_status": trigger_status,
        "refresh_state": refresh_state,
        "refresh_error": refresh_error,
        "refresh_ok": refresh_ok,
        "refresh_elapsed_seconds": refresh_elapsed,
        "suggestions_found": len(suggestion_ids),
        "suggestion_ids": suggestion_ids,
        "approved_count": len(approved_ids),
        "approved_ids": approved_ids,
        "approval_errors": approval_errors,
        "active_rules_count": active_rules_count,
        "my_rules_path": str(my_rules_path),
        "my_rules_exists": my_rules_exists,
        "my_rules_size_bytes": my_rules_size,
        "my_rules_sha256": my_rules_sha,
    }
