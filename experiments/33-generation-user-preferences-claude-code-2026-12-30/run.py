#!/usr/bin/env python3
"""Experiment 33 runner: shipped OMMS Claude Code plugin hooks vs Claude Code Auto Memory.

    python run.py check-static                # $0 offline isolation, tarball & Exp 32 pin audit
    python run.py preflight-images            # $0 3-point Kiri check on all 16 SWE-bench images
    python run.py smoke                       # Stage 2 live sentinel + 3-task cross-repo smoke
    python run.py probe                       # Stage 2 4-pilot-task cost probe per arm
    python run.py main --resume [--workers 3] # Stage 3 288-run main study
    python run.py status                      # blind progress view (hides violations & grades)
    python run.py grade --resume              # $0 offline SWE-bench Verified container grading
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from exp33.paths import PLAN_PATH, ensure_experiment_sys_path  # noqa: E402

ensure_experiment_sys_path()

from exp33.docker_ops import cmd_grade, cmd_preflight_images  # noqa: E402
from exp33.phases import cmd_main, cmd_status  # noqa: E402
from exp33.smoke_probe import cmd_probe, cmd_smoke  # noqa: E402
from exp33.static_audit import cmd_check_static  # noqa: E402


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Experiment 33 runner: non-bare Claude Code OMMS hooks vs Auto Memory."
    )
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("check-static", help="Run $0 offline isolation, tarball, and Exp 32 pin audit.")
    sub.add_parser("preflight-images", help="Run $0 3-point Kiri pre-flight check on 16 task images.")
    sub.add_parser("smoke", help="Run Stage 2 live sentinel + 3-task cross-repo memory check.")
    sub.add_parser("probe", help="Run Stage 2 4-pilot-task cost probe per arm.")
    p_main = sub.add_parser("main", help="Run Stage 3 288-task main study.")
    p_main.add_argument("--resume", action="store_true", help="Resume from existing output/rows.jsonl.")
    p_main.add_argument("--workers", type=int, default=None, help="Max parallel sequences (default 3).")
    p_grade = sub.add_parser("grade", help="Grade saved patches offline in --network none Kiri containers.")
    p_grade.add_argument("--resume", action="store_true", help="Skip already-graded predictions.")
    sub.add_parser("status", help="Show blind progress, hook health, and ledger spend.")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))
    if args.command == "check-static":
        return cmd_check_static(plan)
    if args.command == "preflight-images":
        return cmd_preflight_images(plan)
    if args.command == "smoke":
        return cmd_smoke(plan)
    if args.command == "probe":
        return cmd_probe(plan)
    if args.command == "main":
        return cmd_main(plan, resume=bool(args.resume), workers=args.workers)
    if args.command == "grade":
        return cmd_grade(plan, resume=bool(args.resume))
    if args.command == "status":
        return cmd_status(plan)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
