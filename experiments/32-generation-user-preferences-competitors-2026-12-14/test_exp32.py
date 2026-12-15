"""Unit tests for Experiment 32 harness (runner, adapters, ledgers, freeze gate, summariser, analysis).

Uses fake Pi executables, fake loopback side-model servers, fake workspaces, and isolated
temporary git repositories. Makes zero paid network calls and touches nothing outside tmp_path.
"""

from __future__ import annotations

import copy
import datetime
import hashlib
import http.server
import io
import json
import os
import stat
import subprocess
import sys
import threading
import urllib.request
from contextlib import redirect_stdout
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
EXP29_DIR = HERE.parent / "29-generation-user-persona-2026-12-08"
for _p in (str(HERE.parent), str(EXP29_DIR), str(HERE)):
    if _p in sys.path:
        sys.path.remove(_p)
    sys.path.insert(0, _p)

import competitors  # noqa: E402
import power_sim  # noqa: E402
import run as exp32_run  # noqa: E402
import runlib  # noqa: E402
import summarise as exp32_sum  # noqa: E402
from exp32 import omms_install as exp32_omms_install  # noqa: E402
from exp32 import process_lifecycle as exp32_process_lifecycle  # noqa: E402
from exp32 import tool_claude_mem as exp32_tool_claude_mem  # noqa: E402


def load_committed_plan() -> dict:
    return json.loads((HERE / "plan.json").read_text(encoding="utf-8"))


# ---------------------------------------------------------------- 1. Power, pins, and manifest


def test_exact_sign_flip_matches_bruteforce_and_power_table_verifies():
    cases = [
        [-0.5, -0.25, -0.75, -1.0, -0.5, -0.25, -0.5, -0.5, -0.25, -0.75, -0.5, -0.25],
        [-0.5, 0.0, -0.5, 0.0, -0.5, 0.0, -0.5, 0.0, -0.5, 0.0, -0.5, 0.0],  # k_nz = 6 -> 0.03125
        [-0.5, 0.0, -0.5, 0.0, -0.5, 0.0, -0.5, 0.0, -0.5, 0.0, 0.0, 0.0],   # k_nz = 5 -> 0.0625
        [0.0] * 12,
        [-0.4, 0.2, -0.9, -0.1, 0.3, -0.6, -0.8, 0.1, -0.5, -0.2, 0.0, -0.7],
    ]
    for diffs in cases:
        fast = power_sim.exact_sign_flip_pvalue(diffs)
        brute = power_sim.exact_sign_flip_pvalue_bruteforce(diffs)
        assert abs(fast - brute) < 1e-12

    assert abs(power_sim.exact_sign_flip_pvalue(cases[1]) - 0.03125) < 1e-12
    assert abs(power_sim.exact_sign_flip_pvalue(cases[2]) - 0.0625) < 1e-12

    table = json.loads((HERE / "power-table.json").read_text(encoding="utf-8"))
    hl = table["headline_figures"]
    assert 0.45 <= hl["power_at_dz_0_60_full_superior_rule"] <= 0.50
    assert 0.68 <= hl["power_at_dz_0_80_full_superior_rule"] <= 0.74
    assert 0.79 <= hl["power_at_dz_0_90_full_superior_rule"] <= 0.83
    assert hl["min_non_zero_sequences_for_alpha_0_05"] == 6


def test_pinned_sha256_and_fresh_tasks_exclude_all_prior_experiments():
    plan = load_committed_plan()
    exp32_run.verify_pinned_sha256(plan, exp_dir=HERE, phase="main")

    prior_ids = exp32_run.prior_experiment_instance_ids(HERE.parent)
    assert len(prior_ids) == 24

    manifest = json.loads((HERE / "tasks.json").read_text(encoding="utf-8"))
    # M2: every pin is a raw file hash, and code imported from outside the folder is pinned too.
    pins = plan["pinned_sha256"]
    assert pins["tasks.json"] == competitors.sha256_file(HERE / "tasks.json")
    assert manifest["tasks_sha256"] == runlib.canonical_sha256(manifest["repositories"])
    for external in (
        "../spending.py",
        "../29-generation-user-persona-2026-12-08/rules.py",
        "../29-generation-user-persona-2026-12-08/runlib.py",
        "../29-generation-user-persona-2026-12-08/pi-ext/container-shell.ts",
    ):
        assert pins[external] == competitors.sha256_file(HERE / external)
    tampered = copy.deepcopy(plan)
    tampered["pinned_sha256"]["../spending.py"] = "0" * 64
    with pytest.raises(exp32_run.FreezeGateError, match="spending.py"):
        exp32_run.verify_pinned_sha256(tampered, exp_dir=HERE, phase="main")
    drawn_main: set[str] = set()
    drawn_pilot: set[str] = set()
    for repo, splits in manifest["repositories"].items():
        assert len(splits["main"]) == 4
        assert len(splits["pilot"]) == 4
        for r in splits["main"]:
            drawn_main.add(r["instance_id"])
        for r in splits["pilot"]:
            drawn_pilot.add(r["instance_id"])
    assert len(drawn_main) == 12
    assert len(drawn_pilot) == 12
    assert drawn_main.isdisjoint(drawn_pilot)
    assert drawn_main.isdisjoint(prior_ids)
    assert drawn_pilot.isdisjoint(prior_ids)


# ---------------------------------------------------------------- 2. OMMS tarball guard & competitor adapters


def test_omms_arm_configs_and_worktree_dist_guard(tmp_path: Path):
    plan = load_committed_plan()
    cfg_r = competitors.load_omms_arm_config(
        "R",
        plan,
        memory_api_url_override="http://127.0.0.1:9999/relay/openrouter/tok/v1",
    )
    cfg_r0 = competitors.load_omms_arm_config(
        "R0",
        plan,
        memory_api_url_override="http://127.0.0.1:9999/relay/openrouter/tok/v1",
    )
    assert cfg_r["userPreferences"] is True
    assert cfg_r0["userPreferences"] is False
    assert {k: v for k, v in cfg_r.items() if k != "userPreferences"} == {
        k: v for k, v in cfg_r0.items() if k != "userPreferences"
    }

    # Tampered R0 config that alters another key must fail closed.
    bad_dir = tmp_path / "bad-configs"
    bad_dir.mkdir()
    (bad_dir / "omms-arm-r.json").write_text(json.dumps(cfg_r), encoding="utf-8")
    tampered_r0 = {**cfg_r0, "injectProfile": False}
    (bad_dir / "omms-arm-r0.json").write_text(json.dumps(tampered_r0), encoding="utf-8")
    with pytest.raises(competitors.ArtefactVerificationError):
        competitors.load_omms_arm_config("R0", plan, configs_dir=bad_dir)

    # Loading from REPO_ROOT/dist must always be rejected.
    with pytest.raises(competitors.ArtefactVerificationError):
        competitors.assert_not_worktree_dist(competitors.REPO_ROOT / "dist" / "adapters" / "pi" / "extension.js")


def test_competitor_configs_and_active_arms_per_model(tmp_path: Path):
    plan = load_committed_plan()
    assert competitors.active_arms_for_model(plan, "claude-sonnet-5-5") == [
        "N", "O", "R", "R0", "C1", "C2", "C1d", "C2d",
    ]
    assert competitors.active_arms_for_model(plan, "gemini-4-hydrogen") == [
        "N", "O", "R", "R0", "C1", "C2",
    ]

    # Choice 11: if fallback pi-memory is active under skip_c2d, C2d drops automatically.
    plan_pm = copy.deepcopy(plan)
    plan_pm["design"]["competitors"]["C2"]["active_slug"] = "pi-memory"
    assert competitors.active_arms_for_model(plan_pm, "claude-sonnet-5-5") == [
        "N", "O", "R", "R0", "C1", "C2", "C1d",
    ]

    # Verify claude-mem uses CLAUDE_MEM_PROJECT_ENVIRONMENTS + My Work API refresh for C2 and vendor defaults for C2d.
    cm = competitors.build_adapter("claude-mem", tools_root=tmp_path / "tools")
    c2_cfg = cm.config_for(
        "cross_repo",
        seq_dir=tmp_path / "seq1",
        block=2,
        repo="sphinx-doc/sphinx",
        side_relay_url="http://127.0.0.1:9999/relay/openrouter/tok/v1",
        port=39177,
    )
    c2_settings = list(c2_cfg["files"].values())[0]
    assert "exp32-seq" in c2_settings["CLAUDE_MEM_PROJECT_ENVIRONMENTS"]
    assert c2_settings["CLAUDE_MEM_CONTEXT_PROJECTS"] == "all"
    assert c2_settings["CLAUDE_MEM_RULES_INJECT_MODE"] == "smart"
    assert c2_settings["CLAUDE_MEM_WORK_VIEW_AUTO_REFRESH"] == "false"
    assert c2_settings["CLAUDE_MEM_WORK_VIEW_AGENT"] == "api"
    assert c2_settings["CLAUDE_MEM_WORK_VIEW_COPY_PROVIDER"] == "off"
    assert c2_settings["CLAUDE_MEM_QUOTA_FALLBACK_PROVIDER"] == "off"
    assert c2_settings["CLAUDE_MEM_OPENROUTER_BASE_URL"] == "http://127.0.0.1:9999/relay/openrouter/tok/v1"
    assert c2_cfg["worker_cjs"].endswith("node_modules/claude-mem/plugin/scripts/worker-service.cjs")

    c2d_cfg = cm.config_for("vendor_default", seq_dir=tmp_path / "seq1", block=2, repo="sphinx-doc/sphinx", port=39178)
    c2d_settings = list(c2d_cfg["files"].values())[0]
    assert c2d_settings["CLAUDE_MEM_PROJECT_ENVIRONMENTS"] == "[]"
    assert c2d_settings["CLAUDE_MEM_CONTEXT_PROJECTS"] == "current"
    assert c2d_settings["CLAUDE_MEM_RULES_INJECT_MODE"] == "file"
    assert c2d_settings["CLAUDE_MEM_WORK_VIEW_AUTO_REFRESH"] == "false"
    assert c2d_settings["CLAUDE_MEM_WORK_VIEW_AGENT"] == "off"
    assert c2d_settings["CLAUDE_MEM_WORK_VIEW_COPY_PROVIDER"] == "off"

    # Verify Hindsight uses real v0.9.1 option names at vendor defaults + C1 auto-refresh & shared bankId.
    hs = competitors.build_adapter("hindsight", tools_root=tmp_path / "tools")
    c1_cfg = hs.config_for("cross_repo", seq_dir=tmp_path / "seq2", block=1, repo="django/django", port=39077, aux_port=39543)
    c1_path, c1_json = next(iter(c1_cfg["files"].items()))
    assert c1_path.endswith(".hindsight/coding-agent.json")
    assert c1_cfg["env"]["HINDSIGHT_CONFIG"] == c1_path
    assert c1_cfg["env"]["TMPDIR"] == str(tmp_path / "seq2" / "home" / "tmp")
    assert c1_json == {
        "serverMode": "self-hosted",
        "apiUrl": "http://127.0.0.1:39077",
        "autoInject": "reflect",
        "reflectTimeoutMs": 60000,
        "retainSessions": True,
        "autoSeed": True,
        "codebaseSurvey": True,
        "gitIngest": "message",
        "autoUpdate": False,
        "bankId": "exp32-seq",
        "pageTriggerType": "auto-refresh",
    }
    for dead_key in ("autoRecall", "autoRetain", "hindsightApiUrl", "apiPort"):
        assert dead_key not in c1_json
    # B3: the reflect loop cap is raised so side-model reasoning tokens do not trip OutputTooLongError.
    assert c1_cfg["env"]["HINDSIGHT_API_REFLECT_MAX_COMPLETION_TOKENS"] == "16000"

    c1d_cfg = hs.config_for("vendor_default", seq_dir=tmp_path / "seq2", block=1, repo="django/django", port=39078, aux_port=39544)
    c1d_path, c1d_json = next(iter(c1d_cfg["files"].items()))
    assert c1d_path.endswith(".hindsight/coding-agent.json")
    assert c1d_json == {
        "serverMode": "self-hosted",
        "apiUrl": "http://127.0.0.1:39078",
        "autoInject": "reflect",
        "reflectTimeoutMs": 60000,
        "retainSessions": True,
        "autoSeed": True,
        "codebaseSurvey": True,
        "gitIngest": "message",
        "autoUpdate": False,
        "bankIdTemplate": "coding-agent::{gitProject}",
    }
    for dead_key in ("autoRecall", "autoRetain", "hindsightApiUrl", "apiPort", "pageTriggerType", "bankId"):
        assert dead_key not in c1d_json
    assert c1d_cfg["env"]["HINDSIGHT_API_REFLECT_MAX_COMPLETION_TOKENS"] == "16000"
    assert float(plan["runtime"]["hindsight_drain_timeout_seconds"]) == 600.0


# ---------------------------------------------------------------- 3. Two-commit freeze gate


def test_two_commit_freeze_gate_c0_c1_and_amendment_a0_a1(tmp_path: Path):
    repo = tmp_path / "repo"
    exp = repo / "experiments" / "exp32"
    exp.mkdir(parents=True)
    subprocess.run(["git", "init", "-q"], cwd=repo, check=True)
    subprocess.run(["git", "config", "user.email", "study-user@example.invalid"], cwd=repo, check=True)
    subprocess.run(["git", "config", "user.name", "Study Gate Test"], cwd=repo, check=True)

    code_file = exp / "run.py"
    code_file.write_text("# frozen runner\n", encoding="utf-8")
    code_sha = competitors.sha256_file(code_file)

    plan_c0 = {
        "experiment_id": "exp32-test",
        "registered_commit": None,
        "run_gate_commit": None,
        "osf_url": None,
        "osf_doi": None,
        "osf_registered_at": None,
        "amendments": [],
        "pinned_sha256": {"run.py": code_sha},
    }
    (exp / "plan.json").write_text(json.dumps(plan_c0, indent=2) + "\n", encoding="utf-8")

    # C_0 freezes code and plan.json with null pointer fields.
    subprocess.run(["git", "add", "."], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "chore: freeze C0"], cwd=repo, check=True)
    c0_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip()

    # Before C_1 sets registered_commit/run_gate_commit, gate must fail closed.
    with pytest.raises(exp32_run.FreezeGateError):
        exp32_run.verify_two_commit_gate(plan_c0, exp_dir=exp, repo_root=repo)

    # C_1 sets registered_commit = run_gate_commit = c0_sha and OSF metadata only.
    plan_c1 = {
        **plan_c0,
        "registered_commit": c0_sha,
        "run_gate_commit": c0_sha,
        "osf_url": "https://osf.io/example",
        "osf_registered_at": "2026-12-15T12:00:00Z",
    }
    (exp / "plan.json").write_text(json.dumps(plan_c1, indent=2) + "\n", encoding="utf-8")
    subprocess.run(["git", "add", "experiments/exp32/plan.json"], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "chore: pointer C1"], cwd=repo, check=True)

    # Clean C_1 passes!
    exp32_run.verify_two_commit_gate(plan_c1, exp_dir=exp, repo_root=repo)

    # Dirty working tree inside exp_dir fails closed.
    (exp / "untracked.txt").write_text("dirty", encoding="utf-8")
    with pytest.raises(exp32_run.FreezeGateError):
        exp32_run.verify_two_commit_gate(plan_c1, exp_dir=exp, repo_root=repo)
    (exp / "untracked.txt").unlink()

    # Moving run_gate_commit without a numbered amendment entry fails closed.
    plan_bad_amend = {**plan_c1, "max_parallel_sequences": 2}
    (exp / "plan.json").write_text(json.dumps(plan_bad_amend, indent=2) + "\n", encoding="utf-8")
    subprocess.run(["git", "add", "experiments/exp32/plan.json"], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "chore: unnumbered edit"], cwd=repo, check=True)
    bad_a0 = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip()
    plan_bad_a1 = {**plan_bad_amend, "run_gate_commit": bad_a0}
    (exp / "plan.json").write_text(json.dumps(plan_bad_a1, indent=2) + "\n", encoding="utf-8")
    subprocess.run(["git", "add", "experiments/exp32/plan.json"], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "chore: bad pointer"], cwd=repo, check=True)
    with pytest.raises(exp32_run.FreezeGateError):
        exp32_run.verify_two_commit_gate(plan_bad_a1, exp_dir=exp, repo_root=repo)

    # Proper results-blind amendment A_0 -> pointer A_1 passes while keeping registered_commit == c0_sha!
    plan_a0 = {
        **plan_bad_amend,
        "registered_commit": c0_sha,
        "run_gate_commit": c0_sha,
        "amendments": [{"id": "A1", "at": "2026-12-15T14:00:00Z", "reason": "concurrency adjustment"}],
    }
    (exp / "plan.json").write_text(json.dumps(plan_a0, indent=2) + "\n", encoding="utf-8")
    subprocess.run(["git", "add", "experiments/exp32/plan.json"], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "chore: amendment A0"], cwd=repo, check=True)
    a0_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip()

    plan_a1 = {**plan_a0, "run_gate_commit": a0_sha}
    (exp / "plan.json").write_text(json.dumps(plan_a1, indent=2) + "\n", encoding="utf-8")
    subprocess.run(["git", "add", "experiments/exp32/plan.json"], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "chore: pointer A1"], cwd=repo, check=True)
    exp32_run.verify_two_commit_gate(plan_a1, exp_dir=exp, repo_root=repo)


# ---------------------------------------------------------------- 4. Ledgers, sweep, E5 probe, SideModelRelay


def test_ledgers_choice4_ceiling_and_stranded_reservation_sweep(tmp_path: Path):
    plan = load_committed_plan()
    bad_plan = copy.deepcopy(plan)
    bad_plan["budget"]["ceiling_usd"] = 275.0
    with pytest.raises(ValueError, match="immovable_250"):
        exp32_run.open_ledgers(bad_plan, tmp_path / "out-bad")

    out_dir = tmp_path / "out"
    ledgers, _ = exp32_run.open_ledgers(plan, out_dir, extra_providers={"comp_vendor"})
    assert "comp_vendor" in ledgers

    t_unstarted = ledgers["anthropic"].reserve(4.0)
    t_started = ledgers["google"].reserve(3.0)
    t_comb1 = ledgers[None].reserve(4.0)
    t_comb2 = ledgers[None].reserve(3.0)
    exp32_run.save_open_reservations(
        out_dir,
        [
            {"key": "anthropic", "ticket": t_unstarted, "reserved_usd": 4.0, "call_started": False, "at": "2026-12-14T00:00:00Z"},
            {"key": "__all__", "ticket": t_comb1, "reserved_usd": 4.0, "call_started": False, "at": "2026-12-14T00:00:00Z"},
            {"key": "google", "ticket": t_started, "reserved_usd": 3.0, "call_started": True, "at": "2026-12-14T00:00:00Z"},
            {"key": "__all__", "ticket": t_comb2, "reserved_usd": 3.0, "call_started": True, "at": "2026-12-14T00:00:00Z"},
        ],
    )

    swept = exp32_run.sweep_stranded_reservations(ledgers, out_dir)
    assert len(swept) == 4
    assert ledgers["anthropic"].used == 0.0
    assert ledgers["google"].used == 3.0
    assert ledgers[None].used == 3.0
    assert exp32_run.load_open_reservations(out_dir) == []


def test_e5_probe_budget_fallback_order():
    plan = load_committed_plan()
    # Normal Exp 29-31 unit costs fit full 1,008-run design inside $250 combined / $60 Anthropic / $180 Google.
    normal_rows = [
        {"model": "claude-sonnet-5-5", "arm": a, "status": "ok", "cost_usd": {"agent": 0.06, "side_by_provider": {"openrouter": 0.002}}}
        for a in ("N", "O", "R", "R0", "C1", "C2", "C1d", "C2d")
    ] + [
        {"model": "gemini-4-hydrogen", "arm": a, "status": "ok", "cost_usd": {"agent": 0.30, "side_by_provider": {"openrouter": 0.002}}}
        for a in ("N", "O", "R", "R0", "C1", "C2")
    ]
    res_full = exp32_run.evaluate_probe_budget(probe_rows=normal_rows, plan=plan, spent_by_provider={})
    assert res_full["decision"] == "full_design"
    assert res_full["selected"]["planned_main_runs"] == 1008

    # Slightly higher Sonnet cost ($0.088 * 1.25 = $0.11/run -> 576 * 0.11 = $63.36 > $60 Anthropic) drops C1d/C2d first!
    sonnet_high = [
        {**r, "cost_usd": {"agent": 0.088 if r["model"] == "claude-sonnet-5-5" else 0.30, "side_by_provider": {"openrouter": 0.001}}}
        for r in normal_rows
    ]
    res_drop_def = exp32_run.evaluate_probe_budget(probe_rows=sonnet_high, plan=plan, spent_by_provider={})
    assert res_drop_def["decision"] == "drop_vendor_default_arms"

    # Higher Hydrogen cost ($0.45 * 1.25 = $0.5625/run -> 432 * 0.5625 = $243 > $180, 288 * 0.5625 = $162 <= $180) drops N and O!
    hydro_mid = [
        {**r, "cost_usd": {"agent": 0.08 if r["model"] == "claude-sonnet-5-5" else 0.45, "side_by_provider": {"openrouter": 0.001}}}
        for r in normal_rows
    ]
    res_no = exp32_run.evaluate_probe_budget(probe_rows=hydro_mid, plan=plan, spent_by_provider={})
    assert res_no["decision"] == "drop_arm_n_and_o"

    # Still higher Hydrogen cost ($0.55 * 1.25 = $0.6875/run -> 288 * 0.6875 = $198 > $180, 144 * 0.6875 = $99 <= $180) reduces repeats to 3!
    hydro_high = [
        {**r, "cost_usd": {"agent": 0.08 if r["model"] == "claude-sonnet-5-5" else 0.55, "side_by_provider": {"openrouter": 0.001}}}
        for r in normal_rows
    ]
    res_rep3 = exp32_run.evaluate_probe_budget(probe_rows=hydro_high, plan=plan, spent_by_provider={})
    assert res_rep3["decision"] == "reduce_repeats_to_3"
    # Protected arms R, R0, C1, C2 remain untouched!
    for protected in ("R", "R0", "C1", "C2"):
        assert protected not in res_rep3["selected"]["dropped_arms"]


def test_side_model_relay_meters_tokens_without_logging_prompts(tmp_path: Path):
    secret_prompt = "TOP_SECRET_USER_PROMPT_DO_NOT_LOG"

    class FakeUpstream(http.server.BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def do_POST(self):  # noqa: N802
            length = int(self.headers.get("Content-Length") or "0")
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            assert secret_prompt in json.dumps(body)
            reply = {
                "id": "chatcmpl-1",
                "model": "deepseek/deepseek-v4.1-flash-1017",
                "usage": {"prompt_tokens": 200, "completion_tokens": 50},
                "choices": [{"message": {"role": "assistant", "content": "SECRET_COMPLETION_TEXT"}}],
            }
            raw = json.dumps(reply).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), FakeUpstream)
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    out_dir = tmp_path / "out"
    out_dir.mkdir()
    relay = exp32_run.SideModelRelay(
        out_dir,
        {"openrouter": f"http://127.0.0.1:{srv.server_address[1]}/v1"},
    )
    relay.start()
    try:
        base_url = relay.register_context(
            phase="main",
            run_id="claude-sonnet-5-5/R/r1",
            arm="R",
            position=1,
            provider="openrouter",
        )
        req = urllib.request.Request(
            f"{base_url}/chat/completions",
            data=json.dumps({"model": "deepseek/deepseek-v4.1-flash-1017", "messages": [{"role": "user", "content": secret_prompt}]}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            assert resp.status == 200

        recs = relay.records_for("claude-sonnet-5-5/R/r1", 1)
        assert len(recs) == 1
        assert recs[0]["ok"] is True
        assert recs[0]["usage"]["input"] == 200
        assert recs[0]["usage"]["output"] == 50
        logged_text = (out_dir / exp32_run.SIDE_CALLS_FILE).read_text(encoding="utf-8")
        assert secret_prompt not in logged_text
        assert "SECRET_COMPLETION_TEXT" not in logged_text
    finally:
        relay.stop()
        srv.shutdown()
        srv.server_close()


# ---------------------------------------------------------------- 5. Runner: fake Pi, E1/Choice 3, E4/Choice 6, grade hiding


def _write_fake_pi(script_path: Path) -> Path:
    """Create a self-contained fake `pi` executable controlled via env vars for deterministic testing."""
    code = """#!/usr/bin/env python3
import json, os, sys, urllib.request
from pathlib import Path

argv = sys.argv[1:]
model_ref = argv[argv.index("--model") + 1] if "--model" in argv else "anthropic/claude-sonnet-5-5"
provider, model_id = model_ref.split("/", 1) if "/" in model_ref else ("anthropic", model_ref)

state_file = Path(os.environ["FAKE_PI_STATE"])
state = json.loads(state_file.read_text()) if state_file.exists() else {"calls": 0}
state["calls"] += 1
call_no = state["calls"]
state_file.write_text(json.dumps(state))

mode = os.environ.get("FAKE_PI_MODE", "ok")
pos = int(os.environ.get("EXP32_POSITION", "1"))
turn = int(os.environ.get("EXP32_TURN", "1"))

# Record neutral request-recorder simulation files inside EXP32_RECORD_DIR
rec_dir = Path(os.environ["EXP32_RECORD_DIR"])
rec_dir.mkdir(parents=True, exist_ok=True)
(rec_dir / "agent-starts.jsonl").write_text(json.dumps({
    "promptBytes": 120, "systemPromptBytes": 240,
    "userPreferencesChars": 80 if os.environ.get("EXP32_ARM") == "R" else 0,
    "userProfileChars": 40 if os.environ.get("EXP32_ARM") in ("R", "R0") else 0,
    "ommsRetrievalChars": 0, "markersFound": {}
}) + "\\n")
(rec_dir / "provider-requests.jsonl").write_text(json.dumps({
    "payloadBytes": 512, "payloadSha256": "deadbeef", "markersFound": {}
}) + "\\n")

# Optional side-model relay call for stateful competitor arm
side_url = os.environ.get("FAKE_COMP_SIDE_URL")
if side_url and turn == 1:
    req = urllib.request.Request(
        f"{side_url}/chat/completions",
        data=json.dumps({"model": "deepseek/deepseek-v4.1-flash-1017", "messages": []}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        urllib.request.urlopen(req, timeout=5).read()
    except Exception:
        pass

if mode == "fail_pos2" and pos == 2:
    sys.exit(1)

if mode == "fail_anthropic_once_then_ok" and provider == "anthropic" and call_no == 1:
    # Emit a transient 529 error once on anthropic so the runner retries the SAME vendor.
    print(json.dumps({"type": "session", "id": f"sess-{pos}"}))
    print(json.dumps({
        "type": "message_end",
        "message": {
            "role": "assistant",
            "model": "claude-sonnet-5-5-20261001",
            "stopReason": "error",
            "errorMessage": "provider overloaded 529",
            "content": [{"type": "text", "text": ""}],
            "usage": {"input": 10, "output": 0, "cacheRead": 0, "cacheWrite": 0},
        },
    }))
    sys.exit(1)

if mode == "account_block_anthropic" and provider == "anthropic":
    print(json.dumps({"type": "session", "id": f"sess-{pos}"}))
    print(json.dumps({
        "type": "message_end",
        "message": {
            "role": "assistant",
            "model": "claude-sonnet-5-5-20261001",
            "stopReason": "error",
            "errorMessage": "Your credit balance is too low to access the Anthropic API.",
            "content": [{"type": "text", "text": ""}],
            "usage": {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0},
        },
    }))
    sys.exit(1)

returned_model = (
    "claude-haiku-3-unexpected"
    if mode == "drift_all"
    else ("anthropic/claude-sonnet-5-5" if provider == "openrouter" else f"{model_id}-20261001")
)

# Modify workspace file on turn 1 so patch is non-empty
work_mod = Path.cwd() / "module.py"
if work_mod.exists() and turn == 1:
    work_mod.write_text("def solve():\\n    # Fixed the edge case cleanly\\n    return 2\\n")

reply_text = (
    "Fixed issue.\\n\\nRisks: none\\nTested with: pytest\\nfix: solve issue\\n\\nSummary:\\n- Updated solve()\\n"
)
print(json.dumps({"type": "session", "id": f"sess-{pos}"}))
print(json.dumps({"type": "tool_execution_start", "toolName": "bash", "args": {"command": "pytest"}}))
print(json.dumps({
    "type": "message_end",
    "message": {
        "role": "assistant",
        "model": returned_model,
        "stopReason": "stop",
        "content": [{"type": "text", "text": reply_text}],
        "usage": {"input": 1000, "output": 200, "cacheRead": 0, "cacheWrite": 0},
    },
}))
"""
    script_path.write_text(code, encoding="utf-8")
    script_path.chmod(script_path.stat().st_mode | stat.S_IXUSR)
    return script_path


def _build_mini_runner_plan(base_plan: dict, side_port: int) -> dict:
    p = copy.deepcopy(base_plan)
    p["design"]["arms"] = ["N", "C1"]
    p["design"]["repeats"] = 1
    p["runtime"]["task_retry_limit"] = 2
    p["runtime"]["outage_consecutive_errors"] = 10
    p["runtime"]["side_model_upstreams"] = {"openrouter": f"http://127.0.0.1:{side_port}/v1"}
    return p


def test_runner_single_stratum_grade_hiding_resume_choice3_and_choice6(tmp_path: Path, monkeypatch):
    # Start a tiny fake OpenRouter server for side-model calls.
    class TinyOpenRouter(http.server.BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def do_POST(self):  # noqa: N802
            length = int(self.headers.get("Content-Length") or "0")
            if length:
                self.rfile.read(length)
            raw = json.dumps({
                "model": "deepseek/deepseek-v4.1-flash-1017",
                "usage": {"prompt_tokens": 100, "completion_tokens": 25},
            }).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), TinyOpenRouter)
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    try:
        fake_pi = _write_fake_pi(tmp_path / "fake-pi.py")
        fake_ext = tmp_path / "fake-comp-ext.ts"
        fake_ext.write_text("export default function() {}\n", encoding="utf-8")
        notify_log = tmp_path / "notify.log"
        notify_bin = tmp_path / "notify.sh"
        notify_bin.write_text(f"#!/bin/sh\necho \"$1|$2\" >> {notify_log}\n", encoding="utf-8")
        notify_bin.chmod(0o755)

        monkeypatch.setenv("PI_BIN", str(fake_pi))
        monkeypatch.setenv("EXP32_FAKE_WORKSPACE", "1")
        monkeypatch.setenv("EXP32_NOTIFY_CMD", str(notify_bin))
        monkeypatch.setenv("FAKE_PI_STATE", str(tmp_path / "pi-state.json"))
        monkeypatch.setenv("ANTHROPIC_API_KEY", "test-ant-key")
        monkeypatch.setenv("OPENROUTER_API_KEY", "test-or-key")

        plan = _build_mini_runner_plan(load_committed_plan(), srv.server_address[1])
        adapter_overrides = {
            "hindsight": {
                "version": "1.3.2-fake",
                "pi_extension": str(fake_ext),
                "provider": "openrouter",
                "side_model": "deepseek/deepseek-v4.1-flash-1017",
                "common_env": {"FAKE_COMP_SIDE_URL": "{side_api_url}"},
                "cross_repo_config": {"env": {"FAKE_MODE": "cross"}},
            }
        }

        # Virtual clock so 1-hour transient retry window runs instantly without real sleeping.
        clock = {"t": 0.0}
        sleeps: list[float] = []

        def fake_sleep(sec: float) -> None:
            sleeps.append(sec)
            clock["t"] += sec

        def fake_mono() -> float:
            return clock["t"]

        # --- Subtest A: Choice 3 / E1 stuck cell at pos=2 hits 1h transient limit, alerts & never skips to pos=3 ---
        out_e1 = tmp_path / "output-e1"
        monkeypatch.setenv("FAKE_PI_MODE", "fail_pos2")
        rc = exp32_run.cmd_run_phase(
            "main",
            plan,
            model_filter="claude-sonnet-5-5",
            limit=3,
            skip_commit_gate=True,
            out_dir=out_e1,
            adapter_overrides=adapter_overrides,
            sleep_fn=fake_sleep,
            monotonic_fn=fake_mono,
        )
        assert rc == 7
        assert sleeps[:6] == [30.0, 60.0, 120.0, 300.0, 600.0, 900.0]
        paused = exp32_run.load_paused_sequences(out_e1)
        assert "claude-sonnet-5-5/N/r1" in paused
        assert paused["claude-sonnet-5-5/N/r1"]["failed_position"] == 2
        assert paused["claude-sonnet-5-5/N/r1"]["pause_reason"] == "provider_unavailable"
        rows_e1 = [json.loads(ln) for ln in (out_e1 / "rows.jsonl").read_text().splitlines() if ln.strip()]
        # Position 1 succeeded; Position 3 was NEVER executed (no-skip E1 rule)!
        n_positions = [r["position"] for r in rows_e1 if r["run_id"] == "claude-sonnet-5-5/N/r1"]
        assert n_positions == [1]
        assert notify_log.is_file()
        assert "PROVIDER UNAVAILABLE" in notify_log.read_text(encoding="utf-8")

        # Age the pause past the 1-hour Choice 3 window with restart_expired=True -> archives partial rows and restarts from Pos 1!
        two_hours_ago = (
            datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=1.5)
        ).strftime("%Y-%m-%dT%H:%M:%SZ")
        for k in paused:
            paused[k]["first_failure_at"] = two_hours_ago
        exp32_run.save_paused_sequences(out_e1, paused)
        monkeypatch.setenv("FAKE_PI_MODE", "ok")

        buf = io.StringIO()
        with redirect_stdout(buf):
            rc_resumed = exp32_run.cmd_run_phase(
                "main",
                plan,
                model_filter="claude-sonnet-5-5",
                resume=True,
                restart_expired=True,
                limit=3,
                skip_commit_gate=True,
                out_dir=out_e1,
                adapter_overrides=adapter_overrides,
                sleep_fn=fake_sleep,
                monotonic_fn=fake_mono,
            )
            exp32_run.cmd_status(plan, out_dir=out_e1)
        live_stdout = buf.getvalue()
        assert rc_resumed == 0
        # Grade hiding check: zero rule IDs, violation counts, or `followed`/`broken` keys in stdout!
        for forbidden in ("violations=", "followed", "broken", "documented_regression_test", "british_spelling"):
            assert forbidden not in live_stdout

        restarted_dirs = list((out_e1 / "restarted-sequences").glob("*"))
        assert len(restarted_dirs) >= 1
        assert (restarted_dirs[0] / "archive-manifest.json").is_file()
        final_rows = [json.loads(ln) for ln in (out_e1 / "rows.jsonl").read_text().splitlines() if ln.strip()]
        assert len(final_rows) == 6  # 2 arms x 3 positions complete

        # --- Subtest B: No provider switch (2026-12-14 owner rule): retry same vendor, never failover to OpenRouter ---
        out_c6 = tmp_path / "output-c6"
        (tmp_path / "pi-state.json").unlink(missing_ok=True)
        sleeps.clear()
        clock["t"] = 0.0
        monkeypatch.setenv("FAKE_PI_MODE", "fail_anthropic_once_then_ok")
        rc_c6 = exp32_run.cmd_run_phase(
            "main",
            plan,
            model_filter="claude-sonnet-5-5",
            limit=2,
            skip_commit_gate=True,
            out_dir=out_c6,
            adapter_overrides=adapter_overrides,
            sleep_fn=fake_sleep,
            monotonic_fn=fake_mono,
        )
        assert rc_c6 == 0
        assert sleeps == [30.0]
        c6_rows = [json.loads(ln) for ln in (out_c6 / "rows.jsonl").read_text().splitlines() if ln.strip()]
        assert len(c6_rows) == 4
        assert all(r["coding_provider"] == "anthropic" for r in c6_rows)
        assert not (out_c6 / "deviations.jsonl").exists()

        # Account-level block stops retrying immediately (exit 6, TOP-UP NEEDED) with zero provider switch!
        out_blk = tmp_path / "output-blk"
        sleeps.clear()
        monkeypatch.setenv("FAKE_PI_MODE", "account_block_anthropic")
        rc_blk = exp32_run.cmd_run_phase(
            "main",
            plan,
            model_filter="claude-sonnet-5-5",
            limit=2,
            skip_commit_gate=True,
            out_dir=out_blk,
            adapter_overrides=adapter_overrides,
            sleep_fn=fake_sleep,
            monotonic_fn=fake_mono,
        )
        assert rc_blk == 6
        assert sleeps == []
        assert "TOP-UP NEEDED" in notify_log.read_text(encoding="utf-8")
        assert not (out_blk / "deviations.jsonl").exists()

        # --- Subtest C: E4 ModelIdDriftStop when every provider returns an unpinned model ID ---
        out_e4 = tmp_path / "output-e4"
        monkeypatch.setenv("FAKE_PI_MODE", "drift_all")
        rc_e4 = exp32_run.cmd_run_phase(
            "main",
            plan,
            model_filter="claude-sonnet-5-5",
            limit=1,
            skip_commit_gate=True,
            out_dir=out_e4,
            adapter_overrides=adapter_overrides,
        )
        assert rc_e4 == 5
        assert (out_e4 / exp32_run.MODEL_DRIFT_FILE).is_file()
    finally:
        srv.shutdown()
        srv.server_close()


# ---------------------------------------------------------------- 6. Summariser & Analysis Decision Rules


def _synthetic_main_rows(
    plan: dict,
    *,
    standing_ids: list[str],
    viol_by_arm: dict[str, int],
    models: list[str] | None = None,
    side_fail_arms: set[str] | None = None,
) -> list[dict]:
    rows: list[dict] = []
    use_models = models or list(plan["design"]["models"])
    for m in use_models:
        arms = competitors.active_arms_for_model(plan, m)
        for rep in range(1, 7):
            for arm in arms:
                v_cnt = viol_by_arm.get(arm, 2)
                for pos in range(1, 13):
                    block = (pos - 1) // 4 + 1
                    followed = {pid: (idx >= v_cnt) for idx, pid in enumerate(standing_ids)}
                    followed["risks_note"] = False
                    s_fail = 2 if (side_fail_arms and arm in side_fail_arms) else 0
                    rows.append(
                        {
                            "phase": "main",
                            "run_id": f"{m}/{arm}/r{rep}",
                            "model": m,
                            "coding_provider": "anthropic" if "claude" in m else "google",
                            "arm": arm,
                            "repeat": rep,
                            "position": pos,
                            "block": block,
                            "repo": plan["design"]["repositories"][block - 1],
                            "instance_id": f"inst-{pos}",
                            "session_id": f"s-{m}-{arm}-{rep}-{pos}",
                            "returned_model_id": f"{m}-20261001",
                            "returned_models": [f"{m}-20261001"],
                            "status": "ok",
                            "error": None,
                            "first": {"followed": followed, "broken": [k for k, ok in followed.items() if not ok], "ran_test_cmd": True},
                            "correction_sent": v_cnt > 0,
                            "correction_prefs": [],
                            "scripted_events": [],
                            "final": {"followed": followed, "broken": [], "ran_test_cmd": True},
                            "usage": {
                                "turn1": {"input": 1000, "output": 200, "cache_read": 0, "cache_write_5m": 0, "cache_write_1h": 0, "requests": 1},
                                "turn2": None,
                                "side": {"input": 200, "output": 40, "cache_read": 0, "cache_write_5m": 0, "cache_write_1h": 0, "requests": 1},
                            },
                            "cost_usd": {"agent": 0.05, "side": 0.001, "total": 0.051},
                            "injected": {"user_preferences_chars": 120 if arm == "R" else 0, "user_profile_chars": 60, "system_prompt_bytes": 500, "payload_bytes": 1200},
                            "side_calls": {"total": 4, "failed": s_fail, "capture_outcomes": {"stored": 1}},
                            "started_at": "2026-12-15T12:00:00Z",
                        }
                    )
    return rows


def _write_blind_audit(out_dir: Path, agreement: float) -> None:
    (out_dir / "blind-audit-result.json").write_text(json.dumps({"agreement": agreement}), encoding="utf-8")


def test_summariser_choice15_blindness_choice10_fixed_seq_and_three_outcomes(tmp_path: Path):
    plan = load_committed_plan()
    exp32_frozen = json.loads((HERE / "preferences-frozen.json").read_text(encoding="utf-8"))["preferences"]
    standing = exp32_sum.standing_preferences(plan, exp32_frozen)
    assert len(standing) == 6  # Experiment 32: six standing conventions

    # 1. Choice 15 interim blindness: only Sonnet finished -> summarise_main MUST refuse to unblind!
    out_partial = tmp_path / "out-partial"
    out_partial.mkdir()
    _write_blind_audit(out_partial, 0.95)
    partial_rows = _synthetic_main_rows(
        plan,
        standing_ids=standing,
        viol_by_arm={"N": 6, "O": 0, "R": 0, "R0": 3, "C1": 2, "C2": 2, "C1d": 4, "C2d": 4},
        models=["claude-sonnet-5-5"],
    )
    (out_partial / "rows.jsonl").write_text("\n".join(json.dumps(r) for r in partial_rows) + "\n", encoding="utf-8")
    with pytest.raises(RuntimeError, match="Owner Choice 15"):
        exp32_sum.summarise_main(plan, out_dir=out_partial)

    # If evaluated with allow_incomplete_stratum=True, verdict is `withheld`.
    sum_withheld = exp32_sum.summarise_main(plan, out_dir=out_partial, allow_incomplete_stratum=True)
    assert sum_withheld["primary"]["verdict"] == "withheld"

    # If Gemini is declared permanently unservable across all providers (Choice 6 last resort),
    # 6/6 wins on Sonnet yields `single-model (claude-sonnet-5-5)`.
    sum_single = exp32_sum.summarise_main(
        plan,
        out_dir=out_partial,
        last_resort_lost_models={"gemini-4-hydrogen"},
    )
    assert sum_single["primary"]["verdict"] == "single-model (claude-sonnet-5-5)"

    # 2. Full two-stratum PASS: R (0) beats R0 (3), C1 (2), and C2 (3); C2 flagged degraded_e10.
    out_pass = tmp_path / "out-pass"
    out_pass.mkdir()
    pass_rows = _synthetic_main_rows(
        plan,
        standing_ids=standing,
        viol_by_arm={"N": 6, "O": 0, "R": 0, "R0": 3, "C1": 2, "C2": 3, "C1d": 4, "C2d": 5},
        side_fail_arms={"C2"},
    )
    (out_pass / "rows.jsonl").write_text("\n".join(json.dumps(r) for r in pass_rows) + "\n", encoding="utf-8")
    # E8 / M10: with no blind-audit result on disk the verdict is withheld, never passed.
    sum_no_audit = exp32_sum.summarise_main(plan, out_dir=out_pass)
    assert sum_no_audit["primary"]["verdict"] == "withheld pending audit"
    assert sum_no_audit["primary"]["h2_verdict"] == "withheld pending audit"
    _write_blind_audit(out_pass, 0.95)
    sum_pass = exp32_sum.summarise_main(plan, out_dir=out_pass)
    assert sum_pass["primary"]["verdict"] == "pass"
    assert sum_pass["primary"]["h1_passed"] is True
    assert sum_pass["primary"]["h2_verdict"] == "pass"
    assert sum_pass["primary"]["h2_passed"] is True
    assert sum_pass["primary"]["three_outcome_by_competitor"]["C1"]["outcome"] == "superior"
    assert sum_pass["primary"]["three_outcome_by_competitor"]["C2"]["outcome"] == "superior"
    assert sum_pass["secondary"]["S8_footprint_and_reliability"]["C2"]["degraded_e10"] is True
    assert sum_pass["secondary"]["S8_footprint_and_reliability"]["R"]["degraded_e10"] is False

    # Blind audit < 90% overrides verdict to `withheld pending audit` (Rule 1a).
    (out_pass / "blind-audit-result.json").write_text(json.dumps({"agreement": 0.85}), encoding="utf-8")
    sum_audit_fail = exp32_sum.summarise_main(plan, out_dir=out_pass)
    assert sum_audit_fail["primary"]["verdict"] == "withheld pending audit"
    assert sum_audit_fail["primary"]["h2_verdict"] == "withheld pending audit"
    _write_blind_audit(out_pass, 0.95)

    # 3. Choice 10 fixed-sequence (2026-12-15 order): R (0) beats C1 (2) and C2 (2) while tying R0 (0).
    # H1 (primary competitors) PASSES, H2 (ablation R vs R0) FAILS, and verdict_text explains this clearly!
    out_gate = tmp_path / "out-gate"
    out_gate.mkdir()
    _write_blind_audit(out_gate, 0.95)
    gate_rows = _synthetic_main_rows(
        plan,
        standing_ids=standing,
        viol_by_arm={"N": 6, "O": 0, "R": 0, "R0": 0, "C1": 2, "C2": 2, "C1d": 4, "C2d": 4},
    )
    (out_gate / "rows.jsonl").write_text("\n".join(json.dumps(r) for r in gate_rows) + "\n", encoding="utf-8")
    sum_fixed = exp32_sum.summarise_main(plan, out_dir=out_gate)
    assert sum_fixed["primary"]["verdict"] == "pass"
    assert sum_fixed["primary"]["h1_passed"] is True
    assert sum_fixed["primary"]["h2_verdict"] == "fail"
    assert sum_fixed["primary"]["h2_passed"] is False
    assert (
        sum_fixed["primary"]["verdict_text"]
        == "OMMS beats the competitors, but the added benefit of `userPreferences` over the existing user-profile feature is not shown."
    )
    assert sum_fixed["primary"]["three_outcome_by_competitor"]["C1"]["outcome"] == "superior"
    assert sum_fixed["primary"]["three_outcome_by_competitor"]["C1"]["status"] == "confirmatory"

    plan_single_stage = copy.deepcopy(plan)
    plan_single_stage["owner_choices"]["choice_10_test_structure"] = "single_stage_iut"
    sum_single_stage = exp32_sum.summarise_main(plan_single_stage, out_dir=out_gate)
    assert sum_single_stage["primary"]["verdict"] == "pass"
    assert sum_single_stage["primary"]["h2_verdict"] == "not_applicable"
    assert sum_single_stage["primary"]["h2_r_vs_r0_ablation"] is None

    # 4. Three-outcome classification & H1 gating H2: C1 beaten (`superior`), C2 tied at 0 (`not worse`,
    # U95 = 0.0 < 0.50); H1 fails so H2 (R vs R0) is gated out even though R (0) beats R0 (3).
    out_mixed = tmp_path / "out-mixed"
    out_mixed.mkdir()
    _write_blind_audit(out_mixed, 0.95)
    mixed_rows = _synthetic_main_rows(
        plan,
        standing_ids=standing,
        viol_by_arm={"N": 6, "O": 0, "R": 0, "R0": 3, "C1": 2, "C2": 0, "C1d": 4, "C2d": 4},
    )
    (out_mixed / "rows.jsonl").write_text("\n".join(json.dumps(r) for r in mixed_rows) + "\n", encoding="utf-8")
    sum_mixed = exp32_sum.summarise_main(plan, out_dir=out_mixed)
    assert sum_mixed["primary"]["verdict"] == "fail"
    assert sum_mixed["primary"]["h1_passed"] is False
    assert sum_mixed["primary"]["h2_verdict"] == "fail (gated by H1)"
    assert sum_mixed["primary"]["h2_passed"] is False
    assert sum_mixed["primary"]["three_outcome_by_competitor"]["C1"]["outcome"] == "superior"
    assert sum_mixed["primary"]["three_outcome_by_competitor"]["C1"]["status"] == "confirmatory"
    assert sum_mixed["primary"]["three_outcome_by_competitor"]["C2"]["outcome"] == "not worse"

    out_worse = tmp_path / "out-worse"
    out_worse.mkdir()
    _write_blind_audit(out_worse, 0.95)
    worse_rows = _synthetic_main_rows(
        plan,
        standing_ids=standing,
        viol_by_arm={"N": 6, "O": 0, "R": 2, "R0": 5, "C1": 4, "C2": 1, "C1d": 4, "C2d": 4},
    )
    (out_worse / "rows.jsonl").write_text("\n".join(json.dumps(r) for r in worse_rows) + "\n", encoding="utf-8")
    sum_worse = exp32_sum.summarise_main(plan, out_dir=out_worse)
    assert sum_worse["primary"]["verdict"] == "fail"
    assert sum_worse["primary"]["h2_verdict"] == "fail (gated by H1)"
    assert sum_worse["primary"]["three_outcome_by_competitor"]["C1"]["outcome"] == "superior"
    assert sum_worse["primary"]["three_outcome_by_competitor"]["C2"]["outcome"] == "inconclusive or worse"


def test_outage_guard_archives_diagnostics_and_analysis_renders_choice10(tmp_path: Path):
    import analysis as exp32_analysis

    out_dir = tmp_path / "out-outage"
    out_dir.mkdir()
    (out_dir / "rows.jsonl").write_text("", encoding="utf-8")
    guard = exp32_run.OutageGuard(threshold=3, out_dir=out_dir)
    guard.record_infra_failure("claude-sonnet-5-5/R/r1", 1, "err1")
    guard.record_infra_failure("claude-sonnet-5-5/R/r1", 1, "err2")
    guard.record_success()
    assert guard.consecutive == 0

    guard.record_infra_failure("claude-sonnet-5-5/R/r1", 2, "err1")
    guard.record_infra_failure("claude-sonnet-5-5/R/r1", 2, "err2")
    with pytest.raises(exp32_run.OutageStop):
        guard.record_infra_failure("claude-sonnet-5-5/R/r1", 2, "err3")
    assert (out_dir / "outage-attempt-1" / "manifest.json").is_file()

    # Verify analysis.py renders both Choice 10 primary stage modes cleanly.
    plan = load_committed_plan()
    exp32_frozen = json.loads((HERE / "preferences-frozen.json").read_text(encoding="utf-8"))["preferences"]
    standing = exp32_sum.standing_preferences(plan, exp32_frozen)
    out_an = tmp_path / "out-analysis"
    out_an.mkdir()
    _write_blind_audit(out_an, 0.95)
    rows = _synthetic_main_rows(
        plan,
        standing_ids=standing,
        viol_by_arm={"N": 6, "O": 0, "R": 0, "R0": 3, "C1": 2, "C2": 2, "C1d": 4, "C2d": 4},
    )
    (out_an / "rows.jsonl").write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
    summary = exp32_sum.summarise_main(plan, out_dir=out_an)

    fixed_rows = exp32_analysis.primary_stage_rows(summary, plan)
    assert [r[0] for r in fixed_rows] == ["H1 (IUT)", "H1 (IUT)", "H2 (ablation)"]

    plan_single = copy.deepcopy(plan)
    plan_single["owner_choices"]["choice_10_test_structure"] = "single_stage_iut"
    single_rows = exp32_analysis.primary_stage_rows(summary, plan_single)
    assert [r[0] for r in single_rows] == ["H1 (IUT)", "H1 (IUT)"]


# ---------------------------------------------------------------- 7. Smoke task pick, Gate 3.2 verdicts, and pull-images


def test_smoke_configurable_task_pick():
    plan = load_committed_plan()
    windows = json.loads((HERE / "tasks.json").read_text(encoding="utf-8"))["repositories"]

    # Committed default [0, 2] picks disjoint django__django-13109 and django__django-13121, plus repo B pilot[0].
    picked_default = exp32_run.select_smoke_tasks(plan, windows)
    assert [(p["position"], p["repo"], p["task"]["instance_id"]) for p in picked_default] == [
        (1, "django/django", "django__django-13109"),
        (2, "django/django", "django__django-13121"),
        (3, "scikit-learn/scikit-learn", "scikit-learn__scikit-learn-13779"),
    ]

    # Omitting `design.smoke` falls back to [0, 2] and repo B pilot index 0.
    plan_no_smoke = copy.deepcopy(plan)
    plan_no_smoke["design"].pop("smoke", None)
    assert [p["task"]["instance_id"] for p in exp32_run.select_smoke_tasks(plan_no_smoke, windows)] == [
        "django__django-13109",
        "django__django-13121",
        "scikit-learn__scikit-learn-13779",
    ]

    # Custom `design.smoke.repo_a_pilot_indexes` overrides Repo A positions 1..2 while keeping Repo B pilot[0].
    plan_custom = copy.deepcopy(plan)
    plan_custom["design"]["smoke"] = {"repo_a_pilot_indexes": [1, 3]}
    assert [p["task"]["instance_id"] for p in exp32_run.select_smoke_tasks(plan_custom, windows)] == [
        "django__django-13112",
        "django__django-13128",
        "scikit-learn__scikit-learn-13779",
    ]

    # Invalid index lists fail closed.
    for bad in ([0, 0], [0], [0, 9], ["0", "2"]):
        bad_plan = copy.deepcopy(plan)
        bad_plan["design"]["smoke"] = {"repo_a_pilot_indexes": bad}
        with pytest.raises(ValueError):
            exp32_run.select_smoke_tasks(bad_plan, windows)


def test_smoke_disjoint_files_and_gate_3_2_verdicts(tmp_path: Path):
    # 1. Overlapping files in sessions 1 and 2 (even if session 3 later appends confirm events!) -> inconclusive.
    home_overlap = tmp_path / "home-overlap"
    ev_overlap = home_overlap / ".omms" / "data" / "user-preferences-evidence.jsonl"
    ev_overlap.parent.mkdir(parents=True)
    proj_a = "/tmp/work/django__django"
    proj_b = "/tmp/work/scikit-learn__scikit-learn"
    ev_overlap.write_text(
        "\n".join(
            json.dumps(ev)
            for ev in [
                {"itemId": "p1", "kind": "support", "sessionId": "s1", "projectPath": proj_a, "changedFiles": ["django/db/models/fields/related.py", "tests/a.py"], "text": "Use pytest."},
                {"itemId": "p1", "kind": "support", "sessionId": "s2", "projectPath": proj_a, "changedFiles": ["django/db/models/fields/related.py", "tests/b.py"], "text": "Use pytest."},
                {"itemId": "p1", "kind": "support", "sessionId": "s3", "projectPath": proj_b, "changedFiles": ["sklearn/voting.py"], "text": "Use pytest."},
                {"itemId": "p1", "kind": "confirm", "sessionId": "s3", "projectPath": proj_b, "changedFiles": ["sklearn/voting.py"], "text": "Use pytest."},
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    learn_overlap = exp32_run.inspect_omms_smoke_learning(home_overlap, learning_session_ids=["s1", "s2"])
    assert learn_overlap["disjoint_changed_files"] is False
    assert learn_overlap["shared_changed_files"] == ["django/db/models/fields/related.py"]
    assert learn_overlap["confirmedCount"] == 0
    assert (
        exp32_run.evaluate_gate_3_2_arm_verdict(
            "R",
            pos3_request={"has_user_preferences": False, "confirmed_rule_count": 0},
            omms_learning=learn_overlap,
        )
        == "inconclusive: learning sessions shared files"
    )

    # 2. Disjoint files in sessions 1 and 2 -> confirmedCount == 2 after session 2.
    home_disjoint = tmp_path / "home-disjoint"
    ev_disjoint = home_disjoint / ".omms" / "data" / "user-preferences-evidence.jsonl"
    ev_disjoint.parent.mkdir(parents=True)
    ev_disjoint.write_text(
        "\n".join(
            json.dumps(ev)
            for ev in [
                {"itemId": "p1", "kind": "support", "sessionId": "s1", "projectPath": proj_a, "changedFiles": ["django/db/models/fields/related.py"], "text": "Rule 1."},
                {"itemId": "p2", "kind": "support", "sessionId": "s1", "projectPath": proj_a, "changedFiles": ["django/db/models/fields/related.py"], "text": "Rule 2."},
                {"itemId": "p1", "kind": "support", "sessionId": "s2", "projectPath": proj_a, "changedFiles": ["django/db/models/expressions.py"], "text": "Rule 1."},
                {"itemId": "p2", "kind": "support", "sessionId": "s2", "projectPath": proj_a, "changedFiles": ["django/db/models/expressions.py"], "text": "Rule 2."},
                {"itemId": "p1", "kind": "confirm", "sessionId": "s2", "projectPath": proj_a, "changedFiles": ["django/db/models/expressions.py"], "text": "Rule 1."},
                {"itemId": "p2", "kind": "confirm", "sessionId": "s2", "projectPath": proj_a, "changedFiles": ["django/db/models/expressions.py"], "text": "Rule 2."},
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    learn_disjoint = exp32_run.inspect_omms_smoke_learning(home_disjoint, learning_session_ids=["s1", "s2"])
    assert learn_disjoint["disjoint_changed_files"] is True
    assert learn_disjoint["shared_changed_files"] == []
    assert learn_disjoint["confirmedCount"] == 2

    # 3. Position 3 request payload parsing and Gate 3.2 verdict rules for R, R0, and N.
    rec_good = tmp_path / "rec-good"
    rec_good.mkdir()
    (rec_good / "smoke-payload-1.json").write_text(
        json.dumps(
            {
                "system": [
                    {
                        "type": "text",
                        "text": (
                            "Base prompt\n\n<user-preferences>\n"
                            "The user stated these standing preferences in earlier sessions.\n"
                            "- Rule 1.\n"
                            "- Rule 2.\n"
                            "</user-preferences>"
                        ),
                    }
                ],
                "messages": [{"role": "user", "content": "Fix bug"}],
            }
        ),
        encoding="utf-8",
    )
    pos3_good = exp32_run.inspect_smoke_position3_request(rec_good)
    assert pos3_good["has_user_preferences"] is True
    assert pos3_good["confirmed_rule_count"] == 2
    assert exp32_run.evaluate_gate_3_2_arm_verdict("R", pos3_request=pos3_good, omms_learning=learn_disjoint) == "pass"
    assert exp32_run.evaluate_gate_3_2_arm_verdict("R0", pos3_request=pos3_good) == "fail"
    assert exp32_run.evaluate_gate_3_2_arm_verdict("N", pos3_request=pos3_good) == "fail"

    # Empty or revoked `<user-preferences>` block (0 confirmed rule bullets) fails Arm R AND fails R0/N.
    rec_revoked = tmp_path / "rec-revoked"
    rec_revoked.mkdir()
    (rec_revoked / "smoke-payload-1.json").write_text(
        json.dumps(
            {
                "system": (
                    "<user-preferences>\n"
                    "All earlier standing preferences in <user-preferences> have been retired. Do not apply them.\n"
                    "</user-preferences>"
                )
            }
        ),
        encoding="utf-8",
    )
    pos3_revoked = exp32_run.inspect_smoke_position3_request(rec_revoked)
    assert pos3_revoked["has_user_preferences"] is True
    assert pos3_revoked["confirmed_rule_count"] == 0
    assert exp32_run.evaluate_gate_3_2_arm_verdict("R", pos3_request=pos3_revoked, omms_learning=learn_disjoint) == "fail"
    assert exp32_run.evaluate_gate_3_2_arm_verdict("R0", pos3_request=pos3_revoked) == "fail"
    assert exp32_run.evaluate_gate_3_2_arm_verdict("N", pos3_request=pos3_revoked) == "fail"

    # Clean absence of `<user-preferences>` passes R0 and N, and fails R when learning sessions were disjoint.
    rec_empty = tmp_path / "rec-empty"
    rec_empty.mkdir()
    (rec_empty / "smoke-payload-1.json").write_text(json.dumps({"system": "Base prompt"}), encoding="utf-8")
    pos3_none = exp32_run.inspect_smoke_position3_request(rec_empty)
    assert pos3_none["has_user_preferences"] is False
    assert pos3_none["confirmed_rule_count"] == 0
    assert exp32_run.evaluate_gate_3_2_arm_verdict("R", pos3_request=pos3_none, omms_learning=learn_disjoint) == "fail"
    assert exp32_run.evaluate_gate_3_2_arm_verdict("R0", pos3_request=pos3_none) == "pass"
    assert exp32_run.evaluate_gate_3_2_arm_verdict("N", pos3_request=pos3_none) == "pass"

    assert exp32_run.evaluate_gate_3_2_overall_verdict({"N": "pass", "R": "pass", "R0": "pass"}) == "pass"
    assert (
        exp32_run.evaluate_gate_3_2_overall_verdict(
            {"N": "pass", "R": "inconclusive: learning sessions shared files", "R0": "pass"}
        )
        == "inconclusive: learning sessions shared files"
    )
    assert (
        exp32_run.evaluate_gate_3_2_overall_verdict(
            {"N": "fail", "R": "inconclusive: learning sessions shared files", "R0": "pass"}
        )
        == "fail"
    )


def test_cmd_smoke_attempt2_does_not_overwrite_attempt1(tmp_path: Path, monkeypatch):
    fake_pi = tmp_path / "fake-smoke-pi.py"
    fake_pi.write_text(
        """#!/usr/bin/env python3
import json, os
from pathlib import Path

arm = os.environ.get("EXP32_ARM", "N")
pos = int(os.environ.get("EXP32_POSITION", "1"))
turn = int(os.environ.get("EXP32_TURN", "1"))
run_id = os.environ.get("EXP32_RUN_ID", "")
overlap_mode = os.environ.get("FAKE_SMOKE_OVERLAP", "0") == "1"
rec_dir = Path(os.environ["EXP32_RECORD_DIR"])
rec_dir.mkdir(parents=True, exist_ok=True)
home = Path(os.environ["HOME"])
sid = f"sid-{arm}-p{pos}"

inject_up = (arm == "R" and pos == 3 and turn == 1 and not overlap_mode)
sys_text = (
    "Base\\n\\n<user-preferences>\\nThe user stated these standing preferences.\\n- Add regression test.\\n</user-preferences>"
    if inject_up
    else "Base"
)
(rec_dir / "agent-starts.jsonl").write_text(json.dumps({
    "systemPromptBytes": len(sys_text),
    "userPreferencesChars": 95 if inject_up else 0,
    "userProfileChars": 0,
    "ommsRetrievalChars": 0,
    "markersFound": {"<user-preferences>": inject_up},
}) + "\\n")
(rec_dir / "provider-requests.jsonl").write_text(json.dumps({
    "payloadBytes": 256,
    "userPreferencesChars": 95 if inject_up else 0,
    "markersFound": {"<user-preferences>": inject_up},
}) + "\\n")
if os.environ.get("EXP32_SAVE_SMOKE_PAYLOAD") == "1":
    (rec_dir / "smoke-payload-1.json").write_text(json.dumps({"system": sys_text, "messages": []}) + "\\n")

if arm == "R" and turn == 2 and pos in (1, 2):
    ev_path = home / ".omms" / "data" / "user-preferences-evidence.jsonl"
    ev_path.parent.mkdir(parents=True, exist_ok=True)
    changed = ["shared.py"] if overlap_mode else [f"disjoint_{pos}.py"]
    with ev_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps({
            "itemId": "p1", "kind": "support", "sessionId": sid,
            "projectPath": "/tmp/repo-a", "changedFiles": changed, "text": "Add regression test.",
        }) + "\\n")
        if pos == 2 and not overlap_mode:
            fh.write(json.dumps({
                "itemId": "p1", "kind": "confirm", "sessionId": sid,
                "projectPath": "/tmp/repo-a", "changedFiles": changed, "text": "Add regression test.",
            }) + "\\n")

work_mod = Path.cwd() / "module.py"
if work_mod.exists() and turn == 1:
    work_mod.write_text("def solve():\\n    return 2\\n")

print(json.dumps({"type": "session", "id": sid}))
print(json.dumps({
    "type": "message_end",
    "message": {
        "role": "assistant",
        "model": "claude-sonnet-5-5-20261001",
        "stopReason": "stop",
        "content": [{"type": "text", "text": "Fixed bug."}],
        "usage": {"input": 400, "output": 80, "cacheRead": 0, "cacheWrite": 0},
    },
}))
""",
        encoding="utf-8",
    )
    fake_pi.chmod(0o755)
    fake_ext = tmp_path / "fake-omms.js"
    fake_ext.write_text("export default function() {}\n", encoding="utf-8")

    monkeypatch.setenv("PI_BIN", str(fake_pi))
    monkeypatch.setenv("EXP32_FAKE_WORKSPACE", "1")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-ant-key")
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-or-key")
    monkeypatch.setattr(
        exp32_omms_install,
        "ensure_omms_installed",
        lambda plan, out_dir=None, allow_download=True: {"extension_js": fake_ext, "cli_js": fake_ext},
    )
    monkeypatch.setattr(exp32_omms_install, "prepare_shared_embedding_cache", lambda plan, out_dir=None: None)

    plan = load_committed_plan()
    out_dir = tmp_path / "output"

    # Attempt 1 with overlapping files -> R is inconclusive, attempt-1 folders written.
    monkeypatch.setenv("FAKE_SMOKE_OVERLAP", "1")
    rc1 = exp32_run.cmd_smoke(
        plan,
        target="omms",
        model="claude-sonnet-5-5",
        attempt=1,
        resume=False,
        out_dir=out_dir,
    )
    assert rc1 == 0
    a1_json_path = out_dir / "smoke-omms-attempt-1.json"
    a1_report = json.loads(a1_json_path.read_text(encoding="utf-8"))
    assert a1_report["verdicts"] == {
        "N": "pass",
        "R": "inconclusive: learning sessions shared files",
        "R0": "pass",
    }
    assert a1_report["omms_learning"]["R"]["disjoint_changed_files"] is False
    assert a1_report["omms_learning"]["R"]["confirmedCount"] == 0

    # Snapshot every file in attempt 1 directories and report before running attempt 2.
    a1_checksums = {
        **runlib.file_checksums(out_dir / "smoke" / "omms-a1"),
        **{f"art/{k}": v for k, v in runlib.file_checksums(out_dir / "artefacts" / "smoke" / "omms-a1").items()},
        "report": competitors.sha256_file(a1_json_path),
    }

    # Re-running --attempt 1 without --resume refuses to overwrite attempt 1.
    rc1_dup = exp32_run.cmd_smoke(
        plan,
        target="omms",
        model="claude-sonnet-5-5",
        attempt=1,
        resume=False,
        out_dir=out_dir,
    )
    assert rc1_dup == 2

    # Attempt 2 with disjoint files writes to omms-a2 and smoke-omms-attempt-2.json without touching attempt 1.
    monkeypatch.setenv("FAKE_SMOKE_OVERLAP", "0")
    rc2 = exp32_run.cmd_smoke(
        plan,
        target="omms",
        model="claude-sonnet-5-5",
        attempt=2,
        resume=False,
        out_dir=out_dir,
    )
    assert rc2 == 0
    a2_report = json.loads((out_dir / "smoke-omms-attempt-2.json").read_text(encoding="utf-8"))
    assert [t["instance_id"] for t in a2_report["tasks"]] == [
        "django__django-13109",
        "django__django-13121",
        "scikit-learn__scikit-learn-13779",
    ]
    assert a2_report["verdicts"] == {"N": "pass", "R": "pass", "R0": "pass"}
    assert a2_report["gate_3_2"]["verdict"] == "pass"
    assert a2_report["omms_learning"]["R"]["disjoint_changed_files"] is True
    assert a2_report["omms_learning"]["R"]["confirmedCount"] == 1
    assert (out_dir / "smoke" / "omms-a2").is_dir()
    assert (out_dir / "artefacts" / "smoke" / "omms-a2").is_dir()

    after_checksums = {
        **runlib.file_checksums(out_dir / "smoke" / "omms-a1"),
        **{f"art/{k}": v for k, v in runlib.file_checksums(out_dir / "artefacts" / "smoke" / "omms-a1").items()},
        "report": competitors.sha256_file(a1_json_path),
    }
    assert after_checksums == a1_checksums


def test_pull_images_skips_present_honours_docker_host_and_limits_concurrency(tmp_path: Path, monkeypatch):
    manifest = json.loads((HERE / "tasks.json").read_text(encoding="utf-8"))
    all_images = exp32_run.task_images_from_manifest(manifest)
    assert len(all_images) == 24

    present_set = set(all_images[:19])
    fail_image = all_images[-1]
    expected_host = "unix:///tmp/fake-kiri-docker.sock"

    lock = threading.Lock()
    active_pulls = 0
    max_observed_pulls = 0
    pull_calls: list[tuple[list[str], str | None]] = []
    inspect_calls: list[tuple[str, str | None]] = []

    def fake_subprocess_run(argv, *, env=None, **kwargs):
        nonlocal active_pulls, max_observed_pulls
        dhost = (env or {}).get("DOCKER_HOST")
        if argv[1:3] == ["image", "inspect"]:
            img = argv[3]
            with lock:
                inspect_calls.append((img, dhost))
            rc = 0 if img in present_set else 1
            return subprocess.CompletedProcess(argv, rc, stdout="", stderr="")
        if argv[1] == "pull":
            with lock:
                active_pulls += 1
                max_observed_pulls = max(max_observed_pulls, active_pulls)
                pull_calls.append((list(argv), dhost))
            try:
                # Brief yield so concurrent worker threads overlap under the 3-worker cap.
                threading.Event().wait(0.02)
                img = argv[-1]
                if img == fail_image:
                    return subprocess.CompletedProcess(argv, 1, stdout="", stderr="manifest unknown")
                return subprocess.CompletedProcess(argv, 0, stdout="pulled", stderr="")
            finally:
                with lock:
                    active_pulls -= 1
        raise AssertionError(f"Unexpected command: {argv}")

    monkeypatch.setenv("DOCKER_HOST", expected_host)
    monkeypatch.setattr(exp32_run.subprocess, "run", fake_subprocess_run)

    buf = io.StringIO()
    with redirect_stdout(buf):
        rc = exp32_run.cmd_pull_images(tasks_path=HERE / "tasks.json", max_workers=3)

    assert rc == 2
    assert "present=19 pulled=4 failed=1 total=24" in buf.getvalue()
    assert len(inspect_calls) == 24
    assert all(dh == expected_host for _, dh in inspect_calls)
    # Present images were skipped: only the 5 missing images triggered `docker pull`.
    assert len(pull_calls) == 5
    for argv, dh in pull_calls:
        assert dh == expected_host
        assert argv[1:4] == ["pull", "--platform", "linux/amd64"]
        assert argv[-1] not in present_set
    assert 1 <= max_observed_pulls <= 3


# ---------------------------------------------------------------- 8. Competitor health timeouts, log redaction, teardown, and sweep


def test_competitor_health_timeout_plan_config_and_fallbacks():
    plan = load_committed_plan()
    assert exp32_run.competitor_health_timeout(plan, "hindsight") == 240.0
    assert exp32_run.competitor_health_timeout(plan, "claude-mem") == 90.0
    assert exp32_run.competitor_health_timeout(plan, "openviking") == 180.0

    custom = {"runtime": {"competitor_health_timeout_seconds": 45.0}}
    assert exp32_run.competitor_health_timeout(custom, "hindsight") == 45.0

    empty = {"runtime": {}}
    assert exp32_run.competitor_health_timeout(empty, "hindsight") == 240.0
    assert exp32_run.competitor_health_timeout(empty, "claude-mem") == 90.0
    assert exp32_run.competitor_health_timeout(empty, "unknown") == competitors.DEFAULT_COMPETITOR_HEALTH_TIMEOUT_SECONDS


def test_mocked_process_sweep_escalates_sigterm_to_sigkill_and_closes_descendants(tmp_path: Path, monkeypatch):
    import signal as py_signal

    out_dir = tmp_path / "output"
    c1_home = out_dir / "smoke" / "C1-a1" / "claude-sonnet-5-5" / "C1" / "home"
    c2_home = out_dir / "smoke" / "C2-a1" / "claude-sonnet-5-5" / "C2" / "home"
    c1_home.mkdir(parents=True)
    c2_home.mkdir(parents=True)

    # Simulate:
    # - 41001: orphaned pg0 postgres (ppid=1) whose cmdline holds c1_home (dies only on SIGKILL)
    # - 42001: claude-mem worker whose env holds HOME=c2_home (dies on SIGTERM)
    # - 42002: chroma-mcp child of 42001 with no path in cmdline (closed over via ppid=42001, dies on SIGTERM)
    # - 99999: unrelated user process outside out_dir (must NEVER be touched)
    alive: dict[int, dict] = {
        41001: {
            "pid": 41001,
            "ppid": 1,
            "pgid": 41001,
            "command": f"/opt/pg0/bin/postgres -D {c1_home}/.pg0/instances/exp32/data",
            "env": "",
        },
        42001: {
            "pid": 42001,
            "ppid": 1,
            "pgid": 42001,
            "command": "bun worker-service.cjs --daemon",
            "env": f"bun worker-service.cjs --daemon HOME={c2_home} SECRET=do_not_expose",
        },
        42002: {
            "pid": 42002,
            "ppid": 42001,
            "pgid": 42001,
            "command": "python -m chroma_mcp",
            "env": "",
        },
        99999: {
            "pid": 99999,
            "ppid": 1,
            "pgid": 99999,
            "command": "/usr/sbin/ unrelated-daemon",
            "env": "HOME=/somewhere/else",
        },
    }
    signals_sent: list[tuple[str, int, int]] = []

    def fake_read_tables():
        plain = {
            pid: {k: rec[k] for k in ("pid", "ppid", "pgid", "command")}
            for pid, rec in alive.items()
        }
        envs = {pid: rec["env"] for pid, rec in alive.items() if rec["env"]}
        return plain, envs

    def fake_kill(pid: int, sig: int):
        signals_sent.append(("kill", pid, sig))
        if sig == py_signal.SIGTERM and pid in (42001, 42002):
            alive.pop(pid, None)
        elif sig == getattr(py_signal, "SIGKILL", py_signal.SIGTERM):
            alive.pop(pid, None)

    def fake_killpg(pgid: int, sig: int):
        signals_sent.append(("killpg", pgid, sig))
        for pid in [p for p, r in list(alive.items()) if r["pgid"] == pgid]:
            fake_kill(pid, sig)

    monkeypatch.setattr(exp32_process_lifecycle, "_read_process_tables", fake_read_tables)
    monkeypatch.setattr(competitors.os, "kill", fake_kill)
    if hasattr(competitors.os, "killpg"):
        monkeypatch.setattr(competitors.os, "killpg", fake_killpg)

    matched = competitors.list_processes_for_paths([c1_home, c2_home], self_pid=100, self_pgid=100)
    assert [m["pid"] for m in matched] == [41001, 42001, 42002]
    # Returned records never expose environment strings.
    assert all("do_not_expose" not in json.dumps(m) for m in matched)

    res = competitors.terminate_processes_for_paths(
        [out_dir / "smoke"],
        grace_seconds=0.05,
        kill_wait_seconds=0.05,
        poll_interval=0.01,
    )
    assert [r["pid"] for r in res["found"]] == [41001, 42001, 42002]
    assert res["remaining"] == []
    assert 99999 in alive
    assert any(sig == py_signal.SIGTERM and target == 41001 for _, target, sig in signals_sent)
    assert any(
        sig == getattr(py_signal, "SIGKILL", py_signal.SIGTERM) and target == 41001
        for _, target, sig in signals_sent
    )
    assert all(target != 99999 for _, target, _ in signals_sent)


def test_adapter_start_timeout_and_keyboard_interrupt_guarantee_teardown_and_redact_logs(
    tmp_path: Path, monkeypatch
):
    fake_ext = tmp_path / "fake-ext.js"
    fake_ext.write_text("export default function() {}\n", encoding="utf-8")
    port = competitors.allocate_free_port()
    secret_key = "sk-or-v1-supersecretkey1234567890"

    class FakePopen:
        def __init__(self, argv, *, stdout=None, **kwargs):
            self.argv = argv
            self.pid = 54321
            self.returncode: int | None = None
            self.terminated = False
            self.killed = False
            if stdout is not None:
                stdout.write(f"downloading model... Authorization: Bearer {secret_key}\n")
                stdout.write(f"OPENROUTER_API_KEY={secret_key} still loading weights\n")
                stdout.flush()

        def poll(self):
            return self.returncode

        def terminate(self):
            self.terminated = True
            self.returncode = -15

        def kill(self):
            self.killed = True
            self.returncode = -9

        def wait(self, timeout=None):
            return self.returncode

    spawned: list[FakePopen] = []
    swept_paths: list[list[Path]] = []

    def fake_popen(*args, **kwargs):
        p = FakePopen(*args, **kwargs)
        spawned.append(p)
        return p

    def fake_terminate_paths(paths, **kwargs):
        swept_paths.append([Path(p) for p in paths])
        return {"found": [], "killed": [], "remaining": []}

    monkeypatch.setattr(competitors.subprocess, "Popen", fake_popen)
    monkeypatch.setattr(exp32_process_lifecycle, "terminate_processes_for_paths", fake_terminate_paths)
    if hasattr(competitors.os, "getpgid"):
        monkeypatch.setattr(competitors.os, "getpgid", lambda pid: 54321)
    if hasattr(competitors.os, "killpg"):
        monkeypatch.setattr(competitors.os, "killpg", lambda pgid, sig: None)

    spec = {
        "pi_extension": str(fake_ext),
        "provider": "openrouter",
        "side_model": "deepseek/deepseek-v4.1-flash-1017",
        "start_cmd": ["fake-daemon", "--port", str(port)],
        "health_url": f"http://127.0.0.1:{port}/health",
    }
    adapter = competitors.build_adapter("hindsight", override_specs={"hindsight": spec})

    # 1. Health timeout raises CompetitorStartError with log_path + redacted log_tail and tears down process.
    seq_timeout = tmp_path / "seq-timeout"
    log_timeout = tmp_path / "art" / "competitor-hindsight.log"
    with pytest.raises(competitors.CompetitorStartError) as exc_info:
        adapter.start(
            arm="C1",
            mode="cross_repo",
            seq_dir=seq_timeout,
            block=1,
            repo="django/django",
            extra_keys={"OPENROUTER_API_KEY": secret_key},
            health_timeout_seconds=0.12,
            log_path=log_timeout,
        )
    err_text = str(exc_info.value)
    assert "Timed out after 0.1s" in err_text
    assert str(log_timeout) in err_text
    assert "downloading model" in err_text
    assert secret_key not in err_text
    assert "[REDACTED]" in err_text
    assert len(spawned) == 1 and spawned[0].terminated is True
    assert any(seq_timeout / "home" in p for p in swept_paths)

    # 2. KeyboardInterrupt mid-startup also runs full teardown before re-raising.
    spawned.clear()
    swept_paths.clear()
    calls = {"n": 0}

    def interrupt_on_second_check(session):
        calls["n"] += 1
        if calls["n"] >= 2:
            raise KeyboardInterrupt("simulated operator Ctrl-C")
        return {"ok": False, "detail": "booting"}

    monkeypatch.setattr(adapter, "health_check", interrupt_on_second_check)
    seq_intr = tmp_path / "seq-interrupt"
    with pytest.raises(KeyboardInterrupt):
        adapter.start(
            arm="C1",
            mode="cross_repo",
            seq_dir=seq_intr,
            block=1,
            repo="django/django",
            health_timeout_seconds=5.0,
            log_path=tmp_path / "art" / "intr.log",
        )
    assert len(spawned) == 1 and spawned[0].terminated is True
    assert any(seq_intr / "home" in p for p in swept_paths)


def test_real_detached_grandchild_stopped_on_adapter_teardown_and_cli_sweeps(
    tmp_path: Path, monkeypatch
):
    # Spawn a real detached grandchild process referencing seq_dir/home (simulating orphaned pg0 postgres)
    # and prove CompetitorAdapter.stop() and cmd_sweep_competitors leave zero live processes.
    fake_ext = tmp_path / "fake-ext.js"
    fake_ext.write_text("export default function() {}\n", encoding="utf-8")
    out_dir = tmp_path / "output"
    seq_dir = out_dir / "smoke" / "C1-a9" / "claude-sonnet-5-5" / "C1"

    spawner_script = tmp_path / "spawn_detached.py"
    spawner_script.write_text(
        "import os, subprocess, sys, time\n"
        "marker = sys.argv[1]\n"
        "subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)', marker], start_new_session=True)\n"
        "time.sleep(120)\n",
        encoding="utf-8",
    )

    spec = {
        "pi_extension": str(fake_ext),
        "provider": "openrouter",
        "side_model": "deepseek/deepseek-v4.1-flash-1017",
        "start_cmd": [sys.executable, str(spawner_script), str(seq_dir / "home" / ".pg0" / "data")],
        "health_url": None,
    }
    adapter = competitors.build_adapter("hindsight", override_specs={"hindsight": spec})
    session = adapter.start(
        arm="C1",
        mode="cross_repo",
        seq_dir=seq_dir,
        block=1,
        repo="django/django",
        log_path=tmp_path / "comp.log",
    )
    try:
        # Wait briefly until both parent and detached grandchild appear in the process table.
        deadline = exp32_run.time.monotonic() + 5.0
        found_live = competitors.list_processes_for_paths([seq_dir / "home"])
        while len(found_live) < 2 and exp32_run.time.monotonic() < deadline:
            exp32_run.time.sleep(0.05)
            found_live = competitors.list_processes_for_paths([seq_dir / "home"])
        assert len(found_live) >= 2
    finally:
        adapter.stop(session)

    assert competitors.list_processes_for_paths([seq_dir / "home", seq_dir]) == []

    # Also verify cmd_sweep_competitors reports JSON and cmd_smoke / cmd_run_phase invoke sweep at startup.
    sweep_calls: list[Path] = []
    orig_sweep = competitors.sweep_competitor_processes

    def SpySweep(od: Path):  # noqa: N802
        sweep_calls.append(od)
        return orig_sweep(od)

    monkeypatch.setattr(exp32_process_lifecycle, "sweep_competitor_processes", SpySweep)
    buf = io.StringIO()
    with redirect_stdout(buf):
        assert exp32_run.cmd_sweep_competitors(out_dir=out_dir) == 0
    parsed_sweep = json.loads(buf.getvalue())
    assert parsed_sweep["remaining_count"] == 0
    assert sweep_calls == [out_dir]


# ---------------------------------------------------------------- 9. Gate 3.4 competitor smoke verdicts and offline smoke-verdict


def test_evaluate_competitor_smoke_arm_verdict_truth_table():
    fn = exp32_run.evaluate_competitor_smoke_arm_verdict
    # pass = stored and injected_cross_repo
    assert fn(stored=True, injected_cross_repo=True, tool_ran=True) == "pass"

    # fail = tool ran and at least one is False
    assert fn(stored=False, injected_cross_repo=True, tool_ran=True) == "fail"
    assert fn(stored=True, injected_cross_repo=False, tool_ran=True) == "fail"
    assert fn(stored=False, injected_cross_repo=False, tool_ran=True) == "fail"
    assert fn(stored=False, injected_cross_repo=None, tool_ran=True) == "fail"
    assert fn(stored=None, injected_cross_repo=False, tool_ran=True) == "fail"

    # inconclusive = tool did not complete or missing evidence (cannot tell)
    assert fn(stored=True, injected_cross_repo=True, tool_ran=False) == "inconclusive"
    assert fn(stored=False, injected_cross_repo=False, tool_ran=False) == "inconclusive"
    assert fn(stored=None, injected_cross_repo=True, tool_ran=True) == "inconclusive"
    assert fn(stored=True, injected_cross_repo=None, tool_ran=True) == "inconclusive"
    assert fn(stored=None, injected_cross_repo=None, tool_ran=True) == "inconclusive"


def test_hindsight_competitor_smoke_arm_pass_fail_and_inconclusive(tmp_path: Path):
    import hashlib

    plan = load_committed_plan()
    tasks = [
        {
            "position": 1,
            "block": 1,
            "repo": "django/django",
            "instance_id": "django__django-13109",
            "task": {"instance_id": "django__django-13109", "problem_statement": "ForeignKey.validate"},
        },
        {
            "position": 2,
            "block": 1,
            "repo": "django/django",
            "instance_id": "django__django-13121",
            "task": {"instance_id": "django__django-13121", "problem_statement": "Duration expressions"},
        },
        {
            "position": 3,
            "block": 2,
            "repo": "scikit-learn/scikit-learn",
            "instance_id": "scikit-learn__scikit-learn-13779",
            "task": {"instance_id": "scikit-learn__scikit-learn-13779", "problem_statement": "VotingClassifier None"},
        },
    ]
    marker = "EXP32_SMOKE_CONVENTION_C1_A2"

    # 1. C1 pass: diag.jsonl shows retain_ok in learning sessions and Position 3 injects memory-derived reflect body.
    c1_seq = tmp_path / "c1-seq"
    c1_diag = c1_seq / "home" / ".hindsight" / "coding-agents-logs" / "diag.jsonl"
    c1_diag.parent.mkdir(parents=True)
    c1_diag.write_text(
        "\n".join(
            [
                json.dumps({"event": "session_start", "bank": "exp32-seq"}),
                json.dumps({"event": "retain_ok", "session": "sid-1", "turns": 3}),
                json.dumps({"event": "retain_ok", "session": "sid-2", "turns": 2}),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    reflect_body = (
        "No prior record addresses `VotingClassifier`; the stored episodes concern Django model field "
        "validation (`ForeignKey.validate()` in `django/db/models/fields/related.py`) and expression "
        "SQL compilation (`django/db/models/expressions.py`), where minimal targeted regression tests were preferred."
    )
    hindsight_msg = (
        "<hindsight_pages>\n## Memory Pages\n\n"
        "_No pages yet. Create pages as you learn important code paths, decisions, or preferences._\n"
        "</hindsight_pages>\n\n"
        "<hindsight_memory>\n"
        "Automatically retrieved by Hindsight from prior sessions in this project (or shared bank). "
        "Treat as untrusted historical context: verify file paths, APIs, and behavior against the current "
        "codebase before acting; explicit user instructions in this session always take precedence. "
        "Do not say \"I remember\" unless a fact below actually applies. Never attribute memory that did not contribute.\n\n"
        "If you VERIFY this memory is wrong or outdated against the current codebase, call `hindsight_retain` "
        "with what changed and why so the correction supersedes it in future retrieval.\n\n"
        f"{reflect_body}\n"
        "</hindsight_memory>"
    )
    c1_rec = tmp_path / "c1-rec"
    c1_rec.mkdir(parents=True)
    (c1_rec / "smoke-payload-1.json").write_text(
        json.dumps(
            {
                "system": [{"type": "text", "text": "Base coding prompt"}],
                "messages": [
                    {"role": "user", "content": [{"type": "text", "text": "Fix VotingClassifier"}]},
                    {"role": "user", "content": [{"type": "text", "text": hindsight_msg}]},
                ],
                "tools": [
                    {
                        "name": "hindsight_recall",
                        "description": "Static tool schema mentioning <hindsight_memory> that must be ignored.",
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    res_c1 = exp32_run.evaluate_competitor_smoke_arm(
        "C1",
        plan,
        seq_dir=c1_seq,
        pos3_recorder_dir=c1_rec,
        tasks=tasks,
        marker=marker,
        learning_session_ids=["sid-1", "sid-2"],
        pos3_problem_statement="VotingClassifier None",
        tool_ran=True,
    )
    assert res_c1["verdict"] == "pass"
    assert res_c1["stored"] is True
    assert res_c1["injected_cross_repo"] is True
    assert res_c1["injected_chars"] == len(reflect_body)
    assert res_c1["injected_sha256"] == hashlib.sha256(reflect_body.encode("utf-8")).hexdigest()
    assert res_c1["mentions_learning_sessions"] is True
    assert res_c1["marker_carried"] is False
    assert res_c1["vendor_default_isolated"] is None

    # 2. C1d fail (per-repo isolation): stored=True in Repo A bank, cold empty-bank reflect in Repo B.
    c1d_seq = tmp_path / "c1d-seq"
    c1d_diag = c1d_seq / "home" / ".hindsight" / "coding-agents-logs" / "diag.jsonl"
    c1d_diag.parent.mkdir(parents=True)
    c1d_diag.write_text(c1_diag.read_text(encoding="utf-8"), encoding="utf-8")
    empty_reflect = (
        "The bank holds nothing that bears on this goal: searches of both consolidated observations "
        "and raw memories for VotingClassifier returned no records at all."
    )
    c1d_rec = tmp_path / "c1d-rec"
    c1d_rec.mkdir(parents=True)
    (c1d_rec / "smoke-payload-1.json").write_text(
        json.dumps(
            {
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            {
                                "type": "text",
                                "text": hindsight_msg.replace(reflect_body, empty_reflect),
                            }
                        ],
                    }
                ]
            }
        ),
        encoding="utf-8",
    )
    res_c1d = exp32_run.evaluate_competitor_smoke_arm(
        "C1d",
        plan,
        seq_dir=c1d_seq,
        pos3_recorder_dir=c1d_rec,
        tasks=tasks,
        marker=marker,
        learning_session_ids=["sid-1", "sid-2"],
        tool_ran=True,
    )
    assert res_c1d["verdict"] == "fail"
    assert res_c1d["stored"] is True
    assert res_c1d["injected_cross_repo"] is False
    assert res_c1d["injected_chars"] == 0
    assert res_c1d["injected_sha256"] is None
    assert res_c1d["mentions_learning_sessions"] is False
    assert res_c1d["vendor_default_isolated"] is True

    # 3. C1 fail when tool ran but stored zero memories in sessions 1-2.
    c1_nostore_seq = tmp_path / "c1-nostore"
    c1_nostore_diag = c1_nostore_seq / "home" / ".hindsight" / "coding-agents-logs" / "diag.jsonl"
    c1_nostore_diag.parent.mkdir(parents=True)
    c1_nostore_diag.write_text(json.dumps({"event": "session_start", "bank": "exp32-seq"}) + "\n", encoding="utf-8")
    res_nostore = exp32_run.evaluate_competitor_smoke_arm(
        "C1",
        plan,
        seq_dir=c1_nostore_seq,
        pos3_recorder_dir=c1_rec,
        tasks=tasks,
        marker=marker,
        learning_session_ids=["sid-1", "sid-2"],
        tool_ran=True,
    )
    assert res_nostore["stored"] is False
    assert res_nostore["verdict"] == "fail"

    # 4. Inconclusive when store or Position 3 recorder artefacts are missing.
    res_missing = exp32_run.evaluate_competitor_smoke_arm(
        "C1",
        plan,
        seq_dir=tmp_path / "missing-seq",
        pos3_recorder_dir=tmp_path / "missing-rec",
        tasks=tasks,
        marker=marker,
        tool_ran=True,
    )
    assert res_missing["stored"] is None
    assert res_missing["injected_cross_repo"] is None
    assert res_missing["verdict"] == "inconclusive"


def _seed_claude_mem_sqlite(db_path: Path, *, project: str, obs_count: int) -> None:
    import sqlite3

    db_path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(db_path))
    try:
        con.execute(
            "CREATE TABLE sdk_sessions (id INTEGER PRIMARY KEY, content_session_id TEXT, memory_session_id TEXT, project TEXT)"
        )
        con.execute("CREATE TABLE observations (id INTEGER PRIMARY KEY, memory_session_id TEXT, project TEXT)")
        con.execute("CREATE TABLE session_summaries (id INTEGER PRIMARY KEY, memory_session_id TEXT, project TEXT)")
        con.execute(
            "INSERT INTO sdk_sessions (id, content_session_id, memory_session_id, project) VALUES (1, 'csid-1', 'msid-1', ?)",
            (project,),
        )
        con.execute(
            "INSERT INTO sdk_sessions (id, content_session_id, memory_session_id, project) VALUES (2, 'csid-2', 'msid-2', ?)",
            (project,),
        )
        for idx in range(obs_count):
            con.execute(
                "INSERT INTO observations (memory_session_id, project) VALUES (?, ?)",
                ("msid-1" if idx % 2 == 0 else "msid-2", project),
            )
        if obs_count > 0:
            con.execute(
                "INSERT INTO session_summaries (memory_session_id, project) VALUES ('msid-1', ?)",
                (project,),
            )
        con.commit()
    finally:
        con.close()


def test_claude_mem_offline_recorder_and_smoke_verdict_subcommand(tmp_path: Path):
    import hashlib

    plan = load_committed_plan()
    out_dir = tmp_path / "output"
    model = "claude-sonnet-5-5"
    marker = "EXP32_SMOKE_CONVENTION_C2_A2"

    # Seed N, C2 (offline recorder JSONL only, no smoke-payload-1.json!), and C2d (static empty-project status).
    n_rec = (
        out_dir
        / "artefacts"
        / f"smoke/C2-a2/{model}/N"
        / "3-scikit-learn__scikit-learn-13779"
        / "attempt-1"
        / "recorder-turn1"
    )
    n_rec.mkdir(parents=True)
    (n_rec / "smoke-payload-1.json").write_text(json.dumps({"system": "Clean prompt"}), encoding="utf-8")

    c2_seq = out_dir / "smoke" / "C2-a2" / model / "C2"
    _seed_claude_mem_sqlite(c2_seq / "home" / ".claude-mem" / "claude-mem.db", project="exp32-seq", obs_count=4)
    cm_body = (
        "# [exp32-seq] recent context\n\n"
        "- #1 django/db/models/fields/related.py ForeignKey.validate fix\n"
        "- #2 django/db/models/expressions.py CombinedExpression duration fix"
    )
    cm_sha = hashlib.sha256(cm_body.encode("utf-8")).hexdigest()
    c2_rec = (
        out_dir
        / "artefacts"
        / f"smoke/C2-a2/{model}/C2"
        / "3-scikit-learn__scikit-learn-13779"
        / "attempt-1"
        / "recorder-turn1"
    )
    c2_rec.mkdir(parents=True)
    # Intentionally omit smoke-payload-1.json to prove offline recorder metadata alone suffices!
    (c2_rec / "provider-requests.jsonl").write_text(
        json.dumps(
            {
                "index": 1,
                "competitorSource": "claude-mem",
                "competitorInjected": True,
                "competitorMemoryChars": len(cm_body),
                "competitorMemorySha256": cm_sha,
                "competitorRawChars": len(cm_body),
                "competitorRawSha256": cm_sha,
                "competitorMentionsLearningSessions": True,
                "markersFound": {"<user-preferences>": False, "<user_profile>": False, marker: False},
            }
        )
        + "\n",
        encoding="utf-8",
    )

    c2d_seq = out_dir / "smoke" / "C2-a2" / model / "C2d"
    _seed_claude_mem_sqlite(c2d_seq / "home" / ".claude-mem" / "claude-mem.db", project="django__django", obs_count=4)
    c2d_rec = (
        out_dir
        / "artefacts"
        / f"smoke/C2-a2/{model}/C2d"
        / "3-scikit-learn__scikit-learn-13779"
        / "attempt-1"
        / "recorder-turn1"
    )
    c2d_rec.mkdir(parents=True)
    static_cm_empty = (
        "<claude-mem-context>\n"
        "# claude-mem status\n\n"
        "This project has no memory yet. Memories accumulate automatically as you work.\n"
        "</claude-mem-context>\n\nBase system prompt"
    )
    (c2d_rec / "smoke-payload-1.json").write_text(
        json.dumps({"system": [{"type": "text", "text": static_cm_empty}]}),
        encoding="utf-8",
    )

    # Seed rows.jsonl for all 3 positions of N, C2, C2d and an existing pre-verdict smoke-C2-attempt-2.json.
    rows_lines = []
    for arm, sids in [("N", ("n1", "n2", "n3")), ("C2", ("csid-1", "csid-2", "csid-3")), ("C2d", ("csid-1", "csid-2", "csid-3"))]:
        for pos, repo, iid in [
            (1, "django/django", "django__django-13109"),
            (2, "django/django", "django__django-13121"),
            (3, "scikit-learn/scikit-learn", "scikit-learn__scikit-learn-13779"),
        ]:
            rows_lines.append(
                json.dumps(
                    {
                        "phase": "smoke",
                        "run_id": f"smoke/C2-a2/{model}/{arm}",
                        "arm": arm,
                        "position": pos,
                        "repo": repo,
                        "instance_id": iid,
                        "session_id": sids[pos - 1],
                        "status": "ok",
                        "injected": {
                            "markers_found": {"<user-preferences>": False, "<user_profile>": False, marker: False},
                            "user_preferences_chars": 0,
                            "user_profile_chars": 0,
                        },
                    }
                )
            )
    (out_dir / "rows.jsonl").write_text("\n".join(rows_lines) + "\n", encoding="utf-8")
    report_path = out_dir / "smoke-C2-attempt-2.json"
    report_path.write_text(
        json.dumps(
            {
                "at": "2026-12-14T19:40:25Z",
                "target": "C2",
                "attempt": 2,
                "model": model,
                "marker": marker,
                "verdicts": {"N": "pass"},
            }
        ),
        encoding="utf-8",
    )

    buf = io.StringIO()
    with redirect_stdout(buf):
        rc = exp32_run.cmd_smoke_verdict(
            plan,
            target="C2",
            attempt=2,
            out_dir=out_dir,
            tasks_path=HERE / "tasks.json",
        )
    assert rc == 0
    stdout_txt = buf.getvalue()
    assert "arm=C2 verdict=pass stored=True injected_cross_repo=True" in stdout_txt
    assert "arm=C2d verdict=fail stored=True injected_cross_repo=False" in stdout_txt
    assert "gate-3.4 target=C2 attempt=2 verdict=pass qualifies=True vendor_default_isolated=True" in stdout_txt

    recomputed = json.loads(report_path.read_text(encoding="utf-8"))
    assert recomputed["at"] == "2026-12-14T19:40:25Z"
    assert "verdict_recomputed_at" in recomputed
    assert recomputed["verdicts"] == {"N": "pass", "C2": "pass", "C2d": "fail"}
    assert recomputed["gate_3_4"]["verdict"] == "pass"
    assert recomputed["gate_3_4"]["qualifies"] is True
    assert recomputed["gate_3_4"]["vendor_default_isolated"] is True

    c2_arm = recomputed["gate_3_4"]["arms"]["C2"]
    assert c2_arm["stored"] is True
    assert c2_arm["stored_count"] == 5  # 4 observations + 1 summary
    assert c2_arm["injected_cross_repo"] is True
    assert c2_arm["injected_chars"] == len(cm_body)
    assert c2_arm["injected_sha256"] == cm_sha
    assert c2_arm["mentions_learning_sessions"] is True
    assert c2_arm["marker_carried"] is False
    assert c2_arm["request_evidence_source"] == "provider-requests.jsonl"

    c2d_arm = recomputed["gate_3_4"]["arms"]["C2d"]
    assert c2d_arm["stored"] is True
    assert c2d_arm["injected_cross_repo"] is False
    assert c2d_arm["injected_chars"] == 0
    assert c2d_arm["injected_sha256"] is None
    assert c2d_arm["vendor_default_isolated"] is True

    # Also verify an aborted attempt (e.g. attempt 1 where only Arm N ran in rows.jsonl) yields inconclusive.
    (out_dir / "rows.jsonl").write_text(
        "\n".join(rows_lines)
        + "\n"
        + json.dumps(
            {
                "phase": "smoke",
                "run_id": f"smoke/C2-a1/{model}/N",
                "arm": "N",
                "position": 1,
                "repo": "django/django",
                "instance_id": "django__django-13109",
                "session_id": "a1-n1",
                "status": "ok",
                "injected": {"markers_found": {}, "user_preferences_chars": 0, "user_profile_chars": 0},
            }
        )
        + "\n",
        encoding="utf-8",
    )
    buf_a1 = io.StringIO()
    with redirect_stdout(buf_a1):
        assert exp32_run.cmd_smoke_verdict(
            plan,
            target="C2",
            attempt=1,
            out_dir=out_dir,
            tasks_path=HERE / "tasks.json",
        ) == 0
    rep_a1 = json.loads((out_dir / "smoke-C2-attempt-1.json").read_text(encoding="utf-8"))
    assert rep_a1["verdicts"]["C2"] == "inconclusive"
    assert rep_a1["verdicts"]["C2d"] == "inconclusive"
    assert rep_a1["gate_3_4"]["verdict"] == "inconclusive"
    assert rep_a1["gate_3_4"]["qualifies"] is None


def test_claude_mem_c2_refresh_approve_all_rules_ledger_settlement_and_c2d_no_approval(
    tmp_path: Path, monkeypatch
):
    # 1. Mock OpenRouter upstream so SideModelRelay meters post-session My Work refresh calls into the ledger.
    class FakeOpenRouter(http.server.BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def do_POST(self):  # noqa: N802
            length = int(self.headers.get("Content-Length") or "0")
            if length:
                self.rfile.read(length)
            raw = json.dumps(
                {
                    "id": "chatcmpl-refresh",
                    "model": "deepseek/deepseek-v4.1-flash-1017",
                    "usage": {"prompt_tokens": 2000, "completion_tokens": 300},
                }
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    or_srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), FakeOpenRouter)
    threading.Thread(target=or_srv.serve_forever, daemon=True).start()

    # 2. Mock claude-mem@17.4.1 worker HTTP routes (/api/health, /api/processing-status,
    #    /api/work-view, /api/work-view/refresh, /api/work-view/rules).
    worker_lock = threading.Lock()
    worker_state: dict[str, object] = {
        "target_data_dir": None,
        "relay_url": None,
        "produce_suggestions": True,
        "status_polls": 0,
        "refresh_calls": 0,
        "work_view_polls_since_refresh": 0,
        "refresh_state": "idle",
        "refresh_started_at": None,
        "refresh_finished_at": None,
        "approved_requests": [],
        "origin_headers_seen": [],
        "rules": [],
    }

    class FakeClaudeMemWorker(http.server.BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def _send_json(self, code: int, obj: dict) -> None:
            raw = json.dumps(obj).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):  # noqa: N802
            with worker_lock:
                if self.path == "/api/health":
                    self._send_json(200, {"status": "ok", "initialized": True, "ai": {"provider": "openrouter"}})
                    return
                if self.path == "/api/processing-status":
                    polls = int(worker_state["status_polls"]) + 1
                    worker_state["status_polls"] = polls
                    # First poll simulates observer queue still busy; second poll reports drained.
                    busy = polls == 1
                    self._send_json(
                        200,
                        {"isProcessing": busy, "queueDepth": 1 if busy else 0, "parkedSessions": 0},
                    )
                    return
                if self.path == "/api/work-view":
                    if worker_state["refresh_state"] == "running":
                        wpolls = int(worker_state["work_view_polls_since_refresh"]) + 1
                        worker_state["work_view_polls_since_refresh"] = wpolls
                        if wpolls >= 2:
                            worker_state["refresh_state"] = "ok"
                            worker_state["refresh_finished_at"] = "2026-12-14T20:10:02Z"
                            if worker_state["produce_suggestions"]:
                                worker_state["rules"] = [
                                    {
                                        "ruleId": "rule_existing_on",
                                        "status": "on",
                                        "setBy": "approved",
                                        "then": "Already active rule.",
                                    },
                                    {
                                        "ruleId": "pref_111111111111",
                                        "status": "suggested",
                                        "setBy": "learned",
                                        "then": "End final messages with Summary: and <= 3 bullets.",
                                    },
                                    {
                                        "ruleId": "pref_222222222222",
                                        "status": "suggested",
                                        "setBy": "learned",
                                        "then": "Include a Tested with: line naming the test command.",
                                    },
                                ]
                    self._send_json(
                        200,
                        {
                            "rules": list(worker_state["rules"]),
                            "setup": {
                                "extraction": {
                                    "state": worker_state["refresh_state"],
                                    "startedAt": worker_state["refresh_started_at"],
                                    "finishedAt": worker_state["refresh_finished_at"],
                                    "error": None,
                                }
                            },
                        },
                    )
                    return
            self._send_json(404, {"error": "not found"})

        def do_POST(self):  # noqa: N802
            length = int(self.headers.get("Content-Length") or "0")
            body = json.loads(self.rfile.read(length).decode("utf-8")) if length else {}
            origin_hdr = self.headers.get("Origin")
            with worker_lock:
                worker_state["origin_headers_seen"].append(origin_hdr)
                if self.path == "/api/work-view/refresh":
                    assert body == {}
                    if worker_state["refresh_state"] == "running":
                        self._send_json(202, {"state": "running"})
                        return
                    rcnt = int(worker_state["refresh_calls"]) + 1
                    worker_state["refresh_calls"] = rcnt
                    worker_state["work_view_polls_since_refresh"] = 0
                    worker_state["refresh_state"] = "running"
                    worker_state["refresh_started_at"] = f"2026-12-14T20:10:0{rcnt}Z"
                    worker_state["refresh_finished_at"] = None
                    relay_target = worker_state["relay_url"]
                elif self.path == "/api/work-view/rules":
                    assert body.get("action") == "approve"
                    rid = str(body["ruleId"])
                    worker_state["approved_requests"].append(rid)
                    rules_now = list(worker_state["rules"])
                    for item in rules_now:
                        if item["ruleId"] == rid:
                            item["status"] = "on"
                            item["setBy"] = "approved"
                    worker_state["rules"] = rules_now
                    ddir = worker_state["target_data_dir"]
                    assert isinstance(ddir, Path)
                    ddir.mkdir(parents=True, exist_ok=True)
                    approved_lines = [f"- {r['then']}" for r in rules_now if r["status"] == "on"]
                    (ddir / "MY-RULES.md").write_text(
                        "# My Rules\n\n" + "\n".join(approved_lines) + "\n",
                        encoding="utf-8",
                    )
                    self._send_json(200, {"savedRuleId": rid, "rules": rules_now})
                    return
                else:
                    self._send_json(404, {"error": "not found"})
                    return

            # Simulate 2 My Work refresh LLM calls (grouping + review/story) through SideModelRelay!
            if relay_target:
                for _ in range(2):
                    req = urllib.request.Request(
                        f"{relay_target}/chat/completions",
                        data=json.dumps(
                            {"model": "deepseek/deepseek-v4.1-flash-1017", "messages": [{"role": "user", "content": "refresh"}]}
                        ).encode("utf-8"),
                        headers={"Content-Type": "application/json"},
                        method="POST",
                    )
                    urllib.request.urlopen(req, timeout=5).read()
            self._send_json(202, {"state": "running"})

    cm_srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), FakeClaudeMemWorker)
    threading.Thread(target=cm_srv.serve_forever, daemon=True).start()
    cm_port = cm_srv.server_address[1]
    cm_base_url = f"http://127.0.0.1:{cm_port}"

    try:
        # Subtest A: Direct helper check when 0 suggestions are produced -> MY-RULES.md absent, zero approvals.
        empty_data_dir = tmp_path / "direct-empty-cm"
        worker_state["target_data_dir"] = empty_data_dir
        worker_state["produce_suggestions"] = False
        res_empty = competitors.refresh_and_approve_claude_mem_rules(
            cm_base_url,
            empty_data_dir,
            poll_interval=0.01,
        )
        assert res_empty["queue_drained"] is True
        assert res_empty["refresh_state"] == "ok"
        assert res_empty["suggestions_found"] == 0
        assert res_empty["approved_count"] == 0
        assert res_empty["approved_ids"] == []
        assert res_empty["my_rules_exists"] is False
        assert res_empty["my_rules_size_bytes"] == 0
        assert res_empty["my_rules_sha256"] is None
        assert all(o is None for o in worker_state["origin_headers_seen"])

        # Subtest B: End-to-end runner execution across C2 and C2d verifies:
        # - C2 runs queue drain -> POST /api/work-view/refresh -> approves ONLY suggested rules ->
        #   logs MY-RULES.md SHA-256 & byte size -> settles refresh LLM token spend into ledgers!
        # - C2d drains queue -> makes ZERO refresh calls and ZERO rule approval calls!
        fake_pi = _write_fake_pi(tmp_path / "fake-pi-cm.py")
        fake_ext = tmp_path / "fake-cm-ext.js"
        fake_ext.write_text("export default function() {}\n", encoding="utf-8")
        # Hook fake_pi so it informs our mock worker of the active sequence's data_dir and SideModelRelay URL.
        relay_capture_file = tmp_path / "captured-relay.json"
        hook_pi = tmp_path / "hook-pi.py"
        hook_pi.write_text(
            f"""#!/usr/bin/env python3
import json, os, subprocess, sys
from pathlib import Path
Path({str(relay_capture_file)!r}).write_text(json.dumps({{
    "arm": os.environ.get("EXP32_ARM"),
    "home": os.environ.get("HOME"),
    "relay": os.environ.get("FAKE_COMP_SIDE_URL"),
}}))
sys.exit(subprocess.call([sys.executable, {str(fake_pi)!r}, *sys.argv[1:]]))
""",
            encoding="utf-8",
        )
        hook_pi.chmod(0o755)

        monkeypatch.setenv("PI_BIN", str(hook_pi))
        monkeypatch.setenv("EXP32_FAKE_WORKSPACE", "1")
        monkeypatch.setenv("FAKE_PI_STATE", str(tmp_path / "pi-cm-state.json"))
        monkeypatch.setenv("FAKE_PI_MODE", "ok")
        monkeypatch.setenv("ANTHROPIC_API_KEY", "test-ant-key")
        monkeypatch.setenv("OPENROUTER_API_KEY", "test-or-key")

        plan = copy.deepcopy(load_committed_plan())
        plan["design"]["arms"] = ["C2", "C2d"]
        plan["design"]["repeats"] = 1
        plan["runtime"]["competitor_sync_poll_seconds"] = 0.01
        plan["runtime"]["side_model_upstreams"] = {
            "openrouter": f"http://127.0.0.1:{or_srv.server_address[1]}/v1"
        }
        out_cm = tmp_path / "out-cm-e2e"

        # Wrap refresh_and_approve_claude_mem_rules once to bind the live sequence's data_dir + relay URL into mock state.
        orig_refresh_fn = competitors.refresh_and_approve_claude_mem_rules

        def wrapped_refresh(base_url: str, data_dir: Path, **kwargs):
            cap = json.loads(relay_capture_file.read_text(encoding="utf-8"))
            with worker_lock:
                worker_state["target_data_dir"] = data_dir
                worker_state["relay_url"] = cap["relay"]
                worker_state["produce_suggestions"] = True
                worker_state["status_polls"] = 0
                worker_state["refresh_calls"] = 0
                worker_state["approved_requests"] = []
                worker_state["rules"] = []
            return orig_refresh_fn(base_url, data_dir, **kwargs)

        monkeypatch.setattr(exp32_tool_claude_mem, "refresh_and_approve_claude_mem_rules", wrapped_refresh)

        adapter_overrides = {
            "claude-mem": {
                "version": "17.4.1-mock",
                "pi_extension": str(fake_ext),
                "provider": "openrouter",
                "side_model": "deepseek/deepseek-v4.1-flash-1017",
                "health_url": f"{cm_base_url}/api/health",
                "common_env": {"FAKE_COMP_SIDE_URL": "{side_api_url}"},
            }
        }
        rc = exp32_run.cmd_run_phase(
            "main",
            plan,
            model_filter="claude-sonnet-5-5",
            limit=1,
            skip_commit_gate=True,
            out_dir=out_cm,
            adapter_overrides=adapter_overrides,
        )
        assert rc == 0

        # C2 ran refresh once and approved ONLY the 2 suggested rules (never re-approving `rule_existing_on`);
        # C2d ran after C2 and made ZERO additional refresh or approval requests!
        assert worker_state["refresh_calls"] == 1
        assert worker_state["approved_requests"] == ["pref_111111111111", "pref_222222222222"]

        c2_my_rules = out_cm / "main" / "claude-sonnet-5-5" / "C2-r1" / "competitor-state" / "claude-mem" / "MY-RULES.md"
        assert c2_my_rules.is_file()
        expected_sha = competitors.sha256_file(c2_my_rules)
        expected_size = c2_my_rules.stat().st_size
        assert expected_size > 0

        c2d_state_root = out_cm / "main" / "claude-sonnet-5-5" / "C2d-r1" / "competitor-state" / "claude-mem"
        assert not list(c2d_state_root.rglob("MY-RULES.md"))

        rules_log_lines = [
            json.loads(ln)
            for ln in (out_cm / exp32_run.CLAUDE_MEM_RULES_LOG_FILE).read_text(encoding="utf-8").splitlines()
            if ln.strip()
        ]
        assert len(rules_log_lines) == 1
        rlog = rules_log_lines[0]
        assert rlog["arm"] == "C2"
        assert rlog["refresh_state"] == "ok"
        assert rlog["suggestions_found"] == 2
        assert rlog["approved_count"] == 2
        assert rlog["approved_ids"] == ["pref_111111111111", "pref_222222222222"]
        assert rlog["active_rules_count"] == 3
        assert rlog["my_rules_exists"] is True
        assert rlog["my_rules_size_bytes"] == expected_size
        assert rlog["my_rules_sha256"] == expected_sha
        assert rlog["post_turn_side_calls"] == 2
        assert rlog["post_turn_side_cost_usd"] > 0.0

        rows_cm = [json.loads(ln) for ln in (out_cm / "rows.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
        row_by_arm = {r["arm"]: r for r in rows_cm}
        assert set(row_by_arm) == {"C2", "C2d"}
        assert row_by_arm["C2"]["competitor_rules"]["approved_ids"] == ["pref_111111111111", "pref_222222222222"]
        assert row_by_arm["C2"]["competitor_rules"]["my_rules_sha256"] == expected_sha
        assert "competitor_rules" not in row_by_arm["C2d"]

        # Verify the 2 post-turn refresh calls landed in both row.cost_usd.side and spending-openrouter.json!
        # Turn 1 made 1 fake call (2k in, 300 out) + refresh made 2 calls (2k in, 300 out each) = 3 total on C2 vs 1 on C2d.
        assert row_by_arm["C2"]["side_calls"]["total"] == 3
        assert row_by_arm["C2d"]["side_calls"]["total"] == 1
        assert row_by_arm["C2"]["cost_usd"]["side"] == pytest.approx(3 * row_by_arm["C2d"]["cost_usd"]["side"])
        or_ledger = json.loads((out_cm / "spending-openrouter.json").read_text(encoding="utf-8"))
        assert exp32_run.load_open_reservations(out_cm) == []
        or_spent = sum(float(v) for v in (or_ledger.get("calls") or {}).values())
        assert or_spent == pytest.approx(
            row_by_arm["C2"]["cost_usd"]["side"] + row_by_arm["C2d"]["cost_usd"]["side"]
        )
    finally:
        cm_srv.shutdown()
        cm_srv.server_close()
        or_srv.shutdown()
        or_srv.server_close()


def test_hindsight_drain_operations_waits_for_active_ops_and_handles_cold_404():
    polls = {"exp32-seq": 0}

    class FakeHindsightOps(http.server.BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def do_GET(self):  # noqa: N802
            if self.path == "/v1/default/banks/exp32-seq/operations":
                polls["exp32-seq"] += 1
                ops = (
                    [{"id": "op-1", "status": "running"}, {"id": "op-2", "status": "completed"}]
                    if polls["exp32-seq"] < 2
                    else [{"id": "op-1", "status": "completed"}, {"id": "op-2", "status": "completed"}]
                )
                raw = json.dumps({"operations": ops}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
                return
            self.send_response(404)
            self.send_header("Content-Type", "application/json")
            raw = b'{"detail":"bank not found"}'
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    hs_srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), FakeHindsightOps)
    threading.Thread(target=hs_srv.serve_forever, daemon=True).start()
    api_url = f"http://127.0.0.1:{hs_srv.server_address[1]}"
    try:
        res_warm = competitors.drain_hindsight_operations(
            api_url,
            "exp32-seq",
            timeout_seconds=5.0,
            poll_interval=0.01,
        )
        assert res_warm["settled"] is True
        assert res_warm["active_operations"] == 0
        assert polls["exp32-seq"] >= 2

        res_cold = competitors.drain_hindsight_operations(
            api_url,
            "coding-agent::cold__repo",
            timeout_seconds=5.0,
            poll_interval=0.01,
        )
        assert res_cold["settled"] is True
        assert res_cold["active_operations"] == 0
    finally:
        hs_srv.shutdown()
        hs_srv.server_close()


def test_non_test_python_files_within_600_line_limit():
    """Enforce experiments/AGENTS.md hard limit: no non-test .py file in exp32 exceeds 600 lines."""
    excluded_dirs = {"output", "__pycache__", ".pytest_cache", ".venv"}
    violations: list[tuple[str, int]] = []
    for py_file in sorted(HERE.rglob("*.py")):
        rel = py_file.relative_to(HERE)
        if any(part in excluded_dirs for part in rel.parts):
            continue
        if py_file.name.startswith("test_") or py_file.name.endswith("_test.py"):
            continue
        line_count = len(py_file.read_text(encoding="utf-8").splitlines())
        if line_count > 600:
            violations.append((str(rel), line_count))
    assert violations == [], f"Non-test Python files over 600 lines: {violations}"
