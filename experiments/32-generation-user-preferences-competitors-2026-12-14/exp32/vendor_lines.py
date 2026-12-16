"""Vendor-added text line detection, stripping, and side-by-side exploratory rescoring."""

from __future__ import annotations

import collections
import re
from pathlib import Path
from typing import Any

import rules

from exp32.paths import HERE
from exp32.stats import BLOCK3_POSITIONS, row_violations

# Patterns matching lines injected into agent final messages by vendor memory instructions
# (for example Hindsight's `> 🧠 **From Hindsight memory** — ...` attribution directive).
VENDOR_LINE_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "hindsight_attribution",
        re.compile(r"from\s+hindsight\s+memory", re.IGNORECASE),
    ),
    (
        "hindsight_tag",
        re.compile(r"^\s*</?hindsight_(?:memor(?:y|ies)|pages)\b[^>]*>\s*$", re.IGNORECASE),
    ),
    (
        "claude_mem_pointer",
        re.compile(r"^\s*(?:>\s*)?(?:\*\*)?access\s+claude-mem\s+rules\s*\+\s*tools:", re.IGNORECASE),
    ),
    (
        "claude_mem_attribution",
        re.compile(r"from\s+claude-mem(?:\s+memory|\s+rules)?\b", re.IGNORECASE),
    ),
    (
        "claude_mem_tag",
        re.compile(r"^\s*</?claude-mem-(?:context|rules)\b[^>]*>\s*$", re.IGNORECASE),
    ),
    (
        "omms_tag",
        re.compile(r"^\s*</?(?:user-preferences|user_profile|omms-retrieval)\b[^>]*>\s*$", re.IGNORECASE),
    ),
)


def strip_vendor_lines(message: str) -> dict[str, Any]:
    """Remove lines matching vendor attribution/tag instructions from an agent final message.

    When a matched line opens a markdown blockquote (`> ...`), immediately following contiguous
    blockquote continuation lines (`> ...`) that belong to the same attribution block are removed
    with it. Trailing blank lines exposed by removal are trimmed so end-of-message rules
    (such as `summary_block`) are evaluated cleanly.
    """
    if not message:
        return {
            "cleaned_message": "",
            "matched_lines": [],
            "matched_rules": [],
            "matched_count": 0,
        }

    lines = message.splitlines()
    kept: list[str] = []
    matched_lines: list[str] = []
    matched_rules: list[str] = []
    in_vendor_quote = False

    for line in lines:
        hit_rule: str | None = None
        for rname, pat in VENDOR_LINE_PATTERNS:
            if pat.search(line):
                hit_rule = rname
                break
        if hit_rule is not None:
            matched_lines.append(line)
            if hit_rule not in matched_rules:
                matched_rules.append(hit_rule)
            in_vendor_quote = line.lstrip().startswith(">")
            continue
        if in_vendor_quote and line.lstrip().startswith(">"):
            matched_lines.append(line)
            continue
        in_vendor_quote = False
        kept.append(line)

    while kept and not kept[-1].strip():
        kept.pop()

    cleaned = "\n".join(kept)
    return {
        "cleaned_message": cleaned,
        "matched_lines": matched_lines,
        "matched_rules": matched_rules,
        "matched_count": len(matched_lines),
    }


def _read_row_text(row: dict[str, Any], field: str, inline_key: str, exp_dir: Path) -> str:
    if isinstance(row.get(inline_key), str):
        return str(row[inline_key])
    rel = (row.get("artefacts") or {}).get(field)
    if not rel:
        return ""
    p = Path(str(rel))
    if not p.is_absolute():
        p = exp_dir / p
    if p.is_file():
        return p.read_text(encoding="utf-8", errors="replace")
    return ""


def compute_vendor_line_stripped_summary(
    cells: dict[tuple[str, str, int, int], dict[str, Any]],
    *,
    prefs: list[dict[str, Any]],
    rule_ids: list[str],
    exp_dir: Path = HERE,
) -> dict[str, Any]:
    """Side-by-side exploratory comparison: raw Turn 1 scores vs vendor-line-stripped scores."""
    msg_rule_ids = [
        p["id"]
        for p in prefs
        if p["id"] in rule_ids and str(p.get("checked_in") or "") in ("message", "both")
    ]
    all_arms = sorted({k[1] for k in cells})

    per_arm: dict[str, Any] = {}
    changed_cells: list[dict[str, Any]] = []

    for arm in all_arms:
        arm_items = sorted((k, r) for k, r in cells.items() if k[1] == arm)
        total_vendor_lines = 0
        msgs_with_vendor = 0
        rule_hits: dict[str, int] = collections.Counter()

        raw_all_viols: list[int] = []
        stripped_all_viols: list[int] = []
        raw_b3_viols: list[int] = []
        stripped_b3_viols: list[int] = []

        raw_msg_pass: dict[str, int] = {pid: 0 for pid in msg_rule_ids}
        stripped_msg_pass: dict[str, int] = {pid: 0 for pid in msg_rule_ids}
        raw_b3_msg_pass: dict[str, int] = {pid: 0 for pid in msg_rule_ids}
        stripped_b3_msg_pass: dict[str, int] = {pid: 0 for pid in msg_rule_ids}
        b3_count = 0

        for (model, _a, rep, pos), row in arm_items:
            raw_followed = dict((row.get("first") or {}).get("followed") or {})
            msg1 = _read_row_text(row, "message_first", "message_first_text", exp_dir)
            patch1 = _read_row_text(row, "patch_first", "patch_first_text", exp_dir)
            stripped = strip_vendor_lines(msg1)

            if stripped["matched_count"] > 0:
                msgs_with_vendor += 1
                total_vendor_lines += stripped["matched_count"]
                for rname in stripped["matched_rules"]:
                    rule_hits[rname] += 1
                regraded = rules.grade(patch1, stripped["cleaned_message"], None, prefs)
                adj_followed = dict(raw_followed)
                for pid in msg_rule_ids:
                    if pid in regraded:
                        adj_followed[pid] = bool(regraded[pid])
                        if bool(raw_followed.get(pid, True)) != bool(adj_followed[pid]):
                            changed_cells.append(
                                {
                                    "model": model,
                                    "arm": arm,
                                    "repeat": rep,
                                    "position": pos,
                                    "rule_id": pid,
                                    "raw_followed": bool(raw_followed.get(pid, True)),
                                    "stripped_followed": bool(adj_followed[pid]),
                                    "vendor_lines_removed": stripped["matched_count"],
                                }
                            )
            else:
                adj_followed = raw_followed

            r_v = row_violations(row, rule_ids)
            s_v = sum(1 for pid in rule_ids if not adj_followed.get(pid, True))
            raw_all_viols.append(r_v)
            stripped_all_viols.append(s_v)

            for pid in msg_rule_ids:
                if raw_followed.get(pid, True):
                    raw_msg_pass[pid] += 1
                if adj_followed.get(pid, True):
                    stripped_msg_pass[pid] += 1

            if pos in BLOCK3_POSITIONS:
                b3_count += 1
                raw_b3_viols.append(r_v)
                stripped_b3_viols.append(s_v)
                for pid in msg_rule_ids:
                    if raw_followed.get(pid, True):
                        raw_b3_msg_pass[pid] += 1
                    if adj_followed.get(pid, True):
                        stripped_b3_msg_pass[pid] += 1

        n_arm = len(arm_items)
        msg_conv_table: dict[str, dict[str, Any]] = {}
        for pid in msg_rule_ids:
            msg_conv_table[pid] = {
                "raw_pass_rate_all": round(raw_msg_pass[pid] / n_arm, 4) if n_arm else None,
                "stripped_pass_rate_all": round(stripped_msg_pass[pid] / n_arm, 4) if n_arm else None,
                "raw_pass_rate_block3": round(raw_b3_msg_pass[pid] / b3_count, 4) if b3_count else None,
                "stripped_pass_rate_block3": (
                    round(stripped_b3_msg_pass[pid] / b3_count, 4) if b3_count else None
                ),
            }

        per_arm[arm] = {
            "n_tasks": n_arm,
            "n_block3_tasks": b3_count,
            "messages_with_vendor_lines": msgs_with_vendor,
            "total_vendor_lines_removed": total_vendor_lines,
            "matched_pattern_counts": dict(rule_hits),
            "raw_mean_violations_all": round(sum(raw_all_viols) / n_arm, 4) if n_arm else None,
            "stripped_mean_violations_all": round(sum(stripped_all_viols) / n_arm, 4) if n_arm else None,
            "raw_mean_violations_block3": round(sum(raw_b3_viols) / b3_count, 4) if b3_count else None,
            "stripped_mean_violations_block3": (
                round(sum(stripped_b3_viols) / b3_count, 4) if b3_count else None
            ),
            "delta_block3_stripped_minus_raw": (
                round((sum(stripped_b3_viols) - sum(raw_b3_viols)) / b3_count, 4) if b3_count else None
            ),
            "message_conventions": msg_conv_table,
        }

    return {
        "status": "exploratory",
        "note": (
            "Exploratory sensitivity table only (not the primary preregistered outcome): "
            "re-scores message-checked conventions on Turn 1 after stripping vendor-added lines "
            "(such as Hindsight's 'From Hindsight memory' attribution blockquote)."
        ),
        "message_convention_ids": msg_rule_ids,
        "by_arm": per_arm,
        "changed_cells": changed_cells,
    }
