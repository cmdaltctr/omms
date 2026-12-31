"""Single-turn non-bare Claude Code execution, OMMS supervisor drain, and budget settlement."""

from __future__ import annotations

import json
import os
import subprocess
import time
from pathlib import Path
from typing import Any

import runlib

from exp33.budget import BudgetManager
from exp33.docker_ops import ensure_clean_docker_config
from exp33.isolation import (
    audit_init_event,
    build_claude_argv,
    build_claude_env,
    build_claude_settings,
    parse_claude_stream_json,
)
from exp33.paths import (
    CC_MCP_SCRIPT,
    OMMS_ARMS,
    TURN_TIMEOUT,
    InfraError,
    claude_bin,
    docker_bin,
    node_bin,
)
from exp33.supervisor import OmmsWebSupervisor, SideModelRelay


def run_claude_turn(
    *,
    plan: dict,
    arm: str,
    model: str,
    prompt: str,
    session_uuid: str,
    is_resume: bool,
    tag: str,
    real_work: Path,
    scratch_home: Path,
    shared_auto_dir: Path | None,
    art_dir: Path,
    container_name: str,
    api_key: str,
    budget: BudgetManager,
    out_dir: Path,
    plugin_dir: Path | None = None,
    supervisor: OmmsWebSupervisor | None = None,
    relay: SideModelRelay | None = None,
    relay_token: str | None = None,
    sentinel_dir: Path | None = None,
    user_home_deny: Path | None = None,
    settled_usd_acc: list[float] | None = None,
    claude_executable: str | None = None,
) -> dict[str, Any]:
    """Execute one non-bare `claude -p` turn, audit `init`, drain OMMS capture, and settle spend."""
    settings_cfg = plan["settings"]
    rate_card = plan["rate_card"]
    side_model = settings_cfg["side_model"]["model"]

    settings_obj = build_claude_settings(
        arm,
        real_work,
        scratch_home,
        shared_auto_memory_dir=shared_auto_dir,
        sentinel_dir=sentinel_dir,
        user_home_deny=user_home_deny,
    )
    settings_json = json.dumps(settings_obj, indent=2) + "\n"
    runlib.write_atomic(scratch_home / ".claude" / "settings.json", settings_json)
    turn_settings_path = art_dir / f"{tag}-settings.json"
    runlib.write_atomic(turn_settings_path, settings_json)

    mcp_env = {
        "PATH": os.environ.get("PATH") or "/usr/local/bin:/usr/bin:/bin",
        "DOCKER_BIN": docker_bin(),
        "DOCKER_CONFIG": str(ensure_clean_docker_config(out_dir)),
        "STUDY_CONTAINER": container_name,
        "STUDY_WORK_CWD": str(real_work),
        "STUDY_BASH_LOG": str(art_dir / "bash-commands.jsonl"),
    }
    if os.environ.get("DOCKER_HOST"):
        mcp_env["DOCKER_HOST"] = os.environ["DOCKER_HOST"]
    mcp_path = art_dir / "container-bash-mcp.json"
    runlib.write_atomic(
        mcp_path,
        json.dumps(
            {
                "mcpServers": {
                    "container": {
                        "command": node_bin(),
                        "args": [str(CC_MCP_SCRIPT)],
                        "env": mcp_env,
                    }
                }
            },
            indent=2,
        )
        + "\n",
    )

    add_dirs: list[Path] = []
    if arm == "A_def":
        add_dirs.append(scratch_home / ".claude" / "projects")
    elif arm == "A_shared" and shared_auto_dir is not None:
        add_dirs.append(shared_auto_dir)

    argv = build_claude_argv(
        claude_executable or claude_bin(),
        arm=arm,
        model=model,
        effort=str(settings_cfg.get("effort", "medium")),
        tools=list(settings_cfg.get("tools", ["Read", "Edit", "Write", "Glob", "Grep"])),
        mcp_config_path=mcp_path,
        settings_path=turn_settings_path,
        session_uuid=session_uuid,
        is_resume=is_resume,
        prompt=prompt,
        plugin_dir=plugin_dir,
        add_dirs=add_dirs,
        max_budget_usd=float(settings_cfg.get("max_budget_usd_per_turn", 4.0)),
    )
    child_env = build_claude_env(dict(os.environ), arm=arm, home=scratch_home, api_key=api_key)

    side_start_idx = relay.record_count() if relay is not None else 0
    agent_prov = runlib.model_provider(model, rate_card)
    side_prov = runlib.model_provider(side_model, rate_card)
    tickets = budget.reserve(model, arm)
    budget.mark_started(tickets)

    started = time.monotonic()
    timed_out = False
    code: int | None = None
    try:
        proc = subprocess.run(
            argv,
            env=child_env,
            cwd=str(real_work),
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=TURN_TIMEOUT,
        )
        out, err, code = proc.stdout, proc.stderr, proc.returncode
    except subprocess.TimeoutExpired as exc:
        out, err, timed_out = exc.stdout or b"", exc.stderr or b"", True
    except OSError:
        budget.settle(tickets, agent_cost=0.0, agent_provider=agent_prov)
        raise InfraError("claude executable did not start", local_fault=True) from None

    wall = time.monotonic() - started
    (art_dir / f"{tag}-events.jsonl").write_bytes(out)
    (art_dir / f"{tag}-stderr.txt").write_bytes(err)

    drain_result: dict[str, Any] | None = None
    drain_error: Exception | None = None
    if arm in OMMS_ARMS and supervisor is not None:
        try:
            drain_result = supervisor.drain(
                timeout=float(plan["runtime"].get("omms_drain_timeout_seconds", 180.0))
            )
        except Exception as exc:  # noqa: BLE001
            drain_error = exc

    raw_text = out.decode("utf-8", "replace")
    parsed = parse_claude_stream_json(raw_text)
    reqs = parsed["model_usage_requests"] or parsed["assistant_requests"]
    agent_cost = runlib.price(reqs, model, rate_card)

    side_recs: list[dict[str, Any]] = []
    if relay is not None and relay_token is not None:
        side_recs, _ = relay.records_since(relay_token, side_start_idx)
    side_usage = [r["usage"] for r in side_recs if isinstance(r.get("usage"), dict)]
    side_cost = runlib.price(side_usage, side_model, rate_card, long_prompt=False) if side_usage else 0.0

    budget.settle(
        tickets,
        agent_cost=agent_cost,
        agent_provider=agent_prov,
        side_cost=side_cost,
        side_provider=side_prov,
    )
    if settled_usd_acc is not None:
        settled_usd_acc.append(agent_cost + side_cost)

    runlib.write_atomic(
        art_dir / f"{tag}-reconcile.json",
        json.dumps(
            {
                "models_seen": parsed["models_seen"],
                "init_mcp_servers": parsed["init_mcp_servers"],
                "init_plugins": parsed["init_plugins"],
                "init_skills": parsed["init_skills"],
                "hook_counts": parsed["hook_counts"],
                "hook_context_chars": parsed["hook_context_chars"],
                "hook_user_preferences_injected": parsed["hook_user_preferences_injected"],
                "usage_reconciled": parsed["usage_reconciled"],
                "total_cost_usd": parsed["total_cost_usd"],
                "drain_result": drain_result,
                "side_calls": len(side_recs),
            },
            indent=2,
        )
        + "\n",
    )

    if drain_error is not None:
        raise drain_error
    audit_init_event(parsed, arm)
    if parsed["error"]:
        raise InfraError(f"Claude Code API error: {parsed['error'][:200]}")
    usage_sum = runlib.sum_usage(reqs)
    if not usage_sum or sum(usage_sum[k] for k in runlib.TIERS) == 0:
        raise InfraError("zero-token Claude Code reply")
    clean = not timed_out and code == 0 and not parsed["is_error"]
    return {
        "session_id": parsed["session_id"] or session_uuid,
        "requests": reqs,
        "side_records": side_recs,
        "agent_cost": agent_cost,
        "side_cost": side_cost,
        "text": parsed["final_text"],
        "raw_stream": raw_text,
        "wall": wall,
        "clean": clean,
        "ran_test_cmd": parsed["ran_test_cmd"],
        "parsed": parsed,
        "error": None if clean else ("turn timed out" if timed_out else f"claude exited {code}"),
    }
