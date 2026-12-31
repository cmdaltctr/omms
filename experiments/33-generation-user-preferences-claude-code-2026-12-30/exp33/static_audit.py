"""Zero-cost static isolation, pinned tarball, and Experiment 32 integrity audit (`check-static`)."""

from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any

import runlib

from exp33.isolation import (
    assert_clean_ancestors,
    build_claude_env,
    non_builtin_plugins,
)
from exp33.omms_install import ensure_omms_installed, sha256_file, verify_global_omms_copies
from exp33.paths import (
    EXP32_DIR,
    EXP32_PLAN_PATH,
    HERE,
    OUTPUT_DIR,
    claude_bin,
    fail,
    now,
)

_ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")


def verify_exp33_frozen_inputs(plan: dict, *, here: Path = HERE) -> dict[str, Any]:
    """Verify every file pinned in Experiment 33 `plan.json['frozen']`."""
    checked = 0
    mismatches: list[dict[str, str]] = []
    for entry in plan.get("frozen", []):
        rel_path = entry["file"]
        target = (here / rel_path).resolve()
        if not target.is_file():
            mismatches.append({"file": rel_path, "error": "missing"})
            continue
        actual = sha256_file(target)
        checked += 1
        if actual != entry["sha256"]:
            mismatches.append({"file": rel_path, "expected": entry["sha256"], "actual": actual})
    return {"checked": checked, "mismatches": mismatches, "ok": checked > 0 and not mismatches}


def verify_exp32_pinned_sha256(*, exp32_plan_path: Path = EXP32_PLAN_PATH) -> dict[str, Any]:
    """Verify all 61 digests in Experiment 32 `plan.json['pinned_sha256']` remain untouched."""
    exp32_plan = json.loads(exp32_plan_path.read_text(encoding="utf-8"))
    pins = exp32_plan.get("pinned_sha256") or {}
    checked = 0
    mismatches: list[dict[str, str]] = []
    for rel_path, expected in pins.items():
        target = (EXP32_DIR / rel_path).resolve()
        if not target.is_file():
            mismatches.append({"file": rel_path, "error": "missing"})
            continue
        actual = sha256_file(target)
        checked += 1
        if actual != expected:
            mismatches.append({"file": rel_path, "expected": expected, "actual": actual})
    return {
        "expected_count": len(pins),
        "checked": checked,
        "mismatches": mismatches,
        "ok": checked == len(pins) and len(pins) == 61 and not mismatches,
    }


def _strip_ansi(text: str) -> str:
    return _ANSI_RE.sub("", text or "")


def audit_scratch_claude_cli(claude_exe: str) -> dict[str, Any]:
    """Run `$0.00` offline `claude --version`, `claude plugin list --json`, and `claude mcp list` in scratch HOME."""
    with tempfile.TemporaryDirectory(prefix="exp33-static-home-") as tmp_str:
        home = Path(tmp_str)
        for sub in (".claude", ".config", ".local/share", ".local/state", ".cache", "tmp"):
            (home / sub).mkdir(parents=True, exist_ok=True)
        env = build_claude_env(
            dict(os.environ),
            arm="N_cc",
            home=home,
            api_key="sk-ant-offline-static-audit-placeholder",
        )
        # Drop placeholder key so even offline CLI commands never see any API key.
        env.pop("ANTHROPIC_API_KEY", None)

        ver_proc = subprocess.run(
            [claude_exe, "--version"],
            env=env,
            cwd=str(home),
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=30,
        )
        version_text = _strip_ansi((ver_proc.stdout or ver_proc.stderr or "").strip())

        plug_proc = subprocess.run(
            [claude_exe, "plugin", "list", "--json"],
            env=env,
            cwd=str(home),
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=30,
        )
        plugins_raw: list[Any] = []
        plugin_parse_error: str | None = None
        if plug_proc.returncode == 0:
            try:
                parsed = json.loads(_strip_ansi(plug_proc.stdout).strip() or "[]")
                if isinstance(parsed, list):
                    plugins_raw = parsed
                else:
                    plugin_parse_error = "unexpected_non_list_json"
            except json.JSONDecodeError as exc:
                plugin_parse_error = str(exc)
        else:
            plugin_parse_error = f"exit_{plug_proc.returncode}"
        non_builtin = non_builtin_plugins(plugins_raw)

        mcp_proc = subprocess.run(
            [claude_exe, "mcp", "list"],
            env=env,
            cwd=str(home),
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=30,
        )
        mcp_out = _strip_ansi((mcp_proc.stdout or "") + "\n" + (mcp_proc.stderr or "")).strip()
        compact_mcp = re.sub(r"\s+", "", mcp_out).lower()
        mcp_clean = mcp_proc.returncode == 0 and (
            "nomcpserversconfigured" in compact_mcp or compact_mcp == ""
        )

        return {
            "claude_bin": claude_exe,
            "version_exit_code": ver_proc.returncode,
            "version": version_text,
            "builtin_plugin_count": len(plugins_raw) - len(non_builtin),
            "non_builtin_plugins": non_builtin,
            "plugin_parse_error": plugin_parse_error,
            "mcp_exit_code": mcp_proc.returncode,
            "mcp_clean": mcp_clean,
            "mcp_output_preview": mcp_out[:200],
            "ok": (
                ver_proc.returncode == 0
                and plugin_parse_error is None
                and len(non_builtin) == 0
                and mcp_clean
            ),
        }


def cmd_check_static(plan: dict, *, out_dir: Path = OUTPUT_DIR) -> int:
    """Run `$0.00` Gate G1 static isolation and artefact audit -> `output/static-isolation-audit.json`."""
    omms_check: dict[str, Any]
    global_omms_check: dict[str, Any]
    try:
        installed = ensure_omms_installed(plan, out_dir, allow_download=True)
        plugin_meta = json.loads(installed["plugin_json"].read_text(encoding="utf-8"))
        global_omms_check = verify_global_omms_copies(
            installed["pkg_dir"],
            expected_version=plan["runtime"]["omms_tarball"]["version"],
        )
        omms_check = {
            "ok": True,
            "version": plan["runtime"]["omms_tarball"]["version"],
            "tarball_sha256": plan["runtime"]["omms_tarball"]["sha256"],
            "plugin_name": plugin_meta.get("name"),
            "plugin_version": plugin_meta.get("version"),
            "hooks_json_present": installed["hooks_json"].is_file(),
            "not_worktree_dist": True,
        }
    except Exception as exc:  # noqa: BLE001
        omms_check = {"ok": False, "error": str(exc)}
        global_omms_check = {"ok": False, "error": str(exc)}

    scratch_root = Path(plan["settings"]["scratch_work_root"])
    probe_work = scratch_root / "static-ancestor-probe" / "work" / "repo"
    try:
        assert_clean_ancestors(probe_work)
        ancestor_check: dict[str, Any] = {"ok": True, "scratch_work_root": str(scratch_root)}
    except Exception as exc:  # noqa: BLE001
        ancestor_check = {"ok": False, "scratch_work_root": str(scratch_root), "error": str(exc)}

    cli_check = audit_scratch_claude_cli(claude_bin())
    frozen_check = verify_exp33_frozen_inputs(plan)
    exp32_check = verify_exp32_pinned_sha256()

    overall_ok = all(
        bool(section.get("ok"))
        for section in (omms_check, global_omms_check, ancestor_check, cli_check, frozen_check, exp32_check)
    )
    report = {
        "checked_at": now(),
        "paid_api_calls": 0,
        "spent_usd": 0.0,
        "gate": "G1_static_isolation",
        "ok": overall_ok,
        "omms_tarball": omms_check,
        "global_omms_copies": global_omms_check,
        "claude_cli": cli_check,
        "scratch_ancestors": ancestor_check,
        "exp33_frozen": frozen_check,
        "exp32_pinned_sha256": exp32_check,
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    runlib.write_atomic(out_dir / "static-isolation-audit.json", json.dumps(report, indent=2) + "\n")
    print(
        f"check-static: ok={overall_ok} | omms={omms_check.get('ok')} | "
        f"claude={cli_check.get('version')} (non_builtin={len(cli_check.get('non_builtin_plugins', []))}, "
        f"mcp_clean={cli_check.get('mcp_clean')}) | ancestors={ancestor_check.get('ok')} | "
        f"exp32_pins={exp32_check['checked']}/{exp32_check['expected_count']}"
    )
    return 0 if overall_ok else fail("Gate G1_static_isolation failed; inspect output/static-isolation-audit.json.")
