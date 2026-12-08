"""Experiment 29: turn output/rows.jsonl into the frozen preference list and the report tables.

Needs Python 3.11 or later and the standard library only.

    python summarise.py pilot   # filter the preference pool, write preferences-frozen.json
    python summarise.py main    # H1 and the estimates E1 to E5, write output/summary.{json,md}
"""

from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import itertools
import json
import math
import random
import sys
from pathlib import Path
from statistics import fmean

HERE = Path(__file__).resolve().parent
FROZEN_NAME = "preferences-frozen.json"
FROZEN_FORMAT = "persona-study-frozen-preferences/1"
SURVIVAL_SHARE = 0.5
MAX_KEPT = 10
MIN_SURVIVORS = 5
ALPHA = 0.05
ARMS = ("N", "M", "P", "O")
REPEATS = (1, 2, 3)
POSITIONS = tuple(range(1, 13))
BLOCK3 = POSITIONS[8:]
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


def min_pairs(models: int) -> int:
    """Fewest paired differences per model for which Holm can still give p below ALPHA.

    With k models and n pairs the smallest adjusted p is k * 2 / 2**n (all signs agree).
    """
    n = 0
    while models * 2 / 2**n >= ALPHA:
        n += 1
    return n


def holm(pvalues: list[float]) -> list[float]:
    """Holm step-down adjusted p-values, returned in the input order."""
    m = len(pvalues)
    adjusted = [0.0] * m
    running = 0.0
    for rank, i in enumerate(sorted(range(m), key=lambda k: pvalues[k])):
        # max() keeps the adjusted values in the same order as the raw ones.
        running = max(running, min(1.0, (m - rank) * pvalues[i]))
        adjusted[i] = running
    return adjusted


def paired_bootstrap_ci(
    diffs: list[float], *, draws: int = BOOT_DRAWS, seed: int = 0, level: float = 0.95
) -> list[float] | None:
    """Percentile interval for the mean of paired differences; resamples whole pairs."""
    n = len(diffs)
    if n == 0:
        return None
    rng = random.Random(seed)
    means = sorted(fmean(rng.choices(diffs, k=n)) for _ in range(draws))
    tail = (1 - level) / 2
    return [means[int(tail * (draws - 1))], means[math.ceil((1 - tail) * (draws - 1))]]


def estimate(diffs: list[float]) -> dict:
    """Mean paired difference with its bootstrap interval."""
    return {"n": len(diffs), "mean": fmean(diffs) if diffs else None, "ci95": paired_bootstrap_ci(diffs)}


# ---------------------------------------------------------------- input and output


def read_rows(path: Path) -> list[dict]:
    """Read one JSON object per non-blank line."""
    if not path.exists():
        # The file name only: messages and logs carry no home paths.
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
    # Only an explicit false counts; the rules write every pool id (design D9).
    return row["first"]["followed"].get(pid) is False


# ---------------------------------------------------------------- pilot


def check_pilot_coverage(rows: list[dict], here: Path) -> None:
    """Refuse unless every planned model has an arm-N pilot row at every pilot position.

    An infra_error row counts as covering its position, because the runner already retried it.
    """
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


def pilot(rows_path: Path, out_dir: Path, here: Path = HERE) -> dict:
    """Filter the pool on the arm-N pilot rows and freeze the survivors.

    Writes output/pilot-summary.json always, and preferences-frozen.json beside the
    module only when the gate passes. Raises StudyError on refusal or gate failure.
    """
    frozen_path = here / FROZEN_NAME
    if frozen_path.exists():
        raise StudyError(f"{FROZEN_NAME} already exists. It is a frozen input, so this command never overwrites it.")
    prefs_bytes = (here / "preferences.json").read_bytes()
    pool = [p["id"] for p in json.loads(prefs_bytes)["preferences"]]
    rows = [r for r in read_rows(rows_path) if r["phase"] == "pilot" and r["arm"] == "N"]
    models = sorted({r["model"] for r in rows})
    if not models:
        raise StudyError("No pilot rows for arm N. Run the pilot first.")
    # Keep the latest usable row per (model, position), matching index_cells() in main.
    usable = {m: list({r["position"]: r for r in rows if r["model"] == m and r["status"] in USABLE}.values())
              for m in models}
    empty = [m for m, rs in usable.items() if not rs]
    if empty:
        raise StudyError(f"No usable pilot rows for model {', '.join(empty)}. The filter needs every model.")
    check_pilot_coverage(rows, here)

    table, survivors = [], []
    for pid in pool:
        per_model = {}
        for m, rs in usable.items():
            broken = sum(is_broken(r, pid) for r in rs)
            share = broken / len(rs)
            per_model[m] = {"broken": broken, "n": len(rs), "share": share, "survives": share >= SURVIVAL_SHARE}
        survives = all(v["survives"] for v in per_model.values())
        table.append({"id": pid, "per_model": per_model, "survives": survives})
        if survives:
            survivors.append(pid)
    kept = survivors[:MAX_KEPT]
    gate = "pass" if len(survivors) >= MIN_SURVIVORS else "fail"
    for item in table:
        item["kept"] = item["id"] in kept
    summary = {"pilot_rows": {m: len(rs) for m, rs in usable.items()}, "preferences": table,
               "survivors": survivors, "kept": kept, "gate": gate}
    write_atomic(out_dir / "pilot-summary.json", dump(summary))
    if gate == "fail":
        # No frozen file on failure: the main summary then cannot run on a failed filter.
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
    """Map (model, arm, repeat, position) to its usable row and count infra errors.

    A later usable row replaces an earlier one, because the runner retries in file order.
    """
    cells, seen, infra = {}, set(), {}
    for r in rows:
        key = (r["model"], r["arm"], r["repeat"], r["position"])
        seen.add(key)
        if r["status"] in USABLE:
            cells[key] = r
        else:
            infra[(r["model"], r["arm"])] = infra.get((r["model"], r["arm"]), 0) + 1
    return cells, seen, infra


def row_pairs(cells: dict, model: str, a: str, b: str, positions: tuple[int, ...]) -> list[tuple[dict, dict]]:
    """Rows of arms a and b paired by repeat and position, where both are usable."""
    out = []
    for rep in REPEATS:
        for pos in positions:
            ra, rb = cells.get((model, a, rep, pos)), cells.get((model, b, rep, pos))
            if ra and rb:
                out.append((ra, rb))
    return out


def gain_share(n: float | None, p: float | None, o: float | None) -> float | None:
    """(N minus P) / (N minus O); null when a mean is missing or N equals O."""
    if n is None or p is None or o is None or n == o:
        return None
    return (n - p) / (n - o)


def mean_or_none(values: list[float]) -> float | None:
    return fmean(values) if values else None


def summarise_main(rows_path: Path, out_dir: Path, here: Path = HERE) -> dict:
    """Compute H1 and E1 to E5 from the main rows; write output/summary.json and summary.md."""
    frozen_path = here / FROZEN_NAME
    if not frozen_path.exists():
        raise StudyError(f"{FROZEN_NAME} is missing. Run `python summarise.py pilot` and commit it first.")
    frozen = json.loads(frozen_path.read_text(encoding="utf-8"))
    prefs = frozen["preferences"]
    rows = [r for r in read_rows(rows_path) if r["phase"] == "main"]
    # Models come from the pilot too, so a model with no main rows still shows as missing.
    models = sorted(set(frozen["pilot_rows"]) | {r["model"] for r in rows})
    cells, seen, infra = index_cells(rows)

    def viol(r: dict) -> int:
        return sum(is_broken(r, pid) for pid in prefs)

    def arm_rows(m: str, a: str) -> list[dict]:
        return [cells[(m, a, rep, pos)] for rep in REPEATS for pos in POSITIONS if (m, a, rep, pos) in cells]

    # The budget fallback is a plan amendment (the keys run.py reads); cells it drops are not missing.
    plan_path = here / "plan.json"
    design = json.loads(plan_path.read_text(encoding="utf-8"))["design"] if plan_path.exists() else {}
    dropped_arms = {(c["model"], c["arm"]) for c in design.get("main_cells_exclude", [])}
    repeats = design.get("main_repeats_by_model", {})
    gaps = [(m, a, rep, pos) for m in models for a in ARMS for rep in REPEATS for pos in POSITIONS
            if (m, a, rep, pos) not in seen and (m, a) not in dropped_arms and rep <= repeats.get(m, len(REPEATS))]
    missing = [f"{m}/{a}/r{rep}/p{pos}" for m, a, rep, pos in gaps]
    h1_missing = [f"{m}/{a}/r{rep}/p{pos}" for m, a, rep, pos in gaps if a in ("P", "M") and pos in BLOCK3]

    # H1: block 3, P minus M, paired by repeat and position.
    h1 = {}
    for m in models:
        prs = row_pairs(cells, m, "P", "M", BLOCK3)
        diffs = [viol(p) - viol(q) for p, q in prs]
        res = estimate(diffs)
        res["p"] = sign_flip_p(diffs) if diffs else None
        repos = sorted({p["repo"] for p, _ in prs})
        res["leave_one_repository_out"] = {
            repo: estimate([d for (p, _), d in zip(prs, diffs) if p["repo"] != repo]) for repo in repos
        }
        res["per_repeat"] = {
            str(rep): {"n": len(rd), "repo": next(p["repo"] for p, _ in prs if p["repeat"] == rep), "mean": fmean(rd)}
            for rep in REPEATS if (rd := [d for (p, _), d in zip(prs, diffs) if p["repeat"] == rep])
        }
        res["p_holm"], res["supported"] = None, False
        h1[m] = res
    for m, adj in zip(models, holm([1.0 if h1[m]["p"] is None else h1[m]["p"] for m in models])):
        if h1[m]["p"] is not None:
            h1[m]["p_holm"] = adj
            h1[m]["supported"] = adj < ALPHA and h1[m]["mean"] < 0
    n_supported = sum(h1[m]["supported"] for m in models)
    need = min_pairs(len(models))
    thin = [f"{m} has {h1[m]['n']} H1 pairs" for m in models if h1[m]["n"] < need]
    if h1_missing:
        verdict = {"verdict": "withheld", "reason": f"{len(h1_missing)} cell(s) that H1 needs have no row: "
                   + ", ".join(h1_missing)}
    elif thin:
        verdict = {"verdict": "withheld", "reason": f"{'; '.join(thin)}, and {need} are needed for the test to be "
                   f"able to reach significance with {len(models)} models."}
    else:
        word = "pass" if n_supported == len(models) else "fail" if n_supported == 0 else "unclear"
        verdict = {"verdict": word, "reason": f"H1 supported on {n_supported} of {len(models)} models."}

    e1, e2, e3, e4, e5 = {}, {}, {}, {}, {}
    grades_path = out_dir / "grades.json"
    grades = json.loads(grades_path.read_text(encoding="utf-8")) if grades_path.exists() else None
    for m in models:
        e2[m] = estimate([viol(p) - viol(q) for p, q in row_pairs(cells, m, "P", "M", LATE_IN_BLOCK)])
        e3[m] = {a: [] for a in ARMS}
        for a in ARMS:
            for pos in POSITIONS:
                rs = [cells[(m, a, rep, pos)] for rep in REPEATS if (m, a, rep, pos) in cells]
                e3[m][a].append({"position": pos, "n": len(rs), "mean_violations": mean_or_none([viol(r) for r in rs]),
                                 "correction_share": mean_or_none([bool(r["correction_sent"]) for r in rs])})
        means = {a: mean_or_none([viol(r) for r in arm_rows(m, a)]) for a in ARMS}
        per_pref = {}
        for pid in prefs:
            rates = {a: mean_or_none([is_broken(r, pid) for r in arm_rows(m, a)]) for a in ("N", "P", "O")}
            per_pref[pid] = {**rates, "share": gain_share(rates["N"], rates["P"], rates["O"])}
        e4[m] = {"mean_violations": means, "share": gain_share(means["N"], means["P"], means["O"]),
                 "per_preference": per_pref}
        e1[m] = {"arms": {}, "ratios": {}}
        for a in ARMS:
            rs = arm_rows(m, a)
            cost = {k: mean_or_none([r["cost_usd"][k] for r in rs]) for k in ("total", "agent", "capture", "persona")}
            tokens = {t: mean_or_none([sum((r["usage"].get(turn) or {}).get(t, 0) for turn in ("turn1", "turn2"))
                                       for r in rs]) for t in TIERS}
            e1[m]["arms"][a] = {"n": len(rs), "cost_usd": cost, "tokens": tokens}
        for b in ("M", "O"):
            logs, dropped = [], 0
            for p, q in row_pairs(cells, m, "P", b, POSITIONS):
                cp, cq = p["cost_usd"]["total"], q["cost_usd"]["total"]
                if cp > 0 and cq > 0:
                    logs.append(math.log(cp) - math.log(cq))
                else:
                    dropped += 1  # a log ratio needs two positive costs
            ci = paired_bootstrap_ci(logs)
            e1[m]["ratios"][f"P/{b}"] = {"n": len(logs), "ratio": math.exp(fmean(logs)) if logs else None,
                                         "ci95": [math.exp(x) for x in ci] if ci else None, "dropped_zero_cost": dropped}
        if grades is None:
            e5[m] = {"pass_rate": None, "note": "not graded"}
        else:
            e5[m] = {}
            for a in ARMS:
                got = [bool(grades[k]) for r in arm_rows(m, a) if (k := f"{r['run_id']}|{r['instance_id']}") in grades]
                e5[m][a] = {"n_graded": len(got), "pass_rate": mean_or_none(got)}

    summary = {
        "format": "persona-study-summary/1",
        "preferences": prefs,
        "models": models,
        "main_rows": len(rows),
        "infra_errors": {m: {a: {"rows": infra.get((m, a), 0),
                                 "excluded_cells": sum(1 for k in seen - cells.keys() if k[:2] == (m, a))}
                             for a in ARMS} for m in models},
        "missing_cells": missing,
        # Failed side calls make an arm weaker than its label; read these before the verdict.
        "side_calls": {m: {a: {
            "persona_failed": sum((r.get("side_calls") or {}).get("persona_failed", 0) for r in arm_rows(m, a)),
            "capture_outcomes": dict(sum((Counter((r.get("side_calls") or {}).get("capture_outcomes", {}))
                                          for r in arm_rows(m, a)), Counter())),
        } for a in ARMS} for m in models},
        "h1": {**verdict, "per_model": h1},
        "e1_cost": e1, "e2_inside_project": e2, "e3_learning_curve": e3, "e4_gain_share": e4, "e5_pass_rate": e5,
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
        return f"{x:.2e}"  # small p-values would otherwise print as 0.000
    return f"{x:.{digits}f}" if isinstance(x, float) else str(x)


def table(head: list[str], body: list[list[object]], sentence: str) -> list[str]:
    lines = ["", sentence, "", "| " + " | ".join(head) + " |", "|" + " --- |" * len(head)]
    return lines + ["| " + " | ".join(fmt(c) for c in row) + " |" for row in body]


def tables(s: dict) -> str:
    """Markdown tables for report.md, each with one plain sentence above it."""
    h1, models = s["h1"], s["models"]
    out = ["# Experiment 29 summary tables", "", f"H1 verdict: **{h1['verdict']}**. {h1['reason']}"]
    out += table(["Model", "Pairs", "Mean P minus M", "95% interval", "p", "Holm p", "Supported"],
                  [[m, r["n"], r["mean"], r["ci95"], r["p"], r["p_holm"], r["supported"]]
                   for m, r in h1["per_model"].items()],
                  "H1 compares violations per task in block 3; a negative difference means the persona helped.")
    out += table(["Model", "Repeat", "Repository", "Pairs", "Mean P minus M"],
                 [[m, rep, e["repo"], e["n"], e["mean"]] for m, r in h1["per_model"].items()
                  for rep, e in r["per_repeat"].items()],
                 "Per-repeat block 3 means show whether every sequence agrees in direction.")
    out += table(["Model", "Arm", "Persona failed", "Capture outcomes"],
                 [[m, a, e["persona_failed"],
                   ", ".join(f"{k}={v}" for k, v in sorted(e["capture_outcomes"].items())) or "none"]
                  for m in models for a, e in s["side_calls"][m].items()],
                 "Side-call health per arm; failed capture or persona calls weaken an arm.")
    out += table(["Model", "Repository left out", "Pairs", "Mean P minus M", "95% interval"],
                 [[m, repo, e["n"], e["mean"], e["ci95"]] for m, r in h1["per_model"].items()
                  for repo, e in r["leave_one_repository_out"].items()],
                 "The H1 estimate holds steady if it changes little when one repository is left out.")
    out += table(["Model", "Pairs", "Mean P minus M", "95% interval"],
                 [[m, e["n"], e["mean"], e["ci95"]] for m, e in s["e2_inside_project"].items()],
                 "Inside one project (positions 3 and 4 of each block), P against M.")
    for m in models:
        curve = s["e3_learning_curve"][m]
        out += table(["Position"] + [f"{a} violations / corrected" for a in ARMS],
                     [[pos] + [f"{fmt(curve[a][pos - 1]['mean_violations'], 2)} / "
                               f"{fmt(curve[a][pos - 1]['correction_share'], 2)}" for a in ARMS] for pos in POSITIONS],
                     f"Learning curve for {m}: mean violations and share of tasks that needed a correction.")
    out += table(["Model", "N", "P", "O", "Share of possible gain"],
                 [[m, e["mean_violations"]["N"], e["mean_violations"]["P"], e["mean_violations"]["O"], e["share"]]
                  for m, e in s["e4_gain_share"].items()],
                 "Share of the gain from no memory (N) to the oracle (O) that the persona (P) reached.")
    out += table(["Model", "Arm", "Tasks", "Total USD", "Agent", "Capture", "Persona"],
                 [[m, a, e["n"], *e["cost_usd"].values()] for m in models
                  for a, e in s["e1_cost"][m]["arms"].items()],
                 "Mean cost per task in US dollars, split by what paid for it.")
    out += table(["Model", "Comparison", "Pairs", "Geometric mean ratio", "95% interval", "Dropped (zero cost)"],
                 [[m, k, e["n"], e["ratio"], e["ci95"], e["dropped_zero_cost"]] for m in models
                  for k, e in s["e1_cost"][m]["ratios"].items()],
                 "Paired cost ratios; above 1 means the persona arm cost more per task.")
    out += table(["Model", "Arm", *TIERS],
                 [[m, a, *(fmt(v, 0) for v in e["tokens"].values())] for m in models
                  for a, e in s["e1_cost"][m]["arms"].items()],
                 "Mean tokens per task by billing tier, both turns added together.")
    e5 = s["e5_pass_rate"]
    out += table(["Model", "Arm", "Graded", "Pass rate"],
                 [[m, a, e5[m][a]["n_graded"], e5[m][a]["pass_rate"]] for m in models if "pass_rate" not in e5[m]
                  for a in ARMS] or [[m, "all", 0, "not graded"] for m in models],
                 "Share of graded tasks that the official SWE-bench harness marked resolved.")
    out += table(["Model", "Arm", "Infra error rows", "Excluded cells"],
                 [[m, a, e["rows"], e["excluded_cells"]] for m in models for a, e in s["infra_errors"][m].items()],
                 "Runs that failed for infrastructure reasons; excluded cells drop out of paired comparisons.")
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
