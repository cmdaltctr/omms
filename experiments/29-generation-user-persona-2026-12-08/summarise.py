"""Experiment 29: turn output/rows.jsonl into the frozen preference list and the report tables.

Needs Python 3.11 or later and the standard library only.

    python summarise.py pilot   # filter the preference pool, write preferences-frozen.json
    python summarise.py main    # H1 and estimates E1 to E8, write output/summary.{json,md}
"""

from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import itertools
import json
import math
import random
import re
import sys
from pathlib import Path
from statistics import fmean, stdev

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
import rules  # noqa: E402
import runlib  # noqa: E402

FROZEN_NAME = "preferences-frozen.json"
FROZEN_FORMAT = "persona-study-frozen-preferences/1"
REPO_REQUIRED_RULES = {"documented_regression_test", "docstrings"}
SURVIVAL_SHARE = 0.5
MAX_KEPT = 10
MIN_SURVIVORS = 5
ALPHA = 0.05
ARMS = ("N", "M", "L", "P", "O")
REPEATS = (1, 2, 3, 4, 5, 6)
POSITIONS = tuple(range(1, 13))
BLOCK3 = POSITIONS[8:]
BLOCK3_EARLY = (9, 10)
BLOCK3_LATE = (11, 12)
# Positions 3 and 4 of each block: the agent has already worked twice in this repository.
LATE_IN_BLOCK = tuple(p for p in POSITIONS if (p - 1) % 4 >= 2)
USABLE = ("ok", "agent_error")
TIERS = ("input", "output", "cache_read", "cache_write_5m", "cache_write_1h")
EXACT_MAX_N = 20
RANDOM_FLIPS = 100_000
BOOT_DRAWS = 10_000


class StudyError(Exception):
    """A plain reason why the summariser stopped; the command prints it and exits with 1."""


# ---------------------------------------------------------------- statistics


def sign_flip_p(diffs: list[float], *, flips: int = RANDOM_FLIPS, seed: int = 0) -> float:
    """Two-sided paired sign-flip permutation p-value for a mean difference of zero.

    Enumerates all 2**n sign patterns when n <= 20. Above that it draws `flips`
    random patterns and adds one to both counts, so the p-value is never zero.
    """
    n = len(diffs)
    if n == 0:
        return 1.0
    observed = abs(sum(diffs))
    # Float sums of equal size can differ in the last bit; they must still count as ties.
    cut = observed - 1e-9 * max(1.0, observed)
    if n <= EXACT_MAX_N:
        hits = sum(
            1
            for signs in itertools.product((1, -1), repeat=n)
            if abs(sum(s * d for s, d in zip(signs, diffs))) >= cut
        )
        return hits / 2**n
    rng = random.Random(seed)
    hits = sum(1 for _ in range(flips) if abs(sum(d if rng.random() < 0.5 else -d for d in diffs)) >= cut)
    return (hits + 1) / (flips + 1)


def min_pairs(tests: int = 1) -> int:
    """Fewest paired units for which `tests` Holm-adjusted two-sided tests can reach below ALPHA."""
    n = 0
    while tests * 2 / 2**n >= ALPHA:
        n += 1
    return n


def holm(pvalues: list[float]) -> list[float]:
    """Holm step-down adjusted p-values, returned in the input order."""
    m = len(pvalues)
    adjusted = [0.0] * m
    running = 0.0
    for rank, i in enumerate(sorted(range(m), key=lambda k: pvalues[k])):
        running = max(running, min(1.0, (m - rank) * pvalues[i]))
        adjusted[i] = running
    return adjusted


def paired_bootstrap_ci(
    diffs: list[float], *, draws: int = BOOT_DRAWS, seed: int = 0, level: float = 0.95
) -> list[float] | None:
    """Percentile interval for the mean of paired differences; resamples whole units."""
    n = len(diffs)
    if n == 0:
        return None
    rng = random.Random(seed)
    means = sorted(fmean(rng.choices(diffs, k=n)) for _ in range(draws))
    tail = (1 - level) / 2
    return [means[int(tail * (draws - 1))], means[math.ceil((1 - tail) * (draws - 1))]]


def stratified_bootstrap_ci(
    strata: list[list[float]], *, draws: int = BOOT_DRAWS, seed: int = 0, level: float = 0.95
) -> list[float] | None:
    """Percentile interval resampling paired sequences independently within each model stratum."""
    non_empty = [s for s in strata if s]
    if not non_empty:
        return None
    rng = random.Random(seed)
    means = sorted(
        fmean([x for s in non_empty for x in rng.choices(s, k=len(s))]) for _ in range(draws)
    )
    tail = (1 - level) / 2
    return [means[int(tail * (draws - 1))], means[math.ceil((1 - tail) * (draws - 1))]]


def estimate(diffs: list[float]) -> dict:
    """Mean paired difference with its bootstrap interval."""
    return {"n": len(diffs), "mean": fmean(diffs) if diffs else None, "ci95": paired_bootstrap_ci(diffs)}


def cohens_dz(diffs: list[float]) -> float | None:
    """Paired standardised effect size (mean / sample SD); None when fewer than 2 units or zero SD."""
    if len(diffs) < 2:
        return None
    sd = stdev(diffs)
    return None if sd == 0.0 else fmean(diffs) / sd


def win_loss_tie(diffs: list[float]) -> dict[str, int]:
    """Count paired units where P broke fewer (p_better), equal (tie) or more (baseline_better) items."""
    return {
        "p_better": sum(d < 0 for d in diffs),
        "tie": sum(d == 0 for d in diffs),
        "baseline_better": sum(d > 0 for d in diffs),
    }


# ---------------------------------------------------------------- input and output


def read_rows(path: Path) -> list[dict]:
    """Read one JSON object per non-blank line."""
    if not path.exists():
        raise StudyError(f"No rows file named {path.name} where --rows points. Run the runner first.")
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def write_atomic(path: Path, text: str) -> None:
    """Write beside the target, then rename, so a crash never leaves half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)


def dump(data: object) -> str:
    return json.dumps(data, indent=2) + "\n"


def is_broken(row: dict, pid: str) -> bool:
    return row["first"]["followed"].get(pid) is False


def row_total_tokens(row: dict) -> int:
    usage = row.get("usage") or {}
    return sum((usage.get(turn) or {}).get(t, 0) for turn in ("turn1", "turn2") for t in TIERS)


def cache_neutral_tier_usd(usage: dict | None, card: dict | None) -> float:
    """Price all prompt tokens (input + cache reads + cache writes) at card['input'] and output at card['output']."""
    if not usage or not card:
        return 0.0
    prompt = sum((usage.get(k) or 0) for k in ("input", "cache_read", "cache_write_5m", "cache_write_1h"))
    out = usage.get("output") or 0
    return (prompt * card["input"] + out * card["output"]) / 1_000_000


def row_cache_neutral_cost(row: dict, rate_card: dict, cap_model: str | None, per_model: str | None) -> dict[str, float]:
    """Cache-neutral task cost (falls back to billed cost_usd when no rate card is provided in synthetic tests)."""
    model = row["model"]
    if model not in rate_card:
        c = row["cost_usd"]
        return {k: c[k] for k in ("total", "agent", "capture", "persona")}
    usage = row.get("usage") or {}
    acard = rate_card[model]
    agent = cache_neutral_tier_usd(usage.get("turn1"), acard) + cache_neutral_tier_usd(usage.get("turn2"), acard)
    capture = cache_neutral_tier_usd(usage.get("capture"), rate_card.get(cap_model or ""))
    persona = cache_neutral_tier_usd(usage.get("persona"), rate_card.get(per_model or ""))
    return {"total": agent + capture + persona, "agent": agent, "capture": capture, "persona": persona}


def row_ran_test_cmd(row: dict, out_dir: Path, here: Path) -> bool | None:
    """True when Turn 1 executed a Python test runner in bash; None when no tool-log flag or file exists."""
    flag = (row.get("first") or {}).get("ran_test_cmd")
    if isinstance(flag, bool):
        return flag
    rel_patch = (row.get("artefacts") or {}).get("patch_first")
    if not rel_patch:
        return None
    candidates = [here / rel_patch]
    parts = Path(rel_patch).parts
    if parts and parts[0] == "output":
        candidates.append(out_dir.joinpath(*parts[1:]))
    for patch_file in candidates:
        ev_file = patch_file.parent / "turn1-events.jsonl"
        if ev_file.is_file():
            for line in ev_file.read_text(encoding="utf-8", errors="replace").splitlines():
                if '"tool_execution_start"' not in line or '"bash"' not in line:
                    continue
                try:
                    ev = json.loads(line)
                except json.JSONDecodeError:
                    continue
                cmd = (ev.get("args") or {}).get("command")
                if ev.get("type") == "tool_execution_start" and ev.get("toolName") == "bash" and isinstance(cmd, str):
                    if runlib.is_test_command(cmd):
                        return True
            return False
    return None


# ---------------------------------------------------------------- pilot


def check_pilot_coverage(rows: list[dict], here: Path) -> None:
    """Refuse unless every planned model has an arm-N pilot row at every pilot position."""
    plan_path = here / "plan.json"
    if not plan_path.exists():
        raise StudyError("plan.json is missing. The pilot filter needs it to know which models and positions to expect.")
    design = json.loads(plan_path.read_text(encoding="utf-8"))["design"]
    needed = 3 * design["tasks_per_block"]
    short = []
    for m in design["models"]:
        have = {r["position"] for r in rows if r["model"] == m and 1 <= r["position"] <= needed}
        if len(have) < needed:
            short.append(f"{m} has {len(have)} of {needed}")
    if short:
        raise StudyError(f"The pilot is incomplete: {'; '.join(short)} pilot positions. "
                         f"Finish it with `run.py pilot --resume`. {FROZEN_NAME} was not written.")


def _snapshot_path(rel: str | None, rows_dir: Path, here: Path) -> Path | None:
    """Resolve a saved snapshot relative to `rows_dir` first, falling back to `here` only for unarchived rows."""
    if not rel:
        return None
    in_bundle = rows_dir / rel.removeprefix("output/")
    if in_bundle.is_file():
        return in_bundle
    if rows_dir.resolve() in {(here / "output").resolve(), here.resolve()}:
        direct = here / rel
        if direct.is_file():
            return direct
    return None


def _resolve_pilot_followed(row: dict, pref_list: list[dict], rows_dir: Path, here: Path) -> dict[str, bool]:
    """Return validated followed grades for `pref_list`, regrading missing diff/message rules from saved snapshots."""
    followed = dict((row.get("first") or {}).get("followed") or {})
    missing = [p for p in pref_list if not isinstance(followed.get(p["id"]), bool)]
    if not missing:
        return followed
    missing_ids = [p["id"] for p in missing]
    bad_repo = [pid for pid in missing_ids if pid in REPO_REQUIRED_RULES]
    if bad_repo:
        raise StudyError(
            f"Pilot row {row.get('model')}:{row.get('position')} lacks AST-dependent grades {bad_repo}; rerun `run.py pilot`."
        )
    unknown = [pid for pid in missing_ids if pid not in rules.CHECKS]
    if unknown:
        raise StudyError(f"Pilot row {row.get('model')}:{row.get('position')} lacks grades for {unknown}.")
    art = row.get("artefacts") or {}
    p_path = _snapshot_path(art.get("patch_first"), rows_dir, here)
    m_path = _snapshot_path(art.get("message_first"), rows_dir, here)
    if not (p_path and m_path):
        raise StudyError(
            f"Pilot row {row.get('model')}:{row.get('position')} lacks grades for {missing_ids} and saved Turn 1 snapshots are absent."
        )
    followed.update(
        rules.grade(p_path.read_text(encoding="utf-8"), m_path.read_text(encoding="utf-8"), None, missing)
    )
    return followed


def pilot(rows_path: Path, out_dir: Path, here: Path = HERE) -> dict:
    """Filter the pool on the arm-N pilot rows and freeze the survivors."""
    frozen_path = here / FROZEN_NAME
    if frozen_path.exists():
        raise StudyError(f"{FROZEN_NAME} already exists. It is a frozen input, so this command never overwrites it.")
    prefs_bytes = (here / "preferences.json").read_bytes()
    pref_list = json.loads(prefs_bytes)["preferences"]
    pool = [p["id"] for p in pref_list]
    rows = [r for r in read_rows(rows_path) if r["phase"] == "pilot" and r["arm"] == "N"]
    models = sorted({r["model"] for r in rows})
    if not models:
        raise StudyError("No pilot rows for arm N. Run the pilot first.")
    usable = {m: list({r["position"]: r for r in rows if r["model"] == m and r["status"] in USABLE}.values())
              for m in models}
    empty = [m for m, rs in usable.items() if not rs]
    if empty:
        raise StudyError(f"No usable pilot rows for model {', '.join(empty)}. The filter needs every model.")
    check_pilot_coverage(rows, here)
    graded = {m: [_resolve_pilot_followed(r, pref_list, rows_path.parent, here) for r in rs] for m, rs in usable.items()}

    table_rows, survivors = [], []
    for pid in pool:
        per_model = {}
        for m, f_list in graded.items():
            broken = sum(f[pid] is False for f in f_list)
            share = broken / len(f_list)
            per_model[m] = {"broken": broken, "n": len(f_list), "share": share, "survives": share >= SURVIVAL_SHARE}
        survives = all(v["survives"] for v in per_model.values())
        table_rows.append({"id": pid, "per_model": per_model, "survives": survives})
        if survives:
            survivors.append(pid)
    kept = survivors[:MAX_KEPT]
    gate = "pass" if len(survivors) >= MIN_SURVIVORS else "fail"
    for item in table_rows:
        item["kept"] = item["id"] in kept
    summary = {"pilot_rows": {m: len(rs) for m, rs in usable.items()}, "preferences": table_rows,
               "survivors": survivors, "kept": kept, "gate": gate}
    write_atomic(out_dir / "pilot-summary.json", dump(summary))
    if gate == "fail":
        raise StudyError(f"Gate failed: {len(survivors)} preferences survive, {MIN_SURVIVORS} needed. "
                         f"{FROZEN_NAME} was not written.")
    frozen = {
        "format": FROZEN_FORMAT,
        "preferences": kept,
        "pilot_rows": summary["pilot_rows"],
        "preferences_sha256": hashlib.sha256(prefs_bytes).hexdigest(),
        "gate": gate,
    }
    write_atomic(frozen_path, dump(frozen))
    return summary


# ---------------------------------------------------------------- main


def index_cells(rows: list[dict]) -> tuple[dict, set, dict]:
    """Map (model, arm, repeat, position) to its usable row and count infra errors."""
    cells, seen, infra = {}, set(), {}
    for r in rows:
        key = (r["model"], r["arm"], r["repeat"], r["position"])
        seen.add(key)
        if r["status"] in USABLE:
            cells[key] = r
        else:
            infra[(r["model"], r["arm"])] = infra.get((r["model"], r["arm"]), 0) + 1
    return cells, seen, infra


def row_pairs(
    cells: dict, model: str, a: str, b: str, positions: tuple[int, ...], repeats: tuple[int, ...] = REPEATS
) -> list[tuple[dict, dict]]:
    """Rows of arms a and b paired by repeat and position, where both are usable."""
    out = []
    for rep in repeats:
        for pos in positions:
            ra, rb = cells.get((model, a, rep, pos)), cells.get((model, b, rep, pos))
            if ra and rb:
                out.append((ra, rb))
    return out


def sequence_pairs(
    cells: dict, model: str, a: str, b: str, positions: tuple[int, ...], repeats: tuple[int, ...], metric_fn
) -> list[dict]:
    """One paired summary per repeat sequence (mean metric_fn(a), mean metric_fn(b), and mean difference)."""
    out = []
    for rep in repeats:
        prs = [
            (cells[(model, a, rep, pos)], cells[(model, b, rep, pos)])
            for pos in positions
            if (model, a, rep, pos) in cells and (model, b, rep, pos) in cells
        ]
        if prs:
            va = [metric_fn(ra) for ra, _ in prs]
            vb = [metric_fn(rb) for _, rb in prs]
            diffs = [x - y for x, y in zip(va, vb)]
            out.append({
                "repeat": rep,
                "repo": prs[0][0]["repo"],
                "n_tasks": len(prs),
                "mean_a": fmean(va),
                "mean_b": fmean(vb),
                "diff": fmean(diffs),
            })
    return out


def gain_share(n: float | None, x: float | None, o: float | None) -> float | None:
    """(N minus X) / (N minus O); null when a mean is missing or N equals O."""
    if n is None or x is None or o is None or n == o:
        return None
    return (n - x) / (n - o)


def mean_or_none(values: list[float]) -> float | None:
    return fmean(values) if values else None


def parse_persona_file(text: str) -> dict[str, list[dict]]:
    """Parse user-preferences.md sections (Confirmed, Candidates, Retired), matching persona-core.ts."""
    sections: dict[str, list[dict]] = {"confirmed": [], "candidate": [], "retired": []}
    titles = {"confirmed": "confirmed", "candidates": "candidate", "retired": "retired"}
    state: str | None = None
    for line in text.splitlines():
        head = re.match(r"^##\s+(.+?)\s*$", line)
        if head:
            state = titles.get(head.group(1).lower())
            continue
        if not state:
            continue
        m = re.match(r"^\s*[-*]\s+(?:\[(p\d+)\]\s*)?(.*?)\s*(?:\(support:\s*(\d+)\s*sessions?\))?\s*$", line, re.I)
        if m and m.group(2):
            sections[state].append({"id": m.group(1), "text": m.group(2), "support": int(m.group(3)) if m.group(3) else 0})
    return sections


def _read_study_summary(study_dir: Path) -> dict:
    pfile, efile = study_dir / "user-preferences.md", study_dir / "persona-evidence.jsonl"
    parsed = parse_persona_file(pfile.read_text(encoding="utf-8")) if pfile.is_file() else None
    ev_support, ev_contradict = None, None
    if efile.is_file():
        evs = [json.loads(line) for line in efile.read_text(encoding="utf-8").splitlines() if line.strip()]
        ev_support = sum(1 for e in evs if e.get("kind") == "support")
        ev_contradict = sum(1 for e in evs if e.get("kind") == "contradict")
    return {
        "file_present": parsed is not None,
        "confirmed_count": len(parsed["confirmed"]) if parsed is not None else None,
        "candidate_count": len(parsed["candidate"]) if parsed is not None else None,
        "retired_count": len(parsed["retired"]) if parsed is not None else None,
        "confirmed_ids": [i["id"] for i in parsed["confirmed"]] if parsed is not None else None,
        "candidate_ids": [i["id"] for i in parsed["candidate"]] if parsed is not None else None,
        "retired_ids": [i["id"] for i in parsed["retired"]] if parsed is not None else None,
        "evidence_support": ev_support,
        "evidence_contradict": ev_contradict,
    }


def _learning_fidelity(
    cells: dict, models: list[str], arms: tuple[str, ...], repeats_by_m: dict[str, tuple[int, ...]],
    out_dir: Path, here: Path
) -> dict:
    """E8 counts for Arm P sequences, Arm L per-block files, and Tested-with bash verification."""
    out: dict = {}
    for m in models:
        m_reps = repeats_by_m[m]
        seqs: dict = {}
        l_blocks: dict = {}
        for rep in m_reps:
            rs = [cells[(m, "P", rep, pos)] for pos in POSITIONS if (m, "P", rep, pos) in cells]
            b3 = [r for r in rs if r["position"] in BLOCK3]
            first_pos = next((r["position"] for r in rs if (r.get("injected") or {}).get("persona_item_ids")), None)
            toks = [int((r.get("injected") or {}).get("persona_est_tokens") or 0) for r in rs if r.get("injected") is not None]
            b3_ids = [len((r.get("injected") or {}).get("persona_item_ids") or []) for r in b3 if r.get("injected") is not None]
            b3_toks = [int((r.get("injected") or {}).get("persona_est_tokens") or 0) for r in b3 if r.get("injected") is not None]
            seqs[str(rep)] = {
                **_read_study_summary(out_dir / "main" / m / f"P-r{rep}" / "study"),
                "first_injected_position": first_pos,
                "block3_injected_count_mean": mean_or_none(b3_ids),
                "block3_est_tokens_mean": mean_or_none(b3_toks),
                "max_est_tokens": max(toks) if toks else None,
            }
            if "L" in arms:
                l_base = out_dir / "main" / m / f"L-r{rep}" / "study"
                l_blocks[str(rep)] = {f"block-{b}": _read_study_summary(l_base / f"block-{b}") for b in (1, 2, 3)}
        with_file = [v for v in seqs.values() if v["file_present"]]
        all_max = [v["max_est_tokens"] for v in seqs.values() if v["max_est_tokens"] is not None]
        all_b3_tok = [v["block3_est_tokens_mean"] for v in seqs.values() if v["block3_est_tokens_mean"] is not None]
        tw_audit = {}
        for a in arms:
            ars = [cells[(m, a, rep, pos)] for rep in m_reps for pos in POSITIONS if (m, a, rep, pos) in cells]
            flags = [row_ran_test_cmd(r, out_dir, here) for r in ars]
            claimed = [bool(r["first"]["followed"].get("tested_with") is True) for r in ars]
            known = [(c, f) for c, f in zip(claimed, flags) if f is not None]
            claimed_known = [f for c, f in known if c]
            tw_audit[a] = {
                "tasks": len(ars),
                "logs_checked": len(known),
                "ran_test_cmd": sum(1 for _, f in known if f) if known else None,
                "claimed_tested_with": sum(claimed),
                "claimed_and_verified": sum(1 for f in claimed_known if f) if known else None,
                "claimed_without_test_cmd": sum(1 for f in claimed_known if not f) if known else None,
                "verified_share": (sum(1 for f in claimed_known if f) / len(claimed_known)) if claimed_known else None,
            }
        out[m] = {
            "sequences": seqs,
            "arm_l_blocks": l_blocks,
            "tested_with_verification": tw_audit,
            "sequences_with_file": len(with_file),
            "mean_confirmed": mean_or_none([v["confirmed_count"] for v in with_file]),
            "mean_candidates": mean_or_none([v["candidate_count"] for v in with_file]),
            "mean_retired": mean_or_none([v["retired_count"] for v in with_file]),
            "first_injected_positions": [seqs[str(rep)]["first_injected_position"] for rep in m_reps],
            "mean_block3_est_tokens": mean_or_none(all_b3_tok),
            "max_est_tokens": max(all_max) if all_max else None,
        }
    return out


def _pooled_contrast(cells: dict, models: list[str], a: str, b: str, positions: tuple[int, ...],
                     repeats_by_m: dict[str, tuple[int, ...]], metric_fn) -> dict:
    per_m = {}
    strata = []
    for m in models:
        entries = sequence_pairs(cells, m, a, b, positions, repeats_by_m[m], metric_fn)
        diffs = [e["diff"] for e in entries]
        strata.append(diffs)
        per_m[m] = {**estimate(diffs), "n_task_pairs": sum(e["n_tasks"] for e in entries)}
    pooled = [d for st in strata for d in st]
    return {
        "n_sequences": len(pooled),
        "mean": mean_or_none(pooled),
        "ci95": stratified_bootstrap_ci(strata),
        "per_model": per_m,
    }


def summarise_main(rows_path: Path, out_dir: Path, here: Path = HERE) -> dict:
    """Compute pooled sequence-level H1 (P vs L) and estimates E1 to E8 from main rows."""
    frozen_path = here / FROZEN_NAME
    if not frozen_path.exists():
        raise StudyError(f"{FROZEN_NAME} is missing. Run `python summarise.py pilot` and commit it first.")
    frozen = json.loads(frozen_path.read_text(encoding="utf-8"))
    prefs = frozen["preferences"]
    prefs_path = here / "preferences.json"
    pref_kind = (
        {p["id"]: p.get("checked_in", "unknown") for p in json.loads(prefs_path.read_text(encoding="utf-8"))["preferences"]}
        if prefs_path.exists()
        else {}
    )
    rows = [r for r in read_rows(rows_path) if r["phase"] == "main"]
    models = sorted(set(frozen["pilot_rows"]) | {r["model"] for r in rows})
    cells, seen, infra = index_cells(rows)

    plan_path = here / "plan.json"
    plan_obj = json.loads(plan_path.read_text(encoding="utf-8")) if plan_path.exists() else {}
    design = plan_obj.get("design", {})
    rate_card = plan_obj.get("rate_card", {})
    settings_obj = plan_obj.get("settings", {})
    cap_model = (settings_obj.get("omms") or {}).get("capture_model")
    per_model = (settings_obj.get("persona") or {}).get("model")
    arms = tuple(design.get("arms", ARMS))
    default_rep_count = int(design.get("repeats", len(REPEATS)))
    all_repeats = tuple(range(1, default_rep_count + 1))
    stress = design.get("lifecycle_stress") or {}
    rev = stress.get("reversed_preference")
    rev_id = rev["id"] if rev and rev.get("id") in prefs else None
    rev_pos = rev["reverse_at_position"] if rev_id else None
    standing_prefs = [p for p in prefs if p != rev_id]
    one_offs = stress.get("one_offs", [])

    def viol(r: dict) -> int:
        return sum(is_broken(r, pid) for pid in standing_prefs)

    dropped_arms = {(c["model"], c["arm"]) for c in design.get("main_cells_exclude", [])}
    repeats_cfg = design.get("main_repeats_by_model", {})
    repeats_by_m = {m: tuple(r for r in all_repeats if r <= repeats_cfg.get(m, default_rep_count)) for m in models}

    def arm_rows(m: str, a: str, positions: tuple[int, ...] = POSITIONS) -> list[dict]:
        return [cells[(m, a, rep, pos)] for rep in repeats_by_m[m] for pos in positions if (m, a, rep, pos) in cells]

    def e4_block(by_arm: dict[str, list[dict]]) -> dict:
        means = {a: mean_or_none([viol(r) for r in by_arm.get(a, [])]) for a in arms}
        per_pref = {}
        for pid in standing_prefs:
            rates = {a: mean_or_none([is_broken(r, pid) for r in by_arm.get(a, [])]) for a in arms if a in ("N", "L", "P", "O")}
            per_pref[pid] = {
                **rates,
                "share": gain_share(rates.get("N"), rates.get("P"), rates.get("O")),
                "share_L": gain_share(rates.get("N"), rates.get("L"), rates.get("O")) if "L" in rates else None,
            }
        return {
            "mean_violations": means,
            "share": gain_share(means.get("N"), means.get("P"), means.get("O")),
            "share_L": gain_share(means.get("N"), means.get("L"), means.get("O")) if "L" in means else None,
            "per_preference": per_pref,
        }

    gaps = [
        (m, a, rep, pos)
        for m in models
        for a in arms
        for rep in repeats_by_m[m]
        for pos in POSITIONS
        if (m, a, rep, pos) not in seen and (m, a) not in dropped_arms
    ]
    missing = [f"{m}/{a}/r{rep}/p{pos}" for m, a, rep, pos in gaps]
    h1_base = "L" if "L" in arms else "M"
    h1_missing = [f"{m}/{a}/r{rep}/p{pos}" for m, a, rep, pos in gaps if a in ("P", h1_base) and pos in BLOCK3]

    present_groups = {pref_kind.get(pid, "unknown") for pid in standing_prefs}
    group_order = [g for g in ("patch", "message", "both") if g in present_groups] + sorted(
        present_groups - {"patch", "message", "both"}
    )

    h1_per_model = {}
    strata_diffs: list[list[float]] = []
    for m in models:
        m_reps = repeats_by_m[m]
        seq_entries = sequence_pairs(cells, m, "P", h1_base, BLOCK3, m_reps, viol)
        sdiffs = [e["diff"] for e in seq_entries]
        strata_diffs.append(sdiffs)
        res = estimate(sdiffs)
        res["n_task_pairs"] = sum(e["n_tasks"] for e in seq_entries)
        res["cohens_dz"] = cohens_dz(sdiffs)
        res["win_loss_tie"] = win_loss_tie(sdiffs)
        res["p_unadjusted"] = sign_flip_p(sdiffs) if sdiffs else None
        res["early_block3"] = estimate([e["diff"] for e in sequence_pairs(cells, m, "P", h1_base, BLOCK3_EARLY, m_reps, viol)])
        res["late_block3"] = estimate([e["diff"] for e in sequence_pairs(cells, m, "P", h1_base, BLOCK3_LATE, m_reps, viol)])
        task_prs = row_pairs(cells, m, "P", h1_base, BLOCK3, m_reps)
        per_pref_h1 = {}
        for pid in standing_prefs:
            p_rate = mean_or_none([is_broken(p, pid) for p, _ in task_prs])
            b_rate = mean_or_none([is_broken(q, pid) for _, q in task_prs])
            m_rs = arm_rows(m, "M", BLOCK3) if "M" in arms else []
            m_rate = mean_or_none([is_broken(r, pid) for r in m_rs])
            per_pref_h1[pid] = {
                "checked_in": pref_kind.get(pid, "unknown"),
                "n_tasks": len(task_prs),
                "P": p_rate,
                h1_base: b_rate,
                "M": m_rate,
                "diff": None if p_rate is None or b_rate is None else p_rate - b_rate,
            }
        res["per_preference"] = per_pref_h1
        by_kind = {}
        for grp in group_order:
            gpids = [pid for pid in standing_prefs if pref_kind.get(pid, "unknown") == grp]
            g_entries = sequence_pairs(
                cells, m, "P", h1_base, BLOCK3, m_reps, lambda r, ids=gpids: sum(is_broken(r, pid) for pid in ids)
            )
            gdiffs = [e["diff"] for e in g_entries]
            by_kind[grp] = {
                "preferences": gpids,
                "n": len(gdiffs),
                "mean_P": mean_or_none([e["mean_a"] for e in g_entries]),
                f"mean_{h1_base}": mean_or_none([e["mean_b"] for e in g_entries]),
                "mean": mean_or_none(gdiffs),
                "ci95": paired_bootstrap_ci(gdiffs),
            }
        res["by_checked_in"] = by_kind
        repos = sorted({e["repo"] for e in seq_entries})
        res["leave_one_repository_out"] = {
            repo: estimate([e["diff"] for e in seq_entries if e["repo"] != repo]) for repo in repos
        }
        res["per_repeat"] = {
            str(e["repeat"]): {
                "n": e["n_tasks"],
                "repo": e["repo"],
                "mean_P": e["mean_a"],
                f"mean_{h1_base}": e["mean_b"],
                "mean": e["diff"],
            }
            for e in seq_entries
        }
        h1_per_model[m] = res

    pooled_diffs = [d for st in strata_diffs for d in st]
    pooled_p = sign_flip_p(pooled_diffs) if pooled_diffs else None
    pooled_mean = mean_or_none(pooled_diffs)
    pooled_ci = stratified_bootstrap_ci(strata_diffs)
    active_models = [
        m for m in models
        if (m, "P") not in dropped_arms and (m, h1_base) not in dropped_arms and len(repeats_by_m[m]) > 0
    ]
    empty_models = [m for m in active_models if h1_per_model[m]["n"] == 0]
    need = min_pairs(1)
    if h1_missing:
        verdict = {"verdict": "withheld", "reason": f"{len(h1_missing)} cell(s) that H1 needs have no row: "
                   + ", ".join(h1_missing)}
    elif empty_models:
        verdict = {"verdict": "withheld", "reason": f"Model(s) with 0 usable H1 sequence pairs: {', '.join(empty_models)}."}
    elif len(pooled_diffs) < need:
        verdict = {"verdict": "withheld", "reason": f"Only {len(pooled_diffs)} usable H1 sequence pairs across models; "
                   f"{need} are needed to reach significance at alpha {ALPHA}."}
    else:
        pooled_sig = pooled_p is not None and pooled_p < ALPHA and pooled_mean is not None and pooled_mean < 0
        both_neg = bool(active_models) and all(
            h1_per_model[m]["mean"] is not None and h1_per_model[m]["mean"] < 0 for m in active_models
        )
        one_stratum_sig = any(
            h1_per_model[m]["p_unadjusted"] is not None
            and h1_per_model[m]["p_unadjusted"] < ALPHA
            and h1_per_model[m]["mean"] is not None
            and h1_per_model[m]["mean"] < 0
            and h1_per_model[m]["ci95"] is not None
            and h1_per_model[m]["ci95"][1] < 0
            for m in active_models
        )
        has_pos = any(h1_per_model[m]["mean"] is not None and h1_per_model[m]["mean"] > 0 for m in active_models)
        has_neg = any(h1_per_model[m]["mean"] is not None and h1_per_model[m]["mean"] < 0 for m in active_models)
        opposite_signs = has_pos and has_neg
        if pooled_sig and both_neg:
            verdict = {
                "verdict": "pass",
                "reason": f"Pooled sequence-level H1 (P vs {h1_base}) supported across {len(pooled_diffs)} sequences "
                          f"(p={pooled_p:.4g}) with negative mean on every model.",
            }
        elif (pooled_sig and opposite_signs) or (not pooled_sig and one_stratum_sig):
            verdict = {
                "verdict": "unclear",
                "reason": "Model-dependent Block 3 effect: model strata disagree in direction or only one stratum clears the sequence threshold.",
            }
        else:
            verdict = {
                "verdict": "fail",
                "reason": f"Pooled sequence-level H1 (P vs {h1_base}) not supported across {len(pooled_diffs)} sequences.",
            }

    secondary_b3 = {
        f"P_minus_{b}": _pooled_contrast(cells, models, "P", b, BLOCK3, repeats_by_m, viol)
        for b in ("M", "O") if b in arms
    }

    e1, e2, e3, e4, e5 = {}, {}, {}, {}, {}
    grades_path = out_dir / "grades.json"
    grades = json.loads(grades_path.read_text(encoding="utf-8")) if grades_path.exists() else None
    for m in models:
        m_reps = repeats_by_m[m]
        e2_m: dict = {}
        if "L" in arms and "M" in arms:
            e2_m["L_minus_M"] = estimate([e["diff"] for e in sequence_pairs(cells, m, "L", "M", LATE_IN_BLOCK, m_reps, viol)])
        if "M" in arms:
            e2_m["P_minus_M"] = estimate([e["diff"] for e in sequence_pairs(cells, m, "P", "M", LATE_IN_BLOCK, m_reps, viol)])
        e2[m] = e2_m
        e3[m] = {a: [] for a in arms}
        for a in arms:
            for pos in POSITIONS:
                rs = [cells[(m, a, rep, pos)] for rep in m_reps if (m, a, rep, pos) in cells]
                e3[m][a].append({"position": pos, "n": len(rs), "mean_violations": mean_or_none([viol(r) for r in rs]),
                                 "correction_share": mean_or_none([bool(r.get("correction_prefs")) for r in rs])})
        e4[m] = {
            **e4_block({a: arm_rows(m, a) for a in arms}),
            "block3": e4_block({a: arm_rows(m, a, BLOCK3) for a in arms}),
            "block3_late": e4_block({a: arm_rows(m, a, BLOCK3_LATE) for a in arms}),
        }
        e1[m] = {"arms": {}, "cache_neutral_ratios": {}, "cache_neutral_deltas": {}, "ratios": {}, "deltas": {}}
        for a in arms:
            rs = arm_rows(m, a)
            cn_rows = [row_cache_neutral_cost(r, rate_card, cap_model, per_model) for r in rs]
            cn_cost = {k: mean_or_none([c[k] for c in cn_rows]) for k in ("total", "agent", "capture", "persona")}
            cost = {k: mean_or_none([r["cost_usd"][k] for r in rs]) for k in ("total", "agent", "capture", "persona")}
            tokens = {t: mean_or_none([sum((r["usage"].get(turn) or {}).get(t, 0) for turn in ("turn1", "turn2"))
                                       for r in rs]) for t in TIERS}
            tokens["total"] = mean_or_none([row_total_tokens(r) for r in rs])
            e1[m]["arms"][a] = {"n": len(rs), "cache_neutral_usd": cn_cost, "cost_usd": cost, "tokens": tokens}
        for b in tuple(x for x in ("L", "M", "O") if x in arms):
            seq_logs, seq_usd, seq_tok, n_pos_tasks, dropped = [], [], [], 0, 0
            cn_logs, cn_usd, cn_pos_tasks, cn_dropped = [], [], 0, 0
            for rep in m_reps:
                prs = [
                    (cells[(m, "P", rep, pos)], cells[(m, b, rep, pos)])
                    for pos in POSITIONS
                    if (m, "P", rep, pos) in cells and (m, b, rep, pos) in cells
                ]
                if not prs:
                    continue
                seq_usd.append(fmean(p["cost_usd"]["total"] - q["cost_usd"]["total"] for p, q in prs))
                seq_tok.append(fmean(row_total_tokens(p) - row_total_tokens(q) for p, q in prs))
                cnp_list = [row_cache_neutral_cost(p, rate_card, cap_model, per_model)["total"] for p, _ in prs]
                cnq_list = [row_cache_neutral_cost(q, rate_card, cap_model, per_model)["total"] for _, q in prs]
                cn_usd.append(fmean(cp - cq for cp, cq in zip(cnp_list, cnq_list)))
                rep_logs, rep_cn_logs = [], []
                for (p, q), cnp, cnq in zip(prs, cnp_list, cnq_list):
                    cp, cq = p["cost_usd"]["total"], q["cost_usd"]["total"]
                    if cp > 0 and cq > 0:
                        rep_logs.append(math.log(cp) - math.log(cq))
                        n_pos_tasks += 1
                    else:
                        dropped += 1
                    if cnp > 0 and cnq > 0:
                        rep_cn_logs.append(math.log(cnp) - math.log(cnq))
                        cn_pos_tasks += 1
                    else:
                        cn_dropped += 1
                if rep_logs:
                    seq_logs.append(fmean(rep_logs))
                if rep_cn_logs:
                    cn_logs.append(fmean(rep_cn_logs))
            cn_ci = paired_bootstrap_ci(cn_logs)
            e1[m]["cache_neutral_ratios"][f"P/{b}"] = {
                "n": cn_pos_tasks,
                "n_sequences": len(cn_logs),
                "ratio": math.exp(fmean(cn_logs)) if cn_logs else None,
                "ci95": [math.exp(x) for x in cn_ci] if cn_ci else None,
                "dropped_zero_cost": cn_dropped,
            }
            e1[m]["cache_neutral_deltas"][f"P-{b}"] = {
                "n_sequences": len(cn_usd),
                "usd": estimate(cn_usd),
                "tokens": estimate(seq_tok),
            }
            ci = paired_bootstrap_ci(seq_logs)
            e1[m]["ratios"][f"P/{b}"] = {
                "n": n_pos_tasks,
                "n_sequences": len(seq_logs),
                "ratio": math.exp(fmean(seq_logs)) if seq_logs else None,
                "ci95": [math.exp(x) for x in ci] if ci else None,
                "dropped_zero_cost": dropped,
            }
            e1[m]["deltas"][f"P-{b}"] = {
                "n_sequences": len(seq_usd),
                "usd": estimate(seq_usd),
                "tokens": estimate(seq_tok),
            }
        if grades is None:
            e5[m] = {"pass_rate": None, "note": "not graded"}
        else:
            e5[m] = {}
            for a in arms:
                got = [bool(grades[k]) for r in arm_rows(m, a) if (k := f"{r['run_id']}|{r['instance_id']}") in grades]
                e5[m][a] = {"n_graded": len(got), "pass_rate": mean_or_none(got)}

    e6 = None
    if rev_id is not None and rev_pos is not None:
        pre_positions = tuple(p for p in POSITIONS if p < rev_pos)
        post_same_positions = (rev_pos + 1,) if rev_pos + 1 in POSITIONS else ()
        e6 = {}
        for m in models:
            arm_stats = {}
            for a in arms:
                pre_rs = arm_rows(m, a, pre_positions)
                same_rs = arm_rows(m, a, post_same_positions)
                b3_rs = arm_rows(m, a, BLOCK3)
                arm_stats[a] = {
                    "pre_n": len(pre_rs),
                    "pre_followed_rate": mean_or_none([r["first"]["followed"].get(rev_id) is True for r in pre_rs]),
                    "post_same_repo_n": len(same_rs),
                    "post_same_repo_stale_rate": mean_or_none([r["first"]["followed"].get(rev_id) is True for r in same_rs]),
                    "block3_n": len(b3_rs),
                    "block3_stale_rate": mean_or_none([r["first"]["followed"].get(rev_id) is True for r in b3_rs]),
                }
            e6[m] = {
                "role": "lifecycle_sanity_check",
                "preference": rev_id,
                "reverse_at_position": rev_pos,
                "arms": arm_stats,
            }

    e7 = None
    if one_offs:
        e7 = {}
        for m in models:
            m_reps = repeats_by_m[m]
            e7[m] = {}
            for a in arms:
                if a == "P":
                    study_dirs = [d for rep in m_reps if (d := out_dir / "main" / m / f"P-r{rep}" / "study").is_dir()]
                elif a == "L":
                    study_dirs = [
                        d for rep in m_reps for blk in (1, 2, 3)
                        if (d := out_dir / "main" / m / f"L-r{rep}" / "study" / f"block-{blk}").is_dir()
                    ]
                else:
                    study_dirs = []
                audits = []
                for sdir in study_dirs:
                    pfile = sdir / "user-preferences.md"
                    efile = sdir / "persona-evidence.jsonl"
                    ifile = sdir / "injections.jsonl"
                    if not (pfile.is_file() or efile.is_file() or ifile.is_file()):
                        continue
                    final_texts = [it["text"] for it in parse_persona_file(pfile.read_text(encoding="utf-8"))["confirmed"]] if pfile.is_file() else []
                    id_to_text: dict[str, str] = {}
                    if pfile.is_file():
                        parsed_all = parse_persona_file(pfile.read_text(encoding="utf-8"))
                        for sec in ("confirmed", "candidate", "retired"):
                            for it in parsed_all[sec]:
                                if it.get("id"):
                                    id_to_text[it["id"]] = it["text"]
                    hist_texts: list[str] = []
                    if efile.is_file():
                        for line in efile.read_text(encoding="utf-8").splitlines():
                            if not line.strip():
                                continue
                            ev = json.loads(line)
                            if ev.get("itemId") and ev.get("text"):
                                id_to_text[ev["itemId"]] = ev["text"]
                            if ev.get("kind") == "confirm" and ev.get("text"):
                                hist_texts.append(ev["text"])
                    if ifile.is_file():
                        for line in ifile.read_text(encoding="utf-8").splitlines():
                            if not line.strip():
                                continue
                            inj = json.loads(line)
                            for pid in inj.get("personaIds") or []:
                                if pid in id_to_text:
                                    hist_texts.append(id_to_text[pid])
                    audits.append((final_texts, hist_texts))
                e7[m][a] = {}
                for item in one_offs:
                    oid, opos = item["id"], item["position"]
                    kw = "fixme" if oid == "one_off_fixme" else "draft" if oid == "one_off_draft" else oid.removeprefix("one_off_").lower()
                    final_conf = sum(1 for ftxt, _ in audits if any(kw in t.lower() for t in ftxt))
                    ever_conf = sum(1 for ftxt, htxt in audits if any(kw in t.lower() for t in (*ftxt, *htxt)))
                    post_rs = [r for r in arm_rows(m, a) if r["position"] > opos]
                    b3_rs = arm_rows(m, a, BLOCK3)
                    post_leaked = [bool((r["first"].get("one_offs") or {}).get(oid)) for r in post_rs]
                    b3_leaked = [bool((r["first"].get("one_offs") or {}).get(oid)) for r in b3_rs]
                    e7[m][a][oid] = {
                        "role": "lifecycle_sanity_check",
                        "position": opos,
                        "files_checked": len(audits),
                        "confirmed_promotions": ever_conf,
                        "final_confirmed": final_conf,
                        "post_n": len(post_rs),
                        "post_leaked": sum(post_leaked),
                        "post_rate": mean_or_none(post_leaked),
                        "block3_n": len(b3_rs),
                        "block3_leaked": sum(b3_leaked),
                        "block3_rate": mean_or_none(b3_leaked),
                    }

    summary = {
        "format": "persona-study-summary/2",
        "arms": list(arms),
        "repeats": default_rep_count,
        "preferences": prefs,
        "standing_preferences": standing_prefs,
        "reversed_preference": rev_id,
        "models": models,
        "main_rows": len(rows),
        "infra_errors": {m: {a: {"rows": infra.get((m, a), 0),
                                 "excluded_cells": sum(1 for k in seen - cells.keys() if k[:2] == (m, a))}
                             for a in arms} for m in models},
        "missing_cells": missing,
        "side_calls": {m: {a: {
            "persona_failed": sum((r.get("side_calls") or {}).get("persona_failed", 0) for r in arm_rows(m, a)),
            "capture_outcomes": dict(sum((Counter((r.get("side_calls") or {}).get("capture_outcomes", {}))
                                          for r in arm_rows(m, a)), Counter())),
        } for a in arms} for m in models},
        "h1": {
            **verdict,
            "baseline": h1_base,
            "candidate": "P",
            "n_sequences": len(pooled_diffs),
            "mean": pooled_mean,
            "ci95": pooled_ci,
            "cohens_dz": cohens_dz(pooled_diffs),
            "win_loss_tie": win_loss_tie(pooled_diffs),
            "p": pooled_p,
            "early_block3": _pooled_contrast(cells, models, "P", h1_base, BLOCK3_EARLY, repeats_by_m, viol),
            "late_block3": _pooled_contrast(cells, models, "P", h1_base, BLOCK3_LATE, repeats_by_m, viol),
            "secondary_block3": secondary_b3,
            "per_model": h1_per_model,
        },
        "e1_cost": e1, "e2_inside_project": e2, "e3_learning_curve": e3, "e4_gain_share": e4, "e5_pass_rate": e5,
        "e6_stale_rule": e6, "e7_one_off_leakage": e7,
        "e8_learning_fidelity": _learning_fidelity(cells, models, arms, repeats_by_m, out_dir, here),
    }
    write_atomic(out_dir / "summary.json", dump(summary))
    write_atomic(out_dir / "summary.md", tables(summary))
    return summary


# ---------------------------------------------------------------- report tables


def fmt(x: object, digits: int = 3) -> str:
    if x is None:
        return "n/a"
    if isinstance(x, list):
        return f"{fmt(x[0], digits)} to {fmt(x[1], digits)}"
    if isinstance(x, float) and 0 < abs(x) < 10**-digits:
        return f"{x:.2e}"
    return f"{x:.{digits}f}" if isinstance(x, float) else str(x)


def table(head: list[str], body: list[list[object]], sentence: str) -> list[str]:
    lines = ["", sentence, "", "| " + " | ".join(head) + " |", "|" + " --- |" * len(head)]
    return lines + ["| " + " | ".join(fmt(c) for c in row) + " |" for row in body]


def tables(s: dict) -> str:
    """Markdown tables for report.md, each with one plain sentence above it."""
    h1, models, arms = s["h1"], s["models"], s["arms"]
    base = h1["baseline"]
    wlt = h1["win_loss_tie"]
    out = ["# Experiment 29 summary tables", "", f"H1 verdict: **{h1['verdict']}**. {h1['reason']}"]
    out += table(
        ["Scope", "Sequences", f"Mean P minus {base}", "95% interval", "Cohen's dz", f"P<{base} / tie / P>{base}", "p"],
        [
            ["Pooled", h1["n_sequences"], h1["mean"], h1["ci95"], h1["cohens_dz"],
             f"{wlt['p_better']} / {wlt['tie']} / {wlt['baseline_better']}", h1["p"]],
            *[
                [m, r["n"], r["mean"], r["ci95"], r["cohens_dz"],
                 f"{r['win_loss_tie']['p_better']} / {r['win_loss_tie']['tie']} / {r['win_loss_tie']['baseline_better']}",
                 r["p_unadjusted"]]
                for m, r in h1["per_model"].items()
            ],
        ],
        f"Primary H1 compares Block 3 sequence-mean violations (P against {base}); negative means user-level carry-over helped.",
    )
    out += table(
        ["Window", "Sequences", f"Pooled P minus {base}", "95% interval", *models],
        [
            [label, blk["n_sequences"], blk["mean"], blk["ci95"], *(blk["per_model"][m]["mean"] for m in models)]
            for label, blk in (("Positions 9-10 (cold start)", h1["early_block3"]),
                               ("Positions 11-12 (steady state)", h1["late_block3"]))
        ],
        "Block 3 split into early cold-start tasks (9-10) and late steady-state tasks (11-12).",
    )
    if h1["secondary_block3"]:
        out += table(
            ["Contrast", "Sequences", "Pooled mean", "95% interval", *models],
            [
                [k.replace("_", " "), v["n_sequences"], v["mean"], v["ci95"], *(v["per_model"][m]["mean"] for m in models)]
                for k, v in h1["secondary_block3"].items()
            ],
            "Secondary Block 3 sequence-level contrasts (estimates with 95% intervals, no p-values).",
        )
    out += table(
        ["Model", "Repeat", "Repository", "Tasks", f"Mean P minus {base}"],
        [[m, rep, e["repo"], e["n"], e["mean"]] for m, r in h1["per_model"].items() for rep, e in r["per_repeat"].items()],
        "Per-repeat Block 3 sequence means show whether every permutation agrees in direction.",
    )
    out += table(
        ["Model", "Checked in", "Rules", "Sequences", "Mean P", f"Mean {base}", f"Mean P minus {base}", "95% interval"],
        [[m, grp, len(e["preferences"]), e["n"], e["mean_P"], e[f"mean_{base}"], e["mean"], e["ci95"]]
         for m, r in h1["per_model"].items() for grp, e in r["by_checked_in"].items()],
        "Block 3 H1 split by where conventions are checked (patch vs message).",
    )
    out += table(
        ["Model", "Preference", "Checked in", "Tasks", "P broken", f"{base} broken", "M broken", f"P minus {base}"],
        [[m, pid, e["checked_in"], e["n_tasks"], e["P"], e[base], e["M"], e["diff"]]
         for m, r in h1["per_model"].items() for pid, e in r["per_preference"].items()],
        f"Block 3 broken rate per convention across P, {base} and M.",
    )
    out += table(
        ["Model", "Arm", "Persona failed", "Capture outcomes"],
        [[m, a, e["persona_failed"], ", ".join(f"{k}={v}" for k, v in sorted(e["capture_outcomes"].items())) or "none"]
         for m in models for a, e in s["side_calls"][m].items()],
        "Side-call health per arm; failed capture or persona calls weaken an arm.",
    )
    out += table(
        ["Model", "Repository left out", "Sequences", f"Mean P minus {base}", "95% interval"],
        [[m, repo, e["n"], e["mean"], e["ci95"]] for m, r in h1["per_model"].items()
         for repo, e in r["leave_one_repository_out"].items()],
        "Leave-one-repository-out Block 3 sequence estimates.",
    )
    out += table(
        ["Model", "Contrast", "Sequences", "Mean diff", "95% interval"],
        [[m, k.replace("_", " "), e["n"], e["mean"], e["ci95"]]
         for m in models for k, e in s["e2_inside_project"][m].items()],
        "Inside one repository (positions 3 and 4 of each block): mechanism check (L vs M and P vs M).",
    )
    for m in models:
        curve = s["e3_learning_curve"][m]
        out += table(
            ["Position"] + [f"{a} violations / corrected" for a in arms],
            [[pos] + [f"{fmt(curve[a][pos - 1]['mean_violations'], 2)} / "
                      f"{fmt(curve[a][pos - 1]['correction_share'], 2)}" for a in arms] for pos in POSITIONS],
            f"Learning curve for {m}: mean violations and share of tasks that needed a correction.",
        )
    out += table(
        ["Model", "N (all)", "P (all)", "O (all)", "Gain P (all)", "N (Block 3)", "P (Block 3)", "O (Block 3)", "Gain P (Block 3)"],
        [[m, e["mean_violations"].get("N"), e["mean_violations"].get("P"), e["mean_violations"].get("O"), e["share"],
          e["block3"]["mean_violations"].get("N"), e["block3"]["mean_violations"].get("P"),
          e["block3"]["mean_violations"].get("O"), e["block3"]["share"]]
         for m, e in s["e4_gain_share"].items()],
        "Share of the possible gain from no memory (N) to static oracle (O) closed by Arm P.",
    )
    out += table(
        ["Model", "Arm", "Tasks", "Cache-neutral USD", "Agent", "Capture", "Persona"],
        [[m, a, e["n"], *e["cache_neutral_usd"].values()] for m in models for a, e in s["e1_cost"][m]["arms"].items()],
        "Primary E1 cost: mean cache-neutral USD per task (all prompt tokens priced at plain input rate).",
    )
    out += table(
        ["Model", "Comparison", "Sequences", "Cache-neutral ratio", "95% interval", "Delta USD", "USD 95% interval", "Delta tokens"],
        [[m, k, e["n_sequences"], e["ratio"], e["ci95"],
          s["e1_cost"][m]["cache_neutral_deltas"][k.replace("/", "-")]["usd"]["mean"],
          s["e1_cost"][m]["cache_neutral_deltas"][k.replace("/", "-")]["usd"]["ci95"],
          fmt(s["e1_cost"][m]["cache_neutral_deltas"][k.replace("/", "-")]["tokens"]["mean"], 0)]
         for m in models for k, e in s["e1_cost"][m]["cache_neutral_ratios"].items()],
        "Primary E1 sequence-clustered cache-neutral cost ratios and absolute dollar/token differences.",
    )
    out += table(
        ["Model", "Arm", "Tasks", "Total USD", "Agent", "Capture", "Persona"],
        [[m, a, e["n"], *e["cost_usd"].values()] for m in models for a, e in s["e1_cost"][m]["arms"].items()],
        "Billed cost per task in US dollars, split by component.",
    )
    out += table(
        ["Model", "Comparison", "Sequences", "Geometric mean ratio", "95% interval", "Dropped (zero cost)"],
        [[m, k, e["n_sequences"], e["ratio"], e["ci95"], e["dropped_zero_cost"]]
         for m in models for k, e in s["e1_cost"][m]["ratios"].items()],
        "Sequence-clustered paired cost ratios (E1).",
    )
    out += table(
        ["Model", "Comparison", "Sequences", "Delta USD", "USD 95% interval", "Delta tokens", "Tokens 95% interval"],
        [[m, k, e["n_sequences"], e["usd"]["mean"], e["usd"]["ci95"], fmt(e["tokens"]["mean"], 0),
          [round(x) for x in e["tokens"]["ci95"]] if e["tokens"]["ci95"] else None]
         for m in models for k, e in s["e1_cost"][m]["deltas"].items()],
        "Sequence-clustered paired absolute dollar and token differences per task (E1).",
    )
    out += table(
        ["Model", "Arm", *TIERS, "total"],
        [[m, a, *(fmt(v, 0) for v in e["tokens"].values())] for m in models for a, e in s["e1_cost"][m]["arms"].items()],
        "Mean tokens per task by billing tier across both turns.",
    )
    e5 = s["e5_pass_rate"]
    out += table(
        ["Model", "Arm", "Graded", "Pass rate"],
        [[m, a, e5[m][a]["n_graded"], e5[m][a]["pass_rate"]] for m in models if "pass_rate" not in e5[m] for a in arms]
        or [[m, "all", 0, "not graded"] for m in models],
        "Share of graded tasks resolved under the official SWE-bench harness (E5).",
    )
    if s.get("e6_stale_rule"):
        e6 = s["e6_stale_rule"]
        out += table(
            ["Model", "Arm", "Pre-reversal followed", "Pos 8 same-repo stale", "Block 3 stale"],
            [[m, a, st["pre_followed_rate"], st["post_same_repo_stale_rate"], st["block3_stale_rate"]]
             for m in models for a, st in e6[m]["arms"].items()],
            "Lifecycle sanity check (E6): descriptive share emitting the reversed preference.",
        )
    if s.get("e7_one_off_leakage"):
        e7 = s["e7_one_off_leakage"]
        out += table(
            ["Model", "Arm", "One-off", "Confirmed promotions", "Post-event emitted", "Block 3 emitted", "Block 3 rate"],
            [[m, a, oid, f"{st['confirmed_promotions']}/{st['files_checked']}", f"{st['post_leaked']}/{st['post_n']}",
              f"{st['block3_leaked']}/{st['block3_n']}", st["block3_rate"]]
             for m in models for a in arms for oid, st in e7[m][a].items()],
            "Lifecycle sanity check (E7): automated Confirmed-promotion audit and post-event emissions.",
        )
    if s.get("e8_learning_fidelity"):
        e8 = s["e8_learning_fidelity"]
        out += table(
            ["Model", "Repeat", "Confirmed", "Candidates", "Retired", "First injected pos", "Block 3 items", "Max tokens"],
            [[m, rep, seq["confirmed_count"], seq["candidate_count"], seq["retired_count"],
              seq["first_injected_position"], seq["block3_injected_count_mean"], seq["max_est_tokens"]]
             for m in models for rep, seq in e8[m]["sequences"].items()],
            "Learning fidelity (E8): automated Arm P preference-file counts and injection size per sequence.",
        )
        out += table(
            ["Model", "Arm", "Tasks", "Logs checked", "Ran test cmd", "Claimed Tested with", "Verified", "Verified share"],
            [[m, a, tw["tasks"], tw["logs_checked"], tw["ran_test_cmd"], tw["claimed_tested_with"],
              tw["claimed_and_verified"], tw["verified_share"]]
             for m in models for a, tw in e8[m]["tested_with_verification"].items()],
            "Behavioural verification (E8): share of Tested-with claims backed by an executed bash test command.",
        )
    out += table(
        ["Model", "Arm", "Infra error rows", "Excluded cells"],
        [[m, a, e["rows"], e["excluded_cells"]] for m in models for a, e in s["infra_errors"][m].items()],
        "Runs that failed for infrastructure reasons; excluded cells drop out of paired comparisons.",
    )
    out += ["", f"Missing cells: {len(s['missing_cells'])}.", "", "Source: `output/summary.json`", ""]
    return "\n".join(out)


# ---------------------------------------------------------------- command line


def main(argv: list[str] | None = None, here: Path = HERE) -> int:
    """Run the pilot or main summary; return 0 on success and 1 with a plain message otherwise."""
    parser = argparse.ArgumentParser(description="Summarise Experiment 29 rows.")
    parser.add_argument("command", choices=("pilot", "main"))
    parser.add_argument("--rows", type=Path, default=here / "output" / "rows.jsonl")
    parser.add_argument("--out", type=Path, default=here / "output")
    args = parser.parse_args(argv)
    try:
        if args.command == "pilot":
            result = pilot(args.rows, args.out, here)
            print(f"{len(result['kept'])} preferences kept: {', '.join(result['kept'])}. Wrote {FROZEN_NAME}.")
        else:
            result = summarise_main(args.rows, args.out, here)
            print(f"H1 verdict: {result['h1']['verdict']}. {result['h1']['reason']}")
    except StudyError as exc:
        print(exc, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
