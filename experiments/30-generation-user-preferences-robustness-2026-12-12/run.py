#!/usr/bin/env python3
"""Experiment 30 runner: Studies A, B, and C + automated Opus probe gate + local Docker grading.

    python run.py probe-creds                       # cheap Anthropic + OpenRouter credential check
    python run.py run --stage stage1 [--resume]     # Study A (144) + B (360) + C Haiku (360) + Opus probe (5)
    python run.py opus-decision [--apply-amendment] # results-blind G2_opus_probe budget check
    python run.py run --stage study_c_opus --resume # approved Opus runs (355 full or 175 fallback)
    python run.py full [--resume]                   # Stage 1 -> opus-decision -> Stage 2 -> local Docker grade
    python run.py grade [--workers 2] [--resume]    # local Kiri Docker SWE-bench Verified grading ($0)

Reuses Experiment 29's read-only pure modules (rules.py, runlib.py, tasks.json, preferences*.json)
without modifying anything in Experiment 29. Exit code 3 means a budget cap stopped the run cleanly.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import contextlib
import datetime
import fcntl
import hashlib
import json
import math
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import urllib.request
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[1]
EXP29_DIR = HERE.parent / "29-generation-user-persona-2026-12-08"
PLAN_PATH = HERE / "plan.json"
MESSY_PATH = HERE / "messy-corrections.json"
TASKS_PATH = EXP29_DIR / "tasks.json"
FROZEN_PATH = EXP29_DIR / "preferences-frozen.json"
PREFS_PATH = EXP29_DIR / "preferences.json"
OUTPUT_DIR = HERE / "output"
PI_EXT_DIR = HERE / "pi-ext"
CONTAINER_SHELL_EXT = EXP29_DIR / "pi-ext" / "container-shell.ts"
STUDY_EXT = PI_EXT_DIR / "study-extension.ts"
OMMS_EXT = REPO_ROOT / "dist" / "adapters" / "pi" / "extension.js"
OMMS_CLI = REPO_ROOT / "dist" / "cli" / "index.js"
SECRETS_DIR = Path(os.environ.get("OMMS_SECRETS_DIR") or Path.home() / ".config" / "omms" / "secrets")
REAL_EMBED_CACHE = Path.home() / ".omms" / "data" / ".cache"
EXP29_ARCHIVE = Path(
    os.environ.get(
        "EXP29_ARCHIVE",
        str(
            Path.home()
            / "Development"
            / "DATA"
            / "omms"
            / "worktree-archives"
            / "2026-12-12-chore-exp29-main-run"
            / "exp29-output-main-complete.tgz"
        ),
    )
)
TURN_TIMEOUT = 30 * 60
DOCKER_TIMEOUT = 15 * 60
RETRY_BACKOFF_SECONDS = (5.0, 15.0, 30.0)
NAME_PREFIX = "persona30-"
ROWS_URL = (
    "https://datasets-server.huggingface.co/rows?dataset=princeton-nlp%2FSWE-bench_Verified"
    "&config=default&split=test&offset={offset}&length={length}"
)
INJECTIONS_FILE = "injections.jsonl"
PERSONA_USAGE_FILE = "persona-usage.jsonl"

OMMS_ARMS = ("M", "L", "P", "U")
PERSONA_LEARN_ARMS = ("L", "P")
PERSONA_INJECT_ONLY_ARMS = ("O_sys",)

for p in (str(EXP29_DIR), str(HERE.parent)):
    if p not in sys.path:
        sys.path.insert(0, p)

import rules  # noqa: E402
import runlib  # noqa: E402
from spending import Budget  # noqa: E402


class InfraError(Exception):
    """Provider outage, Docker failure, or zero-token reply: retried, then an infra_error row."""


class BudgetStop(Exception):
    """A budget reservation was refused or ceiling reached: stop cleanly before the next turn."""


class DockerOutageStop(Exception):
    """Docker daemon unreachable across retries: stop cleanly instead of burning cells."""


def pi_bin() -> str:
    local_pi = Path.home() / ".pi" / "agent" / "bin" / "pi"
    return os.environ.get("PI_BIN", str(local_pi) if local_pi.is_file() else "pi")


def docker_bin() -> str:
    return os.environ.get("DOCKER_BIN", "docker")


def now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def rel(path: Path) -> str:
    return str(path.relative_to(OUTPUT_DIR.parent))


def fail(message: str, code: int = 2) -> int:
    print(message, file=sys.stderr)
    return code


def git(args: list[str], cwd: Path) -> str | None:
    try:
        out = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, errors="replace", timeout=120)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return out.stdout if out.returncode == 0 else None


append_line, write_atomic = runlib.append_line, runlib.write_atomic


# ---------------------------------------------------------------- pure helpers


def persona_mode_for_arm(arm: str) -> str:
    """STUDY_PERSONA env value: 'on' for L/P, 'inject_only' for O_sys, 'off' otherwise."""
    if arm in PERSONA_LEARN_ARMS:
        return "on"
    if arm in PERSONA_INJECT_ONLY_ARMS:
        return "inject_only"
    return "off"


def messy_variant_index(repeat: int, position: int, item_id: str, count: int = 4) -> int:
    """Deterministic phrasing selector: sha256(f'{repeat}:{position}:{item_id}') mod count."""
    digest = hashlib.sha256(f"{repeat}:{position}:{item_id}".encode("utf-8")).hexdigest()
    return int(digest, 16) % count


def format_messy_bundle(repeat: int, position: int, item_ids: list[str], bank: dict) -> str:
    """Format deterministic naturalistic conversational corrections, bundled into 1-2 paragraphs."""
    if not item_ids:
        return ""
    items = bank["items"]
    parts: list[str] = []
    for iid in item_ids:
        variants = items[iid]
        parts.append(variants[messy_variant_index(repeat, position, iid, len(variants))])
    if len(parts) == 1:
        return parts[0]
    openers = bank.get("bundle_openers") or [""]
    opener = openers[messy_variant_index(repeat, position, "bundle", len(openers))]
    if len(parts) >= 4:
        mid = math.ceil(len(parts) / 2)
        body = " ".join(parts[:mid]) + "\n\n" + " ".join(parts[mid:])
    else:
        body = " ".join(parts)
    return f"{opener} {body}".strip() if opener else body


def build_turn2_directives(
    position: int,
    repeat: int,
    broken: list[str],
    lifecycle_stress: dict | None,
    prefs: list[dict],
    correction_style: str,
    messy_bank: dict | None = None,
) -> tuple[list[str], list[str], str]:
    """Build Turn 2 (active_broken, scripted_events, turn2_message) for textbook or messy style."""
    stress = lifecycle_stress or {}
    rev = stress.get("reversed_preference")
    active_broken = list(broken)
    events: list[str] = []
    extra_textbook: list[str] = []
    if rev and position >= rev["reverse_at_position"]:
        active_broken = [p for p in active_broken if p != rev["id"]]
        if position == rev["reverse_at_position"]:
            events.append(f"reverse:{rev['id']}")
            extra_textbook.append(rev.get("textbook_message") or rev["message"])
    for item in stress.get("one_offs", []):
        if position == item["position"]:
            events.append(item["id"])
            extra_textbook.append(item.get("textbook_message") or item["message"])

    if correction_style == "naturalistic_messy":
        if messy_bank is None:
            raise ValueError("messy_bank is required for naturalistic_messy correction_style")
        wanted = set(active_broken)
        ordered_broken = [p["id"] for p in prefs if p["id"] in wanted]
        msg = format_messy_bundle(repeat, position, [*ordered_broken, *events], messy_bank)
        return active_broken, events, msg

    parts = [rules.correction_message(active_broken, prefs)] if active_broken else []
    parts.extend(extra_textbook)
    return active_broken, events, " ".join(parts)


def seed_oracle_preferences_md(surviving: list[str], prefs: list[dict]) -> str:
    """Pre-seeded read-only user-preferences.md for Study A Arm O_sys (8 frozen oracle rules)."""
    by_id = {p["id"]: p for p in prefs}
    lines = [
        "# User preferences",
        "",
        "Preferences learned from what you wrote. Edit or delete any line.",
        'Only the items under "Confirmed" are sent to the agent.',
        "",
        "## Confirmed",
        "",
    ]
    for idx, pid in enumerate(surviving, start=1):
        lines.append(f"- [p{idx}] {by_id[pid]['oracle']} (support: 2 sessions)")
    lines.extend(["", "## Candidates", "", "## Retired", ""])
    return "\n".join(lines)


def omms_config_for_arm(arm: str, plan: dict, env_key_present: bool, provider: str) -> dict:
    """Scratch OMMS config for one arm; Arm U merges shipped profile overrides from plan.json."""
    cap_model = plan["settings"]["omms"]["capture_model"]
    cfg = runlib.omms_config(cap_model, env_key_present, provider)
    if arm == "U":
        overrides = plan["studies"]["study_a"]["arm_details"]["U"]["omms_overrides"]
        cfg.update(overrides)
    return cfg


def pi_env_exp30(
    base: dict,
    *,
    home: str,
    study_dir: str,
    persona_mode: str,
    container: str,
    docker_exe: str,
    persona_settings: dict,
    persona_provider: str,
    extra_env: dict[str, str] | None = None,
    base_commit: str | None = None,
) -> dict:
    """Environment for one Experiment 30 Pi turn, supporting STUDY_PERSONA=off|on|inject_only."""
    env = runlib.pi_env(
        base,
        home=home,
        study_dir=study_dir,
        persona=(persona_mode == "on"),
        container=container,
        docker_bin=docker_exe,
        persona_settings=persona_settings,
        persona_provider=persona_provider,
        extra_env=extra_env,
        base_commit=base_commit,
    )
    env["STUDY_PERSONA"] = persona_mode
    return env


def validate_provider_ceilings(providers: set[str], plan: dict) -> str | None:
    """Refuse if any required provider has a <= 0.0 budget ceiling (e.g. Google $0.00)."""
    ceilings = plan["budget"].get("ceilings_by_provider", {})
    for prov in sorted(providers):
        if prov in ceilings and float(ceilings[prov]) <= 0.0:
            return f"Provider '{prov}' has budget ceiling ${float(ceilings[prov]):.2f}; zero {prov} calls permitted."
    return None


def evaluate_opus_probe(
    spent_anthropic_usd: float,
    probe_costs_usd: list[float],
    *,
    anthropic_ceiling: float = 165.0,
    remaining_full: int = 355,
    remaining_fallback: int = 175,
    safety_factor: float = 1.25,
    expected_probe_runs: int = 5,
) -> dict:
    """Automated results-blind G2_opus_probe budget rule (uses cost figures only, never outcomes)."""
    n = len(probe_costs_usd)
    if n < expected_probe_runs:
        return {
            "decision": "incomplete",
            "probe_runs_found": n,
            "expected_probe_runs": expected_probe_runs,
            "spent_anthropic_usd": spent_anthropic_usd,
            "anthropic_ceiling": anthropic_ceiling,
            "approved_repeats": [],
        }
    mean_probe = sum(probe_costs_usd) / n
    projected_full = spent_anthropic_usd + remaining_full * (mean_probe * safety_factor)
    projected_fallback = spent_anthropic_usd + remaining_fallback * (mean_probe * safety_factor)
    if projected_full <= anthropic_ceiling:
        decision = "full"
        approved_repeats = [1, 2, 3, 4, 5, 6]
    elif projected_fallback <= anthropic_ceiling:
        decision = "fallback_3_repeats"
        approved_repeats = [1, 2, 3]
    else:
        decision = "stop"
        approved_repeats = []
    return {
        "decision": decision,
        "results_blind": True,
        "probe_runs_found": n,
        "mean_opus_probe_usd": mean_probe,
        "safety_factor": safety_factor,
        "spent_anthropic_usd": spent_anthropic_usd,
        "projected_full_usd": projected_full,
        "projected_fallback_usd": projected_fallback,
        "anthropic_ceiling": anthropic_ceiling,
        "approved_repeats": approved_repeats,
        "evaluated_at": now(),
    }


def plan_study_sequences(
    stage: str,
    plan: dict,
    windows: dict,
    *,
    limit: int | None = None,
    opus_repeats: list[int] | None = None,
    output_dir: Path = OUTPUT_DIR,
    omms_ext: Path = OMMS_EXT,
) -> list[dict]:
    """Build ordered sequence specs for a study slice or full Stage 1."""
    design = plan["design"]
    studies = plan["studies"]
    shell, study = str(CONTAINER_SHELL_EXT), str(STUDY_EXT)
    out: list[dict] = []

    def add_block(
        phase: str,
        model: str,
        arms: list[str],
        repeats: list[int],
        correction_style: str,
        seq_limit: int | None,
        *,
        rotate_arms: bool = True,
    ) -> None:
        for rep in repeats:
            ordered_arms = runlib.rotate(arms, rep - 1) if rotate_arms else list(arms)
            for arm in ordered_arms:
                run_id = f"{phase}/{model}/{arm}/r{rep}"
                exts = [shell, str(omms_ext), study] if arm in OMMS_ARMS else [shell, study]
                out.append(
                    {
                        "phase": phase,
                        "model": model,
                        "arm": arm,
                        "repeat": rep,
                        "run_id": run_id,
                        "correction_style": correction_style,
                        "extensions": exts,
                        "dir": output_dir / phase / model / f"{arm}-r{rep}",
                        "correction": True,
                        "tasks": runlib.sequence_tasks(windows, design["block_order"][str(rep)], seq_limit),
                    }
                )

    if stage in ("study_a", "stage1"):
        sa = studies["study_a"]
        add_block("study_a", sa["model"], sa["arms"], list(range(1, sa["repeats"] + 1)), sa["correction_style"], limit)

    if stage in ("study_b", "stage1"):
        sb = studies["study_b"]
        add_block("study_b", sb["model"], sb["arms"], list(range(1, sb["repeats"] + 1)), sb["correction_style"], limit)

    if stage in ("study_c_haiku", "stage1"):
        sc = studies["study_c"]
        add_block(
            "study_c",
            "claude-haiku-5-5",
            sc["arms"],
            list(range(1, sc["repeats"] + 1)),
            sc["correction_style"],
            limit,
        )

    if stage in ("opus_probe", "stage1"):
        sc = studies["study_c"]
        probe = sc["opus_probe"]
        add_block(
            "study_c",
            "claude-opus-5-5",
            probe["arms"],
            [int(probe["repeat"])],
            sc["correction_style"],
            1 if limit is None else min(1, limit),
            rotate_arms=False,
        )

    if stage == "study_c_opus":
        sc = studies["study_c"]
        reps = list(opus_repeats) if opus_repeats is not None else list(range(1, sc["repeats"] + 1))
        add_block("study_c", "claude-opus-5-5", sc["arms"], reps, sc["correction_style"], limit)

    if not out:
        raise ValueError(f"Unknown or empty stage: {stage}")
    return out


def verify_frozen_inputs(plan: dict, here: Path = HERE) -> str | None:
    """Verify every pinned file in plan.json['frozen'] resolves to the exact file run.py reads."""
    frozen = plan.get("frozen", [])
    exp29_dir = here.parent / "29-generation-user-persona-2026-12-08"
    expected_targets = {
        "tasks.json": (exp29_dir / "tasks.json").resolve(),
        "preferences.json": (exp29_dir / "preferences.json").resolve(),
        "preferences-frozen.json": (exp29_dir / "preferences-frozen.json").resolve(),
        "messy-corrections.json": (here / "messy-corrections.json").resolve(),
    }
    resolved_pins: set[Path] = set()
    for entry in frozen:
        target = (here / entry["file"]).resolve()
        if not target.is_file():
            return f"Frozen file missing: {entry['file']}"
        if target.name == "tasks.json":
            manifest = json.loads(target.read_text(encoding="utf-8"))
            actual = runlib.canonical_sha256(manifest["repositories"])
        else:
            actual = hashlib.sha256(target.read_bytes()).hexdigest()
        if actual != entry.get("sha256"):
            return f"Frozen checksum mismatch for {entry['file']}: expected {entry.get('sha256')}, got {actual}."
        resolved_pins.add(target)
    missing_pins = sorted(name for name, path in expected_targets.items() if path not in resolved_pins)
    if missing_pins:
        return f"plan.json `frozen` is missing required pins for exact runtime inputs: {', '.join(missing_pins)}."
    return None


def _plan_diff_is_only_fallback_amendment(repo_root: Path, plan_rel: str, plan_path: Path) -> bool:
    """True when working-tree plan.json differs from HEAD strictly by appended automated G2_opus_probe fallback amendment(s)."""
    committed_raw = git(["show", f"HEAD:{plan_rel}"], repo_root)
    if committed_raw is None or not plan_path.is_file():
        return False
    try:
        committed = json.loads(committed_raw)
        current = json.loads(plan_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return False
    cur_amendments = current.get("amendments")
    base_amendments = committed.get("amendments") or []
    if not isinstance(cur_amendments, list) or len(cur_amendments) <= len(base_amendments):
        return False
    if cur_amendments[: len(base_amendments)] != base_amendments:
        return False
    added = cur_amendments[len(base_amendments) :]
    if not all(
        isinstance(e, dict)
        and (
            "approved_opus_repeats" in e
            or "Automated G2_opus_probe budget fallback" in str(e.get("summary", ""))
        )
        for e in added
    ):
        return False
    stripped = dict(current)
    if "amendments" in committed:
        stripped["amendments"] = base_amendments
    else:
        stripped.pop("amendments", None)
    return stripped == committed


def check_pre_run_clean_tree(repo_root: Path, here: Path = HERE, *, allow_plan_json: bool = False) -> str | None:
    """Require a committed clean git tree (allowing experiment.json, plus plan.json strictly for an appended fallback amendment)."""
    status = git(["status", "--porcelain"], repo_root)
    if status is None:
        return "Could not read git status. Run from a committed git worktree."
    try:
        exp_rel = here.resolve().relative_to(repo_root.resolve()).as_posix()
    except ValueError:
        exp_rel = "."
    allowed = {f"{exp_rel}/experiment.json"}
    plan_rel = f"{exp_rel}/plan.json"
    if allow_plan_json and _plan_diff_is_only_fallback_amendment(repo_root, plan_rel, here / "plan.json"):
        allowed.add(plan_rel)
    dirty: list[str] = []
    for line in status.splitlines():
        if not line.strip():
            continue
        for raw_path in line[3:].strip().split(" -> "):
            path = raw_path.strip().strip('"')
            if path and path not in allowed:
                dirty.append(path)
    if dirty:
        return f"Uncommitted changes found outside experiment.json: {', '.join(dirty)}. Commit the pre-run freeze first."
    return None


def parallel_workers_for(seqs: list[dict], plan: dict) -> int:
    """Resolve worker concurrency for a stage, honouring optional design.parallel_sequences_by_model."""
    default_n = int(plan["design"]["parallel_sequences"])
    by_model = plan["design"].get("parallel_sequences_by_model") or {}
    models = {s["model"] for s in seqs}
    limits = [int(by_model[m]) for m in models if m in by_model]
    return max(1, min(default_n, *limits)) if limits else max(1, default_n)


def needed_providers(seqs: list[dict], plan: dict) -> set[str]:
    rate = plan["rate_card"]
    provs = {runlib.model_provider(s["model"], rate) for s in seqs}
    if any(s["arm"] in OMMS_ARMS for s in seqs):
        provs.add(runlib.model_provider(plan["settings"]["omms"]["capture_model"], rate))
    if any(s["arm"] in PERSONA_LEARN_ARMS for s in seqs):
        provs.add(runlib.model_provider(plan["settings"]["persona"]["model"], rate))
    return provs


# ---------------------------------------------------------------- Docker workspace


def docker(*args: str) -> str:
    try:
        out = subprocess.run(
            [docker_bin(), *args], capture_output=True, text=True, timeout=DOCKER_TIMEOUT, stdin=subprocess.DEVNULL
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        raise InfraError(f"docker {args[0]} failed: {type(error).__name__}") from None
    if out.returncode != 0:
        raise InfraError(f"docker {args[0]} exited {out.returncode}")
    return out.stdout.strip()


def docker_daemon_ready() -> bool:
    """True when the local Kiri/Docker daemon answers `docker info` cleanly."""
    try:
        out = subprocess.run(
            [docker_bin(), "info"], capture_output=True, text=True, timeout=15, stdin=subprocess.DEVNULL
        )
        return out.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def sweep_containers() -> None:
    names = docker("ps", "-a", "--filter", f"name=^{NAME_PREFIX}", "--format", "{{.Names}}")
    for name in names.split():
        docker("rm", "-f", name)


def start_workspace(instance_id: str, work: Path) -> str:
    image = runlib.image_name(instance_id)
    if work.exists():
        shutil.rmtree(work)
    work.parent.mkdir(parents=True, exist_ok=True)
    copier = f"{NAME_PREFIX}cp-{uuid.uuid4().hex[:12]}"
    docker("create", "--name", copier, image)
    try:
        docker("cp", f"{copier}:/testbed", str(work))
    finally:
        docker("rm", "-f", copier)
    name = f"{NAME_PREFIX}{uuid.uuid4().hex[:12]}"
    docker(
        "run",
        "-d",
        "--init",
        "--platform",
        "linux/amd64",
        "--name",
        name,
        "--network",
        "none",
        "-v",
        f"{work}:/testbed",
        "-v",
        f"{work}:{work}",
        "-w",
        str(work),
        image,
        "sleep",
        "infinity",
    )
    return name


def snapshot_patch(work: Path, base: str) -> str:
    if git(["add", "-A", "-N"], work) is None:
        raise InfraError("git add -N failed")
    patch = git(["diff", "--no-ext-diff", "--no-color", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", base], work)
    git(["reset", "-q"], work)
    if patch is None:
        raise InfraError("git diff failed")
    return patch


# ---------------------------------------------------------------- scratch home


def prepare_home(
    seq: dict, plan: dict, cache: Path, keys: dict[str, str], surviving: list[str], prefs: list[dict]
) -> None:
    """Prepare scratch HOME, OMMS config (including Arm U overrides), and O_sys pre-seeded file."""
    seq_dir, arm = seq["dir"], seq["arm"]
    home, agent = seq_dir / "home", seq_dir / "home" / ".pi" / "agent"
    agent.mkdir(parents=True, exist_ok=True)
    (agent / "auth.json").unlink(missing_ok=True)
    cap_model = plan["settings"]["omms"]["capture_model"]
    cap_prov = runlib.model_provider(cap_model, plan["rate_card"])
    cfg = omms_config_for_arm(arm, plan, runlib.PROVIDER_ENV.get(cap_prov, "") in keys, cap_prov)
    write_atomic(home / ".config" / "omms" / "omms.json", json.dumps(cfg, indent=2) + "\n")
    runlib.ensure_cache_link(home, cache)
    for sub in ("study", "sessions"):
        (seq_dir / sub).mkdir(exist_ok=True)
    if arm in PERSONA_INJECT_ONLY_ARMS:
        write_atomic(seq_dir / "study" / "user-preferences.md", seed_oracle_preferences_md(surviving, prefs))


def shared_cache(need_model: bool) -> Path | None:
    target = OUTPUT_DIR / "embedding-cache"
    if not target.exists() and REAL_EMBED_CACHE.is_dir():
        shutil.copytree(REAL_EMBED_CACHE, OUTPUT_DIR / "embedding-cache.tmp", symlinks=False, dirs_exist_ok=True)
        (OUTPUT_DIR / "embedding-cache.tmp").replace(target)
    target.mkdir(parents=True, exist_ok=True)
    node = os.environ.get("NODE_BIN", "node")
    return target if not need_model or runlib.warm_cache(target, OUTPUT_DIR / "warm-home", node, OMMS_CLI) else None


# ---------------------------------------------------------------- execution


class Run:
    def __init__(
        self,
        plan: dict,
        surviving: list[str],
        messy_bank: dict,
        ledgers: dict,
        overruns: dict,
        done: set,
        cache: Path,
        keys: dict[str, str],
    ):
        self.plan, self.surviving, self.messy_bank = plan, surviving, messy_bank
        self.ledgers, self.overruns, self.done, self.cache, self.keys = ledgers, overruns, done, cache, keys
        self.prefs = rules.load_preferences(PREFS_PATH)
        self.rows_lock, self.budget_lock, self.stop = threading.Lock(), threading.Lock(), threading.Event()

    def reserve(self, model: str, arm: str) -> dict[str | None, str]:
        res_map = self.plan["budget"]["reserve_per_turn_usd"]
        ceilings = self.plan["budget"].get("ceilings_by_provider", {})
        rate = self.plan["rate_card"]
        amounts: dict[str | None, float] = {}
        prov = runlib.model_provider(model, rate)
        if prov in ceilings and float(ceilings[prov]) <= 0.0:
            self.stop.set()
            raise BudgetStop()
        amounts[prov] = amounts.get(prov, 0.0) + res_map[model]
        side_models: list[str] = []
        if arm in OMMS_ARMS:
            side_models.append(self.plan["settings"]["omms"]["capture_model"])
        if arm in PERSONA_LEARN_ARMS:
            side_models.append(self.plan["settings"]["persona"]["model"])
        for sm in side_models:
            sprov = runlib.model_provider(sm, rate)
            if sprov in ceilings and float(ceilings[sprov]) <= 0.0:
                self.stop.set()
                raise BudgetStop()
            amounts[sprov] = amounts.get(sprov, 0.0) + res_map.get(sm, 0.05)
        needed: dict[str | None, float] = {None: sum(amounts.values())}
        for p, amt in amounts.items():
            if p in self.ledgers:
                needed[p] = amt
        with self.budget_lock:
            if self.stop.is_set():
                raise BudgetStop()
            if any(
                self.ledgers[k].used + self.overruns[k] + amt > self.ledgers[k].state["limit"]
                for k, amt in needed.items()
            ):
                self.stop.set()
                raise BudgetStop()
            return {k: self.ledgers[k].reserve(amt) for k, amt in needed.items()}

    def _settle_one(self, key: str | None, ticket: str | None, cost: float) -> None:
        ledger = self.ledgers[key]
        reserved = ledger.state["calls"][ticket] if ticket else 0.0
        if ticket:
            ledger.settle(ticket, min(cost, reserved))
        if cost > reserved:
            excess = cost - reserved
            try:
                ledger.settle(ledger.reserve(excess), excess)
            except ValueError:
                name = "budget-overruns.jsonl" if key is None else f"budget-overruns-{key}.jsonl"
                append_line(OUTPUT_DIR / name, {"at": now(), "usd": excess})
                self.overruns[key] += excess
                self.stop.set()

    def settle(
        self,
        tickets: dict[str | None, str],
        agent_cost: float,
        sides: list[tuple[str, float]] | None = None,
        *,
        agent_provider: str | None = None,
    ) -> None:
        extra = [(p, c) for p, c in (sides or []) if c > 0]
        by_prov: dict[str, float] = {}
        if agent_provider is not None:
            by_prov[agent_provider] = agent_cost
        for sp, sc in extra:
            by_prov[sp] = by_prov.get(sp, 0.0) + sc
        with self.budget_lock:
            self._settle_one(None, tickets.get(None), agent_cost + sum(c for _, c in extra))
            for p, ticket in tickets.items():
                if p is not None and p in self.ledgers:
                    self._settle_one(p, ticket, by_prov.pop(p, 0.0))
            for sp, sc in by_prov.items():
                if sc > 0 and sp in self.ledgers:
                    self._settle_one(sp, None, sc)

    def write_row(self, row: dict, patch: str | None) -> None:
        with self.rows_lock:
            append_line(OUTPUT_DIR / "rows.jsonl", row)
            if patch is not None:
                append_line(
                    OUTPUT_DIR / "predictions.jsonl",
                    {"instance_id": row["instance_id"], "model_name_or_path": row["run_id"], "model_patch": patch},
                )


def turn(run: Run, seq: dict, ctx: dict, prompt: str, session: str | None, tag: str) -> dict:
    settings, rate, study_dir = run.plan["settings"], run.plan["rate_card"], ctx["study_dir"]
    argv = runlib.pi_argv(
        pi_bin(),
        model=seq["model"],
        thinking=settings["thinking"],
        tools=settings["tools"],
        session_dir=str(seq["dir"] / "sessions"),
        extensions=seq["extensions"],
        prompt=prompt,
        session=session,
        provider=runlib.model_provider(seq["model"], rate),
    )
    seq_keys = {
        runlib.PROVIDER_ENV[p]: run.keys[runlib.PROVIDER_ENV[p]]
        for p in needed_providers([seq], run.plan)
        if runlib.PROVIDER_ENV.get(p) in run.keys
    }
    env = pi_env_exp30(
        dict(os.environ),
        home=str(seq["dir"] / "home"),
        study_dir=str(study_dir),
        persona_mode=persona_mode_for_arm(seq["arm"]),
        container=ctx["container"],
        docker_exe=docker_bin(),
        persona_settings=settings["persona"],
        persona_provider=runlib.model_provider(settings["persona"]["model"], rate),
        extra_env=seq_keys,
        base_commit=ctx.get("base"),
    )
    agent_prov = runlib.model_provider(seq["model"], rate)
    tickets = run.reserve(seq["model"], seq["arm"])
    started, timed_out, code = time.monotonic(), False, None
    try:
        proc = subprocess.run(
            argv, env=env, cwd=ctx["work"], stdin=subprocess.DEVNULL, capture_output=True, timeout=TURN_TIMEOUT
        )
        out, err, code = proc.stdout, proc.stderr, proc.returncode
    except subprocess.TimeoutExpired as error:
        out, err, timed_out = error.stdout or b"", error.stderr or b"", True
    except OSError:
        run.settle(tickets, 0.0, agent_provider=agent_prov)
        raise InfraError("pi did not start") from None
    wall = time.monotonic() - started
    parsed = runlib.parse_pi_events(out.decode("utf-8", "replace"))
    sid = parsed["session_id"] or session
    db = seq["dir"] / "home" / ".omms" / "data" / "user-prompts.db"
    capture = runlib.capture_requests(db, sid) if sid and seq["arm"] in OMMS_ARMS else None
    new_capture = capture[len(ctx["capture"] or []) :] if capture is not None else []
    persona, ctx["persona_off"] = runlib.new_lines(study_dir / PERSONA_USAGE_FILE, ctx["persona_off"])
    persona_req = [{**runlib.request_from_usage(p.get("usage", p)), "ok": p.get("ok", True)} for p in persona]
    cap_m, per_m = settings["omms"]["capture_model"], settings["persona"]["model"]
    agent_cost = runlib.price(parsed["requests"], seq["model"], rate)
    cap_cost = runlib.capture_price(new_capture, cap_m, rate)
    per_cost = runlib.price(persona_req, per_m, rate)
    sides = [(runlib.model_provider(cap_m, rate), cap_cost), (runlib.model_provider(per_m, rate), per_cost)]
    run.settle(tickets, agent_cost, sides, agent_provider=agent_prov)
    ctx["tally"]["usd"] += agent_cost + cap_cost + per_cost
    ctx["capture"] = capture if capture is not None else ctx["capture"]
    if persona:
        ctx["persona"] = (ctx["persona"] or []) + persona_req
    (ctx["art"] / f"{tag}-events.jsonl").write_bytes(out)
    (ctx["art"] / f"{tag}-stderr.txt").write_bytes(err)
    if parsed["session_id"] is None and session is None:
        raise InfraError("no session line in the Pi event stream")
    if parsed["error"]:
        raise InfraError(f"API error: {parsed['error'][:200]}")
    usage = runlib.sum_usage(parsed["requests"])
    if sum(usage[k] for k in runlib.TIERS) == 0:
        raise InfraError("zero-token reply")
    clean = not timed_out and code == 0
    return {
        "session_id": sid,
        "requests": parsed["requests"],
        "text": parsed["final_text"],
        "wall": wall,
        "clean": clean,
        "ran_test_cmd": parsed["ran_test_cmd"],
        "error": None if clean else ("turn timed out" if timed_out else f"pi exited {code}"),
    }


def save_answer(ctx: dict, tag: str, patch: str, message: str) -> tuple[str, str]:
    p_path, m_path = ctx["art"] / f"{tag}-patch.diff", ctx["art"] / f"{tag}-message.md"
    p_path.write_text(patch, encoding="utf-8")
    m_path.write_text(message, encoding="utf-8")
    return rel(p_path), rel(m_path)


def grade_block(run: Run, patch: str, message: str, work: Path, *, ran_test_cmd: bool = False) -> dict:
    followed = rules.grade(patch, message, str(work), run.prefs)
    one_offs_cfg = (run.plan["design"].get("lifecycle_stress") or {}).get("one_offs", [])
    block: dict = {
        "followed": followed,
        "broken": [p["id"] for p in run.prefs if not followed[p["id"]]],
        "ran_test_cmd": ran_test_cmd,
    }
    if one_offs_cfg:
        block["one_offs"] = rules.grade_one_offs(patch, message, one_offs_cfg)
    return block


def run_task(run: Run, seq: dict, item: dict, attempt: int, tally: dict) -> tuple[dict, str]:
    """Run Turn 1 (+ optional Turn 2), snapshot patches, and ALWAYS delete work/ in finally:."""
    task, settings = item["task"], run.plan["settings"]
    work = seq["dir"] / "work" / item["repo"].replace("/", "__")
    art = OUTPUT_DIR / "artefacts" / seq["run_id"] / f"{item['position']}-{task['instance_id']}" / f"attempt-{attempt}"
    art.mkdir(parents=True, exist_ok=True)
    study_dir = runlib.study_dir_for(seq["dir"], seq["arm"], item["block"])
    study_dir.mkdir(parents=True, exist_ok=True)
    inj_path = study_dir / INJECTIONS_FILE
    inj_start = runlib.size(inj_path)
    ctx = {
        "work": work,
        "art": art,
        "study_dir": study_dir,
        "base": None,
        "container": None,
        "capture": None,
        "persona": None,
        "tally": tally,
        "persona_off": runlib.size(study_dir / PERSONA_USAGE_FILE),
    }
    started_at = now()
    try:
        ctx["container"] = start_workspace(task["instance_id"], work)
        base = (git(["rev-parse", "HEAD"], work) or "").strip()
        if not base:
            raise InfraError("git rev-parse HEAD failed in the workspace")
        ctx["base"] = base
        (art / "base-commit.txt").write_text(base + "\n", encoding="utf-8")
        prompt = settings["task_prompt"].replace("{problem_statement}", task["problem_statement"])
        if seq["arm"] == "O":
            prompt += "\n\n" + rules.oracle_block(run.surviving, run.prefs)
        t1 = turn(run, seq, ctx, prompt, None, "turn1")
        patch1 = snapshot_patch(work, base)
        first = grade_block(run, patch1, t1["text"], work, ran_test_cmd=t1["ran_test_cmd"])
        art_first = save_answer(ctx, "first", patch1, t1["text"])
        broken = [p for p in first["broken"] if p in run.surviving]
        stress = run.plan["design"].get("lifecycle_stress")
        active_broken, events, turn2_msg = build_turn2_directives(
            item["position"],
            seq["repeat"],
            broken,
            stress,
            run.prefs,
            seq["correction_style"],
            run.messy_bank,
        )
        t2, patch_final, final, art_final = None, patch1, first, art_first
        if turn2_msg and t1["clean"] and seq["correction"]:
            t2 = turn(run, seq, ctx, turn2_msg, t1["session_id"], "turn2")
            patch_final = snapshot_patch(work, base)
            final = grade_block(
                run, patch_final, t2["text"], work, ran_test_cmd=t1["ran_test_cmd"] or t2["ran_test_cmd"]
            )
            art_final = save_answer(ctx, "final", patch_final, t2["text"])
    finally:
        if ctx["container"]:
            try:
                docker("rm", "-f", ctx["container"])
            except InfraError:
                pass
        if work.exists():
            shutil.rmtree(work, ignore_errors=True)
        work_root = seq["dir"] / "work"
        if work_root.is_dir() and not any(work_root.iterdir()):
            work_root.rmdir()
    injections, _ = runlib.new_lines(inj_path, inj_start)
    side = (settings["omms"]["capture_model"], settings["persona"]["model"])
    row = runlib.task_row(
        seq["phase"],
        seq,
        item,
        started_at,
        t1=t1,
        t2=t2,
        first=first,
        final=final,
        broken=active_broken,
        capture=ctx["capture"],
        persona=ctx["persona"],
        injections=injections,
        artefacts=(*art_first, *art_final),
        rate_card=run.plan["rate_card"],
        side_models=side,
        scripted_events=events,
    )
    row["correction_style"] = seq["correction_style"]
    seen = injections[0] if injections else {}
    if isinstance(row.get("injected"), dict):
        row["injected"]["user_profile_chars"] = seen.get("userProfileChars", 0)
    return row, patch_final


def _load_interrupted_usd(seq_dir: Path, position: int) -> float:
    path = seq_dir / "interrupted-usd.json"
    if not path.is_file():
        return 0.0
    data = json.loads(path.read_text(encoding="utf-8"))
    return float(data.get(str(position), 0.0))


def _save_interrupted_usd(seq_dir: Path, position: int, usd: float) -> None:
    path = seq_dir / "interrupted-usd.json"
    data = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
    if usd > 0:
        data[str(position)] = usd
    else:
        data.pop(str(position), None)
    if data:
        write_atomic(path, json.dumps(data, indent=2) + "\n")
    else:
        path.unlink(missing_ok=True)


def run_sequence(run: Run, seq: dict) -> None:
    prepare_home(seq, run.plan, run.cache, run.keys, run.surviving, run.prefs)
    for item in seq["tasks"]:
        if (seq["phase"], seq["run_id"], item["position"]) in run.done:
            continue
        runlib.begin_task(seq["dir"], item["position"], run.cache)
        started_at, last = now(), None
        failed_usd = _load_interrupted_usd(seq["dir"], item["position"])
        max_attempts = run.plan["design"]["infra_retries"] + 1
        for attempt in range(1, max_attempts + 1):
            if run.stop.is_set():
                _save_interrupted_usd(seq["dir"], item["position"], failed_usd)
                raise BudgetStop()
            if attempt > 1:
                delay = RETRY_BACKOFF_SECONDS[min(attempt - 2, len(RETRY_BACKOFF_SECONDS) - 1)]
                if delay > 0:
                    time.sleep(delay)
                runlib.restore_task_state(seq["dir"], run.cache)
            tally = {"usd": 0.0}
            try:
                row, patch = run_task(run, seq, item, attempt, tally)
                break
            except (BudgetStop, DockerOutageStop):
                _save_interrupted_usd(seq["dir"], item["position"], failed_usd + tally["usd"])
                raise
            except Exception as error:  # noqa: BLE001
                last = str(error) if isinstance(error, InfraError) else f"{type(error).__name__}: {error}"
            failed_usd += tally["usd"]
        else:
            runlib.restore_task_state(seq["dir"], run.cache)
            if not docker_daemon_ready():
                _save_interrupted_usd(seq["dir"], item["position"], failed_usd)
                run.stop.set()
                raise DockerOutageStop(last or "docker daemon unavailable")
            row, patch = runlib.infra_row(seq["phase"], seq, item, last, started_at), None
        final_row = runlib.with_attempts(row, attempt, failed_usd)
        if final_row.get("cost_usd") is None and failed_usd > 0:
            final_row = {
                **final_row,
                "cost_usd": {"agent": 0.0, "capture": 0.0, "persona": 0.0, "total": 0.0, "failed_attempts": failed_usd},
            }
        run.write_row(final_row, patch)
        _save_interrupted_usd(seq["dir"], item["position"], 0.0)
        runlib.end_task(seq["dir"])


# ---------------------------------------------------------------- predictions & local grading


def _row_patch_text(row: dict, out_dir: Path) -> str | None:
    arts = row.get("artefacts") or {}
    for key in ("patch_final", "patch_first"):
        rel_p = arts.get(key)
        if not rel_p:
            continue
        parts = Path(rel_p).parts
        cands = [HERE / rel_p, out_dir.parent / rel_p, out_dir / rel_p]
        if parts[:1] == ("output",):
            cands.append(out_dir.joinpath(*parts[1:]))
        for cand in cands:
            if cand.is_file():
                return cand.read_text(encoding="utf-8", errors="replace")
    return None


def reconcile_predictions(out_dir: Path) -> int:
    rows_path, preds_path = out_dir / "rows.jsonl", out_dir / "predictions.jsonl"
    if not rows_path.exists():
        return 0
    have: set[tuple[str, str]] = set()
    if preds_path.exists():
        for line in preds_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                entry = json.loads(line)
                have.add((entry["model_name_or_path"], entry["instance_id"]))
    added = 0
    for line in rows_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        if row.get("status") not in ("ok", "agent_error"):
            continue
        key = (row["run_id"], row["instance_id"])
        if key in have:
            continue
        patch = _row_patch_text(row, out_dir)
        if patch is not None:
            append_line(
                preds_path,
                {"instance_id": row["instance_id"], "model_name_or_path": row["run_id"], "model_patch": patch},
            )
            have.add(key)
            added += 1
    return added


def load_swebench_eval_meta(plan: dict, needed_ids: set[str], meta_path: Path) -> dict:
    """Load SWE-bench eval metadata from cache, Exp 29 read-only archive, or HuggingFace API."""
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    if not needed_ids.issubset(meta) and EXP29_ARCHIVE.is_file():
        with tarfile.open(EXP29_ARCHIVE, "r:gz") as tf:
            for member_name in ("output/swebench-eval-meta.json", "./output/swebench-eval-meta.json"):
                try:
                    extracted = tf.extractfile(member_name)
                except KeyError:
                    extracted = None
                if extracted is not None:
                    meta.update(json.loads(extracted.read().decode("utf-8")))
                    write_atomic(meta_path, json.dumps(meta, indent=2) + "\n")
                    break
    if not needed_ids.issubset(meta):
        for row in runlib.fetch_rows(ROWS_URL, runlib.EVAL_FIELDS):
            if row["repo"] in plan["design"]["repositories"]:
                meta[row["instance_id"]] = row
        write_atomic(meta_path, json.dumps(meta, indent=2) + "\n")
    return meta


_GRADE_THREAD_LOCKS_GUARD = threading.Lock()
_GRADE_THREAD_LOCKS: dict[str, threading.Lock] = {}


@contextlib.contextmanager
def _grade_file_lock(out_path: Path):
    """Serialize grade+fingerprint updates across both threads and separate processes."""
    lock_path = out_path.resolve().with_name(f"{out_path.name}.lock")
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    lock_key = str(lock_path)
    with _GRADE_THREAD_LOCKS_GUARD:
        tlock = _GRADE_THREAD_LOCKS.setdefault(lock_key, threading.Lock())
    with tlock:
        with lock_path.open("a") as handle:
            fcntl.flock(handle, fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(handle, fcntl.LOCK_UN)


def _committed_gradable_keys(rows_path: Path) -> set[tuple[str, str]]:
    """Return committed (run_id, instance_id) pairs for ok/agent_error rows (empty set if rows.jsonl is absent)."""
    if not rows_path.is_file():
        return set()
    committed: set[tuple[str, str]] = set()
    for line in rows_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        if row.get("status") in ("ok", "agent_error") and row.get("run_id") and row.get("instance_id"):
            committed.add((row["run_id"], row["instance_id"]))
    return committed


def cmd_grade(plan: dict, args: argparse.Namespace) -> int:
    """Grade all saved Experiment 30 predictions locally in --network none Kiri Docker ($0)."""
    using_default_preds = getattr(args, "predictions", None) is None
    if using_default_preds:
        reconcile_predictions(OUTPUT_DIR)
    preds_path = getattr(args, "predictions", None) or (OUTPUT_DIR / "predictions.jsonl")
    if not preds_path.exists():
        return fail(f"{preds_path.name} is missing. Run the runner first.")
    out_path = getattr(args, "out", None) or (OUTPUT_DIR / "grades.json")
    study_filter = getattr(args, "study", "all")
    committed = _committed_gradable_keys(OUTPUT_DIR / "rows.jsonl") if using_default_preds else None
    raw = [json.loads(line) for line in preds_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    wanted: dict[str, dict] = {}
    for entry in raw:
        rid, iid = entry["model_name_or_path"], entry["instance_id"]
        if committed is not None and (rid, iid) not in committed:
            continue
        if study_filter == "all" or rid.startswith(f"{study_filter}/"):
            wanted[f"{rid}|{iid}"] = entry
    if not wanted:
        return fail(f"No predictions found for study '{study_filter}' in {preds_path.name}.")
    needed_ids = {e["instance_id"] for e in wanted.values()}
    meta_path = getattr(args, "meta", None) or (OUTPUT_DIR / "swebench-eval-meta.json")
    meta = load_swebench_eval_meta(plan, needed_ids, meta_path)
    missing_meta = sorted(needed_ids - set(meta))
    if missing_meta:
        return fail(f"Missing SWE-bench evaluation metadata for: {', '.join(missing_meta)}.")

    resume = getattr(args, "resume", True)
    fp_path = out_path.with_name(f"{out_path.stem}.fingerprints.json")

    def _patch_fp(pred: dict) -> str:
        return hashlib.sha256((pred.get("model_patch") or "").encode("utf-8")).hexdigest()

    def _read_grade_state() -> tuple[dict[str, bool], dict[str, str]]:
        g = json.loads(out_path.read_text(encoding="utf-8")) if out_path.exists() else {}
        f = json.loads(fp_path.read_text(encoding="utf-8")) if fp_path.exists() else {}
        return g, f

    with _grade_file_lock(out_path):
        existing_grades, existing_fps = _read_grade_state()
        grades = dict(existing_grades)
        fps = dict(existing_fps)

        if resume:
            todo = [
                (k, v)
                for k, v in wanted.items()
                if k not in grades or (k in fps and fps[k] != _patch_fp(v))
            ]
        else:
            todo = list(wanted.items())

        # Evict only stale grades whose patch fingerprint actually changed (so unchanged grades survive
        # if Docker fails on the first container, while modified patches never retain an old passing grade).
        evicted = False
        for k, v in todo:
            if k in fps and fps[k] != _patch_fp(v):
                if k in grades:
                    grades.pop(k, None)
                    evicted = True
                fps.pop(k, None)
                evicted = True
        if evicted:
            write_atomic(out_path, json.dumps(dict(sorted(grades.items())), indent=2) + "\n")
            write_atomic(fp_path, json.dumps(dict(sorted(fps.items())), indent=2) + "\n")

    def eval_one(pair: tuple[str, dict]) -> tuple[str, bool, str]:
        key, pred = pair
        iid, mpatch = pred["instance_id"], pred.get("model_patch") or ""
        fp = _patch_fp(pred)
        if not mpatch.strip():
            return key, False, fp
        spec = meta[iid]
        tpatch = spec["test_patch"]
        tfiles = runlib.test_patch_files(tpatch)
        f2p, p2p = json.loads(spec["FAIL_TO_PASS"]), json.loads(spec["PASS_TO_PASS"])
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp)
            (tdir / "model.patch").write_text(mpatch, encoding="utf-8")
            (tdir / "test.patch").write_text(tpatch, encoding="utf-8")
            (tdir / "eval.sh").write_text(
                runlib.build_eval_script(spec["repo"], spec["base_commit"], tfiles), encoding="utf-8"
            )
            cmd = [
                docker_bin(),
                "run",
                "--rm",
                "--platform",
                "linux/amd64",
                "--network",
                "none",
                "-v",
                f"{tdir}:/mnt/patches:ro",
                runlib.image_name(iid),
                "/bin/bash",
                "/mnt/patches/eval.sh",
            ]
            try:
                proc = subprocess.run(cmd, capture_output=True, text=True, timeout=DOCKER_TIMEOUT, stdin=subprocess.DEVNULL)
            except (subprocess.TimeoutExpired, OSError) as error:
                raise InfraError(f"docker grading error for {iid}: {error}") from error
        log = (proc.stdout or "") + "\n" + (proc.stderr or "")
        if "___PATCH_APPLY_FAILED___" in log:
            return key, False, fp
        if "___EVAL_STARTED___" not in log:
            raise InfraError(f"container setup failed for {iid} (rc={proc.returncode}): {log.strip()[-200:]}")
        if proc.returncode != 0:
            return key, False, fp
        return key, runlib.grade_eval_log(spec["repo"], log, f2p, p2p, True), fp

    workers = max(1, getattr(args, "workers", 2))
    try:
        with concurrent.futures.ThreadPoolExecutor(workers) as pool:
            for key, resolved, fp in pool.map(eval_one, todo):
                with _grade_file_lock(out_path):
                    cur_grades, cur_fps = _read_grade_state()
                    if key in cur_grades:
                        cur_grades.pop(key, None)
                        write_atomic(out_path, json.dumps(dict(sorted(cur_grades.items())), indent=2) + "\n")
                    cur_fps[key] = fp
                    cur_grades[key] = resolved
                    write_atomic(fp_path, json.dumps(dict(sorted(cur_fps.items())), indent=2) + "\n")
                    write_atomic(out_path, json.dumps(dict(sorted(cur_grades.items())), indent=2) + "\n")
                    grades = cur_grades
    except InfraError as error:
        return fail(f"Grading aborted on container error: {error}")
    with _grade_file_lock(out_path):
        final_grades, final_fps = _read_grade_state()
        if not resume:
            in_scope = (
                (lambda k: True) if study_filter == "all" else (lambda k: k.startswith(f"{study_filter}/"))
            )
            pruned_grades = {k: v for k, v in final_grades.items() if not in_scope(k) or k in wanted}
            pruned_fps = {k: v for k, v in final_fps.items() if not in_scope(k) or k in wanted}
            if pruned_grades != final_grades or pruned_fps != final_fps:
                write_atomic(out_path, json.dumps(dict(sorted(pruned_grades.items())), indent=2) + "\n")
                write_atomic(fp_path, json.dumps(dict(sorted(pruned_fps.items())), indent=2) + "\n")
                final_grades = pruned_grades
    passed = sum(1 for k in wanted if final_grades.get(k))
    print(f"Graded {len(wanted)} predictions ({passed}/{len(wanted)} resolved) -> {out_path.name}")
    return 0


# ---------------------------------------------------------------- probe & Opus decision


def cmd_probe_creds() -> int:
    """Cheap credential check: Anthropic claude-haiku-5-5 + OpenRouter deepseek-v4.1-flash-1017. Zero Google calls."""
    keys, cred = runlib.resolve_credentials({"anthropic", "openrouter"}, os.environ, SECRETS_DIR)
    if cred is None:
        return fail("Missing ANTHROPIC_API_KEY or OPENROUTER_API_KEY in env or ~/.config/omms/secrets/.")

    # 1. OpenRouter check
    req_body = json.dumps(
        {
            "model": "deepseek/deepseek-v4.1-flash-1017",
            "messages": [{"role": "user", "content": "Reply with OK."}],
            "max_tokens": 16,
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        "https://openrouter.ai/api/v1/chat/completions",
        data=req_body,
        headers={
            "Authorization": f"Bearer {keys['OPENROUTER_API_KEY']}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        or_text = data["choices"][0]["message"]["content"].strip()
    except Exception as err:  # noqa: BLE001
        return fail(f"OpenRouter credential probe failed: {type(err).__name__}: {err}")

    # 2. Anthropic via Pi claude-haiku-5-5 in a temp dir (also verifies Exp 30 study-extension inject_only loads cleanly)
    with tempfile.TemporaryDirectory() as tmp:
        tdir = Path(tmp)
        sdir = tdir / "study"
        sdir.mkdir(parents=True, exist_ok=True)
        (sdir / "user-preferences.md").write_text(
            "# User preferences\n\n## Confirmed\n\n- [p1] Reply concisely. (support: 2 sessions)\n",
            encoding="utf-8",
        )
        env = {
            k: v
            for k, v in os.environ.items()
            if k not in {"ANTHROPIC_BASE_URL", "ANTHROPIC_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN"}
        }
        env.update(
            {
                "HOME": str(tdir),
                "PI_CODING_AGENT_DIR": str(tdir / ".pi" / "agent"),
                "ANTHROPIC_API_KEY": keys["ANTHROPIC_API_KEY"],
                "STUDY_DIR": str(sdir),
                "STUDY_PERSONA": "inject_only",
                "STUDY_PERSONA_BUDGET": "400",
            }
        )
        argv = runlib.pi_argv(
            pi_bin(),
            model="claude-haiku-5-5",
            thinking="low",
            tools=["ls"],
            session_dir=str(tdir / "sessions"),
            extensions=[str(STUDY_EXT)],
            prompt="Reply with OK.",
            provider="anthropic",
        )
        proc = subprocess.run(argv, env=env, cwd=tdir, stdin=subprocess.DEVNULL, capture_output=True, timeout=120)
        parsed = runlib.parse_pi_events(proc.stdout.decode("utf-8", "replace"))
        if proc.returncode != 0 or parsed["error"] or not parsed["final_text"].strip():
            return fail(
                f"Anthropic Pi credential probe failed (rc={proc.returncode}, error={parsed['error']}, "
                f"stderr={proc.stderr.decode('utf-8', 'replace')[:300]})."
            )
        inj_file = sdir / INJECTIONS_FILE
        if not inj_file.is_file():
            return fail("study-extension.ts did not write injections.jsonl during inject_only probe.")
        inj = json.loads(inj_file.read_text(encoding="utf-8").splitlines()[0])
        if inj.get("personaIds") != ["p1"] or (sdir / PERSONA_USAGE_FILE).exists():
            return fail(f"Unexpected inject_only probe telemetry: {inj}")
        ant_text = parsed["final_text"].strip()

    print(
        f"Credential + extension probe OK ({cred}): anthropic_bytes={len(ant_text.encode('utf-8'))}, "
        f"openrouter_bytes={len(or_text.encode('utf-8'))}, inject_only_ids={inj['personaIds']}"
    )
    return 0


def has_opus_fallback_amendment(plan: dict) -> bool:
    """True when plan.json already records the automated G2_opus_probe 3-repeat fallback amendment."""
    for entry in plan.get("amendments") or []:
        if isinstance(entry, dict) and (
            "approved_opus_repeats" in entry
            or "Automated G2_opus_probe budget fallback" in str(entry.get("summary", ""))
        ):
            return True
    return False


def resolve_approved_opus_repeats(
    requested: list[int] | None,
    out_dir: Path = OUTPUT_DIR,
    plan: dict | None = None,
) -> tuple[list[int] | None, str | None]:
    """Enforce a recorded approved opus-probe-decision.json before standalone Stage 2 Opus runs."""
    dec_path = out_dir / "opus-probe-decision.json"
    if not dec_path.is_file():
        return None, f"{dec_path.name} is missing. Run `run.py opus-decision` after `opus_probe` first."
    dec = json.loads(dec_path.read_text(encoding="utf-8"))
    if dec.get("decision") not in ("full", "fallback_3_repeats"):
        return None, f"G2_opus_probe decision is '{dec.get('decision')}'; Stage 2 Opus is not approved."
    if plan is not None:
        non_opus_rows, _, stage2_started = _stage1_progress(plan, out_dir)
        if (
            not stage2_started
            and dec.get("stage1_complete") is not True
            and "stage1_non_opus_rows" in dec
            and non_opus_rows > int(dec["stage1_non_opus_rows"])
        ):
            return (
                None,
                f"{dec_path.name} is a stale provisional approval (Stage 1 advanced from "
                f"{dec['stage1_non_opus_rows']} to {non_opus_rows} rows). Re-run `run.py opus-decision` first.",
            )
    approved = [int(r) for r in (dec.get("approved_repeats") or [])]
    if requested is None:
        return approved, None
    disallowed = [r for r in requested if r not in approved]
    if disallowed:
        return None, f"Requested Opus repeats {disallowed} exceed G2_opus_probe approved repeats {approved}."
    return list(requested), None


def _stage1_progress(plan: dict, out_dir: Path) -> tuple[int, int, bool]:
    """Return (completed_non_opus_stage1_rows, expected_non_opus_stage1_rows, stage2_opus_started)."""
    n_repos = len(plan["design"]["repositories"])
    studies = plan["studies"]
    expected = (
        len(studies["study_a"]["arms"]) * int(studies["study_a"]["repeats"]) * int(studies["study_a"]["tasks_per_block"]) * n_repos
        + len(studies["study_b"]["arms"]) * int(studies["study_b"]["repeats"]) * int(studies["study_b"]["tasks_per_block"]) * n_repos
        + len(studies["study_c"]["arms"]) * int(studies["study_c"]["repeats"]) * int(studies["study_c"]["tasks_per_block"]) * n_repos
    )
    probe_cfg = studies["study_c"]["opus_probe"]
    target_rep, target_pos = int(probe_cfg["repeat"]), int(probe_cfg["position"])
    non_opus_keys: set[tuple] = set()
    stage2_started = False
    rows_path = out_dir / "rows.jsonl"
    if rows_path.exists():
        for line in rows_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            r = json.loads(line)
            phase, model = r.get("phase"), r.get("model")
            if phase in ("study_a", "study_b") or (phase == "study_c" and model != "claude-opus-5-5"):
                non_opus_keys.add((phase, r.get("run_id"), r.get("position")))
            elif phase == "study_c" and model == "claude-opus-5-5":
                if not (r.get("repeat") == target_rep and r.get("position") == target_pos):
                    stage2_started = True
    return len(non_opus_keys), expected, stage2_started


def load_or_compute_opus_decision(plan: dict, out_dir: Path = OUTPUT_DIR) -> tuple[dict, bool]:
    """Reuse an already-approved opus-probe-decision.json when Stage 1 spend has not advanced or Stage 2 began.

    Returns (decision, reused) so callers know whether to persist a fresh decision and fallback amendment.
    """
    dec_path = out_dir / "opus-probe-decision.json"
    non_opus_rows, _, stage2_started = _stage1_progress(plan, out_dir)
    if dec_path.is_file():
        saved = json.loads(dec_path.read_text(encoding="utf-8"))
        if saved.get("decision") in ("full", "fallback_3_repeats"):
            same_checkpoint = (
                saved.get("stage1_complete") is True
                or stage2_started
                or ("stage1_non_opus_rows" in saved and int(saved["stage1_non_opus_rows"]) == non_opus_rows)
                or ("stage1_non_opus_rows" not in saved and non_opus_rows == 0)
            )
            if same_checkpoint:
                return saved, True
    return compute_opus_decision(plan, out_dir), False


def compute_opus_decision(plan: dict, out_dir: Path = OUTPUT_DIR) -> dict:
    """Results-blind G2_opus_probe decision reading ONLY spend ledger and probe cost fields."""
    ant_ledger = out_dir / "spending-anthropic.json"
    spent_ant = 0.0
    if ant_ledger.exists():
        saved = json.loads(ant_ledger.read_text(encoding="utf-8"))
        spent_ant = sum((saved.get("calls") or {}).values())
    spent_ant += runlib.overrun_total(out_dir / "budget-overruns-anthropic.jsonl")

    probe_cfg = plan["studies"]["study_c"]["opus_probe"]
    target_rep, target_pos = int(probe_cfg["repeat"]), int(probe_cfg["position"])
    probe_costs: list[float] = []
    failed_arms: list[str] = []
    rows_path = out_dir / "rows.jsonl"
    if rows_path.exists():
        for line in rows_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            r = json.loads(line)
            if (
                r.get("phase") == "study_c"
                and r.get("model") == "claude-opus-5-5"
                and r.get("repeat") == target_rep
                and r.get("position") == target_pos
            ):
                if r.get("status") != "infra_error" and r.get("cost_usd") is not None:
                    # Read ONLY agent dollar cost (never inspecting violation scores).
                    probe_costs.append(float(r["cost_usd"]["agent"]))
                else:
                    failed_arms.append(str(r.get("arm")))

    non_opus_rows, expected_non_opus, _ = _stage1_progress(plan, out_dir)
    ceiling = float(plan["budget"]["ceilings_by_provider"]["anthropic"])
    result = evaluate_opus_probe(spent_ant, probe_costs, anthropic_ceiling=ceiling)
    result["stage1_non_opus_rows"] = non_opus_rows
    result["stage1_complete"] = non_opus_rows >= expected_non_opus
    if failed_arms:
        result["failed_probe_arms"] = sorted(set(failed_arms))
    return result


def record_opus_fallback_amendment(plan_path: Path, decision: dict) -> None:
    """Append a results-blind budget fallback amendment to plan.json (preserving all original fields)."""
    plan = json.loads(plan_path.read_text(encoding="utf-8"))
    amendments = plan.setdefault("amendments", [])
    next_id = f"A{len(amendments) + 1}"
    amendments.append(
        {
            "id": next_id,
            "date": now()[:10],
            "timing": "post-stage1-results-blind",
            "outcomes_inspected": False,
            "summary": (
                f"Automated G2_opus_probe budget fallback: projected 360-run Anthropic total "
                f"${decision['projected_full_usd']:.2f} exceeded ${decision['anthropic_ceiling']:.2f} "
                f"(spent ${decision['spent_anthropic_usd']:.2f}, 5-run Opus probe mean "
                f"${decision['mean_opus_probe_usd']:.4f} x 1.25 safety factor); projected 180-run "
                f"(Repeats 1, 2, 3) total ${decision['projected_fallback_usd']:.2f} fits within "
                f"${decision['anthropic_ceiling']:.2f}. Study C Opus restricted to Repeats 1, 2, 3."
            ),
            "approved_opus_repeats": decision["approved_repeats"],
        }
    )
    write_atomic(plan_path, json.dumps(plan, indent=2, ensure_ascii=False) + "\n")


# ---------------------------------------------------------------- run driver


def run_record(argv: list[str], cache: Path, credential: str) -> None:
    commit = (git(["rev-parse", "HEAD"], REPO_ROOT) or "").strip() or None
    try:
        version = subprocess.run(
            [pi_bin(), "--version"], capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL
        ).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        version = None
    status = git(["status", "--porcelain"], REPO_ROOT)
    append_line(
        OUTPUT_DIR / "run-records.jsonl",
        {
            "started_at": now(),
            "git_commit": commit,
            "git_dirty": bool(status) if status is not None else None,
            "plan_sha256": hashlib.sha256(PLAN_PATH.read_bytes()).hexdigest(),
            "command": argv,
            "pi_version": version,
            "omms_commit": commit,
            "embedding_files": runlib.file_checksums(cache),
            "credential": credential,
        },
    )


def execute_stage(
    stage: str,
    plan: dict,
    *,
    resume: bool,
    limit: int | None,
    opus_repeats: list[int] | None,
    argv: list[str],
    skip_clean_tree: bool = False,
    allow_plan_json: bool = False,
) -> int:
    if not skip_clean_tree:
        if tree_err := check_pre_run_clean_tree(REPO_ROOT, HERE, allow_plan_json=allow_plan_json):
            return fail(tree_err)
    if pin_err := verify_frozen_inputs(plan, HERE):
        return fail(pin_err)

    manifest = json.loads(TASKS_PATH.read_text(encoding="utf-8"))
    windows = {repo: manifest["repositories"][repo]["main"] for repo in manifest["repositories"]}
    frozen = json.loads(FROZEN_PATH.read_text(encoding="utf-8"))
    if frozen.get("preferences_sha256") != hashlib.sha256(PREFS_PATH.read_bytes()).hexdigest():
        return fail("Experiment 29 preferences.json does not match preferences_sha256 in preferences-frozen.json.")
    surviving = frozen["preferences"]
    messy_bank = json.loads(MESSY_PATH.read_text(encoding="utf-8"))

    seqs = plan_study_sequences(
        stage, plan, windows, limit=limit, opus_repeats=opus_repeats, output_dir=OUTPUT_DIR, omms_ext=OMMS_EXT
    )
    providers = needed_providers(seqs, plan)
    if ceil_err := validate_provider_ceilings(providers, plan):
        return fail(ceil_err, 3)

    omms = any(s["arm"] in OMMS_ARMS for s in seqs)
    if omms and not OMMS_EXT.exists():
        return fail("The OMMS Pi extension is not built (dist/adapters/pi/extension.js). Run bun run build.")
    keys, cred = runlib.resolve_credentials(providers, os.environ, SECRETS_DIR)
    if cred is None:
        missing = [
            f"{runlib.PROVIDER_CREDS[p][0]} (or ~/.config/omms/secrets/{runlib.PROVIDER_CREDS[p][1]})"
            for p in sorted(providers)
            if p in runlib.PROVIDER_CREDS and runlib.PROVIDER_CREDS[p][0] not in keys
        ]
        return fail(f"Missing required provider credentials: {', '.join(missing)}.")

    runlib.recover_trailing_jsonl(OUTPUT_DIR / "rows.jsonl")
    runlib.recover_trailing_jsonl(OUTPUT_DIR / "predictions.jsonl")
    reconcile_predictions(OUTPUT_DIR)
    done = runlib.done_keys(OUTPUT_DIR / "rows.jsonl")
    planned_keys = {(s["phase"], s["run_id"], item["position"]) for s in seqs for item in s["tasks"]}
    if not resume and (planned_keys & done):
        return fail(f"Rows for stage '{stage}' already exist. Pass --resume to continue.")

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    specs = [
        (None, "spending.json", "budget-overruns.jsonl", plan["experiment_id"], plan["budget"]["ceiling"]),
        *(
            (p, f"spending-{p}.json", f"budget-overruns-{p}.jsonl", f"{plan['experiment_id']}:{p}", lim)
            for p, lim in plan["budget"].get("ceilings_by_provider", {}).items()
            if p in providers and float(lim) > 0.0
        ),
    ]
    ledgers = {
        k: Budget(OUTPUT_DIR / f, OUTPUT_DIR, fp, lim, resume=(OUTPUT_DIR / f).exists()) for k, f, _, fp, lim in specs
    }
    overruns = {k: runlib.overrun_total(OUTPUT_DIR / of) for k, _, of, _, _ in specs}
    if any(ledgers[k].used + overruns[k] > ledgers[k].state["limit"] for k in ledgers):
        return fail("Spent (ledger plus overruns) is past the budget ceiling. Not starting.", 3)

    cache = shared_cache(omms)
    if cache is None:
        return fail("The embedding model did not download. Check the network, then run again.")
    run_record(argv, cache, cred)
    sweep_containers()

    run, stopped, docker_outage = Run(plan, surviving, messy_bank, ledgers, overruns, done, cache, keys), False, False
    with concurrent.futures.ThreadPoolExecutor(parallel_workers_for(seqs, plan)) as pool:
        for future in [pool.submit(run_sequence, run, s) for s in seqs]:
            try:
                future.result()
            except BudgetStop:
                stopped = True
            except DockerOutageStop:
                docker_outage = True
    if docker_outage:
        return fail("Docker daemon unavailable: stopped cleanly without writing infra_error rows. Restart Kiri and pass --resume.", 4)
    return fail("Budget ceiling reached: stopped cleanly before the next turn. Rows so far are kept.", 3) if stopped else 0


def positive_int(value: str) -> int:
    try:
        parsed = int(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError(f"invalid integer value: {value!r}") from error
    if parsed < 1:
        raise argparse.ArgumentTypeError("value must be >= 1")
    return parsed


def parse_opus_repeats(raw: str, max_repeats: int = 6) -> list[int]:
    """Parse --opus-repeats CSV, rejecting empty, non-positive, out-of-range, or duplicate entries."""
    parts = [x.strip() for x in raw.split(",") if x.strip()]
    if not parts:
        raise ValueError("--opus-repeats must contain at least one repeat number.")
    reps: list[int] = []
    seen: set[int] = set()
    for part in parts:
        try:
            rep = int(part)
        except ValueError as error:
            raise ValueError(f"Invalid repeat value in --opus-repeats: {part!r}.") from error
        if rep < 1 or rep > max_repeats:
            raise ValueError(f"Repeat {rep} in --opus-repeats is outside 1..{max_repeats}.")
        if rep in seen:
            raise ValueError(f"Duplicate repeat {rep} in --opus-repeats.")
        seen.add(rep)
        reps.append(rep)
    return reps


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    parser = argparse.ArgumentParser(description="Experiment 30 runner.")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("probe-creds")

    run_cmd = sub.add_parser("run")
    run_cmd.add_argument(
        "--stage",
        choices=("stage1", "study_a", "study_b", "study_c_haiku", "opus_probe", "study_c_opus"),
        required=True,
    )
    run_cmd.add_argument("--resume", action="store_true")
    run_cmd.add_argument("--limit", type=positive_int)
    run_cmd.add_argument("--opus-repeats", help="Comma-separated repeats for study_c_opus (e.g. 1,2,3)")

    dec_cmd = sub.add_parser("opus-decision")
    dec_cmd.add_argument("--apply-amendment", action="store_true")

    full_cmd = sub.add_parser("full")
    full_cmd.add_argument("--resume", action="store_true")
    full_cmd.add_argument("--grade-workers", type=positive_int, default=2)

    grade_cmd = sub.add_parser("grade")
    grade_cmd.add_argument("--study", choices=("all", "study_a", "study_b", "study_c"), default="all")
    grade_cmd.add_argument("--predictions", type=Path)
    grade_cmd.add_argument("--out", type=Path)
    grade_cmd.add_argument("--meta", type=Path)
    grade_cmd.add_argument("--workers", type=positive_int, default=2)
    grade_cmd.add_argument("--resume", action="store_true")

    args = parser.parse_args(argv)
    if args.command == "probe-creds":
        return cmd_probe_creds()

    plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))

    if args.command == "grade":
        return cmd_grade(plan, args)

    if args.command == "opus-decision":
        decision = compute_opus_decision(plan, OUTPUT_DIR)
        write_atomic(OUTPUT_DIR / "opus-probe-decision.json", json.dumps(decision, indent=2) + "\n")
        if args.apply_amendment and decision["decision"] == "fallback_3_repeats":
            record_opus_fallback_amendment(PLAN_PATH, decision)
        print(json.dumps(decision, indent=2))
        return 3 if decision["decision"] == "stop" else (2 if decision["decision"] == "incomplete" else 0)

    lock = runlib.try_lock(OUTPUT_DIR / ".lock")
    if lock is None:
        return fail("Another runner is already running on this output folder.")
    with lock:
        runlib.recover_trailing_jsonl(OUTPUT_DIR / "rows.jsonl")
        runlib.recover_trailing_jsonl(OUTPUT_DIR / "predictions.jsonl")
        if args.command == "run":
            opus_reps: list[int] | None = None
            if args.opus_repeats is not None:
                try:
                    max_reps = int(plan["studies"]["study_c"]["repeats"])
                    opus_reps = parse_opus_repeats(args.opus_repeats, max_repeats=max_reps)
                except ValueError as error:
                    return fail(str(error), 2)
            if args.stage == "study_c_opus":
                opus_reps, dec_err = resolve_approved_opus_repeats(opus_reps, OUTPUT_DIR, plan=plan)
                if dec_err:
                    return fail(dec_err, 3 if "not approved" in dec_err else 2)
            return execute_stage(
                args.stage,
                plan,
                resume=args.resume,
                limit=args.limit,
                opus_repeats=opus_reps,
                argv=argv,
                allow_plan_json=(args.stage == "study_c_opus" and args.resume and has_opus_fallback_amendment(plan)),
            )

        if args.command == "full":
            rc1 = execute_stage(
                "stage1",
                plan,
                resume=args.resume,
                limit=None,
                opus_repeats=None,
                argv=argv,
                allow_plan_json=(args.resume and has_opus_fallback_amendment(plan)),
            )
            if rc1 != 0:
                return rc1
            decision, reused = load_or_compute_opus_decision(plan, OUTPUT_DIR)
            if not reused:
                write_atomic(OUTPUT_DIR / "opus-probe-decision.json", json.dumps(decision, indent=2) + "\n")
            print(f"G2_opus_probe decision: {json.dumps(decision)}")
            if decision["decision"] == "stop":
                return fail("G2_opus_probe stopped cleanly: even 180 Opus runs would breach $165.00.", 3)
            if decision["decision"] == "incomplete":
                failed = decision.get("failed_probe_arms")
                extra = f" Failed probe arms: {failed}; archive/amend before retrying." if failed else ""
                return fail(f"G2_opus_probe incomplete: {decision['probe_runs_found']}/5 priced Opus probe rows.{extra}", 2)
            if decision["decision"] == "fallback_3_repeats" and not has_opus_fallback_amendment(plan):
                record_opus_fallback_amendment(PLAN_PATH, decision)
                plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))
            rc2 = execute_stage(
                "study_c_opus",
                plan,
                resume=True,
                limit=None,
                opus_repeats=decision["approved_repeats"],
                argv=argv,
                allow_plan_json=has_opus_fallback_amendment(plan),
            )
            if rc2 != 0:
                return rc2
            grade_ns = argparse.Namespace(
                study="all", predictions=None, out=None, meta=None, workers=args.grade_workers, resume=True
            )
            return cmd_grade(plan, grade_ns)

    return 0


if __name__ == "__main__":
    sys.exit(main())
