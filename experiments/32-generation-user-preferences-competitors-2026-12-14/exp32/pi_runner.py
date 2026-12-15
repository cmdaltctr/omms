"""Headless Pi process runner with budget reservation, recorder env, and E4 checks."""

from __future__ import annotations

import collections
import json
import os
import subprocess
import time
from pathlib import Path
from typing import Any

import runlib

from exp32.budget import recover_session_cost_usd
from exp32.guards import extract_returned_models, verify_returned_model_ids
from exp32.paths import TURN_TIMEOUT, InfraError, docker_bin, now, pi_bin
from exp32.runner_context import RunnerContext


def execute_pi_turn(
    rctx: RunnerContext,
    seq: dict,
    *,
    position: int,
    turn_num: int,
    work_dir: Path,
    container_name: str,
    base_commit: str,
    prompt: str,
    session_id: str | None,
    extensions: list[str],
    extra_env: dict[str, str],
    side_provider: str | None,
    art_dir: Path,
    smoke_markers: list[str] | None = None,
    smoke_learning_hints: list[str] | None = None,
    save_smoke_payload: bool = False,
    prior_request_count: int = 0,
) -> dict[str, Any]:
    """Run one headless Pi turn with worst-case budget reservation, recorder env, and E4 model check."""
    settings = rctx.plan["settings"]
    rate = rctx.plan["rate_card"]
    route = rctx.coding_route(seq["model"])
    agent_prov = route["provider"]
    argv = runlib.pi_argv(
        pi_bin(),
        model=route["pi_model"],
        thinking=settings["thinking"],
        tools=settings["tools"],
        session_dir=str(seq["dir"] / "sessions"),
        extensions=extensions,
        prompt=prompt,
        session=session_id,
        provider=agent_prov,
    )

    rec_dir = art_dir / f"recorder-turn{turn_num}"
    merged_extra = {
        **rctx.keys,
        **extra_env,
        "EXP32_OUTPUT_ROOT": str(rctx.out_dir.resolve()),
        "EXP32_RECORD_DIR": str(rec_dir.resolve()),
        "EXP32_PHASE": rctx.phase,
        "EXP32_ARM": seq["arm"],
        "EXP32_RUN_ID": seq["run_id"],
        "EXP32_POSITION": str(position),
        "EXP32_TURN": str(turn_num),
    }
    if smoke_markers:
        merged_extra["EXP32_SMOKE_MARKERS"] = json.dumps(smoke_markers)
    if smoke_learning_hints:
        merged_extra["EXP32_LEARNING_HINTS"] = json.dumps(smoke_learning_hints)
    if save_smoke_payload:
        merged_extra["EXP32_SAVE_SMOKE_PAYLOAD"] = "1"

    env = runlib.pi_env(
        dict(os.environ),
        home=str(seq["dir"] / "home"),
        study_dir=str(seq["dir"] / "study"),
        persona=False,
        container=container_name,
        docker_bin=docker_bin(),
        persona_settings={
            "model": settings["side_model"]["model"],
            "inject_budget_tokens": 400,
            "confirm_after_sessions": 2,
            "require_disjoint_files": True,
        },
        persona_provider="openrouter",
        extra_env=merged_extra,
        base_commit=base_commit,
    )

    prev_side_count = len(rctx.relay.records_for(seq["run_id"], position))
    opened_stamp = now()
    session_dir_str = str(seq["dir"] / "sessions")
    tickets = rctx.reserve(
        model=seq["model"],
        arm=seq["arm"],
        run_id=seq["run_id"],
        position=position,
        side_provider=side_provider,
        session_dir=session_dir_str,
        prior_request_count=prior_request_count,
    )
    started = time.monotonic()
    timed_out = False
    code: int | None = None
    settled_tickets = False
    try:
        rctx.mark_call_started(tickets)
        proc = subprocess.run(
            argv,
            env=env,
            cwd=work_dir,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=TURN_TIMEOUT,
        )
        out, err, code = proc.stdout, proc.stderr, proc.returncode
    except subprocess.TimeoutExpired as exc:
        out, err, timed_out = exc.stdout or b"", exc.stderr or b"", True
    except OSError:
        rctx.settle(tickets, agent_provider=agent_prov, agent_cost=0.0)
        settled_tickets = True
        raise InfraError("pi executable did not start", local_fault=True) from None
    except BaseException:
        if not settled_tickets:
            rec_probe = {
                "key": agent_prov,
                "role": "agent",
                "run_id": seq["run_id"],
                "model": seq["model"],
                "position": position,
                "session_dir": session_dir_str,
                "opened_at": opened_stamp,
                "prior_request_count": prior_request_count,
            }
            recovered, _ = recover_session_cost_usd(
                rctx.out_dir,
                rec_probe,
                rate_card=rate,
                side_model_key=settings["side_model"]["model"],
            )
            # Side-model calls made before the interruption settle on their own provider ledger.
            crash_side: dict[str, float] = collections.defaultdict(float)
            for srec in rctx.relay.records_for(seq["run_id"], position)[prev_side_count:]:
                if not srec.get("usage"):
                    continue
                pkey = (
                    srec.get("requested_model")
                    if srec.get("requested_model") in rate
                    else settings["side_model"]["model"]
                )
                crash_side[str(srec.get("provider") or "openrouter")] += float(
                    runlib.price([srec["usage"]], pkey, rate, long_prompt=False)
                )
            rctx.settle(
                tickets,
                agent_provider=agent_prov,
                agent_cost=float(recovered or 0.0),
                side_costs=dict(crash_side),
            )
        raise

    wall = time.monotonic() - started
    decoded = out.decode("utf-8", "replace")
    parsed = runlib.parse_pi_events(decoded)
    returned_models = extract_returned_models(decoded)

    new_side = rctx.relay.records_for(seq["run_id"], position)[prev_side_count:]
    side_model_key = settings["side_model"]["model"]
    side_costs: dict[str, float] = collections.defaultdict(float)
    for srec in new_side:
        sprov = str(srec.get("provider") or "openrouter")
        s_usage = [srec["usage"]] if srec.get("usage") else []
        price_key = srec.get("requested_model") if srec.get("requested_model") in rate else side_model_key
        side_costs[sprov] += runlib.price(s_usage, price_key, rate, long_prompt=False)

    agent_cost = runlib.price(parsed["requests"], seq["model"], rate)
    rctx.settle(
        tickets,
        agent_provider=agent_prov,
        agent_cost=agent_cost,
        side_costs=dict(side_costs),
    )

    tag = f"turn{turn_num}"
    (art_dir / f"{tag}-events.jsonl").write_bytes(out)
    (art_dir / f"{tag}-stderr.txt").write_bytes(err)

    # Edge Case E4: verify coding-model and side-model returned identifiers immediately.
    verify_returned_model_ids(
        seq["model"],
        returned_models,
        rctx.plan,
        rctx.out_dir,
        run_id=seq["run_id"],
        position=position,
        role="coding_model",
    )
    for srec in new_side:
        expected_side = srec.get("requested_model") if srec.get("requested_model") in (rctx.plan.get("models") or {}) else side_model_key
        if srec.get("returned_model"):
            verify_returned_model_ids(
                expected_side,
                [str(srec["returned_model"])],
                rctx.plan,
                rctx.out_dir,
                run_id=seq["run_id"],
                position=position,
                role=f"side_model:{srec.get('provider')}",
            )

    sid = parsed["session_id"] or session_id
    stderr_snippet = err.decode("utf-8", "replace").strip()[:400]
    if parsed["error"]:
        err_msg = f"API error: {parsed['error'][:600]}"
        if stderr_snippet and stderr_snippet not in err_msg:
            err_msg += f" | stderr: {stderr_snippet[:200]}"
        raise InfraError(err_msg)
    if parsed["session_id"] is None and session_id is None:
        detail = f"no session line in Pi event stream ({stderr_snippet})" if stderr_snippet else "no session line in Pi event stream"
        raise InfraError(detail, local_fault=True)
    usage_sum = runlib.sum_usage(parsed["requests"])
    if sum(usage_sum[k] for k in runlib.TIERS) == 0:
        detail = f"zero-token reply ({stderr_snippet})" if stderr_snippet else "zero-token reply"
        raise InfraError(detail)

    clean = not timed_out and code == 0
    return {
        "session_id": sid,
        "coding_provider": agent_prov,
        "requests": parsed["requests"],
        "returned_models": returned_models,
        "text": parsed["final_text"],
        "wall": wall,
        "clean": clean,
        "ran_test_cmd": parsed["ran_test_cmd"],
        "error": None if clean else ("turn timed out" if timed_out else f"pi exited {code}"),
        "recorder_dir": rec_dir,
        "agent_cost_usd": agent_cost,
        "side_costs_usd": dict(side_costs),
    }
