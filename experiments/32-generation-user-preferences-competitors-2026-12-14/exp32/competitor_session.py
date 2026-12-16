"""`CompetitorSession` data model, log-tail formatting, and session process teardown."""

from __future__ import annotations

import dataclasses
import os
import signal
import subprocess
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from exp32 import host_utils, process_lifecycle

DEFAULT_COMPETITOR_HEALTH_TIMEOUT_SECONDS = 180.0


@dataclasses.dataclass
class CompetitorSession:
    """Active per-task runtime bindings returned by `CompetitorAdapter.start(...)`."""

    slug: str
    arm: str
    mode: str  # "cross_repo" (C_k) or "vendor_default" (C_kd)
    extensions: list[str]
    env: dict[str, str]
    state_dirs: list[tuple[str, Path]]
    provider: str
    side_model: str | None = None
    health_url: str | None = None
    process: subprocess.Popen | None = None
    stop_cmd: list[str] | None = None
    stop_env: dict[str, str] | None = None
    log_path: Path | None = None
    scratch_home: Path | None = None
    seq_dir: Path | None = None
    metadata: dict[str, Any] = dataclasses.field(default_factory=dict)


def format_session_log_tail(
    session: CompetitorSession,
    *,
    extra_secrets: Iterable[str] = (),
) -> str:
    extra_dirs: list[Path] = []
    state_dir_raw = (session.metadata or {}).get("state_dir")
    if state_dir_raw:
        extra_dirs.append(Path(str(state_dir_raw)) / "logs")
    return host_utils.read_log_tail(
        session.log_path,
        extra_log_dirs=extra_dirs,
        extra_secrets=extra_secrets,
    )


def stop_competitor_session(session: CompetitorSession, *, slug: str) -> dict[str, Any]:
    """Stop all processes spawned for `session` and verify zero scratch-home leftovers remain."""
    if session.stop_cmd:
        try:
            subprocess.run(
                session.stop_cmd,
                env=session.stop_env or {**os.environ, **session.env},
                stdin=subprocess.DEVNULL,
                capture_output=True,
                timeout=20,
            )
        except (OSError, subprocess.TimeoutExpired):
            pass

    own_pgid = os.getpgrp() if hasattr(os, "getpgrp") else os.getpid()
    if session.process is not None and session.process.poll() is None:
        if hasattr(os, "killpg"):
            try:
                pgid = os.getpgid(session.process.pid)
                if pgid > 1 and pgid != own_pgid:
                    os.killpg(pgid, signal.SIGTERM)
            except (ProcessLookupError, PermissionError, OSError):
                pass
        try:
            session.process.terminate()
        except OSError:
            pass
        try:
            session.process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            if hasattr(os, "killpg"):
                try:
                    pgid = os.getpgid(session.process.pid)
                    if pgid > 1 and pgid != own_pgid:
                        os.killpg(pgid, getattr(signal, "SIGKILL", signal.SIGTERM))
                except (ProcessLookupError, PermissionError, OSError):
                    pass
            try:
                session.process.kill()
                session.process.wait(timeout=5)
            except (OSError, subprocess.TimeoutExpired):
                pass

    target_paths: list[Path] = []
    if session.scratch_home is not None:
        target_paths.append(session.scratch_home)
        pg0_instances = session.scratch_home / ".pg0" / "instances"
        if pg0_instances.is_dir():
            for data_dir in pg0_instances.glob("*/data"):
                process_lifecycle._stop_pg0_data_dir(data_dir)
    for _label, sdir in session.state_dirs:
        if sdir not in target_paths:
            target_paths.append(sdir)
    if session.seq_dir is not None:
        work_root = session.seq_dir / "work"
        if work_root not in target_paths:
            target_paths.append(work_root)
        if session.seq_dir not in target_paths:
            target_paths.append(session.seq_dir)

    sweep_res = process_lifecycle.terminate_processes_for_paths(target_paths) if target_paths else {
        "found": [],
        "killed": [],
        "remaining": [],
    }
    if sweep_res["remaining"]:
        raise RuntimeError(
            f"Failed to stop leftover {slug} processes for {target_paths}: {sweep_res['remaining']}"
        )
    return sweep_res
