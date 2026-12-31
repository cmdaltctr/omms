"""Shared paths, constants, binary resolvers, and custom exceptions for Experiment 33."""

from __future__ import annotations

import datetime
import os
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
REPO_ROOT = HERE.parents[1]
EXP29_DIR = HERE.parent / "29-generation-user-persona-2026-12-08"
EXP32_DIR = HERE.parent / "32-generation-user-preferences-competitors-2026-12-14"

PLAN_PATH = HERE / "plan.json"
OUTPUT_DIR = HERE / "output"
CC_HARNESS_DIR = HERE / "cc-harness"
CC_MCP_SCRIPT = CC_HARNESS_DIR / "container-bash-mcp.mjs"
OMMS_SUPERVISOR_SCRIPT = CC_HARNESS_DIR / "omms-web-supervisor.mjs"

EXP32_PLAN_PATH = EXP32_DIR / "plan.json"
TASKS_PATH = EXP32_DIR / "tasks.json"
PREFS_PATH = EXP32_DIR / "preferences.json"
FROZEN_PATH = EXP32_DIR / "preferences-frozen.json"
EXP32_OMMS_ARM_R_CONFIG = EXP32_DIR / "configs" / "omms-arm-r.json"

ARMS: tuple[str, ...] = ("N_cc", "A_def", "A_shared", "R_cc")
AUTO_MEMORY_ARMS: frozenset[str] = frozenset({"A_def", "A_shared"})
OMMS_ARMS: frozenset[str] = frozenset({"R_cc"})

TURN_TIMEOUT = 30 * 60
DOCKER_TIMEOUT = 15 * 60
RETRY_BACKOFF_SECONDS: tuple[float, ...] = (15.0, 30.0, 60.0)
NAME_PREFIX = "exp33-"
ROWS_URL = (
    "https://datasets-server.huggingface.co/rows?dataset=princeton-nlp%2FSWE-bench_Verified"
    "&config=default&split=test&offset={offset}&length={length}"
)

OPEN_RESERVATIONS_FILE = "open-reservations.json"
SWEPT_RESERVATIONS_FILE = "swept-reservations.jsonl"
SIDE_CALLS_FILE = "side-model-calls.jsonl"
RUN_RECORDS_FILE = "run-records.jsonl"


class InfraError(Exception):
    """Provider outage, Docker failure, or zero-token reply: retried on restored state."""

    def __init__(self, message: str, *, local_fault: bool = False):
        super().__init__(message)
        self.local_fault = bool(local_fault)


class IsolationError(RuntimeError):
    """Raised immediately (fail-closed) when non-bare Claude Code isolation checks fail."""


class ArtefactVerificationError(RuntimeError):
    """Raised when a pinned tarball, embedding file, or frozen input fails verification."""


class BudgetStop(Exception):
    """A reservation was refused or ceiling reached: stop cleanly before the next turn."""


class OutageStop(Exception):
    """Consecutive infrastructure errors reached the configured threshold."""


class AccountBlockStop(Exception):
    """Account-level block (quota/spend/credit/auth): pause cleanly."""


def now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def claude_bin() -> str:
    return os.environ.get("CLAUDE_BIN", shutil.which("claude") or "claude")


def node_bin() -> str:
    return os.environ.get("NODE_BIN", shutil.which("node") or "node")


def docker_bin() -> str:
    return os.environ.get("DOCKER_BIN", "docker")


def secrets_dir() -> Path:
    return Path(os.environ.get("OMMS_SECRETS_DIR") or Path.home() / ".config" / "omms" / "secrets")


def fail(message: str, code: int = 2) -> int:
    print(message, file=sys.stderr)
    return code


def ensure_experiment_sys_path() -> None:
    """Put shared experiment directories on `sys.path` when invoked by an entry point."""
    for path_str in (str(HERE.parent), str(EXP29_DIR), str(HERE)):
        if path_str in sys.path:
            sys.path.remove(path_str)
        sys.path.insert(0, path_str)
