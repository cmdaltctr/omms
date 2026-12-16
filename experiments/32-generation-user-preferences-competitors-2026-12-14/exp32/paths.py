"""Shared paths, runner constants, exceptions, and small host helpers for Experiment 32."""

from __future__ import annotations

import datetime
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
REPO_ROOT = HERE.parents[1]
EXP29_DIR = HERE.parent / "29-generation-user-persona-2026-12-08"
EXP30_DIR = HERE.parent / "30-generation-user-preferences-robustness-2026-12-12"
COMPETITORS_DIR = HERE / "competitors"
CONFIGS_DIR = HERE / "configs"

PLAN_PATH = HERE / "plan.json"
TASKS_PATH = HERE / "tasks.json"
PREFS_PATH = HERE / "preferences.json"
FROZEN_PATH = HERE / "preferences-frozen.json"
OUTPUT_DIR = HERE / "output"
PI_EXT_DIR = HERE / "pi-ext"
EXP29_EXT_DIR = EXP29_DIR / "pi-ext"

TURN_TIMEOUT = 30 * 60
DOCKER_TIMEOUT = 15 * 60
NAME_PREFIX = "exp32-"
DATASET = "princeton-nlp/SWE-bench_Verified"
ROWS_URL = (
    "https://datasets-server.huggingface.co/rows?dataset=princeton-nlp%2FSWE-bench_Verified"
    "&config=default&split=test&offset={offset}&length={length}"
)
KEEP_FIELDS = ("instance_id", "repo", "base_commit", "created_at", "problem_statement", "version")
VOLATILE_GATE_KEYS = (
    "registered_commit",
    "run_gate_commit",
    "osf_url",
    "osf_doi",
    "osf_registered_at",
)
OPEN_RESERVATIONS_FILE = "open-reservations.json"
SWEPT_RESERVATIONS_FILE = "swept-reservations.jsonl"
PAUSED_SEQUENCES_FILE = "paused-sequences.json"
SIDE_CALLS_FILE = "side-model-calls.jsonl"
CLAUDE_MEM_RULES_LOG_FILE = "claude-mem-rules.jsonl"
MODEL_DRIFT_FILE = "model-id-drift.jsonl"
ALERTS_FILE = "alerts.jsonl"
DEVIATIONS_FILE = "deviations.jsonl"
HEX40_RE = re.compile(r"^[0-9a-f]{40}$")
DEFAULT_SMOKE_REPO_A_PILOT_INDEXES = (0, 2)
DEFAULT_SMOKE_REPO_B_PILOT_INDEX = 0
SMOKE_INCONCLUSIVE_SHARED_FILES = "inconclusive: learning sessions shared files"
COMPETITOR_CLI_SLUGS = ("hindsight", "claude-mem", "openviking", "agentmemory", "pi-memory", "primary")


class InfraError(Exception):
    """Provider outage, Docker failure, or zero-token reply: retried on restored state."""

    def __init__(self, message: str, *, local_fault: bool = False):
        super().__init__(message)
        self.local_fault = bool(local_fault)


class RunAborted(Exception):
    """Raised in sibling worker threads once another worker has already requested a stop."""


class BudgetStop(Exception):
    """A reservation was refused or ceiling reached: stop cleanly before the next turn."""


class OutageStop(Exception):
    """Consecutive infrastructure errors hit the plan.json threshold: archive and stop."""


class AccountBlockStop(Exception):
    """Account-level block (quota/spend/credit/auth): pause model sequences and alert TOP-UP NEEDED."""

    def __init__(
        self,
        message: str,
        *,
        provider: str,
        model: str,
        run_id: str,
        position: int,
        reason: str = "",
    ):
        super().__init__(message)
        self.provider = provider
        self.model = model
        self.run_id = run_id
        self.position = position
        self.reason = reason


class ProviderUnavailableStop(Exception):
    """Transient error persisted past the 1-hour limit: pause cleanly and alert PROVIDER UNAVAILABLE."""

    def __init__(
        self,
        message: str,
        *,
        provider: str,
        model: str,
        run_id: str,
        position: int,
        reason: str = "",
    ):
        super().__init__(message)
        self.provider = provider
        self.model = model
        self.run_id = run_id
        self.position = position
        self.reason = reason


class ModelIdDriftStop(Exception):
    """API-returned model identifier drifted from plan.json (Edge Case E4): stop stratum."""


class FreezeGateError(RuntimeError):
    """Two-commit freeze gate validation failure (Section 13.2)."""


def now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso_utc(ts: str) -> datetime.datetime:
    return datetime.datetime.fromisoformat(ts.replace("Z", "+00:00"))


def pi_bin() -> str:
    local_pi = Path.home() / ".pi" / "agent" / "bin" / "pi"
    return os.environ.get("PI_BIN", str(local_pi) if local_pi.is_file() else "pi")


def docker_bin() -> str:
    return os.environ.get("DOCKER_BIN", "docker")


def secrets_dir() -> Path:
    return Path(os.environ.get("OMMS_SECRETS_DIR") or Path.home() / ".config" / "omms" / "secrets")


def fail(message: str, code: int = 2) -> int:
    print(message, file=sys.stderr)
    return code


def ensure_experiment_sys_path() -> None:
    """Put the shared experiment directories on `sys.path` when invoked by an entry point."""
    for path_str in (str(HERE.parent), str(EXP29_DIR), str(HERE)):
        if path_str in sys.path:
            sys.path.remove(path_str)
        sys.path.insert(0, path_str)
