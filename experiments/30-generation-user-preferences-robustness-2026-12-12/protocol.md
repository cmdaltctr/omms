# Experiment 30: robustness and model-scale generalisation of learned user preferences

- **Folder**: `30-generation-user-preferences-robustness-2026-12-12`
- **Record**: [experiment.json](experiment.json) holds category, size and status.
- **Nature**: Exploratory post-hoc robustness and generalisation companion to Confirmatory Experiment 29 (`https://osf.io/jzfpq`). Experiment 29 files, rows and summaries stay strictly read-only.
- **Operator**: the repository owner, with coding-agent supervision
- **Related**: [Experiment 29 report](../29-generation-user-persona-2026-12-08/report.md); [Paper B proposal](../../docs/proposals/paper-b-user-preferences.md)

## 1. Question

Do cross-repository learned user preferences (`Arm P`) still cut violations of standing code-patch and handoff conventions when:

1. **Study A (methodological controls on `claude-sonnet-5-5`):** compared against OMMS's shipped similarity-gated user profile (`Arm U`) and a static oracle injected into the system prompt via the exact same `<user-preferences>` channel (`Arm O_sys`), closing Paper B Section 18 Limitation 3.
2. **Study B (naturalistic messy corrections on `claude-sonnet-5-5`):** learned from varied, casual, conversational developer corrections rather than uniform one-sentence textbook rules, closing Paper B Section 18 Limitation 1.
3. **Study C (Anthropic model-scale sweep):** evaluated on both a smaller fast model (`claude-haiku-5-5`) and a flagship reasoning model (`claude-opus-5-5`) alongside Experiment 29's mid-tier `claude-sonnet-5-5`.

The answer strengthens Paper B's robustness and generalisation sections and checks whether OMMS's product implementation needs any extraction, confirmation or prompt-placement adjustment.

## 2. Hypothesis and exploratory scope

Experiment 29's confirmatory verdict (`H1 PASS`, `12/12`, `p = 0.0004883`) is final and untouched. Experiment 30 is strictly **exploratory post-hoc estimation** with paired 95% sequence bootstrap intervals (`10,000` draws, `seed = 0`) and no confirmatory p-value claims:

- **EA1 (Study A, shipped profile control):** In Block 3 on `claude-sonnet-5-5`, Experiment 29 `Arm P` breaks fewer always-active standing conventions per sequence than `Arm U` (shipped OMMS similarity-gated profile), because shipped profile injection depends on project-memory retrieval hits and similarity filtering.
- **EA2 (Study A, system-prompt oracle control):** In Block 3 on `claude-sonnet-5-5`, `Arm O_sys` (static oracle inside `<user-preferences>` in the system prompt) bounds any prompt-placement difference against Experiment 29's user-prompt `Arm O` and recomputes E4 share of possible gain `(N - P) / (N - O_sys)`.
- **EB1 (Study B, naturalistic messy corrections):** Under conversational, informal Turn 2 corrections on `claude-sonnet-5-5`, `Arm P` still beats repo-scoped `Arm L` in Block 3, while E8 measures how much extraction recall, precision and confirmation speed drop relative to Experiment 29's explicit one-sentence upper bound (`100%` recall, `96.6%` precision).
- **EC1 (Study C, Anthropic model scale):** Across `claude-haiku-5-5` and `claude-opus-5-5`, `Arm P` beats `Arm L` in Block 3, while E8 separates extractor learning errors from coding-model following errors across Haiku 5.5, Experiment 29 Sonnet 5.5 and Opus 5.5.

## 3. What changes, what is measured, what stays fixed

| Study | Manipulated variable | Primary metric | Guardrails | Fixed |
| --- | --- | --- | --- | --- |
| Study A (`144` runs) | `Arm U` (shipped OMMS profile on) and `Arm O_sys` (system-prompt static oracle) vs Experiment 29 Sonnet `N, M, L, P, O` | Block 3 sequence-mean broken standing conventions (7 rules) | E1 cost, E5 SWE-bench pass rate, `user_profiles.db` & `<user_profile>` injection audit | Pi 1.8.0, `claude-sonnet-5-5`, `--thinking medium`, 12 main tasks, 6 repo permutations, textbook corrections |
| Study B (`360` runs) | Naturalistic messy conversational Turn 2 corrections (`N, M, L, P, O`) | Block 3 sequence-mean `P - L` and E8 learning fidelity | E1 cost, E5 SWE-bench pass rate, E6/E7 lifecycle sanity checks | Pi 1.8.0, `claude-sonnet-5-5`, `--thinking medium`, 12 main tasks, 6 repo permutations, deterministic rules |
| Study C (`720` runs) | Coding model scale: `claude-haiku-5-5` (`360`) and `claude-opus-5-5` (`360`, Gate 3 probe gated) across `N, M, L, P, O` | Block 3 sequence-mean `P - L` and E8 learning vs following split | E1 cost, E5 SWE-bench pass rate, E6/E7 lifecycle checks | Pi 1.8.0, `--thinking medium`, 12 main tasks, 6 repo permutations, textbook corrections, DeepSeek extractor |

### Arm details for Study A

- **`Arm U` (shipped OMMS profile):** Loads `container-shell.ts`, OMMS Pi extension and `study-extension.ts` (`STUDY_PERSONA=off`). Scratch `omms.json` switches on OMMS's shipped defaults (`userProfileAnalysisInterval: 10`, `injectProfile: true`, `userProfileAutoCleanupEnabled: false`) and sets `"userEmailOverride": "study-user@example.invalid"` (synthetic RFC-2606 address). Setting `userEmailOverride` is required so `tags.user.userEmail` is truthy inside the isolated scratch `HOME`; in shipped OMMS (`src/core/opening-context.ts` and `src/core/retrieval.ts`), `formatContextForPrompt` skips profile injection when `userId` is null. Profile analysis uses the same vendor-neutral `deepseek/deepseek-v4.1-flash-1017` model via OpenRouter (`< $0.01` total across all 6 sequences; noted as unbilled in `capture_attempts` because shipped OMMS does not log profile-pass tokens there).
- **`Arm O_sys` (system-prompt static oracle):** Loads `container-shell.ts` and `study-extension.ts` with `STUDY_PERSONA=inject_only` over a pre-seeded read-only `user-preferences.md` holding the 8 frozen surviving oracle rules (`p1` to `p8`) under `## Confirmed`. Uses the exact same `selectForInjection`, `<user-preferences>` XML block, system-prompt placement and 400-token cap as `Arm P`, with OMMS off and no user-prompt oracle block.

### Fixed execution settings

- Pi coding agent `1.8.0`, headless, one fresh session per task, `--thinking medium`, tools `read,edit,write,bash,grep,find,ls`.
- Side-call model `openrouter/deepseek/deepseek-v4.1-flash-1017` (`openai-chat` at `https://openrouter.ai/api/v1`).
- Embedding cache warmed once (`Xenova/nomic-embed-text-v1`) and linked read-only into each scratch `HOME`.
- Cached official SWE-bench `linux/amd64` images in Kiri (`DOCKER_HOST=unix:///Users/aizat/.kiri/run/docker.sock`) with `--network none` and `--init`.
- **Workspace cleanup in `finally:`:** Unlike Experiment 29, Experiment 30's runner deletes `<seq_dir>/work/<repo>` in `run_task`'s `finally:` block right after snapshotting Turn 1 and final patches, preventing 26 GB of leftover `/testbed` checkouts from accumulating on disk.

## 4. Data and naturalistic correction bank

- **Tasks (read-only from Experiment 29):** The exact 12 main SWE-bench Verified Python tasks in `../29-generation-user-persona-2026-12-08/tasks.json` (canonical SHA-256 `abc4c51f944942ae25333d8a8632b451bc655e4ebf559a5b985c69b61ac557ea`) across all $3! = 6$ repository permutations.
- **Frozen conventions (read-only from Experiment 29):** The 8 surviving conventions in `preferences-frozen.json` (SHA-256 `ca41ca8e8791a6e49d359db8280723ed6a11fb55aaa781d1908c4f3d13cb9740`): 4 code-patch rules (`documented_regression_test`, `regression_test_prefix`, `aaa_test_comments`, `why_comment`) and 4 message rules (`tested_with`, `summary_block`, `commit_line`, plus `risks_note` reversed at position 7).
- **Naturalistic messy corrections (Study B only):** Stored in `messy-corrections.json` before any Study B turn runs. Each of the 8 surviving conventions and 3 lifecycle events (`one_off_fixme` at pos 2, `one_off_draft` at pos 6, `reverse:risks_note` at pos 7) has 4 varied, casual, conversational developer phrasings (informal phrasing, discourse openers, mild frustration or hedging, abbreviations, and natural paragraph bundling when multiple conventions break together, with zero internal rule IDs or regexes). Variant selection is deterministic via `sha256(f"{repeat}:{position}:{item_id}") % 4`.

## 5. Steps

Run every command from the `omms-chore-exp30-anthropic-robustness` worktree root. Export `DOCKER_HOST="unix:///Users/aizat/.kiri/run/docker.sock"` and confirm Kiri's VM responds (`docker run --rm --platform linux/amd64 --network none swebench/sweb.eval.x86_64.django_1776_django-11133:latest true || kiri start`) before any run. Launch long runs detached (`nohup caffeinate -i python3 -u ... >> output/run.log 2>&1 < /dev/null &` and verify `PPID 1`).

### Budget and scientific execution rules

- **Hard ceilings:** `$165.00` Anthropic (`$11.17` safety buffer below the `$176.17` credit expiring 15 December 2026), `$0.00` Google (strictly zero Google calls), `$1.00` OpenRouter (`$166.00` combined).
- **Gate 2 (approved 2026-12-12):** User approved `Standard` size, Studies A + B + C, verified rate cards, `$165.00` Anthropic / `$0.00` Google / `$1.00` OpenRouter hard caps, and full-loop execution in the next session.
- **Pre-run freeze commit:** Before sending the first paid study turn (beyond a 1-line credential probe), implement and unit-test `messy-corrections.json`, `pi-ext/` (`inject_only` mode), `run.py`, `summarise.py`, `analysis.py`, and `test_exp30.py`, pin `messy-corrections.json` SHA-256 in `plan.json` `frozen`, and commit the complete pre-run plan and harness locally on `chore/exp30-anthropic-robustness`. Record any post-start operational fix as a numbered amendment in `plan.json` `amendments` (stating whether any outcome scores were inspected) and archive any superseded attempt under `output/<attempt>/` before re-running only invalidated cells.
- **Stage 1 (Studies A + B + Study C Haiku + 5-run Opus probe, ~`$36`, ~3.5 to 4 hours):**
  1. Build OMMS (`bun run build`), pass all unit tests, and create the pre-run local freeze commit.
  2. Run one cheap credential probe on Anthropic (`claude-haiku-5-5`) and OpenRouter (`deepseek/deepseek-v4.1-flash-1017`).
  3. Run Study A (`144` Sonnet runs, ~`$9`), Study B (`360` Sonnet runs, ~`$22`), Study C Haiku (`360` Haiku runs, ~`$4`), and the 5-run `claude-opus-5-5` probe (`Repeat 1, position 1` across `N, M, L, P, O`, ~`$1`).
- **Automated results-blind Opus probe check (Gate G2_opus_probe):** Immediately after the 5-run Opus probe (before inspecting any Opus violation scores), compute `projected = spent_so_far + 355 * (mean_opus_probe_usd * 1.25)`. If `projected <= $165.00`, run all `355` remaining Opus runs (`360` total). Else if `spent_so_far + 175 * (mean_opus_probe_usd * 1.25) <= $165.00`, record a results-blind budget fallback amendment in `plan.json` and run the first 3 balanced cyclic permutations (`Repeats 1, 2, 3` = `175` remaining Opus runs, `180` total). Else stop cleanly rather than breaching `$165.00`.
- **Stage 2 (Study C Opus + local Docker grading + reporting):**
  1. Run the approved Study C Opus runs (`~2.5 to 3.5 hours`).
  2. Grade all saved Experiment 30 patches locally in Kiri Docker (`$0`, per-file test reset loop from Amendment A8).
  3. Run `summarise.py`, complete the E8 manual `user-preferences.md` audits for Study B and Study C, write `report.md`, update `experiment.json` and `experiments/EXP_README.md`, archive `output/` (excluding `embedding-cache` and any `*/work`) with verified SHA-256 in `DATA_LOCATIONS.md`, run `bun run ci:local`, push, open PR to `main`, watch all CI checks and reviews to green, merge pinned to tested SHA, and clean up the worktree.

## 6. Analysis and limits

- **Stats level:** `medium` (exploratory paired 6-sequence means, 95% paired sequence bootstrap intervals over `10,000` draws with `seed = 0`, win/loss/tie counts, Cohen's `d_z`; no confirmatory p-values).
- **Study A contrasts:** Paired `P (Exp 29) - U`, `U - M (Exp 29)`, `P (Exp 29) - O_sys`, `O_sys - O (Exp 29)`, recomputed E4 `(N - P) / (N - O_sys)`, plus `Arm U` `user_profiles.db` learned-item counts vs `<user_profile>` prompt-injection counts.
- **Study B contrasts:** Full 5-arm analysis (`P - L`, early `9-10` vs late `11-12`, `P - M`, `P - O`, E1 to E8) plus direct comparison of Study B E8 learning recall, precision and confirmation timing against Experiment 29 Sonnet (`100%` recall, `96.6%` precision).
- **Study C contrasts:** Separate 5-arm analyses for `claude-haiku-5-5` and `claude-opus-5-5` plus a 3-tier Anthropic scale synthesis (`Haiku 5.5` vs `Exp 29 Sonnet 5.5` vs `Opus 5.5`) across Block 3 `P - L`, E1 cost ratios/deltas, E4 share of oracle gain, E5 SWE-bench pass rates, and E8 learning-vs-following failure splits.
- **Limits to state in `report.md`:** Exploratory post-hoc follow-up (not preregistered on OSF); Anthropic coding models only (Google credit exhausted); Study A pairs new `U`/`O_sys` runs temporally after Experiment 29's Sonnet runs on identical pinned tasks and settings; Study B messy phrasings are still scripted developer feedback rather than human-in-the-loop sessions; Pi `1.8.0` and Python repositories only.
