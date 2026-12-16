"""OMMS tarball scratch installer and competitor adapter layer for Experiment 32.

Thin public compatibility facade re-exporting the `exp32` competitor, process-lifecycle,
and OMMS installation modules.
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

_HERE = Path(__file__).resolve().parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))

from exp32.competitor_base import CompetitorAdapter  # noqa: E402, F401
from exp32.competitor_session import (  # noqa: E402, F401
    DEFAULT_COMPETITOR_HEALTH_TIMEOUT_SECONDS,
    CompetitorSession,
    format_session_log_tail,
)
from exp32.competitor_meta import (  # noqa: E402, F401
    ALL_COMPETITOR_ARMS,
    COMPETITOR_CROSS_ARMS,
    COMPETITOR_DEFAULT_ARMS,
    FALLBACK_COMPETITOR_ORDER,
    OMMS_ARMS,
    PINNED_COMPETITOR_METADATA,
    STATEFUL_ARMS,
    ArtefactVerificationError,
    CompetitorStartError,
    CompetitorVendorGapError,
    active_arms_for_model,
    resolve_arm_competitor,
)
from exp32.competitor_registry import (  # noqa: E402, F401
    ADAPTER_CLASSES,
    build_adapter,
)
from exp32.omms_install import (  # noqa: E402, F401
    assert_not_worktree_dist,
    ensure_pinned_tarball,
    install_omms_from_tarball,
    load_omms_arm_config,
    locate_embedding_cache,
    verify_embedding_cache,
)
from exp32.paths import (  # noqa: E402, F401
    COMPETITORS_DIR,
    CONFIGS_DIR,
    HERE,
    REPO_ROOT,
)
from exp32.host_utils import (  # noqa: E402, F401
    _SECRET_PATTERNS,
    _candidate_bin_dirs,
    _http_json_request,
    _reserved_host_ports,
    _set_tree_writable,
    allocate_free_port,
    build_isolated_path,
    read_log_tail,
    redact_log_secrets,
    resolve_tool_binary,
    sha256_file,
    sha512_integrity_file,
)
from exp32.process_lifecycle import (  # noqa: E402, F401
    _needle_in_text,
    _normalise_path_needles,
    _parse_ps_table,
    _read_process_tables,
    _signal_processes,
    _stop_pg0_data_dir,
    list_processes_for_paths,
    sweep_competitor_processes,
    terminate_processes_for_paths,
)
from exp32.tool_agentmemory import AgentMemoryAdapter  # noqa: E402, F401
from exp32.tool_claude_mem import (  # noqa: E402, F401
    ClaudeMemAdapter,
    _extract_work_view_refresh_info,
    drain_claude_mem_queue,
    refresh_and_approve_claude_mem_rules,
)
from exp32.tool_hindsight import (  # noqa: E402, F401
    _HINDSIGHT_TERMINAL_OP_STATUSES,
    HindsightAdapter,
    drain_hindsight_operations,
)
from exp32.tool_openviking import OpenVikingAdapter  # noqa: E402, F401
from exp32.tool_pi_memory import PiMemoryAdapter  # noqa: E402, F401

__all__ = [
    "os",
    "subprocess",
    "HERE",
    "REPO_ROOT",
    "COMPETITORS_DIR",
    "CONFIGS_DIR",
    "OMMS_ARMS",
    "COMPETITOR_CROSS_ARMS",
    "COMPETITOR_DEFAULT_ARMS",
    "ALL_COMPETITOR_ARMS",
    "STATEFUL_ARMS",
    "FALLBACK_COMPETITOR_ORDER",
    "PINNED_COMPETITOR_METADATA",
    "ArtefactVerificationError",
    "CompetitorVendorGapError",
    "CompetitorStartError",
    "redact_log_secrets",
    "read_log_tail",
    "resolve_tool_binary",
    "build_isolated_path",
    "sha256_file",
    "sha512_integrity_file",
    "allocate_free_port",
    "list_processes_for_paths",
    "terminate_processes_for_paths",
    "sweep_competitor_processes",
    "ensure_pinned_tarball",
    "assert_not_worktree_dist",
    "install_omms_from_tarball",
    "locate_embedding_cache",
    "verify_embedding_cache",
    "load_omms_arm_config",
    "CompetitorSession",
    "DEFAULT_COMPETITOR_HEALTH_TIMEOUT_SECONDS",
    "format_session_log_tail",
    "CompetitorAdapter",
    "HindsightAdapter",
    "ClaudeMemAdapter",
    "OpenVikingAdapter",
    "AgentMemoryAdapter",
    "PiMemoryAdapter",
    "ADAPTER_CLASSES",
    "build_adapter",
    "resolve_arm_competitor",
    "active_arms_for_model",
    "drain_claude_mem_queue",
    "refresh_and_approve_claude_mem_rules",
    "drain_hindsight_operations",
]
