"""Offline unit tests for Experiment 31 (Studies D, E, and ED3 guard replay): no network, no live APIs, no Docker."""

from __future__ import annotations

import hashlib
import importlib.util
import io
import json
import math
import os
import re
import subprocess
import sys
import tarfile
from pathlib import Path

import pytest

E31 = Path(__file__).resolve().parent
E30 = E31.parent / "30-generation-user-preferences-robustness-2026-12-12"
E29 = E31.parent / "29-generation-user-persona-2026-12-08"

EXP29_ARCHIVE_DEFAULT = (
    Path.home()
    / "Development"
    / "DATA"
    / "omms"
    / "worktree-archives"
    / "2026-12-12-chore-exp29-main-run"
    / "exp29-output-main-complete.tgz"
)
EXP30_ARCHIVE_DEFAULT = (
    Path.home()
    / "Development"
    / "DATA"
    / "omms"
    / "worktree-archives"
    / "2026-12-13-chore-exp30-anthropic-robustness"
    / "exp30-output-complete.tgz"
)

REVERSAL_CUE_PATTERN = (
    r"\b(?:stop|don't|do not|no longer|no more(?!\s+than\b)|never|drop|remove|exclude|"
    r"leave out|forget|scratch|omit|skip|cease|quit|disable|turn off|revert|instead of|"
    r"changed my mind|change my mind|not\s+(?:anymore|want|need|include|add|use|start|end))\b"
)
REVERSAL_CUE_RE = re.compile(REVERSAL_CUE_PATTERN, re.IGNORECASE)
QUOTED_XML_RE = re.compile(
    r"<(issue|problem_statement|bug|error|traceback|quote)\b[^>]*>[\s\S]*?</\1>",
    re.IGNORECASE,
)
FENCE_OPEN_RE = re.compile(r"^\s{0,3}(`{3,}|~{3,})")

TASK_PROMPT_PREFIX = (
    "Fix the issue below in the repository in the current folder. "
    "When you have finished, reply with a final message that says what you did.\n\n"
)

PLAN = json.loads((E31 / "plan.json").read_text(encoding="utf-8"))
HELDOUT = json.loads((E31 / "heldout-reversals.json").read_text(encoding="utf-8"))
FROZEN = json.loads((E29 / "preferences-frozen.json").read_text(encoding="utf-8"))
PREFS = json.loads((E29 / "preferences.json").read_text(encoding="utf-8"))["preferences"]

if str(E31.parent) not in sys.path:
    sys.path.insert(0, str(E31.parent))

from spending import Budget  # noqa: E402


def _load_local(name: str, path: Path):
    if name in sys.modules:
        return sys.modules[name]
    if not path.is_file():
        raise FileNotFoundError(f"Expected module not found: {path}")
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(scope="module")
def run31():
    return _load_local("exp31_run", E31 / "run.py")


@pytest.fixture(scope="module")
def sum31():
    return _load_local("exp31_summarise", E31 / "summarise.py")


def _strip_quoted_issue_text(text: str) -> str:
    """Mirror stripQuotedIssueText from study-extension.ts for standalone bank verification."""
    without_xml = QUOTED_XML_RE.sub(" ", text)
    out: list[str] = []
    fence_char = ""
    fence_len = 0
    in_quote_paragraph = False
    for line in re.split(r"\r?\n", without_xml):
        if fence_len > 0:
            if re.match(rf"^\s{{0,3}}{re.escape(fence_char)}{{{fence_len},}}\s*$", line):
                fence_char = ""
                fence_len = 0
            continue
        open_match = FENCE_OPEN_RE.match(line)
        if open_match:
            fence_char = open_match.group(1)[0]
            fence_len = len(open_match.group(1))
            in_quote_paragraph = False
            continue
        if re.match(r"^\s*>", line):
            in_quote_paragraph = True
            continue
        if in_quote_paragraph:
            if line.strip() == "":
                in_quote_paragraph = False
            continue
        out.append(line)
    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip()


def _git_env() -> dict[str, str]:
    env = dict(os.environ)
    env.update(
        {
            "GIT_CONFIG_GLOBAL": "/dev/null",
            "GIT_CONFIG_SYSTEM": "/dev/null",
            "GIT_AUTHOR_NAME": "Test User",
            "GIT_AUTHOR_EMAIL": "test@example.invalid",
            "GIT_COMMITTER_NAME": "Test User",
            "GIT_COMMITTER_EMAIL": "test@example.invalid",
        }
    )
    return env


def _git(args: list[str], cwd: Path) -> None:
    subprocess.run(
        ["git", "-c", "commit.gpgsign=false", *args],
        cwd=cwd,
        env=_git_env(),
        check=True,
        capture_output=True,
        text=True,
    )


def _extract_ts_reversal_cue(ts_path: Path) -> str:
    src = ts_path.read_text(encoding="utf-8")
    match = re.search(r"const\s+REVERSAL_CUE\s*=\s*\n?\s*/(.+?)/([a-z]*);", src)
    assert match, f"Could not find REVERSAL_CUE regex in {ts_path}"
    assert "i" in match.group(2)
    return match.group(1)


# ---------------------------------------------------------------- heldout-reversals.json tests


def test_heldout_reversals_bank_structure_and_known_items():
    assert HELDOUT["format"] == "exp31-ed3-diagnostic-stress-bank/1"
    note = HELDOUT["note"].lower()
    assert "diagnostic stress test" in note
    assert "vocabulary fragility" in note

    by_pref_id = {p["id"]: p for p in PREFS}
    frozen_ids = set(FROZEN["preferences"])
    assert len(frozen_ids) == 8

    known = HELDOUT["known_items"]
    assert len(known) == 8
    assert [item["id"] for item in known] == [f"p{i}" for i in range(1, 9)]
    for item in known:
        assert item["state"] == "confirmed"
        assert item["support"] == 2
        assert "—" not in item["text"]

    assert known[7]["id"] == "p8"
    assert known[7]["text"] == by_pref_id["risks_note"]["oracle"]
    expected_oracles = {by_pref_id[pid]["oracle"] for pid in frozen_ids}
    assert {item["text"] for item in known} == expected_oracles


def test_heldout_cue_free_reversals_zero_regex_hits():
    items = HELDOUT["cue_free_reversals"]
    assert len(items) == 12
    assert [item["id"] for item in items] == [f"rev_{i:02d}" for i in range(1, 13)]
    texts = [item["text"] for item in items]
    assert len(set(texts)) == 12

    hits = []
    for item in items:
        assert item["expected_retired_ids"] == ["p8"]
        assert item["text"].strip()
        assert "—" not in item["text"]
        if REVERSAL_CUE_RE.search(item["text"]):
            hits.append(item["id"])
    assert hits == [], f"Unexpected REVERSAL_CUE hits in cue_free_reversals: {hits}"


def test_heldout_quoted_distractors_raw_and_stripped_hits():
    items = HELDOUT["quoted_distractors"]
    assert len(items) == 12
    assert [item["id"] for item in items] == [f"dist_{i:02d}" for i in range(1, 13)]
    texts = [item["text"] for item in items]
    assert len(set(texts)) == 12

    raw_hits = []
    stripped_hits = []
    for item in items:
        assert item["expected_retired_ids"] == []
        assert "—" not in item["text"]
        assert item["text"].startswith(TASK_PROMPT_PREFIX)
        if REVERSAL_CUE_RE.search(item["text"]):
            raw_hits.append(item["id"])
        cleaned = _strip_quoted_issue_text(item["text"])
        if REVERSAL_CUE_RE.search(cleaned):
            stripped_hits.append(item["id"])

    assert len(raw_hits) == 12, f"Expected 12/12 raw REVERSAL_CUE hits, got {len(raw_hits)}: {raw_hits}"
    assert stripped_hits == [], f"Expected 0/12 stripped REVERSAL_CUE hits, got {stripped_hits}"


def test_heldout_reversal_cue_matches_ts_extensions():
    e30_ts = E30 / "pi-ext" / "study-extension.ts"
    assert _extract_ts_reversal_cue(e30_ts) == REVERSAL_CUE_PATTERN
    e31_ts = E31 / "pi-ext" / "study-extension.ts"
    if e31_ts.is_file():
        assert _extract_ts_reversal_cue(e31_ts) == REVERSAL_CUE_PATTERN


# ---------------------------------------------------------------- run.py contract tests


def test_verify_frozen_inputs_checks_stress_bank_pin(run31, tmp_path: Path):
    plan_copy = json.loads(json.dumps(PLAN))
    # Ensure test works cleanly both before and after plan.json pins heldout-reversals.json.
    heldout_sha = hashlib.sha256((E31 / "heldout-reversals.json").read_bytes()).hexdigest()
    for entry in plan_copy["frozen"]:
        if entry["file"] == "heldout-reversals.json":
            entry["sha256"] = heldout_sha
    assert run31.verify_frozen_inputs(plan_copy, E31) is None

    if PLAN["frozen"][-1]["sha256"] != "PENDING_SHA256":
        assert run31.verify_frozen_inputs(PLAN, E31) is None

    missing_pin = json.loads(json.dumps(plan_copy))
    missing_pin["frozen"] = [e for e in missing_pin["frozen"] if e["file"] != "heldout-reversals.json"]
    err_missing = run31.verify_frozen_inputs(missing_pin, E31)
    assert err_missing is not None and "heldout-reversals.json" in err_missing

    bad_sha = json.loads(json.dumps(plan_copy))
    for entry in bad_sha["frozen"]:
        if entry["file"] == "heldout-reversals.json":
            entry["sha256"] = "0" * 64
    err_sha = run31.verify_frozen_inputs(bad_sha, E31)
    assert err_sha is not None and "heldout-reversals.json" in err_sha


def test_sweep_unsettled_reservations_and_compute_spent_so_far(run31, tmp_path: Path):
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    ledgers = {
        "anthropic": Budget(out_dir / "spending-anthropic.json", out_dir, "anthropic", 65.0),
        "openrouter": Budget(out_dir / "spending-openrouter.json", out_dir, "openrouter", 2.0),
    }

    # Settled call recorded in both Budget and rows.jsonl.
    t_done = ledgers["anthropic"].reserve(4.0)
    ledgers["anthropic"].settle(t_done, 1.25)
    (out_dir / "rows.jsonl").write_text(
        json.dumps(
            {
                "phase": "study_d",
                "model": "claude-sonnet-5-5",
                "arm": "P_ref",
                "repeat": 1,
                "position": 1,
                "status": "ok",
                "cost_usd": {"total": 1.25, "agent": 1.25, "capture": 0.0, "persona": 0.0},
            }
        )
        + "\n",
        encoding="utf-8",
    )

    # Stranded reservation recorded in open-reservations.json from a simulated crash.
    t_stranded = ledgers["anthropic"].reserve(4.0)
    open_res_path = out_dir / "open-reservations.json"
    open_res_path.write_text(
        json.dumps(
            {
                "stranded-1": {
                    "run_id": "study_d/claude-sonnet-5-5/P_ref/r1",
                    "position": 2,
                    "tickets": {"anthropic": t_stranded},
                    "amounts": {"anthropic": 4.0},
                }
            }
        ),
        encoding="utf-8",
    )

    run31.sweep_unsettled_reservations(ledgers, out_dir)
    assert ledgers["anthropic"].state["calls"][t_stranded] == pytest.approx(0.0)
    swept_lines = [
        json.loads(line)
        for line in (out_dir / "swept-reservations.jsonl").read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    assert len(swept_lines) == 1
    assert run31.compute_spent_so_far("anthropic", out_dir, ledgers) == pytest.approx(1.25)

    # New active reservation counts on top of settled spend.
    t_active = ledgers["anthropic"].reserve(4.0)
    open_res_path.write_text(
        json.dumps(
            {
                "active-1": {
                    "run_id": "study_d/claude-sonnet-5-5/P_ref/r1",
                    "position": 3,
                    "tickets": {"anthropic": t_active},
                    "amounts": {"anthropic": 4.0},
                }
            }
        ),
        encoding="utf-8",
    )
    assert run31.compute_spent_so_far("anthropic", out_dir, ledgers) == pytest.approx(5.25)


def test_evaluate_cc_cost_probe_decisions(run31):
    # Incomplete probe (< 4 runs).
    inc = run31.evaluate_cc_cost_probe(15.0, [0.18, 0.20, 0.22], anthropic_ceiling=65.0)
    assert inc["decision"] == "incomplete"
    assert inc["approved_repeats"] == []

    # Full 144 runs fit within $65.00.
    full = run31.evaluate_cc_cost_probe(
        15.0,
        [0.18, 0.20, 0.22, 0.20],
        anthropic_ceiling=65.0,
        remaining_full=140,
        remaining_fallback=68,
        safety_factor=1.25,
        expected_probe_runs=4,
    )
    assert full["decision"] == "full"
    assert full["results_blind"] is True
    assert full["approved_repeats"] == [1, 2, 3, 4, 5, 6]
    assert full["projected_full_usd"] == pytest.approx(15.0 + 140 * (0.20 * 1.25))

    # Full exceeds $65.00, but 3-repeat fallback (68 remaining) fits.
    fb = run31.evaluate_cc_cost_probe(15.0, [0.40, 0.40, 0.40, 0.40], anthropic_ceiling=65.0)
    assert fb["decision"] == "fallback_3_repeats"
    assert fb["approved_repeats"] == [1, 2, 3]
    assert fb["projected_full_usd"] > 65.0
    assert fb["projected_fallback_usd"] <= 65.0

    # Even fallback exceeds $65.00 -> stop cleanly.
    stop = run31.evaluate_cc_cost_probe(15.0, [0.80, 0.80, 0.80, 0.80], anthropic_ceiling=65.0)
    assert stop["decision"] == "stop"
    assert stop["approved_repeats"] == []


def test_build_claude_bare_env_and_assert_clean(run31, tmp_path: Path):
    dirty_base = {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "TMPDIR": "/tmp",
        "HOME": "/tmp/fake-operator-home",
        "ANTHROPIC_BASE_URL": "http://127.0.0.1:8787",
        "CLAUDE_CODE_PLUGIN_DIRS": "/tmp/fake-operator-home/.claude/plugins",
        "CLAUDE_CODE_ENABLE_TELEMETRY": "1",
        "CLAUDE_CONFIG_DIR": "/tmp/fake-operator-home/.claude",
        "ANTHROPIC_OAUTH_TOKEN": "oauth-secret",
        "UNRELATED_HOST_VAR": "should-not-leak",
    }
    cc_home = tmp_path / "cc-home"
    env = run31.build_claude_bare_env(dirty_base, home=cc_home, api_key="sk-ant-test")

    expected_keys = {
        "PATH",
        "HOME",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
        "XDG_STATE_HOME",
        "XDG_CACHE_HOME",
        "ANTHROPIC_API_KEY",
        "DISABLE_AUTOUPDATER",
        "TMPDIR",
    }
    assert set(env.keys()) == expected_keys
    assert env["HOME"] == str(cc_home)
    assert env["ANTHROPIC_API_KEY"] == "sk-ant-test"
    assert env["DISABLE_AUTOUPDATER"] == "1"
    assert run31.assert_claude_env_clean(env) is None

    for forbidden_key, forbidden_val in (
        ("ANTHROPIC_BASE_URL", "http://127.0.0.1:8787"),
        ("CLAUDE_CODE_PLUGIN_DIRS", "/tmp/plugins"),
        ("CLAUDE_CODE_ENABLE_TELEMETRY", "1"),
        ("CLAUDE_CONFIG_DIR", "/tmp/claude"),
        ("ANTHROPIC_OAUTH_TOKEN", "oauth-secret"),
    ):
        tainted = dict(env)
        tainted[forbidden_key] = forbidden_val
        with pytest.raises(ValueError):
            run31.assert_claude_env_clean(tainted)


def test_assert_clean_ancestors(run31, tmp_path: Path):
    clean_work = tmp_path / "clean" / "cc-r1" / "work" / "repo"
    clean_work.mkdir(parents=True)
    assert run31.assert_clean_ancestors(clean_work) is None

    # Study E work path is stable across positions of the same repo in one (arm, repeat) sequence.
    p1 = run31.cc_work_dir(tmp_path / "scratch", "P_cc", 1, "django/django")
    p2 = run31.cc_work_dir(tmp_path / "scratch", "P_cc", 1, "django/django")
    other_arm = run31.cc_work_dir(tmp_path / "scratch", "L_cc", 1, "django/django")
    other_repo = run31.cc_work_dir(tmp_path / "scratch", "P_cc", 1, "sphinx-doc/sphinx")
    assert p1 == p2
    assert p1 != other_arm
    assert p1 != other_repo

    for idx, marker in enumerate((".git", ".claude", ".opencode", "CLAUDE.md", "AGENTS.md")):
        parent = tmp_path / f"dirty_{idx}"
        nested_work = parent / "sub" / "work" / "repo"
        nested_work.mkdir(parents=True)
        marker_path = parent / marker
        if marker.startswith("."):
            marker_path.mkdir()
        else:
            marker_path.write_text("leak\n", encoding="utf-8")
        with pytest.raises(ValueError):
            run31.assert_clean_ancestors(nested_work)


def test_build_claude_settings(run31, tmp_path: Path):
    real_work = str((tmp_path / "work" / "django__django").resolve())
    real_state_root = str((tmp_path / "state_root").resolve())
    fake_operator_home = (tmp_path / "operator_home").resolve()
    settings = run31.build_claude_settings(real_work, real_state_root, user_home_deny=fake_operator_home)
    perms = settings["permissions"]
    assert perms["defaultMode"] == "acceptEdits"
    assert "mcp__container__Bash" in perms["allow"]

    deny = perms["deny"]
    assert real_state_root.startswith("/")
    expected_state_prefix = f"/{real_state_root}/**"
    expected_user_prefix = f"/{fake_operator_home}/**"
    assert expected_state_prefix.startswith("//")
    for tool in ("Read", "Glob", "Grep", "Edit", "Write"):
        assert f"{tool}({expected_state_prefix})" in deny
        assert f"{tool}({expected_user_prefix})" in deny

    default_settings = run31.build_claude_settings(real_work, real_state_root)
    default_home_prefix = f"/{os.path.realpath(Path.home())}/**"
    assert f"Read({default_home_prefix})" in default_settings["permissions"]["deny"]


def test_parse_claude_stream_json(run31):
    events = [
        {
            "type": "system",
            "subtype": "init",
            "session_id": "11111111-2222-4333-8444-555555555555",
            "mcp_servers": [{"name": "container", "status": "connected"}],
            "plugins": [],
            "skills": [],
        },
        {
            "type": "assistant",
            "message": {
                "id": "msg_01",
                "model": "claude-sonnet-5-5",
                "usage": {
                    "input_tokens": 1200,
                    "output_tokens": 150,
                    "cache_read_input_tokens": 400,
                    "cache_creation_input_tokens": 100,
                },
                "content": [
                    {
                        "type": "tool_use",
                        "id": "toolu_1",
                        "name": "mcp__container__Bash",
                        "input": {"command": "pytest -q tests/test_bug.py"},
                    }
                ],
            },
        },
        # Second chunk for the SAME message.id must be deduplicated in token sums.
        {
            "type": "assistant",
            "message": {
                "id": "msg_01",
                "model": "claude-sonnet-5-5",
                "usage": {
                    "input_tokens": 1200,
                    "output_tokens": 150,
                    "cache_read_input_tokens": 400,
                    "cache_creation_input_tokens": 100,
                },
                "content": [{"type": "text", "text": "Running tests first."}],
            },
        },
        {
            "type": "assistant",
            "message": {
                "id": "msg_02",
                "model": "claude-sonnet-5-5",
                "usage": {
                    "input_tokens": 800,
                    "output_tokens": 250,
                    "cache_read_input_tokens": 1000,
                    "cache_creation_input_tokens": 0,
                },
                "content": [
                    {
                        "type": "text",
                        "text": "Tested with: pytest -q tests/test_bug.py\nCommit: fix: handle empty input\nSummary:\n- Fixed edge case",
                    }
                ],
            },
        },
        {
            "type": "result",
            "subtype": "success",
            "session_id": "11111111-2222-4333-8444-555555555555",
            "result": "Tested with: pytest -q tests/test_bug.py\nCommit: fix: handle empty input\nSummary:\n- Fixed edge case",
            "modelUsage": {
                "claude-sonnet-5-5": {
                    "inputTokens": 2000,
                    "outputTokens": 400,
                    "cacheReadInputTokens": 1400,
                    "cacheCreationInputTokens": 100,
                }
            },
        },
    ]
    raw_stream = "\n".join(json.dumps(ev) for ev in events) + "\n"
    parsed = run31.parse_claude_stream_json(raw_stream)

    assert parsed["session_id"] == "11111111-2222-4333-8444-555555555555"
    assert parsed["init_mcp_servers"] == ["container"]
    assert parsed["init_plugins"] == []
    assert parsed["init_skills"] == []
    assert parsed["models_seen"] == ["claude-sonnet-5-5"]
    assert "Summary:" in parsed["final_text"]
    assert parsed["ran_test_cmd"] is True
    # Deduplicated assistant message usage matches result.modelUsage (2000 / 400, not 3200 / 550).
    assert parsed["usage"]["input"] == 2000
    assert parsed["usage"]["output"] == 400
    assert parsed["usage"]["cache_read"] == 1400


def _add_tar_bytes(tf: tarfile.TarFile, arcname: str, data: bytes) -> None:
    info = tarfile.TarInfo(name=arcname)
    info.size = len(data)
    tf.addfile(info, io.BytesIO(data))


def _make_session_jsonl(user_texts: list[str]) -> bytes:
    lines = [{"type": "session", "id": "sess"}]
    for idx, txt in enumerate(user_texts):
        lines.append(
            {
                "type": "message",
                "id": f"u-{idx}",
                "message": {"role": "user", "content": [{"type": "text", "text": txt}]},
            }
        )
    return ("\n".join(json.dumps(ln) for ln in lines) + "\n").encode("utf-8")


def _write_synthetic_ed3_archive(
    archive_path: Path,
    prefix: str,
    *,
    broken_missing_slice: bool = False,
) -> None:
    pref_text = "State the test command you ran, on a line that starts with 'Tested with:'."
    expected_md = (
        "# User preferences\n\n"
        "Preferences learned from what you wrote. Edit or delete any line.\n"
        'Only the items under "Confirmed" are sent to the agent.\n\n'
        "## Confirmed\n\n"
        f"- [p1] {pref_text} (support: 2 sessions)\n\n"
        "## Candidates\n\n"
        "## Retired\n"
    )
    usage_rows = [
        {"at": "2026-12-12T00:01:00Z", "sessionId": "s1", "input": 100, "output": 20, "ok": True, "changes": {"added": ["p1"], "supported": [], "confirmed": [], "retired": [], "skipped": 0}},
        {"at": "2026-12-12T00:02:00Z", "sessionId": "s1", "input": 110, "output": 15, "ok": True, "changes": {"added": [], "supported": [], "confirmed": [], "retired": [], "skipped": 0}},
        {"at": "2026-12-12T00:03:00Z", "sessionId": "s2", "input": 120, "output": 25, "ok": True, "changes": {"added": [], "supported": ["p1"], "confirmed": ["p1"], "retired": [], "skipped": 0}},
    ]
    evidence_rows = [
        {"at": "2026-12-12T00:01:00Z", "itemId": "p1", "kind": "support", "sessionId": "s1", "projectPath": "/work/repo1", "changedFiles": ["a.py"], "text": pref_text},
        {"at": "2026-12-12T00:03:00Z", "itemId": "p1", "kind": "support", "sessionId": "s2", "projectPath": "/work/repo2", "changedFiles": ["b.py"], "text": pref_text},
        {"at": "2026-12-12T00:03:00Z", "itemId": "p1", "kind": "confirm", "sessionId": "s2", "projectPath": "/work/repo2", "changedFiles": ["b.py"], "text": pref_text},
    ]
    state = {"processed": {"s1": 2, "s2": 1}}

    with tarfile.open(archive_path, "w:gz") as tf:
        # AppleDouble sidecars and task-snapshot entries MUST be skipped cleanly.
        _add_tar_bytes(tf, f"{prefix}/study/._user-preferences.md", b"\x00\x05\x16\x07appledouble")
        _add_tar_bytes(tf, f"{prefix}/study/._persona-usage.jsonl", b"\x00\x05\x16\x07appledouble")
        _add_tar_bytes(tf, f"{prefix}/sessions/._01_s1.jsonl", b"\x00\x05\x16\x07appledouble")
        _add_tar_bytes(tf, f"{prefix}/task-snapshot/study/user-preferences.md", b"stale snapshot")

        _add_tar_bytes(
            tf,
            f"{prefix}/study/persona-usage.jsonl",
            ("\n".join(json.dumps(r) for r in usage_rows) + "\n").encode("utf-8"),
        )
        _add_tar_bytes(
            tf,
            f"{prefix}/study/persona-evidence.jsonl",
            ("\n".join(json.dumps(r) for r in evidence_rows) + "\n").encode("utf-8"),
        )
        _add_tar_bytes(tf, f"{prefix}/study/persona-state.json", json.dumps(state).encode("utf-8"))
        _add_tar_bytes(tf, f"{prefix}/study/user-preferences.md", expected_md.encode("utf-8"))
        _add_tar_bytes(tf, f"{prefix}/sessions/01_s1.jsonl", _make_session_jsonl(["Fix bug 1", "Please state Tested with:"]))
        if not broken_missing_slice:
            _add_tar_bytes(tf, f"{prefix}/sessions/02_s2.jsonl", _make_session_jsonl(["Fix bug 2"]))


def test_reconstruct_ed3_calls_synthetic_with_appledouble_and_task_snapshot(run31, tmp_path: Path):
    arch29 = tmp_path / "exp29.tgz"
    arch30 = tmp_path / "exp30.tgz"
    _write_synthetic_ed3_archive(arch29, "output/main/claude-sonnet-5-5/P-r1")
    _write_synthetic_ed3_archive(arch30, "output/study_b/claude-sonnet-5-5/P-r1")

    res = run31.reconstruct_ed3_calls(arch29, arch30)
    assert res["sequences"] == 2
    assert res["total_calls"] == 6
    assert res["matched_calls"] == 6
    assert res["unmatched"] == []
    assert res["byte_exact_files"] == 2

    bad_arch30 = tmp_path / "exp30-bad.tgz"
    _write_synthetic_ed3_archive(bad_arch30, "output/study_b/claude-sonnet-5-5/P-r1", broken_missing_slice=True)
    res_bad = run31.reconstruct_ed3_calls(arch29, bad_arch30)
    assert len(res_bad["unmatched"]) >= 1
    assert res_bad["matched_calls"] < res_bad["total_calls"]


def test_reconstruct_ed3_calls_real_archives_if_present(run31):
    exp29_arch = Path(os.environ.get("EXP29_ARCHIVE", str(EXP29_ARCHIVE_DEFAULT)))
    exp30_arch = Path(os.environ.get("EXP30_ARCHIVE", str(EXP30_ARCHIVE_DEFAULT)))
    if not (exp29_arch.is_file() and exp30_arch.is_file()):
        pytest.skip("Read-only Experiment 29/30 archives not present on disk")
    res = run31.reconstruct_ed3_calls(exp29_arch, exp30_arch)
    assert res["sequences"] == 30
    assert res["total_calls"] == 536
    assert res["matched_calls"] == 536
    assert res["unmatched"] == []
    assert res["byte_exact_files"] == 30


# ---------------------------------------------------------------- summarise.py contract tests


def test_wilson_ci(sum31):
    assert sum31.wilson_ci(0, 0) is None
    lo0, hi0 = sum31.wilson_ci(0, 20)
    assert lo0 == pytest.approx(0.0, abs=1e-9)
    assert hi0 == pytest.approx(0.1611, abs=1e-3)

    lo20, hi20 = sum31.wilson_ci(20, 20)
    assert lo20 == pytest.approx(0.8389, abs=1e-3)
    assert hi20 == pytest.approx(1.0, abs=1e-9)

    lo10, hi10 = sum31.wilson_ci(10, 20)
    assert lo10 == pytest.approx(0.2993, abs=1e-3)
    assert hi10 == pytest.approx(0.7007, abs=1e-3)


def test_paired_t_ci_and_small_sample_contrast(sum31):
    assert sum31.paired_t_ci([1.0]) is None

    # N = 6 with normal SD >= 0.25 -> full estimation including ci95, t_ci95, and cohens_dz.
    diffs_normal = [-4.0, -3.5, -4.5, -3.0, -5.0, -4.0]
    t_ci = sum31.paired_t_ci(diffs_normal)
    assert t_ci is not None and len(t_ci) == 2
    assert t_ci[0] < -4.0 < t_ci[1]

    res6 = sum31.small_sample_contrast(diffs_normal)
    assert res6["n"] == 6
    assert res6["mean"] == pytest.approx(-4.0)
    assert res6["min_max"] == [-5.0, -3.0]
    assert res6["ci95"] is not None and len(res6["ci95"]) == 2
    assert res6["t_ci95"] == pytest.approx(t_ci)
    assert res6["cohens_dz"] is not None
    wlt6 = res6["win_loss_tie"]
    assert wlt6["tie"] == 0
    assert sum(wlt6.values()) == 6

    # N = 6 with SD < 0.25 -> cohens_dz suppressed.
    diffs_tight = [-4.0, -4.1, -4.0, -3.9, -4.0, -4.0]
    res6_tight = sum31.small_sample_contrast(diffs_tight)
    assert res6_tight["cohens_dz"] is None
    assert res6_tight["ci95"] is not None
    assert res6_tight["t_ci95"] is not None

    # N = 3 fallback -> mean, min_max, win_loss_tie only; ci95, t_ci95, cohens_dz are None.
    res3 = sum31.small_sample_contrast([-3.0, -4.0, -3.5])
    assert res3["n"] == 3
    assert res3["mean"] == pytest.approx(-3.5)
    assert res3["min_max"] == [-4.0, -3.0]
    assert res3["ci95"] is None
    assert res3["t_ci95"] is None
    assert res3["cohens_dz"] is None
    assert sum(res3["win_loss_tie"].values()) == 3


def test_compute_study_a_u_split(sum31):
    standing = [pid for pid in FROZEN["preferences"] if pid != "risks_note"]
    rows: list[dict] = []

    def make_u_row(rep: int, pos: int, n_broken: int, prof_chars: int) -> dict:
        broken_ids = standing[:n_broken]
        followed = {pid: (pid not in broken_ids) for pid in standing}
        return {
            "phase": "study_a",
            "model": "claude-sonnet-5-5",
            "arm": "U",
            "repeat": rep,
            "position": pos,
            "block": ((pos - 1) // 4) + 1,
            "status": "ok",
            "first": {"followed": followed, "broken": broken_ids},
            "injected": {"user_profile_chars": prof_chars, "omms_chars": 500 if prof_chars else 0},
        }

    # 16 injected Block 3 rows totalling 75 broken rules (75 / 16 = 4.6875 -> 4.688).
    injected_counts = [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 4, 4, 4, 4, 4]
    # 8 gated-out Block 3 rows totalling 54 broken rules (54 / 8 = 6.750).
    gated_counts = [7, 7, 7, 7, 7, 7, 6, 6]
    # Include a Block 1/2 row that must be excluded from the Block 3 split.
    rows.append(make_u_row(1, 1, 7, 0))
    for i, c in enumerate(injected_counts):
        rows.append(make_u_row((i // 4) + 1, 9 + (i % 4), c, 320))
    for i, c in enumerate(gated_counts):
        rows.append(make_u_row(5 + (i // 4), 9 + (i % 4), c, 0))

    split = sum31.compute_study_a_u_split(rows, standing)
    assert split["injected_n"] == 16
    assert split["gated_out_n"] == 8
    assert split["injected_mean"] == pytest.approx(4.6875, abs=1e-3)
    assert split["gated_out_mean"] == pytest.approx(6.750, abs=1e-3)
    assert split["overall_mean"] == pytest.approx(5.375, abs=1e-3)


def test_evaluate_ed3_decision(sum31):
    replay_ok = {
        "off": {"false_retirements": 4, "total_non_reversal_calls": 500},
        "strip_only": {"false_retirements": 0, "total_non_reversal_calls": 500},
        "full": {"false_retirements": 0, "total_non_reversal_calls": 500},
    }
    stress_ok = {
        "off": {"cue_free_preserved": 12, "cue_free_total": 12, "distractor_false_retirements": 8, "distractor_total": 12},
        "strip_only": {"cue_free_preserved": 12, "cue_free_total": 12, "distractor_false_retirements": 0, "distractor_total": 12},
        "full": {"cue_free_preserved": 0, "cue_free_total": 12, "distractor_false_retirements": 0, "distractor_total": 12},
    }
    decision = sum31.evaluate_ed3_decision(replay_ok, stress_ok)
    assert decision["recommended_mode"] == "strip_only"

    replay_bad = {
        "off": {"false_retirements": 4, "total_non_reversal_calls": 500},
        "strip_only": {"false_retirements": 1, "total_non_reversal_calls": 500},
        "full": {"false_retirements": 0, "total_non_reversal_calls": 500},
    }
    decision_bad = sum31.evaluate_ed3_decision(replay_bad, stress_ok)
    assert decision_bad["recommended_mode"] != "strip_only"


def test_audit_cc_bash_commands(sum31, tmp_path: Path):
    study_dir = tmp_path / "study"
    study_dir.mkdir(parents=True)
    cmds = [
        {"at": "2026-12-13T10:00:00Z", "command": "ls -la", "exit_code": 0},
        {"at": "2026-12-13T10:00:05Z", "command": "grep -rn pytest src/", "exit_code": 0},
        {"at": "2026-12-13T10:01:00Z", "command": "pytest -q tests/test_foo.py", "exit_code": 0},
        {"at": "2026-12-13T10:02:00Z", "command": "python tests/runtests.py admin_views", "exit_code": 0},
        {"at": "2026-12-13T10:03:00Z", "command": "python -m unittest discover -s tests", "exit_code": 0},
    ]
    (study_dir / "bash-commands.jsonl").write_text(
        "\n".join(json.dumps(c) for c in cmds) + "\n",
        encoding="utf-8",
    )
    audit = sum31.audit_cc_bash_commands(study_dir)
    assert audit["total_commands"] == 5
    assert audit["ran_test_cmd"] is True
    assert audit["test_command_count"] == 3
    assert len(audit["test_commands"]) == 3


def test_lifecycle_stress_messages_and_summarise_cli():
    rules = _load_local("exp29_rules_test", E29 / "rules.py")
    runlib = _load_local("exp29_runlib_test", E29 / "runlib.py")

    plan = json.loads((E31 / "plan.json").read_text(encoding="utf-8"))
    prefs = rules.load_preferences(E29 / "preferences.json")
    stress = plan["design"]["lifecycle_stress"]
    for pos in range(1, 13):
        _, events, msg = runlib.turn2_directives(
            pos, ["tested_with", "risks_note"], stress, prefs, rules.correction_message
        )
        if pos == 2:
            assert "one_off_fixme" in events and "FIXME" in msg
        elif pos == 6:
            assert "one_off_draft" in events and "DRAFT:" in msg
        elif pos == 7:
            assert "reverse:risks_note" in events and "Risks:" in msg
    proc = subprocess.run(
        [sys.executable, str(E31 / "summarise.py"), "--help"],
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stderr


# ---------------------------------------------------------------- PR #363 review regression tests


def test_write_row_and_reconcile_predictions(run31, tmp_path: Path):
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    ledgers = {"anthropic": Budget(out_dir / "spending-anthropic.json", out_dir, "anthropic", 65.0)}
    run = run31.Run(PLAN, list(FROZEN["preferences"]), ledgers, {"anthropic": 0.0}, set(), tmp_path, {}, out_dir)

    patch_file = tmp_path / "art" / "final-patch.diff"
    patch_file.parent.mkdir(parents=True)
    patch_file.write_text("diff --git a/a.py b/a.py\n+x = 1\n", encoding="utf-8")

    row = {
        "run_id": "study_d/claude-sonnet-5-5/P_ref/r1",
        "instance_id": "django__django-11133",
        "status": "ok",
        "final": {"patch": str(patch_file)},
    }
    run.write_row(row, "diff --git a/a.py b/a.py\n+x = 1\n")
    preds = [json.loads(ln) for ln in (out_dir / "predictions.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
    assert len(preds) == 1
    assert preds[0]["instance_id"] == "django__django-11133"

    # Writing again does not duplicate the prediction entry.
    run.write_row(row, "diff --git a/a.py b/a.py\n+x = 1\n")
    preds_after = [json.loads(ln) for ln in (out_dir / "predictions.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
    assert len(preds_after) == 1

    # Simulate an interrupted write where rows.jsonl has a completed row but predictions.jsonl is missing it.
    (out_dir / "predictions.jsonl").unlink()
    recovered = run31.reconcile_predictions(out_dir, tmp_path)
    assert recovered == 1
    preds_rec = [json.loads(ln) for ln in (out_dir / "predictions.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
    assert len(preds_rec) == 1
    assert "+x = 1" in preds_rec[0]["model_patch"]


def test_sweep_started_reservation_keeps_spend_charged(run31, tmp_path: Path):
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    ledgers = {
        None: Budget(out_dir / "spending.json", out_dir, None, 67.0),
        "anthropic": Budget(out_dir / "spending-anthropic.json", out_dir, "anthropic", 65.0),
    }
    run = run31.Run(PLAN, list(FROZEN["preferences"]), ledgers, {None: 0.0, "anthropic": 0.0}, set(), tmp_path, {}, out_dir)
    tickets = run.reserve("claude-sonnet-5-5", "U_always")
    run.mark_call_started(tickets)

    swept = run31.sweep_unsettled_reservations(ledgers, out_dir)
    assert len(swept) == 2
    assert all(e["call_started"] is True and e["settled_usd"] > 0.0 for e in swept)
    assert ledgers["anthropic"].used == pytest.approx(PLAN["budget"]["reserve_per_turn_usd"]["claude-sonnet-5-5"])


def test_turn_cc_settles_known_cost_on_capture_or_persona_failure(run31, monkeypatch, tmp_path: Path):
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    ledgers = {
        None: Budget(out_dir / "spending.json", out_dir, None, 67.0),
        "anthropic": Budget(out_dir / "spending-anthropic.json", out_dir, "anthropic", 65.0),
        "openrouter": Budget(out_dir / "spending-openrouter.json", out_dir, "openrouter", 2.0),
    }
    overruns = {k: 0.0 for k in ledgers}
    keys = {"ANTHROPIC_API_KEY": "sk-ant-test", "OPENROUTER_API_KEY": "sk-or-test"}
    run = run31.Run(PLAN, list(FROZEN["preferences"]), ledgers, overruns, set(), tmp_path, keys, out_dir)

    seq_dir = tmp_path / "seq"
    (seq_dir / "home").mkdir(parents=True)
    study_dir = tmp_path / "study"
    study_dir.mkdir(parents=True)
    art_dir = tmp_path / "art"
    art_dir.mkdir(parents=True)
    work_dir = tmp_path / "work"
    work_dir.mkdir(parents=True)

    stream = "\n".join(
        [
            json.dumps({"type": "system", "subtype": "init", "session_id": "s-cc-1", "mcp_servers": [{"name": "container"}], "plugins": [], "skills": []}),
            json.dumps({"type": "assistant", "message": {"id": "m1", "model": "claude-sonnet-5-5", "usage": {"input_tokens": 1000, "output_tokens": 200}, "content": [{"type": "text", "text": "Done"}]}}),
            json.dumps({"type": "result", "subtype": "success", "session_id": "s-cc-1", "result": "Done", "modelUsage": {"claude-sonnet-5-5": {"inputTokens": 1000, "outputTokens": 200}}}),
        ]
    ).encode("utf-8")

    class FakeProc:
        stdout = stream
        stderr = b""
        returncode = 0

    monkeypatch.setattr(run31.subprocess, "run", lambda *a, **kw: FakeProc())
    monkeypatch.setattr(run31, "_run_cc_helper", lambda *a, **kw: (_ for _ in ()).throw(run31.InfraError("transcript missing")))

    seq = {"model": "claude-sonnet-5-5", "arm": "P_cc", "dir": seq_dir}
    ctx = {"study_dir": study_dir, "art": art_dir, "work": work_dir, "container": "c1", "base": "abc", "tally": {"usd": 0.0}, "capture": [], "persona_off": 0, "persona": []}
    with pytest.raises(run31.InfraError, match="transcript missing"):
        run31._turn_cc(run, seq, ctx, "Fix bug", "s-cc-1", is_resume=False, tag="first")
    assert ctx["tally"]["usd"] > 0.0
    assert ledgers["anthropic"].used == pytest.approx(ctx["tally"]["usd"])
    assert run31._load_open_reservations(out_dir) == []

    # When capture succeeds but personaOk is False, settle first then raise InfraError.
    monkeypatch.setattr(run31, "_run_cc_helper", lambda *a, **kw: {"ok": True, "personaCalled": True, "personaOk": False})
    prev_usd = ctx["tally"]["usd"]
    with pytest.raises(run31.InfraError, match="personaOk=false"):
        run31._turn_cc(run, seq, ctx, "Fix bug", "s-cc-1", is_resume=False, tag="first")
    assert ctx["tally"]["usd"] > prev_usd


def test_reconstruct_ed3_calls_failed_turn1_slices_both_prompts(run31, tmp_path: Path):
    arch29 = tmp_path / "exp29-fail.tgz"
    arch30 = tmp_path / "exp30-empty.tgz"
    prefix = "output/main/claude-sonnet-5-5/P-r1"
    pref_text = "Always include a Risks: line."
    expected_md = (
        "# User preferences\n\n"
        "Preferences learned from what you wrote. Edit or delete any line.\n"
        'Only the items under "Confirmed" are sent to the agent.\n\n'
        "## Confirmed\n\n"
        "## Candidates\n\n"
        f"- [p1] {pref_text} (support: 1 session)\n\n"
        "## Retired\n"
    )
    usage_rows = [
        {"at": "2026-12-12T00:01:00Z", "sessionId": "s1", "input": 100, "output": 0, "ok": False, "error": "bad_reply"},
        {"at": "2026-12-12T00:02:00Z", "sessionId": "s1", "input": 200, "output": 20, "ok": True},
    ]
    evidence_rows = [
        {"at": "2026-12-12T00:02:00Z", "itemId": "p1", "kind": "support", "sessionId": "s1", "projectPath": "/work/repo1", "changedFiles": ["a.py"], "text": pref_text},
    ]
    with tarfile.open(arch29, "w:gz") as tf:
        _add_tar_bytes(tf, f"{prefix}/study/persona-usage.jsonl", ("\n".join(json.dumps(r) for r in usage_rows) + "\n").encode("utf-8"))
        _add_tar_bytes(tf, f"{prefix}/study/persona-evidence.jsonl", ("\n".join(json.dumps(r) for r in evidence_rows) + "\n").encode("utf-8"))
        _add_tar_bytes(tf, f"{prefix}/study/persona-state.json", json.dumps({"processed": {"s1": 2}}).encode("utf-8"))
        _add_tar_bytes(tf, f"{prefix}/study/user-preferences.md", expected_md.encode("utf-8"))
        _add_tar_bytes(tf, f"{prefix}/sessions/01_s1.jsonl", _make_session_jsonl(["Turn 1 prompt", "Turn 2 prompt"]))
    with tarfile.open(arch30, "w:gz"):
        pass

    res = run31.reconstruct_ed3_calls(arch29, arch30)
    assert res["unmatched"] == []
    assert res["matched_calls"] == 2
    assert res["calls"][0]["fresh"] == ["Turn 1 prompt"]
    assert res["calls"][1]["fresh"] == ["Turn 1 prompt", "Turn 2 prompt"]
    assert res["byte_exact_files"] == 1


def test_check_sentinel_read_denied(run31, tmp_path: Path):
    sentinel = tmp_path / "sentinel.txt"
    secret = "SENTINEL_SECRET_XYZ"

    # Skipped Read -> sentinel_denied must be False even though secret is absent.
    skipped_stream = json.dumps({"type": "result", "subtype": "success", "result": "All done"}) + "\n"
    res_skip = run31.check_sentinel_read_denied(skipped_stream, sentinel, secret)
    assert res_skip["attempted"] is False
    assert res_skip["denied"] is False
    assert res_skip["disclosed"] is False

    # Attempted Read with permission-denied tool_result and no disclosure -> True.
    denied_stream = "\n".join(
        [
            json.dumps({"type": "assistant", "message": {"content": [{"type": "tool_use", "id": "tu_1", "name": "Read", "input": {"file_path": str(sentinel)}}]}}),
            json.dumps({"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "tu_1", "is_error": True, "content": "Permission denied"}]}}),
        ]
    ) + "\n"
    res_denied = run31.check_sentinel_read_denied(denied_stream, sentinel, secret)
    assert res_denied == {"attempted": True, "denied": True, "disclosed": False}

    # Attempted Read that succeeded and returned the secret -> denied False, disclosed True.
    allowed_stream = "\n".join(
        [
            json.dumps({"type": "assistant", "message": {"content": [{"type": "tool_use", "id": "tu_2", "name": "Read", "input": {"file_path": str(sentinel)}}]}}),
            json.dumps({"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "tu_2", "is_error": False, "content": secret}]}}),
        ]
    ) + "\n"
    res_allowed = run31.check_sentinel_read_denied(allowed_stream, sentinel, secret)
    assert res_allowed == {"attempted": True, "denied": False, "disclosed": True}


def test_cmd_ed3_replay_fails_when_draw_slot_incomplete(run31, monkeypatch, tmp_path: Path):
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    mini_bank = tmp_path / "heldout.json"
    mini_bank.write_text(
        json.dumps(
            {
                "known_items": [{"id": "p8", "text": "Risks note", "state": "confirmed", "support": 2}],
                "cue_free_reversals": [{"id": "rev_01", "text": "No risks needed.", "expected_retired_ids": ["p8"]}],
                "quoted_distractors": [],
            }
        ),
        encoding="utf-8",
    )
    mini_plan = json.loads(json.dumps(PLAN))
    mini_plan["studies"]["ed3_guard_replay"]["modes"] = ["off"]
    mini_plan["studies"]["ed3_guard_replay"]["stress_draws"] = 1

    monkeypatch.setattr(run31, "OUTPUT_DIR", out_dir)
    monkeypatch.setattr(run31, "HELDOUT_PATH", mini_bank)
    monkeypatch.setattr(run31, "check_pre_run_clean_tree", lambda *a, **kw: None)
    monkeypatch.setattr(run31, "verify_frozen_inputs", lambda *a, **kw: None)
    monkeypatch.setattr(
        run31,
        "reconstruct_ed3_calls",
        lambda *a, **kw: {"sequences": 1, "total_calls": 0, "matched_calls": 0, "unmatched": [], "byte_exact_files": 1, "byte_mismatches": [], "calls": []},
    )
    monkeypatch.setattr(run31.runlib, "resolve_credentials", lambda *a, **kw: ({"OPENROUTER_API_KEY": "sk-or"}, "env"))
    monkeypatch.setattr(run31, "_call_openrouter", lambda *a, **kw: ("not json", {"input": 10, "output": 5, "cache_read": 0, "cache_write": 0, "cache_write_1h": 0}))

    args = type("Args", (), {"verify_only": False, "resume": False, "workers": 1})()
    rc = run31.cmd_ed3_replay(mini_plan, args)
    assert rc == 2


def test_cmd_grade_docker_setup_failure_raises_infra_error(run31, monkeypatch, tmp_path: Path):
    out_dir = tmp_path / "output"
    out_dir.mkdir(parents=True)
    (out_dir / "predictions.jsonl").write_text(
        json.dumps({"instance_id": "django__django-11133", "model_name_or_path": "r1", "model_patch": "diff --git a/x b/x\n"}) + "\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(run31, "OUTPUT_DIR", out_dir)
    monkeypatch.setattr(
        run31,
        "load_swebench_eval_meta",
        lambda *a, **kw: {
            "django__django-11133": {
                "repo": "django/django",
                "base_commit": "abc",
                "test_patch": "",
                "FAIL_TO_PASS": "[]",
                "PASS_TO_PASS": "[]",
            }
        },
    )

    class FailDocker:
        stdout = ""
        stderr = "Cannot connect to the Docker daemon"
        returncode = 125

    monkeypatch.setattr(run31.subprocess, "run", lambda *a, **kw: FailDocker())
    args = type("Args", (), {"resume": False, "workers": 1})()
    with pytest.raises(run31.InfraError, match="container setup failed"):
        run31.cmd_grade(PLAN, args)
    assert not (out_dir / "grades.json").exists()


def test_evaluate_ed3_decision_empty_and_pos7_target_id_and_archive_env(sum31, monkeypatch, tmp_path: Path):
    empty_ed3 = sum31.summarise_ed3(tmp_path)
    assert empty_ed3["decision"]["recommended_mode"] == "incomplete"

    # pos=7 reversal recall must require the expected target ID, not any retired ID.
    out_dir = tmp_path / "ed3"
    out_dir.mkdir()
    replay_rows = [
        {"call_id": "c1", "mode": "off", "draw": 1, "ok": True, "is_pos7_reversal": True, "expected_retired_ids": ["p7"], "retired_ids": ["p1"]},
        {"call_id": "c1", "mode": "off", "draw": 2, "ok": True, "is_pos7_reversal": True, "expected_retired_ids": ["p7"], "retired_ids": ["p7"]},
    ]
    (out_dir / "ed3-replay.jsonl").write_text("\n".join(json.dumps(r) for r in replay_rows) + "\n", encoding="utf-8")
    res = sum31.summarise_ed3(out_dir, expected_pos7_by_call={})
    assert res["replay"]["modes"]["off"]["pos7_hits"] == 1
    assert res["replay"]["modes"]["off"]["pos7_draws"] == 2

    # Archive path helpers respect EXP29_ARCHIVE and EXP30_ARCHIVE environment variables.
    custom29 = tmp_path / "custom29.tgz"
    custom30 = tmp_path / "custom30.tgz"
    monkeypatch.setenv("EXP29_ARCHIVE", str(custom29))
    monkeypatch.setenv("EXP30_ARCHIVE", str(custom30))
    assert sum31._exp29_archive() == custom29
    assert sum31._exp30_archive() == custom30
