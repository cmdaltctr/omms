"""Global `om-memory-system` install guard for `bin/omms-launch.mjs` resolution."""

from __future__ import annotations

import hashlib
import json
import os
import re
from pathlib import Path
from typing import Any

from exp33.paths import ArtefactVerificationError, node_bin

_BREW_CELLAR_RE = re.compile(r"^(.*)[\\/]Cellar[\\/][^\\/]+[\\/][^\\/]+[\\/]bin[\\/][^\\/]+$")


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def global_omms_package_roots(exec_path: str | None = None) -> list[Path]:
    """Return global `om-memory-system` roots discoverable by `bin/omms-launch.mjs`."""
    raw = exec_path or node_bin()
    candidates: list[Path] = []
    seen: set[str] = set()
    for exe in (raw, os.path.realpath(raw)):
        p = Path(exe)
        direct = p.parent.parent / "lib" / "node_modules" / "om-memory-system"
        roots = [direct]
        m = _BREW_CELLAR_RE.match(exe)
        if m:
            roots.append(Path(m.group(1)) / "lib" / "node_modules" / "om-memory-system")
        for r in roots:
            key = str(r)
            if key not in seen:
                seen.add(key)
                candidates.append(r)
    return candidates


def verify_global_omms_copies(
    pinned_pkg_dir: Path,
    *,
    expected_version: str = "7.16.1",
    candidate_roots: list[Path] | None = None,
) -> dict[str, Any]:
    """Fail closed if any global copy discoverable by `omms-launch.mjs` differs from pinned 7.16.1."""
    pinned_cli = pinned_pkg_dir / "dist" / "cli" / "index.js"
    pinned_sha = _sha256_file(pinned_cli)
    checked: list[dict[str, Any]] = []
    roots = candidate_roots if candidate_roots is not None else global_omms_package_roots()
    for root in roots:
        pkg_json = root / "package.json"
        if not pkg_json.is_file():
            continue
        meta = json.loads(pkg_json.read_text(encoding="utf-8"))
        ver = meta.get("version")
        cli_path = root / "dist" / "cli" / "index.js"
        cli_sha = _sha256_file(cli_path) if cli_path.is_file() else None
        if ver != expected_version or cli_sha != pinned_sha:
            raise ArtefactVerificationError(
                f"Global om-memory-system copy at {root} (version={ver!r}, cli_sha256={cli_sha}) "
                f"does not match pinned {expected_version} ({pinned_sha}); `omms-launch.mjs` prefers "
                "global installs over plugin-local copies."
            )
        checked.append(
            {"path": str(root), "version": ver, "cli_sha256": cli_sha, "matches_pinned": True}
        )
    return {"ok": True, "pinned_cli_sha256": pinned_sha, "global_copies_checked": checked}
