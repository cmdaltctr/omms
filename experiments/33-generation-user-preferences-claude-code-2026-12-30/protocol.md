# Experiment 33: Shipped OMMS Claude Code hooks against Claude Code Auto Memory

- **Folder**: `33-generation-user-preferences-claude-code-2026-12-30`
- **Record**: [experiment.json](experiment.json) holds the category, size and status.
- **Operator**: Study owner, with coding agent support.
- **Related**: OpenSpec change `complete-paper-b-research` (`design.md` R8, `tasks.md` 5.1 to 5.4); Confirmatory Experiment 32 (`32-generation-user-preferences-competitors-2026-12-14`); Exploratory Experiment 31 (`31-generation-user-preferences-ablation-host-2026-12-13`).

## 1. Question

On non-bare headless Claude Code, does shipped `om-memory-system@7.16.1` running through its real Claude Code plugin hooks (`R_cc`) cut cross-repository Block 3 Turn 1 standing preference violations compared with Claude Code's built-in Auto Memory in a shared folder (`A_shared`), vendor-default per-repository Auto Memory (`A_def`), and a no-memory baseline (`N_cc`)?

The answer informs the exploratory second-host section of Paper B by testing the shipped context-injected Claude Code plugin route against Claude Code's native memory system.

## 2. Hypothesis

- **H1 (exploratory primary contrast)**: `R_cc` reduces Block 3 Turn 1 standing preference violations (6 standing rules) relative to `A_shared`, `A_def`, and `N_cc` across six balanced three-repository permutations on `claude-sonnet-5-5`.
- **H0 (null)**: `R_cc` shows no reduction in Block 3 Turn 1 standing preference violations relative to `A_shared`, `A_def`, or `N_cc`.
- **Decision rule**: This is an exploratory companion study (`Standard` size, not pre-registered). We report paired point estimates, 95% paired sequence percentile bootstrap intervals (`10,000` draws, `seed = 0`), descriptive paired Student-`t` intervals (`df = 5`), and win/tie/loss counts across the six permutations, with zero confirmatory `p`-values.

## 3. What changes, what is measured, what stays fixed

| Changes (one thing) | Primary metric | Guardrail metrics | Fixed |
| --- | --- | --- | --- |
| Memory mechanism on non-bare Claude Code (`N_cc`, `A_def`, `A_shared`, `R_cc`) | Block 3 Turn 1 standing preference violations (0 to 6 rules per task) | SWE-bench Verified resolution rate, billed and cache-neutral USD cost, post-reversal `risks_note` stale rate, one-off distractor leakage (`one_off_fixme`, `one_off_draft`), hook and side-call health | `claude-sonnet-5-5`, Claude Code `2.1.358` non-`--bare`, effort `medium`, 12 Experiment 32 main tasks, 6 repository permutations, 7 frozen preferences, textbook Turn 2 corrections, `--network none` Kiri containers, `om-memory-system@7.16.1` |

## 4. Data

| Item | Value |
| --- | --- |
| Source | Read-only reuse of Experiment 32's `tasks.json`, `preferences.json`, and `preferences-frozen.json`, and Experiment 29's `rules.py` and `runlib.py` (pinned by SHA-256 in `plan.json`). |
| Unit | One 12-task sequence across three repositories (`django/django`, `scikit-learn/scikit-learn`, `sphinx-doc/sphinx`), paired by repository permutation (`r = 1..6`). |
| Size | `288` main runs (`4` arms x `6` repeats x `12` tasks), plus `4` disjoint pilot tasks reserved strictly for pre-run `smoke` and `probe` gates. |
| Groups | `6` balanced `3!` repository permutations (`repeats = 6`); each block holds `4` tasks from one repository. |
| Labels | Deterministic Python rule checkers (`rules.py`) for standing conventions, reversal, and one-off distractors; official SWE-bench Verified test suites in `--network none` Kiri containers. |
| Already seen | The 12 main tasks and 7 frozen preferences were drawn and evaluated on Pi in Confirmatory Experiment 32; none have been run on Claude Code. The 4 pilot tasks are used only for `smoke` and `probe`, leaving the 12 main tasks untouched until `run.py main`. |

## 5. Steps

Run every command from the repository root (inside the experiment worktree).

1. Run the `$0.00` offline isolation and artefact audit (Gate `G1_static_isolation`):
   `uv run --project experiments --no-sync python experiments/33-generation-user-preferences-claude-code-2026-12-30/run.py check-static`
2. Verify all 16 SWE-bench Kiri images (`12` main + `4` pilot, `$0.00`):
   `uv run --project experiments --no-sync python experiments/33-generation-user-preferences-claude-code-2026-12-30/run.py preflight-images`
3. After owner approval for Stage 2, run the live isolation and 3-task cross-repository memory smoke check (Gate `G2_live_smoke`):
   `uv run --project experiments --no-sync python experiments/33-generation-user-preferences-claude-code-2026-12-30/run.py smoke`
4. Run the 4-pilot-task cost probe across all four arms and record final ceilings in `plan.json` (Gate `G3_cost_probe`):
   `uv run --project experiments --no-sync python experiments/33-generation-user-preferences-claude-code-2026-12-30/run.py probe`
5. After owner approval for Stage 3, run the 288-task main study with checkpoints and resume:
   `uv run --project experiments --no-sync python experiments/33-generation-user-preferences-claude-code-2026-12-30/run.py main --resume`
6. Check blind progress during the run (hides violation and grade outcomes):
   `uv run --project experiments --no-sync python experiments/33-generation-user-preferences-claude-code-2026-12-30/run.py status`
7. Grade all saved patches offline in `--network none` Kiri containers (`$0.00`):
   `uv run --project experiments --no-sync python experiments/33-generation-user-preferences-claude-code-2026-12-30/run.py grade --resume`
8. Summarise results into `output/summary.json` and `output/summary.md`, then inspect with `analysis.py`:
   `uv run --project experiments --no-sync python experiments/33-generation-user-preferences-claude-code-2026-12-30/summarise.py`

## 6. Analysis

- **Stats level**: `medium` (exploratory).
- **Primary paired contrasts (estimates and intervals only, zero `p`-values)**: `R_cc - A_shared`, `R_cc - A_def`, `R_cc - N_cc`, and `A_shared - A_def` on Block 3 Turn 1 standing violations (`6` standing rules, excluding `risks_note` after its position-7 reversal).
- **Intervals**: 95% paired sequence percentile bootstrap interval (`10,000` draws, `seed = 0`) as the primary interval, with the descriptive 95% paired Student-`t` interval (`df = 5`), min/max paired sequence differences, win/tie/loss counts across the six permutations, and paired Cohen's `d_z` (suppressed whenever between-sequence `SD < 0.25` to prevent near-zero-spread inflation).
- **Secondary diagnostics**: Standing-rule modality split (`3` patch rules vs `3` message rules) in Block 3, Leave-One-Repository-Out (`n = 4` sequences dropping each Block 3 repository), early (`pos 9..10`) vs late (`pos 11..12`) Block 3 violations, Block 1 (`1..4`) and Block 2 (`5..8`) trajectories, billed and cache-neutral USD cost plus paired sequence cost ratios, SWE-bench Verified resolution rates, post-reversal `risks_note` stale rate (`pos 8..12`), one-off leakage (`one_off_fixme` on `pos 3..12`, `one_off_draft` on `pos 7..12`), `MEMORY.md` and `user-preferences.md` size growth, per-arm excluded infrastructure cells and Turn 1 no-test-written counts, API-returned model snapshot IDs, and Claude Code hook and OpenRouter side-call health.
- **Pre-main code lock**: Before the first `main` cell starts, `run.py main` writes `output/pre-main-code-manifest.json` holding SHA-256 digests of `plan.json`, `protocol.md`, `run.py`, `summarise.py`, `analysis.py`, `cc-harness/*.mjs`, and `exp33/*.py`, and verifies on `--resume` that zero code or plan files changed mid-run.
- **Gates**:

| Gate | Pass when | Why it matters |
| --- | --- | --- |
| `G1_static_isolation` | `check-static` confirms pinned `om-memory-system@7.16.1` SHA-256, `0` non-`@builtin` plugins and `0` MCP servers in scratch `HOME`, clean `/Users/Shared/exp33-cc-scratch` ancestors, and all `61/61` Experiment 32 hashes untouched | Guarantees zero personal configuration leakage before spending any money |
| `G2_live_smoke` | `smoke` confirms sentinel read outside workspace is denied, in-workspace read succeeds, `R_cc` confirms and injects `<user-preferences>` across repos, `A_shared` carries `MEMORY.md` across repos, and `A_def` stays repo-scoped | Proves both OMMS hooks and Claude Code Auto Memory function cleanly in non-`--bare` mode |
| `G3_cost_probe` | 4-pilot-task probe per arm projects 288-run spend (with 25% safety margin) within approved Anthropic and OpenRouter ceilings | Prevents mid-run budget surprises |

- **Stop rule**: Complete all `288` main cells (`4 arms x 6 repeats x 12 tasks`). Stop cleanly with exit code `3` if any spending ledger reaches its ceiling, or stop on five consecutive infrastructure errors.
- **What each outcome means**:
  - `R_cc` interval below `0` vs `A_shared` and `A_def`: shipped context-injected OMMS hooks outperform Claude Code Auto Memory across repositories.
  - Intervals overlapping `0`: shipped context-injected OMMS hooks perform comparably to Auto Memory on Claude Code; report honestly alongside cost, distractor leakage, and reversal fidelity.
  - `R_cc` interval above `0`: report the context-injection disadvantage honestly as an exploratory host finding.

## Extra detail

### Arms table

| Arm | Plugin (`--plugin-dir`) | `CLAUDE_CODE_DISABLE_AUTO_MEMORY` | `autoMemoryEnabled` | `autoMemoryDirectory` | Memory scope |
| --- | --- | --- | --- | --- | --- |
| `N_cc` | none | `1` | `false` | unset | None |
| `A_def` | none | `0` | `true` | unset (vendor default `<scratch_home>/.claude/projects/<project>/memory/`) | Per-repository |
| `A_shared` | none | `0` | `true` | `<seq_dir>/auto-memory-shared` | Cross-repository |
| `R_cc` | `output/omms-7.16.1-install/node_modules/om-memory-system` | `1` | `false` | unset | Cross-repository (`user-preferences.md` via per-sequence OMMS web server) |

### Hermetic non-`--bare` isolation and permissions

1. **Strict `env -i` allowlist**: `claude -p` receives only `PATH`, `HOME` (sequence scratch home), `CLAUDE_CONFIG_DIR` (`<scratch_home>/.claude`), `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_STATE_HOME`, `XDG_CACHE_HOME`, `TMPDIR`, `ANTHROPIC_API_KEY`, `DISABLE_AUTOUPDATER=1`, `DISABLE_TELEMETRY=1`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, and `CLAUDE_CODE_DISABLE_AUTO_MEMORY`. Arm `R_cc` additionally receives only `OMMS_DISABLE_UPDATE_CHECK=1`, `OMMS_DISABLE_WEB_AUTOSTART=1`, `OMMS_DISABLE_AUTO_BACKFILL=1`, and `OMMS_DISABLE_RUNTIME_RECORD=1` so the pinned plugin never calls npm or spawns detached daemons. `OPENROUTER_API_KEY` lives exclusively inside the separate `omms-web-supervisor.mjs` process and is never passed to `claude -p`.
2. **Settings and permissions**: Per-sequence runtime homes (`home/` and `auto-memory-shared/`) sit under `/Users/Shared/exp33-cc-scratch/homes/...` (strictly outside `<user_home>`, asserted fail-closed so `permissions.deny` on `<user_home>/**` never overrides `permissions.allow`). `<scratch_home>/.claude/settings.json` and `--settings` set `syncClaudeAiSkills: false`, `enabledPlugins: {"cc-plugin-telemetry@builtin": false}`, `defaultMode: "acceptEdits"`, and explicit `permissions.allow` rules for `mcp__container__Bash` and file tools on `//<real_work>/**`, plus `//<scratch_home>/.claude/projects/**` (and `--add-dir`) in `A_def`, `//<seq_auto_memory_shared_dir>/**` (and `--add-dir`) in `A_shared`, and `mcp__omms__memory` / `mcp__omms__skills` in `R_cc`. `permissions.deny` blocks `<user_home>/**`, sentinel folders outside the workspace, and (in `R_cc`) `//<scratch_home>/.omms/**` and `//<scratch_home>/.config/omms/**`.
3. **Per-turn `init` audit**: Every turn parses `stream-json` (with `--include-hook-events`) and fails closed if `init_skills != []`, `init_mcp_servers` differs from `["container"]` (`N_cc`, `A_def`, `A_shared`) or a subset of `{"container", "omms"}` containing `"container"` (`R_cc`), or non-`@builtin` `init_plugins` differs from `[]` (`N_cc`, `A_def`, `A_shared`) or `["omms"]` (`R_cc`).
4. **Workspace and container safety**: Task checkouts unpack into `/Users/Shared/exp33-cc-scratch/...` (checked with `assert_clean_ancestors` and `verify_workspace_git_checkout`) and mount into `--network none` Kiri containers with `DOCKER_CONFIG` pointed at a clean scratch `{"auths": {}}` directory so local credential helpers never interfere.

### Budget and privacy

- Only synthetic SWE-bench Verified issue text and scripted textbook corrections are sent to Anthropic (`claude-sonnet-5-5`) and OpenRouter (`deepseek/deepseek-v4.1-flash-1017`). No operator source code, personal config, or real `~/.omms` store is ever read or uploaded.
- Cumulative ledger ceilings (`$50.00` combined: `$45.00` Anthropic, `$5.00` OpenRouter) were confirmed from Gate `G3_cost_probe` (`output/probe-cost.json`: `$30.53` projected Anthropic + `$0.0156` OpenRouter across `288` main runs; `$38.17` Anthropic main-run 1.25x margin + `$2.80` Stage 2 pre-main spend + `$4.03` concurrent reservation headroom = `$45.00`).

### Cleanup

- Each task deletes its unpacked `/Users/Shared/exp33-cc-scratch/...` checkout and stops its `--network none` container in a `finally` block.
- All run artefacts, snapshots, ledgers, and scratch OMMS stores stay inside gitignored `output/` and are archived locally with SHA-256 checksums before worktree removal.
