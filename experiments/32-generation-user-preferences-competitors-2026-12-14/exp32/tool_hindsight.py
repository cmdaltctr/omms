"""Hindsight v1.3.2 competitor adapter and post-session operations drain."""

from __future__ import annotations

import json
import shutil
import subprocess
import time
import urllib.error
import urllib.parse
from pathlib import Path
from typing import Any

from exp32 import host_utils, process_lifecycle
from exp32.competitor_base import CompetitorAdapter

_HINDSIGHT_TERMINAL_OP_STATUSES = frozenset({"completed", "failed", "cancelled", "error"})


class HindsightAdapter(CompetitorAdapter):
    slug = "hindsight"
    default_health_timeout = 240.0

    def _extra_unresolved_gaps(self, meta: dict[str, Any], tdir: Path) -> list[str]:
        if not (self.tools_root / "venv-hindsight" / "bin" / "hindsight-api").is_file():
            return [f"not_installed:{self.tools_root / 'venv-hindsight/bin/hindsight-api'}"]
        return []

    def _install_extra(self, root: Path, meta: dict[str, Any]) -> None:
        venv_dir = root / "venv-hindsight"
        if not (venv_dir / "bin" / "hindsight-api").is_file():
            subprocess.run(["python3", "-m", "venv", str(venv_dir)], check=True, timeout=120)
            subprocess.run(
                [str(venv_dir / "bin" / "pip"), "install", *meta["pypi_packages"]],
                check=True,
                timeout=600,
            )

    def _warm_tool(
        self,
        root: Path,
        cdir: Path,
        receipt_path: Path,
        *,
        force: bool,
    ) -> dict[str, Any] | None:
        hf_dir = cdir / "hf"
        hub_dir = hf_dir / "hub"
        pg0_install_dir = cdir / "pg0-installation"
        if (
            not force
            and receipt_path.is_file()
            and hub_dir.is_dir()
            and pg0_install_dir.is_dir()
            and any(pg0_install_dir.iterdir())
        ):
            return json.loads(receipt_path.read_text(encoding="utf-8"))

        cdir.mkdir(parents=True, exist_ok=True)
        host_utils._set_tree_writable(hf_dir, True)
        host_utils._set_tree_writable(pg0_install_dir, True)
        hub_dir.mkdir(parents=True, exist_ok=True)

        warm_home = cdir / "warm-home"
        if warm_home.exists():
            shutil.rmtree(warm_home)
        warm_home.mkdir(parents=True, exist_ok=True)

        venv_py = root / "venv-hindsight" / "bin" / "python"
        need_pg0 = not (pg0_install_dir.is_dir() and any(pg0_install_dir.iterdir()))
        pg_port = host_utils.allocate_free_port()
        warm_code = (
            "import asyncio, os\n"
            "from hindsight_api.engine.embeddings import create_embeddings_from_env\n"
            "from hindsight_api.engine.cross_encoder import create_cross_encoder_from_env\n"
            "async def _main():\n"
            "    emb = create_embeddings_from_env()\n"
            "    await emb.initialize()\n"
            "    ce = create_cross_encoder_from_env()\n"
            "    await ce.initialize()\n"
            "asyncio.run(_main())\n"
        )
        if need_pg0:
            warm_code += (
                "from pg0 import Pg0\n"
                f"pg = Pg0(name='warm', port={pg_port})\n"
                "pg.start()\n"
                "pg.stop()\n"
            )
        warm_env = {
            "HOME": str(warm_home),
            "PATH": host_utils.build_isolated_path(str(venv_py)),
            "HF_HOME": str(hf_dir),
            "HF_HUB_CACHE": str(hub_dir),
            "HINDSIGHT_API_EMBEDDINGS_PROVIDER": "local",
            "HINDSIGHT_API_RERANKER_PROVIDER": "local",
            "TOKENIZERS_PARALLELISM": "false",
        }
        try:
            subprocess.run(
                [str(venv_py), "-c", warm_code],
                cwd=warm_home,
                env=warm_env,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                check=True,
                timeout=900,
            )
            built_pg0 = warm_home / ".pg0" / "installation"
            if need_pg0 and built_pg0.is_dir():
                if pg0_install_dir.exists():
                    shutil.rmtree(pg0_install_dir)
                shutil.move(str(built_pg0), str(pg0_install_dir))
        finally:
            process_lifecycle.terminate_processes_for_paths([warm_home])
            shutil.rmtree(warm_home, ignore_errors=True)

        host_utils._set_tree_writable(hub_dir, False)
        host_utils._set_tree_writable(pg0_install_dir, False)
        receipt = {
            "slug": self.slug,
            "models": list(self.pinned_meta().get("local_models") or []),
            "hf_hub_cache": str(hub_dir),
            "pg0_installation": str(pg0_install_dir),
            "read_only": True,
        }
        receipt_path.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
        return receipt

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
        # Source-verified against @vectorize-io/hindsight-coding-agents@0.9.1 (v1.3.2):
        # - Real config keys (src/core/config.ts): serverMode, apiUrl, autoInject ("reflect"),
        #   retainSessions (true), autoSeed (true — also seeds the 5 built-in pages including
        #   "Conventions and patterns"), codebaseSurvey (true — no-op on Pi in src/core/survey.ts),
        #   gitIngest ("message" — vendor default, safe on shared banks via `gitlog:<repoName>`, #3877),
        #   reflectTimeoutMs (60000 — allowed departure for side-model parity; OpenRouter DeepSeek
        #   V4.1 Flash p95 latency 32.58 s exceeds the 15 s vendor default), autoUpdate (false).
        # - Server env sets HINDSIGHT_API_REFLECT_MAX_COMPLETION_TOKENS="16000" (documented in
        #   .env.example:123 and reflect/agent.py:688-692) so reasoning tokens in reflect_tool_call
        #   do not trip the unset 1024-token loop cap (OutputTooLongError).
        # - sessionContext is NOT set: vendor session-context.ts only accepts opaque server IDs
        #   (`page:<uuid>`), whereas seedPages() generates a random UUID per bank.
        # - Arm C1 adds bankId "exp32-seq" and pageTriggerType "auto-refresh" (default is hourly
        #   staggered cron, which never fires between back-to-back sequence sessions).
        # - Arm C1d uses vendor defaults (bankIdTemplate "coding-agent::{gitProject}", default
        #   cron page trigger), sharing the side-model-parity settings and scratch isolation.
        meta = self.load_spec()
        tdir = self.tool_dir()
        home_dir = seq_dir / "home"
        http_port = port or host_utils.allocate_free_port()
        api_base = side_relay_url or "https://openrouter.ai/api/v1"
        hs_dir = home_dir / ".hindsight"
        tmp_dir = home_dir / "tmp"
        pg_port = aux_port or host_utils.allocate_free_port(exclude={http_port})
        api_url = f"http://127.0.0.1:{http_port}"
        coding_agents_cfg: dict[str, Any] = {
            "serverMode": "self-hosted",
            "apiUrl": api_url,
            "autoInject": "reflect",
            "reflectTimeoutMs": 60000,
            "retainSessions": True,
            "autoSeed": True,
            "codebaseSurvey": True,
            "gitIngest": "message",
            "autoUpdate": False,
        }
        if mode == "cross_repo":
            coding_agents_cfg["bankId"] = "exp32-seq"
            coding_agents_cfg["pageTriggerType"] = "auto-refresh"
        else:
            coding_agents_cfg["bankIdTemplate"] = "coding-agent::{gitProject}"
        cfg_path = hs_dir / "coding-agent.json"
        env = {
            "HINDSIGHT_CONFIG": str(cfg_path),
            "HINDSIGHT_API_URL": api_url,
            "TMPDIR": str(tmp_dir),
            "HINDSIGHT_API_DATABASE_URL": f"pg0://exp32:{pg_port}",
            "HINDSIGHT_API_LLM_PROVIDER": "openrouter",
            "HINDSIGHT_API_LLM_MODEL": "deepseek/deepseek-v4.1-flash-1017",
            "HINDSIGHT_API_LLM_BASE_URL": api_base,
            "OPENAI_BASE_URL": api_base,
            "HINDSIGHT_API_REFLECT_MAX_COMPLETION_TOKENS": "16000",
            "HINDSIGHT_API_EMBEDDINGS_PROVIDER": "local",
            "HINDSIGHT_API_RERANKER_PROVIDER": "local",
            "HINDSIGHT_API_OTEL_TRACES_ENABLED": "false",
            "HINDSIGHT_API_RUN_MIGRATIONS": "true",
        }
        return {
            "slug": self.slug,
            "mode": mode,
            "port": http_port,
            "pg_port": pg_port,
            "state_dir": hs_dir,
            "state_root": hs_dir,
            "pi_extension": str(tdir / meta["pi_extension_relpath"]),
            "server_bin": str(self.tools_root / "venv-hindsight" / "bin" / "hindsight-api"),
            "env": env,
            "files": {str(cfg_path): coding_agents_cfg},
            "provider": "openrouter",
            "side_model": "deepseek/deepseek-v4.1-flash-1017",
            "health_url": f"{api_url}/health",
        }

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
        hf_scratch = home_dir / "cache" / "hf"
        hf_scratch.mkdir(parents=True, exist_ok=True)
        daemon_env["HF_HOME"] = str(hf_scratch)
        daemon_env["PATH"] = host_utils.build_isolated_path(
            cfg["server_bin"],
            bun_bin,
            node_bin,
            uvx_bin,
        )
        cdir = self.cache_dir()
        shared_hub = cdir / "hf" / "hub"
        shared_pg0 = cdir / "pg0-installation"
        if (cdir / "warm-receipt.json").is_file() and shared_hub.is_dir():
            daemon_env["HF_HUB_CACHE"] = str(shared_hub.resolve())
            daemon_env["HF_HUB_OFFLINE"] = "1"
            daemon_env["TRANSFORMERS_OFFLINE"] = "1"
        if shared_pg0.is_dir() and any(shared_pg0.iterdir()):
            pg0_dir = home_dir / ".pg0"
            pg0_dir.mkdir(parents=True, exist_ok=True)
            inst_link = pg0_dir / "installation"
            if inst_link.is_symlink() or inst_link.is_file():
                inst_link.unlink()
            if not inst_link.exists():
                inst_link.symlink_to(shared_pg0.resolve())

        bin_dir = state_dir / "bin"
        bin_dir.mkdir(parents=True, exist_ok=True)
        launcher = bin_dir / "hindsight-api"
        shutil.copy2(cfg["server_bin"], launcher)
        launcher.chmod(0o755)

        proc = subprocess.Popen(
            [str(launcher), "--host", "127.0.0.1", "--port", str(cfg["port"])],
            cwd=home_dir,
            env=daemon_env,
            stdin=subprocess.DEVNULL,
            stdout=log_fh,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
        return proc, None


def drain_hindsight_operations(
    api_url: str,
    bank_id: str,
    *,
    seq_dir: Path | None = None,
    timeout_seconds: float = 180.0,
    poll_interval: float = 0.5,
) -> dict[str, Any]:
    """Wait until detached `deepen.js` (if any) finishes and Hindsight bank operations reach 0 active."""
    root = api_url.rstrip("/")
    quoted_bank = urllib.parse.quote(bank_id, safe="")
    ops_url = f"{root}/v1/default/banks/{quoted_bank}/operations"
    t0 = time.monotonic()
    deadline = t0 + max(0.05, float(timeout_seconds))
    settled = False
    active_ops: int | None = None
    deepen_running = False

    while True:
        if seq_dir is not None:
            procs = process_lifecycle.list_processes_for_paths([seq_dir / "work", seq_dir / "home"])
            deepen_running = any("deepen.js" in str(p.get("command") or "") for p in procs)
        else:
            deepen_running = False

        try:
            code, payload = host_utils._http_json_request(
                ops_url,
                method="GET",
                timeout=min(10.0, max(1.0, deadline - time.monotonic())),
            )
            if code == 404:
                active_ops = 0
            elif code == 200:
                ops = payload.get("operations")
                if not isinstance(ops, list):
                    ops = payload.get("items") if isinstance(payload.get("items"), list) else []
                active_ops = sum(
                    1
                    for op in ops
                    if isinstance(op, dict)
                    and str(op.get("status") or "").strip().lower() not in _HINDSIGHT_TERMINAL_OP_STATUSES
                )
        except (OSError, urllib.error.URLError, ValueError):
            pass

        if not deepen_running and active_ops == 0:
            settled = True
            break
        now_m = time.monotonic()
        if now_m >= deadline:
            break
        time.sleep(min(float(poll_interval), max(0.01, deadline - now_m)))

    return {
        "bank_id": bank_id,
        "settled": settled,
        "active_operations": active_ops,
        "deepen_running": deepen_running,
        "elapsed_seconds": round(time.monotonic() - t0, 3),
    }
