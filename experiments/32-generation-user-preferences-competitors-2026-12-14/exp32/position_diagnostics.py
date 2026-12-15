"""Read-only per-position store diagnostics for OMMS, claude-mem, and Hindsight."""

from __future__ import annotations

import json
import sqlite3
import urllib.error
import urllib.parse
from pathlib import Path
from typing import Any

from exp32 import host_utils


def snapshot_omms_preferences(seq_dir: Path) -> dict[str, Any]:
    """Read confirmed OMMS user-preference rule count from scratch HOME without mutating stores."""
    data_dir = seq_dir / "home" / ".omms" / "data"
    prefs_file = data_dir / "user-preferences.json"
    ev_file = data_dir / "user-preferences-evidence.json"
    confirmed_count = 0
    candidate_count = 0
    source: str | None = None

    # OMMS 7.16.1 writes the rules as Markdown; the JSON names below never exist in this release.
    md_file = data_dir / "user-preferences.md"
    if md_file.is_file():
        try:
            section = ""
            for line in md_file.read_text(encoding="utf-8").splitlines():
                if line.startswith("## "):
                    section = line[3:].strip().lower()
                elif line.startswith("- ["):
                    if section == "confirmed":
                        confirmed_count += 1
                    elif section == "candidates":
                        candidate_count += 1
            source = "home/.omms/data/user-preferences.md"
        except OSError:
            pass

    if source is None and prefs_file.is_file():
        try:
            payload = json.loads(prefs_file.read_text(encoding="utf-8"))
            rules_list = payload.get("rules") if isinstance(payload, dict) else None
            if isinstance(rules_list, list):
                confirmed_count = sum(
                    1
                    for r in rules_list
                    if isinstance(r, dict)
                    and str(r.get("status") or "confirmed").lower() in ("confirmed", "active")
                )
                candidate_count = sum(
                    1
                    for r in rules_list
                    if isinstance(r, dict)
                    and str(r.get("status") or "").lower() in ("candidate", "pending")
                )
                source = "home/.omms/data/user-preferences.json"
        except (OSError, json.JSONDecodeError):
            pass

    if source is None and ev_file.is_file():
        try:
            ev = json.loads(ev_file.read_text(encoding="utf-8"))
            if isinstance(ev, dict):
                if isinstance(ev.get("confirmedCount"), int):
                    confirmed_count = int(ev["confirmedCount"])
                    source = "home/.omms/data/user-preferences-evidence.json"
                elif isinstance(ev.get("confirmed"), list):
                    confirmed_count = len(ev["confirmed"])
                    source = "home/.omms/data/user-preferences-evidence.json"
                elif isinstance(ev.get("rules"), list):
                    confirmed_count = sum(
                        1
                        for r in ev["rules"]
                        if isinstance(r, dict) and str(r.get("status") or "").lower() == "confirmed"
                    )
                    source = "home/.omms/data/user-preferences-evidence.json"
        except (OSError, json.JSONDecodeError):
            pass

    return {
        "confirmed_rule_count": confirmed_count,
        "candidate_rule_count": candidate_count,
        "source": source,
    }


def snapshot_claude_mem_store(data_dir: Path) -> dict[str, Any]:
    """Read total stored observations and session summaries from scratch `claude-mem.db`."""
    db_path = data_dir / "claude-mem.db"
    if not db_path.is_file():
        return {"stored_memories_count": 0, "observations_count": 0, "summaries_count": 0}
    try:
        con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
        try:
            tables = {
                str(r[0])
                for r in con.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()
            }
            obs_cnt = (
                int(con.execute("SELECT COUNT(*) FROM observations").fetchone()[0])
                if "observations" in tables
                else 0
            )
            sum_cnt = (
                int(con.execute("SELECT COUNT(*) FROM session_summaries").fetchone()[0])
                if "session_summaries" in tables
                else 0
            )
            return {
                "stored_memories_count": obs_cnt + sum_cnt,
                "observations_count": obs_cnt,
                "summaries_count": sum_cnt,
            }
        finally:
            con.close()
    except sqlite3.Error:
        return {"stored_memories_count": None, "observations_count": None, "summaries_count": None}


def _collect_page_names(nodes: Any, out: list[str]) -> None:
    if not isinstance(nodes, list):
        return
    for node in nodes:
        if not isinstance(node, dict):
            continue
        kind = str(node.get("kind") or "").lower()
        name = str(node.get("name") or node.get("title") or node.get("id") or "").strip()
        if kind == "page" and name:
            out.append(name)
        elif not kind and name and ("content" in node or "source_query" in node):
            out.append(name)
        children = node.get("children")
        if isinstance(children, list):
            _collect_page_names(children, out)


def snapshot_hindsight_bank(
    base_url: str,
    bank_id: str,
    *,
    timeout: float = 10.0,
) -> dict[str, Any]:
    """Query live local Hindsight API for bank memory count and pages present before daemon stop."""
    root = base_url.rstrip("/")
    quoted_bank = urllib.parse.quote(bank_id, safe="")
    stored_count: int | None = None
    pages_names: list[str] = []

    try:
        code, stats = host_utils._http_json_request(
            f"{root}/v1/default/banks/{quoted_bank}/stats",
            method="GET",
            timeout=timeout,
        )
        if code == 200 and isinstance(stats, dict):
            for key in ("total_nodes", "total_memories", "total_facts", "memories_count", "node_count"):
                if isinstance(stats.get(key), int):
                    stored_count = int(stats[key])
                    break
            if stored_count is None:
                by_type = stats.get("nodes_by_fact_type")
                if isinstance(by_type, dict):
                    stored_count = sum(int(v) for v in by_type.values() if isinstance(v, int))
    except (OSError, urllib.error.URLError, ValueError):
        pass

    for suffix in ("/pages/tree", "/mental-models"):
        try:
            code, payload = host_utils._http_json_request(
                f"{root}/v1/default/banks/{quoted_bank}{suffix}",
                method="GET",
                timeout=timeout,
            )
            if code != 200:
                continue
            if isinstance(payload, list):
                _collect_page_names(payload, pages_names)
            elif isinstance(payload, dict):
                for key in ("nodes", "tree", "items", "pages", "mental_models"):
                    if isinstance(payload.get(key), list):
                        _collect_page_names(payload[key], pages_names)
            if pages_names:
                break
        except (OSError, urllib.error.URLError, ValueError):
            continue

    dedup_pages = list(dict.fromkeys(pages_names))
    return {
        "bank_id": bank_id,
        "stored_memories_count": stored_count,
        "pages_present_count": len(dedup_pages),
        "pages_present": dedup_pages,
    }
