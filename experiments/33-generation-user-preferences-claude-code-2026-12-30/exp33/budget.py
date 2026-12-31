"""Per-provider spending ledgers, reservation tracking, and startup sweep for Experiment 33."""

from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Any

import runlib
from spending import Budget

from exp33.paths import (
    OMMS_ARMS,
    OPEN_RESERVATIONS_FILE,
    SWEPT_RESERVATIONS_FILE,
    BudgetStop,
    now,
)


def _open_res_path(out_dir: Path) -> Path:
    return out_dir / OPEN_RESERVATIONS_FILE


def load_open_reservations(out_dir: Path) -> list[dict[str, Any]]:
    p = _open_res_path(out_dir)
    if not p.is_file():
        return []
    try:
        return list((json.loads(p.read_text(encoding="utf-8")) or {}).get("tickets") or [])
    except json.JSONDecodeError:
        return []


def save_open_reservations(out_dir: Path, tickets: list[dict[str, Any]]) -> None:
    runlib.write_atomic(_open_res_path(out_dir), json.dumps({"tickets": tickets}, indent=2) + "\n")


def sweep_stranded_reservations(ledgers: dict[str | None, Budget], out_dir: Path) -> list[dict[str, Any]]:
    """Release unstarted reservations to 0.0 and conservatively settle started reservations."""
    open_list = load_open_reservations(out_dir)
    if not open_list:
        return []
    swept: list[dict[str, Any]] = []
    remaining: list[dict[str, Any]] = []
    for rec in open_list:
        key_raw = rec.get("key")
        key = None if key_raw == "__all__" else key_raw
        ticket = rec.get("ticket")
        if key in ledgers and ticket in ledgers[key].state["calls"]:
            call_started = bool(rec.get("call_started"))
            reserved_usd = float(rec.get("reserved_usd") or ledgers[key].state["calls"][ticket])
            settled_usd = reserved_usd if call_started else 0.0
            ledgers[key].settle(ticket, settled_usd)
            entry = {
                "swept_at": now(),
                "key": key_raw,
                "ticket": ticket,
                "reserved_usd": reserved_usd,
                "settled_usd": settled_usd,
                "call_started": call_started,
                "opened_at": rec.get("at"),
            }
            runlib.append_line(out_dir / SWEPT_RESERVATIONS_FILE, entry)
            swept.append(entry)
        elif key not in ledgers:
            remaining.append(rec)
    save_open_reservations(out_dir, remaining)
    return swept


def open_ledgers(plan: dict, out_dir: Path) -> tuple[dict[str | None, Budget], dict[str | None, float]]:
    """Open combined `spending.json` and per-provider `spending-<provider>.json` ledgers."""
    out_dir.mkdir(parents=True, exist_ok=True)
    bcfg = plan["budget"]
    fp = plan["experiment_id"]
    comb_path = out_dir / "spending.json"
    ledgers: dict[str | None, Budget] = {
        None: Budget(comb_path, out_dir, fp, float(bcfg["ceiling_usd"]), resume=comb_path.exists())
    }
    overruns: dict[str | None, float] = {None: runlib.overrun_total(out_dir / "budget-overruns.jsonl")}

    for prov, cap in sorted((bcfg.get("provider_ceilings_usd") or {}).items()):
        p_path = out_dir / f"spending-{prov}.json"
        ledgers[prov] = Budget(p_path, out_dir, fp, float(cap), resume=p_path.exists())
        overruns[prov] = runlib.overrun_total(out_dir / f"budget-overruns-{prov}.jsonl")

    sweep_stranded_reservations(ledgers, out_dir)
    return ledgers, overruns


class BudgetManager:
    """Thread-safe reserve/settle wrapper for combined and per-provider ledgers."""

    def __init__(self, plan: dict, out_dir: Path):
        self.plan = plan
        self.out_dir = out_dir
        self.ledgers, self.overruns = open_ledgers(plan, out_dir)
        self.lock = threading.Lock()
        self.stop_event = threading.Event()

    def _record_open(self, tickets: dict[str | None, str], amounts: dict[str | None, float]) -> None:
        cur = load_open_reservations(self.out_dir)
        ts = now()
        for k, t in tickets.items():
            cur.append(
                {
                    "key": "__all__" if k is None else k,
                    "ticket": t,
                    "reserved_usd": amounts[k],
                    "call_started": False,
                    "at": ts,
                }
            )
        save_open_reservations(self.out_dir, cur)

    def mark_started(self, tickets: dict[str | None, str]) -> None:
        tset = set(tickets.values())
        with self.lock:
            cur = load_open_reservations(self.out_dir)
            changed = False
            for rec in cur:
                if rec.get("ticket") in tset and not rec.get("call_started"):
                    rec["call_started"] = True
                    changed = True
            if changed:
                save_open_reservations(self.out_dir, cur)

    def _clear_open(self, tickets: dict[str | None, str]) -> None:
        tset = set(tickets.values())
        cur = [rec for rec in load_open_reservations(self.out_dir) if rec.get("ticket") not in tset]
        save_open_reservations(self.out_dir, cur)

    def reserve(self, model: str, arm: str) -> dict[str | None, str]:
        res_map = self.plan["budget"]["reserve_per_turn_usd"]
        rate = self.plan["rate_card"]
        amounts: dict[str, float] = {}
        prov = runlib.model_provider(model, rate)
        amounts[prov] = amounts.get(prov, 0.0) + float(res_map[model])
        if arm in OMMS_ARMS:
            side_model = self.plan["settings"]["side_model"]["model"]
            sprov = runlib.model_provider(side_model, rate)
            amounts[sprov] = amounts.get(sprov, 0.0) + float(res_map.get(side_model, 0.05))
        needed: dict[str | None, float] = {None: sum(amounts.values())}
        for p, amt in amounts.items():
            if p in self.ledgers:
                needed[p] = amt
        with self.lock:
            if self.stop_event.is_set():
                raise BudgetStop("Budget stop already triggered.")
            for k, amt in needed.items():
                if self.ledgers[k].used + self.overruns[k] + amt > self.ledgers[k].state["limit"]:
                    self.stop_event.set()
                    raise BudgetStop(f"Ledger ceiling reached for {k or 'combined'}.")
            tickets = {k: self.ledgers[k].reserve(amt) for k, amt in needed.items()}
            self._record_open(tickets, needed)
            return tickets

    def _settle_one(self, key: str | None, ticket: str | None, cost: float) -> None:
        ledger = self.ledgers[key]
        reserved = ledger.state["calls"][ticket] if ticket else 0.0
        if ticket:
            ledger.settle(ticket, min(cost, reserved))
        if cost > reserved:
            excess = cost - reserved
            try:
                ledger.settle(ledger.reserve(excess), excess)
            except ValueError:
                name = "budget-overruns.jsonl" if key is None else f"budget-overruns-{key}.jsonl"
                runlib.append_line(self.out_dir / name, {"at": now(), "usd": excess})
                self.overruns[key] += excess
                self.stop_event.set()

    def settle(
        self,
        tickets: dict[str | None, str],
        *,
        agent_cost: float,
        agent_provider: str = "anthropic",
        side_cost: float = 0.0,
        side_provider: str = "openrouter",
    ) -> None:
        by_prov: dict[str, float] = {agent_provider: agent_cost}
        if side_cost > 0:
            by_prov[side_provider] = by_prov.get(side_provider, 0.0) + side_cost
        with self.lock:
            self._settle_one(None, tickets.get(None), agent_cost + side_cost)
            for p, ticket in tickets.items():
                if p is not None and p in self.ledgers:
                    self._settle_one(p, ticket, by_prov.pop(p, 0.0))
            for sp, sc in by_prov.items():
                if sc > 0 and sp in self.ledgers:
                    self._settle_one(sp, None, sc)
            self._clear_open(tickets)
