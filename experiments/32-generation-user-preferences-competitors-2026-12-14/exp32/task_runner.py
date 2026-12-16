"""Single-task execution lifecycle: competitor daemon, workspace, Turn 1/2, and post-turn sync."""

from __future__ import annotations

import collections
import json
import urllib.parse
from pathlib import Path
from typing import Any

import rules
import runlib

from exp32 import (
    e10_accounting,
    host_utils,
    position_diagnostics,
    process_lifecycle,
    tool_claude_mem,
    tool_hindsight,
)
from exp32.arms_config import (
    active_oracle_preferences,
    normalise_lifecycle_stress,
    prepare_sequence_home,
)
from exp32.competitor_base import CompetitorAdapter
from exp32.competitor_session import CompetitorSession, format_session_log_tail
from exp32.competitor_meta import (
    ALL_COMPETITOR_ARMS,
    OMMS_ARMS,
    CompetitorStartError,
    resolve_arm_competitor,
)
from exp32.competitor_registry import build_adapter, competitor_health_timeout
from exp32.docker_images import snapshot_patch, start_workspace, stop_workspace
from exp32.guards import verify_returned_model_ids
from exp32.paths import CLAUDE_MEM_RULES_LOG_FILE, InfraError, now
from exp32.pi_runner import execute_pi_turn
from exp32.recorder import read_recorder_summary
from exp32.runner_context import RunnerContext


def run_single_task(
    rctx: RunnerContext,
    seq: dict,
    item: dict,
    attempt: int,
    tally: dict[str, float],
    *,
    smoke_markers: list[str] | None = None,
    smoke_learning_hints: list[str] | None = None,
    save_smoke_payload: bool = False,
    extra_turn2_suffix: str = "",
) -> tuple[dict[str, Any], str]:
    """Execute Turn 1 (+ Turn 2 when `seq['correction']` and conventions broken) for one task."""
    task = item["task"]
    pos = int(item["position"])
    settings = rctx.plan["settings"]
    work = seq["dir"] / "work" / item["repo"].replace("/", "__")
    art = (
        rctx.out_dir
        / "artefacts"
        / seq["run_id"]
        / f"{pos}-{task['instance_id']}"
        / f"attempt-{attempt}"
    )
    art.mkdir(parents=True, exist_ok=True)

    comp_adapter: CompetitorAdapter | None = None
    comp_session: CompetitorSession | None = None
    side_provider = "openrouter"
    extensions = [seq["shell_ext"]]
    extra_env: dict[str, str] = {}

    if seq["arm"] in OMMS_ARMS:
        relay_url = rctx.relay.register_context(
            phase=rctx.phase,
            run_id=seq["run_id"],
            arm=seq["arm"],
            position=pos,
            provider="openrouter",
        )
        prepare_sequence_home(seq, rctx.plan, rctx.cache, side_relay_url=relay_url)
        assert seq["omms_ext"] is not None
        extensions.append(seq["omms_ext"])
    else:
        prepare_sequence_home(seq, rctx.plan, rctx.cache, side_relay_url=None)

    extensions.append(seq["recorder_ext"])

    container_name: str | None = None
    started_at = now()
    cleanup_work = bool(rctx.plan["design"].get("cleanup_work_on_task_end", True))
    post_side_costs: dict[str, float] = collections.defaultdict(float)
    cm_rules_sync: dict[str, Any] | None = None
    cm_queue_sync: dict[str, Any] | None = None
    hs_ops_sync: dict[str, Any] | None = None
    comp_log_path: Path | None = None
    comp_diag: dict[str, Any] | None = None
    omms_pre = (
        position_diagnostics.snapshot_omms_preferences(seq["dir"])
        if seq["arm"] in OMMS_ARMS
        else None
    )

    try:
        if seq["arm"] in ALL_COMPETITOR_ARMS:
            slug, mode = resolve_arm_competitor(seq["arm"], rctx.plan)
            tools_root = (rctx.out_dir / "tools") if (rctx.out_dir / "tools").is_dir() else None
            comp_adapter = build_adapter(
                slug,
                tools_root=tools_root,
                override_specs=rctx.adapter_overrides,
            )
            spec_preview = comp_adapter.load_spec()
            side_provider = str(spec_preview.get("provider") or comp_adapter.default_provider)
            relay_url = rctx.relay.register_context(
                phase=rctx.phase,
                run_id=seq["run_id"],
                arm=seq["arm"],
                position=pos,
                provider=side_provider,
            )
            comp_log_path = art / f"competitor-{slug}.log"
            try:
                comp_session = comp_adapter.start(
                    arm=seq["arm"],
                    mode=mode,
                    seq_dir=seq["dir"],
                    block=int(item["block"]),
                    repo=item["repo"],
                    side_relay_url=relay_url,
                    extra_keys=rctx.keys,
                    health_timeout_seconds=competitor_health_timeout(rctx.plan, slug),
                    log_path=comp_log_path,
                )
            except CompetitorStartError as exc:
                raise InfraError(str(exc), local_fault=True) from None
            health = comp_adapter.health_check(comp_session)
            if not health.get("ok"):
                tail = format_session_log_tail(
                    comp_session,
                    extra_secrets=list(rctx.keys.values()),
                )
                comp_adapter.stop(comp_session)
                comp_session = None
                msg = f"competitor {slug} health_check failed: {health.get('detail')}\nlog={comp_log_path}"
                if tail.strip():
                    msg += f"\nlog_tail:\n{tail.strip()}"
                raise InfraError(msg, local_fault=True)
            extensions = [seq["shell_ext"], *comp_session.extensions, seq["recorder_ext"]]
            extra_env.update(comp_session.env)
            side_provider = comp_session.provider

        container_name = start_workspace(task["instance_id"], work)
        base_commit = (host_utils.git(["rev-parse", "HEAD"], work) or "").strip()
        if not base_commit:
            raise InfraError("git rev-parse HEAD failed in task workspace", local_fault=True)
        (art / "base-commit.txt").write_text(base_commit + "\n", encoding="utf-8")

        stress = normalise_lifecycle_stress(rctx.plan["design"].get("lifecycle_stress"))
        prompt = settings["task_prompt"].replace("{problem_statement}", task["problem_statement"])
        if seq["arm"] == "O":
            active_oracle = active_oracle_preferences(rctx.surviving, pos, stress)
            prompt += "\n\n" + rules.oracle_block(active_oracle, rctx.prefs)

        t1 = execute_pi_turn(
            rctx,
            seq,
            position=pos,
            turn_num=1,
            work_dir=work,
            container_name=container_name,
            base_commit=base_commit,
            prompt=prompt,
            session_id=None,
            extensions=extensions,
            extra_env=extra_env,
            side_provider=side_provider,
            art_dir=art,
            smoke_markers=smoke_markers,
            smoke_learning_hints=smoke_learning_hints,
            save_smoke_payload=save_smoke_payload,
        )
        tally["usd"] += t1["agent_cost_usd"] + sum(t1["side_costs_usd"].values())

        patch1 = snapshot_patch(work, base_commit)
        followed1 = rules.grade(patch1, t1["text"], str(work), rctx.prefs)
        one_offs_cfg = (stress or {}).get("one_offs") or []
        first_grade: dict[str, Any] = {
            "followed": followed1,
            "broken": [p["id"] for p in rctx.prefs if not followed1[p["id"]]],
            "ran_test_cmd": t1["ran_test_cmd"],
        }
        if one_offs_cfg:
            first_grade["one_offs"] = rules.grade_one_offs(patch1, t1["text"], one_offs_cfg)

        p1_path = art / "first-patch.diff"
        m1_path = art / "first-message.md"
        p1_path.write_text(patch1, encoding="utf-8")
        m1_path.write_text(t1["text"], encoding="utf-8")

        broken_surviving = [p for p in first_grade["broken"] if p in rctx.surviving]
        active_broken, events, turn2_msg = runlib.turn2_directives(
            pos,
            broken_surviving,
            stress if rctx.phase in ("main", "rehearsal") else None,
            rctx.prefs,
            rules.correction_message,
        )
        if extra_turn2_suffix:
            turn2_msg = f"{turn2_msg} {extra_turn2_suffix}".strip()

        t2 = None
        patch_final = patch1
        final_grade = first_grade
        p2_path, m2_path = p1_path, m1_path
        if turn2_msg and t1["clean"] and seq["correction"]:
            t2 = execute_pi_turn(
                rctx,
                seq,
                position=pos,
                turn_num=2,
                work_dir=work,
                container_name=container_name,
                base_commit=base_commit,
                prompt=turn2_msg,
                session_id=t1["session_id"],
                extensions=extensions,
                extra_env=extra_env,
                side_provider=side_provider,
                art_dir=art,
                smoke_markers=smoke_markers,
                save_smoke_payload=False,
                prior_request_count=len(t1["requests"]),
            )
            tally["usd"] += t2["agent_cost_usd"] + sum(t2["side_costs_usd"].values())
            patch_final = snapshot_patch(work, base_commit)
            followed2 = rules.grade(patch_final, t2["text"], str(work), rctx.prefs)
            final_grade = {
                "followed": followed2,
                "broken": [p["id"] for p in rctx.prefs if not followed2[p["id"]]],
                "ran_test_cmd": t1["ran_test_cmd"] or t2["ran_test_cmd"],
            }
            if one_offs_cfg:
                final_grade["one_offs"] = rules.grade_one_offs(patch_final, t2["text"], one_offs_cfg)
            p2_path = art / "final-patch.diff"
            m2_path = art / "final-message.md"
            p2_path.write_text(patch_final, encoding="utf-8")
            m2_path.write_text(t2["text"], encoding="utf-8")

        if comp_session is not None and t1["clean"]:
            worker_base_url: str | None = None
            comp_port = (comp_session.metadata or {}).get("port")
            if comp_port is not None:
                worker_base_url = f"http://127.0.0.1:{comp_port}"
            elif comp_session.health_url:
                u_parts = urllib.parse.urlsplit(comp_session.health_url)
                if u_parts.scheme and u_parts.netloc:
                    worker_base_url = f"{u_parts.scheme}://{u_parts.netloc}"

            if worker_base_url and comp_session.slug in ("claude-mem", "hindsight"):
                rt_cfg = rctx.plan.get("runtime") or {}
                poll_s = float(rt_cfg.get("competitor_sync_poll_seconds", 0.5))
                post_prev_side_count = len(rctx.relay.records_for(seq["run_id"], pos))
                post_tickets = rctx.reserve_side(
                    run_id=seq["run_id"],
                    position=pos,
                    side_provider=side_provider,
                )
                post_new_side: list[dict[str, Any]] = []
                try:
                    rctx.mark_call_started(post_tickets)
                    if comp_session.slug == "claude-mem":
                        cm_data_dir = Path(
                            str(
                                (comp_session.metadata or {}).get("state_dir")
                                or (seq["dir"] / "home" / ".claude-mem")
                            )
                        )
                        q_to = float(rt_cfg.get("claude_mem_queue_timeout_seconds", 120.0))
                        ref_to = float(rt_cfg.get("claude_mem_refresh_timeout_seconds", 300.0))
                        if comp_session.mode == "cross_repo":
                            cm_rules_sync = tool_claude_mem.refresh_and_approve_claude_mem_rules(
                                worker_base_url,
                                cm_data_dir,
                                queue_timeout_seconds=q_to,
                                refresh_timeout_seconds=ref_to,
                                poll_interval=poll_s,
                            )
                        else:
                            cm_queue_sync = tool_claude_mem.drain_claude_mem_queue(
                                worker_base_url,
                                timeout_seconds=q_to,
                                poll_interval=min(0.25, poll_s),
                            )
                            (art / "claude-mem-queue-sync.json").write_text(
                                json.dumps(cm_queue_sync, indent=2) + "\n", encoding="utf-8"
                            )
                        comp_diag = {
                            "slug": "claude-mem",
                            **position_diagnostics.snapshot_claude_mem_store(cm_data_dir),
                        }
                    elif comp_session.slug == "hindsight":
                        hs_to = float(rt_cfg.get("hindsight_drain_timeout_seconds", 600.0))
                        hs_bank = (
                            "exp32-seq"
                            if comp_session.mode == "cross_repo"
                            else f"coding-agent::{item['repo'].replace('/', '__')}"
                        )
                        hs_ops_sync = tool_hindsight.drain_hindsight_operations(
                            worker_base_url,
                            hs_bank,
                            seq_dir=seq["dir"],
                            timeout_seconds=hs_to,
                            poll_interval=poll_s,
                        )
                        comp_diag = {
                            "slug": "hindsight",
                            **position_diagnostics.snapshot_hindsight_bank(worker_base_url, hs_bank),
                        }
                finally:
                    post_new_side = rctx.relay.records_for(seq["run_id"], pos)[post_prev_side_count:]
                    rate_card = rctx.plan["rate_card"]
                    side_model_key = settings["side_model"]["model"]
                    for srec in post_new_side:
                        sprov = str(srec.get("provider") or "openrouter")
                        s_usage = [srec["usage"]] if srec.get("usage") else []
                        price_key = (
                            srec.get("requested_model")
                            if srec.get("requested_model") in rate_card
                            else side_model_key
                        )
                        post_side_costs[sprov] += runlib.price(
                            s_usage,
                            price_key,
                            rate_card,
                            long_prompt=False,
                        )
                    rctx.settle_side(post_tickets, side_costs=dict(post_side_costs))
                    tally["usd"] += sum(post_side_costs.values())

                side_model_key = settings["side_model"]["model"]
                for srec in post_new_side:
                    expected_side = (
                        srec.get("requested_model")
                        if srec.get("requested_model") in (rctx.plan.get("models") or {})
                        else side_model_key
                    )
                    if srec.get("returned_model"):
                        verify_returned_model_ids(
                            expected_side,
                            [str(srec["returned_model"])],
                            rctx.plan,
                            rctx.out_dir,
                            run_id=seq["run_id"],
                            position=pos,
                            role=f"side_model:{srec.get('provider')}",
                        )

                post_cost_total = round(sum(post_side_costs.values()), 8)
                if cm_rules_sync is not None:
                    cm_rules_sync["post_turn_side_calls"] = len(post_new_side)
                    cm_rules_sync["post_turn_side_cost_usd"] = post_cost_total
                    (art / "claude-mem-rules-sync.json").write_text(json.dumps(cm_rules_sync, indent=2) + "\n", encoding="utf-8")
                    host_utils.append_line_locked(
                        rctx.out_dir / CLAUDE_MEM_RULES_LOG_FILE,
                        {
                            "at": now(), "phase": rctx.phase, "run_id": seq["run_id"], "arm": seq["arm"],
                            "position": pos, "repo": item["repo"], "instance_id": task["instance_id"],
                            "session_id": t1["session_id"],
                            "refresh_state": cm_rules_sync["refresh_state"],
                            "refresh_ok": cm_rules_sync.get("refresh_ok"),
                            "suggestions_found": cm_rules_sync["suggestions_found"],
                            "approved_count": cm_rules_sync["approved_count"],
                            "suggestion_ids": cm_rules_sync["suggestion_ids"],
                            "approved_ids": cm_rules_sync["approved_ids"],
                            "approval_errors": cm_rules_sync.get("approval_errors", []),
                            "active_rules_count": cm_rules_sync["active_rules_count"],
                            "my_rules_exists": cm_rules_sync["my_rules_exists"],
                            "my_rules_size_bytes": cm_rules_sync["my_rules_size_bytes"],
                            "my_rules_sha256": cm_rules_sync["my_rules_sha256"],
                            "post_turn_side_calls": len(post_new_side),
                            "post_turn_side_cost_usd": post_cost_total,
                        },
                    )
                if hs_ops_sync is not None:
                    hs_ops_sync["post_turn_side_calls"] = len(post_new_side)
                    hs_ops_sync["post_turn_side_cost_usd"] = post_cost_total
                    (art / "hindsight-ops-sync.json").write_text(json.dumps(hs_ops_sync, indent=2) + "\n", encoding="utf-8")
    finally:
        try:
            if comp_adapter is not None and comp_session is not None:
                comp_adapter.stop(comp_session)
            elif seq["arm"] in ALL_COMPETITOR_ARMS:
                process_lifecycle.terminate_processes_for_paths([seq["dir"] / "home", seq["dir"]])
        finally:
            stop_workspace(container_name, work, cleanup_work=cleanup_work)

    side_records = rctx.relay.records_for(seq["run_id"], pos)
    side_usages = [r["usage"] for r in side_records if r.get("usage")]
    side_failed = sum(1 for r in side_records if not r.get("ok", True))
    side_by_provider: dict[str, float] = collections.defaultdict(float)
    for turn_res in (t1, t2):
        if turn_res:
            for sp, sv in turn_res["side_costs_usd"].items():
                side_by_provider[sp] += sv
    for sp, sv in post_side_costs.items():
        side_by_provider[sp] += sv

    db_path = seq["dir"] / "home" / ".omms" / "data" / "user-prompts.db"
    omms_cap = (
        runlib.capture_requests(db_path, t1["session_id"])
        if seq["arm"] in OMMS_ARMS and t1["session_id"]
        else None
    )
    cap_outcomes = dict(collections.Counter(c["outcome"] for c in (omms_cap or [])))

    agent_cost_total = t1["agent_cost_usd"] + (t2["agent_cost_usd"] if t2 else 0.0)
    side_cost_total = sum(side_by_provider.values())
    rec_summary = read_recorder_summary(t1["recorder_dir"])
    errors = [t["error"] for t in (t1, t2) if t and t["error"]]

    def rel_art(p: Path) -> str:
        return str(p.relative_to(rctx.out_dir.parent))

    is_hs = comp_session is not None and comp_session.slug == "hindsight"
    mem_step_failures = e10_accounting.compute_row_memory_step_failures(
        hs_ops_sync=hs_ops_sync, hs_log_path=comp_log_path if is_hs else None,
        cm_rules_sync=cm_rules_sync, cm_queue_sync=cm_queue_sync,
    )
    row = {
        "phase": rctx.phase, "run_id": seq["run_id"], "model": seq["model"],
        "coding_provider": t1["coding_provider"], "arm": seq["arm"], "repeat": seq["repeat"],
        "position": pos, "block": item["block"], "repo": item["repo"],
        "instance_id": task["instance_id"], "session_id": t1["session_id"],
        "returned_model_id": t1["returned_models"][0] if t1["returned_models"] else None,
        "returned_models": t1["returned_models"],
        "status": "agent_error" if errors else "ok",
        "error": "; ".join(errors) or None,
        "first": first_grade,
        "correction_sent": t2 is not None,
        "correction_prefs": active_broken if t2 is not None else [],
        "scripted_events": events if (t2 is not None and events) else [],
        "final": final_grade,
        "usage": {
            "turn1": runlib.sum_usage(t1["requests"]), "side": runlib.sum_usage(side_usages),
            "turn2": runlib.sum_usage(t2["requests"]) if t2 else None,
        },
        "cost_usd": {
            "agent": agent_cost_total, "side": side_cost_total,
            "side_by_provider": dict(side_by_provider), "total": agent_cost_total + side_cost_total,
        },
        "injected": rec_summary,
        # E10: `failed` counts HTTP failures; `memory_step_failures` counts failed memory steps.
        "side_calls": {
            "total": len(side_records), "failed": side_failed,
            "memory_step_failed": mem_step_failures["total"],
            "memory_step_failures": mem_step_failures, "capture_outcomes": cap_outcomes,
        },
        "wall_seconds": {"turn1": round(t1["wall"], 3), "turn2": round(t2["wall"], 3) if t2 else None},
        "artefacts": {
            "patch_first": rel_art(p1_path), "message_first": rel_art(m1_path),
            "patch_final": rel_art(p2_path), "message_final": rel_art(m2_path),
        },
        "started_at": started_at,
    }
    if hs_ops_sync is not None:
        row["hindsight_ops"] = {
            "ops_settled": bool(hs_ops_sync.get("settled", False)),
            "active_operations": hs_ops_sync.get("active_operations"),
            "deepen_running": hs_ops_sync.get("deepen_running"),
            "elapsed_seconds": hs_ops_sync.get("elapsed_seconds"),
        }
    if cm_rules_sync is not None:
        row["competitor_rules"] = {
            "refresh_state": cm_rules_sync["refresh_state"],
            "refresh_ok": bool(cm_rules_sync.get("refresh_ok", True)),
            "approval_errors": cm_rules_sync.get("approval_errors", []),
            "suggestions_found": cm_rules_sync["suggestions_found"],
            "approved_count": cm_rules_sync["approved_count"],
            "active_rules_count": cm_rules_sync["active_rules_count"],
            "suggestion_ids": cm_rules_sync["suggestion_ids"],
            "approved_ids": cm_rules_sync["approved_ids"],
            "my_rules_exists": cm_rules_sync["my_rules_exists"],
            "my_rules_size_bytes": cm_rules_sync["my_rules_size_bytes"],
            "my_rules_sha256": cm_rules_sync["my_rules_sha256"],
        }
    if comp_diag is not None:
        row["competitor_diagnostics"] = comp_diag
    if seq["arm"] in OMMS_ARMS:
        omms_post = position_diagnostics.snapshot_omms_preferences(seq["dir"])
        row["omms_diagnostics"] = {
            "confirmed_rule_count_before": (omms_pre or {}).get("confirmed_rule_count", 0),
            "confirmed_rule_count_after": omms_post["confirmed_rule_count"],
            "user_preferences_injected": int(rec_summary.get("user_preferences_chars") or 0) > 0,
        }
    return row, patch_final
