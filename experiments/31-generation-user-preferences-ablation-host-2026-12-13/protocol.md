# Experiment 31: mechanism ablation and second-host generalisation of learned user preferences

- **Folder**: `31-generation-user-preferences-ablation-host-2026-12-13`
- **Record**: [experiment.json](experiment.json) holds category, size and status.
- **Nature**: Exploratory post-hoc mechanism ablation and second-host generalisation companion to Confirmatory Experiment 29 (`https://osf.io/jzfpq`) and Exploratory Experiment 30. Experiment 29 and Experiment 30 files, archives and summaries stay strictly read-only.
- **Operator**: the repository owner, with coding-agent supervision
- **Related**: [Paper B concluding proposal](../../docs/proposals/paper-b-conclusion-user-preferences.md) (locked v1.2); [Experiment 29 report](../29-generation-user-persona-2026-12-08/report.md); [Experiment 30 report](../30-generation-user-preferences-robustness-2026-12-12/report.md)

## 1. Question

Do learned cross-repository user preferences retain their gains when decomposed into mechanism components and tested on a second commercial coding host?

1. **Study D (mechanism ablation on Pi `1.8.0`, `216` live `claude-sonnet-5-5` runs):** How do 1-session confirmation (`P_c1`) and unconditional shipped OMMS `<user_profile>` injection (`U_always`) compare against a concurrent same-day `P_ref` baseline?
2. **`ED3` (offline 3-mode paired stochastic guard replay):** Does structural quote, fence, and blockquote stripping with prompt framing (`strip_only`) stop pasted-issue false retirements across all `30` archived Arm `P` sequences while preserving cue-free reversals on a 24-item diagnostic stress test?
3. **Study E (second coding host generalisation on Claude Code `2.1.346` `--bare`, `144` live `claude-sonnet-5-5` runs):** Does user-scoped `user-preferences.md` (`P_cc`) cut Block 3 standing convention violations relative to repo-scoped `L_cc` across all `6` balanced repository permutations?

## 2. Hypothesis and exploratory scope

Experiment 29's confirmatory verdict (`H1 PASS`, `12/12`, `p = 0.0004883`) stands untouched. Experiment 31 is strictly exploratory post-hoc estimation (`stats: "medium"`).

- **`ED1` (`P_c1` vs concurrent `P_ref`):** Setting `confirm_after_sessions = 1` speeds up Block 1 compliance at positions `2` to `4` but promotes `one_off_fixme` (`pos=2`) and `one_off_draft` (`pos=6`) into `## Confirmed`, raising downstream leakage in clean Block 3 repositories. Scope boundary: each pinned SWE-bench task edits a different file, so `ED1` tests the 1-vs-2 session confirmation threshold and downstream leakage damage rather than same-file repeats.
- **`ED2` (`U_always` vs concurrent `P_ref` and historical Study A `U`):** Removing empty-retrieval gating by calling shipped `dist/` `formatContextForPrompt` with `{ results: [] }` when retrieval is empty recovers only part of the gap against `P_ref`, leaving most of the deficit to non-gating profile design (selection caps, one-per-category dedup, background framing, 10-prompt batch interval, and lack of confirm/retire gates). Concurrent `P_ref - U_always` is the primary contrast; `U_always - U` is a temporally confounded secondary contrast paired with the same-day observational within-Study-A split (`4.688` injected vs `6.750` gated-out).
- **`ED3` (3-mode paired stochastic replay + 24-item diagnostic stress test):** `strip_only` removes archived pasted-issue false retirements while preserving the `12` cue-free reversals in `heldout-reversals.json` that PR #357's `REVERSAL_CUE` regex (`full`) blocks. If so, Paper B and post-study OMMS integration recommend `strip_only`.
- **`EE1` (`P_cc` vs `L_cc` on Claude Code `2.1.346` `--bare`):** `P_cc` reduces Block 3 violations relative to `L_cc` while preserving SWE-bench Verified pass rates. Scope boundary: `--bare` disables settings and plugin hooks for zero host contamination, so Study E injects `<omms-retrieval>` and `<user-preferences>` via `--append-system-prompt` and runs bash through a container-only MCP tool, testing Claude Code's system prompt, tool loop, and session-resume engine rather than OMMS's shipped hook wrapper end-to-end.

## 3. What changes, what is measured, what stays fixed

| Study | Manipulated variable | Primary metric | Guardrails | Fixed |
| --- | --- | --- | --- | --- |
| Study D (`216` runs) | `P_ref` (`confirmAfter=2`), `P_c1` (`confirmAfter=1`), `U_always` (`STUDY_PROFILE_ALWAYS=on`) | Block 3 paired violations (`7` standing rules) and Block 1 speed vs leakage | E1 cost, E5 SWE-bench pass rate, E6/E7 lifecycle, `U_always` profile audit | Pi `1.8.0`, `claude-sonnet-5-5`, `--thinking medium`, `12` main tasks, `6` repo perms, textbook Turn 2, `STUDY_PERSONA_GUARD=off` |
| `ED3` replay (offline) | Guard mode: `off` vs `strip_only` vs `full` | False-retirement rate and true-reversal recall (95% Wilson CIs) | `100%` call-slice reconstruction and `30/30` byte-exact `user-preferences.md` | `30` archived Arm `P` sequences (`536` calls), `24`-item `heldout-reversals.json`, DeepSeek V4.1 Flash |
| Study E (`144` runs) | `L_cc` (per-block preferences) vs `P_cc` (user-scoped preferences) | Block 3 paired `P_cc - L_cc` (`7` standing rules) | E1 cost, E5 SWE-bench pass rate, E6/E7 lifecycle, E8 `user-preferences.md` + `bash-commands.jsonl` audit | Claude Code `2.1.346` `--bare` under `env -i`, `claude-sonnet-5-5`, `--effort medium`, `12` main tasks, `6` repo perms, textbook Turn 2 |

### Isolation and shipped-code boundaries

- Zero edits to `src/`, `web/`, `tests/`, `hooks/`, or `package.json`.
- `U_always` calls OMMS's built `dist/services/context.js` (`formatContextForPrompt`) and `dist/core/retrieval.js` (`wrapRetrievalSection`) directly from `pi-ext/study-extension.ts` whenever incoming `userProfileChars === 0`.
- Study E launches `claude -p --bare --disable-slash-commands` under `env -i` with a strict allowlist (`PATH`, scratch `HOME`, `XDG_*`, `ANTHROPIC_API_KEY`, `DISABLE_AUTOUPDATER=1`, `TMPDIR`), canonicalises task checkouts under `/Users/Shared/exp31-cc-scratch/cc-<arm>-r<rep>/work/<repo>` with zero `.git`, `.claude`, `.opencode`, `CLAUDE.md`, or `AGENTS.md` ancestors up to `/`, mounts `-v {real_work}:/testbed` and `-v {real_work}:{real_work}` on `--network none` Kiri containers, blocks host `Bash` via `--tools Read,Edit,Write,Glob,Grep` (under `--bare` `CLAUDE_CODE_SIMPLE=1`, exposing `[Read, Edit]` plus the single container-only MCP server `container` / `mcp__container__Bash`, with empty `init_skills` and zero non-builtin plugins), enforces `--settings` `permissions.deny` using `//` root-anchored absolute paths on `<state_root>/**` and `/Users/aizat/**` plus `--permission-prompts none`, and runs shipped `dist/services/hooks/claude-hook-api.js` (`handleClaudeRetrieve`, `startClaudeCodeWorker`, `handleClaudeCapture`, `whenClaudeCaptureIdle`) plus `persona-core.ts` (`confirmAfter: 2`, `requireDisjointFiles: true`) at the end of every turn.
- Every task deletes its checkout directory in `run_task`'s `finally:` block.

## 4. Data and diagnostic stress bank

- **Tasks and frozen conventions (read-only from Experiment 29):** `../29-generation-user-persona-2026-12-08/tasks.json` (canonical SHA-256 `abc4c51f944942ae25333d8a8632b451bc655e4ebf559a5b985c69b61ac557ea`), `preferences.json` (`61897587cae7c5a2981d5de73886472ea2f72dd2c92d9925a988838eb8abc6cc`), and `preferences-frozen.json` (`ca41ca8e8791a6e49d359db8280723ed6a11fb55aaa781d1908c4f3d13cb9740`).
- **Archived sequences (read-only):** Experiment 29 archive `exp29-output-main-complete.tgz` (`12` Arm `P` sequences) and Experiment 30 archive `exp30-output-complete.tgz` (`18` Arm `P` sequences plus `6` Study A Arm `U` sequences).
- **24-item `ED3` diagnostic stress bank (`heldout-reversals.json`):** `12` idiomatic cue-free indirect reversals of `risks_note` verified `0/12` on `REVERSAL_CUE` plus `12` quoted, fenced, and `<issue>` bug-report distractors containing `REVERSAL_CUE` tokens (`12/12` raw, `0/12` stripped). Reported transparently as a vocabulary-boundary stress test, not an organic sample.

## 5. Steps

Run every command from `../omms-chore-exp31-ablation-host` with `DOCKER_HOST="unix://$HOME/.kiri/run/docker.sock"` and Python via `uv run --project experiments --no-sync python`.

1. **Build and freeze:** Install frozen deps, run `bun run build`, pass all Bun and pytest unit tests, pass `run.py ed3-replay --verify-only`, pin `heldout-reversals.json` SHA-256 in `plan.json`, and commit the pre-run freeze locally after user approval.
2. **Gate 0 (Anthropic balance check):** Confirm live Anthropic Console balance covers `$25` to `$40` (ask if below `$45`) before `2026-12-15`. Hard ceilings: `$65.00` Anthropic, `$0.00` Google, `$2.00` OpenRouter.
3. **Priority 1 gates (`G0_smoke` and `ED3` replay):** Run `run.py g0-smoke` (`< $0.50`, verifying all isolation and sentinel checks in `output/smoke-isolation.json`) and `run.py ed3-replay --resume` (`~$0.40` to `$0.55` OpenRouter). Halt on any gate failure.
4. **Priority 2 (Study D):** Run `run.py run --stage study_d --resume` (`216` Pi Sonnet runs) detached under `nohup caffeinate -i`.
5. **Priority 3 (`G1_cc_cost` and Study E):** Run `run.py run --stage cc_probe --resume` (`4` probe runs), evaluate `run.py cc-cost-decision --apply-amendment` results-blind, and run `run.py run --stage study_e --resume` (`144` full runs or `72`-run 3-repeat fallback, or clean stop).
6. **Grade, summarise, audit, and archive:** Run `run.py grade --workers 2 --resume` (`$0` local Kiri Docker), `summarise.py`, manual E8 audits, write `report.md`, mark `experiment.json` and `EXP_README.md` row 31 as done, archive `output/` (excluding `embedding-cache` and any `*/work`) with verified SHA-256 in `DATA_LOCATIONS.md`, and pass `bun run ci:local`.

## 6. Analysis and limits

- **Small-sample statistical discipline:** For every `N = 6` contrast report mean sequence difference, min-max sequence range, exact `6`-sequence win/tie/loss counts, 95% paired sequence bootstrap CI (`10,000` draws, `seed = 0`), and paired `t`-interval, suppressing or footnoting Cohen's `d_z` whenever between-sequence `SD < 0.25`. For any `N = 3` fallback report only mean difference, min-max range, and exact `3`-sequence win/tie/loss counts without bootstrap or `t`-intervals.
- **`ED3` statistics:** Paired false-retirement rates and true-reversal recall with 95% Wilson intervals across `off`, `strip_only`, and `full`, noting the `!anyKnownNamed` pass-through loophole in PR #357's `guardContradictions`.
- **Limits to state in `report.md`:** Exploratory post-hoc estimation; scripted Turn 2 corrections; deterministic observable conventions on Python SWE-bench repositories; distinct-file tasks cannot live-test same-file repeat tie-breaking; Study E tests Claude Code `--bare` via `--append-system-prompt` and container MCP rather than OMMS's shipped hook wrapper end-to-end.
