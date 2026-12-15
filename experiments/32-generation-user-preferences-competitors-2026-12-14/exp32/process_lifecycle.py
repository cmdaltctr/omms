"""Scratch competitor process discovery, signalling, teardown, and pg0 shutdown."""

from __future__ import annotations

import os
import signal
import subprocess
import sys
import time
from collections.abc import Iterable
from pathlib import Path
from typing import Any


def _normalise_path_needles(paths: Iterable[Path]) -> tuple[str, ...]:
    needles: list[str] = []
    seen: set[str] = set()
    for raw in paths:
        p = Path(raw)
        for variant in (str(p), str(p.resolve())):
            cleaned = variant.rstrip("/")
            if len(cleaned) > 1 and cleaned not in seen:
                seen.add(cleaned)
                needles.append(cleaned)
    return tuple(needles)


def _parse_ps_table(ps_output: str) -> dict[int, dict[str, Any]]:
    rows: dict[int, dict[str, Any]] = {}
    for line in ps_output.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        parts = stripped.split(None, 3)
        if len(parts) < 4:
            continue
        try:
            pid = int(parts[0])
            ppid = int(parts[1])
            pgid = int(parts[2])
        except ValueError:
            continue
        rows[pid] = {"pid": pid, "ppid": ppid, "pgid": pgid, "command": parts[3]}
    return rows


def _read_process_tables() -> tuple[dict[int, dict[str, Any]], dict[int, str]]:
    """Return `(plain_rows, env_augmented_lines)` without ever exposing env values to callers."""
    plain_proc = subprocess.run(
        ["ps", "-ax", "-o", "pid=,ppid=,pgid=,command="],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        errors="replace",
        timeout=15,
    )
    plain_rows = _parse_ps_table(plain_proc.stdout if plain_proc.returncode == 0 else "")

    env_lines: dict[int, str] = {}
    if sys.platform == "darwin":
        env_proc = subprocess.run(
            ["ps", "eww", "-x", "-o", "pid=,ppid=,pgid=,command="],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            errors="replace",
            timeout=15,
        )
        if env_proc.returncode == 0:
            for pid, rec in _parse_ps_table(env_proc.stdout).items():
                env_lines[pid] = rec["command"]
    elif Path("/proc").is_dir():
        for pid in plain_rows:
            try:
                raw_env = Path(f"/proc/{pid}/environ").read_bytes().decode("utf-8", "replace")
                env_lines[pid] = raw_env.replace("\x00", " ")
            except OSError:
                continue
    return plain_rows, env_lines


def _needle_in_text(needle: str, text: str) -> bool:
    """Match `needle` as an exact path prefix (boundary on `/`, whitespace, quote, `=`, `:`, or end)."""
    start = 0
    nlen = len(needle)
    while True:
        idx = text.find(needle, start)
        if idx == -1:
            return False
        end = idx + nlen
        if end == len(text) or text[end] in ("/", " ", "\t", '"', "'", "=", ":", ",", ";", ")"):
            return True
        start = idx + 1


def list_processes_for_paths(
    paths: Iterable[Path],
    *,
    self_pid: int | None = None,
    self_pgid: int | None = None,
) -> list[dict[str, Any]]:
    """Find live processes whose command line or scratch environment references any path in `paths`.

    Includes child/descendant processes and process-group peers of matched competitor processes,
    returning ONLY plain `ps` command lines (never environment variables).
    """
    needles = _normalise_path_needles(paths)
    if not needles:
        return []

    own_pid = os.getpid() if self_pid is None else int(self_pid)
    try:
        own_pgid = (os.getpgrp() if hasattr(os, "getpgrp") else own_pid) if self_pgid is None else int(self_pgid)
    except OSError:
        own_pgid = own_pid

    plain_rows, env_lines = _read_process_tables()
    matched_pids: set[int] = set()
    matched_pgids: set[int] = set()

    for pid, rec in plain_rows.items():
        if pid == own_pid:
            continue
        cmd = rec["command"]
        env_text = env_lines.get(pid, "")
        if any(_needle_in_text(n, cmd) or _needle_in_text(n, env_text) for n in needles):
            matched_pids.add(pid)
            if rec["pgid"] > 1 and rec["pgid"] != own_pgid:
                matched_pgids.add(rec["pgid"])

    # Close over descendants and non-runner process groups so spawned helper workers are included.
    changed = True
    while changed:
        changed = False
        for pid, rec in plain_rows.items():
            if pid == own_pid or pid in matched_pids:
                continue
            if rec["ppid"] in matched_pids or (rec["pgid"] in matched_pgids and rec["pgid"] != own_pgid):
                matched_pids.add(pid)
                if rec["pgid"] > 1 and rec["pgid"] != own_pgid:
                    matched_pgids.add(rec["pgid"])
                changed = True

    return [dict(plain_rows[pid]) for pid in sorted(matched_pids) if pid in plain_rows]


def _signal_processes(
    procs: list[dict[str, Any]],
    sig: int,
    *,
    own_pid: int,
    own_pgid: int,
) -> None:
    signalled_pgids: set[int] = set()
    if hasattr(os, "killpg"):
        for rec in procs:
            pgid = int(rec.get("pgid") or 0)
            if pgid > 1 and pgid != own_pgid and pgid not in signalled_pgids:
                signalled_pgids.add(pgid)
                try:
                    os.killpg(pgid, sig)
                except (ProcessLookupError, PermissionError, OSError):
                    pass
    for rec in procs:
        pid = int(rec["pid"])
        if pid == own_pid:
            continue
        try:
            os.kill(pid, sig)
        except (ProcessLookupError, PermissionError, OSError):
            pass


def terminate_processes_for_paths(
    paths: Iterable[Path],
    *,
    grace_seconds: float = 5.0,
    kill_wait_seconds: float = 2.0,
    poll_interval: float = 0.1,
) -> dict[str, Any]:
    """Send SIGTERM then SIGKILL to every process referencing `paths`, verifying none remain."""
    target_list = list(paths)
    own_pid = os.getpid()
    try:
        own_pgid = os.getpgrp() if hasattr(os, "getpgrp") else own_pid
    except OSError:
        own_pgid = own_pid

    initial = list_processes_for_paths(target_list, self_pid=own_pid, self_pgid=own_pgid)
    if not initial:
        return {"found": [], "killed": [], "remaining": []}

    _signal_processes(initial, signal.SIGTERM, own_pid=own_pid, own_pgid=own_pgid)
    deadline = time.monotonic() + max(0.0, float(grace_seconds))
    alive = list_processes_for_paths(target_list, self_pid=own_pid, self_pgid=own_pgid)
    while alive and time.monotonic() < deadline:
        time.sleep(min(poll_interval, max(0.01, deadline - time.monotonic())))
        alive = list_processes_for_paths(target_list, self_pid=own_pid, self_pgid=own_pgid)

    if alive:
        sigkill = getattr(signal, "SIGKILL", signal.SIGTERM)
        _signal_processes(alive, sigkill, own_pid=own_pid, own_pgid=own_pgid)
        kill_deadline = time.monotonic() + max(0.0, float(kill_wait_seconds))
        while alive and time.monotonic() < kill_deadline:
            time.sleep(min(poll_interval, max(0.01, kill_deadline - time.monotonic())))
            alive = list_processes_for_paths(target_list, self_pid=own_pid, self_pgid=own_pgid)

    rem_pids = {r["pid"] for r in alive}
    killed = [r for r in initial if r["pid"] not in rem_pids]
    return {"found": initial, "killed": killed, "remaining": alive}


def sweep_competitor_processes(out_dir: Path) -> dict[str, Any]:
    """Find and stop any leftover competitor/Postgres/worker processes under `out_dir`."""
    roots = [
        out_dir / "smoke",
        out_dir / "pilot",
        out_dir / "rehearsal",
        out_dir / "probe",
        out_dir / "main",
        out_dir / "check-competitor",
        out_dir / "tools",
    ]
    # Also stop any pg0 instance with a live postmaster.pid under phase folders cleanly first.
    for phase_root in roots[:-1]:
        if phase_root.is_dir():
            for pm_pid in phase_root.glob("**/home/.pg0/instances/*/data/postmaster.pid"):
                _stop_pg0_data_dir(pm_pid.parent)
    result = terminate_processes_for_paths(roots)
    if result["remaining"]:
        raise RuntimeError(
            f"Leftover competitor processes could not be stopped under {out_dir}: {result['remaining']}"
        )
    return result


def _stop_pg0_data_dir(data_dir: Path) -> None:
    """Stop an embedded `pg0` PostgreSQL data directory cleanly via `pg_ctl` if running."""
    pm_file = data_dir / "postmaster.pid"
    if not pm_file.is_file():
        return
    pg0_root = data_dir.parents[2] if len(data_dir.parents) >= 3 else None
    pg_ctl_candidates: list[Path] = []
    if pg0_root is not None and (pg0_root / "installation").exists():
        pg_ctl_candidates.extend(sorted((pg0_root / "installation").glob("*/bin/pg_ctl")))
    for pg_ctl in pg_ctl_candidates:
        if pg_ctl.is_file() and os.access(pg_ctl, os.X_OK):
            try:
                subprocess.run(
                    [str(pg_ctl), "stop", "-D", str(data_dir), "-m", "fast", "-w", "-t", "5"],
                    stdin=subprocess.DEVNULL,
                    capture_output=True,
                    timeout=10,
                )
                return
            except (OSError, subprocess.TimeoutExpired):
                pass
