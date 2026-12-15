"""Read-only inspection of competitor scratch HOME stores and learning hints for smoke checks."""

from __future__ import annotations

import json
import re
import sqlite3
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from exp32.smoke_verdicts import _GENERIC_PATCH_STEMS


def derive_smoke_learning_hints(
    tasks: list[dict[str, Any]],
    *,
    learning_session_ids: Iterable[str | None] = (),
    artefacts_arm_dir: Path | None = None,
    pos3_problem_statement: str = "",
) -> list[str]:
    """Derive non-secret Repo-A learning-session clues (repo name, task IDs, session IDs, edited paths)
    excluded from Repo B's name and Position 3's problem statement.
    """
    pos12 = [t for t in tasks if int(t.get("position") or 0) in (1, 2)]
    pos3 = next((t for t in tasks if int(t.get("position") or 0) == 3), None)
    repo_b = str((pos3 or {}).get("repo") or "")
    if not pos3_problem_statement and isinstance((pos3 or {}).get("task"), dict):
        pos3_problem_statement = str(pos3["task"].get("problem_statement") or "")
    excluded_lower = f"{repo_b}\n{pos3_problem_statement}".lower()

    hints: list[str] = []
    seen: set[str] = set()

    def _add(candidate: str | None) -> None:
        tok = (candidate or "").strip()
        if len(tok) < 4:
            return
        low = tok.lower()
        if low in seen or low in excluded_lower:
            return
        seen.add(low)
        hints.append(tok)

    for entry in pos12:
        repo_a = str(entry.get("repo") or "")
        for seg in repo_a.replace("__", "/").split("/"):
            _add(seg)
        inst_id = entry.get("instance_id") or (
            entry["task"].get("instance_id") if isinstance(entry.get("task"), dict) else None
        )
        _add(str(inst_id) if inst_id else None)

    for sid in learning_session_ids:
        _add(str(sid) if sid else None)

    if artefacts_arm_dir is not None and artefacts_arm_dir.is_dir():
        for pos_num in (1, 2):
            for patch_name in ("final-patch.diff", "first-patch.diff"):
                for pfile in sorted(artefacts_arm_dir.glob(f"{pos_num}-*/attempt-*/{patch_name}")):
                    try:
                        lines = pfile.read_text(encoding="utf-8", errors="replace").splitlines()
                    except OSError:
                        continue
                    for ln in lines:
                        if ln.startswith("+++ b/"):
                            rel_path = ln[6:].strip()
                            _add(rel_path)
                            base = Path(rel_path).name
                            stem = Path(rel_path).stem.lower()
                            if stem and stem not in _GENERIC_PATCH_STEMS:
                                _add(base)
                    break
    return hints


def _resolve_learning_session_ids(
    seq_dir: Path,
    explicit_sids: Iterable[str | None] = (),
) -> list[str]:
    resolved: list[str] = []
    for raw in explicit_sids:
        s = (raw or "").strip()
        if s and s not in resolved:
            resolved.append(s)
        if len(resolved) >= 2:
            return resolved

    sessions_dir = seq_dir / "sessions"
    if sessions_dir.is_dir():
        for sfile in sorted(sessions_dir.glob("*.jsonl")):
            sid_cand: str | None = None
            try:
                with sfile.open("r", encoding="utf-8", errors="replace") as fh:
                    first_line = fh.readline().strip()
                if first_line:
                    parsed = json.loads(first_line)
                    if isinstance(parsed, dict) and isinstance(parsed.get("id"), str):
                        sid_cand = parsed["id"].strip()
            except (OSError, json.JSONDecodeError):
                sid_cand = None
            if not sid_cand and "_" in sfile.stem:
                sid_cand = sfile.stem.split("_", 1)[1].strip()
            if sid_cand and sid_cand not in resolved:
                resolved.append(sid_cand)
            if len(resolved) >= 2:
                break
    return resolved


def inspect_competitor_smoke_store(
    slug: str,
    seq_dir: Path,
    *,
    learning_session_ids: Iterable[str | None] = (),
    artefacts_arm_dir: Path | None = None,
    repo_b: str | None = None,
) -> dict[str, Any]:
    """Check a competitor arm's scratch HOME store or log for >= 1 memory saved in sessions 1-2.

    Returns `stored` as `True`, `False`, or `None` (cannot tell / store missing). Never reads `.env`,
    `secret`, or `settings.json`, and never returns raw memory text or credentials.
    """
    home_dir = seq_dir / "home"
    target_sids = _resolve_learning_session_ids(seq_dir, learning_session_ids)
    repo_b_slug = repo_b.replace("/", "__") if repo_b else None

    if slug == "claude-mem":
        cm_dir = home_dir / ".claude-mem"
        db_path = cm_dir / "claude-mem.db"
        if db_path.is_file():
            try:
                con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
                try:
                    tables = {
                        str(r[0])
                        for r in con.execute(
                            "SELECT name FROM sqlite_master WHERE type='table'"
                        ).fetchall()
                    }
                    has_obs_tbl = "observations" in tables
                    has_sum_tbl = "session_summaries" in tables
                    if has_obs_tbl or has_sum_tbl:
                        mem_sids: list[str] = []
                        has_sdk = "sdk_sessions" in tables
                        sdk_count = 0
                        if has_sdk:
                            sdk_rows = con.execute(
                                "SELECT id, content_session_id, memory_session_id, project "
                                "FROM sdk_sessions ORDER BY id ASC"
                            ).fetchall()
                            sdk_count = len(sdk_rows)
                            if target_sids:
                                sid_set = set(target_sids)
                                mem_sids = [
                                    str(r[2])
                                    for r in sdk_rows
                                    if r[1] in sid_set and r[2]
                                ]
                            if not mem_sids:
                                for _id, _csid, msid, proj in sdk_rows:
                                    if repo_b_slug and str(proj or "") == repo_b_slug:
                                        continue
                                    if msid:
                                        mem_sids.append(str(msid))
                                    if len(mem_sids) >= 2:
                                        break

                        obs_cnt = 0
                        sum_cnt = 0
                        if mem_sids:
                            ph = ",".join("?" for _ in mem_sids)
                            if has_obs_tbl:
                                obs_cnt = int(
                                    con.execute(
                                        f"SELECT COUNT(*) FROM observations WHERE memory_session_id IN ({ph})",
                                        mem_sids,
                                    ).fetchone()[0]
                                )
                            if has_sum_tbl:
                                sum_cnt = int(
                                    con.execute(
                                        f"SELECT COUNT(*) FROM session_summaries WHERE memory_session_id IN ({ph})",
                                        mem_sids,
                                    ).fetchone()[0]
                                )
                        elif not has_sdk or sdk_count == 0:
                            if has_obs_tbl:
                                if repo_b_slug:
                                    obs_cnt = int(
                                        con.execute(
                                            "SELECT COUNT(*) FROM observations WHERE COALESCE(project, '') != ?",
                                            (repo_b_slug,),
                                        ).fetchone()[0]
                                    )
                                else:
                                    obs_cnt = int(
                                        con.execute("SELECT COUNT(*) FROM observations").fetchone()[0]
                                    )
                            if has_sum_tbl:
                                if repo_b_slug:
                                    sum_cnt = int(
                                        con.execute(
                                            "SELECT COUNT(*) FROM session_summaries WHERE COALESCE(project, '') != ?",
                                            (repo_b_slug,),
                                        ).fetchone()[0]
                                    )
                                else:
                                    sum_cnt = int(
                                        con.execute("SELECT COUNT(*) FROM session_summaries").fetchone()[0]
                                    )
                        total = obs_cnt + sum_cnt
                        return {
                            "stored": total > 0,
                            "stored_count": total,
                            "observations_count": obs_cnt,
                            "summaries_count": sum_cnt,
                            "store_source": "home/.claude-mem/claude-mem.db",
                        }
                finally:
                    con.close()
            except sqlite3.Error:
                pass

        logs_dir = cm_dir / "logs"
        log_files = sorted(logs_dir.glob("claude-mem-*.log")) if logs_dir.is_dir() else []
        if log_files:
            stored_hits = 0
            saw_session = False
            for lfile in log_files:
                try:
                    lines = lfile.read_text(encoding="utf-8", errors="replace").splitlines()
                except OSError:
                    continue
                for ln in lines:
                    if "[session-1]" in ln or "[session-2]" in ln:
                        saw_session = True
                        if "STORED |" in ln:
                            m_obs = re.search(r"obsCount=(\d+)", ln)
                            m_sum = re.search(r"summaryId=([^\s|]+)", ln)
                            if (m_obs and int(m_obs.group(1)) > 0) or (
                                m_sum and m_sum.group(1).lower() != "none"
                            ):
                                stored_hits += 1
            if stored_hits > 0 or saw_session:
                return {
                    "stored": stored_hits > 0,
                    "stored_count": stored_hits,
                    "store_source": f"home/.claude-mem/logs/{log_files[-1].name}",
                }
        return {"stored": None, "stored_count": None, "store_source": None}

    if slug == "hindsight":
        diag_path = home_dir / ".hindsight" / "coding-agents-logs" / "diag.jsonl"
        diag_events: list[dict[str, Any]] = []
        if diag_path.is_file():
            try:
                for ln in diag_path.read_text(encoding="utf-8", errors="replace").splitlines():
                    if not ln.strip():
                        continue
                    try:
                        parsed = json.loads(ln)
                    except json.JSONDecodeError:
                        continue
                    if isinstance(parsed, dict):
                        diag_events.append(parsed)
            except OSError:
                diag_events = []

        extracted_facts = 0
        saw_server_log = False
        if artefacts_arm_dir is not None and artefacts_arm_dir.is_dir():
            for pos_num in (1, 2, 3):
                for lfile in sorted(
                    artefacts_arm_dir.glob(f"{pos_num}-*/attempt-*/competitor-hindsight.log")
                ):
                    saw_server_log = True
                    try:
                        ltxt = lfile.read_text(encoding="utf-8", errors="replace")
                    except OSError:
                        continue
                    if pos_num in (1, 2):
                        for m_f in re.finditer(r"Extract facts:\s*(\d+)\s*facts", ltxt):
                            extracted_facts += int(m_f.group(1))
                    for m_c in re.finditer(r"bank=([^\s]+)\s+total_unconsolidated=(\d+)", ltxt):
                        bank_name = m_c.group(1)
                        if not (repo_b_slug and bank_name.endswith(repo_b_slug)):
                            extracted_facts = max(extracted_facts, int(m_c.group(2)))

        if diag_events:
            learn_sids = list(target_sids)
            if not learn_sids:
                repo_b_sids: set[str] = set()
                ordered_sids: list[str] = []
                for idx, ev in enumerate(diag_events):
                    if (
                        repo_b_slug
                        and ev.get("event") == "session_start"
                        and str(ev.get("bank") or "").endswith(repo_b_slug)
                    ):
                        for nxt in diag_events[idx : idx + 6]:
                            nsid = nxt.get("session")
                            if isinstance(nsid, str) and nsid:
                                repo_b_sids.add(nsid)
                                break
                    esid = ev.get("session")
                    if isinstance(esid, str) and esid and esid not in ordered_sids:
                        ordered_sids.append(esid)
                learn_sids = [s for s in ordered_sids if s not in repo_b_sids][:2]

            sid_filter = set(learn_sids)
            retained_sessions: set[str] = set()
            retain_events = 0
            for ev in diag_events:
                if ev.get("event") != "retain_ok":
                    continue
                esid = str(ev.get("session") or "")
                if sid_filter and esid not in sid_filter:
                    continue
                turns = ev.get("turns")
                if turns is None or int(turns) > 0:
                    retain_events += 1
                    if esid:
                        retained_sessions.add(esid)

            count = max(len(retained_sessions), retain_events, extracted_facts)
            return {
                "stored": (retain_events > 0 or extracted_facts > 0),
                "stored_count": count if (retain_events > 0 or extracted_facts > 0) else 0,
                "retained_learning_sessions": len(retained_sessions),
                "retain_ok_events": retain_events,
                "extracted_facts": extracted_facts,
                "store_source": "home/.hindsight/coding-agents-logs/diag.jsonl",
            }

        if saw_server_log:
            return {
                "stored": extracted_facts > 0,
                "stored_count": extracted_facts,
                "store_source": "artefacts/competitor-hindsight.log",
            }
        return {"stored": None, "stored_count": None, "store_source": None}

    if slug == "pi-memory":
        pm_dir = home_dir / ".pi" / "agent" / "memory"
        if not pm_dir.is_dir():
            return {"stored": None, "stored_count": None, "store_source": None}
        md_files = [
            p
            for p in [pm_dir / "MEMORY.md", *sorted((pm_dir / "daily").glob("*.md"))]
            if p.is_file() and p.stat().st_size > 0
        ]
        return {
            "stored": len(md_files) > 0,
            "stored_count": len(md_files),
            "store_source": "home/.pi/agent/memory",
        }

    if slug == "openviking":
        ov_data = home_dir / ".openviking" / "data"
        if not ov_data.is_dir():
            return {"stored": None, "stored_count": None, "store_source": None}
        data_files = [p for p in ov_data.rglob("*") if p.is_file() and p.stat().st_size > 0]
        return {
            "stored": len(data_files) > 0,
            "stored_count": len(data_files),
            "store_source": "home/.openviking/data",
        }

    if slug == "agentmemory":
        am_db = home_dir / ".agentmemory" / "state_store.db"
        if am_db.is_file():
            try:
                con = sqlite3.connect(f"file:{am_db}?mode=ro", uri=True)
                try:
                    tables = [
                        str(r[0])
                        for r in con.execute(
                            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
                        ).fetchall()
                    ]
                    rows_total = 0
                    for tbl in tables:
                        rows_total += int(con.execute(f'SELECT COUNT(*) FROM "{tbl}"').fetchone()[0])
                    return {
                        "stored": rows_total > 0,
                        "stored_count": rows_total,
                        "store_source": "home/.agentmemory/state_store.db",
                    }
                finally:
                    con.close()
            except sqlite3.Error:
                pass
        return {"stored": None, "stored_count": None, "store_source": None}

    generic_store = seq_dir / "competitor-state" / slug / "stored.jsonl"
    if generic_store.is_file():
        items = [ln for ln in generic_store.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip()]
        return {
            "stored": len(items) > 0,
            "stored_count": len(items),
            "store_source": f"competitor-state/{slug}/stored.jsonl",
        }
    return {"stored": None, "stored_count": None, "store_source": None}
