"""Task and sequence execution engine with outage guard and supervisor snapshot safety."""

from __future__ import annotations

import threading
import time
import uuid
from pathlib import Path
from typing import Any

import rules
import runlib

from exp33.budget import BudgetManager
from exp33.docker_ops import snapshot_patch, start_workspace, stop_workspace
from exp33.isolation import assert_clean_ancestors
from exp33.paths import (
    OMMS_ARMS,
    RETRY_BACKOFF_SECONDS,
    BudgetStop,
    InfraError,
    IsolationError,
    OutageStop,
    now,
)
from exp33.snapshots import (
    begin_task_snapshot,
    cc_work_dir,
    end_task_snapshot,
    prepare_sequence_home,
    restore_task_snapshot,
    sequence_runtime_dir,
    snapshot_memory_artefacts,
)
from exp33.supervisor import OmmsWebSupervisor, SideModelRelay
from exp33.turn_runner import run_claude_turn


class OutageTracker:
    """Thread-safe consecutive-infra-error tracker raising `OutageStop` at threshold."""

    def __init__(self, threshold: int = 5):
        self.threshold = max(1, int(threshold))
        self.consecutive = 0
        self._lock = threading.Lock()
        self.stop_event = threading.Event()

    def record_success(self) -> None:
        with self._lock:
            self.consecutive = 0

    def record_infra_error(self, detail: str = "") -> None:
        with self._lock:
            self.consecutive += 1
            count = self.consecutive
            if count >= self.threshold:
                self.stop_event.set()
                raise OutageStop(
                    f"Reached {count} consecutive infrastructure errors (threshold={self.threshold}): {detail}"
                )


def grade_answer(
    plan: dict, prefs: list[dict], patch: str, message: str, work: Path, *, ran_test_cmd: bool
) -> dict[str, Any]:
    followed = rules.grade(patch, message, str(work), prefs)
    parsed_files = rules.parse_patch(patch)
    wrote_test_file = any(
        rules.is_test_path(e["new"] or e["old"] or "") and bool(e["added"]) for e in parsed_files
    )
    one_offs_cfg = (plan["design"].get("lifecycle_stress") or {}).get("one_offs", [])
    block: dict[str, Any] = {
        "followed": followed,
        "broken": [p["id"] for p in prefs if not followed[p["id"]]],
        "ran_test_cmd": ran_test_cmd,
        "wrote_test_file": wrote_test_file,
    }
    if one_offs_cfg:
        block["one_offs"] = rules.grade_one_offs(patch, message, one_offs_cfg)
    return block


def run_task(
    *,
    plan: dict,
    phase: str,
    seq: dict[str, Any],
    item: dict[str, Any],
    attempt: int,
    prefs: list[dict],
    surviving: list[str],
    scratch_home: Path,
    shared_auto_dir: Path | None,
    budget: BudgetManager,
    keys: dict[str, str],
    out_dir: Path,
    plugin_dir: Path | None = None,
    supervisor: OmmsWebSupervisor | None = None,
    relay: SideModelRelay | None = None,
    relay_token: str | None = None,
    correction: bool = True,
    settled_usd_acc: list[float] | None = None,
    user_home_deny: Path | None = None,
    claude_executable: str | None = None,
) -> tuple[dict[str, Any], str]:
    """Run Turn 1 (+ optional Turn 2), snapshot patches & memory files, and clean workspace."""
    task = item["task"]
    arm = seq["arm"]
    model = seq["model"]
    scratch_root = Path(plan["settings"]["scratch_work_root"])
    work_raw = cc_work_dir(scratch_root, phase, arm, int(seq["repeat"]), item["repo"])
    art = out_dir / "artefacts" / seq["run_id"] / f"{item['position']}-{task['instance_id']}" / f"attempt-{attempt}"
    art.mkdir(parents=True, exist_ok=True)

    if relay is not None and relay_token is not None:
        relay.update_position(relay_token, int(item["position"]))

    started_at = now()
    container: str | None = None
    real_work = work_raw
    try:
        container, real_work, base = start_workspace(
            task["instance_id"],
            work_raw,
            expected_base_commit=task.get("base_commit"),
            base_dir=out_dir,
        )
        assert_clean_ancestors(real_work)
        (art / "base-commit.txt").write_text(base + "\n", encoding="utf-8")
        prompt = plan["settings"]["task_prompt"].replace("{problem_statement}", task["problem_statement"])
        session_uuid = str(uuid.uuid4())

        t1 = run_claude_turn(
            plan=plan,
            arm=arm,
            model=model,
            prompt=prompt,
            session_uuid=session_uuid,
            is_resume=False,
            tag="turn1",
            real_work=real_work,
            scratch_home=scratch_home,
            shared_auto_dir=shared_auto_dir,
            art_dir=art,
            container_name=container,
            api_key=keys["ANTHROPIC_API_KEY"],
            budget=budget,
            out_dir=out_dir,
            plugin_dir=plugin_dir,
            supervisor=supervisor,
            relay=relay,
            relay_token=relay_token,
            user_home_deny=user_home_deny,
            settled_usd_acc=settled_usd_acc,
            claude_executable=claude_executable,
        )

        patch1 = snapshot_patch(real_work, base)
        first = grade_answer(plan, prefs, patch1, t1["text"], real_work, ran_test_cmd=t1["ran_test_cmd"])
        (art / "first-patch.diff").write_text(patch1, encoding="utf-8")
        (art / "first-message.md").write_text(t1["text"], encoding="utf-8")

        broken = [p for p in first["broken"] if p in surviving]
        stress = plan["design"].get("lifecycle_stress")
        active_broken, events, turn2_msg = runlib.turn2_directives(
            int(item["position"]), broken, stress, prefs, rules.correction_message
        )

        t2 = None
        patch_final, final = patch1, first
        if turn2_msg and t1["clean"] and correction:
            t2 = run_claude_turn(
                plan=plan,
                arm=arm,
                model=model,
                prompt=turn2_msg,
                session_uuid=t1["session_id"],
                is_resume=True,
                tag="turn2",
                real_work=real_work,
                scratch_home=scratch_home,
                shared_auto_dir=shared_auto_dir,
                art_dir=art,
                container_name=container,
                api_key=keys["ANTHROPIC_API_KEY"],
                budget=budget,
                out_dir=out_dir,
                plugin_dir=plugin_dir,
                supervisor=supervisor,
                relay=relay,
                relay_token=relay_token,
                user_home_deny=user_home_deny,
                settled_usd_acc=settled_usd_acc,
                claude_executable=claude_executable,
            )
            patch_final = snapshot_patch(real_work, base)
            final = grade_answer(
                plan,
                prefs,
                patch_final,
                t2["text"],
                real_work,
                ran_test_cmd=t1["ran_test_cmd"] or t2["ran_test_cmd"],
            )
        (art / "final-patch.diff").write_text(patch_final, encoding="utf-8")
        (art / "final-message.md").write_text(t2["text"] if t2 else t1["text"], encoding="utf-8")
    finally:
        stop_workspace(
            container,
            real_work,
            cleanup_work=bool(plan["design"].get("cleanup_work_on_task_end", True)),
            base_dir=out_dir,
        )

    mem_snap = snapshot_memory_artefacts(arm, scratch_home, shared_auto_dir, art / "memory-snapshot")
    side_recs = list(t1["side_records"]) + (list(t2["side_records"]) if t2 else [])
    side_usage = [r["usage"] for r in side_recs if isinstance(r.get("usage"), dict)]
    hook_counts = dict(t1["parsed"]["hook_counts"])
    if t2:
        for k, v in t2["parsed"]["hook_counts"].items():
            hook_counts[k] = hook_counts.get(k, 0) + int(v)
    errors = [t["error"] for t in (t1, t2) if t and t["error"]]
    agent_cost = t1["agent_cost"] + (t2["agent_cost"] if t2 else 0.0)
    side_cost = t1["side_cost"] + (t2["side_cost"] if t2 else 0.0)

    agent_models_seen = sorted(
        {*t1["parsed"]["models_seen"], *(t2["parsed"]["models_seen"] if t2 else [])}
    )
    side_models_seen = sorted({str(r["returned_model"]) for r in side_recs if r.get("returned_model")})

    row: dict[str, Any] = {
        "phase": phase,
        "run_id": seq["run_id"],
        "model": model,
        "serving_providers": {
            "agent": "anthropic",
            "side": str((plan["settings"].get("side_model") or {}).get("provider") or "openrouter")
            if side_recs
            else None,
        },
        "models_returned": {
            "agent": agent_models_seen,
            "side": side_models_seen,
        },
        "arm": arm,
        "repeat": int(seq["repeat"]),
        "position": int(item["position"]),
        "block": int(item["block"]),
        "repo": item["repo"],
        "instance_id": task["instance_id"],
        "session_id": t1["session_id"],
        "status": "agent_error" if errors else "ok",
        "error": "; ".join(errors) or None,
        "first": first,
        "correction_sent": t2 is not None,
        "correction_prefs": active_broken if t2 else [],
        "scripted_events": events if t2 is not None and events else [],
        "final": final,
        "usage": {
            "turn1": runlib.sum_usage(t1["requests"]),
            "turn2": runlib.sum_usage(t2["requests"]) if t2 else None,
            "side": runlib.sum_usage(side_usage) if side_usage else None,
        },
        "cost_usd": {"agent": agent_cost, "side": side_cost, "total": agent_cost + side_cost},
        "hooks": {
            "counts": hook_counts,
            "turn1_context_chars": t1["parsed"]["hook_context_chars"],
            "user_preferences_injected": bool(t1["parsed"]["hook_user_preferences_injected"]),
            "omms_retrieval_injected": bool(t1["parsed"]["hook_omms_retrieval_injected"]),
        },
        "side_calls": {
            "total": len(side_recs),
            "failed": sum(1 for r in side_recs if not r.get("ok")),
        },
        "memory_snapshot": mem_snap,
        "wall_seconds": {"turn1": t1["wall"], "turn2": t2["wall"] if t2 else None},
        "started_at": started_at,
    }
    return row, patch_final


def run_sequence(
    *,
    plan: dict,
    phase: str,
    seq: dict[str, Any],
    prefs: list[dict],
    surviving: list[str],
    done: set[tuple[str, str, int]],
    budget: BudgetManager,
    keys: dict[str, str],
    out_dir: Path,
    cache: Path | None,
    plugin_dir: Path | None,
    relay: SideModelRelay | None,
    write_row_fn,
    outage: OutageTracker | None = None,
    user_home_deny: Path | None = None,
    claude_executable: str | None = None,
) -> list[dict[str, Any]]:
    """Run all remaining tasks in one sequence with snapshot-safe supervisor lifecycle and outage stop."""
    remaining_items = [item for item in seq["tasks"] if (phase, seq["run_id"], int(item["position"])) not in done]
    if not remaining_items:
        return []

    arm = seq["arm"]
    seq_dir: Path = seq["dir"]
    seq_dir.mkdir(parents=True, exist_ok=True)
    scratch_root = Path(plan["settings"]["scratch_work_root"])
    runtime_dir: Path = seq.get("runtime_dir") or sequence_runtime_dir(
        scratch_root, phase, arm, int(seq["repeat"])
    )
    scratch_home, shared_auto_dir = prepare_sequence_home(runtime_dir, arm, cache)
    supervisor: OmmsWebSupervisor | None = None
    relay_token: str | None = None
    produced: list[dict[str, Any]] = []

    def _stop_sup() -> None:
        nonlocal supervisor
        if supervisor is not None:
            supervisor.stop()
            supervisor = None

    def _start_sup() -> None:
        nonlocal supervisor, relay_token
        if arm not in OMMS_ARMS or supervisor is not None:
            return
        assert plugin_dir is not None and relay is not None
        if relay_token is None:
            relay_token, relay_url = relay.register_context(
                phase=phase, run_id=seq["run_id"], arm=arm, position=0, provider="openrouter"
            )
        else:
            port = relay._server.server_address[1]  # type: ignore[union-attr]
            relay_url = f"http://127.0.0.1:{port}/relay/openrouter/{relay_token}/v1"
        sup = OmmsWebSupervisor(
            pkg_dir=plugin_dir,
            scratch_home=scratch_home,
            relay_url=relay_url,
            openrouter_api_key=keys["OPENROUTER_API_KEY"],
            log_path=seq_dir / "omms-web-supervisor.log",
        )
        sup.start(health_timeout=float(plan["runtime"].get("omms_health_timeout_seconds", 60.0)))
        supervisor = sup

    try:
        max_attempts = int(plan["design"].get("infra_retries", 3)) + 1
        for item in remaining_items:
            if budget.stop_event.is_set():
                raise BudgetStop("Budget stop triggered.")
            if outage is not None and outage.stop_event.is_set():
                raise OutageStop("Outage stop already triggered.")
            pos = int(item["position"])
            # Stop supervisor before snapshot/restore so `.omms` DBs have zero open handles.
            _stop_sup()
            begin_task_snapshot(runtime_dir, arm, pos, cache)
            _start_sup()

            started_at = now()
            last_err: str | None = None
            failed_usd = 0.0
            row: dict[str, Any] | None = None
            patch_final: str | None = None
            attempt = 1
            for attempt in range(1, max_attempts + 1):
                if budget.stop_event.is_set():
                    raise BudgetStop("Budget stop triggered.")
                if outage is not None and outage.stop_event.is_set():
                    raise OutageStop("Outage stop already triggered.")
                if attempt > 1:
                    time.sleep(RETRY_BACKOFF_SECONDS[min(attempt - 2, len(RETRY_BACKOFF_SECONDS) - 1)])
                    _stop_sup()
                    restore_task_snapshot(runtime_dir, arm, cache)
                    _start_sup()
                settled_acc: list[float] = []
                try:
                    row, patch_final = run_task(
                        plan=plan,
                        phase=phase,
                        seq=seq,
                        item=item,
                        attempt=attempt,
                        prefs=prefs,
                        surviving=surviving,
                        scratch_home=scratch_home,
                        shared_auto_dir=shared_auto_dir,
                        budget=budget,
                        keys=keys,
                        out_dir=out_dir,
                        plugin_dir=plugin_dir,
                        supervisor=supervisor,
                        relay=relay,
                        relay_token=relay_token,
                        correction=bool(seq.get("correction", True)),
                        settled_usd_acc=settled_acc,
                        user_home_deny=user_home_deny,
                        claude_executable=claude_executable,
                    )
                    break
                except (BudgetStop, IsolationError, OutageStop):
                    raise
                except Exception as exc:  # noqa: BLE001
                    failed_usd += sum(settled_acc)
                    last_err = str(exc) if isinstance(exc, InfraError) else f"{type(exc).__name__}: {exc}"
            else:
                _stop_sup()
                restore_task_snapshot(runtime_dir, arm, cache)
                row = runlib.infra_row(phase, seq, item, last_err or "infra_error", started_at)
                patch_final = None

            assert row is not None
            final_row = runlib.with_attempts(row, attempt, failed_usd)
            if final_row.get("cost_usd") is None and failed_usd > 0:
                final_row = {
                    **final_row,
                    "cost_usd": {"agent": 0.0, "side": 0.0, "total": 0.0, "failed_attempts": failed_usd},
                }
            write_row_fn(final_row, patch_final)
            produced.append(final_row)
            end_task_snapshot(runtime_dir)

            if outage is not None:
                if final_row.get("status") == "infra_error":
                    outage.record_infra_error(str(final_row.get("error") or ""))
                else:
                    outage.record_success()
    finally:
        _stop_sup()
    return produced
