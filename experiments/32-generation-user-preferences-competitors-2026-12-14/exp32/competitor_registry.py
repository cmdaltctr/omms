"""Registry mapping competitor slugs to adapter classes and health timeouts."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from exp32.competitor_base import CompetitorAdapter
from exp32.competitor_session import DEFAULT_COMPETITOR_HEALTH_TIMEOUT_SECONDS
from exp32.paths import COMPETITORS_DIR
from exp32.tool_agentmemory import AgentMemoryAdapter
from exp32.tool_claude_mem import ClaudeMemAdapter
from exp32.tool_hindsight import HindsightAdapter
from exp32.tool_openviking import OpenVikingAdapter
from exp32.tool_pi_memory import PiMemoryAdapter

ADAPTER_CLASSES: dict[str, type[CompetitorAdapter]] = {
    "hindsight": HindsightAdapter,
    "claude-mem": ClaudeMemAdapter,
    "openviking": OpenVikingAdapter,
    "agentmemory": AgentMemoryAdapter,
    "pi-memory": PiMemoryAdapter,
}


def build_adapter(
    slug: str,
    *,
    tools_root: Path | None = None,
    competitors_dir: Path = COMPETITORS_DIR,
    override_specs: dict[str, dict[str, Any]] | None = None,
) -> CompetitorAdapter:
    spec = (override_specs or {}).get(slug)
    cls = ADAPTER_CLASSES.get(slug, CompetitorAdapter)
    adapter = cls(spec=spec, tools_root=tools_root, competitors_dir=competitors_dir)
    if cls is CompetitorAdapter:
        adapter.slug = slug
    return adapter


def competitor_health_timeout(plan: dict, slug: str) -> float:
    """Return configured competitor startup health timeout in seconds from `plan.json`."""
    rt = plan.get("runtime") or {}
    by_slug = rt.get("competitor_health_timeouts_seconds") or {}
    if isinstance(by_slug, dict) and slug in by_slug and by_slug[slug] is not None:
        return float(by_slug[slug])
    if rt.get("competitor_health_timeout_seconds") is not None:
        return float(rt["competitor_health_timeout_seconds"])
    cls = ADAPTER_CLASSES.get(slug)
    if cls is not None:
        return float(cls.default_health_timeout)
    return float(DEFAULT_COMPETITOR_HEALTH_TIMEOUT_SECONDS)
