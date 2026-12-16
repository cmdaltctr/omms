"""Shared `CompetitorSession` and `CompetitorAdapter` lifecycle base class for Experiment 32."""

from __future__ import annotations

import json
import os
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from exp32 import host_utils, process_lifecycle
from exp32.competitor_meta import (
    PINNED_COMPETITOR_METADATA,
    CompetitorStartError,
    CompetitorVendorGapError,
)
from exp32.competitor_session import (
    DEFAULT_COMPETITOR_HEALTH_TIMEOUT_SECONDS,
    CompetitorSession,
    format_session_log_tail,
    stop_competitor_session,
)
from exp32.paths import COMPETITORS_DIR, HERE


class CompetitorAdapter:
    """Uniform adapter interface behind which `C1`, `C2`, `C1d`, and `C2d` execute."""

    slug: str = "abstract"
    default_provider: str = "openrouter"
    default_side_model: str | None = "deepseek/deepseek-v4.1-flash-1017"
    default_health_timeout: float = DEFAULT_COMPETITOR_HEALTH_TIMEOUT_SECONDS

    def __init__(
        self,
        *,
        spec: dict[str, Any] | None = None,
        tools_root: Path | None = None,
        competitors_dir: Path = COMPETITORS_DIR,
    ):
        self.competitors_dir = competitors_dir
        self.tools_root = tools_root or (HERE / "output" / "tools")
        self._explicit_spec = spec

    def pinned_meta(self) -> dict[str, Any]:
        return dict(PINNED_COMPETITOR_METADATA.get(self.slug) or {})

    def load_spec(self) -> dict[str, Any]:
        if self._explicit_spec is not None:
            return dict(self._explicit_spec)
        json_override = self.competitors_dir / f"{self.slug}.json"
        if json_override.is_file():
            return {**self.pinned_meta(), **json.loads(json_override.read_text(encoding="utf-8"))}
        return self.pinned_meta()

    def tool_dir(self) -> Path:
        return self.tools_root / self.slug

    def cache_dir(self, root: Path | None = None) -> Path:
        return (root or self.tools_root) / "cache" / self.slug

    def _extra_unresolved_gaps(self, meta: dict[str, Any], tdir: Path) -> list[str]:
        return []

    def unresolved_gaps(self) -> tuple[str, ...]:
        """Check whether the tool binaries/extensions are staged in `output/tools/<slug>`."""
        if self._explicit_spec is not None:
            declared = tuple(self._explicit_spec.get("unresolved_gaps") or ())
            if declared:
                return declared
            ext = self._explicit_spec.get("pi_extension")
            if not ext or not Path(str(ext)).is_file():
                return (f"missing_pi_extension:{ext}",)
            return ()

        meta = self.load_spec()
        if not meta:
            return (f"unregistered_competitor:{self.slug}",)
        tdir = self.tool_dir()
        rel_ext = meta.get("pi_extension_relpath")
        gaps: list[str] = []
        if not rel_ext or not (tdir / rel_ext).is_file():
            gaps.append(f"not_installed:{tdir / str(rel_ext or 'pi-extension')}")
        gaps.extend(self._extra_unresolved_gaps(meta, tdir))
        return tuple(gaps)

    def _install_extra(self, root: Path, meta: dict[str, Any]) -> None:
        return

    def install(self, install_root: Path | None = None) -> dict[str, Any]:
        """Install pinned vendor npm/PyPI packages into `output/tools/` per `competitors/<slug>.md`."""
        root = install_root or self.tools_root
        tdir = root / self.slug
        tdir.mkdir(parents=True, exist_ok=True)
        meta = self.load_spec()

        if self._explicit_spec is not None and self._explicit_spec.get("install_cmd"):
            subprocess.run(self._explicit_spec["install_cmd"], cwd=tdir, check=True, timeout=300)
            return {"slug": self.slug, "tool_dir": str(tdir)}

        npm_pkgs: list[str] = []
        if meta.get("npm_package"):
            npm_pkgs.append(str(meta["npm_package"]))
        if meta.get("npm_packages"):
            npm_pkgs.extend(str(p) for p in meta["npm_packages"])
        if npm_pkgs:
            subprocess.run(
                ["npm", "--prefix", str(tdir), "install", "--no-save", "--ignore-scripts", *npm_pkgs],
                check=True,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=300,
            )

        self._install_extra(root, meta)
        return {"slug": self.slug, "tag": meta.get("tag"), "tool_dir": str(tdir)}

    def _warm_tool(
        self,
        root: Path,
        cdir: Path,
        receipt_path: Path,
        *,
        force: bool,
    ) -> dict[str, Any] | None:
        return None

    def warm(self, tools_root: Path | None = None, *, force: bool = False) -> dict[str, Any]:
        """Pre-download local embedding/reranker models and embedded DB binaries into a shared read-only cache."""
        root = tools_root or self.tools_root
        if root != self.tools_root:
            helper = type(self)(tools_root=root, competitors_dir=self.competitors_dir)
            if type(self) is CompetitorAdapter:
                helper.slug = self.slug
            return helper.warm(force=force)

        gaps = self.unresolved_gaps()
        if gaps:
            raise CompetitorVendorGapError(self.slug, gaps)

        cdir = self.cache_dir(root)
        receipt_path = cdir / "warm-receipt.json"

        tool_receipt = self._warm_tool(root, cdir, receipt_path, force=force)
        if tool_receipt is not None:
            return tool_receipt

        cdir.mkdir(parents=True, exist_ok=True)
        receipt = {"slug": self.slug, "models": list(self.pinned_meta().get("local_models") or []), "read_only": True}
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
        raise CompetitorVendorGapError(self.slug, (f"unsupported_competitor:{self.slug}",))

    def config_for(
        self,
        mode: str,
        *,
        seq_dir: Path,
        block: int,
        repo: str,
        side_relay_url: str | None = None,
        port: int | None = None,
        aux_port: int | None = None,
    ) -> dict[str, Any]:
        """Build vendor configuration for `cross_repo` (`C_k`) or `vendor_default` (`C_kd`)."""
        if mode not in ("cross_repo", "vendor_default"):
            raise ValueError(f"Unknown competitor mode {mode!r}")

        if self._explicit_spec is not None:
            gaps = self.unresolved_gaps()
            if gaps:
                raise CompetitorVendorGapError(self.slug, gaps)
            default_global = bool(self._explicit_spec.get("vendor_default_is_global", False))
            base_state = seq_dir / "competitor-state" / self.slug
            state_dir = base_state if (mode == "cross_repo" or default_global) else base_state / f"block-{block}"
            m_cfg = self._explicit_spec.get(f"{mode}_config") or {}
            raw_env = {**(self._explicit_spec.get("common_env") or {}), **(m_cfg.get("env") or {})}
            tokens = {
                "{seq_dir}": str(seq_dir),
                "{state_dir}": str(state_dir),
                "{work_root}": str(seq_dir / "work"),
                "{block}": str(block),
                "{repo}": repo,
                "{repo_slug}": repo.replace("/", "__"),
                "{side_api_url}": side_relay_url or "https://openrouter.ai/api/v1",
            }
            env = {}
            for k, v in raw_env.items():
                s = str(v)
                for ph, tv in tokens.items():
                    s = s.replace(ph, tv)
                env[str(k)] = s
            return {
                "slug": self.slug,
                "mode": mode,
                "state_dir": state_dir,
                "state_root": base_state,
                "pi_extension": str(self._explicit_spec["pi_extension"]),
                "env": env,
                "files": m_cfg.get("files") or {},
                "provider": str(self._explicit_spec.get("provider") or self.default_provider),
                "side_model": self._explicit_spec.get("side_model", self.default_side_model),
                "health_url": self._explicit_spec.get("health_url"),
            }

        return self._build_tool_config(
            mode,
            seq_dir=seq_dir,
            block=block,
            repo=repo,
            side_relay_url=side_relay_url,
            port=port,
            aux_port=aux_port,
        )

    def _transform_config_file(self, content: Any, or_key: str) -> Any:
        return content

    def _transform_rendered_file(self, rendered: str, or_key: str) -> str:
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
        return None, None

    def start(
        self,
        *,
        arm: str,
        mode: str,
        seq_dir: Path,
        block: int,
        repo: str,
        side_relay_url: str | None = None,
        extra_keys: dict[str, str] | None = None,
        health_timeout_seconds: float | None = None,
        log_path: Path | None = None,
    ) -> CompetitorSession:
        """Write vendor config files, start any isolated daemon in `seq_dir/home`, and wait for readiness."""
        gaps = self.unresolved_gaps()
        if gaps:
            raise CompetitorVendorGapError(self.slug, gaps)

        cfg = self.config_for(
            mode,
            seq_dir=seq_dir,
            block=block,
            repo=repo,
            side_relay_url=side_relay_url,
        )
        state_dir: Path = cfg["state_dir"]
        state_dir.mkdir(parents=True, exist_ok=True)
        home_dir = seq_dir / "home"
        home_dir.mkdir(parents=True, exist_ok=True)
        (home_dir / "tmp").mkdir(parents=True, exist_ok=True)

        or_key = (
            (extra_keys or {}).get("OPENROUTER_API_KEY")
            if extra_keys is not None and "OPENROUTER_API_KEY" in extra_keys
            else (os.environ.get("OPENROUTER_API_KEY") or "")
        )
        secret_vals = [v for v in ((extra_keys or {}).values()) if v] + ([or_key] if or_key else [])

        for target_str, content in (cfg.get("files") or {}).items():
            dest = Path(target_str) if Path(target_str).is_absolute() else (state_dir / target_str)
            dest.parent.mkdir(parents=True, exist_ok=True)
            content = self._transform_config_file(content, or_key)
            rendered = (
                json.dumps(content, indent=2) + "\n"
                if isinstance(content, (dict, list))
                else str(content)
            )
            rendered = self._transform_rendered_file(rendered, or_key)
            dest.write_text(rendered, encoding="utf-8")

        bun_bin = host_utils.resolve_tool_binary("bun")
        node_bin = host_utils.resolve_tool_binary("node")
        uvx_bin = host_utils.resolve_tool_binary("uvx")
        daemon_env: dict[str, str] = {
            "HOME": str(home_dir),
            "XDG_CACHE_HOME": str(home_dir / ".cache"),
            "XDG_CONFIG_HOME": str(home_dir / ".config"),
            "XDG_DATA_HOME": str(home_dir / ".local" / "share"),
            "PATH": host_utils.build_isolated_path(bun_bin, node_bin, uvx_bin),
            "LANG": os.environ.get("LANG", "en_GB.UTF-8"),
            **cfg["env"],
        }
        if or_key:
            daemon_env["OPENROUTER_API_KEY"] = or_key
            daemon_env["CLAUDE_MEM_OPENROUTER_API_KEY"] = or_key
            daemon_env["HINDSIGHT_API_LLM_API_KEY"] = or_key

        effective_log = log_path or (seq_dir / "logs" / f"{self.slug}.log")
        effective_log.parent.mkdir(parents=True, exist_ok=True)

        timeout_s = (
            float(health_timeout_seconds)
            if health_timeout_seconds is not None
            else float(
                (self._explicit_spec or {}).get("health_timeout_seconds", self.default_health_timeout)
            )
        )

        proc: subprocess.Popen | None = None
        stop_cmd: list[str] | None = None
        session: CompetitorSession | None = None

        try:
            with effective_log.open("a", encoding="utf-8") as log_fh:
                log_fh.write(
                    f"=== competitor={self.slug} arm={arm} mode={mode} port={cfg.get('port')} ===\n"
                )
                log_fh.flush()

                if self._explicit_spec is not None:
                    if self._explicit_spec.get("start_cmd"):
                        inherited = {
                            k: v
                            for k, v in os.environ.items()
                            if not k.startswith(("OMMS_", "CLAUDE_MEM_", "HINDSIGHT_", "PG0_"))
                        }
                        proc = subprocess.Popen(
                            self._explicit_spec["start_cmd"],
                            cwd=state_dir,
                            env={**inherited, **daemon_env},
                            stdin=subprocess.DEVNULL,
                            stdout=log_fh,
                            stderr=subprocess.STDOUT,
                            start_new_session=True,
                        )
                    stop_cmd = self._explicit_spec.get("stop_cmd")
                else:
                    proc, stop_cmd = self._launch_daemon(
                        cfg=cfg,
                        state_dir=state_dir,
                        home_dir=home_dir,
                        daemon_env=daemon_env,
                        effective_log=effective_log,
                        log_fh=log_fh,
                        bun_bin=bun_bin,
                        node_bin=node_bin,
                        uvx_bin=uvx_bin,
                    )

            session = CompetitorSession(
                slug=self.slug,
                arm=arm,
                mode=mode,
                extensions=[cfg["pi_extension"]],
                env=cfg["env"],
                state_dirs=[(f"competitor-{self.slug}", cfg["state_root"])],
                provider=cfg["provider"],
                side_model=cfg["side_model"],
                health_url=cfg.get("health_url"),
                process=proc,
                stop_cmd=stop_cmd,
                stop_env=daemon_env,
                log_path=effective_log,
                scratch_home=home_dir,
                seq_dir=seq_dir,
                metadata={
                    "state_dir": str(state_dir),
                    "port": cfg.get("port"),
                    "pg_port": cfg.get("pg_port"),
                    "log_path": str(effective_log),
                },
            )

            if session.health_url:
                deadline = time.monotonic() + max(0.1, timeout_s)
                last_chk: dict[str, Any] = {"ok": False, "detail": "health poll did not run"}
                while True:
                    last_chk = self.health_check(session)
                    if last_chk.get("ok"):
                        break
                    if session.process is not None and session.process.poll() is not None:
                        tail = format_session_log_tail(session, extra_secrets=secret_vals)
                        raise CompetitorStartError(
                            self.slug,
                            str(last_chk.get("detail") or f"exited with code {session.process.returncode}"),
                            log_path=effective_log,
                            log_tail=tail,
                        )
                    now_mono = time.monotonic()
                    if now_mono >= deadline:
                        tail = format_session_log_tail(session, extra_secrets=secret_vals)
                        raise CompetitorStartError(
                            self.slug,
                            f"Timed out after {timeout_s:.1f}s waiting for {session.health_url} "
                            f"({last_chk.get('detail')})",
                            log_path=effective_log,
                            log_tail=tail,
                        )
                    time.sleep(min(0.25, max(0.02, deadline - now_mono)))

            return session
        except BaseException:
            if session is not None:
                self.stop(session)
            else:
                if proc is not None and proc.poll() is None:
                    try:
                        proc.terminate()
                        proc.wait(timeout=5)
                    except (OSError, subprocess.TimeoutExpired):
                        try:
                            proc.kill()
                            proc.wait(timeout=2)
                        except (OSError, subprocess.TimeoutExpired):
                            pass
                process_lifecycle.terminate_processes_for_paths([home_dir, state_dir])
            raise

    def _check_health_body(self, body: str) -> dict[str, Any] | None:
        return None

    def health_check(self, session: CompetitorSession) -> dict[str, Any]:
        for ext in session.extensions:
            if not Path(ext).is_file():
                return {"ok": False, "detail": f"Missing Pi extension: {ext}"}
        if session.process is not None and session.process.poll() is not None:
            return {
                "ok": False,
                "detail": f"Competitor process exited early with code {session.process.returncode}",
            }
        if session.health_url:
            try:
                with urllib.request.urlopen(session.health_url, timeout=5) as resp:
                    body = resp.read().decode("utf-8", "replace")
                    if resp.status >= 400:
                        return {"ok": False, "detail": f"HTTP {resp.status} from {session.health_url}"}
                    body_err = self._check_health_body(body)
                    if body_err is not None:
                        return body_err
            except (OSError, urllib.error.URLError, json.JSONDecodeError) as exc:
                return {"ok": False, "detail": f"Health URL {session.health_url} unreachable: {exc}"}
        return {"ok": True, "detail": "healthy"}

    def stop(self, session: CompetitorSession) -> dict[str, Any]:
        """Stop all processes spawned for `session` and verify zero scratch-home leftovers remain."""
        return stop_competitor_session(session, slug=self.slug)
