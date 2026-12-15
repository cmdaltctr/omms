"""Host utility helpers: log redaction, binary/PATH resolution, ports, hashing, git, HTTP."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import shutil
import socket
import stat
import subprocess
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Iterable
from pathlib import Path
from typing import Any

_PORT_ALLOC_LOCK = threading.Lock()
_RECENT_PORTS: dict[int, float] = {}
_PORT_LEASE_SECONDS = 120.0
_APPEND_LOCKS_GUARD = threading.Lock()
_APPEND_LOCKS: dict[str, threading.Lock] = {}

_SECRET_PATTERNS = (
    re.compile(r"sk-[A-Za-z0-9_-]{12,}"),
    re.compile(r"(?i)(Bearer\s+)[^\s\"']+"),
    re.compile(r"(?i)([A-Z0-9_]*(?:API_KEY|TOKEN|SECRET|PASSWORD)\s*[:=]\s*)[^\s,\"']+"),
)


def redact_log_secrets(text: str, extra_secrets: Iterable[str] = ()) -> str:
    """Redact API keys and bearer tokens before surfacing any service log tail."""
    cleaned = text
    for secret in extra_secrets:
        s = (secret or "").strip()
        if len(s) >= 8:
            cleaned = cleaned.replace(s, "[REDACTED]")
    cleaned = _SECRET_PATTERNS[0].sub("[REDACTED]", cleaned)
    cleaned = _SECRET_PATTERNS[1].sub(r"\1[REDACTED]", cleaned)
    cleaned = _SECRET_PATTERNS[2].sub(r"\1[REDACTED]", cleaned)
    return cleaned


def read_log_tail(
    log_path: Path | None,
    *,
    extra_log_dirs: Iterable[Path] = (),
    max_lines: int = 35,
    max_chars: int = 4000,
    extra_secrets: Iterable[str] = (),
) -> str:
    """Read and redact the tail of a captured competitor service log (plus vendor log dir if any)."""
    sections: list[str] = []
    if log_path is not None and log_path.is_file():
        try:
            raw = log_path.read_text(encoding="utf-8", errors="replace")
            tail_lines = raw.splitlines()[-max_lines:]
            if tail_lines:
                sections.append("\n".join(tail_lines))
        except OSError:
            pass

    for ldir in extra_log_dirs:
        if not ldir.is_dir():
            continue
        try:
            candidates = sorted(
                (p for p in ldir.glob("*.log") if p.is_file()),
                key=lambda p: p.stat().st_mtime,
            )
        except OSError:
            candidates = []
        if candidates:
            newest = candidates[-1]
            try:
                v_lines = newest.read_text(encoding="utf-8", errors="replace").splitlines()[-20:]
                if v_lines:
                    sections.append(f"[{newest.name}]\n" + "\n".join(v_lines))
            except OSError:
                pass

    combined = "\n---\n".join(sections)
    if len(combined) > max_chars:
        combined = "...\n" + combined[-max_chars:]
    return redact_log_secrets(combined, extra_secrets=extra_secrets)


def _candidate_bin_dirs() -> list[Path]:
    home = Path.home()
    return [
        home / ".local" / "bin",
        home / ".bun" / "bin",
        Path("/opt/homebrew/bin"),
        Path("/usr/local/bin"),
        Path("/usr/bin"),
        Path("/bin"),
        Path("/usr/sbin"),
        Path("/sbin"),
    ]


def resolve_tool_binary(name: str, environ: dict[str, str] | None = None) -> str | None:
    """Locate a required host binary (`bun`, `node`, `uvx`) without writing outside `output/`."""
    env_path = (environ or os.environ).get("PATH")
    found = shutil.which(name, path=env_path)
    if found:
        return found
    for bdir in _candidate_bin_dirs():
        cand = bdir / name
        if cand.is_file() and os.access(cand, os.X_OK):
            return str(cand)
    return None


def build_isolated_path(*extra_bins: str | None, base_path: str | None = None) -> str:
    """Construct a clean `PATH` containing required tool directories while preserving standard system bins."""
    ordered: list[str] = []
    seen: set[str] = set()

    def _add(entry: str | None) -> None:
        if not entry:
            return
        norm = entry.strip()
        if norm and norm not in seen:
            seen.add(norm)
            ordered.append(norm)

    for b in extra_bins:
        if b:
            _add(str(Path(b).resolve().parent))
    for part in (base_path or os.environ.get("PATH") or "").split(os.pathsep):
        _add(part)
    for sys_dir in ("/usr/bin", "/bin", "/usr/sbin", "/sbin"):
        _add(sys_dir)
    return os.pathsep.join(ordered)


def _reserved_host_ports() -> set[int]:
    uid = os.getuid() if hasattr(os, "getuid") else 0
    return {
        4747,  # real OMMS web server
        5432,  # default PostgreSQL
        9077,  # default Hindsight daemon
        37700 + (uid % 100),  # default claude-mem worker port for current UID
    }


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def sha512_integrity_file(path: Path) -> str:
    h = hashlib.sha512()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            h.update(chunk)
    return f"sha512-{base64.b64encode(h.digest()).decode('ascii')}"


def allocate_free_port(exclude: Iterable[int] = ()) -> int:
    """Reserve and release an ephemeral loopback TCP port disjoint from reserved and recently issued ports."""
    now_m = time.monotonic()
    with _PORT_ALLOC_LOCK:
        stale = [p for p, exp in _RECENT_PORTS.items() if exp <= now_m]
        for p in stale:
            _RECENT_PORTS.pop(p, None)
        forbidden = _reserved_host_ports() | {int(p) for p in exclude} | set(_RECENT_PORTS)
        held: list[socket.socket] = []
        try:
            for _ in range(64):
                sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                sock.bind(("127.0.0.1", 0))
                port = int(sock.getsockname()[1])
                if port not in forbidden:
                    sock.close()
                    _RECENT_PORTS[port] = now_m + _PORT_LEASE_SECONDS
                    return port
                held.append(sock)
            raise RuntimeError(f"Could not allocate an unreserved loopback port outside {sorted(forbidden)}")
        finally:
            for s in held:
                try:
                    s.close()
                except OSError:
                    pass


def write_atomic_unique(path: Path, text: str) -> None:
    """Write `text` atomically using a per-thread unique temporary filename."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)


def append_line_locked(path: Path, obj: dict[str, Any]) -> None:
    """Append one JSON line to `path` under a process-wide per-path mutex."""
    key = str(path.resolve())
    with _APPEND_LOCKS_GUARD:
        lock = _APPEND_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _APPEND_LOCKS[key] = lock
    with lock:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(obj) + "\n")
            fh.flush()
            os.fsync(fh.fileno())


def git(args: list[str], cwd: Path) -> str | None:
    try:
        out = subprocess.run(
            ["git", *args],
            cwd=cwd,
            capture_output=True,
            text=True,
            errors="replace",
            timeout=120,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    return out.stdout if out.returncode == 0 else None


def _set_tree_writable(root: Path, writable: bool) -> None:
    """Toggle write permission bits across a shared model cache tree (`writable=False` -> read-only)."""
    if not root.exists():
        return
    write_bits = stat.S_IWUSR
    if writable:
        for cur, dirs, files in os.walk(root):
            cur_p = Path(cur)
            try:
                cur_p.chmod(cur_p.stat().st_mode | write_bits)
            except OSError:
                pass
            for d in dirs:
                dp = cur_p / d
                if not dp.is_symlink():
                    try:
                        dp.chmod(dp.stat().st_mode | write_bits)
                    except OSError:
                        pass
            for f in files:
                fp = cur_p / f
                if not fp.is_symlink():
                    try:
                        fp.chmod(fp.stat().st_mode | write_bits)
                    except OSError:
                        pass
    else:
        all_write = stat.S_IWUSR | stat.S_IWGRP | stat.S_IWOTH
        for cur, _dirs, files in os.walk(root, topdown=False):
            cur_p = Path(cur)
            for f in files:
                fp = cur_p / f
                if not fp.is_symlink():
                    try:
                        fp.chmod(fp.stat().st_mode & ~all_write)
                    except OSError:
                        pass
            if not cur_p.is_symlink():
                try:
                    cur_p.chmod(cur_p.stat().st_mode & ~all_write)
                except OSError:
                    pass


def _http_json_request(
    url: str,
    *,
    method: str = "GET",
    body: dict[str, Any] | None = None,
    timeout: float = 15.0,
) -> tuple[int, dict[str, Any]]:
    """Send one loopback HTTP JSON request (no Origin header) and parse JSON body."""
    headers: dict[str, str] = {"Accept": "application/json"}
    raw_body: bytes | None = None
    if body is not None:
        raw_body = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=raw_body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = int(resp.status)
            raw = resp.read().decode("utf-8", "replace").strip()
            parsed = json.loads(raw) if raw.startswith("{") else {}
            return status, (parsed if isinstance(parsed, dict) else {})
    except urllib.error.HTTPError as exc:
        status = int(exc.code)
        try:
            raw = exc.read().decode("utf-8", "replace").strip()
            parsed = json.loads(raw) if raw.startswith("{") else {"error": raw}
        except (OSError, json.JSONDecodeError):
            parsed = {"error": str(exc)}
        return status, (parsed if isinstance(parsed, dict) else {"error": str(parsed)})
