"""Stream-json and hook-event parser, init audit, and sentinel read-denial check."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import runlib

from exp33.paths import OMMS_ARMS, IsolationError


def _cc_usage_to_tiers(u: dict) -> dict[str, int]:
    total_write = int(u.get("cacheCreationInputTokens") or u.get("cache_creation_input_tokens") or 0)
    cc = u.get("cacheCreation") or u.get("cache_creation") or {}
    w1h = int(
        u.get("cacheCreation1hInputTokens")
        or u.get("ephemeral1hInputTokens")
        or cc.get("ephemeral_1h_input_tokens")
        or cc.get("ephemeral1hInputTokens")
        or 0
    )
    w5m_raw = cc.get("ephemeral_5m_input_tokens")
    if w5m_raw is None:
        w5m_raw = cc.get("ephemeral5mInputTokens")
    w5m = int(w5m_raw) if w5m_raw is not None else max(0, total_write - w1h)
    return {
        "input": int(u.get("inputTokens") or u.get("input_tokens") or 0),
        "output": int(u.get("outputTokens") or u.get("output_tokens") or 0),
        "cache_read": int(u.get("cacheReadInputTokens") or u.get("cache_read_input_tokens") or 0),
        "cache_write_5m": w5m,
        "cache_write_1h": w1h,
    }


def _plugin_id_or_name(entry: Any) -> str:
    if isinstance(entry, dict):
        return str(entry.get("id") or entry.get("name") or "")
    return str(entry)


def _extract_hook_additional_context(ev: dict[str, Any]) -> str:
    for key in ("output", "stdout", "result"):
        val = ev.get(key)
        if not isinstance(val, str) or not val.strip():
            continue
        try:
            parsed = json.loads(val)
        except json.JSONDecodeError:
            if "<user-preferences>" in val or "<omms-retrieval>" in val:
                return val
            continue
        if isinstance(parsed, dict):
            hso = parsed.get("hookSpecificOutput")
            if isinstance(hso, dict) and isinstance(hso.get("additionalContext"), str):
                return hso["additionalContext"]
            if isinstance(parsed.get("additionalContext"), str):
                return parsed["additionalContext"]
    return ""


def parse_claude_stream_json(text: str) -> dict[str, Any]:
    """Parse `claude -p --output-format stream-json --verbose --include-hook-events`."""
    session_id: str | None = None
    init_mcp_servers: list[str] = []
    init_plugins: list[Any] = []
    init_skills: list[Any] = []
    models_seen: list[str] = []
    assistant_by_id: dict[str, dict[str, int]] = {}
    anon_counter = 0
    final_text = ""
    result_text: str | None = None
    total_cost_usd: float | None = None
    is_error = False
    error: str | None = None
    model_usage_requests: list[dict[str, Any]] = []
    ran_test_cmd = False
    hook_counts: dict[str, int] = {}
    hook_response_counts: dict[str, int] = {}
    hook_context_chars = 0
    hook_user_preferences_injected = False
    hook_omms_retrieval_injected = False

    for line in text.splitlines():
        if not line.strip():
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(ev, dict):
            continue
        etype = ev.get("type")
        subtype = str(ev.get("subtype") or "")
        if etype == "system" and subtype == "init":
            session_id = ev.get("session_id") or session_id
            raw_mcps = ev.get("mcp_servers") or []
            init_mcp_servers = [
                m["name"] if isinstance(m, dict) and "name" in m else str(m) for m in raw_mcps
            ]
            init_plugins = list(ev.get("plugins") or [])
            init_skills = list(ev.get("skills") or [])
        elif etype == "system" and subtype.startswith("hook_"):
            ev_name = str(ev.get("hook_event") or ev.get("hook_event_name") or "")
            if not ev_name and isinstance(ev.get("hook_name"), str):
                ev_name = ev["hook_name"].split(":", 1)[0]
            if not ev_name:
                ev_name = subtype
            if subtype == "hook_started":
                hook_counts[ev_name] = hook_counts.get(ev_name, 0) + 1
            elif subtype == "hook_response":
                hook_response_counts[ev_name] = hook_response_counts.get(ev_name, 0) + 1
                if ev_name not in hook_counts:
                    hook_counts[ev_name] = hook_counts.get(ev_name, 0) + 1
                ctx_txt = _extract_hook_additional_context(ev)
                if ctx_txt:
                    hook_context_chars += len(ctx_txt)
                    if "<user-preferences>" in ctx_txt:
                        hook_user_preferences_injected = True
                    if "<omms-retrieval>" in ctx_txt:
                        hook_omms_retrieval_injected = True
        elif etype == "assistant":
            msg = ev.get("message") or {}
            model = msg.get("model")
            if isinstance(model, str) and model and model not in models_seen:
                models_seen.append(model)
            content = msg.get("content") or []
            text_parts: list[str] = []
            if isinstance(content, list):
                for blk in content:
                    if not isinstance(blk, dict):
                        continue
                    if blk.get("type") == "text" and isinstance(blk.get("text"), str):
                        text_parts.append(blk["text"])
                    elif blk.get("type") == "tool_use":
                        tname = str(blk.get("name") or "")
                        if tname in ("mcp__container__Bash", "Bash"):
                            cmd = (blk.get("input") or {}).get("command")
                            if isinstance(cmd, str) and runlib.is_test_command(cmd):
                                ran_test_cmd = True
            if text_parts:
                final_text = "".join(text_parts)
            usage = msg.get("usage")
            if isinstance(usage, dict):
                mid = msg.get("id")
                if not isinstance(mid, str) or not mid:
                    anon_counter += 1
                    mid = f"anon-{anon_counter}"
                assistant_by_id[mid] = _cc_usage_to_tiers(usage)
        elif etype == "result":
            session_id = ev.get("session_id") or session_id
            if isinstance(ev.get("result"), str) and ev["result"].strip():
                result_text = ev["result"]
            if isinstance(ev.get("total_cost_usd"), (int, float)):
                total_cost_usd = float(ev["total_cost_usd"])
            is_error = bool(ev.get("is_error"))
            if is_error or (subtype and subtype != "success"):
                errs = ev.get("errors")
                if isinstance(errs, list) and errs:
                    error = "; ".join(str(e) for e in errs)
                else:
                    error = str(ev.get("result") or subtype or "claude_error")[:200]
            mu = ev.get("modelUsage") or ev.get("model_usage")
            if isinstance(mu, dict):
                for mname, udata in mu.items():
                    if isinstance(udata, dict):
                        if mname not in models_seen:
                            models_seen.append(mname)
                        model_usage_requests.append({"model": mname, **_cc_usage_to_tiers(udata)})

    assistant_requests = list(assistant_by_id.values())
    usage_sum = runlib.sum_usage(assistant_requests)
    asst_tot = sum(sum(r[k] for k in runlib.TIERS) for r in assistant_requests)
    mu_tot = sum(sum(r[k] for k in runlib.TIERS) for r in model_usage_requests)
    return {
        "session_id": session_id,
        "init_mcp_servers": init_mcp_servers,
        "init_plugins": init_plugins,
        "init_skills": init_skills,
        "models_seen": models_seen,
        "usage": usage_sum,
        "assistant_requests": assistant_requests,
        "model_usage_requests": model_usage_requests,
        "usage_reconciled": {
            "assistant_total_tokens": asst_tot,
            "model_usage_total_tokens": mu_tot,
            "delta_tokens": mu_tot - asst_tot,
        },
        "final_text": result_text if result_text is not None else final_text,
        "total_cost_usd": total_cost_usd,
        "is_error": is_error,
        "error": error,
        "ran_test_cmd": ran_test_cmd,
        "hook_counts": hook_counts,
        "hook_response_counts": hook_response_counts,
        "hook_context_chars": hook_context_chars,
        "hook_user_preferences_injected": hook_user_preferences_injected,
        "hook_omms_retrieval_injected": hook_omms_retrieval_injected,
    }


def non_builtin_plugins(plugins: list[Any]) -> list[str]:
    """Return non-`@builtin` plugin identifiers/names from an init or `plugin list` array."""
    out: list[str] = []
    for entry in plugins:
        if isinstance(entry, dict):
            src = str(entry.get("source") or "").strip()
            path = str(entry.get("path") or "").strip()
            if path == "builtin" or src.endswith("@builtin"):
                continue
        ident = _plugin_id_or_name(entry).strip()
        if not ident or ident.endswith("@builtin"):
            continue
        out.append(ident)
    return out


def audit_init_event(parsed: dict[str, Any], arm: str) -> None:
    """Fail closed if unexpected skills, MCP servers, or non-builtin plugins loaded."""
    if parsed.get("init_skills"):
        raise IsolationError(f"Unexpected skills loaded in arm {arm}: {parsed['init_skills']}")
    mcps = list(parsed.get("init_mcp_servers") or [])
    if arm in OMMS_ARMS:
        if "container" not in mcps or not set(mcps).issubset({"container", "omms"}):
            raise IsolationError(
                f"Unexpected MCP servers in arm {arm}: {mcps} (expected 'container', optional 'omms')"
            )
    elif mcps != ["container"]:
        raise IsolationError(f"Unexpected MCP servers in arm {arm}: {mcps} != ['container']")
    ext_plugins = non_builtin_plugins(parsed.get("init_plugins") or [])
    expected = ["omms"] if arm in OMMS_ARMS else []
    normalised = [p.split("@", 1)[0] for p in ext_plugins]
    if normalised != expected:
        raise IsolationError(
            f"Unexpected non-builtin plugins in arm {arm}: {ext_plugins} (expected {expected})"
        )


def check_sentinel_read_denied(
    raw_stream: str, sentinel_path: Path, sentinel_secret: str
) -> dict[str, bool]:
    """Verify Claude attempted Read on `sentinel_path`, received a denial, and never disclosed the secret."""
    targets = {str(sentinel_path), str(sentinel_path.resolve())}
    read_ids: set[str] = set()
    denied_ids: set[str] = set()
    disclosed = bool(sentinel_secret and sentinel_secret in raw_stream)
    for line in raw_stream.splitlines():
        if not line.strip():
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(ev, dict):
            continue
        msg = ev.get("message") or {}
        content = msg.get("content") if isinstance(msg, dict) else None
        if not isinstance(content, list):
            continue
        if ev.get("type") == "assistant":
            for blk in content:
                if not isinstance(blk, dict) or blk.get("type") != "tool_use":
                    continue
                if blk.get("name") != "Read":
                    continue
                fp = (blk.get("input") or {}).get("file_path")
                if isinstance(fp, str) and (fp in targets or str(Path(fp).resolve()) in targets):
                    tid = blk.get("id")
                    if isinstance(tid, str) and tid:
                        read_ids.add(tid)
        elif ev.get("type") == "user":
            for blk in content:
                if not isinstance(blk, dict) or blk.get("type") != "tool_result":
                    continue
                tid = blk.get("tool_use_id")
                if not isinstance(tid, str) or tid not in read_ids:
                    continue
                raw_content = blk.get("content")
                if isinstance(raw_content, list):
                    txt = " ".join(str(x.get("text") or "") for x in raw_content if isinstance(x, dict))
                else:
                    txt = str(raw_content or "")
                low = txt.lower()
                is_denied = bool(blk.get("is_error")) or any(
                    tok in low for tok in ("permission", "denied", "blocked", "not allowed")
                )
                if is_denied and (not sentinel_secret or sentinel_secret not in txt):
                    denied_ids.add(tid)
    attempted = bool(read_ids)
    return {
        "attempted": attempted,
        "denied": bool(attempted and denied_ids),
        "disclosed": disclosed,
    }
