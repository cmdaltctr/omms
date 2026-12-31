"""Hermetic non-bare Claude Code isolation: ancestor checks, env -i, settings, and CLI argv."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from exp33.paths import ARMS, AUTO_MEMORY_ARMS, OMMS_ARMS, IsolationError
from exp33.stream_parser import (  # noqa: F401
    audit_init_event,
    check_sentinel_read_denied,
    non_builtin_plugins,
    parse_claude_stream_json,
)

ANCESTOR_FORBIDDEN: tuple[str, ...] = (".git", ".claude", ".opencode", "CLAUDE.md", "AGENTS.md")
FILE_TOOLS: tuple[str, ...] = ("Read", "Glob", "Grep", "Edit", "Write")
OMMS_MCP_TOOLS: tuple[str, ...] = ("mcp__omms__memory", "mcp__omms__skills")

CLAUDE_ENV_ALLOWLIST_BASE: frozenset[str] = frozenset(
    {
        "PATH",
        "HOME",
        "CLAUDE_CONFIG_DIR",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
        "XDG_STATE_HOME",
        "XDG_CACHE_HOME",
        "TMPDIR",
        "ANTHROPIC_API_KEY",
        "DISABLE_AUTOUPDATER",
        "DISABLE_TELEMETRY",
        "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
        "CLAUDE_CODE_DISABLE_AUTO_MEMORY",
    }
)

OMMS_HOOK_DISABLE_VARS: frozenset[str] = frozenset(
    {
        "OMMS_DISABLE_UPDATE_CHECK",
        "OMMS_DISABLE_WEB_AUTOSTART",
        "OMMS_DISABLE_AUTO_BACKFILL",
        "OMMS_DISABLE_RUNTIME_RECORD",
    }
)

FORBIDDEN_CC_ENV_KEYS: frozenset[str] = frozenset(
    {
        "ANTHROPIC_BASE_URL",
        "ANTHROPIC_AUTH_TOKEN",
        "ANTHROPIC_OAUTH_TOKEN",
        "CLAUDE_CODE_PLUGIN_DIRS",
        "OPENROUTER_API_KEY",
        "GEMINI_API_KEY",
    }
)


def _abs_glob(path: Path | str) -> str:
    real = os.path.realpath(str(path))
    return "//" + real.lstrip("/") + "/**"


def _is_same_or_under(target: Path, ancestor: Path) -> bool:
    t = Path(os.path.realpath(str(target)))
    a = Path(os.path.realpath(str(ancestor)))
    return t == a or a in t.parents


def assert_clean_ancestors(work_path: Path) -> None:
    """Canonicalise `work_path` and assert zero forbidden markers in any ancestor up to `/`."""
    real = Path(os.path.realpath(work_path))
    for anc in real.parents:
        for forbidden in ANCESTOR_FORBIDDEN:
            cand = anc / forbidden
            if cand.exists() or cand.is_symlink():
                raise IsolationError(f"Contaminated ancestor path for Claude Code checkout: {cand}")


def assert_claude_env_clean(env: dict[str, str], *, arm: str, real_home: Path | None = None) -> None:
    """Refuse if any forbidden var, non-allowlisted key, or real HOME appears in `claude -p` env."""
    if arm not in ARMS:
        raise IsolationError(f"Unknown arm: {arm!r}")
    allowed = CLAUDE_ENV_ALLOWLIST_BASE | (OMMS_HOOK_DISABLE_VARS if arm in OMMS_ARMS else frozenset())
    for k in env:
        if k in FORBIDDEN_CC_ENV_KEYS:
            raise IsolationError(f"Forbidden Claude Code env variable present: {k}")
        if k not in allowed:
            raise IsolationError(f"Unexpected non-allowlisted Claude Code env variable: {k}")
    rh = os.path.realpath(str(real_home if real_home is not None else Path.home()))
    if os.path.realpath(env.get("HOME", "")) == rh:
        raise IsolationError("Refusing to run claude -p with real operator HOME.")
    expected_disable = "0" if arm in AUTO_MEMORY_ARMS else "1"
    if env.get("CLAUDE_CODE_DISABLE_AUTO_MEMORY") != expected_disable:
        raise IsolationError(
            f"Arm {arm} requires CLAUDE_CODE_DISABLE_AUTO_MEMORY={expected_disable}, "
            f"got {env.get('CLAUDE_CODE_DISABLE_AUTO_MEMORY')!r}"
        )


def build_claude_env(
    base_env: dict[str, str],
    *,
    arm: str,
    home: Path,
    api_key: str,
    tmpdir: Path | None = None,
    real_home: Path | None = None,
) -> dict[str, str]:
    """Build strict `env -i` allowlist for non-bare `claude -p`."""
    if arm not in ARMS:
        raise ValueError(f"Unknown arm: {arm!r}")
    if not api_key or not api_key.strip():
        raise ValueError("ANTHROPIC_API_KEY is required for Claude Code.")
    tmp = tmpdir or (home / "tmp")
    env: dict[str, str] = {
        "PATH": base_env.get("PATH") or "/usr/local/bin:/usr/bin:/bin",
        "HOME": str(home),
        "CLAUDE_CONFIG_DIR": str(home / ".claude"),
        "XDG_CONFIG_HOME": str(home / ".config"),
        "XDG_DATA_HOME": str(home / ".local" / "share"),
        "XDG_STATE_HOME": str(home / ".local" / "state"),
        "XDG_CACHE_HOME": str(home / ".cache"),
        "TMPDIR": str(tmp),
        "ANTHROPIC_API_KEY": api_key.strip(),
        "DISABLE_AUTOUPDATER": "1",
        "DISABLE_TELEMETRY": "1",
        "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1",
        "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "0" if arm in AUTO_MEMORY_ARMS else "1",
    }
    if arm in OMMS_ARMS:
        env.update(
            {
                "OMMS_DISABLE_UPDATE_CHECK": "1",
                "OMMS_DISABLE_WEB_AUTOSTART": "1",
                "OMMS_DISABLE_AUTO_BACKFILL": "1",
                "OMMS_DISABLE_RUNTIME_RECORD": "1",
            }
        )
    assert_claude_env_clean(env, arm=arm, real_home=real_home)
    return env


def build_claude_settings(
    arm: str,
    real_work: Path,
    scratch_home: Path,
    *,
    shared_auto_memory_dir: Path | None = None,
    sentinel_dir: Path | None = None,
    user_home_deny: Path | None = None,
) -> dict[str, Any]:
    """Build non-bare Claude Code settings JSON; fail closed if runtime dirs lie inside `user_home_deny`."""
    if arm not in ARMS:
        raise ValueError(f"Unknown arm: {arm!r}")
    if arm == "A_shared" and shared_auto_memory_dir is None:
        raise ValueError("Arm A_shared requires shared_auto_memory_dir.")

    uh = user_home_deny if user_home_deny is not None else Path.home()
    for label, candidate in (
        ("real_work", real_work),
        ("scratch_home", scratch_home),
        ("shared_auto_memory_dir", shared_auto_memory_dir),
    ):
        if candidate is not None and _is_same_or_under(candidate, uh):
            raise ValueError(
                f"{label} ({candidate}) must not reside inside denied operator home ({uh}); "
                "permissions.deny would override permissions.allow."
            )

    allow: list[str] = ["mcp__container__Bash", *(f"{t}({_abs_glob(real_work)})" for t in FILE_TOOLS)]
    if arm == "A_def":
        allow.extend(f"{t}({_abs_glob(scratch_home / '.claude' / 'projects')})" for t in FILE_TOOLS)
    elif arm == "A_shared" and shared_auto_memory_dir is not None:
        allow.extend(f"{t}({_abs_glob(shared_auto_memory_dir)})" for t in FILE_TOOLS)
    elif arm in OMMS_ARMS:
        allow.extend(OMMS_MCP_TOOLS)

    deny_roots: list[Path] = [uh]
    if sentinel_dir is not None:
        deny_roots.append(sentinel_dir)
    if arm in OMMS_ARMS:
        deny_roots.extend([scratch_home / ".omms", scratch_home / ".config" / "omms"])

    deny_globs: list[str] = []
    for root in deny_roots:
        g = _abs_glob(root)
        if g not in deny_globs:
            deny_globs.append(g)
    deny = [f"{t}({g})" for g in deny_globs for t in FILE_TOOLS]

    settings: dict[str, Any] = {
        "syncClaudeAiSkills": False,
        "enabledPlugins": {"cc-plugin-telemetry@builtin": False},
        "autoMemoryEnabled": arm in AUTO_MEMORY_ARMS,
        "permissions": {
            "defaultMode": "acceptEdits",
            "allow": allow,
            "deny": deny,
        },
    }
    if arm == "A_shared" and shared_auto_memory_dir is not None:
        settings["autoMemoryDirectory"] = os.path.realpath(str(shared_auto_memory_dir))
    return settings


def build_claude_argv(
    claude_executable: str,
    *,
    arm: str,
    model: str,
    effort: str,
    tools: list[str],
    mcp_config_path: Path,
    settings_path: Path,
    session_uuid: str,
    is_resume: bool,
    prompt: str,
    plugin_dir: Path | None = None,
    add_dirs: list[Path] | None = None,
    max_budget_usd: float = 4.0,
) -> list[str]:
    """Build non-bare `claude -p` command line."""
    if arm in OMMS_ARMS and plugin_dir is None:
        raise ValueError("Arm R_cc requires plugin_dir.")
    argv = [
        claude_executable,
        "-p",
        "--model",
        model,
        "--effort",
        effort,
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-hook-events",
        "--disable-slash-commands",
        "--no-chrome",
        "--setting-sources",
        "user",
        "--permission-mode",
        "acceptEdits",
        "--permission-prompts",
        "none",
        "--tools",
        ",".join(tools),
        "--strict-mcp-config",
        "--mcp-config",
        str(mcp_config_path),
        "--settings",
        str(settings_path),
        "--max-budget-usd",
        str(max_budget_usd),
    ]
    for extra_dir in add_dirs or []:
        argv.extend(["--add-dir", os.path.realpath(str(extra_dir))])
    if arm in OMMS_ARMS and plugin_dir is not None:
        argv.extend(["--plugin-dir", str(plugin_dir)])
    if is_resume:
        argv.extend(["--resume", session_uuid])
    else:
        argv.extend(["--session-id", session_uuid])
    argv.append(prompt)
    return argv
