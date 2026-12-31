"""Loopback OpenRouter metering relay and per-sequence OMMS web server supervisor for Arm R_cc."""

from __future__ import annotations

import http.server
import json
import os
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any

import runlib

from exp33.omms_install import assert_not_worktree_dist, build_omms_r_cc_config
from exp33.paths import (
    OMMS_SUPERVISOR_SCRIPT,
    REPO_ROOT,
    SIDE_CALLS_FILE,
    InfraError,
    node_bin,
    now,
)

_PORT_LOCK = threading.Lock()
_RECENT_PORTS: dict[int, float] = {}
_RESERVED_PORTS: frozenset[int] = frozenset({4747, 5432, 9077})


def allocate_free_port(exclude: set[int] | None = None) -> int:
    """Allocate a loopback TCP port disjoint from reserved and recently issued ports."""
    now_m = time.monotonic()
    with _PORT_LOCK:
        for p in [k for k, exp in _RECENT_PORTS.items() if exp <= now_m]:
            _RECENT_PORTS.pop(p, None)
        forbidden = set(_RESERVED_PORTS) | set(exclude or ()) | set(_RECENT_PORTS)
        held: list[socket.socket] = []
        try:
            for _ in range(64):
                sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                sock.bind(("127.0.0.1", 0))
                port = int(sock.getsockname()[1])
                if port not in forbidden:
                    sock.close()
                    _RECENT_PORTS[port] = now_m + 120.0
                    return port
                held.append(sock)
            raise RuntimeError("Could not allocate a free loopback port.")
        finally:
            for s in held:
                try:
                    s.close()
                except OSError:
                    pass


class SideModelRelay:
    """Loopback HTTP pass-through relay metering OpenRouter tokens, latency, and returned model IDs."""

    def __init__(self, out_dir: Path, upstream_by_provider: dict[str, str]):
        self.out_dir = out_dir
        self.upstream_by_provider = {k: v.rstrip("/") for k, v in upstream_by_provider.items()}
        self._lock = threading.Lock()
        self._records: list[dict[str, Any]] = []
        self._contexts: dict[str, dict[str, Any]] = {}
        self._server: http.server.ThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None

    def register_context(
        self,
        *,
        phase: str,
        run_id: str,
        arm: str,
        position: int,
        provider: str = "openrouter",
    ) -> tuple[str, str]:
        """Register or issue a token and return `(token, relay_base_url)`."""
        token = uuid.uuid4().hex[:16]
        with self._lock:
            self._contexts[token] = {
                "phase": phase,
                "run_id": run_id,
                "arm": arm,
                "position": position,
                "provider": provider,
            }
        assert self._server is not None
        port = self._server.server_address[1]
        return token, f"http://127.0.0.1:{port}/relay/{provider}/{token}/v1"

    def update_position(self, token: str, position: int) -> None:
        with self._lock:
            if token in self._contexts:
                self._contexts[token]["position"] = position

    def records_for(self, run_id: str, position: int) -> list[dict[str, Any]]:
        with self._lock:
            return [
                dict(r)
                for r in self._records
                if r.get("run_id") == run_id and r.get("position") == position
            ]

    def records_since(self, token: str, start_index: int) -> tuple[list[dict[str, Any]], int]:
        with self._lock:
            total = len(self._records)
            matched = [dict(r) for r in self._records[start_index:] if r.get("token") == token]
            return matched, total

    def record_count(self) -> int:
        with self._lock:
            return len(self._records)

    def _record(self, entry: dict[str, Any]) -> None:
        with self._lock:
            self._records.append(entry)
            runlib.append_line(self.out_dir / SIDE_CALLS_FILE, entry)

    def start(self) -> None:
        relay = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, fmt: str, *args: Any) -> None:
                return

            def _forward(self, method: str) -> None:
                parts = self.path.split("/", 5)
                if len(parts) < 6 or parts[1] != "relay" or parts[4] != "v1":
                    self.send_error(404, "invalid relay route")
                    return
                provider, token, rest = parts[2], parts[3], parts[5]
                upstream_base = relay.upstream_by_provider.get(provider)
                if not upstream_base:
                    self.send_error(502, f"unconfigured upstream provider {provider}")
                    return
                with relay._lock:
                    ctx = dict(
                        relay._contexts.get(token)
                        or {
                            "phase": None,
                            "run_id": None,
                            "arm": None,
                            "position": None,
                            "provider": provider,
                        }
                    )
                length = int(self.headers.get("Content-Length") or "0")
                raw_body = self.rfile.read(length) if length > 0 else b""
                requested_model = None
                if raw_body:
                    try:
                        parsed_req = json.loads(raw_body.decode("utf-8"))
                        if isinstance(parsed_req, dict):
                            requested_model = parsed_req.get("model")
                    except (UnicodeDecodeError, json.JSONDecodeError):
                        requested_model = None

                target_url = f"{upstream_base}/{rest}"
                fwd_headers = {
                    k: v
                    for k, v in self.headers.items()
                    if k.lower() not in ("host", "content-length", "connection", "accept-encoding")
                }
                req = urllib.request.Request(
                    target_url,
                    data=raw_body if method != "GET" else None,
                    headers=fwd_headers,
                    method=method,
                )
                t0 = time.monotonic()
                status_code = 502
                resp_bytes = b""
                resp_ct = "application/json"
                try:
                    with urllib.request.urlopen(req, timeout=120) as resp:
                        status_code = resp.status
                        resp_bytes = resp.read()
                        resp_ct = resp.headers.get("Content-Type", resp_ct)
                except urllib.error.HTTPError as err:
                    status_code = err.code
                    resp_bytes = err.read() if err.fp else b""
                    resp_ct = err.headers.get("Content-Type", resp_ct) if err.headers else resp_ct
                except (OSError, urllib.error.URLError) as err:
                    status_code = 502
                    resp_bytes = json.dumps({"error": {"message": type(err).__name__}}).encode("utf-8")

                latency_ms = round((time.monotonic() - t0) * 1000.0, 2)
                returned_model = None
                usage_tiers = dict.fromkeys(runlib.TIERS, 0)
                if resp_bytes:
                    try:
                        parsed_resp = json.loads(resp_bytes.decode("utf-8"))
                        if isinstance(parsed_resp, dict):
                            returned_model = parsed_resp.get("model")
                            u = parsed_resp.get("usage") or {}
                            if isinstance(u, dict):
                                p_tok = int(u.get("prompt_tokens") or u.get("input_tokens") or 0)
                                c_tok = int(u.get("completion_tokens") or u.get("output_tokens") or 0)
                                details = u.get("prompt_tokens_details") or {}
                                cached = int(
                                    u.get("cache_read_input_tokens")
                                    or (details.get("cached_tokens") if isinstance(details, dict) else 0)
                                    or 0
                                )
                                usage_tiers = {
                                    "input": max(0, p_tok - cached),
                                    "output": c_tok,
                                    "cache_read": cached,
                                    "cache_write_5m": int(u.get("cache_creation_input_tokens") or 0),
                                    "cache_write_1h": 0,
                                }
                    except (UnicodeDecodeError, json.JSONDecodeError, ValueError):
                        pass

                relay._record(
                    {
                        "at": now(),
                        "token": token,
                        **ctx,
                        "requested_model": requested_model,
                        "returned_model": returned_model,
                        "http_status": status_code,
                        "ok": 200 <= status_code < 300,
                        "latency_ms": latency_ms,
                        "usage": usage_tiers,
                    }
                )

                try:
                    self.send_response(status_code)
                    self.send_header("Content-Type", resp_ct)
                    self.send_header("Content-Length", str(len(resp_bytes)))
                    self.end_headers()
                    if resp_bytes:
                        self.wfile.write(resp_bytes)
                except (BrokenPipeError, ConnectionResetError):
                    pass

            def do_POST(self) -> None:  # noqa: N802
                self._forward("POST")

            def do_GET(self) -> None:  # noqa: N802
                self._forward("GET")

        self._server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        if self._server is not None:
            self._server.shutdown()
            self._server.server_close()
            self._server = None
        if self._thread is not None:
            self._thread.join(timeout=5)
            self._thread = None


class OmmsWebSupervisor:
    """Lifecycle wrapper for one per-sequence `omms-web-supervisor.mjs` process (Arm R_cc)."""

    def __init__(
        self,
        *,
        pkg_dir: Path,
        scratch_home: Path,
        relay_url: str,
        openrouter_api_key: str,
        log_path: Path,
        repo_root: Path = REPO_ROOT,
    ):
        assert_not_worktree_dist(pkg_dir / "dist" / "services" / "web-server.js", repo_root=repo_root)
        self.pkg_dir = pkg_dir
        self.scratch_home = scratch_home
        self.relay_url = relay_url
        self.openrouter_api_key = openrouter_api_key
        self.log_path = log_path
        self.repo_root = repo_root
        self.web_port = allocate_free_port()
        self.drain_port = allocate_free_port({self.web_port})
        self._proc: subprocess.Popen[str] | None = None
        self._log_file: Any = None

    def write_config(self) -> Path:
        cfg_dir = self.scratch_home / ".config" / "omms"
        cfg_dir.mkdir(parents=True, exist_ok=True)
        cfg = build_omms_r_cc_config(
            web_port=self.web_port,
            relay_url=self.relay_url,
            claude_config_dir=self.scratch_home / ".claude",
        )
        cfg_path = cfg_dir / "omms.json"
        runlib.write_atomic(cfg_path, json.dumps(cfg, indent=2) + "\n")
        return cfg_path

    def start(self, *, health_timeout: float = 60.0) -> None:
        self.write_config()
        self.log_path.parent.mkdir(parents=True, exist_ok=True)
        self._log_file = self.log_path.open("a", encoding="utf-8")
        env = {
            "PATH": os.environ.get("PATH") or "/usr/local/bin:/usr/bin:/bin",
            "HOME": str(self.scratch_home),
            "CLAUDE_CONFIG_DIR": str(self.scratch_home / ".claude"),
            "XDG_CONFIG_HOME": str(self.scratch_home / ".config"),
            "XDG_DATA_HOME": str(self.scratch_home / ".local" / "share"),
            "XDG_STATE_HOME": str(self.scratch_home / ".local" / "state"),
            "XDG_CACHE_HOME": str(self.scratch_home / ".cache"),
            "TMPDIR": str(self.scratch_home / "tmp"),
            "OPENROUTER_API_KEY": self.openrouter_api_key,
            "OMMS_DISABLE_WEB_AUTOSTART": "1",
            "OMMS_DISABLE_AUTO_BACKFILL": "1",
            "OMMS_DISABLE_RUNTIME_RECORD": "1",
            "OMMS_DISABLE_UPDATE_CHECK": "1",
        }
        argv = [
            node_bin(),
            str(OMMS_SUPERVISOR_SCRIPT),
            "--pkg-dir",
            str(self.pkg_dir),
            "--home",
            str(self.scratch_home),
            "--web-port",
            str(self.web_port),
            "--drain-port",
            str(self.drain_port),
            "--repo-root",
            str(self.repo_root),
        ]
        self._proc = subprocess.Popen(
            argv,
            env=env,
            cwd=str(self.scratch_home),
            stdin=subprocess.DEVNULL,
            stdout=self._log_file,
            stderr=self._log_file,
            text=True,
        )
        deadline = time.monotonic() + health_timeout
        url = f"http://127.0.0.1:{self.drain_port}/health"
        while time.monotonic() < deadline:
            if self._proc.poll() is not None:
                raise InfraError(
                    f"omms-web-supervisor exited early with code {self._proc.returncode}; see {self.log_path}",
                    local_fault=True,
                )
            try:
                with urllib.request.urlopen(url, timeout=2.0) as resp:
                    if resp.status == 200:
                        return
            except (OSError, urllib.error.URLError):
                pass
            time.sleep(0.15)
        self.stop()
        raise InfraError(f"omms-web-supervisor did not become healthy within {health_timeout}s", local_fault=True)

    def drain(self, *, timeout: float = 180.0) -> dict[str, Any]:
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.drain_port}/drain",
            data=b"{}",
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except (OSError, urllib.error.URLError, json.JSONDecodeError) as exc:
            raise InfraError(f"OMMS supervisor /drain failed: {exc}", local_fault=True) from None

    def stop(self) -> None:
        if self._proc is not None and self._proc.poll() is None:
            try:
                req = urllib.request.Request(
                    f"http://127.0.0.1:{self.drain_port}/shutdown",
                    data=b"{}",
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=5.0):
                    pass
            except (OSError, urllib.error.URLError):
                pass
            try:
                self._proc.wait(timeout=8.0)
            except subprocess.TimeoutExpired:
                self._proc.terminate()
                try:
                    self._proc.wait(timeout=5.0)
                except subprocess.TimeoutExpired:
                    self._proc.kill()
        self._proc = None
        if self._log_file is not None:
            try:
                self._log_file.close()
            except OSError:
                pass
            self._log_file = None
