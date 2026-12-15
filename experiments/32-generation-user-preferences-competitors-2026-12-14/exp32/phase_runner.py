"""Shared phase runner driving `pilot`, `rehearsal`, `probe`, and `main` (with resume & gates)."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

import runlib

from exp32 import omms_install, process_lifecycle
from exp32.arms_config import (
    assert_probe_uses_only_pilot_tasks,
    assert_rehearsal_uses_only_pilot_tasks,
    estimate_rehearsal_plan,
    load_surviving_preferences,
    plan_exp32_sequences,
)
from exp32.budget import open_ledgers, sweep_stranded_reservations
from exp32.competitor_meta import (
    ALL_COMPETITOR_ARMS,
    OMMS_ARMS,
    STATEFUL_ARMS,
    resolve_arm_competitor,
)
from exp32.competitor_registry import build_adapter
from exp32.docker_images import sweep_containers
from exp32.guards import OutageGuard
from exp32.paths import (
    FROZEN_PATH,
    HERE,
    OUTPUT_DIR,
    REPO_ROOT,
    TASKS_PATH,
    AccountBlockStop,
    BudgetStop,
    ModelIdDriftStop,
    OutageStop,
    ProviderUnavailableStop,
    fail,
    secrets_dir,
)
from exp32.plan_manifest import verify_pinned_sha256, verify_two_commit_gate
from exp32.relay import SideModelRelay
from exp32.runner_context import RunnerContext
from exp32.sequence_runner import execute_barriered_sequences


def cmd_run_phase(
    phase: str,
    plan: dict,
    *,
    model_filter: str | None = None,
    resume: bool = False,
    limit: int | None = None,
    concurrency: int = 1,
    restart_expired: bool = False,
    skip_commit_gate: bool = False,
    out_dir: Path = OUTPUT_DIR,
    frozen_path: Path = FROZEN_PATH,
    adapter_overrides: dict[str, dict[str, Any]] | None = None,
    sleep_fn: Any = None,
    monotonic_fn: Any = None,
) -> int:
    """Shared driver for `pilot`, `rehearsal`, `probe`, and `main`."""
    if phase == "main" and not skip_commit_gate:
        verify_two_commit_gate(plan, exp_dir=HERE, repo_root=REPO_ROOT, phase="main")
    elif phase != "rehearsal" and not skip_commit_gate:
        verify_pinned_sha256(plan, exp_dir=HERE, phase=phase)

    if not TASKS_PATH.is_file():
        return fail("tasks.json is missing. Run `python run.py manifest` first.")
    manifest = json.loads(TASKS_PATH.read_text(encoding="utf-8"))
    windows = manifest["repositories"]

    models = [model_filter] if model_filter else list(plan["design"]["models"])
    for m in models:
        if m not in plan["design"]["models"]:
            return fail(f"Unknown coding model {m!r}; expected one of {plan['design']['models']}")

    try:
        surviving = load_surviving_preferences(phase, frozen_path=frozen_path)
    except RuntimeError as exc:
        return fail(str(exc))

    lock = runlib.try_lock(out_dir / "runner.lock")
    if lock is None:
        return fail("Another runner process holds output/runner.lock.")

    try:
        preview_seqs = plan_exp32_sequences(
            phase,
            plan,
            windows,
            output_dir=out_dir,
            omms_ext=None,
            models_filter=models,
            limit=limit,
        )
        if phase == "rehearsal":
            assert_rehearsal_uses_only_pilot_tasks(preview_seqs, windows)
        elif phase == "probe":
            assert_probe_uses_only_pilot_tasks(preview_seqs, windows)

        need_omms = any(s["arm"] in OMMS_ARMS for s in preview_seqs)
        omms_ext: Path | None = None
        if need_omms:
            installed = omms_install.ensure_omms_installed(plan, out_dir, allow_download=True)
            omms_ext = installed["extension_js"]
        cache = omms_install.prepare_shared_embedding_cache(plan, out_dir) if need_omms else None

        sequences = plan_exp32_sequences(
            phase,
            plan,
            windows,
            output_dir=out_dir,
            omms_ext=omms_ext,
            models_filter=models,
            limit=limit,
        )
        if phase == "rehearsal":
            assert_rehearsal_uses_only_pilot_tasks(sequences, windows)
        elif phase == "probe":
            assert_probe_uses_only_pilot_tasks(sequences, windows)

        extra_provs: set[str] = set()
        for s in sequences:
            if s["arm"] in ALL_COMPETITOR_ARMS:
                slug, _ = resolve_arm_competitor(s["arm"], plan)
                ad = build_adapter(slug, override_specs=adapter_overrides)
                sp = str(ad.load_spec().get("provider") or ad.default_provider)
                extra_provs.add(sp)

        ledgers, overruns = open_ledgers(plan, out_dir, extra_providers=extra_provs)
        sweep_stranded_reservations(
            ledgers,
            out_dir,
            rate_card=plan.get("rate_card"),
            side_model_key=(plan.get("settings") or {}).get("side_model", {}).get("model"),
        )

        needed_provs = {runlib.model_provider(s["model"], plan["rate_card"]) for s in sequences}
        if any(s["arm"] in STATEFUL_ARMS for s in sequences):
            needed_provs.add("openrouter")
            needed_provs.update(extra_provs)
        keys, cred_src = runlib.resolve_credentials(needed_provs, dict(os.environ), secrets_dir())
        if cred_src is None:
            return fail(f"Missing API credentials for providers: {sorted(needed_provs)}")

        if phase == "rehearsal":
            rows_file = out_dir / "rehearsal" / "rows.jsonl"
            preds_file = out_dir / "rehearsal" / "predictions.jsonl"
        else:
            rows_file = out_dir / "rows.jsonl"
            preds_file = out_dir / "predictions.jsonl"
        runlib.recover_trailing_jsonl(rows_file)
        done = runlib.done_keys(rows_file)
        if not resume and any(k[0] == phase and any(s["run_id"] == k[1] for s in sequences) for k in done):
            return fail(f"Existing {phase} rows found in {rows_file.name}; pass --resume to continue.")

        if phase == "rehearsal":
            est = estimate_rehearsal_plan(
                plan,
                sequences,
                done=done,
                conventions_count=len(surviving),
            )
            prov_str = ", ".join(
                f"{p}=${v:.2f}" for p, v in est["estimated_remaining_by_provider_usd"].items()
            )
            print(
                f"[rehearsal] models={','.join(est['models'])} "
                f"arms={len(est['arms'])} ({','.join(est['arms'])}) "
                f"conventions={est['conventions_count']} "
                f"runs={est['remaining_runs']}/{est['total_runs']} "
                f"estimated_cost_usd=${est['estimated_remaining_usd']:.2f} ({prov_str})",
                flush=True,
            )

        process_lifecycle.sweep_competitor_processes(out_dir)
        if os.environ.get("EXP32_FAKE_WORKSPACE") != "1":
            sweep_containers()

        upstreams = dict(
            plan["runtime"].get("side_model_upstreams")
            or {"openrouter": "https://openrouter.ai/api/v1"}
        )
        relay = SideModelRelay(out_dir, upstreams)
        relay.start()
        try:
            rctx = RunnerContext(
                phase=phase,
                plan=plan,
                surviving=surviving,
                ledgers=ledgers,
                overruns=overruns,
                done=done,
                cache=cache,
                keys=keys,
                out_dir=out_dir,
                relay=relay,
                outage_guard=OutageGuard(
                    int(plan["runtime"].get("outage_consecutive_errors", 5)),
                    out_dir,
                ),
                adapter_overrides=adapter_overrides,
                rows_path=rows_file,
                predictions_path=preds_file,
                sleep_fn=sleep_fn,
                monotonic_fn=monotonic_fn,
            )
            try:
                finished = execute_barriered_sequences(
                    rctx,
                    sequences,
                    max_workers=concurrency,
                    restart_expired=restart_expired,
                )
            except BudgetStop:
                print("Stopped cleanly at spending ceiling (exit 3).", file=sys.stderr)
                return 3
            except OutageStop as exc:
                print(str(exc), file=sys.stderr)
                return 4
            except ModelIdDriftStop as exc:
                print(str(exc), file=sys.stderr)
                return 5
            except AccountBlockStop as exc:
                print(str(exc), file=sys.stderr)
                return 6
            except ProviderUnavailableStop as exc:
                print(str(exc), file=sys.stderr)
                return 7
            return 0 if finished else 2
        finally:
            relay.stop()
    finally:
        lock.close()
