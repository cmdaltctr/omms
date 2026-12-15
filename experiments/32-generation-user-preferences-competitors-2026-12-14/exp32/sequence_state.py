"""Edge-case E1 and Choice 3 sequence state snapshotting, pausing, and archive-restart."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import runlib

from exp32 import host_utils
from exp32.paths import PAUSED_SEQUENCES_FILE, now


def sequence_state_dirs(seq_dir: Path) -> list[tuple[str, Path]]:
    """All stateful directories for a sequence (scratch home including `.omms`/`.claude-mem`/`.pg0`, study, competitors)."""
    return [
        ("home", seq_dir / "home"),
        ("study", seq_dir / "study"),
        ("competitors", seq_dir / "competitor-state"),
    ]


def restore_sequence_task_state(seq_dir: Path, cache: Path | None = None) -> None:
    snap = seq_dir / "task-snapshot"
    for name, live in sequence_state_dirs(seq_dir):
        if live.exists():
            shutil.rmtree(live)
        if (snap / name).exists():
            shutil.copytree(snap / name, live, symlinks=True)
    runlib.ensure_cache_link(seq_dir / "home", cache)


def begin_sequence_task(seq_dir: Path, position: int, cache: Path | None = None) -> None:
    """Snapshot OMMS and competitor stores before `position`; restore if an earlier attempt crashed."""
    marker = seq_dir / "in-progress.json"
    snap = seq_dir / "task-snapshot"
    tmp = seq_dir / "task-snapshot.tmp"
    if marker.exists():
        try:
            saved_pos = json.loads(marker.read_text(encoding="utf-8")).get("position")
        except json.JSONDecodeError:
            saved_pos = None
        if saved_pos == position and snap.exists():
            restore_sequence_task_state(seq_dir, cache)
            return
    if tmp.exists():
        shutil.rmtree(tmp)
    for name, live in sequence_state_dirs(seq_dir):
        if live.exists():
            shutil.copytree(live, tmp / name, symlinks=True)
    if snap.exists():
        shutil.rmtree(snap)
    tmp.mkdir(parents=True, exist_ok=True)
    tmp.replace(snap)
    runlib.write_atomic(marker, json.dumps({"position": position, "started_at": now()}) + "\n")


def end_sequence_task(seq_dir: Path) -> None:
    (seq_dir / "in-progress.json").unlink(missing_ok=True)


def load_paused_sequences(out_dir: Path) -> dict[str, dict]:
    p = out_dir / PAUSED_SEQUENCES_FILE
    if not p.is_file():
        return {}
    return dict(json.loads(p.read_text(encoding="utf-8")) or {})


def save_paused_sequences(out_dir: Path, paused: dict[str, dict]) -> None:
    host_utils.write_atomic_unique(out_dir / PAUSED_SEQUENCES_FILE, json.dumps(paused, indent=2) + "\n")


def archive_and_restart_sequence(
    *,
    run_id: str,
    phase: str,
    seq_dir: Path,
    out_dir: Path,
    done: set,
    rows_path: Path | None = None,
) -> Path:
    """Edge Case E1 (1h outage pause): archive partial sequence + rows with SHA-256s and reset to Position 1."""
    slug = run_id.replace("/", "__")
    stamp = now().replace(":", "").replace("-", "")
    arch_dir = out_dir / "restarted-sequences" / f"{slug}-{stamp}"
    arch_dir.mkdir(parents=True, exist_ok=True)

    if seq_dir.exists():
        shutil.copytree(seq_dir, arch_dir / "sequence-dir", symlinks=True)
        shutil.rmtree(seq_dir)

    rows_file = rows_path or (out_dir / "rows.jsonl")
    kept_lines: list[str] = []
    archived_lines: list[str] = []
    if rows_file.is_file():
        for ln in rows_file.read_text(encoding="utf-8").splitlines():
            if not ln.strip():
                continue
            row = json.loads(ln)
            if row.get("phase") == phase and row.get("run_id") == run_id:
                archived_lines.append(ln)
                done.discard((phase, run_id, row.get("position")))
            else:
                kept_lines.append(ln)
        if archived_lines:
            (arch_dir / "archived-rows.jsonl").write_text(
                "\n".join(archived_lines) + "\n",
                encoding="utf-8",
            )
            runlib.write_atomic(
                rows_file,
                ("\n".join(kept_lines) + "\n") if kept_lines else "",
            )

    checksums = runlib.file_checksums(arch_dir)
    runlib.write_atomic(
        arch_dir / "archive-manifest.json",
        json.dumps(
            {
                "archived_at": now(),
                "phase": phase,
                "run_id": run_id,
                "archived_row_count": len(archived_lines),
                "files_sha256": checksums,
            },
            indent=2,
        )
        + "\n",
    )
    paused = load_paused_sequences(out_dir)
    if run_id in paused:
        paused.pop(run_id, None)
        save_paused_sequences(out_dir, paused)
    return arch_dir
