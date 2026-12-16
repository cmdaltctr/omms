"""Spending ledgers, Choice 4 ceiling checks, and stranded reservation sweeps."""

from __future__ import annotations

import datetime
import json
import re
from pathlib import Path
from typing import Any

import runlib
from spending import Budget

from exp32.paths import (
    OPEN_RESERVATIONS_FILE,
    SIDE_CALLS_FILE,
    SWEPT_RESERVATIONS_FILE,
    now,
    parse_iso_utc,
)

_SESSION_TS_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z_(.+)\.jsonl$")


def enforce_ceiling_policy(plan: dict) -> None:
    """Enforce Owner Choice 4: under `immovable_250`, refuse any combined ceiling above $250.00."""
    policy = (plan.get("owner_choices") or {}).get("choice_4_ceiling_policy", "immovable_250")
    ceiling = float(plan["budget"]["ceiling_usd"])
    if policy == "immovable_250" and ceiling > 250.0 + 1e-9:
        raise ValueError(
            f"Owner Choice 4 is immovable_250, but plan.json budget.ceiling_usd is {ceiling:.2f} > 250.00."
        )


def open_ledgers(plan: dict, out_dir: Path, *, extra_providers: set[str] | None = None) -> tuple[dict, dict]:
    """Open combined `spending.json` and per-provider `spending-<provider>.json` ledgers."""
    enforce_ceiling_policy(plan)
    out_dir.mkdir(parents=True, exist_ok=True)
    bcfg = plan["budget"]
    fp = plan["experiment_id"]
    comb_path = out_dir / "spending.json"
    ledgers: dict[str | None, Budget] = {
        None: Budget(
            comb_path,
            out_dir,
            fp,
            float(bcfg["ceiling_usd"]),
            resume=comb_path.exists(),
        )
    }
    overruns: dict[str | None, float] = {
        None: runlib.overrun_total(out_dir / "budget-overruns.jsonl")
    }

    prov_ceilings = dict(bcfg.get("provider_ceilings_usd") or {})
    default_comp_cap = float(bcfg.get("default_competitor_provider_ceiling_usd", 15.0))
    for ep in sorted(extra_providers or set()):
        prov_ceilings.setdefault(ep, default_comp_cap)

    for prov, cap in sorted(prov_ceilings.items()):
        p_path = out_dir / f"spending-{prov}.json"
        ledgers[prov] = Budget(p_path, out_dir, fp, float(cap), resume=p_path.exists())
        overruns[prov] = runlib.overrun_total(out_dir / f"budget-overruns-{prov}.jsonl")

    return ledgers, overruns


def _open_res_path(out_dir: Path) -> Path:
    return out_dir / OPEN_RESERVATIONS_FILE


def load_open_reservations(out_dir: Path) -> list[dict]:
    p = _open_res_path(out_dir)
    if not p.is_file():
        return []
    try:
        return list((json.loads(p.read_text(encoding="utf-8")) or {}).get("tickets") or [])
    except json.JSONDecodeError:
        return []


def save_open_reservations(out_dir: Path, tickets: list[dict]) -> None:
    runlib.write_atomic(_open_res_path(out_dir), json.dumps({"tickets": tickets}, indent=2) + "\n")


def _infer_sessions_dir_and_model(out_dir: Path, rec: dict[str, Any]) -> tuple[Path | None, str | None]:
    explicit_dir = rec.get("session_dir")
    model = rec.get("model")
    if explicit_dir:
        return Path(str(explicit_dir)), (str(model) if model else None)
    run_id = str(rec.get("run_id") or "")
    parts = [p for p in run_id.split("/") if p]
    if len(parts) == 4 and parts[0] in ("pilot", "probe", "rehearsal"):
        phase, mod, arm, rep = parts
        return out_dir / phase / mod / f"{arm}-{rep}" / "sessions", mod
    if len(parts) == 3:
        mod, arm, rep = parts
        return out_dir / "main" / mod / f"{arm}-{rep}" / "sessions", mod
    return None, (str(model) if model else None)


def _completed_session_ids(out_dir: Path) -> set[str]:
    sids: set[str] = set()
    for rows_path in (out_dir / "rows.jsonl", out_dir / "rehearsal" / "rows.jsonl"):
        if not rows_path.is_file():
            continue
        for ln in rows_path.read_text(encoding="utf-8").splitlines():
            if not ln.strip():
                continue
            try:
                sid = json.loads(ln).get("session_id")
                if isinstance(sid, str) and sid:
                    sids.add(sid)
            except json.JSONDecodeError:
                continue
    return sids


def _parse_session_file_usage(
    session_file: Path,
    *,
    model: str | None = None,
    rate_card: dict[str, Any] | None = None,
    since: datetime.datetime | None = None,
    skip_requests: int | None = None,
) -> tuple[float, int]:
    """Price the assistant requests of one Pi session file.

    `skip_requests` skips already-settled prior-turn requests by exact count (immune to
    sub-second Turn 1 -> Turn 2 gaps); `since` is the fallback for legacy records without it.
    """
    reqs: list[dict[str, int]] = []
    provider_costs: list[float | None] = []
    for ln in session_file.read_text(encoding="utf-8", errors="replace").splitlines():
        if not ln.strip():
            continue
        try:
            ev = json.loads(ln)
        except json.JSONDecodeError:
            continue
        msg = ev.get("message") if isinstance(ev, dict) else None
        if not isinstance(msg, dict) or msg.get("role") != "assistant":
            continue
        usage = msg.get("usage")
        if not isinstance(usage, dict):
            continue
        if skip_requests is None and since is not None and ev.get("timestamp"):
            try:
                if parse_iso_utc(str(ev["timestamp"])) < since:
                    continue
            except ValueError:
                pass
        reqs.append(
            {
                "input": int(usage.get("input") or 0),
                "output": int(usage.get("output") or 0),
                "cache_read": int(usage.get("cacheRead") or usage.get("cache_read") or 0),
                "cache_write_5m": int(usage.get("cacheWrite") or usage.get("cache_write_5m") or 0),
                "cache_write_1h": int(usage.get("cache_write_1h") or 0),
            }
        )
        cost_obj = usage.get("cost")
        if isinstance(cost_obj, dict) and isinstance(cost_obj.get("total"), (int, float)):
            provider_costs.append(float(cost_obj["total"]))
        else:
            provider_costs.append(None)
    if skip_requests is not None and skip_requests > 0:
        reqs = reqs[skip_requests:]
        provider_costs = provider_costs[skip_requests:]
    if model and rate_card and model in rate_card:
        return float(runlib.price(reqs, model, rate_card)), len(reqs)
    known_costs = [c for c in provider_costs if c is not None]
    if known_costs:
        return sum(known_costs), len(reqs)
    return 0.0, len(reqs)


def _side_cost_for_reservation(
    out_dir: Path,
    rec: dict[str, Any],
    *,
    key: str | None,
    rate_card: dict[str, Any] | None = None,
    side_model_key: str | None = None,
) -> float:
    side_path = out_dir / SIDE_CALLS_FILE
    run_id = rec.get("run_id")
    pos = rec.get("position")
    opened_raw = rec.get("opened_at") or rec.get("at")
    has_offset = rec.get("side_calls_offset") is not None
    if not side_path.is_file() or not run_id or pos is None or not rate_card or (not has_offset and not opened_raw):
        return 0.0
    opened_dt: datetime.datetime | None = None
    if not has_offset:
        try:
            opened_dt = parse_iso_utc(str(opened_raw)) - datetime.timedelta(seconds=2)
        except ValueError:
            return 0.0
    non_empty = [ln for ln in side_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    lines = non_empty[int(rec["side_calls_offset"]) :] if has_offset else non_empty
    total = 0.0
    for ln in lines:
        try:
            srec = json.loads(ln)
        except json.JSONDecodeError:
            continue
        if srec.get("run_id") != run_id or srec.get("position") != pos:
            continue
        sprov = str(srec.get("provider") or "openrouter")
        if key is not None and sprov != key:
            continue
        if opened_dt is not None and srec.get("at"):
            try:
                if parse_iso_utc(str(srec["at"])) < opened_dt:
                    continue
            except ValueError:
                pass
        usage = srec.get("usage")
        if not usage:
            continue
        price_key = (
            srec.get("requested_model")
            if srec.get("requested_model") in rate_card
            else side_model_key
        )
        if price_key and price_key in rate_card:
            total += float(runlib.price([usage], price_key, rate_card, long_prompt=False))
    return total


def recover_session_cost_usd(
    out_dir: Path,
    rec: dict[str, Any],
    *,
    rate_card: dict[str, Any] | None = None,
    side_model_key: str | None = None,
) -> tuple[float | None, dict[str, Any]]:
    """Recover actual spend from an interrupted Pi session JSONL or side-call log."""
    key_raw = rec.get("key")
    key = None if key_raw in (None, "__all__") else str(key_raw)
    if rec.get("role") == "side":
        # Side-only reservations (including post-turn `reserve_side()`) settle from side calls
        # directly, without requiring an open Pi session file.
        side_cost = _side_cost_for_reservation(
            out_dir, rec, key=key, rate_card=rate_card, side_model_key=side_model_key
        )
        return side_cost, {
            "source": "side_calls",
            "agent_cost_usd": 0.0,
            "side_cost_usd": round(side_cost, 9),
        }

    opened_raw = rec.get("opened_at") or rec.get("at")
    sessions_dir, model = _infer_sessions_dir_and_model(out_dir, rec)
    if not opened_raw or sessions_dir is None or not sessions_dir.is_dir():
        return None, {}
    try:
        opened_dt = parse_iso_utc(str(opened_raw))
    except ValueError:
        return None, {}

    completed_sids = _completed_session_ids(out_dir)
    best: tuple[float, Path] | None = None
    for sfile in sorted(sessions_dir.glob("*.jsonl")):
        m = _SESSION_TS_RE.match(sfile.name)
        if not m:
            continue
        sid = m.group(6)
        if sid in completed_sids:
            continue
        ts_str = f"{m.group(1)}T{m.group(2)}:{m.group(3)}:{m.group(4)}.{m.group(5)}+00:00"
        try:
            file_dt = datetime.datetime.fromisoformat(ts_str)
        except ValueError:
            continue
        delta = (file_dt - opened_dt).total_seconds()
        if -5.0 <= delta <= 60.0:
            score = abs(delta)
            if best is None or score < best[0]:
                best = (score, sfile)
        elif delta < -5.0 and sfile.stat().st_mtime >= opened_dt.timestamp() - 5.0:
            # A continued session (Turn 2): the file name carries Turn 1's start time, but the
            # file was still written after this reservation opened. Ranked after exact matches.
            score = 1000.0 + abs(delta)
            if best is None or score < best[0]:
                best = (score, sfile)

    if best is None:
        return None, {}

    sfile = best[1]
    prior_reqs = int(rec["prior_request_count"]) if rec.get("prior_request_count") is not None else None
    agent_cost, req_count = _parse_session_file_usage(
        sfile,
        model=model,
        rate_card=rate_card,
        since=None if prior_reqs is not None else (opened_dt - datetime.timedelta(seconds=2)),
        skip_requests=prior_reqs,
    )
    side_cost = _side_cost_for_reservation(
        out_dir,
        rec,
        key=key,
        rate_card=rate_card,
        side_model_key=side_model_key,
    )
    total = agent_cost + side_cost
    return total, {
        "source": "pi_session",
        "session_file": sfile.name,
        "requests": req_count,
        "agent_cost_usd": round(agent_cost, 9),
        "side_cost_usd": round(side_cost, 9),
    }


def _reconcile_prior_swept(
    ledgers: dict[str | None, Budget],
    out_dir: Path,
    *,
    rate_card: dict[str, Any] | None = None,
    side_model_key: str | None = None,
) -> list[dict[str, Any]]:
    swept_path = out_dir / SWEPT_RESERVATIONS_FILE
    if not swept_path.is_file():
        return []
    reconciled: list[dict[str, Any]] = []
    seen_tickets: set[tuple[str, str]] = set()
    for ln in swept_path.read_text(encoding="utf-8").splitlines():
        if not ln.strip():
            continue
        try:
            rec = json.loads(ln)
        except json.JSONDecodeError:
            continue
        if not rec.get("call_started") or rec.get("reconciled"):
            continue
        key_raw = str(rec.get("key") or "__all__")
        ticket = str(rec.get("ticket") or "")
        if not ticket or (key_raw, ticket) in seen_tickets:
            continue
        seen_tickets.add((key_raw, ticket))
        key = None if key_raw == "__all__" else key_raw
        if key not in ledgers or ticket not in ledgers[key].state["calls"]:
            continue
        reserved_usd = float(rec.get("reserved_usd") or 0.0)
        current_usd = float(ledgers[key].state["calls"][ticket])
        if reserved_usd <= 0.0 or abs(current_usd - reserved_usd) > 1e-9:
            continue
        recovered, meta = recover_session_cost_usd(
            out_dir,
            rec,
            rate_card=rate_card,
            side_model_key=side_model_key,
        )
        if recovered is None:
            continue
        settled_usd = min(reserved_usd, max(0.0, recovered))
        if abs(settled_usd - current_usd) <= 1e-12:
            continue
        ledgers[key].settle(ticket, settled_usd)
        entry = {
            "swept_at": now(),
            "key": key_raw,
            "ticket": ticket,
            "run_id": rec.get("run_id"),
            "position": rec.get("position"),
            "reserved_usd": reserved_usd,
            "previous_settled_usd": current_usd,
            "settled_usd": settled_usd,
            "call_started": True,
            "opened_at": rec.get("opened_at") or rec.get("at"),
            "reconciled": True,
            "resolution": "reconciled_from_session",
            **meta,
        }
        runlib.append_line(swept_path, entry)
        reconciled.append(entry)
    return reconciled


def sweep_stranded_reservations(
    ledgers: dict[str | None, Budget],
    out_dir: Path,
    *,
    rate_card: dict[str, Any] | None = None,
    side_model_key: str | None = None,
) -> list[dict]:
    """Startup sweep: release pre-launch reservations to 0.0; recover started-call actual cost
    from the interrupted Pi session JSONL when available (falling back to reserved cap otherwise),
    and reconcile prior blind reserve-cap sweeps when session evidence exists on disk.
    """
    open_list = load_open_reservations(out_dir)
    swept: list[dict] = []
    remaining: list[dict] = []
    for rec in open_list:
        key_raw = rec.get("key")
        key = None if key_raw == "__all__" else key_raw
        ticket = rec.get("ticket")
        if key in ledgers and ticket in ledgers[key].state["calls"]:
            call_started = bool(rec.get("call_started"))
            reserved_usd = float(rec.get("reserved_usd") or ledgers[key].state["calls"][ticket])
            meta: dict[str, Any] = {}
            if not call_started:
                settled_usd = 0.0
                resolution = "unstarted_released"
            else:
                recovered, meta = recover_session_cost_usd(
                    out_dir,
                    rec,
                    rate_card=rate_card,
                    side_model_key=side_model_key,
                )
                if recovered is not None:
                    settled_usd = min(reserved_usd, max(0.0, recovered))
                    resolution = "recovered_from_session"
                else:
                    settled_usd = reserved_usd
                    resolution = "conservative_reserve_cap"
            ledgers[key].settle(ticket, settled_usd)
            entry = {
                "swept_at": now(),
                "key": key_raw,
                "ticket": ticket,
                "run_id": rec.get("run_id"),
                "position": rec.get("position"),
                "reserved_usd": reserved_usd,
                "settled_usd": settled_usd,
                "call_started": call_started,
                "opened_at": rec.get("at"),
                "resolution": resolution,
                **{
                    k: rec[k]
                    for k in ("role", "model", "session_dir", "prior_request_count", "side_calls_offset")
                    if k in rec
                },
                **meta,
            }
            runlib.append_line(out_dir / SWEPT_RESERVATIONS_FILE, entry)
            swept.append(entry)
        elif key not in ledgers:
            remaining.append(rec)
    if open_list:
        save_open_reservations(out_dir, remaining)

    swept.extend(
        _reconcile_prior_swept(
            ledgers,
            out_dir,
            rate_card=rate_card,
            side_model_key=side_model_key,
        )
    )
    return swept
