"""Helpers for run.py (experiment 29): window rule, pricing, Pi event parsing.

Pure functions first, so test_run.py can call each one directly. The readers after them
only read files; warm_cache runs a command, and the runner-state helpers at the end write
under output/. Standard library only.
"""

from __future__ import annotations

import collections
import datetime
import fcntl
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import urllib.request
from pathlib import Path

TIERS = ("input", "output", "cache_read", "cache_write_5m", "cache_write_1h")
USAGE_KEYS = (*TIERS, "requests")
PROVIDER_CREDS = {"anthropic": ("ANTHROPIC_API_KEY", "anthropic.key"),
                  "google": ("GEMINI_API_KEY", "gemini.key"),
                  "openrouter": ("OPENROUTER_API_KEY", "openrouter.key")}
PROVIDER_ENV = {p: env for p, (env, _) in PROVIDER_CREDS.items()}
OMMS_PROVIDERS = {"anthropic": ("anthropic", "https://api.anthropic.com/v1", "env://ANTHROPIC_API_KEY"),
                  "openrouter": ("openai-chat", "https://openrouter.ai/api/v1", "env://OPENROUTER_API_KEY")}
IMAGE_TEMPLATE = "swebench/sweb.eval.x86_64.{key}:latest"
WINDOW_RULE = (
    "Per repository, sort the tasks by created_at then instance_id. The main window is the "
    "{size} consecutive tasks with the shortest calendar span in days (the earliest start wins "
    "a tie). The pilot window is the {size} consecutive tasks with the next shortest span that "
    "share no task with the main window (the earliest start wins a tie)."
)


# ---------------------------------------------------------------- task manifest


def _day(created_at: str) -> datetime.date:
    """Calendar date of a SWE-bench created_at value (ISO 8601, may end in Z)."""
    return datetime.datetime.fromisoformat(created_at.replace("Z", "+00:00")).date()


def pick_windows(rows: list[dict], size: int = 4) -> tuple[dict, dict]:
    """Return (main, pilot): per repo, two disjoint `size`-task runs (shortest day span, earliest start)."""
    by_repo: dict[str, list[dict]] = {}
    for row in rows:
        by_repo.setdefault(row["repo"], []).append(row)
    main, pilot = {}, {}
    for repo in sorted(by_repo):
        items = sorted(by_repo[repo], key=lambda r: (_day(r["created_at"]), r["created_at"], r["instance_id"]))
        spans = [((_day(items[i + size - 1]["created_at"]) - _day(items[i]["created_at"])).days, i)
                 for i in range(len(items) - size + 1)]
        if not spans:
            raise ValueError(f"{repo} has fewer than {size} tasks")
        start = min(spans)[1]
        apart = [s for s in spans if s[1] + size <= start or s[1] >= start + size]
        if not apart:
            raise ValueError(f"{repo} has no pilot window apart from the main window")
        other = min(apart)[1]
        main[repo], pilot[repo] = items[start:start + size], items[other:other + size]
    return main, pilot


def canonical_sha256(value) -> str:
    """SHA-256 of the canonical JSON (sorted keys, no spaces, UTF-8) of a value."""
    text = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def image_name(instance_id: str) -> str:
    """SWE-bench evaluation image for one task, lower-case."""
    return IMAGE_TEMPLATE.format(key=instance_id.replace("__", "_1776_")).lower()


def sequence_tasks(windows: dict, order: list[str], limit: int | None = None) -> list[dict]:
    """Lay one sequence out: blocks in `order`, tasks in date order, positions from 1."""
    out = []
    for block, repo in enumerate(order, start=1):
        for task in windows[repo]:
            out.append({"position": len(out) + 1, "block": block, "repo": repo, "task": task})
    return out[:limit] if limit else out


def rotate(items: list, k: int) -> list:
    """Rotate a list left by k places (arm order per repeat)."""
    k %= len(items)
    return items[k:] + items[:k]


# ---------------------------------------------------------------- pricing


def request_from_usage(usage: dict) -> dict:
    """One request in the five price tiers (Pi cacheWrite includes cacheWrite1h, so 5m is the difference)."""
    if "cacheRead" in usage or "cacheWrite" in usage:
        write, one_hour = usage.get("cacheWrite") or 0, usage.get("cacheWrite1h") or 0
        return {"input": usage.get("input") or 0, "output": usage.get("output") or 0,
                "cache_read": usage.get("cacheRead") or 0,
                "cache_write_5m": write - one_hour, "cache_write_1h": one_hour}
    return {k: usage.get(k) or 0 for k in TIERS}


def price(usage: list[dict], model: str, rate_card: dict, *, long_prompt: bool = True) -> float:
    """USD cost on one model's card (per-request long-prompt multiplier unless long_prompt=False)."""
    card = rate_card[model]
    threshold = card.get("long_prompt_threshold_tokens") if long_prompt else None
    multiplier = card.get("long_prompt_multiplier", 1)
    total = 0.0
    for req in usage:
        cost = sum(req.get(k, 0) * card[k] for k in TIERS) / 1_000_000
        prompt = sum(req.get(k, 0) for k in ("input", "cache_read", "cache_write_5m", "cache_write_1h"))
        if threshold is not None and prompt > threshold:
            cost *= multiplier
        total += cost
    return total


def capture_price(usage: list[dict], model: str, rate_card: dict) -> float:
    """USD cost of OMMS capture records. One capture_attempts row sums several model rounds, so no
    request is known to pass the long-prompt threshold: no rule, for the row and the budget alike."""
    return price(usage, model, rate_card, long_prompt=False)


def sum_usage(requests: list[dict] | None) -> dict | None:
    """Row usage block: the five tiers summed plus the request count; None stays None."""
    if requests is None:
        return None
    out = {k: sum(r.get(k, 0) for r in requests) for k in TIERS}
    out["requests"] = len(requests)
    return out


# ---------------------------------------------------------------- Pi events


def parse_pi_events(text: str) -> dict:
    """Read Pi JSON-lines stdout: session id, assistant requests, final text and stop error."""
    session_id, requests, final_text, error = None, [], "", None
    for line in text.splitlines():
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(event, dict):
            continue
        if event.get("type") == "session" and session_id is None:
            session_id = event.get("id")
        message = event.get("message") or {}
        if event.get("type") != "message_end" or message.get("role") != "assistant":
            continue
        requests.append(request_from_usage(message.get("usage") or {}))
        final_text = "".join(c.get("text", "") for c in message.get("content") or []
                             if isinstance(c, dict) and c.get("type") == "text")
        stop = message.get("stopReason")
        error = (message.get("errorMessage") or stop) if stop in ("error", "aborted") else None
    return {"session_id": session_id, "requests": requests, "final_text": final_text, "error": error}


# ---------------------------------------------------------------- Pi launch


def resolve_credentials(providers: set[str], environ: dict, secrets_dir: Path) -> tuple[dict[str, str], str | None]:
    """Load provider API keys from env first, then mode-600 files in secrets_dir. Never prints values."""
    keys, from_file, missing = {}, False, False
    for p in sorted(providers):
        if p not in PROVIDER_CREDS:
            continue
        env_name, file_name = PROVIDER_CREDS[p]
        val = (environ.get(env_name) or "").strip()
        if val:
            keys[env_name] = val
        elif (path := secrets_dir / file_name).is_file() and (fval := path.read_text(encoding="utf-8").strip()):
            keys[env_name], from_file = fval, True
        else:
            missing = True
    return keys, (None if missing else ("secrets" if from_file else "env"))


def omms_config(capture_model: str, env_key_present: bool, provider: str = "anthropic") -> dict:
    """OMMS global config for a scratch home: capture on; learning, injection, backfill and retry queue off."""
    config = {"userProfileAnalysisInterval": 0, "injectProfile": False, "skillLearning": False, "autoBackfill": False,
              "captureRetryRetentionHours": 0, "webServerEnabled": False, "webServerAutoStart": False}
    if env_key_present and provider in OMMS_PROVIDERS:
        mp, url, key_ref = OMMS_PROVIDERS[provider]
        config.update({"memoryProvider": mp, "memoryApiUrl": url, "memoryModel": capture_model, "memoryApiKey": key_ref})
    else:
        config.update({"piProvider": provider, "piModel": capture_model})
    return config


def model_provider(model: str, rate_card: dict) -> str:
    """Provider prefix for Pi's --model flag and per-provider credentials/ceilings."""
    entry = rate_card.get(model)
    return entry.get("provider", "anthropic") if isinstance(entry, dict) else "anthropic"


def pi_argv(pi_bin: str, *, model: str, thinking: str, tools: list[str], session_dir: str,
            extensions: list[str], prompt: str, session: str | None = None, provider: str = "anthropic") -> list[str]:
    """Clean headless Pi command line. Extension order is handler order."""
    ref = model if model.startswith(f"{provider}/") else f"{provider}/{model}"
    argv = [pi_bin, "-p", "--mode", "json", "--offline", "--no-extensions", "--no-skills",
            "--no-prompt-templates", "--no-context-files", "--no-mcp", "--no-themes", "--no-approve",
            "--session-dir", session_dir, "--model", ref, "--thinking", thinking, "--tools", ",".join(tools)]
    for ext in extensions:
        argv += ["-e", ext]
    if session:
        argv += ["--session", session]
    return argv + [prompt]


def pi_env(base: dict, *, home: str, study_dir: str, persona: bool, container: str, docker_bin: str,
           persona_settings: dict, persona_provider: str = "anthropic", extra_env: dict[str, str] | None = None) -> dict:
    """Environment for one Pi turn: scratch home, study switches, OMMS background work off."""
    drop = {"ANTHROPIC_BASE_URL", "ANTHROPIC_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN", "STUDY_PERSONA", "STUDY_ACTIVATE"}
    env = {k: v for k, v in base.items() if k not in drop}
    pmodel = persona_settings["model"]
    pref = pmodel if pmodel.startswith(f"{persona_provider}/") else f"{persona_provider}/{pmodel}"
    env.update({
        "HOME": home, "PI_CODING_AGENT_DIR": f"{home}/.pi/agent", "STUDY_DIR": study_dir,
        "STUDY_CONTAINER": container, "DOCKER_BIN": docker_bin, "STUDY_PERSONA_MODEL": pref,
        "STUDY_PERSONA_BUDGET": str(persona_settings["inject_budget_tokens"]),
        "STUDY_PERSONA_CONFIRM_AFTER": str(persona_settings["confirm_after_sessions"]),
        "STUDY_PERSONA_DISJOINT": "on" if persona_settings["require_disjoint_files"] else "off",
        "OMMS_DISABLE_AUTO_BACKFILL": "1", "OMMS_DISABLE_UPDATE_CHECK": "1", "OMMS_DISABLE_WEB_AUTOSTART": "1",
    })
    if extra_env:
        env.update(extra_env)
    if persona:
        env["STUDY_PERSONA"] = "on"
    return env


# ---------------------------------------------------------------- sequences and rows


def plan_cells(phase: str, design: dict) -> list[tuple[int, str, str]]:
    """(repeat, model, arm) in submission order; the arm order rotates with the repeat.

    Main honours the optional amendments `main_cells_exclude` ([{model, arm}]) and
    `main_repeats_by_model` ({model: repeats}). Pilot and check take their arms, repeats and
    (optionally) models from `design[phase]`.
    """
    if phase != "main":
        spec = design[phase]
        return [(r, m, a) for r in range(1, spec["repeats"] + 1) for m in spec.get("models", design["models"])
                for a in spec["arms"]]
    excluded = {(c["model"], c["arm"]) for c in design.get("main_cells_exclude", [])}
    repeats = design.get("main_repeats_by_model", {})
    return [(r, m, a) for r in range(1, design["repeats"] + 1) for m in design["models"]
            for a in rotate(design["arms"], r - 1)
            if (m, a) not in excluded and r <= repeats.get(m, design["repeats"])]


def _head(phase: str, seq: dict, item: dict) -> dict:
    return {"phase": phase, "run_id": seq["run_id"], "model": seq["model"], "arm": seq["arm"],
            "repeat": seq["repeat"], "position": item["position"], "block": item["block"],
            "repo": item["repo"], "instance_id": item["task"]["instance_id"]}


def infra_row(phase: str, seq: dict, item: dict, error: str, started_at: str) -> dict:
    """Row for a task whose every attempt failed for infrastructure reasons."""
    return {**_head(phase, seq, item), "session_id": None, "status": "infra_error", "error": error,
            "first": None, "correction_sent": False, "correction_prefs": [], "final": None,
            "usage": dict.fromkeys(("turn1", "turn2", "capture", "persona")), "cost_usd": None,
            "injected": None, "wall_seconds": None, "artefacts": None, "started_at": started_at}


def task_row(phase: str, seq: dict, item: dict, started_at: str, *, t1: dict, t2: dict | None, first: dict,
             final: dict, broken: list[str], capture: list | None, persona: list | None, injections: list[dict],
             artefacts: tuple, rate_card: dict, side_models: tuple[str, str]) -> dict:
    """D9 row for a finished task. Capture and persona calls are priced on their own model's card."""
    agent = price(t1["requests"] + (t2["requests"] if t2 else []), seq["model"], rate_card)
    capture_cost = capture_price(capture or [], side_models[0], rate_card)
    persona_cost = price(persona or [], side_models[1], rate_card)
    errors = [t["error"] for t in (t1, t2) if t and t["error"]]
    # Keys as study-extension.ts writes them. The first line is turn 1, the answer H1 grades.
    seen = injections[0] if injections else {}
    return {
        **_head(phase, seq, item), "session_id": t1["session_id"],
        "status": "agent_error" if errors else "ok", "error": "; ".join(errors) or None,
        "first": first, "correction_sent": t2 is not None, "correction_prefs": broken if t2 else [],
        "final": final,
        "usage": {"turn1": sum_usage(t1["requests"]), "turn2": sum_usage(t2["requests"]) if t2 else None,
                  "capture": sum_usage(capture), "persona": sum_usage(persona)},
        "cost_usd": {"agent": agent, "capture": capture_cost, "persona": persona_cost,
                     "total": agent + capture_cost + persona_cost},
        "injected": {"omms_chars": seen.get("ommsChars"), "persona_item_ids": seen.get("personaIds", []),
                     "persona_est_tokens": seen.get("personaEstTokens", 0)},
        # A failed capture or persona call leaves the arm weaker than its label; the row must show it.
        "side_calls": {"capture_outcomes": dict(collections.Counter(c["outcome"] for c in capture or [])),
                       "persona_failed": sum(1 for p in persona or [] if not p.get("ok", True))},
        "wall_seconds": {"turn1": t1["wall"], "turn2": t2["wall"] if t2 else None},
        "artefacts": dict(zip(("patch_first", "message_first", "patch_final", "message_final"), artefacts)),
        "started_at": started_at,
    }


def build_manifest(rows: list[dict], design: dict, dataset: str, fetched_on: str) -> dict:
    """tasks.json content (D11); `tasks_sha256` covers the canonical JSON of `repositories`."""
    main, pilot = pick_windows(rows, design["tasks_per_block"])
    repositories = {repo: {"main": main[repo], "pilot": pilot[repo]} for repo in design["repositories"]}
    return {"format": "persona-study-tasks/1", "rule": WINDOW_RULE.format(size=design["tasks_per_block"]),
            "dataset": dataset, "split": "test", "fetched_on": fetched_on,
            "repositories": repositories, "tasks_sha256": canonical_sha256(repositories)}


# ---------------------------------------------------------------- read-only readers


def capture_requests(db: Path, session_id: str) -> list[dict] | None:
    """OMMS capture attempts of one session (read-only); None when no file or table."""
    if not db.exists():
        return None
    conn = sqlite3.connect(f"{db.as_uri()}?mode=ro", uri=True)
    try:
        rows = conn.execute(
            "SELECT input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, outcome "
            "FROM capture_attempts WHERE session_id = ? ORDER BY id", (session_id,)).fetchall()
    except sqlite3.OperationalError as error:
        if "no such table" in str(error):
            return None
        raise
    finally:
        conn.close()
    # OMMS stores one cache-write count; its capture calls use the default 5-minute cache.
    return [{"input": a or 0, "output": b or 0, "cache_read": c or 0, "cache_write_5m": d or 0,
             "cache_write_1h": 0, "outcome": outcome} for a, b, c, d, outcome in rows]


def fetch_rows(url: str, fields: tuple, page: int = 100) -> list[dict]:
    """Every row of the SWE-bench Verified test split from the datasets-server rows API."""
    rows, offset, total = [], 0, None
    while total is None or offset < total:
        with urllib.request.urlopen(url.format(offset=offset, length=page), timeout=60) as resp:
            data = json.load(resp)
        total = data["num_rows_total"]
        batch = [item["row"] for item in data["rows"]]
        if not batch:
            break
        rows += [{k: r[k] for k in fields} for r in batch]
        offset += len(batch)
    return rows


def done_keys(path: Path) -> set:
    """Finished (phase, run_id, position) keys, rebuilt from rows.jsonl."""
    if not path.exists():
        return set()
    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    return {(r["phase"], r["run_id"], r["position"]) for r in rows}


def new_lines(path: Path, offset: int) -> tuple[list[dict], int]:
    """JSON lines appended to `path` after byte `offset`, and the new offset."""
    if not path.exists():
        return [], offset
    data = path.read_bytes()
    return [json.loads(line) for line in data[offset:].decode("utf-8").splitlines() if line.strip()], len(data)


def plan_sequences(phase: str, plan: dict, windows: dict, limit: int | None, *, output_dir: Path,
                   ext_dir: Path, omms_ext: Path) -> list[dict]:
    """Sequence specs in submission order. Extensions: container shell, OMMS (M and P), study."""
    design, out = plan["design"], []
    shell, study = str(ext_dir / "container-shell.ts"), str(ext_dir / "study-extension.ts")
    for repeat, model, arm in plan_cells(phase, design):
        run_id = f"{model}/{arm}/r{repeat}" if phase == "main" else f"{phase}/{model}/{arm}/r{repeat}"
        out.append({"model": model, "arm": arm, "repeat": repeat, "run_id": run_id,
                    "extensions": [shell, str(omms_ext), study] if arm in ("M", "P") else [shell, study],
                    "dir": output_dir / phase / model / f"{arm}-r{repeat}",
                    "correction": phase == "main" or design[phase]["correction_turn"],
                    "tasks": sequence_tasks(windows, design["block_order"][str(repeat)], limit)})
    return out


def size(path: Path) -> int:
    return path.stat().st_size if path.exists() else 0


def file_checksums(folder: Path) -> dict:
    """SHA-256 of every file under `folder` by relative path: the model files of the run record."""
    return {str(p.relative_to(folder)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(folder.rglob("*")) if p.is_file()}


def warm_cache(cache: Path, home: Path, node_bin: str, cli: Path) -> bool:
    """Fill an empty shared embedding cache once via a scratch OMMS search; True when populated."""
    if not any(p.is_file() for p in cache.rglob("*")):
        data = home / ".omms" / "data"
        data.mkdir(parents=True, exist_ok=True)
        if not (data / ".cache").is_symlink():
            (data / ".cache").symlink_to(cache)
        env = {k: v for k, v in os.environ.items() if k != "ANTHROPIC_BASE_URL"}
        env.update({"HOME": str(home), "OMMS_DISABLE_AUTO_BACKFILL": "1", "OMMS_DISABLE_UPDATE_CHECK": "1",
                    "OMMS_DISABLE_WEB_AUTOSTART": "1"})
        try:
            subprocess.run([node_bin, str(cli), "memory", "search", "warm"], env=env, cwd=home,
                           stdin=subprocess.DEVNULL, capture_output=True, timeout=30 * 60)
        except (OSError, subprocess.TimeoutExpired):
            return False
    return any(p.is_file() for p in cache.rglob("*"))


# ---------------------------------------------------------------- runner state (these write)


def append_line(path: Path, value: dict) -> None:
    """Append one JSON line and flush it to disk, so a crash never loses a finished row."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(value, sort_keys=False) + "\n")
        stream.flush()
        os.fsync(stream.fileno())


def write_atomic(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)


def try_lock(path: Path):
    """An open file holding an exclusive flock on `path`; None when another process holds it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = path.open("a")
    try:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        handle.close()
        return None
    return handle


def overrun_total(path: Path) -> float:
    """USD in budget-overruns.jsonl: real cost the ledger refused to book, still spent."""
    if not path.exists():
        return 0.0
    return sum(json.loads(line)["usd"] for line in path.read_text(encoding="utf-8").splitlines() if line.strip())


def _state_dirs(seq_dir: Path) -> list[tuple[str, Path]]:
    """What a task attempt changes besides the workspace: the OMMS store and the study files."""
    return [("omms", seq_dir / "home" / ".omms"), ("study", seq_dir / "study")]


def restore_task_state(seq_dir: Path) -> None:
    """Put back the memory saved before the task, so a retry never builds on a failed attempt."""
    snap = seq_dir / "task-snapshot"
    for name, live in _state_dirs(seq_dir):
        if live.exists():
            shutil.rmtree(live)
        if (snap / name).exists():
            shutil.copytree(snap / name, live, symlinks=True)


def begin_task(seq_dir: Path, position: int) -> None:
    """Snapshot the memory before a task and mark it in progress; a marker for the same position
    means an attempt never wrote its row (crash, Ctrl-C, budget stop), so restore instead.
    symlinks=True keeps data/.cache a link to the shared cache: the model is never copied."""
    marker, snap, tmp = seq_dir / "in-progress.json", seq_dir / "task-snapshot", seq_dir / "task-snapshot.tmp"
    if marker.exists() and json.loads(marker.read_text(encoding="utf-8")).get("position") == position:
        restore_task_state(seq_dir)
        return
    if tmp.exists():
        shutil.rmtree(tmp)
    for name, live in _state_dirs(seq_dir):
        if live.exists():
            shutil.copytree(live, tmp / name, symlinks=True)
    if snap.exists():
        shutil.rmtree(snap)
    tmp.mkdir(exist_ok=True)
    tmp.replace(snap)
    write_atomic(marker, json.dumps({"position": position}) + "\n")


def end_task(seq_dir: Path) -> None:
    """Remove the in-progress marker once the task's row is written."""
    (seq_dir / "in-progress.json").unlink(missing_ok=True)


def with_attempts(row: dict, attempts: int, failed_usd: float) -> dict:
    """Row plus its attempt count and, when priced, the cost of earlier failed attempts."""
    cost = row["cost_usd"] if row["cost_usd"] is None else {**row["cost_usd"], "failed_attempts": failed_usd}
    return {**row, "cost_usd": cost, "attempts": attempts}
