#!/usr/bin/env python3
"""Experiment 29 runner: drive Pi headless over SWE-bench task sequences (design D6 to D11).

    python run.py manifest                          # build tasks.json (network, no cost)
    python run.py pilot|check|main [--resume] [--limit N]
    python run.py grade [--phase main|pilot|check]  # grade predictions.jsonl locally -> grades.json

PI_BIN and DOCKER_BIN name the executables (defaults: pi, docker). Every write goes under
output/. Exit code 3 means the budget ceiling stopped the run cleanly. See protocol.md.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path

import rules
import runlib

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[1]
PLAN_PATH = HERE / "plan.json"
TASKS_PATH = HERE / "tasks.json"
FROZEN_PATH = HERE / "preferences-frozen.json"
PREFS_PATH = HERE / "preferences.json"
OUTPUT_DIR = HERE / "output"
PI_EXT_DIR = HERE / "pi-ext"
OMMS_EXT = REPO_ROOT / "dist" / "adapters" / "pi" / "extension.js"
OMMS_CLI = REPO_ROOT / "dist" / "cli" / "index.js"
# Pi resolves its agent dir from PI_CODING_AGENT_DIR first, then ~/.pi/agent (Pi config.js getAgentDir).
REAL_PI_AGENT_DIR = Path(os.environ.get("PI_CODING_AGENT_DIR") or Path.home() / ".pi" / "agent")
SECRETS_DIR = Path(os.environ.get("OMMS_SECRETS_DIR") or Path.home() / ".config" / "omms" / "secrets")
REAL_EMBED_CACHE = Path.home() / ".omms" / "data" / ".cache"
TURN_TIMEOUT = 30 * 60
DOCKER_TIMEOUT = 15 * 60
NAME_PREFIX = "persona29-"
DATASET = "princeton-nlp/SWE-bench_Verified"
ROWS_URL = ("https://datasets-server.huggingface.co/rows?dataset=princeton-nlp%2FSWE-bench_Verified"
            "&config=default&split=test&offset={offset}&length={length}")
KEEP_FIELDS = ("instance_id", "repo", "base_commit", "created_at", "problem_statement", "version")
INJECTIONS_FILE = "injections.jsonl"
PERSONA_USAGE_FILE = "persona-usage.jsonl"

sys.path.append(str(HERE.parent))
from spending import Budget  # noqa: E402  (shared helper beside the experiment folders)


class InfraError(Exception):
    """Provider outage, Docker failure or zero-token reply: retried, then an infra_error row."""


class BudgetStop(Exception):
    """A reservation was refused: stop cleanly before the next turn."""


def pi_bin() -> str: return os.environ.get("PI_BIN", "pi")
def docker_bin() -> str: return os.environ.get("DOCKER_BIN", "docker")
def now() -> str: return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
def rel(path: Path) -> str: return str(path.relative_to(OUTPUT_DIR.parent))
def fail(message: str, code: int = 2) -> int: print(message); return code


def git(args: list[str], cwd: Path) -> str | None:
    """Run git quietly; None when it fails (for example outside a repository)."""
    try:
        out = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, errors="replace", timeout=120)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return out.stdout if out.returncode == 0 else None


append_line, write_atomic = runlib.append_line, runlib.write_atomic


# ---------------------------------------------------------------- manifest


def cmd_manifest(plan: dict) -> int:
    """Write tasks.json (D11) and print the task-list SHA-256 for pinning in plan.json."""
    if TASKS_PATH.exists():
        return fail("tasks.json already exists. It is a frozen input; this command never overwrites it.")
    design = plan["design"]
    rows = [r for r in runlib.fetch_rows(ROWS_URL, KEEP_FIELDS) if r["repo"] in design["repositories"]]
    manifest = runlib.build_manifest(rows, design, DATASET, now()[:10])
    write_atomic(TASKS_PATH, json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    print(f"tasks_sha256 {manifest['tasks_sha256']}")
    return 0


def load_tasks(plan: dict) -> dict | None:
    """tasks.json windows; None (message printed) when missing, unpinned in plan.json or not matching."""
    if not TASKS_PATH.exists():
        return print("tasks.json is missing. Run `python run.py manifest` first.")
    manifest = json.loads(TASKS_PATH.read_text(encoding="utf-8"))
    sha = runlib.canonical_sha256(manifest["repositories"])
    pins = [f for f in plan.get("frozen", []) if Path(str(f.get("file", ""))).name == "tasks.json"]
    if not pins or any(p.get("sha256") != sha for p in pins):
        return print("plan.json pins no checksum for tasks.json in `frozen`, or tasks.json does not match it.")
    return manifest["repositories"]


# ---------------------------------------------------------------- workspace


def docker(*args: str) -> str:
    """Run one Docker command; any failure is an infrastructure error."""
    try:
        out = subprocess.run([docker_bin(), *args], capture_output=True, text=True,
                             timeout=DOCKER_TIMEOUT, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise InfraError(f"docker {args[0]} failed: {type(error).__name__}") from None
    if out.returncode != 0:
        raise InfraError(f"docker {args[0]} exited {out.returncode}")
    return out.stdout.strip()


def sweep_containers() -> None:
    """Remove containers left by an earlier run of this runner (same name prefix)."""
    names = docker("ps", "-a", "--filter", f"name=^{NAME_PREFIX}", "--format", "{{.Names}}")
    for name in names.split():
        docker("rm", "-f", name)


def start_workspace(instance_id: str, work: Path) -> str:
    """Replace `work` with the task's /testbed and start a no-network container sharing it. One host
    path per repository: OMMS takes the project from the real path of .git. --init reaps timed-out shells."""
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
    docker("run", "-d", "--init", "--platform", "linux/amd64", "--name", name, "--network", "none",
           "-v", f"{work}:/testbed", "-v", f"{work}:{work}", "-w", str(work), image, "sleep", "infinity")
    return name


def snapshot_patch(work: Path, base: str) -> str:
    """Tracked and untracked changes against the base commit, so an agent's own commits still show."""
    if git(["add", "-A", "-N"], work) is None:
        raise InfraError("git add -N failed")
    # Plain unified diff whatever the operator's git config says (external diff, colour, prefixes).
    patch = git(["diff", "--no-ext-diff", "--no-color", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", base], work)
    git(["reset", "-q"], work)
    if patch is None:
        raise InfraError("git diff failed")
    return patch


# ---------------------------------------------------------------- scratch home


def needed_providers(seqs: list[dict], plan: dict) -> set[str]:
    rate = plan["rate_card"]
    provs = {runlib.model_provider(s["model"], rate) for s in seqs}
    if any(s["arm"] in runlib.OMMS_ARMS for s in seqs):
        provs.add(runlib.model_provider(plan["settings"]["omms"]["capture_model"], rate))
    if any(s["arm"] in runlib.PERSONA_ARMS for s in seqs):
        provs.add(runlib.model_provider(plan["settings"]["persona"]["model"], rate))
    return provs


def prepare_home(seq_dir: Path, plan: dict, cache: Path, providers: set[str], keys: dict[str, str]) -> None:
    """Scratch home for one sequence: OMMS config and shared embedding cache link. Never links real Pi auth."""
    home, agent = seq_dir / "home", seq_dir / "home" / ".pi" / "agent"
    agent.mkdir(parents=True, exist_ok=True)
    (agent / "auth.json").unlink(missing_ok=True)
    cap_model = plan["settings"]["omms"]["capture_model"]
    cap_prov = runlib.model_provider(cap_model, plan["rate_card"])
    cfg = runlib.omms_config(cap_model, runlib.PROVIDER_ENV.get(cap_prov, "") in keys, cap_prov)
    write_atomic(home / ".config" / "omms" / "omms.json", json.dumps(cfg, indent=2) + "\n")
    data = home / ".omms" / "data"
    data.mkdir(parents=True, exist_ok=True)
    link = data / ".cache"
    if link.is_symlink() and link.resolve() != cache.resolve():
        link.unlink()
    if not link.is_symlink():
        link.symlink_to(cache)
    for sub in ("study", "sessions"):
        (seq_dir / sub).mkdir(exist_ok=True)


def shared_cache(need_model: bool) -> Path | None:
    """The one embedding cache every sequence links to; None when the model could not be fetched.
    A copy of the real cache when there is one, so OMMS never writes into the real store."""
    target = OUTPUT_DIR / "embedding-cache"
    if not target.exists() and REAL_EMBED_CACHE.is_dir():
        shutil.copytree(REAL_EMBED_CACHE, OUTPUT_DIR / "embedding-cache.tmp", symlinks=False, dirs_exist_ok=True)
        (OUTPUT_DIR / "embedding-cache.tmp").replace(target)
    target.mkdir(parents=True, exist_ok=True)
    node = os.environ.get("NODE_BIN", "node")
    return target if not need_model or runlib.warm_cache(target, OUTPUT_DIR / "warm-home", node, OMMS_CLI) else None


# ---------------------------------------------------------------- one run


class Run:
    """Shared state of one command: plan, preferences, budgets, rows lock and stop flag."""

    def __init__(self, phase: str, plan: dict, surviving: list[str], ledgers: dict, overruns: dict, done: set,
                 cache: Path, keys: dict[str, str]):
        self.phase, self.plan, self.surviving = phase, plan, surviving
        self.ledgers, self.overruns, self.done, self.cache, self.keys = ledgers, overruns, done, cache, keys
        self.prefs = rules.load_preferences(PREFS_PATH)
        self.rows_lock, self.budget_lock, self.stop = threading.Lock(), threading.Lock(), threading.Event()

    def reserve(self, model: str, arm: str = "N") -> dict[str | None, str]:
        """Reserve worst-case turn cost on combined, coding-provider, and active side-call ledgers; refusal stops all."""
        res_map = self.plan["budget"]["reserve_per_turn_usd"]
        rate = self.plan["rate_card"]
        amounts: dict[str | None, float] = {}
        agent_amt = res_map[model]
        prov = runlib.model_provider(model, rate)
        amounts[prov] = amounts.get(prov, 0.0) + agent_amt
        side_models: list[str] = []
        if arm in runlib.OMMS_ARMS:
            side_models.append(self.plan["settings"]["omms"]["capture_model"])
        if arm in runlib.PERSONA_ARMS:
            side_models.append(self.plan["settings"]["persona"]["model"])
        for sm in side_models:
            sprov = runlib.model_provider(sm, rate)
            samt = res_map.get(sm, 0.05)
            amounts[sprov] = amounts.get(sprov, 0.0) + samt
        total_amt = sum(amounts.values())
        needed: dict[str | None, float] = {None: total_amt}
        for p, amt in amounts.items():
            if p in self.ledgers:
                needed[p] = amt
        with self.budget_lock:
            if self.stop.is_set():
                raise BudgetStop()
            if any(self.ledgers[k].used + self.overruns[k] + amt > self.ledgers[k].state["limit"] for k, amt in needed.items()):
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

    def settle(self, tickets: dict[str | None, str], agent_cost: float,
               sides: list[tuple[str, float]] | None = None, *, agent_provider: str | None = None) -> None:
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
            if patch is not None:
                append_line(OUTPUT_DIR / "predictions.jsonl", {"instance_id": row["instance_id"],
                                                               "model_name_or_path": row["run_id"], "model_patch": patch})
            append_line(OUTPUT_DIR / "rows.jsonl", row)


def turn(run: Run, seq: dict, ctx: dict, prompt: str, session: str | None, tag: str) -> dict:
    """One Pi turn: reserve, run with stdin closed, store the event stream, price, settle."""
    settings, rate, study_dir = run.plan["settings"], run.plan["rate_card"], ctx["study_dir"]
    argv = runlib.pi_argv(pi_bin(), model=seq["model"], thinking=settings["thinking"], tools=settings["tools"],
                          session_dir=str(seq["dir"] / "sessions"), extensions=seq["extensions"], prompt=prompt,
                          session=session, provider=runlib.model_provider(seq["model"], rate))
    seq_keys = {runlib.PROVIDER_ENV[p]: run.keys[runlib.PROVIDER_ENV[p]]
                for p in needed_providers([seq], run.plan) if runlib.PROVIDER_ENV.get(p) in run.keys}
    env = runlib.pi_env(dict(os.environ), home=str(seq["dir"] / "home"), study_dir=str(study_dir),
                        persona=seq["arm"] in runlib.PERSONA_ARMS, container=ctx["container"], docker_bin=docker_bin(),
                        persona_settings=settings["persona"],
                        persona_provider=runlib.model_provider(settings["persona"]["model"], rate), extra_env=seq_keys,
                        base_commit=ctx.get("base"))
    agent_prov = runlib.model_provider(seq["model"], rate)
    tickets = run.reserve(seq["model"], seq["arm"])
    started, timed_out, code = time.monotonic(), False, None
    try:
        proc = subprocess.run(argv, env=env, cwd=ctx["work"], stdin=subprocess.DEVNULL, capture_output=True,
                              timeout=TURN_TIMEOUT)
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
    capture = runlib.capture_requests(db, sid) if sid and seq["arm"] in runlib.OMMS_ARMS else None
    new_capture = capture[len(ctx["capture"] or []):] if capture is not None else []
    persona, ctx["persona_off"] = runlib.new_lines(study_dir / PERSONA_USAGE_FILE, ctx["persona_off"])
    persona_req = [{**runlib.request_from_usage(p.get("usage", p)), "ok": p.get("ok", True)} for p in persona]
    cap_m, per_m = settings["omms"]["capture_model"], settings["persona"]["model"]
    agent_cost = runlib.price(parsed["requests"], seq["model"], rate)
    cap_cost, per_cost = runlib.capture_price(new_capture, cap_m, rate), runlib.price(persona_req, per_m, rate)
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
    return {"session_id": sid, "requests": parsed["requests"], "text": parsed["final_text"], "wall": wall,
            "clean": clean, "ran_test_cmd": parsed["ran_test_cmd"],
            "error": None if clean else ("turn timed out" if timed_out else f"pi exited {code}")}


def save_answer(ctx: dict, tag: str, patch: str, message: str) -> tuple[str, str]:
    p_path, m_path = ctx["art"] / f"{tag}-patch.diff", ctx["art"] / f"{tag}-message.md"
    p_path.write_text(patch, encoding="utf-8")
    m_path.write_text(message, encoding="utf-8")
    return rel(p_path), rel(m_path)

def grade_block(run: Run, patch: str, message: str, work: Path, *, ran_test_cmd: bool = False) -> dict:
    followed = rules.grade(patch, message, str(work), run.prefs)
    one_offs_cfg = (run.plan["design"].get("lifecycle_stress") or {}).get("one_offs", [])
    block: dict = {"followed": followed, "broken": [p["id"] for p in run.prefs if not followed[p["id"]]],
                   "ran_test_cmd": ran_test_cmd}
    if one_offs_cfg:
        block["one_offs"] = rules.grade_one_offs(patch, message, one_offs_cfg)
    return block


def run_task(run: Run, seq: dict, item: dict, attempt: int, tally: dict) -> tuple[dict, str]:
    """D8 steps 1 to 8 for one task; returns the row and the final patch. tally["usd"] sums the turns' cost."""
    task, settings = item["task"], run.plan["settings"]
    work = seq["dir"] / "work" / item["repo"].replace("/", "__")
    art = OUTPUT_DIR / "artefacts" / seq["run_id"] / f"{item['position']}-{task['instance_id']}" / f"attempt-{attempt}"
    art.mkdir(parents=True, exist_ok=True)
    study_dir = runlib.study_dir_for(seq["dir"], seq["arm"], item["block"])
    study_dir.mkdir(parents=True, exist_ok=True)
    inj_path = study_dir / INJECTIONS_FILE
    inj_start = runlib.size(inj_path)
    ctx = {"work": work, "art": art, "study_dir": study_dir, "base": None, "container": None, "capture": None,
           "persona": None, "tally": tally, "persona_off": runlib.size(study_dir / PERSONA_USAGE_FILE)}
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
        active_broken, events, turn2_msg = runlib.turn2_directives(
            item["position"], broken, stress, run.prefs, rules.correction_message
        )
        t2, patch_final, final, art_final = None, patch1, first, art_first
        if turn2_msg and t1["clean"] and seq["correction"]:
            t2 = turn(run, seq, ctx, turn2_msg, t1["session_id"], "turn2")
            patch_final = snapshot_patch(work, base)
            final = grade_block(run, patch_final, t2["text"], work,
                                ran_test_cmd=t1["ran_test_cmd"] or t2["ran_test_cmd"])
            art_final = save_answer(ctx, "final", patch_final, t2["text"])
    finally:
        if ctx["container"]:
            docker("rm", "-f", ctx["container"])
    injections, _ = runlib.new_lines(inj_path, inj_start)
    side = (settings["omms"]["capture_model"], settings["persona"]["model"])
    row = runlib.task_row(run.phase, seq, item, started_at, t1=t1, t2=t2, first=first, final=final,
                          broken=active_broken, capture=ctx["capture"], persona=ctx["persona"], injections=injections,
                          artefacts=(*art_first, *art_final), rate_card=run.plan["rate_card"], side_models=side,
                          scripted_events=events)
    return row, patch_final


def run_sequence(run: Run, seq: dict) -> None:
    """Run the unfinished tasks of one sequence in order; any failure retries on restored memory, then
    continues. A budget stop or Ctrl-C ends the sequence and leaves the in-progress marker for --resume."""
    prepare_home(seq["dir"], run.plan, run.cache, needed_providers([seq], run.plan), run.keys)
    for item in seq["tasks"]:
        if (run.phase, seq["run_id"], item["position"]) in run.done:
            continue
        runlib.begin_task(seq["dir"], item["position"])
        started_at, last, failed_usd = now(), None, 0.0
        for attempt in range(1, run.plan["design"]["infra_retries"] + 2):
            if run.stop.is_set():
                raise BudgetStop()
            if attempt > 1:
                runlib.restore_task_state(seq["dir"])
            tally = {"usd": 0.0}
            try:
                row, patch = run_task(run, seq, item, attempt, tally)
                break
            except BudgetStop:
                raise
            except Exception as error:  # noqa: BLE001  (a grader or file error must not end the sequence)
                last = str(error) if isinstance(error, InfraError) else f"{type(error).__name__}: {error}"
            failed_usd += tally["usd"]
        else:
            runlib.restore_task_state(seq["dir"])
            row, patch = runlib.infra_row(run.phase, seq, item, last, started_at), None
        run.write_row(runlib.with_attempts(row, attempt, failed_usd), patch)
        runlib.end_task(seq["dir"])


# ---------------------------------------------------------------- commands


def run_record(argv: list[str], cache: Path, credential: str) -> None:
    """Append the run record before any paid request."""
    commit = (git(["rev-parse", "HEAD"], REPO_ROOT) or "").strip() or None
    try:
        version = subprocess.run([pi_bin(), "--version"], capture_output=True, text=True, timeout=60,
                                 stdin=subprocess.DEVNULL).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        version = None
    status = git(["status", "--porcelain"], REPO_ROOT)
    append_line(OUTPUT_DIR / "run-records.jsonl", {
        "started_at": now(), "git_commit": commit, "git_dirty": bool(status) if status is not None else None,
        "plan_sha256": hashlib.sha256(PLAN_PATH.read_bytes()).hexdigest(), "command": argv, "pi_version": version,
        "omms_commit": commit, "embedding_files": runlib.file_checksums(cache), "credential": credential})


FREEZE_META_PLAN_KEYS = frozenset({"freeze_commit", "osf_url", "osf_doi", "osf_registered_at"})


def _row_patch_text(row: dict, out_dir: Path) -> str | None:
    """Resolve the saved final (or first) patch text for a completed row when recovering predictions."""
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
    """Ensure every completed `ok` row in rows.jsonl has a matching entry in predictions.jsonl."""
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
        if row.get("status") != "ok":
            continue
        key = (row["run_id"], row["instance_id"])
        if key in have:
            continue
        patch = _row_patch_text(row, out_dir)
        if patch is not None:
            append_line(preds_path, {"instance_id": row["instance_id"], "model_name_or_path": row["run_id"], "model_patch": patch})
            have.add(key)
            added += 1
    return added


def check_main_clean_tree(plan: dict, repo_root: Path) -> str | None:
    """Fail-closed freeze gate for `run.py main`: clean git tree, non-empty freeze_commit, zero code/input drift."""
    status = git(["status", "--porcelain"], repo_root)
    if status is None:
        return "Could not read git status. Run `run.py main` from a clean, committed git worktree."
    if status.strip():
        return "The git worktree has uncommitted changes. Commit the frozen state before running `run.py main`."
    pinned = (plan.get("freeze_commit") or "").strip()
    if not pinned:
        return "plan.json has no freeze_commit. Commit the frozen harness/inputs and record its SHA in plan.json before `run.py main`."
    head = (git(["rev-parse", "HEAD"], repo_root) or "").strip()
    if not head:
        return "Could not resolve git HEAD."
    if head == pinned:
        return None
    anc = git(["merge-base", "--is-ancestor", pinned, head], repo_root)
    if anc is None:
        return f"HEAD ({head}) is not at or descended from plan.json freeze_commit ({pinned})."
    changed_raw = git(["diff", "--name-only", f"{pinned}..{head}"], repo_root)
    if changed_raw is None:
        return f"Could not inspect changes since freeze_commit ({pinned})."
    changed = [line.strip() for line in changed_raw.splitlines() if line.strip()]
    try:
        rel_plan = PLAN_PATH.resolve().relative_to(repo_root.resolve())
        exp_prefix = rel_plan.parent
    except ValueError:
        rel_plan = Path("plan.json")
        exp_prefix = Path(".")
    allowed = {
        (exp_prefix / name).as_posix()
        for name in ("plan.json", "preregistration.md", "experiment.json", "report.md")
    } | {"docs/proposals/paper-b-user-preferences.md"}
    disallowed = [p for p in changed if p not in allowed]
    if disallowed:
        return f"Files outside freeze metadata changed after freeze_commit ({pinned}): {', '.join(disallowed)}."
    if rel_plan.as_posix() in changed:
        pinned_plan_raw = git(["show", f"{pinned}:{rel_plan.as_posix()}"], repo_root)
        if pinned_plan_raw is None:
            return f"Could not read {rel_plan.as_posix()} at freeze_commit ({pinned})."
        pinned_plan = json.loads(pinned_plan_raw)
        stripped_cur = {k: v for k, v in plan.items() if k not in FREEZE_META_PLAN_KEYS}
        stripped_pin = {k: v for k, v in pinned_plan.items() if k not in FREEZE_META_PLAN_KEYS}
        if stripped_cur != stripped_pin:
            return f"plan.json fields outside {sorted(FREEZE_META_PLAN_KEYS)} changed after freeze_commit ({pinned})."
    return None


def cmd_grade(plan: dict, args: argparse.Namespace) -> int:
    """Evaluate saved predictions locally inside `--network none` SWE-bench containers and write grades.json."""
    if args.predictions is None:
        reconcile_predictions(OUTPUT_DIR)
    preds_path = args.predictions or (OUTPUT_DIR / "predictions.jsonl")
    if not preds_path.exists():
        return fail(f"{preds_path.name} is missing. Run the runner first.")
    out_path = args.out or (OUTPUT_DIR / ("grades.json" if args.phase == "main" else f"{args.phase}-grades.json"))
    raw = [json.loads(line) for line in preds_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    wanted: dict[str, dict] = {}
    for entry in raw:
        rid, iid = entry["model_name_or_path"], entry["instance_id"]
        in_phase = (not rid.startswith(("pilot/", "check/"))) if args.phase == "main" else rid.startswith(f"{args.phase}/")
        if in_phase:
            wanted[f"{rid}|{iid}"] = entry
    if not wanted:
        return fail(f"No predictions found for phase '{args.phase}' in {preds_path.name}.")
    needed_ids = {e["instance_id"] for e in wanted.values()}
    meta_path = args.meta or (OUTPUT_DIR / "swebench-eval-meta.json")
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    if not needed_ids.issubset(meta):
        for row in runlib.fetch_rows(ROWS_URL, runlib.EVAL_FIELDS):
            if row["repo"] in plan["design"]["repositories"]:
                meta[row["instance_id"]] = row
        if args.meta is None:
            write_atomic(meta_path, json.dumps(meta, indent=2) + "\n")
    missing_meta = sorted(needed_ids - set(meta))
    if missing_meta:
        return fail(f"Missing SWE-bench evaluation metadata for: {', '.join(missing_meta)}.")

    grades: dict[str, bool] = json.loads(out_path.read_text(encoding="utf-8")) if args.resume and out_path.exists() else {}
    todo = [(k, v) for k, v in wanted.items() if k not in grades]

    def eval_one(pair: tuple[str, dict]) -> tuple[str, bool]:
        key, pred = pair
        iid, mpatch = pred["instance_id"], pred.get("model_patch") or ""
        if not mpatch.strip():
            return key, False
        spec = meta[iid]
        tpatch = spec["test_patch"]
        tfiles = runlib.test_patch_files(tpatch)
        f2p, p2p = json.loads(spec["FAIL_TO_PASS"]), json.loads(spec["PASS_TO_PASS"])
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp)
            (tdir / "model.patch").write_text(mpatch, encoding="utf-8")
            (tdir / "test.patch").write_text(tpatch, encoding="utf-8")
            (tdir / "eval.sh").write_text(runlib.build_eval_script(spec["repo"], spec["base_commit"], tfiles), encoding="utf-8")
            cmd = [docker_bin(), "run", "--rm", "--network", "none", "-v", f"{tdir}:/mnt/patches:ro",
                   runlib.image_name(iid), "/bin/bash", "/mnt/patches/eval.sh"]
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=DOCKER_TIMEOUT, stdin=subprocess.DEVNULL)
        log = (proc.stdout or "") + "\n" + (proc.stderr or "")
        if "___PATCH_APPLY_FAILED___" in log:
            return key, False
        if "___EVAL_STARTED___" not in log:
            raise InfraError(f"container setup failed for {iid} (rc={proc.returncode}): {log.strip()[-200:]}")
        if proc.returncode != 0:
            return key, False
        return key, runlib.grade_eval_log(spec["repo"], log, f2p, p2p, True)

    try:
        with concurrent.futures.ThreadPoolExecutor(max(1, args.workers)) as pool:
            for key, resolved in pool.map(eval_one, todo):
                grades[key] = resolved
                write_atomic(out_path, json.dumps(dict(sorted(grades.items())), indent=2) + "\n")
    except InfraError as error:
        return fail(f"Grading aborted on container error: {error}")
    passed = sum(1 for k in wanted if grades.get(k))
    print(f"Graded {len(wanted)} '{args.phase}' predictions ({passed}/{len(wanted)} resolved) -> {out_path.name}")
    return 0


def cmd_run(phase: str, plan: dict, args: argparse.Namespace, argv: list[str]) -> int:
    """Shared body of pilot, check (arms M, L and P on the pilot tasks) and main."""
    if phase == "main" and (tree_err := check_main_clean_tree(plan, REPO_ROOT)):
        return fail(tree_err)
    windows_all = load_tasks(plan)
    if windows_all is None:
        return 2
    surviving = []
    if phase != "pilot":
        if not FROZEN_PATH.exists():
            return fail("preferences-frozen.json is missing. Run the pilot and `python summarise.py pilot` first.")
        frozen = json.loads(FROZEN_PATH.read_text(encoding="utf-8"))
        if frozen.get("preferences_sha256") != hashlib.sha256(PREFS_PATH.read_bytes()).hexdigest():
            return fail("preferences.json does not match preferences_sha256 in preferences-frozen.json.")
        surviving = frozen["preferences"]
    windows = {repo: windows_all[repo]["main" if phase == "main" else "pilot"] for repo in windows_all}
    seqs = runlib.plan_sequences(phase, plan, windows, args.limit, output_dir=OUTPUT_DIR, ext_dir=PI_EXT_DIR, omms_ext=OMMS_EXT)
    omms = any(s["arm"] in runlib.OMMS_ARMS for s in seqs)
    if omms and not OMMS_EXT.exists():
        return fail("The OMMS Pi extension is not built (dist/adapters/pi/extension.js). Run bun run build.")
    providers = needed_providers(seqs, plan)
    keys, cred = runlib.resolve_credentials(providers, os.environ, SECRETS_DIR)
    if cred is None:
        missing = [f"{runlib.PROVIDER_CREDS[p][0]} (or ~/.config/omms/secrets/{runlib.PROVIDER_CREDS[p][1]})"
                   for p in sorted(providers) if p in runlib.PROVIDER_CREDS and runlib.PROVIDER_CREDS[p][0] not in keys]
        return fail(f"Missing required provider credentials (scratch homes never link ~/.pi/agent/auth.json): {', '.join(missing)}.")
    runlib.recover_trailing_jsonl(OUTPUT_DIR / "rows.jsonl")
    runlib.recover_trailing_jsonl(OUTPUT_DIR / "predictions.jsonl")
    reconcile_predictions(OUTPUT_DIR)
    done = runlib.done_keys(OUTPUT_DIR / "rows.jsonl")
    if not args.resume and (any(k[0] == phase for k in done) or any(s["dir"].exists() for s in seqs)):
        return fail(f"{phase} output already exists. Pass --resume to continue it.")
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    specs = [(None, "spending.json", "budget-overruns.jsonl", plan["experiment_id"], plan["budget"]["ceiling"]),
             *((p, f"spending-{p}.json", f"budget-overruns-{p}.jsonl", f"{plan['experiment_id']}:{p}", lim)
               for p, lim in plan["budget"].get("ceilings_by_provider", {}).items() if p in providers)]
    ledgers = {k: Budget(OUTPUT_DIR / f, OUTPUT_DIR, fp, lim, resume=(OUTPUT_DIR / f).exists()) for k, f, _, fp, lim in specs}
    overruns = {k: runlib.overrun_total(OUTPUT_DIR / of) for k, _, of, _, _ in specs}
    if any(ledgers[k].used + overruns[k] > ledgers[k].state["limit"] for k in ledgers):
        return fail("Spent (ledger plus overruns) is past the budget ceiling. Not starting.", 3)
    cache = shared_cache(omms)
    if cache is None:
        return fail("The embedding model did not download. Check the network, then run again.")
    run_record(argv, cache, cred)
    sweep_containers()
    run, stopped = Run(phase, plan, surviving, ledgers, overruns, done, cache, keys), False
    with concurrent.futures.ThreadPoolExecutor(plan["design"]["parallel_sequences"]) as pool:
        for future in [pool.submit(run_sequence, run, s) for s in seqs]:
            try:
                future.result()
            except BudgetStop:
                stopped = True
    return fail("Budget ceiling reached: stopped before the next turn. Rows so far are kept.", 3) if stopped else 0


def main(argv: list[str] | None = None) -> int:
    """Parse the command line and run one subcommand."""
    argv = sys.argv[1:] if argv is None else argv
    parser = argparse.ArgumentParser(description="Experiment 29 runner.")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("manifest")
    for name in ("pilot", "check", "main"):
        cmd = sub.add_parser(name)
        cmd.add_argument("--resume", action="store_true")
        cmd.add_argument("--limit", type=int)
    grade_cmd = sub.add_parser("grade")
    grade_cmd.add_argument("--phase", choices=("main", "pilot", "check"), default="main")
    grade_cmd.add_argument("--predictions", type=Path)
    grade_cmd.add_argument("--out", type=Path)
    grade_cmd.add_argument("--meta", type=Path)
    grade_cmd.add_argument("--workers", type=int, default=2)
    grade_cmd.add_argument("--resume", action="store_true")
    args = parser.parse_args(argv)
    plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))
    if args.command == "manifest":
        return cmd_manifest(plan)
    if args.command == "grade":
        return cmd_grade(plan, args)
    lock = runlib.try_lock(OUTPUT_DIR / ".lock")
    if lock is None:
        return fail("Another runner is already running on this output folder. Wait for it to finish.")
    with lock:
        return cmd_run(args.command, plan, args, argv)


if __name__ == "__main__":
    sys.exit(main())
