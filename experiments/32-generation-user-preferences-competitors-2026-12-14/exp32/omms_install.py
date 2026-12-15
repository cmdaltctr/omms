"""Gate 3.2 OMMS tarball verification, scratch install, embedding cache, and arm config."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import urllib.request
from pathlib import Path
from typing import Any

from exp32.competitor_meta import OMMS_ARMS, ArtefactVerificationError
from exp32.paths import CONFIGS_DIR, OUTPUT_DIR, REPO_ROOT
from exp32.host_utils import sha256_file, sha512_integrity_file


def ensure_pinned_tarball(
    tarball_path: Path,
    *,
    url: str,
    expected_sha256: str,
    expected_integrity: str,
    allow_download: bool = True,
) -> Path:
    if not tarball_path.is_file():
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


def assert_not_worktree_dist(resolved_path: Path, repo_root: Path = REPO_ROOT) -> None:
    worktree_dist = (repo_root / "dist").resolve()
    target = resolved_path.resolve()
    if target == worktree_dist or worktree_dist in target.parents:
        raise ArtefactVerificationError(
            f"Refusing to load worktree build path {target}; Arm R and Arm R0 must load "
            "from the pinned npm tarball installed into a scratch directory."
        )


def install_omms_from_tarball(
    *,
    tarball_path: Path,
    install_root: Path,
    expected_version: str,
    expected_sha256: str,
    expected_integrity: str,
    tarball_url: str,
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
    ext_js = pkg_dir / "dist" / "adapters" / "pi" / "extension.js"
    cli_js = pkg_dir / "dist" / "cli" / "index.js"
    receipt_path = install_root / "install-receipt.json"

    if receipt_path.is_file() and ext_js.is_file() and cli_js.is_file():
        try:
            receipt = json.loads(receipt_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            receipt = {}
        if (
            receipt.get("tarball_sha256") == expected_sha256
            and receipt.get("version") == expected_version
        ):
            assert_not_worktree_dist(ext_js, repo_root=repo_root)
            assert_not_worktree_dist(cli_js, repo_root=repo_root)
            return {"install_root": install_root, "extension_js": ext_js, "cli_js": cli_js}

    if install_root.exists():
        shutil.rmtree(install_root)
    install_root.mkdir(parents=True, exist_ok=True)
    scratch_home = install_root / "installer-home"
    scratch_home.mkdir(parents=True, exist_ok=True)
    (install_root / "package.json").write_text(
        json.dumps({"name": "exp32-omms-scratch", "private": True}, indent=2) + "\n",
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
        if proc.returncode == 0 and ext_js.is_file():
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
        if proc.returncode == 0 and ext_js.is_file():
            installed = True
        else:
            last_err = (proc.stderr or proc.stdout or last_err).strip()

    if not installed or not ext_js.is_file() or not cli_js.is_file():
        raise ArtefactVerificationError(
            f"Failed to install {tarball_path.name} into {install_root}: {last_err}"
        )

    pkg_meta = json.loads((pkg_dir / "package.json").read_text(encoding="utf-8"))
    actual_version = pkg_meta.get("version")
    if actual_version != expected_version:
        raise ArtefactVerificationError(
            f"Installed om-memory-system version {actual_version!r} != expected {expected_version!r}"
        )

    assert_not_worktree_dist(ext_js, repo_root=repo_root)
    assert_not_worktree_dist(cli_js, repo_root=repo_root)

    receipt_path.write_text(
        json.dumps(
            {
                "package": "om-memory-system",
                "version": actual_version,
                "tarball_sha256": expected_sha256,
                "tarball_integrity": expected_integrity,
                "extension_js": str(ext_js),
                "cli_js": str(cli_js),
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    return {"install_root": install_root, "extension_js": ext_js, "cli_js": cli_js}


def locate_embedding_cache(environ: dict[str, str] | None = None) -> Path | None:
    env = environ if environ is not None else dict(os.environ)
    override = (env.get("OMMS_EMBED_CACHE") or "").strip()
    candidates = [Path(override)] if override else []
    home = Path.home()
    candidates.extend(
        [
            home / ".omms" / "data" / ".cache",
            home / ".cache" / "omms-test-models",
        ]
    )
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


def load_omms_arm_config(
    arm: str,
    plan: dict,
    *,
    configs_dir: Path = CONFIGS_DIR,
    memory_api_url_override: str | None = None,
) -> dict[str, Any]:
    """Load and verify committed OMMS configs for `R` (`userPreferences: true`) vs `R0` (`false`)."""
    if arm not in OMMS_ARMS:
        raise ValueError(f"load_omms_arm_config expects 'R' or 'R0', got {arm!r}")

    cfg_r = json.loads((configs_dir / "omms-arm-r.json").read_text(encoding="utf-8"))
    cfg_r0 = json.loads((configs_dir / "omms-arm-r0.json").read_text(encoding="utf-8"))

    if cfg_r.get("userPreferences") is not True or cfg_r0.get("userPreferences") is not False:
        raise ArtefactVerificationError("omms-arm-r.json and omms-arm-r0.json must set userPreferences true/false.")

    r_rest = {k: v for k, v in cfg_r.items() if k != "userPreferences"}
    r0_rest = {k: v for k, v in cfg_r0.items() if k != "userPreferences"}
    if r_rest != r0_rest:
        raise ArtefactVerificationError(
            "omms-arm-r.json and omms-arm-r0.json differ on keys other than userPreferences."
        )

    selected = dict(cfg_r if arm == "R" else cfg_r0)
    profile_mode = (plan.get("owner_choices") or {}).get("choice_13_arm_r_profile_mode", "shared_profile_on")
    if profile_mode == "preferences_only_in_r" and arm == "R":
        selected["injectProfile"] = False
        selected["userProfileAnalysisInterval"] = 0

    if memory_api_url_override:
        selected["memoryApiUrl"] = memory_api_url_override
    return selected


def ensure_omms_installed(plan: dict, out_dir: Path = OUTPUT_DIR, *, allow_download: bool = True) -> dict[str, Path]:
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
        allow_download=allow_download,
    )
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


def cmd_install_omms(plan: dict) -> int:
    installed = ensure_omms_installed(plan, OUTPUT_DIR, allow_download=True)
    cache = prepare_shared_embedding_cache(plan, OUTPUT_DIR)
    print(f"omms_extension {installed['extension_js']}")
    print(f"omms_cli {installed['cli_js']}")
    print(f"embedding_cache {cache or 'not_found'}")
    return 0
