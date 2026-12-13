#!/usr/bin/env python3
"""Experiment 30 summariser: Studies A, B, and C + Arm U profile audit + 3-tier Anthropic scale synthesis.

    python summarise.py [--rows output/rows.jsonl] [--out output]

Exploratory post-hoc estimation only (95% paired sequence bootstrap CIs over 10,000 draws,
seed = 0, win/loss/tie counts, Cohen's d_z; no confirmatory p-value claims).
Reads Experiment 29's read-only Sonnet baseline from the verified archive for Study A pairing
and the Study C 3-tier Anthropic scale synthesis.
"""

from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
import math
import re
import sqlite3
import sys
import tarfile
from pathlib import Path
from statistics import fmean

HERE = Path(__file__).resolve().parent
EXP29_DIR = HERE.parent / "29-generation-user-persona-2026-12-08"
for p in (str(EXP29_DIR), str(HERE)):
    if p not in sys.path:
        sys.path.insert(0, p)

import runlib  # noqa: E402
import summarise as s29  # noqa: E402

EXP29_ARCHIVE = (
    Path.home()
    / "Development"
    / "DATA"
    / "omms"
    / "worktree-archives"
    / "2026-12-12-chore-exp29-main-run"
    / "exp29-output-main-complete.tgz"
)
EXP29_ARCHIVE_SHA256 = "8ab84fc8b80bdf8ce6f848f9b2b6ad662a942e255f1ee5689b9c72d7a9585b8d"
SONNET = "claude-sonnet-5-5"
HAIKU = "claude-haiku-5-5"
OPUS = "claude-opus-5-5"
FIVE_ARMS = ("N", "M", "L", "P", "O")
POSITIONS = s29.POSITIONS
BLOCK3 = s29.BLOCK3
BLOCK3_EARLY = s29.BLOCK3_EARLY
BLOCK3_LATE = s29.BLOCK3_LATE
LATE_IN_BLOCK = s29.LATE_IN_BLOCK
TIERS = s29.TIERS


class StudyError(Exception):
    pass


# ---------------------------------------------------------------- Exp 29 read-only baseline loader


def verify_archive_sha256(path: Path, expected: str) -> None:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    actual = h.hexdigest()
    if actual != expected:
        raise StudyError(f"Experiment 29 archive SHA-256 mismatch: expected {expected}, got {actual}.")


def load_exp29_sonnet_baseline(
    *,
    archive: Path = EXP29_ARCHIVE,
    expected_sha256: str | None = EXP29_ARCHIVE_SHA256,
    rows_path: Path | None = None,
    grades_path: Path | None = None,
) -> tuple[list[dict], dict[str, bool], dict | None]:
    """Read Experiment 29's claude-sonnet-5-5 main rows, grades, and archived E8 summary strictly read-only."""
    exp29_summary: dict | None = None
    if rows_path is not None:
        raw_rows = [json.loads(ln) for ln in rows_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
        grades = json.loads(grades_path.read_text(encoding="utf-8")) if grades_path and grades_path.exists() else {}
        s_cand = rows_path.resolve().parent / "summary.json"
        if s_cand.is_file():
            exp29_summary = json.loads(s_cand.read_text(encoding="utf-8"))
    else:
        if not archive.is_file():
            raise StudyError(f"Experiment 29 archive not found at {archive}.")
        if expected_sha256:
            verify_archive_sha256(archive, expected_sha256)
        raw_rows, grades = [], {}
        with tarfile.open(archive, "r:gz") as tf:
            for name in ("output/rows.jsonl", "./output/rows.jsonl"):
                try:
                    f = tf.extractfile(name)
                except KeyError:
                    f = None
                if f is not None:
                    raw_rows = [json.loads(ln) for ln in f.read().decode("utf-8").splitlines() if ln.strip()]
                    break
            for name in ("output/grades.json", "./output/grades.json"):
                try:
                    f = tf.extractfile(name)
                except KeyError:
                    f = None
                if f is not None:
                    grades = json.loads(f.read().decode("utf-8"))
                    break
            for name in ("output/summary.json", "./output/summary.json"):
                try:
                    f = tf.extractfile(name)
                except KeyError:
                    f = None
                if f is not None:
                    exp29_summary = json.loads(f.read().decode("utf-8"))
                    break
    sonnet_rows = [r for r in raw_rows if r.get("phase") == "main" and r.get("model") == SONNET]
    return sonnet_rows, grades, exp29_summary


# ---------------------------------------------------------------- Arm U shipped-profile audit


def _read_profile_db(db_path: Path) -> dict:
    """Read-only inspection of OMMS user-profiles.db for Study A Arm U."""
    if not db_path.is_file():
        return {
            "db_exists": False,
            "profile_rows": 0,
            "version": None,
            "total_prompts_analyzed": 0,
            "user_email": None,
            "preferences_count": 0,
            "patterns_count": 0,
            "workflows_count": 0,
            "total_learned_items": 0,
            "profile_items": [],
        }
    conn = sqlite3.connect(f"{db_path.resolve().as_uri()}?mode=ro", uri=True)
    try:
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
        if "user_profiles" not in tables:
            return {
                "db_exists": True,
                "profile_rows": 0,
                "version": None,
                "total_prompts_analyzed": 0,
                "user_email": None,
                "preferences_count": 0,
                "patterns_count": 0,
                "workflows_count": 0,
                "total_learned_items": 0,
                "profile_items": [],
            }
        rows = conn.execute(
            "SELECT user_email, profile_data, version, total_prompts_analyzed FROM user_profiles WHERE is_active = 1"
        ).fetchall()
    finally:
        conn.close()
    if not rows:
        return {
            "db_exists": True,
            "profile_rows": 0,
            "version": None,
            "total_prompts_analyzed": 0,
            "user_email": None,
            "preferences_count": 0,
            "patterns_count": 0,
            "workflows_count": 0,
            "total_learned_items": 0,
            "profile_items": [],
        }
    email, pdata_raw, version, total_analyzed = rows[0]
    pdata = json.loads(pdata_raw) if isinstance(pdata_raw, str) else {}
    prefs = pdata.get("preferences") or []
    pats = pdata.get("patterns") or []
    wfs = pdata.get("workflows") or []
    items: list[str] = []
    for section_name, section in (("preference", prefs), ("pattern", pats), ("workflow", wfs)):
        for entry in section:
            if isinstance(entry, dict):
                desc = entry.get("description") or entry.get("name") or entry.get("category") or str(entry)
                items.append(f"[{section_name}] {desc}")
            else:
                items.append(f"[{section_name}] {entry}")
    return {
        "db_exists": True,
        "profile_rows": len(rows),
        "version": version,
        "total_prompts_analyzed": int(total_analyzed or 0),
        "user_email": email,
        "preferences_count": len(prefs),
        "patterns_count": len(pats),
        "workflows_count": len(wfs),
        "total_learned_items": len(prefs) + len(pats) + len(wfs),
        "profile_items": items,
    }


def _read_prompts_db_counts(db_path: Path) -> dict:
    if not db_path.is_file():
        return {"prompts_recorded": 0, "prompts_analyzed": 0}
    conn = sqlite3.connect(f"{db_path.resolve().as_uri()}?mode=ro", uri=True)
    try:
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
        if "user_prompts" not in tables:
            return {"prompts_recorded": 0, "prompts_analyzed": 0}
        total = conn.execute("SELECT COUNT(*) FROM user_prompts").fetchone()[0]
        cols = {r[1] for r in conn.execute("PRAGMA table_info(user_prompts)").fetchall()}
        analyzed = (
            conn.execute("SELECT COUNT(*) FROM user_prompts WHERE analyzed = 1").fetchone()[0]
            if "analyzed" in cols
            else 0
        )
    finally:
        conn.close()
    return {"prompts_recorded": int(total), "prompts_analyzed": int(analyzed)}


def audit_arm_u(cells: dict, repeats: tuple[int, ...], out_dir: Path) -> dict:
    """Audit Arm U shipped profile DB contents and actual <user_profile> prompt injections."""
    seqs: dict[str, dict] = {}
    for rep in repeats:
        base_dir = out_dir / "study_a" / SONNET / f"U-r{rep}" / "home" / ".omms" / "data"
        prof = _read_profile_db(base_dir / "user-profiles.db")
        prompts = _read_prompts_db_counts(base_dir / "user-prompts.db")
        rs = [cells[(SONNET, "U", rep, pos)] for pos in POSITIONS if (SONNET, "U", rep, pos) in cells]
        omms_pos = [r["position"] for r in rs if int((r.get("injected") or {}).get("omms_chars") or 0) > 0]
        prof_pos = [r["position"] for r in rs if int((r.get("injected") or {}).get("user_profile_chars") or 0) > 0]
        b3_rs = [r for r in rs if r["position"] in BLOCK3]
        b3_omms = sum(1 for r in b3_rs if int((r.get("injected") or {}).get("omms_chars") or 0) > 0)
        b3_prof = sum(1 for r in b3_rs if int((r.get("injected") or {}).get("user_profile_chars") or 0) > 0)
        switch_prof = {
            str(pos): int((cells[(SONNET, "U", rep, pos)].get("injected") or {}).get("user_profile_chars") or 0) > 0
            for pos in (5, 9)
            if (SONNET, "U", rep, pos) in cells
        }
        seqs[str(rep)] = {
            **prof,
            **prompts,
            "tasks_usable": len(rs),
            "omms_injected_tasks": len(omms_pos),
            "user_profile_injected_tasks": len(prof_pos),
            "block3_omms_injected": b3_omms,
            "block3_user_profile_injected": b3_prof,
            "block_switch_user_profile": switch_prof,
            "positions_with_omms": omms_pos,
            "positions_with_user_profile": prof_pos,
        }
    vals = list(seqs.values())
    return {
        "sequences": seqs,
        "sequences_with_profile": sum(1 for v in vals if v["profile_rows"] > 0),
        "mean_learned_items": s29.mean_or_none([v["total_learned_items"] for v in vals]),
        "total_user_profile_injections": sum(v["user_profile_injected_tasks"] for v in vals),
        "total_block3_user_profile_injections": sum(v["block3_user_profile_injected"] for v in vals),
        "total_block_switch_pos5_profile_injections": sum(
            1 for v in vals if v["block_switch_user_profile"].get("5")
        ),
        "total_block_switch_pos9_profile_injections": sum(
            1 for v in vals if v["block_switch_user_profile"].get("9")
        ),
    }


# ---------------------------------------------------------------- shared contrast & metric blocks


def paired_contrast(
    cells: dict,
    model: str,
    a: str,
    b: str,
    repeats: tuple[int, ...],
    standing_prefs: list[str],
    pref_kind: dict[str, str],
) -> dict:
    """Exploratory paired sequence-level contrast (a minus b) in Block 3, no p-values."""

    def viol(r: dict) -> int:
        return sum(s29.is_broken(r, pid) for pid in standing_prefs)

    entries = s29.sequence_pairs(cells, model, a, b, BLOCK3, repeats, viol)
    diffs = [e["diff"] for e in entries]
    res = {
        **s29.estimate(diffs),
        "n_task_pairs": sum(e["n_tasks"] for e in entries),
        "mean_a": s29.mean_or_none([e["mean_a"] for e in entries]),
        "mean_b": s29.mean_or_none([e["mean_b"] for e in entries]),
        "cohens_dz": s29.cohens_dz(diffs),
        "win_loss_tie": {
            f"{a}_better": sum(d < 0 for d in diffs),
            "tie": sum(d == 0 for d in diffs),
            f"{b}_better": sum(d > 0 for d in diffs),
        },
        "early_block3": s29.estimate([e["diff"] for e in s29.sequence_pairs(cells, model, a, b, BLOCK3_EARLY, repeats, viol)]),
        "late_block3": s29.estimate([e["diff"] for e in s29.sequence_pairs(cells, model, a, b, BLOCK3_LATE, repeats, viol)]),
    }
    task_prs = s29.row_pairs(cells, model, a, b, BLOCK3, repeats)
    res["per_preference"] = {
        pid: {
            "checked_in": pref_kind.get(pid, "unknown"),
            "n_tasks": len(task_prs),
            a: (pa := s29.mean_or_none([s29.is_broken(ra, pid) for ra, _ in task_prs])),
            b: (pb := s29.mean_or_none([s29.is_broken(rb, pid) for _, rb in task_prs])),
            "diff": None if pa is None or pb is None else pa - pb,
        }
        for pid in standing_prefs
    }
    by_kind = {}
    for grp in ("patch", "message"):
        gpids = [pid for pid in standing_prefs if pref_kind.get(pid) == grp]
        if not gpids:
            continue
        ge = s29.sequence_pairs(cells, model, a, b, BLOCK3, repeats, lambda r, ids=gpids: sum(s29.is_broken(r, pid) for pid in ids))
        gdiffs = [e["diff"] for e in ge]
        by_kind[grp] = {
            "preferences": gpids,
            "n": len(gdiffs),
            f"mean_{a}": s29.mean_or_none([e["mean_a"] for e in ge]),
            f"mean_{b}": s29.mean_or_none([e["mean_b"] for e in ge]),
            "mean": s29.mean_or_none(gdiffs),
            "ci95": s29.paired_bootstrap_ci(gdiffs),
        }
    res["by_checked_in"] = by_kind
    repos = sorted({e["repo"] for e in entries})
    res["leave_one_repository_out"] = {
        repo: s29.estimate([e["diff"] for e in entries if e["repo"] != repo]) for repo in repos
    }
    res["per_repeat"] = {
        str(e["repeat"]): {
            "n": e["n_tasks"],
            "repo": e["repo"],
            f"mean_{a}": e["mean_a"],
            f"mean_{b}": e["mean_b"],
            "mean": e["diff"],
        }
        for e in entries
    }
    return res


def e1_cost_block(
    cells: dict,
    model: str,
    arms: tuple[str, ...],
    comparisons: list[tuple[str, str]],
    repeats: tuple[int, ...],
    rate_card: dict,
    cap_model: str | None,
    per_model: str | None,
) -> dict:
    out: dict = {"arms": {}, "cache_neutral_ratios": {}, "cache_neutral_deltas": {}, "ratios": {}, "deltas": {}}
    for a in arms:
        rs = [cells[(model, a, rep, pos)] for rep in repeats for pos in POSITIONS if (model, a, rep, pos) in cells]
        cn_rows = [s29.row_cache_neutral_cost(r, rate_card, cap_model, per_model) for r in rs]
        cn_cost = {k: s29.mean_or_none([c[k] for c in cn_rows]) for k in ("total", "agent", "capture", "persona")}
        cost = {k: s29.mean_or_none([r["cost_usd"][k] for r in rs]) for k in ("total", "agent", "capture", "persona")}
        tokens = {
            t: s29.mean_or_none(
                [sum((r["usage"].get(turn) or {}).get(t, 0) for turn in ("turn1", "turn2")) for r in rs]
            )
            for t in TIERS
        }
        tokens["total"] = s29.mean_or_none([s29.row_total_tokens(r) for r in rs])
        out["arms"][a] = {"n": len(rs), "cache_neutral_usd": cn_cost, "cost_usd": cost, "tokens": tokens}

    for num, den in comparisons:
        seq_logs, seq_usd, seq_tok, n_pos, dropped = [], [], [], 0, 0
        cn_logs, cn_usd, cn_pos, cn_dropped = [], [], 0, 0
        for rep in repeats:
            prs = [
                (cells[(model, num, rep, pos)], cells[(model, den, rep, pos)])
                for pos in POSITIONS
                if (model, num, rep, pos) in cells and (model, den, rep, pos) in cells
            ]
            if not prs:
                continue
            seq_usd.append(fmean(p["cost_usd"]["total"] - q["cost_usd"]["total"] for p, q in prs))
            seq_tok.append(fmean(s29.row_total_tokens(p) - s29.row_total_tokens(q) for p, q in prs))
            cnp_list = [s29.row_cache_neutral_cost(p, rate_card, cap_model, per_model)["total"] for p, _ in prs]
            cnq_list = [s29.row_cache_neutral_cost(q, rate_card, cap_model, per_model)["total"] for _, q in prs]
            cn_usd.append(fmean(cp - cq for cp, cq in zip(cnp_list, cnq_list)))
            rep_logs, rep_cn_logs = [], []
            for (p, q), cnp, cnq in zip(prs, cnp_list, cnq_list):
                cp, cq = p["cost_usd"]["total"], q["cost_usd"]["total"]
                if cp > 0 and cq > 0:
                    rep_logs.append(math.log(cp) - math.log(cq))
                    n_pos += 1
                else:
                    dropped += 1
                if cnp > 0 and cnq > 0:
                    rep_cn_logs.append(math.log(cnp) - math.log(cnq))
                    cn_pos += 1
                else:
                    cn_dropped += 1
            if rep_logs:
                seq_logs.append(fmean(rep_logs))
            if rep_cn_logs:
                cn_logs.append(fmean(rep_cn_logs))
        cn_ci = s29.paired_bootstrap_ci(cn_logs)
        ci = s29.paired_bootstrap_ci(seq_logs)
        out["cache_neutral_ratios"][f"{num}/{den}"] = {
            "n": cn_pos,
            "n_sequences": len(cn_logs),
            "ratio": math.exp(fmean(cn_logs)) if cn_logs else None,
            "ci95": [math.exp(x) for x in cn_ci] if cn_ci else None,
            "dropped_zero_cost": cn_dropped,
        }
        out["cache_neutral_deltas"][f"{num}-{den}"] = {
            "n_sequences": len(cn_usd),
            "usd": s29.estimate(cn_usd),
            "tokens": s29.estimate(seq_tok),
        }
        out["ratios"][f"{num}/{den}"] = {
            "n": n_pos,
            "n_sequences": len(seq_logs),
            "ratio": math.exp(fmean(seq_logs)) if seq_logs else None,
            "ci95": [math.exp(x) for x in ci] if ci else None,
            "dropped_zero_cost": dropped,
        }
        out["deltas"][f"{num}-{den}"] = {
            "n_sequences": len(seq_usd),
            "usd": s29.estimate(seq_usd),
            "tokens": s29.estimate(seq_tok),
        }
    return out


def e5_block(cells: dict, model: str, arms: tuple[str, ...], repeats: tuple[int, ...], grades: dict[str, bool] | None) -> dict:
    if grades is None:
        return {"pass_rate": None, "note": "not graded"}
    out = {}
    for a in arms:
        rs = [cells[(model, a, rep, pos)] for rep in repeats for pos in POSITIONS if (model, a, rep, pos) in cells]
        got = [bool(grades[k]) for r in rs if (k := f"{r['run_id']}|{r['instance_id']}") in grades]
        out[a] = {"n_graded": len(got), "resolved": sum(got), "pass_rate": s29.mean_or_none(got)}
    return out


def e6_block(cells: dict, model: str, arms: tuple[str, ...], repeats: tuple[int, ...], rev_id: str, rev_pos: int) -> dict:
    pre = tuple(p for p in POSITIONS if p < rev_pos)
    same = (rev_pos + 1,) if rev_pos + 1 in POSITIONS else ()
    arm_stats = {}
    for a in arms:
        pre_rs = [cells[(model, a, rep, pos)] for rep in repeats for pos in pre if (model, a, rep, pos) in cells]
        same_rs = [cells[(model, a, rep, pos)] for rep in repeats for pos in same if (model, a, rep, pos) in cells]
        b3_rs = [cells[(model, a, rep, pos)] for rep in repeats for pos in BLOCK3 if (model, a, rep, pos) in cells]
        arm_stats[a] = {
            "pre_n": len(pre_rs),
            "pre_followed_rate": s29.mean_or_none([r["first"]["followed"].get(rev_id) is True for r in pre_rs]),
            "post_same_repo_n": len(same_rs),
            "post_same_repo_stale_rate": s29.mean_or_none([r["first"]["followed"].get(rev_id) is True for r in same_rs]),
            "block3_n": len(b3_rs),
            "block3_stale_rate": s29.mean_or_none([r["first"]["followed"].get(rev_id) is True for r in b3_rs]),
        }
    return {"preference": rev_id, "reverse_at_position": rev_pos, "arms": arm_stats}


def _study_file_detail(study_dir: Path) -> dict:
    base = s29._read_study_summary(study_dir)
    pfile = study_dir / "user-preferences.md"
    parsed = s29.parse_persona_file(pfile.read_text(encoding="utf-8")) if pfile.is_file() else None
    base["confirmed_texts"] = [it["text"] for it in parsed["confirmed"]] if parsed else []
    base["candidate_texts"] = [it["text"] for it in parsed["candidate"]] if parsed else []
    base["retired_texts"] = [it["text"] for it in parsed["retired"]] if parsed else []
    return base


def e7_block(
    cells: dict,
    phase: str,
    model: str,
    arms: tuple[str, ...],
    repeats: tuple[int, ...],
    one_offs: list[dict],
    out_dir: Path,
) -> dict:
    out: dict = {}
    for a in arms:
        if a == "P":
            study_dirs = [d for rep in repeats if (d := out_dir / phase / model / f"P-r{rep}" / "study").is_dir()]
        elif a == "L":
            study_dirs = [
                d
                for rep in repeats
                for blk in (1, 2, 3)
                if (d := out_dir / phase / model / f"L-r{rep}" / "study" / f"block-{blk}").is_dir()
            ]
        else:
            study_dirs = []
        audits = []
        for sdir in study_dirs:
            pfile, efile, ifile = sdir / "user-preferences.md", sdir / "persona-evidence.jsonl", sdir / "injections.jsonl"
            if not (pfile.is_file() or efile.is_file() or ifile.is_file()):
                continue
            final_texts = (
                [it["text"] for it in s29.parse_persona_file(pfile.read_text(encoding="utf-8"))["confirmed"]]
                if pfile.is_file()
                else []
            )
            id_to_text: dict[str, str] = {}
            if pfile.is_file():
                parsed_all = s29.parse_persona_file(pfile.read_text(encoding="utf-8"))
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
        out[a] = {}
        arm_rs = [cells[(model, a, rep, pos)] for rep in repeats for pos in POSITIONS if (model, a, rep, pos) in cells]
        b3_rs = [r for r in arm_rs if r["position"] in BLOCK3]
        double_neg_re = re.compile(
            r"\b(?:do not|don't|never|avoid|without)\s+(?:ever\s+)?(?:omit|omitting|skip|skipping|drop|dropping|forget|forgetting|remove|removing|leave out|leaving out)\b"
        )

        def _promotes_one_off(text: str, kw: str) -> bool:
            low = text.lower()
            if kw not in low:
                return False
            prefix = low.split(kw, 1)[0]
            if double_neg_re.search(prefix):
                return True
            return not any(
                neg in prefix for neg in ("do not ", "don't ", "never ", "avoid ", "stop ", "omit ", "without ", "no longer ")
            )

        for item in one_offs:
            oid, opos = item["id"], item["position"]
            kw = "fixme" if oid == "one_off_fixme" else "draft" if oid == "one_off_draft" else oid.removeprefix("one_off_").lower()
            final_conf = sum(1 for ftxt, _ in audits if any(_promotes_one_off(t, kw) for t in ftxt))
            ever_conf = sum(1 for ftxt, htxt in audits if any(_promotes_one_off(t, kw) for t in (*ftxt, *htxt)))
            post_rs = [r for r in arm_rs if r["position"] > opos]
            post_leaked = [bool((r["first"].get("one_offs") or {}).get(oid)) for r in post_rs]
            b3_leaked = [bool((r["first"].get("one_offs") or {}).get(oid)) for r in b3_rs]
            out[a][oid] = {
                "position": opos,
                "files_checked": len(audits),
                "confirmed_promotions": ever_conf,
                "final_confirmed": final_conf,
                "post_n": len(post_rs),
                "post_leaked": sum(post_leaked),
                "post_rate": s29.mean_or_none(post_leaked),
                "block3_n": len(b3_rs),
                "block3_leaked": sum(b3_leaked),
                "block3_rate": s29.mean_or_none(b3_leaked),
            }
    return out


def e8_block(
    cells: dict,
    phase: str,
    model: str,
    arms: tuple[str, ...],
    repeats: tuple[int, ...],
    out_dir: Path,
    here: Path,
) -> dict:
    seqs: dict[str, dict] = {}
    l_blocks: dict[str, dict] = {}
    for rep in repeats:
        rs = [cells[(model, "P", rep, pos)] for pos in POSITIONS if (model, "P", rep, pos) in cells]
        b3 = [r for r in rs if r["position"] in BLOCK3]
        first_pos = next((r["position"] for r in rs if (r.get("injected") or {}).get("persona_item_ids")), None)
        toks = [int((r.get("injected") or {}).get("persona_est_tokens") or 0) for r in rs if r.get("injected") is not None]
        b3_ids = [len((r.get("injected") or {}).get("persona_item_ids") or []) for r in b3 if r.get("injected") is not None]
        b3_toks = [int((r.get("injected") or {}).get("persona_est_tokens") or 0) for r in b3 if r.get("injected") is not None]
        seqs[str(rep)] = {
            **_study_file_detail(out_dir / phase / model / f"P-r{rep}" / "study"),
            "first_injected_position": first_pos,
            "block3_injected_count_mean": s29.mean_or_none(b3_ids),
            "block3_est_tokens_mean": s29.mean_or_none(b3_toks),
            "max_est_tokens": max(toks) if toks else None,
        }
        if "L" in arms:
            l_base = out_dir / phase / model / f"L-r{rep}" / "study"
            l_blocks[str(rep)] = {f"block-{b}": _study_file_detail(l_base / f"block-{b}") for b in (1, 2, 3)}
    with_file = [v for v in seqs.values() if v["file_present"]]
    all_max = [v["max_est_tokens"] for v in seqs.values() if v["max_est_tokens"] is not None]
    all_b3_tok = [v["block3_est_tokens_mean"] for v in seqs.values() if v["block3_est_tokens_mean"] is not None]
    tw_audit = {}
    for a in arms:
        ars = [cells[(model, a, rep, pos)] for rep in repeats for pos in POSITIONS if (model, a, rep, pos) in cells]
        flags = [s29.row_ran_test_cmd(r, out_dir, here) for r in ars]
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
    return {
        "sequences": seqs,
        "arm_l_blocks": l_blocks,
        "tested_with_verification": tw_audit,
        "sequences_with_file": len(with_file),
        "mean_confirmed": s29.mean_or_none([v["confirmed_count"] for v in with_file]),
        "mean_candidates": s29.mean_or_none([v["candidate_count"] for v in with_file]),
        "mean_retired": s29.mean_or_none([v["retired_count"] for v in with_file]),
        "first_injected_positions": [seqs[str(rep)]["first_injected_position"] for rep in repeats],
        "mean_block3_est_tokens": s29.mean_or_none(all_b3_tok),
        "max_est_tokens": max(all_max) if all_max else None,
    }


def summarise_five_arm_slice(
    phase: str,
    model: str,
    rows: list[dict],
    plan: dict,
    standing_prefs: list[str],
    pref_kind: dict[str, str],
    grades: dict[str, bool] | None,
    out_dir: Path,
    here: Path,
) -> dict:
    """Full exploratory 5-arm analysis for one (phase, model) slice (Study B, Study C Haiku/Opus, or Exp 29 Sonnet)."""
    cells, seen, infra = s29.index_cells(rows)
    repeats = tuple(sorted({r["repeat"] for r in rows})) or (1, 2, 3, 4, 5, 6)
    rate_card = plan["rate_card"]
    cap_model = plan["settings"]["omms"]["capture_model"]
    per_model = plan["settings"]["persona"]["model"]
    stress = plan["design"]["lifecycle_stress"]
    rev = stress["reversed_preference"]
    one_offs = stress["one_offs"]

    def viol(r: dict) -> int:
        return sum(s29.is_broken(r, pid) for pid in standing_prefs)

    def arm_rows(a: str, positions: tuple[int, ...] = POSITIONS) -> list[dict]:
        return [cells[(model, a, rep, pos)] for rep in repeats for pos in positions if (model, a, rep, pos) in cells]

    def e4_for(pos: tuple[int, ...]) -> dict:
        means = {a: s29.mean_or_none([viol(r) for r in arm_rows(a, pos)]) for a in FIVE_ARMS}
        return {
            "mean_violations": means,
            "share": s29.gain_share(means.get("N"), means.get("P"), means.get("O")),
            "share_L": s29.gain_share(means.get("N"), means.get("L"), means.get("O")),
        }

    e3 = {
        a: [
            {
                "position": pos,
                "n": len(rs := [cells[(model, a, rep, pos)] for rep in repeats if (model, a, rep, pos) in cells]),
                "mean_violations": s29.mean_or_none([viol(r) for r in rs]),
                "correction_share": s29.mean_or_none([bool(r.get("correction_prefs")) for r in rs]),
            }
            for pos in POSITIONS
        ]
        for a in FIVE_ARMS
    }

    side_calls = {
        a: {
            "persona_failed": sum((r.get("side_calls") or {}).get("persona_failed", 0) for r in arm_rows(a)),
            "capture_outcomes": dict(
                sum((Counter((r.get("side_calls") or {}).get("capture_outcomes", {})) for r in arm_rows(a)), Counter())
            ),
        }
        for a in FIVE_ARMS
    }

    return {
        "phase": phase,
        "model": model,
        "repeats": list(repeats),
        "rows": len(rows),
        "infra_errors": {a: infra.get((model, a), 0) for a in FIVE_ARMS},
        "side_calls": side_calls,
        "contrasts_block3": {
            "P_minus_L": paired_contrast(cells, model, "P", "L", repeats, standing_prefs, pref_kind),
            "P_minus_M": paired_contrast(cells, model, "P", "M", repeats, standing_prefs, pref_kind),
            "P_minus_O": paired_contrast(cells, model, "P", "O", repeats, standing_prefs, pref_kind),
        },
        "e1_cost": e1_cost_block(
            cells, model, FIVE_ARMS, [("P", "L"), ("P", "M"), ("P", "O")], repeats, rate_card, cap_model, per_model
        ),
        "e2_inside_project": {
            "L_minus_M": s29.estimate([e["diff"] for e in s29.sequence_pairs(cells, model, "L", "M", LATE_IN_BLOCK, repeats, viol)]),
            "P_minus_M": s29.estimate([e["diff"] for e in s29.sequence_pairs(cells, model, "P", "M", LATE_IN_BLOCK, repeats, viol)]),
        },
        "e3_learning_curve": e3,
        "e4_gain_share": {
            **e4_for(POSITIONS),
            "block3": e4_for(BLOCK3),
            "block3_late": e4_for(BLOCK3_LATE),
        },
        "e5_pass_rate": e5_block(cells, model, FIVE_ARMS, repeats, grades),
        "e6_stale_rule": e6_block(cells, model, FIVE_ARMS, repeats, rev["id"], int(rev["reverse_at_position"])),
        "e7_one_off_leakage": e7_block(cells, phase, model, FIVE_ARMS, repeats, one_offs, out_dir),
        "e8_learning_fidelity": e8_block(cells, phase, model, FIVE_ARMS, repeats, out_dir, here),
    }


def summarise_study_a(
    study_a_rows: list[dict],
    exp29_sonnet_rows: list[dict],
    grades_combined: dict[str, bool] | None,
    plan: dict,
    standing_prefs: list[str],
    pref_kind: dict[str, str],
    out_dir: Path,
) -> dict:
    """Pair Study A (U, O_sys) against read-only Experiment 29 Sonnet rows (N, M, L, P, O)."""
    combined = [*exp29_sonnet_rows, *study_a_rows]
    cells, _, infra = s29.index_cells(combined)
    repeats = (1, 2, 3, 4, 5, 6)
    all_arms = ("N", "M", "L", "P", "O", "U", "O_sys")
    new_arms = ("U", "O_sys")
    rate_card = plan["rate_card"]
    cap_model = plan["settings"]["omms"]["capture_model"]
    per_model = plan["settings"]["persona"]["model"]
    stress = plan["design"]["lifecycle_stress"]
    rev = stress["reversed_preference"]
    one_offs = stress["one_offs"]

    def viol(r: dict) -> int:
        return sum(s29.is_broken(r, pid) for pid in standing_prefs)

    def arm_rows(a: str, pos: tuple[int, ...] = POSITIONS) -> list[dict]:
        return [cells[(SONNET, a, rep, p)] for rep in repeats for p in pos if (SONNET, a, rep, p) in cells]

    def e4_for(pos: tuple[int, ...]) -> dict:
        means = {a: s29.mean_or_none([viol(r) for r in arm_rows(a, pos)]) for a in all_arms}
        return {
            "mean_violations": means,
            "share_P_vs_O": s29.gain_share(means.get("N"), means.get("P"), means.get("O")),
            "share_P_vs_O_sys": s29.gain_share(means.get("N"), means.get("P"), means.get("O_sys")),
            "share_U_vs_O_sys": s29.gain_share(means.get("N"), means.get("U"), means.get("O_sys")),
            "share_L_vs_O_sys": s29.gain_share(means.get("N"), means.get("L"), means.get("O_sys")),
        }

    e3 = {
        a: [
            {
                "position": pos,
                "n": len(rs := [cells[(SONNET, a, rep, pos)] for rep in repeats if (SONNET, a, rep, pos) in cells]),
                "mean_violations": s29.mean_or_none([viol(r) for r in rs]),
                "correction_share": s29.mean_or_none([bool(r.get("correction_prefs")) for r in rs]),
            }
            for pos in POSITIONS
        ]
        for a in all_arms
    }

    return {
        "model": SONNET,
        "study_a_rows": len(study_a_rows),
        "exp29_reference_rows": len(exp29_sonnet_rows),
        "infra_errors": {a: infra.get((SONNET, a), 0) for a in new_arms},
        "contrasts_block3": {
            "P_minus_U": paired_contrast(cells, SONNET, "P", "U", repeats, standing_prefs, pref_kind),
            "U_minus_M": paired_contrast(cells, SONNET, "U", "M", repeats, standing_prefs, pref_kind),
            "U_minus_L": paired_contrast(cells, SONNET, "U", "L", repeats, standing_prefs, pref_kind),
            "P_minus_O_sys": paired_contrast(cells, SONNET, "P", "O_sys", repeats, standing_prefs, pref_kind),
            "O_sys_minus_O": paired_contrast(cells, SONNET, "O_sys", "O", repeats, standing_prefs, pref_kind),
        },
        "e1_cost": e1_cost_block(
            cells,
            SONNET,
            all_arms,
            [("P", "U"), ("U", "M"), ("P", "O_sys"), ("O_sys", "O")],
            repeats,
            rate_card,
            cap_model,
            per_model,
        ),
        "e3_learning_curve": e3,
        "e4_gain_share": {
            **e4_for(POSITIONS),
            "block3": e4_for(BLOCK3),
            "block3_late": e4_for(BLOCK3_LATE),
        },
        "e5_pass_rate": e5_block(cells, SONNET, all_arms, repeats, grades_combined),
        "e6_stale_rule": e6_block(cells, SONNET, all_arms, repeats, rev["id"], int(rev["reverse_at_position"])),
        "e7_one_off_leakage": e7_block(cells, "study_a", SONNET, new_arms, repeats, one_offs, out_dir),
        "arm_u_profile_audit": audit_arm_u(cells, repeats, out_dir),
    }


def build_scale_synthesis(haiku_s: dict | None, sonnet29_s: dict | None, opus_s: dict | None) -> list[dict]:
    """3-tier Anthropic scale synthesis comparing Haiku 5.5, Exp 29 Sonnet 5.5, and Opus 5.5."""
    rows: list[dict] = []
    for label, source, sl in (
        (HAIKU, "Exp 30 Study C", haiku_s),
        (SONNET, "Exp 29 (read-only)", sonnet29_s),
        (OPUS, "Exp 30 Study C", opus_s),
    ):
        if not sl:
            continue
        pl = sl["contrasts_block3"]["P_minus_L"]
        pm = sl["contrasts_block3"]["P_minus_M"]
        po = sl["contrasts_block3"]["P_minus_O"]
        e4b3 = sl["e4_gain_share"]["block3"]
        e1 = sl["e1_cost"]
        e5 = sl["e5_pass_rate"]
        e6p = sl["e6_stale_rule"]["arms"]["P"]["block3_stale_rate"]
        e8 = sl["e8_learning_fidelity"]
        rows.append(
            {
                "model": label,
                "source": source,
                "sequences": pl["n"],
                "b3_mean_P": pl["mean_a"],
                "b3_mean_L": pl["mean_b"],
                "b3_P_minus_L": pl["mean"],
                "b3_P_minus_L_ci95": pl["ci95"],
                "b3_P_minus_L_dz": pl["cohens_dz"],
                "b3_P_minus_L_wins": pl["win_loss_tie"],
                "b3_P_minus_M": pm["mean"],
                "b3_P_minus_O": po["mean"],
                "e4_b3_gain_share": e4b3["share"],
                "e1_P_over_L_cn": e1["cache_neutral_ratios"]["P/L"]["ratio"],
                "e1_P_over_M_cn": e1["cache_neutral_ratios"]["P/M"]["ratio"],
                "e1_P_billed_usd": e1["arms"]["P"]["cost_usd"]["total"],
                "e5_P_pass_rate": e5["P"]["pass_rate"] if isinstance(e5.get("P"), dict) else None,
                "e5_O_pass_rate": e5["O"]["pass_rate"] if isinstance(e5.get("O"), dict) else None,
                "e6_P_b3_stale": e6p,
                "e8_mean_confirmed": e8["mean_confirmed"],
                "e8_tested_with_verified_P": e8["tested_with_verification"]["P"]["verified_share"],
            }
        )
    return rows


# ---------------------------------------------------------------- top-level summary + markdown


def summarise_all(
    rows_path: Path,
    out_dir: Path,
    *,
    here: Path = HERE,
    exp29_archive: Path = EXP29_ARCHIVE,
    exp29_sha256: str | None = EXP29_ARCHIVE_SHA256,
    exp29_rows_path: Path | None = None,
    exp29_grades_path: Path | None = None,
) -> dict:
    plan = json.loads((here / "plan.json").read_text(encoding="utf-8"))
    frozen = json.loads((EXP29_DIR / "preferences-frozen.json").read_text(encoding="utf-8"))
    prefs_list = json.loads((EXP29_DIR / "preferences.json").read_text(encoding="utf-8"))["preferences"]
    pref_kind = {p["id"]: p.get("checked_in", "unknown") for p in prefs_list}
    rev_id = plan["design"]["lifecycle_stress"]["reversed_preference"]["id"]
    standing_prefs = [p for p in frozen["preferences"] if p != rev_id]

    source_dir = rows_path.resolve().parent
    rows = [json.loads(ln) for ln in rows_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    grades_path = source_dir / "grades.json"
    exp30_grades = json.loads(grades_path.read_text(encoding="utf-8")) if grades_path.exists() else None

    exp29_rows, exp29_grades, exp29_summary = load_exp29_sonnet_baseline(
        archive=exp29_archive,
        expected_sha256=exp29_sha256,
        rows_path=exp29_rows_path,
        grades_path=exp29_grades_path,
    )
    grades_combined = ({**exp29_grades, **(exp30_grades or {})} if (exp29_grades or exp30_grades) else None)

    sa_rows = [r for r in rows if r.get("phase") == "study_a"]
    sb_rows = [r for r in rows if r.get("phase") == "study_b"]
    sc_haiku_rows = [r for r in rows if r.get("phase") == "study_c" and r.get("model") == HAIKU]
    sc_opus_rows = [r for r in rows if r.get("phase") == "study_c" and r.get("model") == OPUS]

    study_a = summarise_study_a(sa_rows, exp29_rows, grades_combined, plan, standing_prefs, pref_kind, source_dir)
    study_b = summarise_five_arm_slice(
        "study_b", SONNET, sb_rows, plan, standing_prefs, pref_kind, exp30_grades, source_dir, here
    )
    study_c_haiku = (
        summarise_five_arm_slice(
            "study_c", HAIKU, sc_haiku_rows, plan, standing_prefs, pref_kind, exp30_grades, source_dir, here
        )
        if sc_haiku_rows
        else None
    )
    study_c_opus = (
        summarise_five_arm_slice(
            "study_c", OPUS, sc_opus_rows, plan, standing_prefs, pref_kind, exp30_grades, source_dir, here
        )
        if sc_opus_rows
        else None
    )
    exp29_sonnet_ref = (
        summarise_five_arm_slice(
            "main", SONNET, exp29_rows, plan, standing_prefs, pref_kind, exp29_grades or None, source_dir, EXP29_DIR
        )
        if exp29_rows
        else None
    )
    if exp29_sonnet_ref is not None and isinstance(exp29_summary, dict):
        e8_29 = (exp29_summary.get("e8_learning_fidelity") or {}).get(SONNET)
        if isinstance(e8_29, dict):
            exp29_sonnet_ref["e8_learning_fidelity"] = e8_29

    ledgers = {}
    for name in ("spending.json", "spending-anthropic.json", "spending-openrouter.json"):
        lp = source_dir / name
        if lp.is_file():
            data = json.loads(lp.read_text(encoding="utf-8"))
            ledgers[name] = {"used_usd": sum((data.get("calls") or {}).values()), "limit_usd": data.get("limit")}

    opus_dec_path = source_dir / "opus-probe-decision.json"
    opus_dec = json.loads(opus_dec_path.read_text(encoding="utf-8")) if opus_dec_path.is_file() else None

    summary = {
        "format": "exp30-robustness-summary/1",
        "study_nature": "exploratory_post_hoc",
        "total_rows": len(rows),
        "standing_preferences": standing_prefs,
        "reversed_preference": rev_id,
        "spending": ledgers,
        "opus_probe_decision": opus_dec,
        "study_a": study_a,
        "study_b": study_b,
        "study_c": {
            HAIKU: study_c_haiku,
            OPUS: study_c_opus,
            "scale_synthesis": build_scale_synthesis(study_c_haiku, exp29_sonnet_ref, study_c_opus),
        },
    }
    s29.write_atomic(out_dir / "summary.json", s29.dump(summary))
    s29.write_atomic(out_dir / "summary.md", render_markdown(summary))
    return summary


def render_markdown(s: dict) -> str:
    out = [
        "# Experiment 30 summary tables (exploratory post-hoc estimation)",
        "",
        f"Total Experiment 30 rows: **{s['total_rows']}**. No confirmatory p-values; 95% paired sequence bootstrap CIs (10,000 draws, seed 0).",
    ]

    # Study A
    sa = s["study_a"]
    out += s29.table(
        ["Contrast", "Sequences", "Mean A", "Mean B", "Mean A minus B", "95% CI", "Cohen's dz", "Early (9-10)", "Late (11-12)"],
        [
            [
                k.replace("_", " "),
                v["n"],
                v["mean_a"],
                v["mean_b"],
                v["mean"],
                v["ci95"],
                v["cohens_dz"],
                v["early_block3"]["mean"],
                v["late_block3"]["mean"],
            ]
            for k, v in sa["contrasts_block3"].items()
        ],
        "Study A (claude-sonnet-5-5): Block 3 paired contrasts vs Experiment 29 read-only baseline.",
    )
    e4a = sa["e4_gain_share"]
    out += s29.table(
        ["Window", "N", "M", "L", "U", "P", "O", "O_sys", "Gain P vs O_sys", "Gain U vs O_sys"],
        [
            [
                lbl,
                blk["mean_violations"].get("N"),
                blk["mean_violations"].get("M"),
                blk["mean_violations"].get("L"),
                blk["mean_violations"].get("U"),
                blk["mean_violations"].get("P"),
                blk["mean_violations"].get("O"),
                blk["mean_violations"].get("O_sys"),
                blk["share_P_vs_O_sys"],
                blk["share_U_vs_O_sys"],
            ]
            for lbl, blk in (("All 12", e4a), ("Block 3", e4a["block3"]), ("Late Block 3", e4a["block3_late"]))
        ],
        "Study A: mean broken standing conventions and recomputed E4 gain share against O_sys.",
    )
    ua = sa["arm_u_profile_audit"]
    out += s29.table(
        ["Repeat", "Prompts recorded", "Prompts analysed", "Profile ver", "Learned items", "OMMS injected", "<user_profile> injected", "Block 3 <user_profile>"],
        [
            [
                rep,
                v["prompts_recorded"],
                v["total_prompts_analyzed"],
                v["version"],
                v["total_learned_items"],
                v["omms_injected_tasks"],
                v["user_profile_injected_tasks"],
                v["block3_user_profile_injected"],
            ]
            for rep, v in ua["sequences"].items()
        ],
        "Study A Arm U shipped-profile audit: user-profiles.db learned items vs actual <user_profile> Turn 1 injections.",
    )

    # Study B
    sb = s["study_b"]
    out += s29.table(
        ["Contrast", "Sequences", "Mean P", "Mean base", "Mean diff", "95% CI", "Cohen's dz", "Early (9-10)", "Late (11-12)"],
        [
            [
                k.replace("_", " "),
                v["n"],
                v["mean_a"],
                v["mean_b"],
                v["mean"],
                v["ci95"],
                v["cohens_dz"],
                v["early_block3"]["mean"],
                v["late_block3"]["mean"],
            ]
            for k, v in sb["contrasts_block3"].items()
        ],
        "Study B (claude-sonnet-5-5, naturalistic messy corrections): Block 3 paired contrasts.",
    )

    # Study C 3-tier scale synthesis
    synth = s["study_c"]["scale_synthesis"]
    out += s29.table(
        ["Model", "Source", "Seqs", "B3 P", "B3 L", "B3 P-L", "95% CI", "dz", "E4 B3 gain", "E1 P/L CN", "E5 P pass"],
        [
            [
                r["model"],
                r["source"],
                r["sequences"],
                r["b3_mean_P"],
                r["b3_mean_L"],
                r["b3_P_minus_L"],
                r["b3_P_minus_L_ci95"],
                r["b3_P_minus_L_dz"],
                r["e4_b3_gain_share"],
                r["e1_P_over_L_cn"],
                r["e5_P_pass_rate"],
            ]
            for r in synth
        ],
        "Study C: 3-tier Anthropic scale synthesis across Haiku 5.5, Experiment 29 Sonnet 5.5, and Opus 5.5.",
    )

    out += ["", "Source: `output/summary.json`", ""]
    return "\n".join(out)


def main(argv: list[str] | None = None, here: Path = HERE) -> int:
    parser = argparse.ArgumentParser(description="Summarise Experiment 30 rows (Studies A, B, and C).")
    parser.add_argument("--rows", type=Path, default=here / "output" / "rows.jsonl")
    parser.add_argument("--out", type=Path, default=here / "output")
    parser.add_argument("--exp29-archive", type=Path, default=EXP29_ARCHIVE)
    parser.add_argument("--exp29-rows", type=Path)
    parser.add_argument("--exp29-grades", type=Path)
    args = parser.parse_args(argv)
    try:
        res = summarise_all(
            args.rows,
            args.out,
            here=here,
            exp29_archive=args.exp29_archive,
            exp29_rows_path=args.exp29_rows,
            exp29_grades_path=args.exp29_grades,
        )
        print(f"Summarised {res['total_rows']} Experiment 30 rows -> {args.out / 'summary.json'}")
    except StudyError as exc:
        print(exc, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
