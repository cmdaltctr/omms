#!/usr/bin/env python3
"""Experiment 32 deterministic summariser: pilot filter, blind audit, and confirmatory H1 analysis.

Thin entry point over the `exp32` package. Preserves the CLI surface and re-exports
public symbols imported by tests and companion scripts.
"""

from __future__ import annotations

import sys
from pathlib import Path

_HERE = Path(__file__).resolve().parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))

from exp32.paths import ensure_experiment_sys_path  # noqa: E402

ensure_experiment_sys_path()

from exp32.paths import (  # noqa: E402, F401
    EXP29_DIR,
    FROZEN_PATH,
    HERE,
    OUTPUT_DIR,
    PLAN_PATH,
    PREFS_PATH,
)
from exp32.primary_verdict import (  # noqa: E402, F401
    classify_three_outcomes,
    evaluate_primary_verdict,
)
from exp32.rehearsal_report import (  # noqa: E402, F401
    build_rehearsal_report,
    cmd_rehearsal_summary,
    count_rows_by_serving_provider,
    render_rehearsal_report_md,
)
from exp32.secondary_estimates import compute_secondary_estimates  # noqa: E402, F401
from exp32.vendor_lines import (  # noqa: E402, F401
    compute_vendor_line_stripped_summary,
    strip_vendor_lines,
)
from exp32.stats import (  # noqa: E402, F401
    ALL_POSITIONS,
    BLOCK3_POSITIONS,
    EARLY_BLOCK3,
    LATE_BLOCK3,
    STEADY_STATE_POSITIONS,
    T_CRIT_975,
    cache_neutral_cost_usd,
    is_usable_row,
    paired_sequence_diffs,
    paired_t_interval_95,
    row_violations,
    standing_preferences,
    stratified_bootstrap_ci_95,
    summarise_contrast,
    t_crit_95,
)
from exp32.summary_commands import (  # noqa: E402, F401
    build_arg_parser,
    cmd_blind_audit,
    cmd_pilot,
    load_phase_rows,
    main,
    summarise_main,
)

if __name__ == "__main__":
    raise SystemExit(main())
