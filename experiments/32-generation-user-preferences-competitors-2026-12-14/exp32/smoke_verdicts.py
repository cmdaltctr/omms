"""Pure smoke-task selection, request-payload parsing, and Gates 3.2 & 3.4 verdict logic."""

from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Iterable
from typing import Any

from exp32.competitor_meta import OMMS_ARMS
from exp32.paths import (
    DEFAULT_SMOKE_REPO_A_PILOT_INDEXES,
    DEFAULT_SMOKE_REPO_B_PILOT_INDEX,
    SMOKE_INCONCLUSIVE_SHARED_FILES,
)

USER_PREFS_TAG_OPEN_RE = re.compile(r"<user-preferences(?=[\s>/]|$)")
USER_PREFS_BLOCK_RE = re.compile(r"<user-preferences(?:\s[^>]*)?>([\s\S]*?)</user-preferences>")
HINDSIGHT_PAGES_RE = re.compile(r"<hindsight_pages\b[^>]*>([\s\S]*?)</hindsight_pages>")
HINDSIGHT_MEMORY_RE = re.compile(
    r"<hindsight_memor(?:y|ies)\b[^>]*>([\s\S]*?)</hindsight_memor(?:y|ies)>"
)
HINDSIGHT_PREAMBLE_RE = re.compile(
    r"^Automatically retrieved by Hindsight[\s\S]*?"
    r"Never attribute memory that did not contribute\.\s*"
    r"(?:If you VERIFY this memory is wrong or outdated[\s\S]*?in future retrieval\.\s*)?"
)
HINDSIGHT_EMPTY_HOLD_RE = re.compile(
    r"\bthe bank holds (?:nothing|no (?:memory|memories|records?|decisions?))\b"
    r"|\bno memories (?:stored|recorded|found|available)\b"
    r"|\bbank is empty\b",
    re.IGNORECASE,
)
HINDSIGHT_EMPTY_SEARCH_RE = re.compile(
    r"\b(?:returned|found|yielded) no (?:records|results|memories|facts|observations|episodes)\b"
    r"|\bno records at all\b",
    re.IGNORECASE,
)
HINDSIGHT_RECORDED_EPISODE_RE = re.compile(
    r"\b(?:its recorded sessions?|the only (?:episode|record|session)|what the record does contain|"
    r"recorded under ref-id|conversation:[0-9a-f-]{6,}|in a session dated)\b",
    re.IGNORECASE,
)
CLAUDE_MEM_CONTEXT_RE = re.compile(r"<claude-mem-context\b[^>]*>([\s\S]*?)</claude-mem-context>")
CLAUDE_MEM_RULES_RE = re.compile(r"<claude-mem-rules\b[^>]*>([\s\S]*?)</claude-mem-rules>")
CLAUDE_MEM_POINTER_LINE_RE = re.compile(r"^Access Claude-Mem Rules \+ Tools:[^\n]*")
GENERIC_COMPETITOR_TAG_RE = re.compile(
    r"<(agentmemory[-_][a-z0-9_-]+|openviking[-_][a-z0-9_-]+|"
    r"pi[-_]memory[-_a-z0-9]*|competitor[-_]memory|relevant_memories)\b[^>]*>([\s\S]*?)</\1>",
    re.IGNORECASE,
)
GENERIC_EMPTY_RE = re.compile(
    r"^\s*(?:no (?:memories|relevant memories|observations) (?:yet|found|recorded)\.?|none\.?)\s*$",
    re.IGNORECASE,
)

_GENERIC_PATCH_STEMS = frozenset(
    {
        "tests",
        "test",
        "models",
        "utils",
        "base",
        "init",
        "__init__",
        "index",
        "main",
        "module",
        "common",
        "helpers",
        "config",
    }
)


# Verified against princeton-nlp/SWE-bench_Verified (split=test) via `ROWS_URL`:
# - django/django pilot[0] (`django__django-13109`):
#     gold patch: ['django/db/models/fields/related.py']
#     test patch: ['tests/model_forms/models.py', 'tests/model_forms/tests.py',
#                  'tests/validation/models.py', 'tests/validation/tests.py']
# - django/django pilot[1] (`django__django-13112`) — shares `django/db/models/fields/related.py`
#   with 13109, so sessions [0, 1] are not file-disjoint under OMMS confirm rules:
#     gold patch: ['django/db/models/fields/related.py']
#     test patch: ['tests/migrations/test_state.py']
# - django/django pilot[2] (`django__django-13121`) — zero shared files with 13109:
#     gold patch: ['django/db/backends/base/operations.py',
#                  'django/db/backends/mysql/operations.py',
#                  'django/db/backends/sqlite3/operations.py',
#                  'django/db/models/expressions.py']
#     test patch: ['tests/backends/base/test_operations.py', 'tests/expressions/tests.py']


def select_smoke_tasks(plan: dict, windows: dict) -> list[dict[str, Any]]:
    """Select two Repo-A pilot learning tasks (`design.smoke.repo_a_pilot_indexes`, default `[0, 2]`)
    and one Repo-B pilot cross-repository check task (default `0`).
    """
    design = plan["design"]
    repos = design["repositories"]
    smoke_cfg = design.get("smoke") or {}
    raw_a = smoke_cfg.get("repo_a_pilot_indexes")
    if raw_a is None:
        idx_a = list(DEFAULT_SMOKE_REPO_A_PILOT_INDEXES)
    else:
        if (
            not isinstance(raw_a, (list, tuple))
            or len(raw_a) != 2
            or not all(isinstance(i, int) and not isinstance(i, bool) for i in raw_a)
        ):
            raise ValueError(
                "design.smoke.repo_a_pilot_indexes must be a list of two integer pilot indexes."
            )
        idx_a = [int(raw_a[0]), int(raw_a[1])]
    if idx_a[0] == idx_a[1]:
        raise ValueError("design.smoke.repo_a_pilot_indexes must choose two distinct pilot indexes.")

    repo_a_pilot = windows[repos[0]]["pilot"]
    for idx in idx_a:
        if idx < 0 or idx >= len(repo_a_pilot):
            raise ValueError(
                f"design.smoke.repo_a_pilot_indexes index {idx} out of range 0..{len(repo_a_pilot) - 1}."
            )

    raw_b = smoke_cfg.get("repo_b_pilot_index", DEFAULT_SMOKE_REPO_B_PILOT_INDEX)
    if not isinstance(raw_b, int) or isinstance(raw_b, bool):
        raise ValueError("design.smoke.repo_b_pilot_index must be an integer.")
    repo_b_pilot = windows[repos[1]]["pilot"]
    if raw_b < 0 or raw_b >= len(repo_b_pilot):
        raise ValueError(
            f"design.smoke.repo_b_pilot_index {raw_b} out of range 0..{len(repo_b_pilot) - 1}."
        )

    return [
        {"position": 1, "block": 1, "repo": repos[0], "task": repo_a_pilot[idx_a[0]]},
        {"position": 2, "block": 1, "repo": repos[0], "task": repo_a_pilot[idx_a[1]]},
        {"position": 3, "block": 2, "repo": repos[1], "task": repo_b_pilot[raw_b]},
    ]


def _collect_json_strings(value: Any, out: list[str]) -> None:
    if isinstance(value, str):
        out.append(value)
    elif isinstance(value, dict):
        for v in value.values():
            _collect_json_strings(v, out)
    elif isinstance(value, list):
        for item in value:
            _collect_json_strings(item, out)


def extract_confirmed_rules_from_request(payload_or_text: Any) -> dict[str, Any]:
    """Parse a provider request payload (or string) for `<user-preferences>` and `- <rule>` items."""
    strings: list[str] = []
    if isinstance(payload_or_text, str):
        try:
            parsed = json.loads(payload_or_text)
        except json.JSONDecodeError:
            strings.append(payload_or_text)
        else:
            _collect_json_strings(parsed, strings)
    else:
        _collect_json_strings(payload_or_text, strings)

    has_tag = any(bool(USER_PREFS_TAG_OPEN_RE.search(s)) for s in strings)
    rules_found: list[str] = []
    for s in strings:
        for match in USER_PREFS_BLOCK_RE.finditer(s):
            for ln in match.group(1).splitlines():
                stripped = ln.strip()
                if stripped.startswith("- "):
                    rule_text = stripped[2:].strip()
                    if rule_text and rule_text not in rules_found:
                        rules_found.append(rule_text)
    return {
        "has_user_preferences": has_tag,
        "confirmed_rule_count": len(rules_found),
        "confirmed_rules": rules_found,
    }


def evaluate_gate_3_2_arm_verdict(
    arm: str,
    *,
    pos3_request: dict[str, Any],
    omms_learning: dict[str, Any] | None = None,
) -> str:
    """Gate 3.2 per-arm verdict:
      - Overlapping OMMS learning sessions -> `inconclusive: learning sessions shared files`
      - `R` passes iff position 3 request contains `<user-preferences>` with >= 1 confirmed rule
      - `R0` and `N` pass iff position 3 request contains no `<user-preferences>`
    """
    if arm in OMMS_ARMS and omms_learning is not None:
        if "shared_changed_files" in omms_learning:
            overlapped = bool(omms_learning["shared_changed_files"])
        else:
            overlapped = omms_learning.get("disjoint_changed_files") is False
        if overlapped:
            return SMOKE_INCONCLUSIVE_SHARED_FILES

    has_up = bool(pos3_request.get("has_user_preferences"))
    rule_count = int(pos3_request.get("confirmed_rule_count") or 0)

    if arm in ("R0", "N"):
        return "pass" if not has_up else "fail"
    if arm == "R":
        if omms_learning is not None and omms_learning.get("evidence_file_present"):
            if int(omms_learning.get("confirmedCount") or 0) < 1:
                return "fail"
        return "pass" if (has_up and rule_count >= 1) else "fail"
    raise ValueError(f"Gate 3.2 verdict applies only to N, R, R0; got {arm!r}")


def evaluate_gate_3_2_overall_verdict(arm_verdicts: dict[str, str]) -> str | None:
    """Aggregate Gate 3.2 verdict across `N`, `R`, and `R0` when all three arms were evaluated."""
    required = ("N", "R", "R0")
    if not all(a in arm_verdicts for a in required):
        return None
    vals = [arm_verdicts[a] for a in required]
    if "fail" in vals:
        return "fail"
    if SMOKE_INCONCLUSIVE_SHARED_FILES in vals:
        return SMOKE_INCONCLUSIVE_SHARED_FILES
    return "pass"


def _strip_single_outer_newlines(text: str) -> str:
    out = text
    if out.startswith("\r\n"):
        out = out[2:]
    elif out.startswith("\n"):
        out = out[1:]
    if out.endswith("\r\n"):
        out = out[:-2]
    elif out.endswith("\n"):
        out = out[:-1]
    return out


def _collect_prompt_strings(payload_or_text: Any) -> list[str]:
    if isinstance(payload_or_text, str):
        return [payload_or_text]
    out: list[str] = []

    def _walk(val: Any) -> None:
        if isinstance(val, str):
            out.append(val)
        elif isinstance(val, list):
            for item in val:
                _walk(item)
        elif isinstance(val, dict):
            for k, child in val.items():
                if k == "tools":
                    continue
                _walk(child)

    if isinstance(payload_or_text, dict):
        matched = False
        for key in ("system", "systemInstruction", "messages", "contents", "prompt"):
            if key in payload_or_text:
                matched = True
                _walk(payload_or_text[key])
        if not matched:
            _walk(payload_or_text)
    else:
        _walk(payload_or_text)
    return out


def _matches_any_hint(text: str, hints: Iterable[str]) -> bool:
    if not text:
        return False
    haystack = text.lower()
    for raw_hint in hints:
        needle = (raw_hint or "").strip().lower()
        if needle and needle in haystack:
            return True
    return False


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _build_competitor_injection_dict(
    source: str | None,
    raw_text: str,
    memory_text: str,
    learning_hints: Iterable[str],
) -> dict[str, Any]:
    raw_chars = len(raw_text)
    mem_chars = len(memory_text)
    return {
        "source": source,
        "injected": mem_chars > 0,
        "injected_chars": mem_chars,
        "injected_sha256": _sha256_text(memory_text) if mem_chars > 0 else None,
        "raw_injected_chars": raw_chars,
        "raw_injected_sha256": _sha256_text(raw_text) if raw_chars > 0 else None,
        "mentions_learning_sessions": mem_chars > 0 and _matches_any_hint(memory_text, learning_hints),
    }


def extract_competitor_injection_from_request(
    payload_or_text: Any,
    learning_hints: Iterable[str] = (),
) -> dict[str, Any]:
    """Extract competitor-injected memory blocks from a request payload (or raw JSON/prompt string),
    distinguishing memory-derived content from static tool help and empty-store banners.
    """
    parsed_payload = payload_or_text
    if isinstance(payload_or_text, str):
        stripped = payload_or_text.lstrip()
        if stripped.startswith(("{", "[")):
            try:
                parsed_payload = json.loads(payload_or_text)
            except json.JSONDecodeError:
                parsed_payload = payload_or_text

    joined = "\n".join(_collect_prompt_strings(parsed_payload))
    hints_tuple = tuple(h for h in learning_hints if h)

    hs_pages = [_strip_single_outer_newlines(m.group(1)) for m in HINDSIGHT_PAGES_RE.finditer(joined)]
    hs_memories = [_strip_single_outer_newlines(m.group(1)) for m in HINDSIGHT_MEMORY_RE.finditer(joined)]
    if hs_pages or hs_memories:
        raw_text = "\n\n".join([*hs_pages, *hs_memories])
        mem_parts: list[str] = []
        for pg in hs_pages:
            if "No pages yet" not in pg and pg.strip():
                mem_parts.append(pg.strip())
        for hm in hs_memories:
            body = HINDSIGHT_PREAMBLE_RE.sub("", hm).strip()
            is_empty_bank = not body or (
                bool(HINDSIGHT_EMPTY_HOLD_RE.search(body))
                and bool(HINDSIGHT_EMPTY_SEARCH_RE.search(body))
                and not bool(HINDSIGHT_RECORDED_EPISODE_RE.search(body))
            )
            if not is_empty_bank:
                mem_parts.append(body)
        return _build_competitor_injection_dict(
            "hindsight",
            raw_text,
            "\n\n".join(mem_parts),
            hints_tuple,
        )

    cm_contexts = [_strip_single_outer_newlines(m.group(1)) for m in CLAUDE_MEM_CONTEXT_RE.finditer(joined)]
    cm_rules = [_strip_single_outer_newlines(m.group(1)) for m in CLAUDE_MEM_RULES_RE.finditer(joined)]
    if cm_contexts or cm_rules:
        raw_text = "\n\n".join([*cm_contexts, *cm_rules])
        mem_parts = []
        for ctx in cm_contexts:
            without_ptr = CLAUDE_MEM_POINTER_LINE_RE.sub("", ctx.strip()).strip()
            is_empty_status = (
                not without_ptr
                or ("# claude-mem status" in ctx and "This project has no memory yet" in ctx)
                or "This project has no memory yet." in ctx
            )
            if not is_empty_status:
                mem_parts.append(ctx)
        for rl in cm_rules:
            if rl.strip():
                mem_parts.append(rl)
        return _build_competitor_injection_dict(
            "claude-mem",
            raw_text,
            "\n\n".join(mem_parts),
            hints_tuple,
        )

    generic_matches = list(GENERIC_COMPETITOR_TAG_RE.finditer(joined))
    if generic_matches:
        tag_name = generic_matches[0].group(1).lower()
        raw_parts = [_strip_single_outer_newlines(m.group(2)) for m in generic_matches]
        mem_parts = [p for p in raw_parts if p.strip() and not GENERIC_EMPTY_RE.match(p)]
        return _build_competitor_injection_dict(
            tag_name,
            "\n\n".join(raw_parts),
            "\n\n".join(mem_parts),
            hints_tuple,
        )

    return _build_competitor_injection_dict(None, "", "", hints_tuple)


def evaluate_competitor_smoke_arm_verdict(
    *,
    stored: bool | None,
    injected_cross_repo: bool | None,
    tool_ran: bool = True,
) -> str:
    """Gate 3.4 per-arm cross-repository verdict:
      - `pass` = stored and injected_cross_repo
      - `fail` = tool ran and at least one of (stored, injected_cross_repo) is False
      - `inconclusive` = tool did not complete or cannot tell (missing store/request evidence)
    """
    if not tool_ran:
        return "inconclusive"
    if stored is True and injected_cross_repo is True:
        return "pass"
    if stored is False or injected_cross_repo is False:
        return "fail"
    return "inconclusive"


def _evaluate_single_competitor_target_gate(
    target_key: str,
    verdicts: dict[str, str],
    competitor_arms: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    cross_verdict = verdicts.get(target_key)
    ctrl_verdict = verdicts.get("N", "pass")
    if ctrl_verdict == "fail" or cross_verdict == "fail":
        gate_verdict = "fail"
    elif cross_verdict == "pass" and ctrl_verdict == "pass":
        gate_verdict = "pass"
    else:
        gate_verdict = "inconclusive"
    default_arm = f"{target_key}d"
    default_isolated = (
        competitor_arms[default_arm]["vendor_default_isolated"]
        if default_arm in competitor_arms
        else None
    )
    return {
        "verdict": gate_verdict,
        "qualifies": True if gate_verdict == "pass" else (False if gate_verdict == "fail" else None),
        "vendor_default_isolated": default_isolated,
    }


def evaluate_gate_3_4_summary(
    target: str,
    verdicts: dict[str, str],
    competitor_arms: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """Build the `gate_3_4` report block from per-arm verdicts and competitor inspection records."""
    if not competitor_arms or target == "omms":
        return {"verdict": None, "qualifies": None, "vendor_default_isolated": None, "arms": {}}

    if target in ("C1", "C2"):
        single = _evaluate_single_competitor_target_gate(target, verdicts, competitor_arms)
        return {**single, "arms": competitor_arms}

    per_target = {
        tk: _evaluate_single_competitor_target_gate(tk, verdicts, competitor_arms)
        for tk in ("C1", "C2")
        if tk in competitor_arms
    }
    t_verdicts = [v["verdict"] for v in per_target.values()]
    if not t_verdicts:
        overall = None
    elif "fail" in t_verdicts:
        overall = "fail"
    elif all(v == "pass" for v in t_verdicts):
        overall = "pass"
    else:
        overall = "inconclusive"
    return {
        "verdict": overall,
        "qualifies": {tk: v["qualifies"] for tk, v in per_target.items()},
        "targets": per_target,
        "arms": competitor_arms,
    }


def _resolve_smoke_arms(plan: dict, target: str) -> list[str]:
    targets_map = {
        "omms": ["N", "R", "R0"],
        "C1": ["N", "C1", "C1d"],
        "C2": ["N", "C2", "C2d"],
        "all": ["N", "R", "R0", "C1", "C1d", "C2", "C2d"],
    }
    arms = list(targets_map[target])
    if "C2d" in arms:
        choices = plan.get("owner_choices") or {}
        c2_slug = ((plan["design"].get("competitors") or {}).get("C2") or {}).get("active_slug", "claude-mem")
        if c2_slug == "pi-memory" and choices.get("choice_11_pi_memory_c2d_mode", "skip_c2d") == "skip_c2d":
            arms = [a for a in arms if a != "C2d"]
    return arms
