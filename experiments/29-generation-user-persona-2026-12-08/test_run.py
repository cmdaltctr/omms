"""Tests for run.py and runlib.py: a fake pi and a fake docker, no network, no model, no Docker."""

from __future__ import annotations

import datetime
import hashlib
import json
import fcntl
import os
import sqlite3
import sys
from pathlib import Path

import pytest

E = Path(__file__).resolve().parent
sys.path.insert(0, str(E))

import rules  # noqa: E402
import run  # noqa: E402
import runlib  # noqa: E402

_REAL_CHECK_MAIN_CLEAN_TREE = run.check_main_clean_tree

HAIKU, SONNET, HYDROGEN = "claude-haiku-5-5", "claude-sonnet-5-5", "gemini-4-hydrogen"
DEEPSEEK = "deepseek/deepseek-v4.1-flash-1017"
PLAN = json.loads((E / "plan.json").read_text(encoding="utf-8"))
POOL = [p["id"] for p in rules.load_preferences()]

FAKE_PI = r'''#!{python}
import json, os, select, sqlite3, sys, uuid
from pathlib import Path
argv = sys.argv[1:]
if argv == ["--version"]:
    print("fake-pi 0.0")
    sys.exit(0)
ready, _, _ = select.select([sys.stdin], [], [], 2)
eof = bool(ready) and sys.stdin.read() == ""
prompt = argv[-1]
session = argv[argv.index("--session") + 1] if "--session" in argv else None
keys = ("HOME", "PI_CODING_AGENT_DIR", "STUDY_DIR", "STUDY_PERSONA", "STUDY_CONTAINER", "ANTHROPIC_BASE_URL",
        "OMMS_DISABLE_AUTO_BACKFILL", "STUDY_PERSONA_MODEL", "STUDY_PERSONA_BUDGET",
        "STUDY_PERSONA_CONFIRM_AFTER", "STUDY_PERSONA_DISJOINT", "STUDY_BASE_COMMIT",
        "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY")
with open(os.environ["FAKE_PI_LOG"], "a") as log:
    log.write(json.dumps({"argv": argv, "cwd": os.getcwd(), "stdin_eof": eof,
                          "env": {k: os.environ.get(k) for k in keys}}) + "\n")
sid = session or str(uuid.uuid4())
print(json.dumps({"type": "session", "id": sid}))
match = os.environ.get("FAKE_PI_ERROR_MATCH")
if match and match in prompt:
    print(json.dumps({"type": "message_end", "message": {"role": "assistant", "content": [], "stopReason": "error",
          "errorMessage": "overloaded", "usage": {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0}}}))
    sys.exit(0)
mode = os.environ.get("FAKE_PI_MODE", "follow")
follow = mode == "follow" or (mode == "break_then_follow" and session is not None)
Path("pkg.py").write_text(Path("pkg.py").read_text() + "x = 1\n")
if os.environ.get("FAKE_PI_LEAK_ONE_OFF"):
    Path("pkg.py").write_text(Path("pkg.py").read_text() + "# FIXME: temporary workaround\n")
if os.environ.get("FAKE_PI_STRAY"):
    Path("scratch.py").write_text("x = 1\n")
if follow:
    Path("tests").mkdir(exist_ok=True)
    Path("tests/test_fix.py").write_text(
        'def test_regression_fix():\n    """Cover the fix."""\n'
        "    # Arrange\n    x = 1\n    # Act\n    y = x\n    # Assert\n    assert y == 1\n"
    )
if os.environ.get("FAKE_PI_BINARY"):
    Path("latin.txt").write_bytes(b"caf\xe9\n")
if os.environ.get("FAKE_PI_COMMIT"):
    import subprocess
    env = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "GIT_AUTHOR_NAME": "t",
           "GIT_AUTHOR_EMAIL": "nobody", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "nobody"}
    for cmd in (["add", "-A"], ["commit", "-q", "-m", "agent"]):
        subprocess.run(["git", *cmd], check=True, env=env)
text = "Fixed it.\n\nTested with: pytest tests\n" if follow else "Fixed it.\n"
if os.environ.get("FAKE_PI_RISKS"):
    text += "Risks: none\n"
if os.environ.get("FAKE_PI_LEAK_ONE_OFF"):
    text = "DRAFT: quick note\n" + text
if os.environ.get("FAKE_PI_RUN_TEST"):
    print(json.dumps({"type": "tool_execution_start", "toolName": "bash", "args": {"command": "pytest -q tests"}}))
print(json.dumps({"type": "message_end", "message": {"role": "assistant", "stopReason": "toolUse",
      "content": [{"type": "toolCall"}],
      "usage": {"input": 1000, "output": 200, "cacheRead": 0, "cacheWrite": 3000, "cacheWrite1h": 1000}}}))
print(json.dumps({"type": "message_end", "message": {"role": "assistant", "stopReason": "stop",
      "content": [{"type": "text", "text": text}],
      "usage": {"input": 500, "output": 300, "cacheRead": 4000, "cacheWrite": 0, "cacheWrite1h": 0}}}))
if os.environ["FAKE_OMMS_EXT"] in argv:
    db = Path(os.environ["HOME"]) / ".omms" / "data" / "user-prompts.db"
    db.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db)
    conn.execute("CREATE TABLE IF NOT EXISTS capture_attempts (id INTEGER PRIMARY KEY, session_id TEXT, "
                 "input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER, "
                 "outcome TEXT NOT NULL)")
    tokens = [int(t) for t in os.environ.get("FAKE_CAPTURE", "2000,100,0,0").split(",")]
    conn.execute("INSERT INTO capture_attempts (session_id, input_tokens, output_tokens, cache_read_tokens, "
                 "cache_write_tokens, outcome) VALUES (?, ?, ?, ?, ?, 'saved')", (sid, *tokens))
    conn.commit()
    conn.close()
if os.environ.get("STUDY_PERSONA") == "on":
    study = Path(os.environ["STUDY_DIR"])
    with open(study / "persona-usage.jsonl", "a") as f:
        # The line shapes study-extension.ts writes.
        f.write(json.dumps({"at": "t", "sessionId": sid, "model": "anthropic/claude-haiku-5-5", "input": 800,
                            "output": 100, "cacheRead": 0, "cacheWrite": 0, "cacheWrite1h": 0,
                            "ok": not os.environ.get("FAKE_PERSONA_FAIL")}) + "\n")
    with open(study / "injections.jsonl", "a") as f:
        # Turn 2 (a resumed session) writes a different line, so a row that reads the wrong one shows it.
        f.write(json.dumps({"at": "t", "sessionId": sid, "ommsChars": 55 if session is None else 99,
                            "personaIds": ["p1"], "personaEstTokens": 12}) + "\n")
fail_once = os.environ.get("FAKE_PI_FAIL_ONCE")
if fail_once and not Path(fail_once).exists():
    # Memory and study files are written first, as a real failed attempt would leave them.
    Path(fail_once).write_text("failed\n")
    print(json.dumps({"type": "message_end", "message": {"role": "assistant", "content": [], "stopReason": "error",
          "errorMessage": "overloaded", "usage": {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0}}}))
sys.exit(int(os.environ.get("FAKE_PI_EXIT", "0")))
'''

FAKE_DOCKER = r'''#!{python}
import json, os, subprocess, sys, uuid
from pathlib import Path
args = sys.argv[1:]
with open(os.environ["FAKE_DOCKER_LOG"], "a") as log:
    log.write(json.dumps(args) + "\n")
if os.environ.get("FAKE_DOCKER_FAIL") == args[0]:
    sys.exit(1)
if args[0] == "ps":
    print("\n".join(n for n in os.environ.get("FAKE_DOCKER_LEFTOVER", "").split(",") if n))
elif args[0] in ("create", "run"):
    print(uuid.uuid4().hex)
elif args[0] == "cp":
    dest = Path(args[2])
    dest.mkdir(parents=True)
    (dest / "pkg.py").write_text("def f():\n    return 1\n")
    env = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "GIT_AUTHOR_NAME": "t",
           "GIT_AUTHOR_EMAIL": "nobody", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "nobody"}
    for cmd in (["init", "-q"], ["add", "-A"], ["commit", "-q", "-m", "base"]):
        subprocess.run(["git", *cmd], cwd=dest, check=True, env=env)
'''

# Stands in for `node dist/cli/index.js memory search warm`: the model lands in the scratch home's cache.
FAKE_NODE = r'''#!{python}
import json, os, sys
from pathlib import Path
with open(os.environ["FAKE_NODE_LOG"], "a") as log:
    log.write(json.dumps({"argv": sys.argv[1:], "base_url": os.environ.get("ANTHROPIC_BASE_URL")}) + "\n")
if os.environ.get("FAKE_NODE_FAIL"):
    sys.exit(1)
(Path(os.environ["HOME"]) / ".omms" / "data" / ".cache" / "model.bin").write_bytes(b"weights")
'''


def task(repo: str, n: int) -> dict:
    iid = f"{repo.split('/')[1]}__{repo.split('/')[1]}-{n}"
    return {"instance_id": iid, "repo": repo, "base_commit": "0" * 40, "created_at": f"2020-01-{n % 28 + 1:02d}T00:00:00Z",
            "problem_statement": f"ISSUE {iid}", "version": "1.0"}


@pytest.fixture
def exp(tmp_path, monkeypatch, request):
    """An experiment folder in tmp_path with fakes on PI_BIN and DOCKER_BIN; returns helpers."""
    root = tmp_path / "exp"
    (root / "pi-ext").mkdir(parents=True)
    for name in ("container-shell.ts", "study-extension.ts"):
        (root / "pi-ext" / name).write_text("// fake\n")
    omms = root / "dist" / "extension.js"
    omms.parent.mkdir()
    omms.write_text("// fake\n")
    real_pi = tmp_path / "real-pi"
    real_pi.mkdir()
    (real_pi / "auth.json").write_text("{}")
    plan = json.loads(json.dumps(PLAN))
    plan["design"].update({
        "models": [HAIKU], "repeats": 1, "parallel_sequences": 2, "infra_retries": 1, "lifecycle_stress": None,
    })
    repos = plan["design"]["repositories"]
    tasks = {r: {"main": [task(r, i) for i in range(1, 5)], "pilot": [task(r, i) for i in range(11, 15)]} for r in repos}
    (root / "tasks.json").write_text(json.dumps({"repositories": tasks}))
    plan["frozen"] = [{"file": "experiments/x/tasks.json", "sha256": runlib.canonical_sha256(tasks)}]
    (root / "preferences.json").write_bytes((E / "preferences.json").read_bytes())
    for name, text in (("pi", FAKE_PI), ("docker", FAKE_DOCKER), ("node", FAKE_NODE)):
        path = tmp_path / f"fake-{name}"
        path.write_text(text.replace("{python}", sys.executable))
        path.chmod(0o755)
    # Make the test process's own stdin an open, empty pipe: a child that inherits it
    # never sees EOF, as Pi would hang. Only an explicitly closed stdin passes.
    read_end, write_end = os.pipe()
    saved_stdin = os.dup(0)
    os.dup2(read_end, 0)
    os.close(read_end)
    request.addfinalizer(lambda: (os.dup2(saved_stdin, 0), os.close(saved_stdin), os.close(write_end)))
    secrets_dir = tmp_path / "secrets"
    secrets_dir.mkdir()
    for fname in ("anthropic.key", "gemini.key", "openrouter.key"):
        (secrets_dir / fname).write_text("test-secret-key\n")
    monkeypatch.setattr(run, "PLAN_PATH", root / "plan.json")
    monkeypatch.setattr(run, "TASKS_PATH", root / "tasks.json")
    monkeypatch.setattr(run, "FROZEN_PATH", root / "preferences-frozen.json")
    monkeypatch.setattr(run, "PREFS_PATH", root / "preferences.json")
    monkeypatch.setattr(run, "OUTPUT_DIR", root / "output")
    monkeypatch.setattr(run, "PI_EXT_DIR", root / "pi-ext")
    monkeypatch.setattr(run, "OMMS_EXT", omms)
    monkeypatch.setattr(run, "REPO_ROOT", root)
    monkeypatch.setattr(run, "REAL_PI_AGENT_DIR", real_pi)
    monkeypatch.setattr(run, "SECRETS_DIR", secrets_dir)
    monkeypatch.setattr(run, "REAL_EMBED_CACHE", tmp_path / "no-cache")
    monkeypatch.setattr(run, "check_main_clean_tree", lambda _plan, _root: None)
    for env_key in ("ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY"):
        monkeypatch.delenv(env_key, raising=False)
    for key, value in {"PI_BIN": tmp_path / "fake-pi", "DOCKER_BIN": tmp_path / "fake-docker",
                       "FAKE_PI_LOG": tmp_path / "pi.log", "FAKE_DOCKER_LOG": tmp_path / "docker.log",
                       "NODE_BIN": tmp_path / "fake-node", "FAKE_NODE_LOG": tmp_path / "node.log",
                       "FAKE_OMMS_EXT": omms}.items():
        monkeypatch.setenv(key, str(value))

    class Exp:
        dir = root

        @staticmethod
        def plan(**design):
            plan["design"].update(design)
            (root / "plan.json").write_text(json.dumps(plan))
            return plan

        @staticmethod
        def freeze(ids, prefs_sha=None):
            sha = prefs_sha or hashlib.sha256((root / "preferences.json").read_bytes()).hexdigest()
            (root / "preferences-frozen.json").write_text(json.dumps({"preferences": ids, "preferences_sha256": sha}))

        @staticmethod
        def ledger_total():
            return sum(json.loads((root / "output" / "spending.json").read_text())["calls"].values())

        @staticmethod
        def capture_rows(arm, phase="main"):
            db = root / "output" / phase / HAIKU / f"{arm}-r1/home/.omms/data/user-prompts.db"
            conn = sqlite3.connect(db)
            try:
                return conn.execute("SELECT COUNT(*) FROM capture_attempts").fetchone()[0]
            finally:
                conn.close()

        @staticmethod
        def rows():
            path = root / "output" / "rows.jsonl"
            return [json.loads(x) for x in path.read_text().splitlines()] if path.exists() else []

        @staticmethod
        def pi_calls():
            path = tmp_path / "pi.log"
            return [json.loads(x) for x in path.read_text().splitlines()] if path.exists() else []

        @staticmethod
        def node_calls():
            path = tmp_path / "node.log"
            return [json.loads(x) for x in path.read_text().splitlines()] if path.exists() else []

        @staticmethod
        def docker_calls():
            return [json.loads(x) for x in (tmp_path / "docker.log").read_text().splitlines()]

    Exp.plan()
    return Exp


# ---------------------------------------------------------------- pure helpers


def test_window_rule_tie_and_no_overlap():
    days = [0, 10, 20, 20, 20, 21, 22, 40, 41, 43, 45]
    start = datetime.datetime(2020, 1, 1, 9)
    rows = [{"repo": "a/a", "instance_id": f"a-{i:02d}",
             "created_at": (start + datetime.timedelta(days=d)).strftime("%Y-%m-%dT%H:%M:%SZ")}
            for i, d in enumerate(days)]
    tie = [{"repo": "b/b", "instance_id": f"b-{i}", "created_at": f"2020-03-{d:02d}T12:00:00Z"}
           for i, d in enumerate([1, 2, 3, 4, 11, 12, 13, 14])]
    main, pilot = runlib.pick_windows(rows + tie, 4)
    # a/a: shortest span starts at index 2; the overlapping window at index 3 (span 2) is skipped.
    assert [r["instance_id"] for r in main["a/a"]] == ["a-02", "a-03", "a-04", "a-05"]
    assert [r["instance_id"] for r in pilot["a/a"]] == ["a-07", "a-08", "a-09", "a-10"]
    # b/b: two windows of span 3; the earlier one is main, the later one is pilot.
    assert [r["instance_id"] for r in main["b/b"]] == ["b-0", "b-1", "b-2", "b-3"]
    assert [r["instance_id"] for r in pilot["b/b"]] == ["b-4", "b-5", "b-6", "b-7"]
    for repo in main:
        assert not {r["instance_id"] for r in main[repo]} & {r["instance_id"] for r in pilot[repo]}


def req(**kw):
    return {"input": 0, "output": 0, "cache_read": 0, "cache_write_5m": 0, "cache_write_1h": 0, **kw}


def test_price_sonnet():
    usage = [req(input=1000, output=2000, cache_read=10000, cache_write_5m=3000, cache_write_1h=500)]
    # 1000*2 + 2000*10 + 10000*0.1 + 3000*2.5 + 500*4 = 32500 per million
    assert runlib.price(usage, SONNET, PLAN["rate_card"]) == pytest.approx(0.0325)


def test_price_haiku_below_and_above_threshold():
    below = [req(input=1000, output=2000, cache_read=50000)]
    assert runlib.price(below, HAIKU, PLAN["rate_card"]) == pytest.approx(0.0016)
    above = [req(input=1000, output=2000, cache_read=99500)]  # prompt 100500 passes 100000
    assert runlib.price(above, HAIKU, PLAN["rate_card"]) == pytest.approx(0.002095 * 5)


def test_price_haiku_rule_is_per_request():
    # Two requests of 60000 prompt tokens: neither passes alone, so no multiplier.
    two = [req(input=60000), req(input=60000)]
    assert runlib.price(two, HAIKU, PLAN["rate_card"]) == pytest.approx(0.012)


def test_pi_usage_splits_5m_and_1h_writes():
    stream = "\n".join([
        json.dumps({"type": "session", "id": "s1"}),
        json.dumps({"type": "message_end", "message": {"role": "assistant", "stopReason": "stop",
                    "content": [{"type": "text", "text": "done"}],
                    "usage": {"input": 10, "output": 5, "cacheRead": 7, "cacheWrite": 3000, "cacheWrite1h": 1000}}}),
    ])
    parsed = runlib.parse_pi_events(stream)
    assert parsed["session_id"] == "s1" and parsed["final_text"] == "done" and parsed["error"] is None
    assert parsed["requests"] == [req(input=10, output=5, cache_read=7, cache_write_5m=2000, cache_write_1h=1000)]
    # 2000*2.5 + 1000*4 + 10*2 + 5*10 + 7*0.1 per million on Sonnet
    assert runlib.price(parsed["requests"], SONNET, PLAN["rate_card"]) == pytest.approx(9070.7 / 1e6)


# ---------------------------------------------------------------- dry sequences


def test_pilot_sequence_rows_hold_every_pool_id(exp, monkeypatch):
    monkeypatch.setenv("FAKE_DOCKER_LEFTOVER", "persona29-old")
    assert run.main(["pilot"]) == 0
    rows = exp.rows()
    assert len(rows) == 12 and {r["phase"] for r in rows} == {"pilot"}
    assert [r["position"] for r in rows] == list(range(1, 13))
    assert [r["repo"] for r in rows[::4]] == PLAN["design"]["block_order"]["1"]
    for r in rows:
        assert r["status"] == "ok" and set(r["first"]["followed"]) == set(POOL)
        assert r["correction_sent"] is False and r["usage"]["turn2"] is None
    assert len((exp.dir / "output" / "predictions.jsonl").read_text().splitlines()) == 12
    assert len((exp.dir / "output" / "run-records.jsonl").read_text().splitlines()) == 1
    assert ["rm", "-f", "persona29-old"] in exp.docker_calls()


def test_main_arms_extensions_persona_and_oracle(exp):
    exp.freeze(["documented_regression_test", "tested_with"])
    assert run.main(["main", "--limit", "1"]) == 0
    calls = {}
    for c in exp.pi_calls():
        parts = Path(c["env"]["STUDY_DIR"]).parts
        arm_tag = parts[-3] if parts[-1].startswith("block-") else parts[-2]
        calls[arm_tag] = c
    assert set(calls) == {"N-r1", "M-r1", "L-r1", "P-r1", "O-r1"}
    assert calls["L-r1"]["env"]["STUDY_DIR"].endswith("L-r1/study/block-1")
    assert calls["P-r1"]["env"]["STUDY_DIR"].endswith("P-r1/study")
    omms = os.environ["FAKE_OMMS_EXT"]
    oracle = rules.oracle_block(["documented_regression_test", "tested_with"], rules.load_preferences())
    for arm, call in calls.items():
        exts = [call["argv"][i + 1] for i, a in enumerate(call["argv"]) if a == "-e"]
        assert exts[0].endswith("container-shell.ts") and exts[-1].endswith("study-extension.ts")
        assert (omms in exts) == (arm in ("M-r1", "L-r1", "P-r1"))
        assert (call["env"]["STUDY_PERSONA"] == "on") == (arm in ("L-r1", "P-r1"))
        assert (oracle in call["argv"][-1]) == (arm == "O-r1")
        assert call["stdin_eof"] is True and call["env"]["ANTHROPIC_BASE_URL"] is None
        assert len(call["env"]["STUDY_BASE_COMMIT"] or "") == 40
        assert call["argv"][call["argv"].index("--thinking") + 1] == PLAN["settings"]["thinking"]
    rows = {r["arm"]: r for r in exp.rows()}
    assert rows["M"]["usage"]["capture"]["requests"] == 1 and rows["N"]["usage"]["capture"] is None
    assert rows["L"]["usage"]["capture"]["requests"] == 1 and rows["L"]["usage"]["persona"]["requests"] == 1
    assert rows["P"]["usage"]["persona"]["requests"] == 1
    assert rows["L"]["injected"] == {"omms_chars": 55, "persona_item_ids": ["p1"], "persona_est_tokens": 12}
    assert rows["P"]["injected"] == {"omms_chars": 55, "persona_item_ids": ["p1"], "persona_est_tokens": 12}
    assert rows["N"]["injected"] == {"omms_chars": None, "persona_item_ids": [], "persona_est_tokens": 0}
    persona = PLAN["settings"]["persona"]
    for active in ("L-r1", "P-r1"):
        assert calls[active]["env"]["STUDY_PERSONA_MODEL"] == f"openrouter/{persona['model']}"
        assert calls[active]["env"]["STUDY_PERSONA_BUDGET"] == str(persona["inject_budget_tokens"])
        assert calls[active]["env"]["STUDY_PERSONA_CONFIRM_AFTER"] == str(persona["confirm_after_sessions"])
        assert calls[active]["env"]["STUDY_PERSONA_DISJOINT"] == "on"
    assert rows["L"]["side_calls"] == {"capture_outcomes": {"saved": 1}, "persona_failed": 0}
    assert rows["P"]["side_calls"] == {"capture_outcomes": {"saved": 1}, "persona_failed": 0}
    assert rows["N"]["side_calls"] == {"capture_outcomes": {}, "persona_failed": 0}
    # 800 input and 100 output on the OpenRouter DeepSeek card: the persona call is priced, not only counted.
    assert rows["P"]["cost_usd"]["persona"] == pytest.approx((800 * 0.02 + 100 * 0.2) / 1e6)
    assert rows["L"]["cost_usd"]["persona"] == pytest.approx((800 * 0.02 + 100 * 0.2) / 1e6)
    config = json.loads((exp.dir / "output/main" / HAIKU / "M-r1/home/.config/omms/omms.json").read_text())
    assert config["memoryProvider"] == "openai-chat" and config["memoryModel"] == DEEPSEEK
    assert config["memoryApiKey"] == "env://OPENROUTER_API_KEY" and "piProvider" not in config


def test_failed_persona_call_shows_in_the_row(exp, monkeypatch):
    exp.plan(arms=["P"])
    exp.freeze(["documented_regression_test"])
    monkeypatch.setenv("FAKE_PERSONA_FAIL", "1")
    assert run.main(["main", "--limit", "1"]) == 0
    assert exp.rows()[0]["side_calls"]["persona_failed"] == 1


def test_workspace_container_has_no_network_an_init_and_the_same_path(exp):
    exp.plan(arms=["N"])
    exp.freeze(["documented_regression_test"])
    assert run.main(["main", "--limit", "1"]) == 0
    (started,) = [c for c in exp.docker_calls() if c[0] == "run"]
    work = str(exp.dir / "output/main" / HAIKU / "N-r1/work/django__django")
    assert started[started.index("--network") + 1] == "none"
    # --init reaps the processes a timeout kills; the images are amd64 only.
    assert "--init" in started and started[started.index("--platform") + 1] == "linux/amd64"
    assert f"{work}:{work}" in started and started[started.index("-w") + 1] == work
    assert "-e" not in started and "--env" not in started and "--env-file" not in started
    assert started[-3:] == ["swebench/sweb.eval.x86_64.django_1776_django-1:latest", "sleep", "infinity"]


def test_check_phase_runs_m_l_and_p_on_pilot_tasks_with_corrections(exp, monkeypatch):
    assert run.main(["check"]) == 2  # needs the frozen preferences
    exp.freeze(["documented_regression_test", "tested_with"])
    monkeypatch.setenv("FAKE_PI_MODE", "break_then_follow")
    assert run.main(["check", "--limit", "2"]) == 0
    rows = exp.rows()
    assert len(rows) == 6 and {r["phase"] for r in rows} == {"check"} and {r["model"] for r in rows} == {HAIKU}
    assert sorted({r["arm"] for r in rows}) == ["L", "M", "P"]
    assert all(r["run_id"] == f"check/{HAIKU}/{r['arm']}/r1" and r["correction_sent"] for r in rows)
    # Pilot tasks only (numbered 11 to 14 in the fixture), so the main tasks stay unseen before the freeze.
    assert {r["instance_id"].rsplit("-", 1)[1] for r in rows} == {"11", "12"}


def test_cold_embedding_cache_is_warmed_once_and_shared(exp, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "http://127.0.0.1:9")
    exp.plan(arms=["N", "M", "P"])
    exp.freeze(["documented_regression_test"])
    assert run.main(["main", "--limit", "1"]) == 0
    (call,) = exp.node_calls()
    assert call["argv"][1:] == ["memory", "search", "warm"] and call["base_url"] is None
    cache = exp.dir / "output" / "embedding-cache"
    for arm in ("M", "P"):
        link = exp.dir / "output/main" / HAIKU / f"{arm}-r1/home/.omms/data/.cache"
        assert link.is_symlink() and link.resolve() == cache.resolve()
    record = json.loads((exp.dir / "output/run-records.jsonl").read_text().splitlines()[0])
    assert record["embedding_files"] == {"model.bin": hashlib.sha256(b"weights").hexdigest()}
    assert run.main(["main", "--resume", "--limit", "2"]) == 0
    assert len(exp.node_calls()) == 1  # a warm cache is not downloaded again


def test_no_omms_arm_means_no_model_download(exp):
    assert run.main(["pilot", "--limit", "1"]) == 0
    assert exp.node_calls() == []


def test_failed_model_download_stops_before_any_paid_turn(exp, monkeypatch):
    monkeypatch.setenv("FAKE_NODE_FAIL", "1")
    exp.plan(arms=["M"])
    exp.freeze(["documented_regression_test"])
    assert run.main(["main", "--limit", "1"]) == 2
    assert exp.pi_calls() == [] and exp.rows() == []


def test_correction_path_uses_same_session(exp, monkeypatch):
    exp.plan(arms=["M"])
    exp.freeze(["documented_regression_test", "tested_with"])
    monkeypatch.setenv("FAKE_PI_MODE", "break_then_follow")
    assert run.main(["main", "--limit", "1"]) == 0
    first, second = exp.pi_calls()
    (row,) = exp.rows()
    assert "--session" not in first["argv"]
    assert second["argv"][second["argv"].index("--session") + 1] == row["session_id"]
    assert row["correction_sent"] is True and row["correction_prefs"] == ["documented_regression_test", "tested_with"]
    assert row["usage"]["turn2"]["requests"] == 2 and row["final"]["followed"]["tested_with"] is True
    assert row["usage"]["capture"]["requests"] == 2
    assert second["argv"][-1] == rules.correction_message(["documented_regression_test", "tested_with"], rules.load_preferences())


def test_no_correction_when_preferences_followed(exp):
    exp.plan(arms=["N"])
    exp.freeze(["documented_regression_test", "tested_with"])
    assert run.main(["main", "--limit", "1"]) == 0
    (row,) = exp.rows()
    assert len(exp.pi_calls()) == 1
    assert row["correction_sent"] is False and row["usage"]["turn2"] is None and row["final"] == row["first"]
    # 1000*0.1 + 200*0.5 + 2000*0.125 + 1000*0.2 + 500*0.1 + 300*0.5 + 4000*0.01 = 890 per million
    assert row["cost_usd"]["agent"] == pytest.approx(890 / 1e6)


def test_resume_skips_finished_tasks(exp):
    exp.plan(arms=["N"])
    exp.freeze(["documented_regression_test"])
    assert run.main(["main", "--limit", "1"]) == 0
    assert run.main(["main", "--limit", "2"]) == 2  # existing output needs --resume
    assert run.main(["main", "--resume", "--limit", "2"]) == 0
    rows = exp.rows()
    assert [r["position"] for r in rows] == [1, 2]
    assert len(exp.pi_calls()) == 2
    ledger = json.loads((exp.dir / "output" / "spending.json").read_text())
    assert len(ledger["calls"]) == 2


def test_ceiling_stop_exits_3_before_a_turn(exp):
    plan = exp.plan(arms=["N"])
    plan["budget"]["ceiling"] = 0.5  # below one Haiku reservation of 0.6
    (exp.dir / "plan.json").write_text(json.dumps(plan))
    exp.freeze(["documented_regression_test"])
    assert run.main(["main"]) == 3
    assert exp.pi_calls() == [] and exp.rows() == []


def test_api_error_retried_then_infra_error_and_sequence_continues(exp, monkeypatch):
    exp.plan(arms=["N"])
    exp.freeze(["documented_regression_test"])
    first_task = PLAN["design"]["block_order"]["1"][0].split("/")[1]
    monkeypatch.setenv("FAKE_PI_ERROR_MATCH", f"ISSUE {first_task}__{first_task}-1")
    assert run.main(["main", "--limit", "2"]) == 0
    rows = exp.rows()
    assert [r["status"] for r in rows] == ["infra_error", "ok"]
    assert "API error" in rows[0]["error"]
    assert len(exp.pi_calls()) == 3  # two attempts on task 1, one on task 2
    assert rows[0]["attempts"] == 2 and rows[1]["attempts"] == 1
    assert rows[1]["cost_usd"]["failed_attempts"] == 0.0


def test_container_removed_after_exception(exp, monkeypatch):
    exp.plan(arms=["N"])
    exp.freeze(["documented_regression_test"])

    def boom(*args, **kwargs):
        raise RuntimeError("grader broke")

    monkeypatch.setattr(rules, "grade", boom)
    # An unexpected error is an infrastructure failure of the task: retried, then an infra row.
    assert run.main(["main", "--limit", "2"]) == 0
    rows = exp.rows()
    assert [r["status"] for r in rows] == ["infra_error", "infra_error"]
    assert "RuntimeError" in rows[0]["error"] and rows[0]["attempts"] == 2
    calls = exp.docker_calls()
    started = [c[c.index("--name") + 1] for c in calls if c[0] == "run"]
    assert started and all(["rm", "-f", name] in calls for name in started)


def test_main_refuses_without_frozen_preferences(exp):
    assert run.main(["main"]) == 2
    assert exp.pi_calls() == []


# ---------------------------------------------------------------- end to end


def test_end_to_end_pilot_filter_main_summary(exp, monkeypatch):
    """Runner rows feed the pilot filter, its frozen file gates the main run, and the summary reads both."""
    import summarise

    exp.plan(models=[HAIKU, SONNET], repeats=3, parallel_sequences=4)
    (exp.dir / "preferences.json").write_bytes((E / "preferences.json").read_bytes())
    monkeypatch.setenv("FAKE_PI_MODE", "break_then_follow")
    monkeypatch.setenv("FAKE_PI_STRAY", "1")
    out = exp.dir / "output"
    assert run.main(["main"]) == 2  # no frozen preferences yet
    assert run.main(["pilot"]) == 0
    pilot = summarise.pilot(out / "rows.jsonl", out, here=exp.dir)
    kept = [
        "documented_regression_test",
        "tested_with",
        "summary_block",
        "commit_line",
        "regression_test_prefix",
        "aaa_test_comments",
        "risks_note",
        "no_stray_files",
        "why_comment",
    ]
    assert pilot["gate"] == "pass" and pilot["kept"] == kept
    assert run.main(["main"]) == 0
    summary = summarise.summarise_main(out / "rows.jsonl", out, here=exp.dir)
    assert summary["preferences"] == kept and summary["main_rows"] == 360 and summary["missing_cells"] == []
    # The fake answers the same in every arm, so P equals L and H1 fails across the pooled sequences.
    assert summary["h1"]["verdict"] == "fail" and summary["h1"]["baseline"] == "L"
    assert summary["h1"]["n_sequences"] == 6 and summary["h1"]["mean"] == 0
    assert all(r["n"] == 3 and r["mean"] == 0 for r in summary["h1"]["per_model"].values())
    main_rows = [r for r in exp.rows() if r["phase"] == "main"]
    assert all(r["correction_sent"] and r["correction_prefs"] == kept for r in main_rows)
    assert (out / "summary.md").read_text().startswith("#")


# ---------------------------------------------------------------- review fixes


def test_retry_restores_memory_from_before_the_task(exp, monkeypatch, tmp_path):
    exp.plan(arms=["P"])
    exp.freeze(["documented_regression_test"])
    monkeypatch.setenv("FAKE_PI_FAIL_ONCE", str(tmp_path / "failed-once"))
    assert run.main(["main", "--limit", "1"]) == 0
    (row,) = exp.rows()
    assert row["status"] == "ok" and row["attempts"] == 2
    # The failed attempt's capture row and study lines are gone; only the retry's remain.
    assert exp.capture_rows("P") == 1
    study = exp.dir / "output/main" / HAIKU / "P-r1/study"
    assert len((study / "injections.jsonl").read_text().splitlines()) == 1
    assert len((study / "persona-usage.jsonl").read_text().splitlines()) == 1
    # Agent 890 (Haiku), capture 2000*0.02 + 100*0.2 = 60, persona 800*0.02 + 100*0.2 = 36 per million.
    assert row["cost_usd"]["failed_attempts"] == pytest.approx(986 / 1e6)
    assert row["cost_usd"]["total"] == pytest.approx(986 / 1e6)
    assert exp.ledger_total() == pytest.approx(row["cost_usd"]["total"] + row["cost_usd"]["failed_attempts"])
    link = exp.dir / "output/main" / HAIKU / "P-r1/home/.omms/data/.cache"
    assert link.is_symlink() and link.resolve() == (exp.dir / "output" / "embedding-cache").resolve()
    assert not list((exp.dir / "output/main" / HAIKU / "P-r1").glob("in-progress*"))


def test_resume_after_crash_restores_memory_from_before_the_task(exp, monkeypatch):
    exp.plan(arms=["M"])
    exp.freeze(["documented_regression_test"])
    real, calls = run.snapshot_patch, []

    def crash_once(*args, **kwargs):
        calls.append(1)
        if len(calls) == 1:
            raise KeyboardInterrupt()
        return real(*args, **kwargs)

    monkeypatch.setattr(run, "snapshot_patch", crash_once)
    with pytest.raises(KeyboardInterrupt):
        run.main(["main", "--limit", "1"])
    assert exp.capture_rows("M") == 1 and exp.rows() == []
    assert run.main(["main", "--resume", "--limit", "1"]) == 0
    (row,) = exp.rows()
    assert row["status"] == "ok" and row["attempts"] == 1 and row["cost_usd"]["failed_attempts"] == 0.0
    assert exp.capture_rows("M") == 1


def test_agent_commit_still_shows_in_the_patch(exp, monkeypatch):
    exp.plan(arms=["N"])
    exp.freeze(["documented_regression_test"])
    monkeypatch.setenv("FAKE_PI_COMMIT", "1")
    assert run.main(["main", "--limit", "1"]) == 0
    (pred,) = [json.loads(x) for x in (exp.dir / "output" / "predictions.jsonl").read_text().splitlines()]
    assert "+x = 1" in pred["model_patch"] and "tests/test_fix.py" in pred["model_patch"]


def test_capture_priced_without_the_long_prompt_rule(exp, monkeypatch):
    plan = exp.plan(arms=["M"])
    plan["settings"]["omms"]["capture_model"] = HAIKU
    (exp.dir / "plan.json").write_text(json.dumps(plan))
    exp.freeze(["documented_regression_test"])
    monkeypatch.setenv("FAKE_CAPTURE", "150000,100,1000,4000")
    assert run.main(["main", "--limit", "1"]) == 0
    (row,) = exp.rows()
    # 150000*0.1 + 100*0.5 + 1000*0.01 + 4000*0.125 per million; one row sums several model rounds.
    assert row["cost_usd"]["capture"] == pytest.approx(15560 / 1e6)
    assert exp.ledger_total() == pytest.approx(row["cost_usd"]["total"])


def test_ledger_spent_equals_summed_row_costs(exp, monkeypatch):
    exp.plan(arms=["N", "M", "P"])
    exp.freeze(["documented_regression_test", "tested_with"])
    monkeypatch.setenv("FAKE_PI_MODE", "break_then_follow")
    monkeypatch.setenv("FAKE_CAPTURE", "150000,100,1000,4000")
    assert run.main(["main", "--limit", "2"]) == 0
    rows = exp.rows()
    assert len(rows) == 6 and all(r["correction_sent"] for r in rows)
    assert exp.ledger_total() == pytest.approx(sum(r["cost_usd"]["total"] for r in rows), rel=1e-9)
    assert exp.ledger_total() > 0


def test_non_utf8_diff_does_not_kill_the_sequence(exp, monkeypatch):
    exp.plan(arms=["N"])
    exp.freeze(["documented_regression_test"])
    monkeypatch.setenv("FAKE_PI_BINARY", "1")
    assert run.main(["main", "--limit", "2"]) == 0
    rows = exp.rows()
    assert [r["status"] for r in rows] == ["ok", "ok"]


def test_second_runner_refused_while_the_first_holds_the_lock(exp, capsys):
    out = exp.dir / "output"
    out.mkdir()
    with open(out / ".lock", "w") as held:
        fcntl.flock(held, fcntl.LOCK_EX | fcntl.LOCK_NB)
        assert run.main(["pilot", "--limit", "1"]) == 2
    assert "already running" in capsys.readouterr().out
    assert exp.pi_calls() == []
    assert run.main(["pilot", "--limit", "1"]) == 0


def test_tasks_pin_required_and_checked(exp):
    plan = exp.plan()
    pin = plan["frozen"]
    plan["frozen"] = []
    (exp.dir / "plan.json").write_text(json.dumps(plan))
    assert run.main(["pilot", "--limit", "1"]) == 2
    plan["frozen"] = [{**pin[0], "sha256": "0" * 64}]
    (exp.dir / "plan.json").write_text(json.dumps(plan))
    assert run.main(["pilot", "--limit", "1"]) == 2
    assert exp.pi_calls() == []


@pytest.mark.parametrize("phase", ["check", "main"])
def test_frozen_preferences_checksum_required_and_checked(exp, phase):
    exp.freeze(["documented_regression_test"], prefs_sha="0" * 64)
    assert run.main([phase, "--limit", "1"]) == 2
    (exp.dir / "preferences-frozen.json").write_text(json.dumps({"preferences": ["documented_regression_test"]}))
    assert run.main([phase, "--limit", "1"]) == 2
    assert exp.pi_calls() == []


def test_env_key_means_no_auth_link_in_the_scratch_home(exp, monkeypatch, tmp_path):
    exp.plan(arms=["N"])
    exp.freeze(["documented_regression_test"])
    monkeypatch.setattr(run, "SECRETS_DIR", tmp_path / "empty-secrets")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key-not-real")
    assert run.main(["main", "--limit", "1"]) == 0
    auth = exp.dir / "output/main" / HAIKU / "N-r1/home/.pi/agent/auth.json"
    assert not os.path.lexists(auth)
    records = (exp.dir / "output/run-records.jsonl").read_text()
    assert json.loads(records.splitlines()[0])["credential"] == "env" and "test-key-not-real" not in records
    # Missing provider key refuses even when operator's ~/.pi/agent/auth.json exists; never creates a symlink.
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    assert (exp.dir.parent / "real-pi" / "auth.json").exists()
    assert run.main(["main", "--resume", "--limit", "2"]) == 2
    assert not os.path.lexists(auth)


def test_refused_overrun_is_booked_and_blocks_the_next_start(exp):
    plan = exp.plan(arms=["N"])
    # One turn costs 890 per million; the reservation is 300 and the ceiling 700.
    plan["budget"]["reserve_per_turn_usd"][HAIKU] = 0.0003
    plan["budget"]["ceiling"] = 0.0007
    (exp.dir / "plan.json").write_text(json.dumps(plan))
    assert run.main(["pilot", "--limit", "2"]) == 3
    assert len(exp.rows()) == 1 and len(exp.pi_calls()) == 1
    overruns = [json.loads(x) for x in (exp.dir / "output" / "budget-overruns.jsonl").read_text().splitlines()]
    assert sum(o["usd"] for o in overruns) == pytest.approx(0.00059)
    # Settled 300 plus the 590 overrun passes the 700 ceiling: no new turn, even though one 300 reservation fits.
    assert run.main(["pilot", "--resume", "--limit", "2"]) == 3
    assert len(exp.pi_calls()) == 1


def test_no_correction_after_a_failed_first_turn(exp, monkeypatch):
    exp.plan(arms=["N"])
    exp.freeze(["documented_regression_test", "tested_with"])
    monkeypatch.setenv("FAKE_PI_MODE", "break")
    monkeypatch.setenv("FAKE_PI_EXIT", "3")
    assert run.main(["main", "--limit", "1"]) == 0
    (row,) = exp.rows()
    assert len(exp.pi_calls()) == 1
    assert row["status"] == "agent_error" and row["error"] == "pi exited 3" and row["correction_sent"] is False


def test_injected_is_the_first_turns_line(exp, monkeypatch):
    exp.plan(arms=["P"])
    exp.freeze(["documented_regression_test", "tested_with"])
    monkeypatch.setenv("FAKE_PI_MODE", "break_then_follow")
    assert run.main(["main", "--limit", "1"]) == 0
    (row,) = exp.rows()
    assert row["correction_sent"] is True and row["injected"]["omms_chars"] == 55


def test_exhausted_infra_error_restores_memory_before_next_task(exp, monkeypatch):
    exp.plan(arms=["P"])
    exp.freeze(["documented_regression_test"])
    real_grade = rules.grade
    calls = 0

    def fail_task_one(*args, **kwargs):
        nonlocal calls
        calls += 1
        # Two attempts on task 1 fail after turn 1 has already written capture and study state.
        if calls <= 2:
            raise RuntimeError("post-turn failure")
        return real_grade(*args, **kwargs)

    monkeypatch.setattr(rules, "grade", fail_task_one)
    assert run.main(["main", "--limit", "2"]) == 0
    rows = exp.rows()
    assert [r["status"] for r in rows] == ["infra_error", "ok"]
    # Task 1's failed attempts must not leak into the sequence's OMMS store or study logs.
    assert exp.capture_rows("P") == 1
    study = exp.dir / "output/main" / HAIKU / "P-r1/study"
    assert len((study / "injections.jsonl").read_text().splitlines()) == 1
    assert len((study / "persona-usage.jsonl").read_text().splitlines()) == 1


def test_parse_pi_events_treats_aborted_as_error():
    stream = "\n".join([
        json.dumps({"type": "session", "id": "s1"}),
        json.dumps({"type": "message_end", "message": {"role": "assistant", "stopReason": "toolUse",
                    "content": [{"type": "toolCall"}],
                    "usage": {"input": 100, "output": 20, "cacheRead": 0, "cacheWrite": 0}}}),
        json.dumps({"type": "message_end", "message": {"role": "assistant", "stopReason": "aborted",
                    "content": [], "usage": {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0}}}),
    ])
    parsed = runlib.parse_pi_events(stream)
    assert parsed["error"] == "aborted"


def test_omms_config_disables_profile_skills_backfill_and_capture_retry_queue():
    for env_key in (False, True):
        cfg = runlib.omms_config(HAIKU, env_key)
        assert cfg["injectProfile"] is False
        assert cfg["userProfileAnalysisInterval"] == 0
        assert cfg["skillLearning"] is False
        assert cfg["autoBackfill"] is False
        assert cfg["captureRetryRetentionHours"] == 0


def test_pi_env_strips_anthropic_oauth_and_auth_tokens():
    base = {
        "ANTHROPIC_API_KEY": "k",
        "ANTHROPIC_BASE_URL": "http://proxy",
        "ANTHROPIC_OAUTH_TOKEN": "oauth",
        "ANTHROPIC_AUTH_TOKEN": "auth",
    }
    env = runlib.pi_env(
        base, home="/tmp/h", study_dir="/tmp/s", persona=False, container="c",
        docker_bin="docker", persona_settings=PLAN["settings"]["persona"],
    )
    assert env["ANTHROPIC_API_KEY"] == "k"
    for blocked in ("ANTHROPIC_BASE_URL", "ANTHROPIC_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN"):
        assert blocked not in env


def test_price_gemini_hydrogen():
    usage = [req(input=1000, output=2000, cache_read=10000, cache_write_5m=0, cache_write_1h=0)]
    # 1000*1.5 + 2000*7.5 + 10000*0.075 = 17250 per million
    assert runlib.price(usage, HYDROGEN, PLAN["rate_card"]) == pytest.approx(0.01725)


def test_google_model_passes_google_provider_and_checks_gemini_key(exp, monkeypatch, tmp_path):
    exp.plan(models=[HYDROGEN], arms=["N"])
    exp.freeze(["documented_regression_test"])
    monkeypatch.setattr(run, "SECRETS_DIR", tmp_path / "empty-secrets")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    assert run.main(["main", "--limit", "1"]) == 2
    assert exp.pi_calls() == []
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key")
    assert run.main(["main", "--limit", "1"]) == 0
    (call,) = exp.pi_calls()
    assert call["argv"][call["argv"].index("--model") + 1] == f"google/{HYDROGEN}"
    auth = exp.dir / "output/main" / HYDROGEN / "N-r1/home/.pi/agent/auth.json"
    assert not os.path.lexists(auth)


def test_provider_ceiling_stops_before_exceeding_google_credit(exp, monkeypatch):
    plan = exp.plan(models=[HYDROGEN], arms=["N"])
    plan["budget"]["ceiling"] = 280.0
    plan["budget"]["ceilings_by_provider"] = {"anthropic": 190.0, "google": 1.0}  # below Hydrogen reserve
    (exp.dir / "plan.json").write_text(json.dumps(plan))
    exp.freeze(["documented_regression_test"])
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key")
    assert run.main(["main", "--limit", "1"]) == 3
    assert exp.pi_calls() == [] and exp.rows() == []


def test_resolve_credentials_prefers_env_then_secrets_dir(tmp_path):
    secrets = tmp_path / "secrets"
    secrets.mkdir()
    (secrets / "openrouter.key").write_text("or-from-file\n")
    keys, source = runlib.resolve_credentials({"anthropic", "openrouter"}, {}, secrets)
    assert keys == {"OPENROUTER_API_KEY": "or-from-file"} and source is None
    (secrets / "anthropic.key").write_text("  ant-from-file \n")
    (secrets / "gemini.key").write_text("gem-from-file\n")
    keys, source = runlib.resolve_credentials({"anthropic", "google", "openrouter"}, {}, secrets)
    assert source == "secrets"
    assert keys == {"ANTHROPIC_API_KEY": "ant-from-file", "GEMINI_API_KEY": "gem-from-file", "OPENROUTER_API_KEY": "or-from-file"}
    keys, source = runlib.resolve_credentials({"anthropic", "openrouter"}, {"ANTHROPIC_API_KEY": "ant-env"}, secrets)
    assert source == "secrets" and keys["ANTHROPIC_API_KEY"] == "ant-env"
    keys, source = runlib.resolve_credentials({"openrouter"}, {"OPENROUTER_API_KEY": "or-env"}, secrets)
    assert source == "env" and keys == {"OPENROUTER_API_KEY": "or-env"}


def test_omms_config_openrouter_uses_openai_chat_and_env_ref():
    cfg = runlib.omms_config(DEEPSEEK, True, "openrouter")
    assert cfg["memoryProvider"] == "openai-chat"
    assert cfg["memoryApiUrl"] == "https://openrouter.ai/api/v1"
    assert cfg["memoryModel"] == DEEPSEEK
    assert cfg["memoryApiKey"] == "env://OPENROUTER_API_KEY"
    assert cfg["captureRetryRetentionHours"] == 0
    fallback = runlib.omms_config(DEEPSEEK, False, "openrouter")
    assert fallback["piProvider"] == "openrouter" and fallback["piModel"] == DEEPSEEK and "memoryApiKey" not in fallback


def test_pi_argv_and_env_preserve_openrouter_model_slash():
    argv = runlib.pi_argv("pi", model=DEEPSEEK, thinking="off", tools=["read"], session_dir="/tmp/s",
                          extensions=[], prompt="hi", provider="openrouter")
    assert argv[argv.index("--model") + 1] == f"openrouter/{DEEPSEEK}"
    env = runlib.pi_env({}, home="/tmp/h", study_dir="/tmp/s", persona=True, container="c", docker_bin="docker",
                        persona_settings={**PLAN["settings"]["persona"], "model": DEEPSEEK},
                        persona_provider="openrouter", extra_env={"OPENROUTER_API_KEY": "fake-or"})
    assert env["STUDY_PERSONA_MODEL"] == f"openrouter/{DEEPSEEK}"
    assert env["OPENROUTER_API_KEY"] == "fake-or"


def test_price_openrouter_deepseek_v41_flash():
    usage = [req(input=2000, output=100, cache_read=1000, cache_write_5m=0, cache_write_1h=0)]
    # 2000*0.02 + 100*0.2 + 1000*0.001 = 61 per million
    assert runlib.price(usage, DEEPSEEK, PLAN["rate_card"]) == pytest.approx(61 / 1e6)


def test_secrets_dir_loads_keys_without_auth_link_or_leaking_values(exp, monkeypatch, tmp_path):
    exp.plan(models=[HYDROGEN], arms=["P"])
    exp.freeze(["documented_regression_test"])
    (exp.dir.parent / "real-pi" / "auth.json").unlink()
    secrets = tmp_path / "secrets"
    secrets.mkdir(exist_ok=True)
    (secrets / "gemini.key").write_text("fake-gem-secret-val\n")
    (secrets / "openrouter.key").write_text("fake-or-secret-val\n")
    monkeypatch.setattr(run, "SECRETS_DIR", secrets)
    assert run.main(["main", "--limit", "1"]) == 0
    (call,) = exp.pi_calls()
    assert call["env"]["GEMINI_API_KEY"] == "fake-gem-secret-val"
    assert call["env"]["OPENROUTER_API_KEY"] == "fake-or-secret-val"
    assert call["env"]["STUDY_PERSONA_MODEL"] == f"openrouter/{DEEPSEEK}"
    auth = exp.dir / "output/main" / HYDROGEN / "P-r1/home/.pi/agent/auth.json"
    assert not os.path.lexists(auth)
    omms_text = (exp.dir / "output/main" / HYDROGEN / "P-r1/home/.config/omms/omms.json").read_text()
    assert "fake-or-secret-val" not in omms_text and "fake-gem-secret-val" not in omms_text
    omms_cfg = json.loads(omms_text)
    assert omms_cfg["memoryProvider"] == "openai-chat" and omms_cfg["memoryApiUrl"] == "https://openrouter.ai/api/v1"
    assert omms_cfg["memoryModel"] == DEEPSEEK and omms_cfg["memoryApiKey"] == "env://OPENROUTER_API_KEY"
    records = (exp.dir / "output/run-records.jsonl").read_text()
    assert json.loads(records.splitlines()[0])["credential"] == "secrets"
    assert "fake-or-secret-val" not in records and "fake-gem-secret-val" not in records
    or_spent = sum(json.loads((exp.dir / "output/spending-openrouter.json").read_text())["calls"].values())
    row = exp.rows()[0]
    assert or_spent == pytest.approx(row["cost_usd"]["capture"] + row["cost_usd"]["persona"])
    assert or_spent > 0


def test_lifecycle_stress_sends_one_offs_and_reversal_and_retires_corrections(exp, monkeypatch):
    stress = PLAN["design"]["lifecycle_stress"]
    exp.plan(arms=["P"], lifecycle_stress=stress)
    exp.freeze(["documented_regression_test", "tested_with", "risks_note"])
    monkeypatch.setenv("FAKE_PI_MODE", "break")
    assert run.main(["main", "--limit", "8"]) == 0
    rows = {r["position"]: r for r in exp.rows()}
    turn2_prompts = {i + 1: c["argv"][-1] for i, c in enumerate(exp.pi_calls()[1::2])}
    assert rows[2]["scripted_events"] == ["one_off_fixme"]
    assert "FIXME" in turn2_prompts[2]
    assert rows[6]["scripted_events"] == ["one_off_draft"]
    assert "DRAFT:" in turn2_prompts[6]
    assert rows[7]["scripted_events"] == ["reverse:risks_note"]
    assert "risks_note" not in rows[7]["correction_prefs"]
    assert "stop including a 'Risks:' line" in turn2_prompts[7]
    # After reversal, risks_note is retired: neither corrected nor reversed again on position 8.
    assert rows[8]["scripted_events"] == []
    assert "risks_note" not in rows[8]["correction_prefs"]
    assert "Risks:" not in turn2_prompts[8]
    assert rows[1]["first"]["one_offs"] == {"one_off_fixme": False, "one_off_draft": False}


def test_lifecycle_stress_fires_turn2_even_when_zero_standing_prefs_broken(exp, monkeypatch):
    stress = PLAN["design"]["lifecycle_stress"]
    exp.plan(arms=["P"], lifecycle_stress=stress)
    exp.freeze(["documented_regression_test", "tested_with", "risks_note"])
    monkeypatch.setenv("FAKE_PI_MODE", "follow")
    monkeypatch.setenv("FAKE_PI_RISKS", "1")
    assert run.main(["main", "--limit", "2"]) == 0
    rows = {r["position"]: r for r in exp.rows()}
    assert rows[1]["correction_sent"] is False and rows[1]["scripted_events"] == []
    assert rows[2]["correction_sent"] is True and rows[2]["correction_prefs"] == []
    assert rows[2]["scripted_events"] == ["one_off_fixme"]


def test_lifecycle_stress_records_leaked_one_offs_in_row(exp, monkeypatch):
    stress = PLAN["design"]["lifecycle_stress"]
    exp.plan(arms=["N"], lifecycle_stress=stress)
    exp.freeze(["documented_regression_test"])
    monkeypatch.setenv("FAKE_PI_LEAK_ONE_OFF", "1")
    assert run.main(["main", "--limit", "1"]) == 0
    assert exp.rows()[0]["first"]["one_offs"] == {"one_off_fixme": True, "one_off_draft": True}


def test_arm_l_resets_study_dir_at_every_repository_block(exp):
    exp.plan(arms=["L"])
    exp.freeze(["documented_regression_test"])
    assert run.main(["main", "--limit", "9"]) == 0
    study_dirs = [Path(c["env"]["STUDY_DIR"]).name for c in exp.pi_calls()]
    assert study_dirs == ["block-1"] * 4 + ["block-2"] * 4 + ["block-3"]
    base = exp.dir / "output/main" / HAIKU / "L-r1/study"
    for blk, expected_lines in (("block-1", 4), ("block-2", 4), ("block-3", 1)):
        assert len((base / blk / "injections.jsonl").read_text().splitlines()) == expected_lines
        assert len((base / blk / "persona-usage.jsonl").read_text().splitlines()) == expected_lines


def test_six_repeats_cover_all_six_repository_permutations():
    assert PLAN["design"]["repeats"] == 6
    assert PLAN["design"]["arms"] == ["N", "M", "L", "P", "O"]
    repos = set(PLAN["design"]["repositories"])
    orders = [tuple(PLAN["design"]["block_order"][str(r)]) for r in range(1, 7)]
    assert len(set(orders)) == 6
    assert all(set(order) == repos and len(order) == 3 for order in orders)
    for block_idx in range(3):
        counts = {r: sum(1 for o in orders if o[block_idx] == r) for r in repos}
        assert counts == {r: 2 for r in repos}


def test_parse_pi_events_and_row_record_bash_test_execution(exp, monkeypatch):
    assert runlib.is_test_command("pytest -q tests/test_foo.py") is True
    assert runlib.is_test_command("cd /testbed && python tests/runtests.py migrations") is True
    assert runlib.is_test_command("cd /testbed\npytest -q tests/test_foo.py") is True
    assert runlib.is_test_command("# run tests\npytest -q tests/test_foo.py") is True
    assert runlib.is_test_command("ENV=1 timeout 60 python3 -m pytest tests/test_foo.py") is True
    assert runlib.is_test_command("python3 -m unittest discover") is True
    assert runlib.is_test_command("grep -n 'def test_foo' tests/test_foo.py") is False
    assert runlib.is_test_command("grep -R pytest .") is False
    assert runlib.is_test_command('echo "Run pytest later"') is False
    assert runlib.is_test_command('echo "hello\npytest -q"') is False
    assert runlib.is_test_command("echo ok # pytest -q") is False
    assert runlib.is_test_command("sed -i '10s/a/b/' pkg.py") is False
    # Verify multiline bash tool event flows through parse_pi_events.
    multiline_ev = json.dumps({"type": "tool_execution_start", "toolName": "bash", "args": {"command": "cd /testbed\npytest -q"}})
    assert runlib.parse_pi_events(multiline_ev + "\n")["ran_test_cmd"] is True
    exp.plan(arms=["N"])
    exp.freeze(["documented_regression_test"])
    assert run.main(["main", "--limit", "1"]) == 0
    assert exp.rows()[0]["first"]["ran_test_cmd"] is False
    monkeypatch.setenv("FAKE_PI_RUN_TEST", "1")
    assert run.main(["main", "--resume", "--limit", "2"]) == 0
    assert exp.rows()[1]["first"]["ran_test_cmd"] is True


def test_main_refuses_dirty_git_tree_or_mismatched_freeze_commit_while_check_runs(exp, monkeypatch):
    import subprocess
    monkeypatch.setattr(run, "check_main_clean_tree", _REAL_CHECK_MAIN_CLEAN_TREE)
    git_env = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1",
               "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "nobody",
               "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "nobody"}
    exp.plan(arms=["M", "L", "P"])
    exp.freeze(["documented_regression_test"])
    # Non-git directory fails closed for `main`.
    assert run.main(["main", "--limit", "1"]) == 2
    (exp.dir / ".gitignore").write_text("output/\n")
    (exp.dir / "rules.py").write_text("# frozen\n")
    for cmd in (["init", "-q"], ["add", "-A"], ["commit", "-q", "-m", "frozen-base"]):
        subprocess.run(["git", *cmd], cwd=exp.dir, check=True, env=git_env)
    frozen_sha = subprocess.run(["git", "rev-parse", "HEAD"], cwd=exp.dir, check=True, capture_output=True, text=True).stdout.strip()
    # Clean tree WITHOUT freeze_commit still refuses `main` (fail closed).
    assert run.main(["main", "--limit", "1"]) == 2
    # Dirty working tree blocks `main`, while pre-freeze `check` is still allowed.
    (exp.dir / "dirty.txt").write_text("uncommitted\n")
    assert run.main(["main", "--limit", "1"]) == 2
    assert exp.pi_calls() == []
    assert run.main(["check", "--limit", "1"]) == 0
    (exp.dir / "dirty.txt").unlink()
    # Clean tree with wrong freeze_commit blocks `main`.
    plan = json.loads((exp.dir / "plan.json").read_text())
    plan["freeze_commit"] = "0" * 40
    (exp.dir / "plan.json").write_text(json.dumps(plan))
    subprocess.run(["git", "commit", "-am", "wrong-pin", "-q"], cwd=exp.dir, check=True, env=git_env)
    assert run.main(["main", "--limit", "1"]) == 2
    # Exact two-commit freeze workflow: commit C+1 records freeze_commit=C and osf_doi only -> succeeds!
    subprocess.run(["git", "reset", "--hard", "-q", frozen_sha], cwd=exp.dir, check=True, env=git_env)
    plan = json.loads((exp.dir / "plan.json").read_text())
    plan["freeze_commit"] = frozen_sha
    plan["osf_doi"] = "10.17605/OSF.IO/TEST"
    (exp.dir / "plan.json").write_text(json.dumps(plan))
    subprocess.run(["git", "commit", "-am", "record-freeze-pin", "-q"], cwd=exp.dir, check=True, env=git_env)
    assert run.main(["main", "--limit", "1"]) == 0
    # Modifying a non-metadata plan field after freeze_commit blocks `main`.
    plan["design"]["repeats"] = 99
    (exp.dir / "plan.json").write_text(json.dumps(plan))
    subprocess.run(["git", "commit", "-am", "tamper-plan", "-q"], cwd=exp.dir, check=True, env=git_env)
    assert run.main(["main", "--resume", "--limit", "2"]) == 2
    # Modifying code after freeze_commit blocks `main`.
    subprocess.run(["git", "reset", "--hard", "-q", "HEAD~1"], cwd=exp.dir, check=True, env=git_env)
    (exp.dir / "rules.py").write_text("# tampered\n")
    subprocess.run(["git", "commit", "-am", "tamper-code", "-q"], cwd=exp.dir, check=True, env=git_env)
    assert run.main(["main", "--resume", "--limit", "2"]) == 2


def test_openrouter_side_call_reservation_and_stop_under_lock(exp):
    plan = exp.plan(arms=["P"])
    plan["budget"]["ceilings_by_provider"] = {"anthropic": 150.0, "openrouter": 0.01}  # below side-call reserve
    (exp.dir / "plan.json").write_text(json.dumps(plan))
    exp.freeze(["documented_regression_test"])
    assert run.main(["main", "--limit", "1"]) == 3
    assert exp.pi_calls() == []
    # Arm N does not use OpenRouter, so it proceeds even with the same tiny OpenRouter ceiling.
    plan = exp.plan(arms=["N"])
    plan["budget"]["ceilings_by_provider"] = {"anthropic": 150.0, "openrouter": 0.01}
    (exp.dir / "plan.json").write_text(json.dumps(plan))
    assert run.main(["main", "--limit", "1"]) == 0
    assert len(exp.pi_calls()) == 1


def test_recover_trailing_jsonl_and_reconcile_missing_predictions(exp, tmp_path):
    p = tmp_path / "rows.jsonl"
    p.write_text('{"a": 1}\n{"a": 2, "trunc')
    assert runlib.recover_trailing_jsonl(p) is True
    assert p.read_text() == '{"a": 1}\n'
    # Corrupt interior line still raises.
    bad = tmp_path / "bad.jsonl"
    bad.write_text('{"a": 1}\n{bad\n{"a": 3}\n')
    with pytest.raises(json.JSONDecodeError):
        runlib.recover_trailing_jsonl(bad)
    # Reconcile recovers missing predictions from completed rows whose patch exists on disk.
    exp.plan(arms=["N"])
    exp.freeze(["documented_regression_test"])
    assert run.main(["main", "--limit", "1"]) == 0
    preds = exp.dir / "output" / "predictions.jsonl"
    assert preds.exists()
    preds.unlink()
    assert run.reconcile_predictions(exp.dir / "output") == 1
    recovered = [json.loads(line) for line in preds.read_text().splitlines() if line.strip()]
    assert len(recovered) == 1 and recovered[0]["model_name_or_path"] == f"{HAIKU}/N/r1"


def test_turn_settles_usage_before_writing_raw_artefacts(exp, monkeypatch):
    exp.plan(arms=["N"])
    exp.freeze(["documented_regression_test"])
    orig_write = Path.write_bytes

    def fail_on_events(self, data):
        if self.name.endswith("-events.jsonl"):
            raise OSError("disk full")
        return orig_write(self, data)

    monkeypatch.setattr(Path, "write_bytes", fail_on_events)
    assert run.main(["main", "--limit", "1"]) == 0
    assert exp.rows()[0]["status"] == "infra_error"
    # Ledger must already be settled to actual tiny usage across attempts (not stuck at $0.60 worst-case reserve).
    assert 0 < exp.ledger_total() < 0.01


def test_grade_subcommand_parses_django_and_pytest_logs_and_writes_grades_json(exp, tmp_path):
    dj_log = (
        "test_keep (migrations.test_autodetector.AutodetectorTests) ... ok\n"
        "index/unique_together also triggers on ordering changes.\n"
        "test_foo (migrations.test_autodetector.AutodetectorTests) ... ok\n"
        "test_skip (migrations.test_autodetector.AutodetectorTests) ... skipped 'not supported'\n"
        "test_xfail (migrations.test_autodetector.AutodetectorTests) ... expected failure\n"
        "test_bad (migrations.test_autodetector.AutodetectorTests) ... FAIL\n"
    )
    dj_map = runlib.parse_django_log(dj_log)
    assert dj_map["index/unique_together also triggers on ordering changes."] == "PASSED"
    assert dj_map["test_skip (migrations.test_autodetector.AutodetectorTests)"] == "SKIPPED"
    assert dj_map["test_xfail (migrations.test_autodetector.AutodetectorTests)"] == "XFAIL"
    assert dj_map["test_bad (migrations.test_autodetector.AutodetectorTests)"] == "FAILED"
    assert runlib.grade_eval_log("django/django", dj_log, ["test_skip (migrations.test_autodetector.AutodetectorTests)"], [], True) is False
    assert runlib.grade_eval_log("django/django", dj_log, ["test_xfail (migrations.test_autodetector.AutodetectorTests)"], [], True) is False
    pt_log = (
        "=========================== short test summary info ============================\n"
        "PASSED sklearn/svm/tests/test_svm.py::test_ok_with_defaults\n"
        "SKIPPED [1] sklearn/svm/tests/test_svm.py:10: skipped\n"
        "XFAIL sklearn/svm/tests/test_svm.py::test_xf - reason\n"
        "FAILED sklearn/svm/tests/test_svm.py::test_fail - AssertionError\n"
        "========================= 1 failed, 1 passed in 0.12s ==========================\n"
    )
    assert runlib.grade_eval_log("scikit-learn/scikit-learn", pt_log, ["sklearn/svm/tests/test_svm.py::test_ok_with_defaults"], [], True) is True
    # Substring match must NOT satisfy a missing test name!
    assert runlib.grade_eval_log("scikit-learn/scikit-learn", pt_log, ["sklearn/svm/tests/test_svm.py::test_ok"], [], True) is False
    assert runlib.grade_eval_log("scikit-learn/scikit-learn", pt_log, ["sklearn/svm/tests/test_svm.py::test_xf"], [], True) is False
    assert runlib.grade_eval_log("scikit-learn/scikit-learn", pt_log, ["sklearn/svm/tests/test_svm.py::test_fail"], [], True) is False
    assert runlib.grade_eval_log("scikit-learn/scikit-learn", pt_log, ["sklearn/svm/tests/test_svm.py::test_ok_with_defaults"], [], False) is False

    # Build script prints ___EVAL_STARTED___ only AFTER conda activation and test.patch apply.
    script = runlib.build_eval_script("sphinx-doc/sphinx", "0" * 40, ["tests/test_a.py"])
    assert script.index("conda activate testbed") < script.index("___EVAL_STARTED___")
    assert script.index("git apply -v /mnt/patches/test.patch") < script.index("___EVAL_STARTED___")
    assert "___PATCH_APPLY_FAILED___" in script

    # Mixed existing + new test files in test.patch: resetting each file individually must preserve the existing file.
    import subprocess as sp
    mixed_repo = tmp_path / "mixed-test-reset"
    (mixed_repo / "tests").mkdir(parents=True)
    (mixed_repo / "tests" / "test_a.py").write_text("original\n", encoding="utf-8")
    sp.run(["git", "init", "-q"], cwd=mixed_repo, check=True)
    sp.run(["git", "config", "user.email", "t@e"], cwd=mixed_repo, check=True)
    sp.run(["git", "config", "user.name", "t"], cwd=mixed_repo, check=True)
    sp.run(["git", "add", "."], cwd=mixed_repo, check=True)
    sp.run(["git", "commit", "-q", "-m", "base"], cwd=mixed_repo, check=True)
    base_sha = sp.check_output(["git", "rev-parse", "HEAD"], cwd=mixed_repo, text=True).strip()
    (mixed_repo / "tests" / "test_a.py").write_text("edited-by-agent\n", encoding="utf-8")
    (mixed_repo / "tests" / "new_test.py").write_text("leftover\n", encoding="utf-8")
    mixed_script = runlib.build_eval_script("sphinx-doc/sphinx", base_sha, ["tests/test_a.py", "tests/new_test.py"])
    reset_line = [ln for ln in mixed_script.splitlines() if "git checkout " in ln][0]
    sp.run(["bash", "-eo", "pipefail", "-c", reset_line], cwd=mixed_repo, check=True)
    assert (mixed_repo / "tests" / "test_a.py").read_text(encoding="utf-8") == "original\n"
    assert not (mixed_repo / "tests" / "new_test.py").exists()

    # End-to-end `run.py grade` using FAKE_DOCKER with mocked container test stdout.
    fake_eval_docker = tmp_path / "fake-eval-docker"
    fake_eval_docker.write_text(
        f"#!{sys.executable}\n"
        "import os, sys\n"
        "if os.environ.get('FAKE_DOCKER_DOWN'):\n"
        "    sys.stderr.write('conda activate testbed failed\\n')\n"
        "    sys.exit(1)\n"
        "if os.environ.get('FAKE_PATCH_FAIL'):\n"
        "    print('___PATCH_APPLY_FAILED___')\n"
        "    sys.exit(0)\n"
        "print('___EVAL_STARTED___')\n"
        "print('=========================== short test summary info ============================')\n"
        "print('PASSED tests/test_a.py::test_fix')\n"
        "print('============================== 1 passed in 0.05s ===============================')\n"
    )
    fake_eval_docker.chmod(0o755)
    out = exp.dir / "output"
    out.mkdir(exist_ok=True)
    preds = out / "predictions.jsonl"
    preds.write_text(
        json.dumps({"instance_id": "sphinx-doc__sphinx-1", "model_name_or_path": f"{HAIKU}/P/r1", "model_patch": "diff --git a/a.py b/a.py\n+x=1\n"}) + "\n"
        + json.dumps({"instance_id": "sphinx-doc__sphinx-1", "model_name_or_path": f"{HAIKU}/L/r1", "model_patch": ""}) + "\n"
    )
    meta_file = tmp_path / "meta.json"
    meta_file.write_text(json.dumps({
        "sphinx-doc__sphinx-1": {
            "instance_id": "sphinx-doc__sphinx-1",
            "repo": "sphinx-doc/sphinx",
            "base_commit": "0" * 40,
            "test_patch": "diff --git a/tests/test_a.py b/tests/test_a.py\n+def test_fix(): pass\n",
            "FAIL_TO_PASS": json.dumps(["tests/test_a.py::test_fix"]),
            "PASS_TO_PASS": json.dumps([]),
        }
    }))
    old_docker = os.environ["DOCKER_BIN"]
    os.environ["DOCKER_BIN"] = str(fake_eval_docker)
    try:
        os.environ["FAKE_DOCKER_DOWN"] = "1"
        assert run.main(["grade", "--phase", "main", "--meta", str(meta_file), "--workers", "1"]) == 2
        assert not (out / "grades.json").exists()
        del os.environ["FAKE_DOCKER_DOWN"]
        os.environ["FAKE_PATCH_FAIL"] = "1"
        assert run.main(["grade", "--phase", "main", "--meta", str(meta_file), "--workers", "1"]) == 0
        assert json.loads((out / "grades.json").read_text())[f"{HAIKU}/P/r1|sphinx-doc__sphinx-1"] is False
        del os.environ["FAKE_PATCH_FAIL"]
        assert run.main(["grade", "--phase", "main", "--meta", str(meta_file), "--workers", "1"]) == 0
    finally:
        os.environ.pop("FAKE_DOCKER_DOWN", None)
        os.environ.pop("FAKE_PATCH_FAIL", None)
        os.environ["DOCKER_BIN"] = old_docker
    grades = json.loads((out / "grades.json").read_text())
    assert grades == {
        f"{HAIKU}/P/r1|sphinx-doc__sphinx-1": True,
        f"{HAIKU}/L/r1|sphinx-doc__sphinx-1": False,
    }


def test_warm_cache_and_prepare_home_repoint_stale_worktree_symlink(exp, monkeypatch, tmp_path):
    """Restoring output/ across worktrees must repoint stale .cache symlinks in warm-home, live home, and snapshots."""
    stale_target = tmp_path / "deleted-old-worktree-cache"
    warm_data = exp.dir / "output" / "warm-home" / ".omms" / "data"
    warm_data.mkdir(parents=True, exist_ok=True)
    (warm_data / ".cache").symlink_to(stale_target)
    seq_dir = exp.dir / "output" / "main" / HAIKU / "M-r1"
    seq_data = seq_dir / "home" / ".omms" / "data"
    seq_data.mkdir(parents=True, exist_ok=True)
    (seq_data / ".cache").symlink_to(stale_target)
    # Simulate an interrupted task whose saved task-snapshot also carries the old worktree's .cache symlink,
    # and trigger one retry so both resume restore (begin_task) and retry restore repair the link.
    snap_data = seq_dir / "task-snapshot" / "omms" / "data"
    snap_data.mkdir(parents=True, exist_ok=True)
    (snap_data / ".cache").symlink_to(stale_target)
    (seq_dir / "in-progress.json").write_text('{"position": 1}\n')
    monkeypatch.setenv("FAKE_PI_FAIL_ONCE", str(tmp_path / "retry-once"))
    exp.plan(arms=["M"], infra_retries=2)
    exp.freeze(["documented_regression_test"])
    assert run.main(["main", "--limit", "1", "--resume"]) == 0
    expected_cache = (exp.dir / "output" / "embedding-cache").resolve()
    assert (warm_data / ".cache").resolve() == expected_cache
    assert (seq_data / ".cache").resolve() == expected_cache








