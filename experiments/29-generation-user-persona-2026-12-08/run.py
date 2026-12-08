#!/usr/bin/env python3
"""Experiment 29 runner: drive Pi headless over SWE-bench task sequences (design D6 to D11).

    python run.py manifest                          # build tasks.json (network, no cost)
    python run.py pilot|check|main [--resume] [--limit N]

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


def pi_bin() -> str:
    return os.environ.get("PI_BIN", "pi")


def docker_bin() -> str:
    return os.environ.get("DOCKER_BIN", "docker")


def now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def rel(path: Path) -> str:
    """Artefact path as the row stores it, starting at output/."""
    return str(path.relative_to(OUTPUT_DIR.parent))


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
        print("tasks.json already exists. It is a frozen input; this command never overwrites it.")
        return 2
    design = plan["design"]
    rows = [r for r in runlib.fetch_rows(ROWS_URL, KEEP_FIELDS) if r["repo"] in design["repositories"]]
    manifest = runlib.build_manifest(rows, design, DATASET, now()[:10])
    sha = manifest["tasks_sha256"]
    write_atomic(TASKS_PATH, json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    print(f"tasks_sha256 {sha}")
    return 0


def load_tasks(plan: dict) -> dict | None:
    """tasks.json windows; None (message printed) when missing, unpinned in plan.json or not matching."""
    if not TASKS_PATH.exists():
        print("tasks.json is missing. Run `python run.py manifest` first.")
        return None
    manifest = json.loads(TASKS_PATH.read_text(encoding="utf-8"))
    sha = runlib.canonical_sha256(manifest["repositories"])
    pins = [f for f in plan.get("frozen", []) if Path(str(f.get("file", ""))).name == "tasks.json"]
    if not pins or any(p.get("sha256") != sha for p in pins):
        print("plan.json pins no checksum for tasks.json in `frozen`, or tasks.json does not match it.")
        return None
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


def prepare_home(seq_dir: Path, plan: dict, cache: Path) -> None:
    """Scratch home for one sequence: OMMS config, shared embedding cache link, Pi auth link if needed."""
    home = seq_dir / "home"
    agent = home / ".pi" / "agent"
    agent.mkdir(parents=True, exist_ok=True)
    auth = agent / "auth.json"
    # With the key in the environment Pi needs no auth.json, and a link would put the credential
    # in reach of the agent's host file tools. The link (never opened here) is the fallback only.
    if os.environ.get("ANTHROPIC_API_KEY"):
        auth.unlink(missing_ok=True)
    elif not auth.is_symlink():
        auth.symlink_to(REAL_PI_AGENT_DIR / "auth.json")
    config = runlib.omms_config(plan["settings"]["omms"]["capture_model"], bool(os.environ.get("ANTHROPIC_API_KEY")))
    write_atomic(home / ".config" / "omms" / "omms.json", json.dumps(config, indent=2) + "\n")
    data = home / ".omms" / "data"
    data.mkdir(parents=True, exist_ok=True)
    if not (data / ".cache").is_symlink():
        (data / ".cache").symlink_to(cache)
    (seq_dir / "study").mkdir(exist_ok=True)
    (seq_dir / "sessions").mkdir(exist_ok=True)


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
    """Shared state of one command: plan, preferences, budget, rows lock and stop flag."""

    def __init__(self, phase: str, plan: dict, surviving: list[str], budget: Budget, done: set, cache: Path,
                 overrun: float = 0.0):
        self.phase, self.plan, self.surviving, self.budget = phase, plan, surviving, budget
        self.done, self.cache, self.overrun = done, cache, overrun
        self.prefs = rules.load_preferences(PREFS_PATH)
        self.rows_lock, self.budget_lock, self.stop = threading.Lock(), threading.Lock(), threading.Event()

    def reserve(self, model: str) -> str:
        """Reserve the worst-case turn cost; a refusal stops every sequence. Spent includes overruns."""
        if self.stop.is_set():
            raise BudgetStop()
        amount = self.plan["budget"]["reserve_per_turn_usd"][model]
        with self.budget_lock:
            try:
                if self.budget.used + self.overrun + amount > self.budget.state["limit"]:
                    raise ValueError("spending limit exceeded")
                return self.budget.reserve(amount)
            except ValueError as error:
                if "limit exceeded" not in str(error):
                    raise
                self.stop.set()
                raise BudgetStop() from None

    def settle(self, ticket: str, cost: float) -> None:
        """Settle at the real cost; the excess is booked as its own call. Budget offers no way to book
        past the ceiling, so a refused excess goes to budget-overruns.jsonl, counts as spent, and stops."""
        with self.budget_lock:
            reserved = self.budget.state["calls"][ticket]
            self.budget.settle(ticket, min(cost, reserved))
            if cost > reserved:
                try:
                    self.budget.settle(self.budget.reserve(cost - reserved), cost - reserved)
                except ValueError:
                    append_line(OUTPUT_DIR / "budget-overruns.jsonl", {"at": now(), "usd": cost - reserved})
                    self.overrun += cost - reserved
                    self.stop.set()

    def write_row(self, row: dict, patch: str | None) -> None:
        with self.rows_lock:
            append_line(OUTPUT_DIR / "rows.jsonl", row)
            if patch is not None:
                append_line(OUTPUT_DIR / "predictions.jsonl", {"instance_id": row["instance_id"],
                                                               "model_name_or_path": row["run_id"], "model_patch": patch})


def turn(run: Run, seq: dict, ctx: dict, prompt: str, session: str | None, tag: str) -> dict:
    """One Pi turn: reserve, run with stdin closed, store the event stream, price, settle."""
    settings, rate = run.plan["settings"], run.plan["rate_card"]
    argv = runlib.pi_argv(pi_bin(), model=seq["model"], thinking=settings["thinking"], tools=settings["tools"],
                          session_dir=str(seq["dir"] / "sessions"), extensions=seq["extensions"],
                          prompt=prompt, session=session)
    env = runlib.pi_env(dict(os.environ), home=str(seq["dir"] / "home"), study_dir=str(seq["dir"] / "study"),
                        persona=seq["arm"] == "P", container=ctx["container"], docker_bin=docker_bin(),
                        persona_settings=settings["persona"])
    ticket = run.reserve(seq["model"])
    started, timed_out, code = time.monotonic(), False, None
    try:
        proc = subprocess.run(argv, env=env, cwd=ctx["work"], stdin=subprocess.DEVNULL, capture_output=True,
                              timeout=TURN_TIMEOUT)
        out, err, code = proc.stdout, proc.stderr, proc.returncode
    except subprocess.TimeoutExpired as error:
        out, err, timed_out = error.stdout or b"", error.stderr or b"", True
    except OSError:
        run.settle(ticket, 0.0)
        raise InfraError("pi did not start") from None
    wall = time.monotonic() - started
    (ctx["art"] / f"{tag}-events.jsonl").write_bytes(out)
    (ctx["art"] / f"{tag}-stderr.txt").write_bytes(err)
    parsed = runlib.parse_pi_events(out.decode("utf-8", "replace"))
    sid = parsed["session_id"] or session
    db = seq["dir"] / "home" / ".omms" / "data" / "user-prompts.db"
    capture = runlib.capture_requests(db, sid) if sid and seq["arm"] in ("M", "P") else None
    new_capture = capture[len(ctx["capture"] or []):] if capture is not None else []
    persona, ctx["persona_off"] = runlib.new_lines(seq["dir"] / "study" / PERSONA_USAGE_FILE, ctx["persona_off"])
    persona_req = [{**runlib.request_from_usage(p.get("usage", p)), "ok": p.get("ok", True)} for p in persona]
    side_model = settings["omms"]["capture_model"], settings["persona"]["model"]
    # Capture rows are priced without the long-prompt rule (runlib.capture_price), as in the row.
    cost = (runlib.price(parsed["requests"], seq["model"], rate) + runlib.price(persona_req, side_model[1], rate)
            + runlib.capture_price(new_capture, side_model[0], rate))
    run.settle(ticket, cost)
    ctx["tally"]["usd"] += cost
    ctx["capture"] = capture if capture is not None else ctx["capture"]
    if persona:
        ctx["persona"] = (ctx["persona"] or []) + persona_req
    if parsed["session_id"] is None and session is None:
        raise InfraError("no session line in the Pi event stream")
    if parsed["error"]:
        raise InfraError(f"API error: {parsed['error'][:200]}")
    usage = runlib.sum_usage(parsed["requests"])
    if sum(usage[k] for k in runlib.TIERS) == 0:
        raise InfraError("zero-token reply")
    clean = not timed_out and code == 0
    return {"session_id": sid, "requests": parsed["requests"], "text": parsed["final_text"], "wall": wall,
            "clean": clean, "error": None if clean else ("turn timed out" if timed_out else f"pi exited {code}")}


def save_answer(ctx: dict, tag: str, patch: str, message: str) -> tuple[str, str]:
    patch_path, message_path = ctx["art"] / f"{tag}-patch.diff", ctx["art"] / f"{tag}-message.md"
    patch_path.write_text(patch, encoding="utf-8")
    message_path.write_text(message, encoding="utf-8")
    return rel(patch_path), rel(message_path)


def grade_block(run: Run, patch: str, message: str, work: Path) -> dict:
    followed = rules.grade(patch, message, str(work), run.prefs)
    return {"followed": followed, "broken": [p["id"] for p in run.prefs if not followed[p["id"]]]}


def run_task(run: Run, seq: dict, item: dict, attempt: int, tally: dict) -> tuple[dict, str]:
    """D8 steps 1 to 8 for one task; returns the row and the final patch. tally["usd"] sums the turns' cost."""
    task, settings = item["task"], run.plan["settings"]
    work = seq["dir"] / "work" / item["repo"].replace("/", "__")
    art = OUTPUT_DIR / "artefacts" / seq["run_id"] / f"{item['position']}-{task['instance_id']}" / f"attempt-{attempt}"
    art.mkdir(parents=True, exist_ok=True)
    inj_path = seq["dir"] / "study" / INJECTIONS_FILE
    inj_start = runlib.size(inj_path)
    ctx = {"work": work, "art": art, "container": None, "capture": None, "persona": None, "tally": tally,
           "persona_off": runlib.size(seq["dir"] / "study" / PERSONA_USAGE_FILE)}
    started_at = now()
    try:
        ctx["container"] = start_workspace(task["instance_id"], work)
        base = (git(["rev-parse", "HEAD"], work) or "").strip()
        if not base:
            raise InfraError("git rev-parse HEAD failed in the workspace")
        (art / "base-commit.txt").write_text(base + "\n", encoding="utf-8")
        prompt = settings["task_prompt"].replace("{problem_statement}", task["problem_statement"])
        if seq["arm"] == "O":
            prompt += "\n\n" + rules.oracle_block(run.surviving, run.prefs)
        t1 = turn(run, seq, ctx, prompt, None, "turn1")
        patch1 = snapshot_patch(work, base)
        first = grade_block(run, patch1, t1["text"], work)
        art_first = save_answer(ctx, "first", patch1, t1["text"])
        broken = [p for p in first["broken"] if p in run.surviving]
        t2, patch_final, final, art_final = None, patch1, first, art_first
        if broken and t1["clean"] and seq["correction"]:
            t2 = turn(run, seq, ctx, rules.correction_message(broken, run.prefs), t1["session_id"], "turn2")
            patch_final = snapshot_patch(work, base)
            final = grade_block(run, patch_final, t2["text"], work)
            art_final = save_answer(ctx, "final", patch_final, t2["text"])
    finally:
        if ctx["container"]:
            docker("rm", "-f", ctx["container"])
    injections, _ = runlib.new_lines(inj_path, inj_start)
    side = (settings["omms"]["capture_model"], settings["persona"]["model"])
    row = runlib.task_row(run.phase, seq, item, started_at, t1=t1, t2=t2, first=first, final=final, broken=broken,
                          capture=ctx["capture"], persona=ctx["persona"], injections=injections,
                          artefacts=(*art_first, *art_final), rate_card=run.plan["rate_card"], side_models=side)
    return row, patch_final


def run_sequence(run: Run, seq: dict) -> None:
    """Run the unfinished tasks of one sequence in order; any failure retries on restored memory, then
    continues. A budget stop or Ctrl-C ends the sequence and leaves the in-progress marker for --resume."""
    prepare_home(seq["dir"], run.plan, run.cache)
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


def run_record(argv: list[str], cache: Path) -> None:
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
        "plan_sha256": hashlib.sha256(PLAN_PATH.read_bytes()).hexdigest(), "command": argv,
        "pi_version": version, "omms_commit": commit, "embedding_files": runlib.file_checksums(cache),
        "credential": "env" if os.environ.get("ANTHROPIC_API_KEY") else "pi-auth-link"})


def cmd_run(phase: str, plan: dict, args: argparse.Namespace, argv: list[str]) -> int:
    """Shared body of pilot, check (arms M and P on the pilot tasks) and main."""
    windows_all = load_tasks(plan)
    if windows_all is None:
        return 2
    surviving = []
    if phase != "pilot":
        if not FROZEN_PATH.exists():
            print("preferences-frozen.json is missing. Run the pilot and `python summarise.py pilot` first.")
            return 2
        frozen = json.loads(FROZEN_PATH.read_text(encoding="utf-8"))
        if frozen.get("preferences_sha256") != hashlib.sha256(PREFS_PATH.read_bytes()).hexdigest():
            print("preferences.json does not match preferences_sha256 in preferences-frozen.json.")
            return 2
        surviving = frozen["preferences"]
    windows = {repo: windows_all[repo]["main" if phase == "main" else "pilot"] for repo in windows_all}
    seqs = runlib.plan_sequences(phase, plan, windows, args.limit, output_dir=OUTPUT_DIR,
                                  ext_dir=PI_EXT_DIR, omms_ext=OMMS_EXT)
    omms = any(s["arm"] in ("M", "P") for s in seqs)
    if omms and not OMMS_EXT.exists():
        print("The OMMS Pi extension is not built (dist/adapters/pi/extension.js). Run bun run build.")
        return 2
    if not (REAL_PI_AGENT_DIR / "auth.json").exists() and not os.environ.get("ANTHROPIC_API_KEY"):
        print("Pi has no stored credential and ANTHROPIC_API_KEY is not set.")
        return 2
    done = runlib.done_keys(OUTPUT_DIR / "rows.jsonl")
    if not args.resume and (any(k[0] == phase for k in done) or any(s["dir"].exists() for s in seqs)):
        print(f"{phase} output already exists. Pass --resume to continue it.")
        return 2
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    ledger = OUTPUT_DIR / "spending.json"
    budget = Budget(ledger, OUTPUT_DIR, plan["experiment_id"], plan["budget"]["ceiling"], resume=ledger.exists())
    overrun = runlib.overrun_total(OUTPUT_DIR / "budget-overruns.jsonl")
    if budget.used + overrun > plan["budget"]["ceiling"]:
        print("Spent (ledger plus budget-overruns.jsonl) is past the budget ceiling. Not starting.")
        return 3
    cache = shared_cache(omms)
    if cache is None:
        print("The embedding model did not download. Check the network, then run again.")
        return 2
    run_record(argv, cache)
    sweep_containers()
    run = Run(phase, plan, surviving, budget, done, cache, overrun)
    stopped = False
    with concurrent.futures.ThreadPoolExecutor(plan["design"]["parallel_sequences"]) as pool:
        for future in [pool.submit(run_sequence, run, s) for s in seqs]:
            try:
                future.result()
            except BudgetStop:
                stopped = True
    if stopped:
        print("Budget ceiling reached: stopped before the next turn. Rows so far are kept.")
        return 3
    return 0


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
    args = parser.parse_args(argv)
    plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))
    if args.command == "manifest":
        return cmd_manifest(plan)
    lock = runlib.try_lock(OUTPUT_DIR / ".lock")
    if lock is None:
        print("Another runner is already running on this output folder. Wait for it to finish.")
        return 2
    with lock:
        return cmd_run(args.command, plan, args, argv)


if __name__ == "__main__":
    sys.exit(main())
