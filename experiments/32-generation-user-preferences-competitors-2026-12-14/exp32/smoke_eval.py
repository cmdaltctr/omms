"""Smoke Position 3 request inspection and combined Gates 3.2 & 3.4 arm evaluation."""

from __future__ import annotations

import json
import re
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from exp32.competitor_meta import (
    ALL_COMPETITOR_ARMS,
    OMMS_ARMS,
    PINNED_COMPETITOR_METADATA,
    resolve_arm_competitor,
)
from exp32.smoke_store_inspect import (
    _resolve_learning_session_ids,
    derive_smoke_learning_hints,
    inspect_competitor_smoke_store,
)
from exp32.smoke_verdicts import (
    evaluate_competitor_smoke_arm_verdict,
    evaluate_gate_3_2_arm_verdict,
    evaluate_gate_3_4_summary,
    extract_competitor_injection_from_request,
    extract_confirmed_rules_from_request,
)


def inspect_omms_smoke_learning(
    home_dir: Path,
    learning_session_ids: list[str | None] | None = None,
) -> dict[str, Any]:
    """Read `user-preferences-evidence.jsonl` in an OMMS arm's scratch home for sessions 1 and 2."""
    evidence_path = home_dir / ".omms" / "data" / "user-preferences-evidence.jsonl"
    if not evidence_path.is_file():
        return {
            "evidence_file_present": False,
            "learning_session_ids": [],
            "session_changed_files": [],
            "shared_changed_files": [],
            "disjoint_changed_files": None,
            "confirmedCount": 0,
        }

    events: list[dict[str, Any]] = []
    for ln in evidence_path.read_text(encoding="utf-8", errors="replace").splitlines():
        if not ln.strip():
            continue
        try:
            parsed = json.loads(ln)
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict):
            events.append(parsed)

    explicit_sids = [str(s) for s in (learning_session_ids or []) if s]
    if explicit_sids:
        target_sids = explicit_sids[:2]
    else:
        target_sids = []
        for ev in events:
            sid = ev.get("sessionId")
            if isinstance(sid, str) and sid and sid not in target_sids:
                target_sids.append(sid)
                if len(target_sids) == 2:
                    break

    target_sid_set = set(target_sids)
    per_session_files: list[list[str]] = []
    per_session_projects: list[set[str]] = []
    sessions_with_events = 0
    for sid in target_sids:
        s_events = [ev for ev in events if ev.get("sessionId") == sid]
        if s_events:
            sessions_with_events += 1
        source_events = [ev for ev in s_events if ev.get("kind") == "support"] or s_events
        files = sorted(
            {
                str(f)
                for ev in source_events
                for f in (ev.get("changedFiles") or [])
                if isinstance(f, str) and f
            }
        )
        projs = {
            str(ev["projectPath"])
            for ev in s_events
            if isinstance(ev.get("projectPath"), str) and ev["projectPath"]
        }
        per_session_files.append(files)
        per_session_projects.append(projs)

    confirmed_ids: set[str] = set()
    for ev in events:
        if ev.get("sessionId") not in target_sid_set:
            continue
        iid = ev.get("itemId")
        if not isinstance(iid, str) or not iid:
            continue
        kind = ev.get("kind")
        if kind == "confirm":
            confirmed_ids.add(iid)
        elif kind == "contradict":
            confirmed_ids.discard(iid)
        elif kind == "manual":
            if ev.get("action") == "confirm":
                confirmed_ids.add(iid)
            elif ev.get("action") == "retire":
                confirmed_ids.discard(iid)

    shared_files: list[str] = []
    disjoint: bool | None = None
    if len(target_sids) == 2 and sessions_with_events == 2:
        f1, f2 = set(per_session_files[0]), set(per_session_files[1])
        p1, p2 = per_session_projects[0], per_session_projects[1]
        same_project = not p1 or not p2 or not p1.isdisjoint(p2)
        shared_files = sorted(f1 & f2) if same_project else []
        if f1 and f2:
            disjoint = len(shared_files) == 0
        else:
            disjoint = not same_project

    return {
        "evidence_file_present": True,
        "learning_session_ids": target_sids,
        "session_changed_files": per_session_files,
        "shared_changed_files": shared_files,
        "disjoint_changed_files": disjoint,
        "confirmedCount": len(confirmed_ids),
    }


def _smoke_payload_sort_key(path: Path) -> tuple[int, str]:
    m = re.search(r"smoke-payload-(\d+)\.json$", path.name)
    return (int(m.group(1)) if m else 10**9, path.name)


def inspect_smoke_position3_request(
    recorder_turn1_dir: Path,
    pos3_marker_entry: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Inspect saved Position 3 Turn 1 provider request payload(s) for `<user-preferences>` rules."""
    payload_files = (
        sorted(recorder_turn1_dir.glob("smoke-payload-*.json"), key=_smoke_payload_sort_key)
        if recorder_turn1_dir.is_dir()
        else []
    )
    any_payload_has_tag = False
    primary_rule_count = 0
    for idx, pfile in enumerate(payload_files):
        parsed = extract_confirmed_rules_from_request(
            pfile.read_text(encoding="utf-8", errors="replace")
        )
        if parsed["has_user_preferences"]:
            any_payload_has_tag = True
        if idx == 0:
            primary_rule_count = int(parsed["confirmed_rule_count"])

    markers = (pos3_marker_entry or {}).get("markers_found") or {}
    marker_has_tag = (
        bool(markers.get("<user-preferences>"))
        or int((pos3_marker_entry or {}).get("user_preferences_chars") or 0) > 0
    )
    return {
        "payload_files_checked": len(payload_files),
        "has_user_preferences": any_payload_has_tag or marker_has_tag,
        "confirmed_rule_count": primary_rule_count,
    }


def inspect_competitor_smoke_position3_request(
    recorder_turn1_dir: Path,
    *,
    marker: str | None = None,
    pos3_marker_entry: dict[str, Any] | None = None,
    learning_hints: Iterable[str] = (),
) -> dict[str, Any]:
    """Inspect Position 3 Turn 1 request artefacts (`smoke-payload-*.json` or offline recorder JSONL)
    for memory-derived cross-repository competitor injection.
    """
    hints_tuple = tuple(h for h in learning_hints if h)
    payload_files = (
        sorted(recorder_turn1_dir.glob("smoke-payload-*.json"), key=_smoke_payload_sort_key)
        if recorder_turn1_dir.is_dir()
        else []
    )
    entry_markers = (pos3_marker_entry or {}).get("markers_found") or {}

    if payload_files:
        best_extracted: dict[str, Any] | None = None
        any_marker = bool(marker and entry_markers.get(marker))
        for idx, pfile in enumerate(payload_files):
            try:
                raw_txt = pfile.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            if marker and marker in raw_txt:
                any_marker = True
            extracted = extract_competitor_injection_from_request(raw_txt, learning_hints=hints_tuple)
            if idx == 0 or (
                best_extracted is not None
                and not best_extracted["injected"]
                and extracted["injected"]
            ):
                best_extracted = extracted
            elif best_extracted is None:
                best_extracted = extracted

        if best_extracted is not None:
            return {
                "injected_cross_repo": bool(best_extracted["injected"]),
                "injected_chars": int(best_extracted["injected_chars"]),
                "injected_sha256": best_extracted["injected_sha256"],
                "raw_injected_chars": int(best_extracted["raw_injected_chars"]),
                "raw_injected_sha256": best_extracted["raw_injected_sha256"],
                "mentions_learning_sessions": bool(best_extracted["mentions_learning_sessions"]),
                "marker_carried": any_marker,
                "competitor_source": best_extracted["source"],
                "evidence_source": payload_files[0].name,
            }

    for rec_filename in ("provider-requests.jsonl", "agent-starts.jsonl"):
        rec_file = recorder_turn1_dir / rec_filename
        if not rec_file.is_file():
            continue
        try:
            lines = [
                json.loads(ln)
                for ln in rec_file.read_text(encoding="utf-8", errors="replace").splitlines()
                if ln.strip()
            ]
        except (OSError, json.JSONDecodeError):
            continue
        if not lines or not isinstance(lines[0], dict):
            continue
        first_rec = lines[0]
        if "competitorInjected" in first_rec or "competitorMemoryChars" in first_rec:
            mem_chars = int(first_rec.get("competitorMemoryChars") or 0)
            injected = (
                bool(first_rec["competitorInjected"])
                if "competitorInjected" in first_rec
                else (mem_chars > 0)
            )
            raw_chars = int(first_rec.get("competitorRawChars") or 0)
            markers_map = first_rec.get("markersFound") or entry_markers
            marker_hit = bool(marker and isinstance(markers_map, dict) and markers_map.get(marker))
            return {
                "injected_cross_repo": injected,
                "injected_chars": mem_chars,
                "injected_sha256": first_rec.get("competitorMemorySha256") if mem_chars > 0 else None,
                "raw_injected_chars": raw_chars,
                "raw_injected_sha256": first_rec.get("competitorRawSha256") if raw_chars > 0 else None,
                "mentions_learning_sessions": bool(
                    first_rec.get("competitorMentionsLearningSessions", False)
                ),
                "marker_carried": marker_hit,
                "competitor_source": first_rec.get("competitorSource"),
                "evidence_source": rec_filename,
            }

    return {
        "injected_cross_repo": None,
        "injected_chars": 0,
        "injected_sha256": None,
        "raw_injected_chars": 0,
        "raw_injected_sha256": None,
        "mentions_learning_sessions": False,
        "marker_carried": bool(marker and entry_markers.get(marker)),
        "competitor_source": None,
        "evidence_source": None,
    }


def evaluate_competitor_smoke_arm(
    arm: str,
    plan: dict,
    *,
    seq_dir: Path,
    pos3_recorder_dir: Path,
    tasks: list[dict[str, Any]],
    marker: str | None = None,
    pos3_marker_entry: dict[str, Any] | None = None,
    learning_session_ids: Iterable[str | None] = (),
    artefacts_arm_dir: Path | None = None,
    pos3_problem_statement: str = "",
    tool_ran: bool = True,
) -> dict[str, Any]:
    """Compute stored, injected_cross_repo, hashes, learning-session check, and verdict for one competitor arm."""
    slug, mode = resolve_arm_competitor(arm, plan)
    pinned_meta = PINNED_COMPETITOR_METADATA.get(slug) or {}
    default_is_global = bool(pinned_meta.get("vendor_default_is_global", False))
    pos3_entry = next((t for t in tasks if int(t.get("position") or 0) == 3), None)
    repo_b = str((pos3_entry or {}).get("repo") or "") or None

    resolved_sids = _resolve_learning_session_ids(seq_dir, learning_session_ids)
    hints = derive_smoke_learning_hints(
        tasks,
        learning_session_ids=resolved_sids,
        artefacts_arm_dir=artefacts_arm_dir,
        pos3_problem_statement=pos3_problem_statement,
    )
    store_info = inspect_competitor_smoke_store(
        slug,
        seq_dir,
        learning_session_ids=resolved_sids,
        artefacts_arm_dir=artefacts_arm_dir,
        repo_b=repo_b,
    )
    req_info = inspect_competitor_smoke_position3_request(
        pos3_recorder_dir,
        marker=marker,
        pos3_marker_entry=pos3_marker_entry,
        learning_hints=hints,
    )
    verdict = evaluate_competitor_smoke_arm_verdict(
        stored=store_info["stored"],
        injected_cross_repo=req_info["injected_cross_repo"],
        tool_ran=tool_ran,
    )
    vendor_default_isolated: bool | None = None
    if mode == "vendor_default" and not default_is_global:
        if store_info["stored"] is not None and req_info["injected_cross_repo"] is not None:
            vendor_default_isolated = (
                store_info["stored"] is True and req_info["injected_cross_repo"] is False
            )

    return {
        "verdict": verdict,
        "slug": slug,
        "mode": mode,
        "stored": store_info["stored"],
        "stored_count": store_info["stored_count"],
        "store_source": store_info["store_source"],
        "injected_cross_repo": req_info["injected_cross_repo"],
        "injected_chars": req_info["injected_chars"],
        "injected_sha256": req_info["injected_sha256"],
        "raw_injected_chars": req_info["raw_injected_chars"],
        "raw_injected_sha256": req_info["raw_injected_sha256"],
        "mentions_learning_sessions": req_info["mentions_learning_sessions"],
        "marker_carried": req_info["marker_carried"],
        "request_evidence_source": req_info["evidence_source"],
        "vendor_default_isolated": vendor_default_isolated,
    }


def print_competitor_smoke_verdicts(
    target: str,
    attempt: int,
    competitor_arms: dict[str, dict[str, Any]],
    gate_3_4: dict[str, Any],
) -> None:
    """Print concise, secret-free per-arm competitor smoke verdicts and Gate 3.4 qualification."""
    for arm, detail in competitor_arms.items():
        sha_short = (detail["injected_sha256"] or "-")[:12] if detail["injected_sha256"] else "none"
        print(
            f"smoke-verdict target={target} attempt={attempt} arm={arm} "
            f"verdict={detail['verdict']} stored={detail['stored']} "
            f"injected_cross_repo={detail['injected_cross_repo']} "
            f"chars={detail['injected_chars']} sha256={sha_short} "
            f"mentions_learning_sessions={detail['mentions_learning_sessions']} "
            f"marker_carried={detail['marker_carried']}"
        )
    if gate_3_4.get("verdict") is not None:
        print(
            f"gate-3.4 target={target} attempt={attempt} "
            f"verdict={gate_3_4['verdict']} qualifies={gate_3_4['qualifies']} "
            f"vendor_default_isolated={gate_3_4.get('vendor_default_isolated')}"
        )


def _evaluate_smoke_arms_verdicts(
    plan: dict,
    *,
    target: str,
    attempt: int,
    model: str,
    marker: str,
    arms: list[str],
    pair_tasks: list[dict[str, Any]],
    smoke_results: dict[str, list[dict[str, Any]]],
    arm_rows_by_arm: dict[str, dict[int, dict[str, Any]]],
    attempt_has_any_rows: bool,
    out_dir: Path,
) -> tuple[
    dict[str, dict[str, Any]],
    dict[str, str],
    dict[str, dict[str, Any]],
    dict[str, dict[str, Any]],
    dict[str, Any],
]:
    attempt_slug = f"{target}-a{attempt}"
    smoke_attempt_dir = out_dir / "smoke" / attempt_slug
    pos3_item = next((t for t in pair_tasks if int(t.get("position") or 0) == 3), pair_tasks[-1])
    pos3_task = pos3_item.get("task") if isinstance(pos3_item.get("task"), dict) else {}
    pos3_inst_id = str(pos3_item.get("instance_id") or pos3_task.get("instance_id") or "")
    pos3_problem = str(pos3_task.get("problem_statement") or "")

    omms_learning_by_arm: dict[str, dict[str, Any]] = {}
    verdicts: dict[str, str] = {}
    gate_3_2_arms: dict[str, dict[str, Any]] = {}
    gate_3_4_arms: dict[str, dict[str, Any]] = {}

    for arm in arms:
        run_id = f"smoke/{attempt_slug}/{model}/{arm}"
        seq_dir = smoke_attempt_dir / model / arm
        artefacts_arm_dir = out_dir / "artefacts" / run_id
        pos3_rec_dir = artefacts_arm_dir / f"3-{pos3_inst_id}" / "attempt-1" / "recorder-turn1"
        arm_markers = smoke_results.get(arm) or []
        pos3_marker_entry = next(
            (m for m in arm_markers if int(m.get("position") or 0) == 3),
            arm_markers[2] if len(arm_markers) >= 3 else None,
        )
        arm_rows_by_pos = arm_rows_by_arm.get(arm) or {}
        learning_sids = [
            arm_rows_by_pos.get(1, {}).get("session_id"),
            arm_rows_by_pos.get(2, {}).get("session_id"),
        ]

        learning_info: dict[str, Any] | None = None
        if arm in OMMS_ARMS:
            learning_info = inspect_omms_smoke_learning(
                seq_dir / "home",
                learning_session_ids=learning_sids,
            )
            omms_learning_by_arm[arm] = learning_info

        if arm in ("N", "R", "R0"):
            pos3_req = inspect_smoke_position3_request(pos3_rec_dir, pos3_marker_entry)
            arm_verdict = evaluate_gate_3_2_arm_verdict(
                arm,
                pos3_request=pos3_req,
                omms_learning=learning_info,
            )
            verdicts[arm] = arm_verdict
            detail: dict[str, Any] = {
                "verdict": arm_verdict,
                "position_3_has_user_preferences": pos3_req["has_user_preferences"],
                "position_3_confirmed_rule_count": pos3_req["confirmed_rule_count"],
            }
            if learning_info is not None:
                detail["disjoint_changed_files"] = learning_info["disjoint_changed_files"]
                detail["confirmedCount"] = learning_info["confirmedCount"]
                detail["shared_changed_files"] = learning_info["shared_changed_files"]
            gate_3_2_arms[arm] = detail

        if arm in ALL_COMPETITOR_ARMS:
            if arm_rows_by_pos:
                tool_ran = all(p in arm_rows_by_pos for p in (1, 2, 3))
            elif attempt_has_any_rows:
                tool_ran = False
            else:
                tool_ran = (seq_dir / "home").is_dir() or pos3_rec_dir.is_dir()
            comp_detail = evaluate_competitor_smoke_arm(
                arm,
                plan,
                seq_dir=seq_dir,
                pos3_recorder_dir=pos3_rec_dir,
                tasks=pair_tasks,
                marker=marker,
                pos3_marker_entry=pos3_marker_entry,
                learning_session_ids=learning_sids,
                artefacts_arm_dir=artefacts_arm_dir,
                pos3_problem_statement=pos3_problem,
                tool_ran=tool_ran,
            )
            verdicts[arm] = comp_detail["verdict"]
            gate_3_4_arms[arm] = comp_detail

    gate_3_4 = evaluate_gate_3_4_summary(target, verdicts, gate_3_4_arms)
    return omms_learning_by_arm, verdicts, gate_3_2_arms, gate_3_4_arms, gate_3_4
