"""agentmemory v0.9.36 fallback competitor adapter."""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

from exp32 import host_utils
from exp32.competitor_base import CompetitorAdapter


class AgentMemoryAdapter(CompetitorAdapter):
    slug = "agentmemory"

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
        http_port = port or host_utils.allocate_free_port()
        api_base = side_relay_url or "https://openrouter.ai/api/v1"
        am_dir = home_dir / ".agentmemory"
        viewer_port = http_port + 2
        engine_port = aux_port or host_utils.allocate_free_port(exclude={http_port, viewer_port})
        dotenv_lines = [
            "AGENTMEMORY_LLM_PROVIDER=openrouter",
            "OPENROUTER_MODEL=deepseek/deepseek-v4.1-flash-1017",
            f"OPENROUTER_BASE_URL={api_base}",
            "EMBEDDING_PROVIDER=local",
            f"III_REST_PORT={http_port}",
            f"III_VIEWER_PORT={viewer_port}",
            f"III_ENGINE_PORT={engine_port}",
            "III_TELEMETRY_ENABLED=false",
        ]
        env = {
            "CI": "1",
            "AGENTMEMORY_DATA_DIR": str(am_dir),
            "AGENTMEMORY_ENV_FILE": str(am_dir / ".env"),
            "AGENTMEMORY_URL": f"http://127.0.0.1:{http_port}",
            "III_REST_PORT": str(http_port),
            "III_VIEWER_PORT": str(viewer_port),
            "III_ENGINE_PORT": str(engine_port),
            "III_TELEMETRY_ENABLED": "false",
        }
        if mode == "cross_repo":
            env["AGENTMEMORY_PROJECT_NAME"] = "exp32-seq"
        return {
            "slug": self.slug,
            "mode": mode,
            "port": http_port,
            "state_dir": am_dir,
            "state_root": am_dir,
            "pi_extension": str(tdir / meta["pi_extension_relpath"]),
            "cli_bin": str(tdir / meta["cli_relpath"]),
            "env": env,
            "files": {str(am_dir / ".env"): "\n".join(dotenv_lines) + "\n"},
            "provider": "openrouter",
            "side_model": "deepseek/deepseek-v4.1-flash-1017",
            "health_url": f"http://127.0.0.1:{http_port}/agentmemory/livez",
        }

    def _transform_rendered_file(self, rendered: str, or_key: str) -> str:
        if or_key and "OPENROUTER_API_KEY=" not in rendered:
            return rendered + f"OPENROUTER_API_KEY={or_key}\n"
        return rendered

    def _launch_daemon(
        self,
        *,
        cfg: dict[str, Any],
        state_dir: Path,
        home_dir: Path,
        daemon_env: dict[str, str],
        effective_log: Path,
        log_fh: Any,
        bun_bin: str | None,
        node_bin: str | None,
        uvx_bin: str | None,
    ) -> tuple[subprocess.Popen | None, list[str] | None]:
        proc = subprocess.Popen(
            [cfg["cli_bin"]],
            cwd=home_dir,
            env=daemon_env,
            stdin=subprocess.DEVNULL,
            stdout=log_fh,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
        return proc, [cfg["cli_bin"], "stop", "--force"]
