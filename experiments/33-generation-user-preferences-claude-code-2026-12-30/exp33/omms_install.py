"""Pinned om-memory-system@7.16.1 tarball install, embedding cache, and Arm R_cc config."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import shutil
import subprocess
import tarfile
import urllib.request
from pathlib import Path
from typing import Any

from exp33.global_guard import global_omms_package_roots, verify_global_omms_copies  # noqa: F401
from exp33.paths import (
    EXP32_OMMS_ARM_R_CONFIG,
    OUTPUT_DIR,
    REPO_ROOT,
    ArtefactVerificationError,
)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def sha512_integrity_file(path: Path) -> str:
    h = hashlib.sha512()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            h.update(chunk)
    return f"sha512-{base64.b64encode(h.digest()).decode('ascii')}"


def assert_not_worktree_dist(resolved_path: Path, repo_root: Path = REPO_ROOT) -> None:
    worktree_dist = (repo_root / "dist").resolve()
    target = resolved_path.resolve()
    if target == worktree_dist or worktree_dist in target.parents:
        raise ArtefactVerificationError(
            f"Refusing to load worktree build path {target}; Arm R_cc must load "
            "from the pinned npm tarball installed into output/."
        )


def _default_exp32_archive_path() -> Path:
    override = (os.environ.get("EXP32_ARCHIVE") or "").strip()
    if override:
        return Path(override)
    return (
        Path.home()
        / "Development"
        / "DATA"
        / "omms"
        / "worktree-archives"
        / "2026-12-16-chore-exp32-competitors"
        / "exp32-output-complete.tgz"
    )


def _extract_tarball_from_local_archive(tarball_path: Path, filename: str) -> bool:
    archive = _default_exp32_archive_path()
    if not archive.is_file():
        return False
    member_name = f"output/tarballs/{filename}"
    try:
        with tarfile.open(archive, "r:gz") as tf:
            try:
                member = tf.getmember(member_name)
            except KeyError:
                return False
            src = tf.extractfile(member)
            if src is None:
                return False
            tarball_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = tarball_path.with_name(tarball_path.name + ".part")
            with tmp.open("wb") as dst:
                shutil.copyfileobj(src, dst)
            tmp.replace(tarball_path)
            return True
    except (OSError, tarfile.TarError):
        return False


def ensure_pinned_tarball(
    tarball_path: Path,
    *,
    url: str,
    expected_sha256: str,
    expected_integrity: str,
    allow_download: bool = True,
) -> Path:
    """Obtain the pinned tarball (preferring local archive cache) and verify SHA-256 + SHA-512."""
    if not tarball_path.is_file():
        extracted = _extract_tarball_from_local_archive(tarball_path, tarball_path.name)
        if not extracted:
            if not allow_download:
                raise ArtefactVerificationError(f"Missing pinned tarball at {tarball_path}")
            tarball_path.parent.mkdir(parents=True, exist_ok=True)
            tmp_path = tarball_path.with_name(tarball_path.name + ".part")
            with urllib.request.urlopen(url, timeout=120) as resp:
                tmp_path.write_bytes(resp.read())
            tmp_path.replace(tarball_path)

    actual_sha256 = sha256_file(tarball_path)
    if actual_sha256 != expected_sha256:
        raise ArtefactVerificationError(
            f"SHA-256 mismatch for {tarball_path.name}: expected {expected_sha256}, got {actual_sha256}"
        )
    actual_integrity = sha512_integrity_file(tarball_path)
    if actual_integrity != expected_integrity:
        raise ArtefactVerificationError(
            f"SHA-512 integrity mismatch for {tarball_path.name}: "
            f"expected {expected_integrity}, got {actual_integrity}"
        )
    return tarball_path


def _stage_claude_plugin_manifest(
    pkg_dir: Path,
    *,
    git_ref: str,
    expected_plugin_sha256: str,
    expected_hooks_sha256: str,
    repo_root: Path = REPO_ROOT,
) -> None:
    """Overlay pinned release-tag `.claude-plugin/plugin.json` and `hooks/` onto installed npm pkg."""
    plugin_json = pkg_dir / ".claude-plugin" / "plugin.json"
    hooks_json = pkg_dir / "hooks" / "hooks.json"
    if (
        plugin_json.is_file()
        and hooks_json.is_file()
        and sha256_file(plugin_json) == expected_plugin_sha256
        and sha256_file(hooks_json) == expected_hooks_sha256
    ):
        return

    plugin_json.parent.mkdir(parents=True, exist_ok=True)
    hooks_json.parent.mkdir(parents=True, exist_ok=True)

    list_proc = subprocess.run(
        ["git", "ls-tree", "-r", "--name-only", git_ref, ".claude-plugin/plugin.json", "hooks"],
        cwd=repo_root,
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    if list_proc.returncode != 0:
        raise ArtefactVerificationError(
            f"Could not read plugin files at git ref {git_ref}: {list_proc.stderr.strip()}"
        )
    rel_files = [
        ln.strip()
        for ln in list_proc.stdout.splitlines()
        if ln.strip() and not ln.strip().endswith(".test.ts")
    ]
    for rel_path in rel_files:
        blob = subprocess.run(
            ["git", "show", f"{git_ref}:{rel_path}"],
            cwd=repo_root,
            capture_output=True,
            timeout=30,
            check=False,
        )
        if blob.returncode != 0:
            raise ArtefactVerificationError(f"git show {git_ref}:{rel_path} failed.")
        dest = pkg_dir / rel_path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(blob.stdout)

    actual_plugin = sha256_file(plugin_json)
    if actual_plugin != expected_plugin_sha256:
        raise ArtefactVerificationError(
            f"plugin.json SHA-256 mismatch: expected {expected_plugin_sha256}, got {actual_plugin}"
        )
    actual_hooks = sha256_file(hooks_json)
    if actual_hooks != expected_hooks_sha256:
        raise ArtefactVerificationError(
            f"hooks.json SHA-256 mismatch: expected {expected_hooks_sha256}, got {actual_hooks}"
        )


def install_omms_from_tarball(
    *,
    tarball_path: Path,
    install_root: Path,
    expected_version: str,
    expected_sha256: str,
    expected_integrity: str,
    tarball_url: str,
    plugin_git_ref: str = "v7.16.1",
    expected_plugin_sha256: str = "553d70e55e80524590ac8fba0272e956a0700a46c16b63eb96012eee81664e28",
    expected_hooks_sha256: str = "c4b7767c5774e72d5254cc755b9173386abb3f3f9206385b5f61980945e5a3f9",
    allow_download: bool = True,
    repo_root: Path = REPO_ROOT,
) -> dict[str, Path]:
    """Install `om-memory-system` from its verified `.tgz` into `install_root` (`output/`)."""
    ensure_pinned_tarball(
        tarball_path,
        url=tarball_url,
        expected_sha256=expected_sha256,
        expected_integrity=expected_integrity,
        allow_download=allow_download,
    )

    pkg_dir = install_root / "node_modules" / "om-memory-system"
    npm_required = {
        "web_server_js": pkg_dir / "dist" / "services" / "web-server.js",
        "claude_hook_api_js": pkg_dir / "dist" / "services" / "hooks" / "claude-hook-api.js",
        "cli_js": pkg_dir / "dist" / "cli" / "index.js",
        "launcher_mjs": pkg_dir / "bin" / "omms-launch.mjs",
    }
    plugin_required = {
        "plugin_json": pkg_dir / ".claude-plugin" / "plugin.json",
        "hooks_json": pkg_dir / "hooks" / "hooks.json",
    }
    required = {**npm_required, **plugin_required}
    receipt_path = install_root / "install-receipt.json"

    if receipt_path.is_file() and all(p.is_file() for p in required.values()):
        try:
            receipt = json.loads(receipt_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            receipt = {}
        if (
            receipt.get("tarball_sha256") == expected_sha256
            and receipt.get("version") == expected_version
            and receipt.get("plugin_json_sha256") == expected_plugin_sha256
            and receipt.get("hooks_json_sha256") == expected_hooks_sha256
        ):
            for path in required.values():
                assert_not_worktree_dist(path, repo_root=repo_root)
            return {"install_root": install_root, "pkg_dir": pkg_dir, **required}

    if not all(p.is_file() for p in npm_required.values()):
        if install_root.exists():
            shutil.rmtree(install_root)
        install_root.mkdir(parents=True, exist_ok=True)
        scratch_home = install_root / "installer-home"
        scratch_home.mkdir(parents=True, exist_ok=True)
        (install_root / "package.json").write_text(
            json.dumps({"name": "exp33-omms-scratch", "private": True}, indent=2) + "\n",
            encoding="utf-8",
        )

        env = {
            k: v
            for k, v in os.environ.items()
            if not k.startswith(("OMMS_", "NPM_CONFIG_PREFIX"))
        }
        env["HOME"] = str(scratch_home)

        bun_bin = shutil.which("bun")
        npm_bin = shutil.which("npm")
        installed = False
        last_err = ""

        if bun_bin:
            proc = subprocess.run(
                [bun_bin, "add", "--no-save", "--ignore-scripts", str(tarball_path.resolve())],
                cwd=install_root,
                env=env,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=300,
            )
            if proc.returncode == 0 and all(p.is_file() for p in npm_required.values()):
                installed = True
            else:
                last_err = (proc.stderr or proc.stdout or "").strip()

        if not installed and npm_bin:
            proc = subprocess.run(
                [
                    npm_bin,
                    "install",
                    "--no-save",
                    "--no-audit",
                    "--no-fund",
                    "--ignore-scripts",
                    "--prefer-offline",
                    str(tarball_path.resolve()),
                ],
                cwd=install_root,
                env=env,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=300,
            )
            if proc.returncode == 0 and all(p.is_file() for p in npm_required.values()):
                installed = True
            else:
                last_err = (proc.stderr or proc.stdout or last_err).strip()

        if not installed or not all(p.is_file() for p in npm_required.values()):
            raise ArtefactVerificationError(
                f"Failed to install {tarball_path.name} into {install_root}: {last_err}"
            )

    _stage_claude_plugin_manifest(
        pkg_dir,
        git_ref=plugin_git_ref,
        expected_plugin_sha256=expected_plugin_sha256,
        expected_hooks_sha256=expected_hooks_sha256,
        repo_root=repo_root,
    )

    pkg_meta = json.loads((pkg_dir / "package.json").read_text(encoding="utf-8"))
    actual_version = pkg_meta.get("version")
    if actual_version != expected_version:
        raise ArtefactVerificationError(
            f"Installed om-memory-system version {actual_version!r} != expected {expected_version!r}"
        )

    for path in required.values():
        assert_not_worktree_dist(path, repo_root=repo_root)

    receipt_path.write_text(
        json.dumps(
            {
                "package": "om-memory-system",
                "version": actual_version,
                "tarball_sha256": expected_sha256,
                "tarball_integrity": expected_integrity,
                "plugin_git_ref": plugin_git_ref,
                "plugin_json_sha256": expected_plugin_sha256,
                "hooks_json_sha256": expected_hooks_sha256,
                "pkg_dir": str(pkg_dir),
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    return {"install_root": install_root, "pkg_dir": pkg_dir, **required}


def locate_embedding_cache(environ: dict[str, str] | None = None) -> Path | None:
    env = environ if environ is not None else dict(os.environ)
    override = (env.get("OMMS_EMBED_CACHE") or "").strip()
    candidates = [Path(override)] if override else []
    home = Path.home()
    candidates.extend([home / ".omms" / "data" / ".cache", home / ".cache" / "omms-test-models"])
    for cand in candidates:
        if (cand / "Xenova" / "nomic-embed-text-v1" / "onnx" / "model.onnx").is_file():
            return cand
    return None


def verify_embedding_cache(cache_dir: Path, expected_hashes: dict[str, str]) -> None:
    for rel_path, expected_sha in sorted(expected_hashes.items()):
        target = cache_dir / rel_path
        if not target.is_file():
            raise ArtefactVerificationError(f"Missing pinned embedding file: {target}")
        actual = sha256_file(target)
        if actual != expected_sha:
            raise ArtefactVerificationError(
                f"Embedding file SHA-256 mismatch for {rel_path}: expected {expected_sha}, got {actual}"
            )


def ensure_omms_installed(
    plan: dict, out_dir: Path = OUTPUT_DIR, *, allow_download: bool = True
) -> dict[str, Path]:
    rt = plan["runtime"]
    tb = rt["omms_tarball"]
    tarball_path = out_dir / "tarballs" / tb["filename"]
    install_root = out_dir / f"omms-{tb['version']}-install"
    installed = install_omms_from_tarball(
        tarball_path=tarball_path,
        install_root=install_root,
        expected_version=tb["version"],
        expected_sha256=tb["sha256"],
        expected_integrity=tb["integrity"],
        tarball_url=tb["url"],
        plugin_git_ref=tb.get("plugin_manifest_git_tag", "v7.16.1"),
        expected_plugin_sha256=tb.get(
            "plugin_json_sha256", "553d70e55e80524590ac8fba0272e956a0700a46c16b63eb96012eee81664e28"
        ),
        expected_hooks_sha256=tb.get(
            "hooks_json_sha256", "c4b7767c5774e72d5254cc755b9173386abb3f3f9206385b5f61980945e5a3f9"
        ),
        allow_download=allow_download,
    )
    verify_global_omms_copies(installed["pkg_dir"], expected_version=tb["version"])
    embed_hashes = rt.get("embedding_model_sha256") or {}
    cache_src = locate_embedding_cache()
    if cache_src is not None and embed_hashes:
        verify_embedding_cache(cache_src, embed_hashes)
    return installed


def prepare_shared_embedding_cache(plan: dict, out_dir: Path = OUTPUT_DIR) -> Path | None:
    target = out_dir / "embedding-cache"
    embed_hashes = (plan.get("runtime") or {}).get("embedding_model_sha256") or {}
    if not target.exists():
        src = locate_embedding_cache()
        if src is not None:
            tmp = out_dir / "embedding-cache.tmp"
            if tmp.exists():
                shutil.rmtree(tmp)
            shutil.copytree(src, tmp, symlinks=False, dirs_exist_ok=True)
            tmp.replace(target)
    if target.is_dir() and embed_hashes:
        verify_embedding_cache(target, embed_hashes)
        return target
    return target if target.is_dir() else None


def build_omms_r_cc_config(
    *,
    web_port: int,
    relay_url: str,
    claude_config_dir: Path,
    base_config_path: Path = EXP32_OMMS_ARM_R_CONFIG,
) -> dict[str, Any]:
    """Build `<scratch_home>/.config/omms/omms.json` matching Exp 32 Arm R with local web server."""
    cfg = json.loads(base_config_path.read_text(encoding="utf-8"))
    cfg.update(
        {
            "webServerEnabled": True,
            "webServerHost": "127.0.0.1",
            "webServerPort": int(web_port),
            "webServerAutoStart": False,
            "memoryApiUrl": relay_url,
            "claudeConfigDir": str(claude_config_dir.resolve()),
        }
    )
    return cfg
