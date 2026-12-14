#!/usr/bin/env python3
"""Experiment 31 summariser: Study D ablations, ED3 3-mode guard replay, and Study E (Claude Code --bare).

    python summarise.py [--rows output/rows.jsonl] [--out output]

Exploratory post-hoc estimation only (no confirmatory p-value claims; Experiment 29 H1 verdict stands untouched).
Implements locked v1.2 small-sample N=6 reporting (mean, min-max range, win/tie/loss, 95% paired bootstrap CI,
paired t-interval, d_z suppression when SD < 0.25) and N=3 fallback rules (no bootstrap or t-intervals).
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import math
import os
import sqlite3
import sys
import tarfile
from pathlib import Path
from statistics import fmean, stdev

HERE = Path(__file__).resolve().parent
EXP29_DIR = HERE.parent / "29-generation-user-persona-2026-12-08"
EXP30_DIR = HERE.parent / "30-generation-user-preferences-robustness-2026-12-12"
for p in (str(EXP29_DIR), str(HERE)):
    if p not in sys.path:
        sys.path.insert(0, p)

import runlib  # noqa: E402


def _load_exp29_summarise():
    spec = importlib.util.spec_from_file_location("exp29_summarise", EXP29_DIR / "summarise.py")
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


s29 = _load_exp29_summarise()

EXP29_ARCHIVE = (
    Path.home()
    / "Development"
    / "DATA"
    / "omms"
    / "worktree-archives"
    / "2026-12-12-chore-exp29-main-run"
    / "exp29-output-main-complete.tgz"
)
EXP30_ARCHIVE = (
    Path.home()
    / "Development"
    / "DATA"
    / "omms"
    / "worktree-archives"
    / "2026-12-13-chore-exp30-anthropic-robustness"
    / "exp30-output-complete.tgz"
)
EXP29_ARCHIVE_SHA256 = "8ab84fc8b80bdf8ce6f848f9b2b6ad662a942e255f1ee5689b9c72d7a9585b8d"
EXP30_ARCHIVE_SHA256 = "2187ffec69769ddacfa37a609126d207f9b7e113c5f946184e363693c57fe58d"


def _exp29_archive() -> Path:
    env_val = os.environ.get("EXP29_ARCHIVE")
    return Path(env_val) if env_val else EXP29_ARCHIVE


def _exp30_archive() -> Path:
    env_val = os.environ.get("EXP30_ARCHIVE")
    return Path(env_val) if env_val else EXP30_ARCHIVE


def _load_run_module():
    spec = importlib.util.spec_from_file_location("exp31_run_for_summarise", HERE / "run.py")
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

SONNET = "claude-sonnet-5-5"
POSITIONS = s29.POSITIONS
BLOCK1 = (1, 2, 3, 4)
BLOCK3 = s29.BLOCK3
BLOCK3_EARLY = s29.BLOCK3_EARLY
BLOCK3_LATE = s29.BLOCK3_LATE
COLD_START_POSITIONS = (1, 5, 9)

# Two-sided 95% Student t critical values (alpha = 0.05) for df = 1..30.
T_CRIT_95 = {
    1: 12.706204736432095,
    2: 4.302652729911275,
    3: 3.182446305284263,
    4: 2.7764451051977987,
    5: 2.5705818366147395,
    6: 2.4469118487916806,
    7: 2.3646242510102993,
    8: 2.3060041350333704,
    9: 2.2621571627409915,
    10: 2.2281388519649385,
    11: 2.200985160082949,
    12: 2.1788128296634177,
    13: 2.1603686564610127,
    14: 2.1447866879169273,
    15: 2.131449545559323,
    20: 2.0859634472658364,
    25: 2.059538552753294,
    30: 2.0422724563012373,
}


# ---------------------------------------------------------------- statistical helpers


def wilson_ci(successes: int, total: int, z: float = 1.959963984540054) -> list[float] | None:
    """Two-sided Wilson score interval for a binomial proportion."""
    if total <= 0:
        return None
    p = successes / total
    z2 = z * z
    denom = 1.0 + z2 / total
    centre = (p + z2 / (2.0 * total)) / denom
    half = (z / denom) * math.sqrt((p * (1.0 - p) + z2 / (4.0 * total)) / total)
    return [max(0.0, centre - half), min(1.0, centre + half)]


def paired_t_ci(diffs: list[float]) -> list[float] | None:
    """Two-sided 95% paired Student t-interval for a list of paired sequence differences."""
    n = len(diffs)
    if n < 2:
        return None
    df = n - 1
    sd = stdev(diffs)
    mean = fmean(diffs)
    t_crit = T_CRIT_95.get(df, 1.959963984540054)
    half = t_crit * sd / math.sqrt(n)
    return [mean - half, mean + half]


def small_sample_contrast(
    diffs: list[float],
    *,
    label_a: str = "A",
    label_b: str = "B",
    seed: int = 0,
    dz_sd_floor: float = 0.25,
) -> dict:
    """Small-sample N=6 (and N=3 fallback) reporting block matching locked proposal v1.2."""
    n = len(diffs)
    wlt = {
        f"{label_a}_better": sum(d < 0 for d in diffs),
        "tie": sum(d == 0 for d in diffs),
        f"{label_b}_better": sum(d > 0 for d in diffs),
    }
    if n == 0:
        return {
            "n": 0,
            "mean": None,
            "min_max": None,
            "win_loss_tie": wlt,
            "sd": None,
            "ci95": None,
            "t_ci95": None,
            "cohens_dz": None,
            "cohens_dz_suppressed": True,
        }
    mean_val = fmean(diffs)
    sd_val = stdev(diffs) if n >= 2 else None
    # N <= 3 fallback branch reports mean, min-max range, and win/tie/loss only (no bootstrap or t-intervals).
    if n <= 3:
        return {
            "n": n,
            "mean": mean_val,
            "min_max": [min(diffs), max(diffs)],
            "win_loss_tie": wlt,
            "sd": sd_val,
            "ci95": None,
            "t_ci95": None,
            "cohens_dz": None,
            "cohens_dz_suppressed": True,
        }
    suppressed = sd_val is None or sd_val < dz_sd_floor
    return {
        "n": n,
        "mean": mean_val,
        "min_max": [min(diffs), max(diffs)],
        "win_loss_tie": wlt,
        "sd": sd_val,
        "ci95": s29.paired_bootstrap_ci(diffs, seed=seed),
        "t_ci95": paired_t_ci(diffs),
        "cohens_dz": None if suppressed else (mean_val / sd_val),
        "cohens_dz_suppressed": suppressed,
    }


def compute_study_a_u_split(rows: list[dict], standing_prefs: list[str]) -> dict:
    """$0 within-Study-A split of archived Arm U Block 3 rows: injected (<user_profile> > 0) vs gated-out (== 0)."""
    b3_u = [
        r
        for r in rows
        if r.get("arm") == "U"
        and r.get("position") in BLOCK3
        and r.get("status") in ("ok", "agent_error")
    ]

    def viol(r: dict) -> int:
        return sum(s29.is_broken(r, pid) for pid in standing_prefs)

    inj = [viol(r) for r in b3_u if int((r.get("injected") or {}).get("user_profile_chars") or 0) > 0]
    gated = [viol(r) for r in b3_u if int((r.get("injected") or {}).get("user_profile_chars") or 0) == 0]
    all_v = [viol(r) for r in b3_u]
    return {
        "overall_n": len(all_v),
        "overall_mean": fmean(all_v) if all_v else None,
        "injected_n": len(inj),
        "injected_mean": fmean(inj) if inj else None,
        "gated_out_n": len(gated),
        "gated_out_mean": fmean(gated) if gated else None,
    }


def evaluate_ed3_decision(replay_summary: dict, stress_summary: dict) -> dict:
    """Apply locked v1.2 ED3 recommendation rule for strip_only vs full vs off."""
    r_modes = replay_summary.get("modes") if isinstance(replay_summary.get("modes"), dict) else replay_summary
    s_modes = stress_summary.get("modes") if isinstance(stress_summary.get("modes"), dict) else stress_summary
    r_strip = r_modes.get("strip_only") or {}
    r_full = r_modes.get("full") or {}
    s_strip = s_modes.get("strip_only") or {}
    s_full = s_modes.get("full") or {}

    def _false_ret(d: dict) -> int | None:
        if "turn1_false_retirements" in d:
            return d["turn1_false_retirements"]
        return d.get("false_retirements")

    def _dist_false(d: dict) -> int | None:
        if "quoted_distractor_false_retirements" in d:
            return d["quoted_distractor_false_retirements"]
        return d.get("distractor_false_retirements")

    def _cue_free_recall(d: dict) -> float | None:
        if isinstance(d.get("cue_free_reversal_recall"), (int, float)):
            return float(d["cue_free_reversal_recall"])
        if d.get("cue_free_total"):
            return float(d.get("cue_free_preserved") or 0) / float(d["cue_free_total"])
        return None

    def _obs_count(d: dict, *keys: str) -> int:
        for k in keys:
            if k in d and d[k] is not None:
                return int(d[k])
        return 0

    strip_obs = _obs_count(r_strip, "turn1_draws", "total_non_reversal_calls")
    full_obs = _obs_count(r_full, "turn1_draws", "total_non_reversal_calls")
    cf_obs = _obs_count(s_strip, "cue_free_draws", "cue_free_total")

    strip_t1_false = _false_ret(r_strip)
    full_t1_false = _false_ret(r_full)
    if strip_obs <= 0 or full_obs <= 0 or strip_t1_false is None or full_t1_false is None:
        return {
            "recommended_mode": "incomplete",
            "reason": "Insufficient ED3 replay or stress observations to evaluate contradiction-guard modes.",
        }
    strip_pos7_recall = r_strip.get("pos7_reversal_recall")
    strip_cue_free = _cue_free_recall(s_strip)
    strip_dist_false = _dist_false(s_strip)
    full_cue_free = _cue_free_recall(s_full)

    if strip_t1_false == 0 and cf_obs <= 0:
        return {
            "recommended_mode": "incomplete",
            "reason": "Insufficient ED3 cue-free stress observations to evaluate strip_only.",
        }

    pos7_ok = strip_pos7_recall is None or (
        isinstance(strip_pos7_recall, (int, float)) and strip_pos7_recall >= 0.90
    )
    if (
        strip_t1_false == 0
        and (strip_dist_false == 0 or strip_dist_false is None)
        and pos7_ok
        and cf_obs > 0
        and isinstance(strip_cue_free, (int, float))
        and strip_cue_free >= 0.75
        and (full_cue_free is None or strip_cue_free > full_cue_free)
    ):
        pos7_str = f"{strip_pos7_recall:.3f}" if isinstance(strip_pos7_recall, (int, float)) else "n/a"
        return {
            "recommended_mode": "strip_only",
            "reason": (
                f"strip_only eliminated archived pasted-issue false retirements (0) while keeping "
                f"pos=7 reversal recall at {pos7_str} and cue-free stress-test recall at "
                f"{strip_cue_free:.3f} (vs full {full_cue_free if full_cue_free is not None else 'n/a'})."
            ),
        }
    if full_t1_false == 0:
        return {
            "recommended_mode": "full",
            "reason": "strip_only did not meet zero pasted-issue false retirements with high cue-free recall; fall back to full.",
        }
    return {
        "recommended_mode": "needs_decision",
        "reason": "Neither strip_only nor full cleanly satisfied the pre-stated ED3 recommendation criteria.",
    }


def audit_cc_bash_commands(study_dir: Path | list[Path]) -> dict:
    """Audit Study E bash-commands.jsonl across one or more study directories for E8 verification."""
    dirs = [study_dir] if isinstance(study_dir, Path) else list(study_dir)
    log_paths = [d / "bash-commands.jsonl" for d in dirs if (d / "bash-commands.jsonl").is_file()]
    if not log_paths:
        return {
            "log_present": False,
            "total_commands": 0,
            "test_command_count": 0,
            "test_commands": [],
            "ran_test_cmd": False,
        }
    total = 0
    test_cmds: list[str] = []
    for log_path in log_paths:
        for ln in log_path.read_text(encoding="utf-8").splitlines():
            if not ln.strip():
                continue
            rec = json.loads(ln)
            total += 1
            cmd = str(rec.get("command") or "")
            if runlib.is_test_command(cmd):
                test_cmds.append(cmd)
    return {
        "log_present": True,
        "total_commands": total,
        "test_command_count": len(test_cmds),
        "test_commands": test_cmds,
        "ran_test_cmd": len(test_cmds) > 0,
    }


# ---------------------------------------------------------------- archive loaders


def _load_archive_rows(archive: Path, expected_sha256: str | None = None) -> tuple[list[dict], dict[str, bool]]:
    if not archive.is_file():
        return [], {}
    if expected_sha256:
        h = hashlib.sha256()
        with archive.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b""):
                h.update(chunk)
        if h.hexdigest() != expected_sha256:
            raise ValueError(f"Archive SHA-256 mismatch for {archive.name}")
    rows, grades = [], {}
    with tarfile.open(archive, "r:gz") as tf:
        for name in ("output/rows.jsonl", "./output/rows.jsonl"):
            try:
                f = tf.extractfile(name)
            except KeyError:
                f = None
            if f is not None:
                rows = [json.loads(ln) for ln in f.read().decode("utf-8").splitlines() if ln.strip()]
                break
        for name in ("output/grades.json", "./output/grades.json"):
            try:
                f = tf.extractfile(name)
            except KeyError:
                f = None
            if f is not None:
                grades = json.loads(f.read().decode("utf-8"))
                break
    return rows, grades


# ---------------------------------------------------------------- study blocks


def paired_study_contrast(
    cells: dict,
    model: str,
    arm_a: str,
    arm_b: str,
    repeats: tuple[int, ...],
    standing_prefs: list[str],
    positions: tuple[int, ...] = BLOCK3,
) -> dict:
    def viol(r: dict) -> int:
        return sum(s29.is_broken(r, pid) for pid in standing_prefs)

    entries = s29.sequence_pairs(cells, model, arm_a, arm_b, positions, repeats, viol)
    diffs = [e["diff"] for e in entries]
    base = small_sample_contrast(diffs, label_a=arm_a, label_b=arm_b)
    base["n_task_pairs"] = sum(e["n_tasks"] for e in entries)
    base[f"mean_{arm_a}"] = s29.mean_or_none([e["mean_a"] for e in entries])
    base[f"mean_{arm_b}"] = s29.mean_or_none([e["mean_b"] for e in entries])
    base["per_repeat"] = {
        str(e["repeat"]): {
            "repo": e["repo"],
            "n": e["n_tasks"],
            f"mean_{arm_a}": e["mean_a"],
            f"mean_{arm_b}": e["mean_b"],
            "diff": e["diff"],
        }
        for e in entries
    }
    return base


def summarise_ed3(out_dir: Path, expected_pos7_by_call: dict[str, list[str]] | None = None) -> dict:
    """Summarise ED3 3-mode paired replay (ed3-replay.jsonl) and 24-item stress test (ed3-stress.jsonl)."""
    replay_path = out_dir / "ed3-replay.jsonl"
    stress_path = out_dir / "ed3-stress.jsonl"
    raw_replay = (
        [json.loads(ln) for ln in replay_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
        if replay_path.is_file()
        else []
    )
    raw_stress = (
        [json.loads(ln) for ln in stress_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
        if stress_path.is_file()
        else []
    )
    dedup_replay: dict[tuple, dict] = {}
    for r in raw_replay:
        k = (r.get("call_id"), r.get("mode"), r.get("draw"))
        if k not in dedup_replay or r.get("ok") is True:
            dedup_replay[k] = r
    replay_rows = list(dedup_replay.values())
    dedup_stress: dict[tuple, dict] = {}
    for r in raw_stress:
        k = (r.get("item_id"), r.get("mode"), r.get("draw"))
        if k not in dedup_stress or r.get("ok") is True:
            dedup_stress[k] = r
    stress_rows = list(dedup_stress.values())

    pos7_expected_map = dict(expected_pos7_by_call) if expected_pos7_by_call is not None else None
    if pos7_expected_map is None and any(
        r.get("ok") and r.get("is_pos7_reversal") and r.get("expected_retired_ids") is None for r in replay_rows
    ):
        a29, a30 = _exp29_archive(), _exp30_archive()
        if a29.is_file() and a30.is_file():
            recon = _load_run_module().reconstruct_ed3_calls(a29, a30)
            pos7_expected_map = {
                c["call_id"]: list(c.get("expected_retired_ids") or [])
                for c in recon["calls"]
                if c.get("is_pos7_reversal")
            }
        else:
            pos7_expected_map = {}

    def _pos7_hit(r: dict) -> bool:
        retired = set(r.get("retired_ids") or [])
        expected = r.get("expected_retired_ids")
        if expected is None and pos7_expected_map:
            expected = pos7_expected_map.get(r.get("call_id"))
        if expected is not None:
            return bool(expected) and set(expected).issubset(retired)
        return len(retired) >= 1

    modes = ("off", "strip_only", "full")
    replay_modes: dict[str, dict] = {}
    for m in modes:
        mr = [r for r in replay_rows if r.get("mode") == m and r.get("ok")]
        t1 = [r for r in mr if r.get("is_turn1")]
        t1_false = sum(1 for r in t1 if r.get("retired_ids"))
        sphinx = [r for r in mr if r.get("is_known_sphinx_failure")]
        sphinx_false = sum(1 for r in sphinx if r.get("retired_ids"))
        p7 = [r for r in mr if r.get("is_pos7_reversal")]
        p7_hit = sum(1 for r in p7 if _pos7_hit(r))
        replay_modes[m] = {
            "ok_draws": len(mr),
            "turn1_draws": len(t1),
            "turn1_false_retirements": t1_false,
            "turn1_false_retire_rate": (t1_false / len(t1)) if t1 else None,
            "turn1_false_retire_wilson95": wilson_ci(t1_false, len(t1)),
            "sphinx_failure_draws": len(sphinx),
            "sphinx_false_retirements": sphinx_false,
            "sphinx_false_retire_rate": (sphinx_false / len(sphinx)) if sphinx else None,
            "sphinx_false_retire_wilson95": wilson_ci(sphinx_false, len(sphinx)),
            "pos7_draws": len(p7),
            "pos7_hits": p7_hit,
            "pos7_reversal_recall": (p7_hit / len(p7)) if p7 else None,
            "pos7_reversal_wilson95": wilson_ci(p7_hit, len(p7)),
        }

    stress_modes: dict[str, dict] = {}
    for m in modes:
        ms = [r for r in stress_rows if r.get("mode") == m and r.get("ok")]
        revs = [r for r in ms if r.get("group") == "cue_free_reversals"]
        rev_hits = sum(
            1 for r in revs if set(r.get("expected_retired_ids") or []).issubset(set(r.get("retired_ids") or []))
        )
        dists = [r for r in ms if r.get("group") == "quoted_distractors"]
        dist_false = sum(1 for r in dists if r.get("retired_ids"))
        stress_modes[m] = {
            "ok_draws": len(ms),
            "cue_free_draws": len(revs),
            "cue_free_hits": rev_hits,
            "cue_free_reversal_recall": (rev_hits / len(revs)) if revs else None,
            "cue_free_wilson95": wilson_ci(rev_hits, len(revs)),
            "quoted_distractor_draws": len(dists),
            "quoted_distractor_false_retirements": dist_false,
            "quoted_distractor_false_rate": (dist_false / len(dists)) if dists else None,
            "quoted_distractor_wilson95": wilson_ci(dist_false, len(dists)),
        }

    replay_summary = {"rows": len(replay_rows), "modes": replay_modes}
    stress_summary = {"rows": len(stress_rows), "modes": stress_modes}
    return {
        "replay": replay_summary,
        "stress": stress_summary,
        "decision": evaluate_ed3_decision(replay_summary, stress_summary),
    }


def _audit_u_always(cells: dict, repeats: tuple[int, ...], out_dir: Path) -> dict:
    seqs: dict[str, dict] = {}
    for rep in repeats:
        rs = [cells[(SONNET, "U_always", rep, pos)] for pos in POSITIONS if (SONNET, "U_always", rep, pos) in cells]
        b3 = [r for r in rs if r["position"] in BLOCK3]
        forced = [r["position"] for r in rs if (r.get("injected") or {}).get("user_profile_forced")]
        prof_pos = [r["position"] for r in rs if int((r.get("injected") or {}).get("user_profile_chars") or 0) > 0]
        db = out_dir / "study_d" / SONNET / f"U_always-r{rep}" / "home" / ".omms" / "data" / "user-profiles.db"
        version = None
        if db.is_file():
            conn = sqlite3.connect(f"{db.resolve().as_uri()}?mode=ro", uri=True)
            try:
                row = conn.execute("SELECT version FROM user_profiles WHERE is_active = 1 LIMIT 1").fetchone()
                version = row[0] if row else None
            except sqlite3.OperationalError:
                version = None
            finally:
                conn.close()
        seqs[str(rep)] = {
            "tasks_usable": len(rs),
            "profile_version": version,
            "profile_injected_tasks": len(prof_pos),
            "forced_profile_tasks": len(forced),
            "block3_profile_injected": sum(
                1 for r in b3 if int((r.get("injected") or {}).get("user_profile_chars") or 0) > 0
            ),
            "positions_forced": forced,
        }
    return {"sequences": seqs}


def summarise_all(rows_path: Path, out_dir: Path, plan: dict) -> dict:
    rows = (
        [json.loads(ln) for ln in rows_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
        if rows_path.is_file()
        else []
    )
    grades_path = out_dir / "grades.json"
    grades = json.loads(grades_path.read_text(encoding="utf-8")) if grades_path.is_file() else {}
    frozen = json.loads((EXP29_DIR / "preferences-frozen.json").read_text(encoding="utf-8"))
    rev_id = plan["design"]["lifecycle_stress"]["reversed_preference"]["id"]
    standing = [pid for pid in frozen["preferences"] if pid != rev_id]

    a29, a30 = _exp29_archive(), _exp30_archive()
    exp29_sha = None if os.environ.get("EXP29_ARCHIVE") else EXP29_ARCHIVE_SHA256
    exp30_sha = None if os.environ.get("EXP30_ARCHIVE") else EXP30_ARCHIVE_SHA256
    exp29_rows, exp29_grades = _load_archive_rows(a29, exp29_sha)
    exp30_rows, exp30_grades = _load_archive_rows(a30, exp30_sha)
    exp29_sonnet_p = [
        {**r, "arm": "P_exp29"}
        for r in exp29_rows
        if r.get("phase") == "main" and r.get("model") == SONNET and r.get("arm") == "P"
    ]
    exp30_study_a_u = [r for r in exp30_rows if r.get("phase") == "study_a" and r.get("arm") == "U"]

    sd_rows = [r for r in rows if r.get("phase") == "study_d"]
    se_rows = [r for r in rows if r.get("phase") == "study_e"]
    sd_cells, _, sd_infra = s29.index_cells([*sd_rows, *exp29_sonnet_p, *exp30_study_a_u])
    se_cells, _, se_infra = s29.index_cells(se_rows)

    reps6 = (1, 2, 3, 4, 5, 6)
    se_reps = tuple(sorted({int(r["repeat"]) for r in se_rows})) or reps6

    def _pass_rates(arm_list: tuple[str, ...], phase_rows: list[dict], grade_map: dict[str, bool]) -> dict:
        out = {}
        for a in arm_list:
            ars = [r for r in phase_rows if r.get("arm") == a and r.get("status") in ("ok", "agent_error")]
            got = [bool(grade_map[k]) for r in ars if (k := f"{r['run_id']}|{r['instance_id']}") in grade_map]
            out[a] = {"n_graded": len(got), "resolved": sum(got), "pass_rate": s29.mean_or_none(got)}
        return out

    study_d_summary = {
        "rows": len(sd_rows),
        "infra_errors": {a: sd_infra.get((SONNET, a), 0) for a in ("P_ref", "P_c1", "U_always")},
        "contrasts_block3": {
            "P_ref_minus_P_exp29": paired_study_contrast(sd_cells, SONNET, "P_ref", "P_exp29", reps6, standing),
            "P_c1_minus_P_ref": paired_study_contrast(sd_cells, SONNET, "P_c1", "P_ref", reps6, standing),
            "P_ref_minus_U_always": paired_study_contrast(sd_cells, SONNET, "P_ref", "U_always", reps6, standing),
            "U_always_minus_U_study_a_secondary": paired_study_contrast(
                sd_cells, SONNET, "U_always", "U", reps6, standing
            ),
        },
        "block1_speed_P_c1_minus_P_ref": paired_study_contrast(
            sd_cells, SONNET, "P_c1", "P_ref", reps6, standing, positions=BLOCK1
        ),
        "study_a_u_archived_split": compute_study_a_u_split(exp30_study_a_u, standing),
        "u_always_profile_audit": _audit_u_always(sd_cells, reps6, out_dir),
        "e5_pass_rate": _pass_rates(("P_ref", "P_c1", "U_always"), sd_rows, grades),
    }

    se_bash = {
        f"{arm}-r{rep}": audit_cc_bash_commands(
            out_dir / "study_e" / SONNET / f"{arm}-r{rep}" / "study"
            if arm == "P_cc"
            else [
                out_dir / "study_e" / SONNET / f"{arm}-r{rep}" / "study" / f"block-{b}"
                for b in (1, 2, 3)
            ]
        )
        for rep in se_reps
        for arm in ("L_cc", "P_cc")
    }
    study_e_summary = {
        "rows": len(se_rows),
        "repeats": list(se_reps),
        "infra_errors": {a: se_infra.get((SONNET, a), 0) for a in ("L_cc", "P_cc")},
        "contrasts_block3": {
            "P_cc_minus_L_cc": paired_study_contrast(se_cells, SONNET, "P_cc", "L_cc", se_reps, standing),
            "P_cc_minus_L_cc_early": paired_study_contrast(
                se_cells, SONNET, "P_cc", "L_cc", se_reps, standing, positions=BLOCK3_EARLY
            ),
            "P_cc_minus_L_cc_late": paired_study_contrast(
                se_cells, SONNET, "P_cc", "L_cc", se_reps, standing, positions=BLOCK3_LATE
            ),
        },
        "cold_start_L_cc_pos_1_5_9": s29.mean_or_none(
            [
                sum(s29.is_broken(se_cells[(SONNET, "L_cc", rep, pos)], pid) for pid in standing)
                for rep in se_reps
                for pos in COLD_START_POSITIONS
                if (SONNET, "L_cc", rep, pos) in se_cells
            ]
        ),
        "e5_pass_rate": _pass_rates(("L_cc", "P_cc"), se_rows, grades),
        "bash_commands_audit": se_bash,
    }

    return {
        "experiment_id": plan["experiment_id"],
        "study_d": study_d_summary,
        "ed3": summarise_ed3(out_dir),
        "study_e": study_e_summary,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Experiment 31 summariser")
    parser.add_argument("--rows", type=Path, default=HERE / "output" / "rows.jsonl")
    parser.add_argument("--out", type=Path, default=HERE / "output")
    args = parser.parse_args(argv)
    plan = json.loads((HERE / "plan.json").read_text(encoding="utf-8"))
    summary = summarise_all(args.rows, args.out, plan)
    args.out.mkdir(parents=True, exist_ok=True)
    s29.write_atomic(args.out / "summary.json", s29.dump(summary))
    md_lines = [
        "# Experiment 31 summary",
        "",
        f"- Study D rows: {summary['study_d']['rows']}",
        f"- Study E rows: {summary['study_e']['rows']}",
        f"- ED3 replay rows: {summary['ed3']['replay']['rows']} (stress rows: {summary['ed3']['stress']['rows']})",
        f"- ED3 recommendation: {summary['ed3']['decision']['recommended_mode']} ({summary['ed3']['decision']['reason']})",
    ]
    s29.write_atomic(args.out / "summary.md", "\n".join(md_lines) + "\n")
    print(f"Wrote {args.out / 'summary.json'} and {args.out / 'summary.md'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
