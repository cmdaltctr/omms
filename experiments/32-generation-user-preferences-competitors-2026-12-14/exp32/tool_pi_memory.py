"""pi-memory v0.4.2 fallback competitor adapter."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from exp32.competitor_base import CompetitorAdapter


class PiMemoryAdapter(CompetitorAdapter):
    slug = "pi-memory"

    def _build_tool_config(
        self,
        mode: str,
        *,
        seq_dir: Path,
        block: int,
        repo: str,
        side_relay_url: str | None,
        port: int | None,
        aux_port: int | None,
    ) -> dict[str, Any]:
        meta = self.load_spec()
        tdir = self.tool_dir()
        home_dir = seq_dir / "home"
        pm_dir = home_dir / ".pi" / "agent" / "memory"
        return {
            "slug": self.slug,
            "mode": mode,
            "state_dir": pm_dir,
            "state_root": pm_dir,
            "pi_extension": str(tdir / meta["pi_extension_relpath"]),
            "env": {
                "PI_MEMORY_DIR": str(pm_dir),
                "PI_MEMORY_SNAPSHOT": "stable",
                "PI_MEMORY_QMD_UPDATE": "off",
                "PI_MEMORY_EXIT_SUMMARY_MODEL": "openrouter/deepseek/deepseek-v4.1-flash-1017",
            },
            "files": {},
            "provider": "openrouter",
            "side_model": "deepseek/deepseek-v4.1-flash-1017",
            "health_url": None,
        }
