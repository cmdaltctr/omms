"""Grade-hidden study progress, ledger spend, E1 pauses, and E10 side-call failure display."""

from __future__ import annotations

import collections
import json
from pathlib import Path

from exp32.e10_accounting import aggregate_e10_health
from exp32.paths import OUTPUT_DIR
from exp32.sequence_state import load_paused_sequences


def cmd_status(plan: dict, out_dir: Path = OUTPUT_DIR) -> int:
    """Print strictly grade-hidden progress, spending, E1 pauses, and E10 failure shares."""
    rows: list[dict] = []
    for rows_path in (out_dir / "rows.jsonl", out_dir / "rehearsal" / "rows.jsonl"):
        if rows_path.is_file():
            rows.extend(
                json.loads(ln)
                for ln in rows_path.read_text(encoding="utf-8").splitlines()
                if ln.strip()
            )
    grouped: dict[tuple[str, str, str], list[dict]] = collections.defaultdict(list)
    for r in rows:
        grouped[(str(r.get("phase")), str(r.get("model")), str(r.get("arm")))].append(r)

    degraded_thresh = float(plan["runtime"].get("side_model_degraded_threshold", 0.10))
    print("=== Experiment 32 Status (outcomes hidden until unblinding) ===")
    if not grouped:
        print("rows: 0")
    for (phase, model, arm), g_rows in sorted(grouped.items()):
        ok_cnt = sum(1 for r in g_rows if r.get("status") == "ok")
        err_cnt = sum(1 for r in g_rows if r.get("status") == "agent_error")
        e10 = aggregate_e10_health(g_rows, degraded_thresh)
        deg = " DEGRADED(E10)" if e10["degraded_e10"] else ""
        print(
            f"  {phase:5s} | {model:18s} | {arm:3s} | rows={len(g_rows):3d} "
            f"(ok={ok_cnt:3d}, agent_err={err_cnt:2d}) | "
            f"http_fail={e10['side_calls_failed']}/{e10['side_calls_total']} "
            f"({e10['side_call_failure_share']:.1%}) | "
            f"mem_step_fail={e10['memory_step_failed_cells']}/{len(g_rows)} "
            f"(events={e10['memory_step_failures_total']}, {e10['memory_step_failure_cell_share']:.1%}){deg}"
        )

    for sp_file in sorted(out_dir.glob("spending*.json")):
        data = json.loads(sp_file.read_text(encoding="utf-8"))
        used = sum(float(v) for v in (data.get("calls") or {}).values())
        lim = float(data.get("limit") or 0.0)
        print(f"  ledger {sp_file.name:26s}: ${used:7.4f} / ${lim:7.2f}")

    paused = load_paused_sequences(out_dir)
    if paused:
        print(f"  paused_sequences (E1): {len(paused)}")
        for rid, rec in sorted(paused.items()):
            print(f"    - {rid} at pos={rec['failed_position']} since {rec['first_failure_at']}")
    return 0
