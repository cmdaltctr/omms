#!/usr/bin/env python3
"""Experiment 32 runner: confirmatory third-party competitor evaluation on SWE-bench Verified.

Thin entry point over the `exp32` package. Preserves the CLI surface and re-exports
public symbols imported by tests and companion scripts.
"""

from __future__ import annotations

import os  # noqa: F401
import subprocess  # noqa: F401
import sys
import time  # noqa: F401
from pathlib import Path

_HERE = Path(__file__).resolve().parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))

from exp32.paths import ensure_experiment_sys_path  # noqa: E402

ensure_experiment_sys_path()

import runlib  # noqa: E402

from exp32.arms_config import (  # noqa: E402, F401
    active_oracle_preferences,
    assert_probe_uses_only_pilot_tasks,
    assert_rehearsal_uses_only_pilot_tasks,
    estimate_rehearsal_plan,
    load_surviving_preferences,
    normalise_lifecycle_stress,
    plan_exp32_sequences,
    prepare_sequence_home,
)
from exp32.budget import (  # noqa: E402, F401
    _open_res_path,
    enforce_ceiling_policy,
    load_open_reservations,
    open_ledgers,
    recover_session_cost_usd,
    save_open_reservations,
    sweep_stranded_reservations,
)
from exp32.cli import build_arg_parser, main  # noqa: E402, F401
from exp32.competitor_checks import (  # noqa: E402, F401
    _check_one_competitor,
    _start_offline_side_stub,
    _verify_pi_rpc_offline_load,
    cmd_check_competitor,
    cmd_sweep_competitors,
    cmd_warm_competitor,
)
from exp32.competitor_registry import competitor_health_timeout  # noqa: E402, F401
from exp32.docker_images import (  # noqa: E402, F401
    cmd_pull_images,
    docker,
    pull_task_images,
    snapshot_patch,
    start_workspace,
    stop_workspace,
    sweep_containers,
    task_images_from_manifest,
)
from exp32.grading import cmd_grade  # noqa: E402, F401
from exp32.guards import (  # noqa: E402, F401
    OutageGuard,
    alert_owner,
    extract_returned_models,
    model_id_matches,
    verify_returned_model_ids,
)
from exp32.omms_install import (  # noqa: E402, F401
    cmd_install_omms,
    ensure_omms_installed,
    prepare_shared_embedding_cache,
)
from exp32.paths import (  # noqa: E402, F401
    ALERTS_FILE,
    CLAUDE_MEM_RULES_LOG_FILE,
    COMPETITOR_CLI_SLUGS,
    DATASET,
    DEFAULT_SMOKE_REPO_A_PILOT_INDEXES,
    DEFAULT_SMOKE_REPO_B_PILOT_INDEX,
    DEVIATIONS_FILE,
    DOCKER_TIMEOUT,
    EXP29_DIR,
    EXP29_EXT_DIR,
    EXP30_DIR,
    FROZEN_PATH,
    HERE,
    HEX40_RE,
    KEEP_FIELDS,
    MODEL_DRIFT_FILE,
    NAME_PREFIX,
    OPEN_RESERVATIONS_FILE,
    OUTPUT_DIR,
    PAUSED_SEQUENCES_FILE,
    PI_EXT_DIR,
    PLAN_PATH,
    PREFS_PATH,
    REPO_ROOT,
    ROWS_URL,
    SIDE_CALLS_FILE,
    SMOKE_INCONCLUSIVE_SHARED_FILES,
    SWEPT_RESERVATIONS_FILE,
    TASKS_PATH,
    TURN_TIMEOUT,
    VOLATILE_GATE_KEYS,
    AccountBlockStop,
    BudgetStop,
    FreezeGateError,
    InfraError,
    ModelIdDriftStop,
    OutageStop,
    ProviderUnavailableStop,
    docker_bin,
    fail,
    now,
    parse_iso_utc,
    pi_bin,
    secrets_dir,
)
from exp32.phase_runner import cmd_run_phase  # noqa: E402, F401
from exp32.pi_runner import execute_pi_turn  # noqa: E402, F401
from exp32.plan_manifest import (  # noqa: E402, F401
    build_exp32_manifest,
    canonical_plan_without_gate_keys,
    cmd_manifest,
    prior_experiment_instance_ids,
    verify_pinned_sha256,
    verify_two_commit_gate,
)
from exp32.probe import cmd_probe_decision, evaluate_probe_budget  # noqa: E402, F401
from exp32.host_utils import git  # noqa: E402, F401
from exp32.recorder import read_recorder_summary  # noqa: E402, F401
from exp32.relay import SideModelRelay  # noqa: E402, F401
from exp32.retry_policy import (  # noqa: E402, F401
    BACKOFF_SCHEDULE_SECONDS,
    ERROR_CLASS_ACCOUNT_BLOCK,
    ERROR_CLASS_TRANSIENT,
    classify_provider_error,
    compute_backoff_seconds,
    parse_retry_after_seconds,
)
from exp32.runner_context import RunnerContext  # noqa: E402, F401
from exp32.sequence_runner import (  # noqa: E402, F401
    execute_barriered_sequences,
    run_sequence,
)
from exp32.sequence_state import (  # noqa: E402, F401
    archive_and_restart_sequence,
    begin_sequence_task,
    end_sequence_task,
    load_paused_sequences,
    restore_sequence_task_state,
    save_paused_sequences,
    sequence_state_dirs,
)
from exp32.smoke import cmd_smoke, cmd_smoke_verdict  # noqa: E402, F401
from exp32.smoke_eval import (  # noqa: E402, F401
    _evaluate_smoke_arms_verdicts,
    _smoke_payload_sort_key,
    evaluate_competitor_smoke_arm,
    inspect_competitor_smoke_position3_request,
    inspect_omms_smoke_learning,
    inspect_smoke_position3_request,
    print_competitor_smoke_verdicts,
)
from exp32.smoke_store_inspect import (  # noqa: E402, F401
    _resolve_learning_session_ids,
    derive_smoke_learning_hints,
    inspect_competitor_smoke_store,
)
from exp32.smoke_verdicts import (  # noqa: E402, F401
    CLAUDE_MEM_CONTEXT_RE,
    CLAUDE_MEM_POINTER_LINE_RE,
    CLAUDE_MEM_RULES_RE,
    GENERIC_COMPETITOR_TAG_RE,
    GENERIC_EMPTY_RE,
    HINDSIGHT_EMPTY_HOLD_RE,
    HINDSIGHT_EMPTY_SEARCH_RE,
    HINDSIGHT_MEMORY_RE,
    HINDSIGHT_PAGES_RE,
    HINDSIGHT_PREAMBLE_RE,
    HINDSIGHT_RECORDED_EPISODE_RE,
    USER_PREFS_BLOCK_RE,
    USER_PREFS_TAG_OPEN_RE,
    _build_competitor_injection_dict,
    _collect_json_strings,
    _collect_prompt_strings,
    _evaluate_single_competitor_target_gate,
    _matches_any_hint,
    _resolve_smoke_arms,
    _sha256_text,
    _strip_single_outer_newlines,
    evaluate_competitor_smoke_arm_verdict,
    evaluate_gate_3_2_arm_verdict,
    evaluate_gate_3_2_overall_verdict,
    evaluate_gate_3_4_summary,
    extract_competitor_injection_from_request,
    extract_confirmed_rules_from_request,
    select_smoke_tasks,
)
from exp32.status import cmd_status  # noqa: E402, F401
from exp32.task_runner import run_single_task  # noqa: E402, F401

append_line, write_atomic = runlib.append_line, runlib.write_atomic

if __name__ == "__main__":
    raise SystemExit(main())
