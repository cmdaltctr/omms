"""Loopback HTTP pass-through relay metering side-model tokens, latency, and model IDs."""

from __future__ import annotations

import http.server
import json
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any

import runlib

from exp32.paths import SIDE_CALLS_FILE, now


class SideModelRelay:
    """Loopback HTTP pass-through relay metering side-model token usage, latency, and returned model IDs.

    Forwards request headers and body byte-for-byte to the configured upstream base URL and records
    only response metadata (never prompts or completions) in `output/side-model-calls.jsonl`.
    """

    def __init__(self, out_dir: Path, upstream_by_provider: dict[str, str]):
        self.out_dir = out_dir
        self.upstream_by_provider = {
            k: v.rstrip("/") for k, v in upstream_by_provider.items()
        }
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
        provider: str,
    ) -> str:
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
        return f"http://127.0.0.1:{port}/relay/{provider}/{token}/v1"

    def records_for(self, run_id: str, position: int) -> list[dict[str, Any]]:
        with self._lock:
            return [
                dict(r)
                for r in self._records
                if r.get("run_id") == run_id and r.get("position") == position
            ]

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
                # Path shape: /relay/<provider>/<token>/v1/<rest>
                parts = self.path.split("/", 5)
                if len(parts) < 6 or parts[1] != "relay" or parts[4] != "v1":
                    self.send_error(404, "invalid relay route")
                    return
                provider, token, rest = parts[2], parts[3], parts[5]
                upstream_base = relay.upstream_by_provider.get(provider)
                if not upstream_base:
                    self.send_error(502, f"unconfigured upstream provider {provider}")
                    return
                ctx = relay._contexts.get(token) or {
                    "phase": None,
                    "run_id": None,
                    "arm": None,
                    "position": None,
                    "provider": provider,
                }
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
