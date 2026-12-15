"""Edge-case E4 returned-model-ID guards, E7 OutageGuard, and owner alerting."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
from pathlib import Path
from typing import Any

import runlib

from exp32.paths import (
    ALERTS_FILE,
    MODEL_DRIFT_FILE,
    PAUSED_SEQUENCES_FILE,
    SIDE_CALLS_FILE,
    ModelIdDriftStop,
    OutageStop,
    now,
)
from exp32 import host_utils
from exp32.host_utils import sha256_file


def extract_returned_models(pi_stdout: str) -> list[str]:
    """Extract assistant `message.model` identifiers from Pi JSON-lines output."""
    found: list[str] = []
    for line in pi_stdout.splitlines():
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(ev, dict) or ev.get("type") != "message_end":
            continue
        msg = ev.get("message") or {}
        if msg.get("role") == "assistant" and isinstance(msg.get("model"), str) and msg["model"].strip():
            found.append(msg["model"].strip())
    return found


def model_id_matches(expected_key: str, returned_id: str, plan: dict) -> bool:
    """True when `returned_id` matches `plan['models'][expected_key]['accepted_returned_ids']`."""
    models_cfg = plan.get("models") or {}
    spec = models_cfg.get(expected_key) or {}
    patterns = list(spec.get("accepted_returned_ids") or [expected_key, f"{expected_key}-*"])
    clean_ret = returned_id.strip()
    # Strip optional provider prefix (e.g. `anthropic/claude-sonnet-5-5-20261001`).
    short_ret = clean_ret.split("/", 1)[-1] if "/" not in expected_key and "/" in clean_ret else clean_ret
    for pat in patterns:
        for cand in (clean_ret, short_ret):
            if pat.endswith("*"):
                if cand.startswith(pat[:-1]):
                    return True
            elif cand == pat:
                return True
    return False


def verify_returned_model_ids(
    expected_key: str,
    returned_ids: list[str],
    plan: dict,
    out_dir: Path,
    *,
    run_id: str,
    position: int,
    role: str,
) -> None:
    """Enforce Edge Case E4: abort immediately if a provider silently routes to an unpinned model ID."""
    for ret in returned_ids:
        if not ret:
            continue
        if not model_id_matches(expected_key, ret, plan):
            record = {
                "at": now(),
                "run_id": run_id,
                "position": position,
                "role": role,
                "expected_model": expected_key,
                "returned_model": ret,
            }
            host_utils.append_line_locked(out_dir / MODEL_DRIFT_FILE, record)
            raise ModelIdDriftStop(
                f"E4 model-ID drift on {run_id} pos {position} ({role}): "
                f"expected {expected_key!r}, provider returned {ret!r}"
            )


class OutageGuard:
    """Halt and archive diagnostics after `threshold` consecutive infrastructure failures."""

    def __init__(self, threshold: int, out_dir: Path):
        self.threshold = max(1, int(threshold))
        self.out_dir = out_dir
        self._lock = threading.Lock()
        self.consecutive = 0

    def record_success(self) -> None:
        with self._lock:
            self.consecutive = 0

    def record_infra_failure(self, run_id: str, position: int, error: str) -> None:
        with self._lock:
            self.consecutive += 1
            count = self.consecutive
            if count < self.threshold:
                return
            idx = 1
            while (self.out_dir / f"outage-attempt-{idx}").exists():
                idx += 1
            arch = self.out_dir / f"outage-attempt-{idx}"
            arch.mkdir(parents=True, exist_ok=True)
            copied: dict[str, str] = {}
            for fname in (
                "rows.jsonl",
                "spending.json",
                "spending-anthropic.json",
                "spending-google.json",
                "spending-openrouter.json",
                PAUSED_SEQUENCES_FILE,
                SIDE_CALLS_FILE,
            ):
                src = self.out_dir / fname
                if src.is_file():
                    dst = arch / fname
                    shutil.copy2(src, dst)
                    copied[fname] = sha256_file(dst)
            manifest = {
                "archived_at": now(),
                "consecutive_infra_errors": count,
                "threshold": self.threshold,
                "trigger_run_id": run_id,
                "trigger_position": position,
                "trigger_error": error,
                "files_sha256": copied,
            }
            runlib.write_atomic(arch / "manifest.json", json.dumps(manifest, indent=2) + "\n")
            raise OutageStop(
                f"OutageStop after {count} consecutive infra failures (archived to {arch.name}): {error}"
            )


def alert_owner(out_dir: Path, title: str, message: str, payload: dict[str, Any]) -> None:
    """Emit an immediate log alert, persist to `output/alerts.jsonl`, and fire a local OS notification."""
    record = {"at": now(), "title": title, "message": message, **payload}
    host_utils.append_line_locked(out_dir / ALERTS_FILE, record)
    print(f"[ALERT: {title}] {message}", file=sys.stderr, flush=True)

    custom_cmd = (os.environ.get("EXP32_NOTIFY_CMD") or "").strip()
    if custom_cmd:
        try:
            subprocess.run(
                [custom_cmd, title, message],
                stdin=subprocess.DEVNULL,
                capture_output=True,
                timeout=10,
            )
        except (OSError, subprocess.TimeoutExpired):
            pass
        return

    if os.environ.get("EXP32_DISABLE_OS_NOTIFY") == "1":
        return

    if sys.platform == "darwin" and shutil.which("osascript"):
        safe_msg = message.replace("\\", "\\\\").replace('"', '\\"')
        safe_title = title.replace("\\", "\\\\").replace('"', '\\"')
        try:
            subprocess.Popen(
                [
                    "osascript",
                    "-e",
                    f'display notification "{safe_msg}" with title "{safe_title}"',
                ],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except OSError:
            pass
    elif shutil.which("notify-send"):
        try:
            subprocess.Popen(
                ["notify-send", title, message],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except OSError:
            pass
