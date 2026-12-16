"""Edge-case E10 accounting for HTTP side-call failures and memory-step failures."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from exp32.paths import HERE

_REFLECT_TIMEOUT_RE = re.compile(
    r"\[REFLECT [^\]]+\] Cancelled after [0-9.]+s: client disconnected|reflect timed out",
    re.IGNORECASE,
)
_OTL_TASK_FAIL_RE = re.compile(r"(?:Task execution failed:|ERROR\b).*OutputTooLongError")


def inspect_hindsight_log_failures(log_path: Path | None) -> dict[str, int]:
    """Count Hindsight reflect timeouts and OutputTooLongError task failures in a daemon log."""
    if log_path is None or not log_path.is_file():
        return {"reflect_timeouts": 0, "output_too_long_errors": 0}
    text = log_path.read_text(encoding="utf-8", errors="replace")
    reflect_timeouts = len(_REFLECT_TIMEOUT_RE.findall(text))
    otl_errors = len(_OTL_TASK_FAIL_RE.findall(text))
    return {
        "reflect_timeouts": reflect_timeouts,
        "output_too_long_errors": otl_errors,
    }


def claude_mem_refresh_ok(cm_rules_sync: dict[str, Any] | None) -> bool:
    """Return True when a claude-mem My Work rules refresh succeeded cleanly."""
    if cm_rules_sync is None:
        return True
    if "refresh_ok" in cm_rules_sync:
        return bool(cm_rules_sync["refresh_ok"])
    status = int(cm_rules_sync.get("refresh_trigger_status") or 0)
    state = str(cm_rules_sync.get("refresh_state") or "")
    err = cm_rules_sync.get("refresh_error")
    return status in (200, 202) and state not in ("error", "failed", "timeout") and not err


def compute_row_memory_step_failures(
    *,
    hs_ops_sync: dict[str, Any] | None = None,
    hs_log_path: Path | None = None,
    cm_rules_sync: dict[str, Any] | None = None,
    cm_queue_sync: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Compute structured memory-step failure counts for one task position (E10)."""
    hs_log = inspect_hindsight_log_failures(hs_log_path)
    hs_unsettled = 1 if (hs_ops_sync is not None and not bool(hs_ops_sync.get("settled", True))) else 0
    cm_refresh_failed = 1 if (cm_rules_sync is not None and not claude_mem_refresh_ok(cm_rules_sync)) else 0
    cm_sync_errors = 0
    if cm_rules_sync is not None:
        cm_sync_errors += len(cm_rules_sync.get("approval_errors") or [])
        if cm_rules_sync.get("queue_drained") is False:
            cm_sync_errors += 1
    if cm_queue_sync is not None and cm_queue_sync.get("drained") is False:
        cm_sync_errors += 1

    breakdown = {
        "hindsight_ops_unsettled": hs_unsettled,
        "hindsight_reflect_timeouts": int(hs_log["reflect_timeouts"]),
        "hindsight_output_too_long": int(hs_log["output_too_long_errors"]),
        "claude_mem_refresh_failed": cm_refresh_failed,
        "claude_mem_rules_sync_errors": cm_sync_errors,
    }
    total = sum(breakdown.values())
    return {
        "total": total,
        "any_failed": total > 0,
        **breakdown,
    }


def _row_memory_step_breakdown(row: dict[str, Any]) -> dict[str, int]:
    """Extract memory-step failure counts from a row (backward-compatible with pre-fix rows)."""
    sc = row.get("side_calls") or {}
    msf = sc.get("memory_step_failures")
    if isinstance(msf, dict):
        return {
            "hindsight_ops_unsettled": int(msf.get("hindsight_ops_unsettled") or 0),
            "hindsight_reflect_timeouts": int(msf.get("hindsight_reflect_timeouts") or 0),
            "hindsight_output_too_long": int(msf.get("hindsight_output_too_long") or 0),
            "claude_mem_refresh_failed": int(msf.get("claude_mem_refresh_failed") or 0),
            "claude_mem_rules_sync_errors": int(msf.get("claude_mem_rules_sync_errors") or 0),
        }
    # Rows written before this accounting existed: recompute from the artefacts kept on disk.
    art_dir = _row_artefact_dir(row)
    if art_dir is not None:
        full = compute_row_memory_step_failures(
            hs_ops_sync=_read_json(art_dir / "hindsight-ops-sync.json"),
            hs_log_path=art_dir / "competitor-hindsight.log",
            cm_rules_sync=_read_json(art_dir / "claude-mem-rules-sync.json"),
            cm_queue_sync=_read_json(art_dir / "claude-mem-queue-sync.json"),
        )
        return {k: int(full[k]) for k in _BREAKDOWN_KEYS}
    crules = row.get("competitor_rules") or None
    return {
        "hindsight_ops_unsettled": 0,
        "hindsight_reflect_timeouts": 0,
        "hindsight_output_too_long": 0,
        "claude_mem_refresh_failed": 1 if (crules and not claude_mem_refresh_ok(crules)) else 0,
        "claude_mem_rules_sync_errors": len(crules.get("approval_errors") or []) if crules else 0,
    }


_BREAKDOWN_KEYS = (
    "hindsight_ops_unsettled",
    "hindsight_reflect_timeouts",
    "hindsight_output_too_long",
    "claude_mem_refresh_failed",
    "claude_mem_rules_sync_errors",
)


def _read_json(path: Path) -> dict[str, Any] | None:
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) else None


def _row_artefact_dir(row: dict[str, Any], base_dir: Path = HERE) -> Path | None:
    """Artefact folder of one row (paths in rows are relative to the experiment folder)."""
    for val in (row.get("artefacts") or {}).values():
        if isinstance(val, str) and val:
            cand = (base_dir / val).parent
            if cand.is_dir():
                return cand
    return None


def aggregate_e10_health(rows: list[dict[str, Any]], degraded_thresh: float) -> dict[str, Any]:
    """Aggregate HTTP side-call failures and memory-step failures separately for E10."""
    side_tot = 0
    side_fail = 0
    mem_failed_cells = 0
    breakdown = {
        "hindsight_ops_unsettled": 0,
        "hindsight_reflect_timeouts": 0,
        "hindsight_output_too_long": 0,
        "claude_mem_refresh_failed": 0,
        "claude_mem_rules_sync_errors": 0,
    }
    for r in rows:
        sc = r.get("side_calls") or {}
        side_tot += int(sc.get("total") or 0)
        side_fail += int(sc.get("failed") or 0)
        row_bd = _row_memory_step_breakdown(r)
        row_total = sum(row_bd.values())
        if row_total > 0:
            mem_failed_cells += 1
        for k, v in row_bd.items():
            breakdown[k] += v

    n_rows = len(rows)
    http_fail_share = (side_fail / side_tot) if side_tot > 0 else 0.0
    mem_cell_share = (mem_failed_cells / n_rows) if n_rows > 0 else 0.0
    mem_total = sum(breakdown.values())
    return {
        "side_calls_total": side_tot,
        "side_calls_failed": side_fail,
        "side_call_failure_share": round(http_fail_share, 4),
        "memory_step_failures_total": mem_total,
        "memory_step_failed_cells": mem_failed_cells,
        "memory_step_failure_cell_share": round(mem_cell_share, 4),
        "memory_step_failure_breakdown": breakdown,
        "degraded_e10": (http_fail_share > degraded_thresh) or (mem_cell_share > degraded_thresh),
    }
