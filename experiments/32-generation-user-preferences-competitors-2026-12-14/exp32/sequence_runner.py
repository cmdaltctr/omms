"""Sequence execution loop (no-skip, same-vendor backoff, account-block pause) and repeat barriers."""

from __future__ import annotations

import collections
import concurrent.futures
import datetime
from typing import Any

import runlib

from exp32.guards import alert_owner
from exp32.paths import (
    OutageStop,
    AccountBlockStop,
    BudgetStop,
    InfraError,
    ModelIdDriftStop,
    ProviderUnavailableStop,
    RunAborted,
    now,
    parse_iso_utc,
)
from exp32.retry_policy import (
    REASON_UNKNOWN_TRANSIENT,
    ERROR_CLASS_ACCOUNT_BLOCK,
    classify_provider_error,
    compute_backoff_seconds,
)
from exp32.runner_context import RunnerContext
from exp32.sequence_state import (
    archive_and_restart_sequence,
    begin_sequence_task,
    end_sequence_task,
    load_paused_sequences,
    restore_sequence_task_state,
    save_paused_sequences,
)
from exp32.task_runner import run_single_task


def _record_pause(
    rctx: RunnerContext,
    seq: dict[str, Any],
    *,
    pos: int,
    provider: str,
    pause_reason: str,
    error_class: str,
    last_err: str,
    failed_usd: float,
    window_hours: float,
    attempts: int,
) -> dict[str, Any]:
    first_at = now()
    with rctx.paused_lock:
        paused = load_paused_sequences(rctx.out_dir)
        existing = paused.get(seq["run_id"])
        first_at = (existing or {}).get("first_failure_at") or first_at
        pause_entry = {
            "run_id": seq["run_id"],
            "phase": rctx.phase,
            "model": seq["model"],
            "provider": provider,
            "arm": seq["arm"],
            "repeat": seq["repeat"],
            "failed_position": pos,
            "pause_reason": pause_reason,
            "error_class": error_class,
            "attempts": attempts,
            "first_failure_at": first_at,
            "restart_window_hours": window_hours,
            "updated_at": now(),
            "last_error": last_err,
            "failed_attempts_usd": round(failed_usd, 6),
        }
        paused[seq["run_id"]] = pause_entry
        save_paused_sequences(rctx.out_dir, paused)
    return pause_entry


def run_sequence(
    rctx: RunnerContext,
    seq: dict,
    *,
    restart_expired: bool = False,
) -> bool:
    """Execute unfinished positions of `seq` strictly in order (E1 no-skip, same-vendor retries).

    Returns True when every planned position in `seq` is complete, False if stopped before starting.
    """
    choices = rctx.plan.get("owner_choices") or {}
    window_hours = float(
        choices.get(
            "choice_3_stuck_cell_restart_hours",
            rctx.plan["runtime"].get("sequence_restart_window_hours", 1.0),
        )
    )
    window_seconds = max(1.0, window_hours * 3600.0)
    provider = rctx.coding_route(seq["model"])["provider"]

    with rctx.paused_lock:
        paused = load_paused_sequences(rctx.out_dir)
        pause_rec = paused.get(seq["run_id"])
    if pause_rec:
        pause_reason = str(pause_rec.get("pause_reason") or "")
        elapsed_hours = (
            datetime.datetime.now(datetime.timezone.utc)
            - parse_iso_utc(pause_rec["first_failure_at"])
        ).total_seconds() / 3600.0
        # Account-level blocks and 1h provider-unavailable pauses resume from the paused position
        # after owner top-up/recovery unless --restart-expired is explicitly requested.
        should_restart = restart_expired or (
            pause_reason not in ("account_block", "provider_unavailable")
            and elapsed_hours >= window_hours
        )
        if should_restart:
            with rctx.rows_lock, rctx.paused_lock:
                arch_path = archive_and_restart_sequence(
                    run_id=seq["run_id"],
                    phase=rctx.phase,
                    seq_dir=seq["dir"],
                    out_dir=rctx.out_dir,
                    done=rctx.done,
                    rows_path=rctx.rows_path,
                )
            alert_owner(
                rctx.out_dir,
                "E1 SEQUENCE RESTART",
                (
                    f"Sequence {seq['run_id']} stuck >= {window_hours:.2f}h "
                    f"(elapsed {elapsed_hours:.2f}h); archived to {arch_path.name} and restarting from Position 1."
                ),
                {"run_id": seq["run_id"], "elapsed_hours": round(elapsed_hours, 4), "archive": arch_path.name},
            )

    for item in seq["tasks"]:
        pos = int(item["position"])
        if (rctx.phase, seq["run_id"], pos) in rctx.done:
            continue
        if rctx.stop_event.is_set():
            return False

        begin_sequence_task(seq["dir"], pos, rctx.cache)
        failed_usd = 0.0
        last_err = ""
        attempt = 0
        first_fail_mono: float | None = None

        while True:
            attempt += 1
            tally = {"usd": 0.0}
            try:
                row, patch_final = run_single_task(rctx, seq, item, attempt, tally)
                row_with_att = runlib.with_attempts(row, attempt, failed_usd)
                rctx.write_row(row_with_att, patch_final)
                end_sequence_task(seq["dir"])
                rctx.outage_guard.record_success()
                with rctx.paused_lock:
                    paused = load_paused_sequences(rctx.out_dir)
                    if seq["run_id"] in paused:
                        paused.pop(seq["run_id"], None)
                        save_paused_sequences(rctx.out_dir, paused)
                # Hidden-outcome progress line: position, provider, status, and cost ONLY (zero grades!).
                print(
                    f"[{rctx.phase}] {seq['run_id']} pos={pos:02d}/{len(seq['tasks']):02d} "
                    f"prov={row['coding_provider']} status={row['status']} "
                    f"attempts={attempt} usd={row_with_att['cost_usd']['total']:.4f}"
                )
                break
            except RunAborted:
                restore_sequence_task_state(seq["dir"], rctx.cache)
                return False
            except BudgetStop as exc:
                rctx.request_stop(exc)
                raise
            except ModelIdDriftStop as exc:
                restore_sequence_task_state(seq["dir"], rctx.cache)
                rctx.request_stop(exc)
                raise
            except InfraError as exc:
                failed_usd += tally["usd"]
                last_err = str(exc)
                restore_sequence_task_state(seq["dir"], rctx.cache)
                cls = classify_provider_error(last_err)

                if cls["kind"] == ERROR_CLASS_ACCOUNT_BLOCK:
                    pause_entry = _record_pause(
                        rctx,
                        seq,
                        pos=pos,
                        provider=provider,
                        pause_reason="account_block",
                        error_class=cls["reason"],
                        last_err=last_err,
                        failed_usd=failed_usd,
                        window_hours=window_hours,
                        attempts=attempt,
                    )
                    alert_owner(
                        rctx.out_dir,
                        "TOP-UP NEEDED",
                        (
                            f"TOP-UP NEEDED ({provider}): account-level block on {seq['run_id']} "
                            f"pos={pos} ({cls['reason']}): {last_err}. "
                            "Pre-task snapshot restored; top up or fix key and rerun with --resume."
                        ),
                        pause_entry,
                    )
                    stop_exc = AccountBlockStop(
                        f"TOP-UP NEEDED for {provider} ({seq['run_id']} pos={pos}): {last_err}",
                        provider=provider,
                        model=seq["model"],
                        run_id=seq["run_id"],
                        position=pos,
                        reason=cls["reason"],
                    )
                    rctx.request_stop(stop_exc)
                    raise stop_exc from None

                # E7: a local/harness/Docker/competitor fault or unrecognised error counts
                # towards OutageStop. Recognised provider errors follow the 1-hour retry window.
                if exc.local_fault or cls["reason"] == REASON_UNKNOWN_TRANSIENT:
                    try:
                        rctx.outage_guard.record_infra_failure(seq["run_id"], pos, last_err)
                    except OutageStop as stop_exc:
                        alert_owner(
                            rctx.out_dir,
                            "OUTAGE STOP",
                            f"OUTAGE STOP on {seq['run_id']} pos={pos}: {stop_exc}",
                            {"run_id": seq["run_id"], "position": pos, "reason": "outage_stop"},
                        )
                        rctx.request_stop(stop_exc)
                        raise

                now_mono = rctx.monotonic_fn()
                if first_fail_mono is None:
                    first_fail_mono = now_mono
                elapsed = max(0.0, now_mono - first_fail_mono)
                remaining = window_seconds - elapsed
                pause_s = compute_backoff_seconds(
                    attempt,
                    retry_after_seconds=cls["retry_after_seconds"],
                    remaining_seconds=remaining,
                    error_reason=cls["reason"],
                )
                if pause_s is None:
                    pause_entry = _record_pause(
                        rctx,
                        seq,
                        pos=pos,
                        provider=provider,
                        pause_reason="provider_unavailable",
                        error_class=cls["reason"],
                        last_err=last_err,
                        failed_usd=failed_usd,
                        window_hours=window_hours,
                        attempts=attempt,
                    )
                    alert_owner(
                        rctx.out_dir,
                        "PROVIDER UNAVAILABLE",
                        (
                            f"PROVIDER UNAVAILABLE ({provider}): {seq['run_id']} pos={pos} "
                            f"remained unavailable for {window_hours:.2f}h after {attempt} attempts "
                            f"({cls['reason']}): {last_err}. Pre-task snapshot restored; rerun with --resume."
                        ),
                        pause_entry,
                    )
                    stop_exc = ProviderUnavailableStop(
                        f"PROVIDER UNAVAILABLE for {provider} ({seq['run_id']} pos={pos}): {last_err}",
                        provider=provider,
                        model=seq["model"],
                        run_id=seq["run_id"],
                        position=pos,
                        reason=cls["reason"],
                    )
                    rctx.request_stop(stop_exc)
                    raise stop_exc from None

                if rctx.wait(pause_s):
                    return False

    return True


def execute_barriered_sequences(
    rctx: RunnerContext,
    sequences: list[dict],
    *,
    max_workers: int = 1,
    restart_expired: bool = False,
) -> bool:
    """Execute sequences enforcing per-model repeat barriers (Section 4.2 & E2 concurrency cap).

    On any coding model `m`, every active arm of repeat `r` finishes before repeat `r + 1` starts.
    """
    cap = max(1, min(int(max_workers), int(rctx.plan["runtime"].get("max_parallel_sequences", 1))))
    by_model_repeat: dict[tuple[str, int], list[dict]] = collections.defaultdict(list)
    order_keys: list[tuple[str, int]] = []
    for seq in sequences:
        key = (seq["model"], int(seq["repeat"]))
        if key not in by_model_repeat:
            order_keys.append(key)
        by_model_repeat[key].append(seq)

    blocked_models: set[str] = set()
    all_ok = True
    for model, repeat in order_keys:
        if model in blocked_models or rctx.stop_event.is_set():
            all_ok = False
            continue
        batch = by_model_repeat[(model, repeat)]
        if cap == 1 or len(batch) == 1:
            results = [run_sequence(rctx, s, restart_expired=restart_expired) for s in batch]
        else:
            with concurrent.futures.ThreadPoolExecutor(max_workers=cap) as pool:
                futs = [
                    pool.submit(run_sequence, rctx, s, restart_expired=restart_expired)
                    for s in batch
                ]
                results = []
                first_err: BaseException | None = None
                for fut in futs:
                    try:
                        results.append(fut.result())
                    except RunAborted:
                        results.append(False)
                    except BaseException as exc:
                        if first_err is None:
                            first_err = exc
                if rctx.stop_exc is not None:
                    raise rctx.stop_exc
                if first_err is not None:
                    raise first_err
        if not all(results):
            # Repeat barrier: do not start repeat r + 1 on `model` while repeat r is incomplete.
            blocked_models.add(model)
            all_ok = False
    return all_ok
