"""OpenViking v0.5.9 fallback competitor adapter."""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

from exp32 import host_utils
from exp32.competitor_base import CompetitorAdapter


class OpenVikingAdapter(CompetitorAdapter):
    slug = "openviking"

    def _extra_unresolved_gaps(self, meta: dict[str, Any], tdir: Path) -> list[str]:
        if not (self.tools_root / "venv-openviking" / "bin" / "openviking-server").is_file():
            return [f"not_installed:{self.tools_root / 'venv-openviking/bin/openviking-server'}"]
        return []

    def _install_extra(self, root: Path, meta: dict[str, Any]) -> None:
        venv_dir = root / "venv-openviking"
        if not (venv_dir / "bin" / "openviking-server").is_file():
            subprocess.run(["python3", "-m", "venv", str(venv_dir)], check=True, timeout=120)
            subprocess.run(
                [str(venv_dir / "bin" / "pip"), "install", *meta["pypi_packages"]],
                check=True,
                timeout=600,
            )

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
        ov_dir = home_dir / ".openviking"
        ov_conf = {
            "server": {
                "host": "127.0.0.1",
                "port": http_port,
                "observability": {
                    "metrics": {
                        "enabled": False,
                        "exporters": {"prometheus": {"enabled": False}, "otel": {"enabled": False}},
                    },
                    "traces": {"enabled": False},
                    "logs": {"enabled": False},
                },
            },
            "storage": {
                "workspace": str(ov_dir / "data"),
                "vectordb": {"backend": "local"},
                "agfs": {"backend": "local"},
            },
            "vlm": {
                "provider": "openai",
                "api_base": api_base,
                "model": "deepseek/deepseek-v4.1-flash-1017",
                "temperature": 0.0,
                "max_tokens": 2048,
            },
            "encryption": {"enabled": False},
        }
        ovcli_conf: dict[str, Any] = {"url": f"http://127.0.0.1:{http_port}"}
        if mode == "cross_repo":
            ovcli_conf["plugin"] = {"pi": {"peerId": "exp32-seq", "workspacePeer": False}}
        return {
            "slug": self.slug,
            "mode": mode,
            "port": http_port,
            "state_dir": ov_dir,
            "state_root": ov_dir,
            "pi_extension": str(tdir / meta["pi_extension_relpath"]),
            "server_bin": str(self.tools_root / "venv-openviking" / "bin" / "openviking-server"),
            "env": {
                "OPENVIKING_CONFIG_FILE": str(ov_dir / "ov.conf"),
                "OPENVIKING_CLI_CONFIG_FILE": str(ov_dir / "ovcli.conf"),
            },
            "files": {
                str(ov_dir / "ov.conf"): ov_conf,
                str(ov_dir / "ovcli.conf"): ovcli_conf,
            },
            "provider": "openrouter",
            "side_model": "deepseek/deepseek-v4.1-flash-1017",
            "health_url": f"http://127.0.0.1:{http_port}/health",
        }

    def _transform_config_file(self, content: Any, or_key: str) -> Any:
        if isinstance(content, dict) and "vlm" in content and or_key:
            return {**content, "vlm": {**content["vlm"], "api_key": or_key}}
        return content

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
            [
                cfg["server_bin"],
                "--host",
                "127.0.0.1",
                "--port",
                str(cfg["port"]),
                "--config",
                str(state_dir / "ov.conf"),
            ],
            cwd=home_dir,
            env=daemon_env,
            stdin=subprocess.DEVNULL,
            stdout=log_fh,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
        return proc, None
