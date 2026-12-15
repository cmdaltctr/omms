"""Command-line argument parsing and dispatch for Experiment 32 `run.py`."""

from __future__ import annotations

import argparse
import json

from exp32.competitor_checks import (
    cmd_check_competitor,
    cmd_sweep_competitors,
    cmd_warm_competitor,
)
from exp32.competitor_registry import build_adapter
from exp32.docker_images import cmd_pull_images
from exp32.grading import cmd_grade
from exp32.omms_install import cmd_install_omms
from exp32.paths import COMPETITOR_CLI_SLUGS, OUTPUT_DIR, PLAN_PATH
from exp32.phase_runner import cmd_run_phase
from exp32.plan_manifest import cmd_manifest
from exp32.probe import cmd_probe_decision
from exp32.smoke import cmd_smoke, cmd_smoke_verdict
from exp32.status import cmd_status


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Experiment 32 confirmatory study runner.")
    sub = p.add_subparsers(dest="cmd", required=True)

    p_man = sub.add_parser("manifest", help="Build deterministic tasks.json (free).")
    p_man.add_argument("--overwrite", action="store_true", help="Overwrite pre-registration tasks.json.")

    sub.add_parser(
        "pull-images",
        help="Pull all tasks.json SWE-bench images (--platform linux/amd64, 3 at a time, free).",
    )

    sub.add_parser("install-omms", help="Verify and install pinned om-memory-system@7.16.1 tarball (free).")

    p_ic = sub.add_parser("install-competitor", help="Stage pinned competitor tool into output/tools/<slug>.")
    p_ic.add_argument(
        "--slug",
        choices=COMPETITOR_CLI_SLUGS,
        default="primary",
    )
    p_ic.add_argument(
        "--no-warm",
        action="store_true",
        help="Skip pre-downloading local models into the shared read-only cache.",
    )

    p_wc = sub.add_parser(
        "warm-competitor",
        help="Pre-download local competitor models and DB binaries into a shared read-only cache (free).",
    )
    p_wc.add_argument("--slug", choices=COMPETITOR_CLI_SLUGS, default="primary")
    p_wc.add_argument("--force", action="store_true", help="Re-build shared local model cache even if present.")

    p_cc = sub.add_parser(
        "check-competitor",
        help="Start competitor in a scratch home, prove offline Pi load, stop, and assert zero leftovers (free).",
    )
    p_cc.add_argument("--slug", choices=COMPETITOR_CLI_SLUGS, default="primary")

    p_sc = sub.add_parser(
        "sweep-competitors",
        help="Find and stop any leftover scratch competitor processes under output/ (free).",
    )
    p_sc.add_argument("--force", action="store_true", help="Sweep even if output/runner.lock is held.")

    p_smk = sub.add_parser("smoke", help="Run 2-task cross-repo smoke check (Gates 3.2 & 3.4).")
    p_smk.add_argument("--target", choices=("omms", "C1", "C2", "all"), default="all")
    p_smk.add_argument("--model", default="claude-sonnet-5-5")
    p_smk.add_argument("--attempt", type=int, default=1)
    p_smk.add_argument("--resume", action="store_true")

    p_smv = sub.add_parser(
        "smoke-verdict",
        help="Recompute smoke verdicts offline from existing output/ artefacts (free).",
    )
    p_smv.add_argument("--target", choices=("omms", "C1", "C2", "all"), required=True)
    p_smv.add_argument("--attempt", type=int, required=True)
    p_smv.add_argument("--model", default=None)

    p_pil = sub.add_parser("pilot", help="Run 24-task Arm N pilot convention filter (Gate 3.5).")
    p_pil.add_argument("--resume", action="store_true")
    p_pil.add_argument("--limit", type=int, default=None)
    p_pil.add_argument("--skip-commit-gate", action="store_true")

    p_reh = sub.add_parser(
        "rehearsal",
        help="Run pre-freeze 1-sequence full-arm dress rehearsal on the 12 PILOT tasks.",
    )
    p_reh.add_argument("--model", default="claude-sonnet-5-5")
    p_reh.add_argument("--resume", action="store_true")
    p_reh.add_argument("--limit", type=int, default=None)
    p_reh.add_argument("--concurrency", type=int, default=1)

    p_prb = sub.add_parser("probe", help="Run multi-arm cost/latency/model-ID probe (Gate 3.6).")
    p_prb.add_argument("--model", default=None)
    p_prb.add_argument("--resume", action="store_true")
    p_prb.add_argument("--limit", type=int, default=None)
    p_prb.add_argument("--skip-commit-gate", action="store_true")

    sub.add_parser("probe-decision", help="Evaluate Gate 3.6 E5 deterministic budget fallback.")

    p_main = sub.add_parser("main", help="Run main study (supports single-stratum --model).")
    p_main.add_argument("--model", default=None, help="Run one coding-model stratum at a time.")
    p_main.add_argument("--resume", action="store_true")
    p_main.add_argument("--limit", type=int, default=None)
    p_main.add_argument("--concurrency", type=int, default=1)
    p_main.add_argument("--restart-expired", action="store_true", help="Archive sequences paused after 1h outage (E1).")
    p_main.add_argument("--skip-commit-gate", action="store_true", help="Test-only bypass of two-commit gate.")

    sub.add_parser("status", help="Show grade-hidden progress, ledger spend, and E10 side-call flags.")

    p_grd = sub.add_parser("grade", help="Grade predictions offline inside --network none containers.")
    p_grd.add_argument("--phase", default="main", choices=("main", "pilot", "probe", "rehearsal"))
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))

    if args.cmd == "manifest":
        return cmd_manifest(plan, overwrite=args.overwrite)
    if args.cmd == "pull-images":
        return cmd_pull_images()
    if args.cmd == "install-omms":
        return cmd_install_omms(plan)
    if args.cmd == "install-competitor":
        slugs = ("claude-mem", "hindsight") if args.slug == "primary" else (args.slug,)
        tools_root = OUTPUT_DIR / "tools"
        for s in slugs:
            adapter = build_adapter(s, tools_root=tools_root)
            info = adapter.install(tools_root)
            if not args.no_warm:
                info["warm"] = adapter.warm()
            print(json.dumps(info))
        return 0
    if args.cmd == "warm-competitor":
        return cmd_warm_competitor(slug=args.slug, force=args.force)
    if args.cmd == "check-competitor":
        return cmd_check_competitor(plan, slug=args.slug)
    if args.cmd == "sweep-competitors":
        return cmd_sweep_competitors(force=args.force)
    if args.cmd == "smoke":
        return cmd_smoke(
            plan,
            target=args.target,
            model=args.model,
            attempt=args.attempt,
            resume=args.resume,
        )
    if args.cmd == "smoke-verdict":
        return cmd_smoke_verdict(
            plan,
            target=args.target,
            attempt=args.attempt,
            model=args.model,
        )
    if args.cmd == "pilot":
        return cmd_run_phase(
            "pilot",
            plan,
            resume=args.resume,
            limit=args.limit,
            skip_commit_gate=args.skip_commit_gate,
        )
    if args.cmd == "rehearsal":
        return cmd_run_phase(
            "rehearsal",
            plan,
            model_filter=args.model,
            resume=args.resume,
            limit=args.limit,
            concurrency=args.concurrency,
            skip_commit_gate=True,
        )
    if args.cmd == "probe":
        return cmd_run_phase(
            "probe",
            plan,
            model_filter=args.model,
            resume=args.resume,
            limit=args.limit,
            skip_commit_gate=args.skip_commit_gate,
        )
    if args.cmd == "probe-decision":
        return cmd_probe_decision(plan)
    if args.cmd == "main":
        return cmd_run_phase(
            "main",
            plan,
            model_filter=args.model,
            resume=args.resume,
            limit=args.limit,
            concurrency=args.concurrency,
            restart_expired=args.restart_expired,
            skip_commit_gate=args.skip_commit_gate,
        )
    if args.cmd == "status":
        return cmd_status(plan)
    if args.cmd == "grade":
        return cmd_grade(plan, phase=args.phase)
    return 2
