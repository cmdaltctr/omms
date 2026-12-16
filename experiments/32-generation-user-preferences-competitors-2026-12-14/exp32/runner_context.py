"""Thread-safe `RunnerContext` managing vendor routes, budget reservations, and row writes."""

from __future__ import annotations

import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import rules
import runlib
from spending import Budget

from exp32.budget import load_open_reservations, save_open_reservations
from exp32.competitor_meta import STATEFUL_ARMS
from exp32.guards import OutageGuard
from exp32.paths import PREFS_PATH, SIDE_CALLS_FILE, BudgetStop, RunAborted, now
from exp32.relay import SideModelRelay


def _count_file_lines(path: Path) -> int:
    if not path.is_file():
        return 0
    try:
        return sum(1 for ln in path.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip())
    except OSError:
        return 0


class RunnerContext:
    """Thread-safe shared runner state across sequences of one phase."""

    def __init__(
        self,
        *,
        phase: str,
        plan: dict,
        surviving: list[str],
        ledgers: dict[str | None, Budget],
        overruns: dict[str | None, float],
        done: set,
        cache: Path | None,
        keys: dict[str, str],
        out_dir: Path,
        relay: SideModelRelay,
        outage_guard: OutageGuard,
        adapter_overrides: dict[str, dict[str, Any]] | None = None,
        rows_path: Path | None = None,
        predictions_path: Path | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
        monotonic_fn: Callable[[], float] = time.monotonic,
    ):
        self.phase = phase
        self.plan = plan
        self.surviving = surviving
        self.ledgers = ledgers
        self.overruns = overruns
        self.done = done
        self.cache = cache
        self.keys = keys
        self.out_dir = out_dir
        self.relay = relay
        self.outage_guard = outage_guard
        self.adapter_overrides = adapter_overrides
        self.rows_path = rows_path or (out_dir / "rows.jsonl")
        self.predictions_path = predictions_path or (out_dir / "predictions.jsonl")
        # Callers pass None to mean the real clock; a None here crashed the retry path.
        self._injected_sleep = sleep_fn is not None and sleep_fn is not time.sleep
        self.sleep_fn = sleep_fn or time.sleep
        self.monotonic_fn = monotonic_fn or time.monotonic
        self.prefs = rules.load_preferences(PREFS_PATH)
        self.rows_lock = threading.Lock()
        self.budget_lock = threading.Lock()
        self.paused_lock = threading.Lock()
        self.stop_event = threading.Event()
        self.stop_exc: BaseException | None = None

    def request_stop(self, exc: BaseException) -> None:
        """Record the first stop-causing exception and wake sibling workers."""
        with self.budget_lock:
            if self.stop_exc is None:
                self.stop_exc = exc
            self.stop_event.set()

    def wait(self, seconds: float) -> bool:
        """Pause for a retry backoff; return True when a stop was requested meanwhile.

        The live run waits on `stop_event`, so a budget, account or outage stop raised by one
        parallel sequence wakes the others at once instead of after a pause of up to 15 minutes.
        Tests inject `sleep_fn` to advance a fake clock.
        """
        if self._injected_sleep:
            self.sleep_fn(seconds)
            return self.stop_event.is_set()
        return self.stop_event.wait(max(0.0, float(seconds)))

    def coding_route(self, model: str) -> dict[str, str]:
        """Vendor-only `{provider, pi_model}` route for `model` (Owner Choice 6: no failover)."""
        primary_prov = runlib.model_provider(model, self.plan["rate_card"])
        return {"provider": primary_prov, "pi_model": model}

    def reserve(
        self,
        *,
        model: str,
        arm: str,
        run_id: str,
        position: int,
        side_provider: str | None = None,
        session_dir: str | None = None,
        prior_request_count: int = 0,
    ) -> dict[str | None, str]:
        res_map = self.plan["budget"]["reserve_per_turn_usd"]
        amounts: dict[str, float] = {}
        agent_prov = self.coding_route(model)["provider"]
        amounts[agent_prov] = amounts.get(agent_prov, 0.0) + float(res_map[model])

        if arm in STATEFUL_ARMS:
            sprov = side_provider or "openrouter"
            side_model = self.plan["settings"]["side_model"]["model"]
            samt = float(res_map.get(side_model, 0.05))
            amounts[sprov] = amounts.get(sprov, 0.0) + samt

        needed: dict[str | None, float] = {None: sum(amounts.values())}
        for prov, amt in amounts.items():
            if prov in self.ledgers:
                needed[prov] = amt

        with self.budget_lock:
            if self.stop_event.is_set():
                raise RunAborted("stopped by sibling sequence")
            if any(
                self.ledgers[k].used + self.overruns.get(k, 0.0) + amt > self.ledgers[k].state["limit"]
                for k, amt in needed.items()
            ):
                exc = BudgetStop()
                if self.stop_exc is None:
                    self.stop_exc = exc
                self.stop_event.set()
                raise exc
            tickets = {k: self.ledgers[k].reserve(amt) for k, amt in needed.items()}
            open_list = load_open_reservations(self.out_dir)
            stamp = now()
            side_offset = _count_file_lines(self.out_dir / SIDE_CALLS_FILE)
            for k, ticket in tickets.items():
                rec: dict[str, Any] = {
                    "key": "__all__" if k is None else k,
                    "ticket": ticket,
                    "run_id": run_id,
                    "model": model,
                    "phase": self.phase,
                    "position": position,
                    "reserved_usd": needed[k],
                    "call_started": False,
                    "at": stamp,
                    # Crash recovery settles a side ticket from side-model calls only.
                    "role": "side" if (k is not None and k != agent_prov) else "agent",
                    "prior_request_count": int(prior_request_count),
                    "side_calls_offset": side_offset,
                }
                if session_dir:
                    rec["session_dir"] = session_dir
                open_list.append(rec)
            save_open_reservations(self.out_dir, open_list)
            return tickets

    def mark_call_started(self, tickets: dict[str | None, str]) -> None:
        ticket_set = set(tickets.values())
        with self.budget_lock:
            open_list = load_open_reservations(self.out_dir)
            for rec in open_list:
                if rec.get("ticket") in ticket_set:
                    rec["call_started"] = True
            save_open_reservations(self.out_dir, open_list)

    def _settle_one(self, key: str | None, ticket: str | None, cost: float) -> None:
        ledger = self.ledgers[key]
        reserved = float(ledger.state["calls"][ticket]) if ticket else 0.0
        if ticket:
            ledger.settle(ticket, min(cost, reserved))
        if cost > reserved:
            excess = cost - reserved
            try:
                ledger.settle(ledger.reserve(excess), excess)
            except ValueError:
                fname = "budget-overruns.jsonl" if key is None else f"budget-overruns-{key}.jsonl"
                runlib.append_line(self.out_dir / fname, {"at": now(), "usd": excess})
                self.overruns[key] = self.overruns.get(key, 0.0) + excess
                self.stop_event.set()

    def settle(
        self,
        tickets: dict[str | None, str],
        *,
        agent_provider: str,
        agent_cost: float,
        side_costs: dict[str, float] | None = None,
    ) -> None:
        by_prov: dict[str, float] = {agent_provider: agent_cost}
        for sp, sc in (side_costs or {}).items():
            if sc > 0:
                by_prov[sp] = by_prov.get(sp, 0.0) + sc
        total_cost = sum(by_prov.values())
        ticket_set = set(tickets.values())

        with self.budget_lock:
            self._settle_one(None, tickets.get(None), total_cost)
            for prov, ticket in tickets.items():
                if prov is not None and prov in self.ledgers:
                    self._settle_one(prov, ticket, by_prov.pop(prov, 0.0))
            for sp, sc in by_prov.items():
                if sc > 0 and sp in self.ledgers:
                    self._settle_one(sp, None, sc)
            remaining = [
                rec
                for rec in load_open_reservations(self.out_dir)
                if rec.get("ticket") not in ticket_set
            ]
            save_open_reservations(self.out_dir, remaining)

    def reserve_side(
        self,
        *,
        run_id: str,
        position: int,
        side_provider: str | None = None,
    ) -> dict[str | None, str]:
        """Reserve side-model budget before post-turn competitor sync/refresh LLM calls."""
        res_map = self.plan["budget"]["reserve_per_turn_usd"]
        sprov = side_provider or "openrouter"
        side_model = self.plan["settings"]["side_model"]["model"]
        samt = float(res_map.get(side_model, 0.05))
        needed: dict[str | None, float] = {None: samt}
        if sprov in self.ledgers:
            needed[sprov] = samt

        with self.budget_lock:
            if self.stop_event.is_set():
                raise RunAborted("stopped by sibling sequence")
            if any(
                self.ledgers[k].used + self.overruns.get(k, 0.0) + amt > self.ledgers[k].state["limit"]
                for k, amt in needed.items()
            ):
                exc = BudgetStop()
                if self.stop_exc is None:
                    self.stop_exc = exc
                self.stop_event.set()
                raise exc
            tickets = {k: self.ledgers[k].reserve(amt) for k, amt in needed.items()}
            open_list = load_open_reservations(self.out_dir)
            stamp = now()
            side_offset = _count_file_lines(self.out_dir / SIDE_CALLS_FILE)
            for k, ticket in tickets.items():
                open_list.append(
                    {
                        "key": "__all__" if k is None else k,
                        "ticket": ticket,
                        "run_id": run_id,
                        "phase": self.phase,
                        "position": position,
                        "reserved_usd": needed[k],
                        "call_started": False,
                        "at": stamp,
                        "role": "side",
                        "side_calls_offset": side_offset,
                    }
                )
            save_open_reservations(self.out_dir, open_list)
            return tickets

    def settle_side(
        self,
        tickets: dict[str | None, str],
        *,
        side_costs: dict[str, float] | None = None,
    ) -> None:
        """Settle post-turn competitor sync/refresh side-model token costs into the ledgers."""
        by_prov: dict[str, float] = {}
        for sp, sc in (side_costs or {}).items():
            if sc > 0:
                by_prov[sp] = by_prov.get(sp, 0.0) + sc
        total_cost = sum(by_prov.values())
        ticket_set = set(tickets.values())

        with self.budget_lock:
            self._settle_one(None, tickets.get(None), total_cost)
            for prov, ticket in tickets.items():
                if prov is not None and prov in self.ledgers:
                    self._settle_one(prov, ticket, by_prov.pop(prov, 0.0))
            for sp, sc in by_prov.items():
                if sc > 0 and sp in self.ledgers:
                    self._settle_one(sp, None, sc)
            remaining = [
                rec
                for rec in load_open_reservations(self.out_dir)
                if rec.get("ticket") not in ticket_set
            ]
            save_open_reservations(self.out_dir, remaining)

    def write_row(self, row: dict, patch: str | None) -> None:
        with self.rows_lock:
            self.rows_path.parent.mkdir(parents=True, exist_ok=True)
            if patch is not None:
                self.predictions_path.parent.mkdir(parents=True, exist_ok=True)
                runlib.append_line(
                    self.predictions_path,
                    {
                        "instance_id": row["instance_id"],
                        "model_name_or_path": row["run_id"],
                        "model_patch": patch,
                    },
                )
            runlib.append_line(self.rows_path, row)
            self.done.add((row["phase"], row["run_id"], row["position"]))
