"""Request-recorder glue reading `pi-ext/request-recorder.ts` Turn 1 JSONL artefacts."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any


def read_recorder_summary(rec_dir: Path) -> dict[str, Any]:
    """Read Turn 1 prompt/injection measurements written by `pi-ext/request-recorder.ts`."""
    starts_file = rec_dir / "agent-starts.jsonl"
    reqs_file = rec_dir / "provider-requests.jsonl"
    start_rec: dict[str, Any] = {}
    req_rec: dict[str, Any] = {}
    if starts_file.is_file():
        lines = [ln for ln in starts_file.read_text(encoding="utf-8").splitlines() if ln.strip()]
        if lines:
            start_rec = json.loads(lines[0])
    if reqs_file.is_file():
        lines = [ln for ln in reqs_file.read_text(encoding="utf-8").splitlines() if ln.strip()]
        if lines:
            req_rec = json.loads(lines[0])
    comp_injected: bool | None = None
    if "competitorInjected" in req_rec:
        comp_injected = bool(req_rec["competitorInjected"])
    elif "competitorInjected" in start_rec:
        comp_injected = bool(start_rec["competitorInjected"])
    return {
        "user_preferences_chars": int(start_rec.get("userPreferencesChars") or req_rec.get("userPreferencesChars") or 0),
        "user_profile_chars": int(start_rec.get("userProfileChars") or req_rec.get("userProfileChars") or 0),
        "omms_retrieval_chars": int(start_rec.get("ommsRetrievalChars") or req_rec.get("ommsRetrievalChars") or 0),
        "competitor_source": req_rec.get("competitorSource") or start_rec.get("competitorSource"),
        "competitor_injected": comp_injected,
        "competitor_memory_chars": int(
            req_rec.get("competitorMemoryChars") or start_rec.get("competitorMemoryChars") or 0
        ),
        "competitor_memory_sha256": (
            req_rec.get("competitorMemorySha256") or start_rec.get("competitorMemorySha256")
        ),
        "competitor_raw_chars": int(
            req_rec.get("competitorRawChars") or start_rec.get("competitorRawChars") or 0
        ),
        "competitor_raw_sha256": (
            req_rec.get("competitorRawSha256") or start_rec.get("competitorRawSha256")
        ),
        "competitor_mentions_learning_sessions": bool(
            req_rec.get("competitorMentionsLearningSessions")
            or start_rec.get("competitorMentionsLearningSessions")
            or False
        ),
        "system_prompt_bytes": int(start_rec.get("systemPromptBytes") or 0),
        "payload_bytes": int(req_rec.get("payloadBytes") or 0),
        "markers_found": req_rec.get("markersFound") or start_rec.get("markersFound") or {},
    }
