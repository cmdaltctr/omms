"""Sequence home layout, retry state snapshots, and MEMORY.md / user-preferences.md snapshots."""

from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

import runlib

from exp33.isolation import assert_clean_ancestors
from exp33.paths import OMMS_ARMS


def cc_work_dir(scratch_root: Path, phase: str, arm: str, repeat: int, repo: str) -> Path:
    """Canonical per-sequence checkout path under `/Users/Shared/exp33-cc-scratch`."""
    return scratch_root / f"{phase}-{arm}-r{repeat}" / "work" / repo.replace("/", "__")


def sequence_runtime_dir(scratch_root: Path, phase: str, arm: str, repeat: int) -> Path:
    """Per-sequence runtime home root outside operator home (`/Users/Shared/exp33-cc-scratch/homes/...`)."""
    return scratch_root / "homes" / phase / f"{arm}-r{repeat}"


def prepare_sequence_home(runtime_dir: Path, arm: str, cache: Path | None) -> tuple[Path, Path | None]:
    """Create isolated `<runtime_dir>/home` and optional `auto-memory-shared` directory."""
    home = runtime_dir / "home"
    for sub in (".claude/projects", ".config/omms", ".local/share", ".local/state", ".cache", "tmp"):
        (home / sub).mkdir(parents=True, exist_ok=True)
    assert_clean_ancestors(home)
    shared_auto = (runtime_dir / "auto-memory-shared") if arm == "A_shared" else None
    if shared_auto is not None:
        shared_auto.mkdir(parents=True, exist_ok=True)
        assert_clean_ancestors(shared_auto)
    if arm in OMMS_ARMS and cache is not None:
        runlib.ensure_cache_link(home, cache)
    return home, shared_auto


def _memory_state_dirs(seq_dir: Path, arm: str) -> list[tuple[str, Path]]:
    dirs: list[tuple[str, Path]] = [("claude_projects", seq_dir / "home" / ".claude" / "projects")]
    if arm in OMMS_ARMS:
        dirs.append(("omms", seq_dir / "home" / ".omms"))
    if arm == "A_shared":
        dirs.append(("auto_memory_shared", seq_dir / "auto-memory-shared"))
    return dirs


def restore_task_snapshot(seq_dir: Path, arm: str, cache: Path | None) -> None:
    snap = seq_dir / "task-snapshot"
    for name, live in _memory_state_dirs(seq_dir, arm):
        if live.exists():
            shutil.rmtree(live)
        if (snap / name).exists():
            shutil.copytree(snap / name, live, symlinks=True)
        else:
            live.mkdir(parents=True, exist_ok=True)
    if arm in OMMS_ARMS and cache is not None:
        runlib.ensure_cache_link(seq_dir / "home", cache)


def begin_task_snapshot(seq_dir: Path, arm: str, position: int, cache: Path | None) -> None:
    marker, snap, tmp = seq_dir / "in-progress.json", seq_dir / "task-snapshot", seq_dir / "task-snapshot.tmp"
    if marker.exists() and json.loads(marker.read_text(encoding="utf-8")).get("position") == position:
        restore_task_snapshot(seq_dir, arm, cache)
        return
    if tmp.exists():
        shutil.rmtree(tmp)
    tmp.mkdir(parents=True, exist_ok=True)
    for name, live in _memory_state_dirs(seq_dir, arm):
        if live.exists():
            shutil.copytree(live, tmp / name, symlinks=True)
    if snap.exists():
        shutil.rmtree(snap)
    tmp.replace(snap)
    runlib.write_atomic(marker, json.dumps({"position": position}) + "\n")


def end_task_snapshot(seq_dir: Path) -> None:
    (seq_dir / "in-progress.json").unlink(missing_ok=True)


def _count_preference_states(md_text: str) -> dict[str, int]:
    counts = {"confirmed": 0, "candidate": 0, "retired": 0}
    section: str | None = None
    for line in md_text.splitlines():
        s = line.strip()
        if s == "## Confirmed":
            section = "confirmed"
        elif s == "## Candidates":
            section = "candidate"
        elif s == "## Retired":
            section = "retired"
        elif s.startswith("- ") and section in counts:
            counts[section] += 1
    return counts


def snapshot_memory_artefacts(
    arm: str,
    scratch_home: Path,
    shared_auto_dir: Path | None,
    dest_dir: Path,
) -> dict[str, Any]:
    """Copy `MEMORY.md` / topic `.md` files and/or `user-preferences.md` into `dest_dir` and report sizes."""
    dest_dir.mkdir(parents=True, exist_ok=True)
    files_copied: list[str] = []
    total_bytes = 0
    memory_md_paths: list[str] = []
    user_prefs_bytes = 0
    pref_states = {"confirmed": 0, "candidate": 0, "retired": 0}

    if arm == "A_def":
        proj_root = scratch_home / ".claude" / "projects"
        if proj_root.is_dir():
            for md in sorted(proj_root.rglob("*.md")):
                if "memory" not in md.parts:
                    continue
                rel = md.relative_to(proj_root)
                target = dest_dir / "auto-memory" / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(md, target)
                total_bytes += md.stat().st_size
                files_copied.append(str(rel))
                if md.name == "MEMORY.md":
                    memory_md_paths.append(str(rel))
    elif arm == "A_shared" and shared_auto_dir is not None and shared_auto_dir.is_dir():
        for md in sorted(shared_auto_dir.rglob("*.md")):
            rel = md.relative_to(shared_auto_dir)
            target = dest_dir / "auto-memory" / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(md, target)
            total_bytes += md.stat().st_size
            files_copied.append(str(rel))
            if md.name == "MEMORY.md":
                memory_md_paths.append(str(rel))
    elif arm in OMMS_ARMS:
        data_dir = scratch_home / ".omms" / "data"
        pref_file = data_dir / "user-preferences.md"
        ev_file = data_dir / "user-preferences-evidence.jsonl"
        if pref_file.is_file():
            target = dest_dir / "omms-prefs" / "user-preferences.md"
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(pref_file, target)
            txt = pref_file.read_text(encoding="utf-8", errors="replace")
            user_prefs_bytes = len(txt.encode("utf-8"))
            total_bytes += user_prefs_bytes
            pref_states = _count_preference_states(txt)
            files_copied.append("user-preferences.md")
        if ev_file.is_file():
            target_ev = dest_dir / "omms-prefs" / "user-preferences-evidence.jsonl"
            target_ev.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ev_file, target_ev)
            files_copied.append("user-preferences-evidence.jsonl")

    return {
        "files": files_copied,
        "memory_md_paths": memory_md_paths,
        "memory_md_count": len(memory_md_paths),
        "total_bytes": total_bytes,
        "user_preferences_bytes": user_prefs_bytes,
        "preference_states": pref_states,
    }
