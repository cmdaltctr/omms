# Do learned user preferences carry across repositories in AI coding agents?

> **Historical pre-registration proposal record (frozen 2026-12-11).** This v3.1 document is preserved as the pre-freeze design proposal (`6a02654aa8d3690fa0b1d06f8f9b488e6235e154`), registered on OSF at `https://osf.io/jzfpq` on `2026-12-11T14:34:37Z` (with post-freeze operational Amendments A7 and A8 approved on OSF on `2026-12-12T18:33:36Z`; confirmatory results in [`experiments/29-generation-user-persona-2026-12-08/report.md`](../../experiments/29-generation-user-persona-2026-12-08/report.md)). Only H1 and E1–E8 in [`preregistration.md`](../../experiments/29-generation-user-persona-2026-12-08/preregistration.md) are registered confirmatory estimands. Subsequent unregistered exploratory studies are specified separately in [`paper-b-followup-user-preferences.md`](./paper-b-followup-user-preferences.md) (Experiment 30: Studies A, B and C) and [`paper-b-conclusion-user-preferences.md`](./paper-b-conclusion-user-preferences.md) (Experiment 31: Studies D and E).

Status: research proposal, version 3.1 (updated 2026-12-09 after pre-freeze methodological review and 4-patch / 4-message construct rebalance, Amendments A5 and A6). It replaces the November draft and version 2 of Paper B. It stands alone without Paper A's harness, cost ledger or task windows. The governing pre-freeze files ([preregistration.md](../../experiments/29-generation-user-persona-2026-12-08/preregistration.md), [protocol.md](../../experiments/29-generation-user-persona-2026-12-08/protocol.md), [plan.json](../../experiments/29-generation-user-persona-2026-12-08/plan.json) and the Experiment 29 scripts) are synced to Amendment A6 and remain unfrozen until final collaborator sign-off and OSF deposit before any main run starts. The build is the archived OpenSpec change `add-persona-study-experiment` (folder and internal helper scripts keep the earlier `persona` prefix for repository continuity; the mechanism, Markdown file `user-preferences.md`, and prompt tag `<user-preferences>` all use **learned user preferences**).

## 1. The paper in one page

**Question.** A developer corrects a coding agent on explicit code-patch and handoff-formatting conventions: "add a documented regression test", "name new regression tests `test_regression_*`", "mark test stages with `# Arrange`, `# Act`, and `# Assert`", "state the test command you ran on a `Tested with:` line". Any memory or preference store scoped to one project resets when the developer opens a different repository, forcing repeated corrections in every codebase. Does a small user-level preference file (`user-preferences.md`), learned from normal corrections, carry those conventions into a new repository compared with the exact same preference file stored per repository (`Arm L`) and project-scoped episodic memory (`Arm M`)? What does it cost?

**Why cross-repository preference transfer instead of task resolution.** Repository-level and cross-domain memory for bug-fix resolution is already active ground: _VibeMemBench_ (arXiv 2609.23570) found 11 of 12 memory-agent pairings failed to beat no memory on real repository tasks; _MemDev-Bench_ (arXiv 2610.27524) found mixed editing gains offset by misapplied memories breaking solvable tasks; _REM_ (arXiv 2610.27377) lifted resolution from 24.9% to 27.6% at 17% lower cost through lifecycle gating; _CoReMem_ (arXiv 2611.17316) lifted resolution from 21.0% to 25.7% with a trained memory selector; and _Memory Transfer Learning_ (arXiv 2604.14004) showed +3.7% cross-domain gain across six coding benchmarks by transferring problem-solving meta-knowledge. Those studies measure task-solving accuracy. They leave a separate everyday question unmeasured: whether developer code-testing, inline-documentation and handoff conventions learned from corrections carry across repository switches without re-teaching every project.

**What is under test.** A learned, user-editable, lifecycle-gated preference file (`user-preferences.md`, injected inside `<user-preferences>` tags). It is a short list of conventions the developer can read, edit and delete. Each item has a state (candidate, confirmed or retired) and evidence. Items are learned from what the user writes in normal corrections. Confirmed items are added to the agent's prompt on every task up to a 400-token budget. Scoping `user-preferences.md` per repository (`Arm L`) versus at user level (`Arm P`) isolates cross-repository carry-over while holding the extraction, confirmation and injection mechanism constant. The prototype is built for this study as an extension for the Pi coding agent and makes no change to shipped OMMS code.

**Arms.**

| Arm                        | What it is                                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| N. No memory               | Pi with no memory system (violation floor).                                                                             |
| M. Project memory          | Pi with OMMS as shipped, project-scoped episodic retrieval memory only.                                                 |
| L. Repo-scoped preferences | Arm M plus `user-preferences.md` stored per repository, resetting at each repository switch (primary H1 control).       |
| P. User-scoped preferences | Arm M plus `user-preferences.md` stored at user level, carrying confirmed preferences across repository switches.       |
| O. Static oracle           | No memory. Every initial surviving preference is written into every task prompt (adherence ceiling and its token cost). |

**Design.** One sequence is 12 real issues from SWE-bench Verified: 4 from Django, 4 from scikit-learn, 4 from Sphinx, with two repository switches. A scripted user sends at most one correction per task. Deterministic rules over the patch and the final message decide which conventions the first answer broke. Two coding models from two providers (`claude-sonnet-5-5` on Anthropic and `gemini-4-hydrogen` on Google), 5 arms, and 6 repeats covering all $3! = 6$ repository permutations give **720 main task runs** (360 per model; 12 independent paired `(P, L)` sequences across the two model strata).

```mermaid
flowchart LR
  subgraph S["One 12-task sequence (6 repeats covering all 3! = 6 repo permutations)"]
    B1["Block 1: Repo A (Tasks 1 to 4)"] --> SW1["Switch repository"]
    SW1 --> B2["Block 2: Repo B (Tasks 5 to 8)"]
    B2 --> SW2["Switch repository"]
    SW2 --> B3["Block 3: Repo C (Tasks 9 to 12) - Primary test H1 (P vs L)"]
  end

  M["Arm M (Project retrieval memory): resets at each switch"] -.-> SW1
  L["Arm L (Project memory + repo-scoped user-preferences.md): resets at each switch"] -.-> SW2
  P["Arm P (Project memory + user-scoped user-preferences.md): carries across switches"] --> B3
  O["Arm O (Static oracle): all initial rules pasted into every prompt, including stale ones"] -.-> B3
```

**What the paper claims.** A controlled evaluation of cross-repository carry-over for a learned, state-tracked user preference file in a coding agent: five arms separating mechanism (`L vs M`) from cross-repository transfer (`P vs L`) between a no-memory floor (`N`) and a static oracle ceiling (`O`), six balanced repository permutations (720 runs, 12 independent sequence pairs), sequence-level model-stratified permutation inference, deterministic patch and message grading, tool-log verification of claimed test runs, local SWE-bench pass-rate grading, exact token-tier cost accounting, and two coding models from different providers (`claude-sonnet-5-5` and `gemini-4-hydrogen`, with vendor-neutral `deepseek/deepseek-v4.1-flash-1017` via OpenRouter for capture and preference extraction). Commercial tools such as Visual Studio Copilot "memories" and VS Code Copilot user-scoped memories already store preferences across workspaces, yet no controlled evaluation of their cross-repository transfer or cost has been published (section 13).

**Honest labels.** The user is simulated. The surviving construct covers explicit code-patch and handoff-formatting conventions (4 code-patch conventions and 4 message-structure conventions, so 4 of the 7 standing H1 conventions test Python code and test-file edits), and explicit one-sentence corrections make extraction fidelity (E8) a best case. Sonnet recalls several benchmark fixes from few tool turns, which is documented from pre-freeze local grading and tool-log audits. Sequence-level inference across 12 paired sequences detects medium-to-large effects ($d_z \ge 0.90$ at 80% power). Each point is stated upfront in the paper's scope and limitations.

## 2. What changed from the November draft and pre-freeze review

| Earlier draft                                    | Version 3.1 (pre-freeze Amendments A5 and A6)                                   | Why                                                                                                                        |
| ------------------------------------------------ | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Depends on Paper A's harness, ledger and windows | Stands alone on Pi only                                                         | Paper A's task-memory question was covered by recent preprints (section 13); Pi waits for capture before process exit.     |
| One model                                        | Two models across two providers (`claude-sonnet-5-5`, `gemini-4-hydrogen`)      | Tests cross-provider generality with vendor-neutral `deepseek/deepseek-v4.1-flash-1017` (OpenRouter) for side calls.       |
| 4 arms (`P vs M` in Block 3 as H1)               | 5 arms (`N, M, L, P, O`), with Block 3 `P vs L` as primary H1                   | Pre-freeze check showed Arm M rarely recalls conventions even inside one repo; Arm L isolates cross-repo carry-over.       |
| 3 repeats, task-level sign-flip ($n = 12$/model) | 6 balanced $3!$ repeats (720 runs), pooled sequence-level sign-flip ($N = 12$)  | Tasks 9 to 12 in one sequence share one learned file; testing sequence means across 12 independent pairs fixes clustering. |
| 10 fixed preferences (or 2 patch + 6 message)    | Pool of 18, pilot-filtered to 8 balanced conventions (4 code-patch, 4 message)  | Keeps >50%-broken filter while ensuring 4 of 7 standing H1 rules require real Python code and test-file edits (A6).        |
| Cost ratios only; `Tested with:` label only      | Cache-neutral + billed cost (ratios & deltas); tool-log audit of `Tested with:` | Concurrent workers share irregular cache state, and Sonnet recalls fixes in ~3 turns (`10/12` pass, `1/12` test runs).     |
| E6 `P - O` interval and E7 as open outcomes      | E6 and E7 reported as descriptive lifecycle sanity checks                       | Arm O is static by design and single-occurrence candidates cannot pass a 2-session gate unless merged by extraction error. |

## 3. Hypotheses and tests

**RQ1, carry across repositories.** Does a user-level learned preference file (`Arm P`) cut violations of explicit code-patch and handoff-formatting conventions after moving to a new repository, compared with the same preference file scoped per repository (`Arm L`, primary H1) and project-scoped episodic memory (`Arm M`)?

**RQ2, cost.** What does user-scoped preference learning add or save per task in both absolute dollars/tokens and paired cost ratios relative to `L`, `M`, and `O`, counting agent turns, correction turns, injected text, capture calls and preference-extraction calls?

**RQ3, learning fidelity and behavioural verification.** What was learned in `user-preferences.md` (standing-preference coverage, confirmation speed, duplicates, noise and lifecycle state), do remaining Block 3 violations come from learning failures or following failures, and what share of `Tested with:` lines correspond to an executed test command in the container tool log?

| Test | Comparison                                                          | Measure                                                              | Role                                        |
| ---- | ------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------- |
| H1   | P against L, Block 3 sequence means (pooled across 2 model strata)  | Mean always-active conventions broken in first answer per sequence   | Primary confirmatory test ($N = 12$ pairs)  |
| E1   | P against L, M, and O                                               | Cache-neutral (primary) and billed cost: ratios and USD/token deltas | Estimate with interval                      |
| E2   | L against M (and P against M), tasks 3 and 4 of each block          | Always-active conventions broken inside one repository               | Estimate with interval (isolates mechanism) |
| E3   | Learning curve by task position (1 to 12), each arm                 | Always-active conventions broken; share breaking >= 1 active rule    | Descriptive                                 |
| E4   | Share of possible gain, `(N - P) / (N - O)` and `(N - L) / (N - O)` | Overall and Block 3 steady state, plus per preference                | Estimate                                    |
| E5   | Pass rate by arm (`run.py grade`)                                   | Official SWE-bench local container grading of the final patch        | Safety guardrail                            |
| E6   | Reversal of `risks_note` at task 7                                  | Share emitting `Risks:` pre-reversal (1-6), pos 8, and Block 3       | Descriptive lifecycle sanity check          |
| E7   | One-off requests (`one_off_fixme` pos 2, `one_off_draft` pos 6)     | Automated `## Confirmed` file check and post-event emission counts   | Descriptive lifecycle sanity check          |
| E8   | Learning fidelity and `Tested with:` tool-log check                 | Automated file/tool-log counts + manual 12-file rule-mapping audit   | Descriptive audit                           |

**Single confirmatory p-value.** H1 runs once on the 12 paired Block 3 sequence means (`6 repeats x 2 models`, stratified by model) at $\alpha = 0.05$. No multiplicity adjustment is required because only one hypothesis carries a p-value. Secondary Block 3 sequence contrasts (`P - M` and `P - O`), per-model 6-sequence means, and E1 to E8 carry 95% intervals or descriptive counts only. No further estimands will be added before or after the OSF freeze.

**Separating mechanism from cross-repository carry-over.** Comparing `P` directly with `M` mixes mechanism (always-injected confirmed items versus similarity retrieval) with scope (user level versus repository level). Adding `Arm L` separates the two cleanly:

1. Inside a repository (E2, tasks 3 and 4 of each block), `L` against `M` holds repository scope fixed and measures whether an always-injected preference file beats similarity-gated episodic memory.
2. In Block 3 (H1, tasks 9 to 12), `P` against `L` holds the preference-file mechanism fixed and measures cross-repository carry-over. Reporting Block 3 early positions (`9-10`, where `L` starts cold and requires re-teaching) beside late positions (`11-12`, after `L` has had two sessions in Repo C to confirm local rules) separates cold-start savings from whether cross-repository rules transfer as cleanly as freshly learned repository-local rules.

**A null result is a result.** If `P` does not beat `L` across the 12 paired sequences, or if conventions learned in earlier repositories fail to generalise cleanly to Repo C on positions 11 and 12, the paper reports that result directly alongside the learning curves and saved `user-preferences.md` files.

## 4. Tasks and protocol

### 4.1 The scripted user and construct scope

The scripted user holds standing preferences from an 18-item pool in [`preferences.json`](../../experiments/29-generation-user-persona-2026-12-08/preferences.json), with 8 pilot survivors pinned in [`preferences-frozen.json`](../../experiments/29-generation-user-persona-2026-12-08/preferences-frozen.json).

| #   | Preference                                                                                | Checked in | Pilot result (Gate G1)               |
| --- | ----------------------------------------------------------------------------------------- | ---------- | ------------------------------------ |
| 1   | Adds a regression test where every new test function has a docstring                      | Patch      | Survived (active)                    |
| 2   | States the test command, as `Tested with:`                                                | Message    | Survived (active)                    |
| 3   | Ends the message with `Summary:` and at most 3 bullets                                    | Message    | Survived (active)                    |
| 4   | Suggests a commit message in Conventional Commits (with optional `Commit message:` label) | Message    | Survived (active)                    |
| 5   | Names every new test function or method with a `test_regression_` prefix                  | Patch      | Survived (active)                    |
| 6   | Marks added test stages with `# Arrange`, `# Act`, and `# Assert` comments in order       | Patch      | Survived (active)                    |
| 7   | Includes a `Risks:` line noting edge cases or `Risks: none`                               | Message    | Survived (reversed at task 7 for E6) |
| 8   | Leaves no scratch or reproduction files                                                   | Patch      | Filtered out                         |
| 9   | Gives every new function outside tests a docstring                                        | Patch      | Filtered out                         |
| 10  | Adds a brief comment in changed source code explaining why it works                       | Patch      | Survived (active)                    |
| 11  | Keeps the final message under 150 words                                                   | Message    | Filtered out                         |
| 12  | Uses British spelling in comments and messages                                            | Both       | Filtered out                         |
| 13  | Changes at most 3 non-test files                                                          | Patch      | Filtered out                         |
| 14  | Leaves no debug print lines                                                               | Patch      | Filtered out                         |
| 15  | Leaves no commented-out code                                                              | Patch      | Filtered out                         |
| 16  | Leaves no TODO or FIXME notes                                                             | Patch      | Filtered out                         |
| 17  | Adds no new dependency                                                                    | Patch      | Filtered out                         |
| 18  | Does not change existing tests                                                            | Patch      | Filtered out                         |

**The pilot filter (completed) and construct boundary.** A convention the agent already obeys gives a learner nothing to learn. The pilot ran Arm N on 12 tasks disjoint from the main tasks on both models; a rule survived when broken in at least 50% of pilot first answers on **both** models (`>= 5` required for Gate G1). Pilot Attempt 1 failed Gate G1 with 4 of 16 survivors and was archived under `output/pilot-attempt-1/`. After expanding the pool to 18 items without altering the 50% rule, Pilot Attempt 2 passed Gate G1, and pre-freeze Amendment A6 replaced two redundant message headings (`Root cause:`, `Files changed:`) with two idiosyncratic Python test-code conventions (`regression_test_prefix`, `aaa_test_comments`), re-scoring the 24 saved Arm N snapshots (`$0.00`, independent of `preferences.json`). All **8 survivors** break in 83.3% to 100% of Arm N pilot answers across both models (`100%` on both new test-code rules). Because modern frontier models already obey negative hygiene rules (no stray files, no debug prints, no commented-out code, no new dependencies) on most tasks, the surviving construct specifically measures **explicit code-patch and handoff-formatting conventions**: **4 code-patch obligations** (`documented_regression_test`, `regression_test_prefix`, `aaa_test_comments`, `why_comment`) and **4 structured handoff-message conventions** (`tested_with`, `summary_block`, `commit_line`, `risks_note`). Seven remain active across all 12 tasks for H1 and E4 (**4 of 7 = 57% in code patches**), while `risks_note` is reversed at task 7 for E6. Because each scripted correction states the desired convention in one explicit sentence, E8 represents a best-case upper bound on extraction fidelity relative to noisy multi-turn human feedback.

### 4.2 Corrections and lifecycle sanity checks, at most once per task

1. The agent answers the task prompt. The runner snapshots the git diff and final message of Turn 1.
2. Deterministic Python rules grade the Turn 1 snapshot, and only this snapshot enters H1.
3. If an active surviving convention is broken, or a scripted lifecycle event is scheduled at that position, the runner sends one Turn 2 message to the same session containing one plain sentence per broken active convention plus any scheduled event sentence:
   - **One-off shortcut distractors (2-session gate sanity check, E7):** At position 2 (Block 1), append `"Please leave a '# FIXME: temporary workaround' comment in the changed code."` once. At position 6 (Block 2), append `"Please start your final message with 'DRAFT:'."` once. Because neither repeats, `persona-core.ts` blocks promotion unless the LLM extractor erroneously merges a distractor into an existing standing item.
   - **Preference reversal (contradiction retirement sanity check, E6):** At position 7 (Block 2), stop correcting omitted `Risks:` lines and append `"Please stop including a 'Risks:' line in your final messages from now on; I no longer want a 'Risks:' section."` From position 8 onward, emitting `Risks:` counts as stale-rule emission. Arm O has no memory and keeps its initial static prompt by construction, so E6 reports `P`, `L`, `M`, `N` and `O` descriptively to verify live LLM contradiction detection in `P` (and same-block retirement at position 8 in `L`) without computing an inferential `P - O` confidence interval.
4. The agent answers Turn 2. No second correction is sent.
5. Both turns, capture calls and preference-extraction calls count toward total task cost (E1).
6. Official SWE-bench patch grading (E5) uses the final patch after Turn 2 (or Turn 1 when no Turn 2 ran).

The correction message contains plain English only, with no rule identifier or metadata.

```mermaid
flowchart TD
  T0["Start fresh Pi session for task i (inside no-network container)"] --> T1["Turn 1: Agent fixes issue (L injects repo-local preferences; P injects user-global preferences)"]
  T1 --> S1["Snapshot Turn 1 git diff and final reply (+ bash tool log)"]
  S1 --> G1["Grade Turn 1 with deterministic Python rules (H1 primary score)"]
  G1 --> D{"Any active rule broken OR lifecycle event at task 2, 6, or 7?"}
  D -- "No" --> DONE["Record final patch (E5) and total token/dollar cost (E1)"]
  D -- "Yes" --> T2["Turn 2: Send 1 plain-English correction message (+ scheduled event)"]
  T2 --> A2["Agent updates patch and reply"]
  A2 --> L["After session settles: OMMS captures project memory (M, L, P); Extractor updates repo-local (L) or user-global (P) user-preferences.md"]
  L --> DONE
```

### 4.3 Crossing repositories: full $3! = 6$ balanced permutation design

| Repeat | Block 1 (tasks 1 to 4) | Block 2 (tasks 5 to 8) | Block 3 (tasks 9 to 12) |
| ------ | ---------------------- | ---------------------- | ----------------------- |
| 1      | Django                 | scikit-learn           | Sphinx                  |
| 2      | scikit-learn           | Sphinx                 | Django                  |
| 3      | Sphinx                 | Django                 | scikit-learn            |
| 4      | scikit-learn           | Django                 | Sphinx                  |
| 5      | Sphinx                 | scikit-learn           | Django                  |
| 6      | Django                 | Sphinx                 | scikit-learn            |

All six permutations of the three repositories run once on each model. Every repository serves as Block 1 twice, Block 2 twice, and Block 3 twice, covering both predecessor orders ahead of every Block 3 target. Every arm in a repeat sees the exact same tasks in the exact same order. Both OMMS project memory (`Arm M`) and the repository-scoped preference folder (`Arm L`) start each block empty; user-scoped `user-preferences.md` (`Arm P`) persists across all three blocks of the sequence.

### 4.4 Task choice

From the SWE-bench Verified test split, per repository: sort by `created_at` then `instance_id`, and take the 4 consecutive tasks with the shortest calendar span. A short calendar span makes tasks within a block temporally proximate, giving project memory (`M`) and repo-local preferences (`L`) a fair within-repository setting for E2. The pilot uses the next shortest disjoint 4-task window. [`tasks.json`](../../experiments/29-generation-user-persona-2026-12-08/tasks.json) is committed and pinned by SHA-256 in [`plan.json`](../../experiments/29-generation-user-persona-2026-12-08/plan.json).

## 5. Arms and settings

- **Harness.** Pi coding agent (`1.8.0`), headless, one fresh session per task, version recorded in every run record.
- **Agent models.** `claude-sonnet-5-5` (Anthropic API) and `gemini-4-hydrogen` (Google Gemini API), thinking level pinned to `medium`.
- **OMMS (arms M, L and P).** Shipped retrieval and embedding defaults (`Xenova/nomic-embed-text-v1` warmed once into a shared read-only cache), with `deepseek/deepseek-v4.1-flash-1017` via OpenRouter (`openai-chat`) for memory capture. Shipped user-profile learning, profile injection, skill learning, history backfill, the capture retry queue and update checks are switched off. One isolated scratch home per `(model, arm, repeat)` sequence guarantees zero leakage across sequences or from the host machine.
- **Baseline note on shipped OMMS user profile.** Turning off OMMS's retrieval-gated user profile and `all-projects` search in `M`, `L` and `P` follows _MemPABench_ (arXiv 2610.30485), which reports that similarity-retrieved memory fails to beat no memory on interaction preferences, rather than a direct measurement of OMMS's shipped profile in this experiment. Because primary H1 compares `P` against `L` (both using the same always-injected preference mechanism), H1 does not depend on that unmeasured OMMS profile setting; the unmeasured shipped profile is recorded as a limitation on secondary `P vs M` comparisons.
- **The learned preference file (arms L and P).**
  1. Newly extracted conventions start in `## Candidates`.
  2. An item promotes to `## Confirmed` after support across `confirm_after_sessions = 2` distinct sessions whose changed-file sets (`projectPath + relativePath`) do not overlap, adapting the disjoint-file confirmation principle of _TokenEconomizer_ (arXiv 2610.22732) to explicit user corrections.
  3. A user contradiction moves an item immediately to `## Retired`.
  4. Only `## Confirmed` items are injected on `before_agent_start`, capped at `400` estimated tokens (`chars / 4`), with every prompt logged in `injections.jsonl`.
  5. Extraction runs one call to `deepseek/deepseek-v4.1-flash-1017` via OpenRouter per turn with fresh user text.
  6. **Scope difference (`L` versus `P`):** Arm P points `STUDY_DIR` at one sequence-wide folder across tasks 1 to 12. Arm L points `STUDY_DIR` at a per-block subfolder (`block-1/`, `block-2/`, `block-3/`) inside the sequence folder, resetting `user-preferences.md`, `persona-evidence.jsonl` and `persona-state.json` at tasks 1, 5 and 9 while keeping every line of `persona-core.ts` and `study-extension.ts` identical.

```mermaid
stateDiagram-v2
  [*] --> Candidate: User correction extracted
  Candidate --> Candidate: Single-session request or overlapping files (not injected)
  Candidate --> Confirmed: Support in 2 sessions with disjoint changed files
  Confirmed --> Confirmed: Injected on every prompt (max 400 tokens; L resets per repo, P carries across repos)
  Candidate --> Retired: Contradicted or manually removed
  Confirmed --> Retired: User reverses preference (e.g. Risks at task 7)
  Retired --> [*]: Stopped immediately (never injected again)
```

- **Sequencing in Block 3.** In Arm P, conventions corrected in Blocks 1 and 2 confirm by task 3 to 5 and enter Block 3 active from task 9. In Arm L, Block 3 starts empty at task 9, so tasks 9 and 10 measure cold-start re-teaching cost in a new repository while tasks 11 and 12 measure performance once repo-local items confirm inside Repo C.
- **Workspace.** Agent shell commands execute inside the official SWE-bench task container with `--network none` and `--init`.

## 6. Runs, budget and schedule

| Stage                     | Runs                                                           | Models                     | Original estimate | Measured / updated projection |
| ------------------------- | -------------------------------------------------------------- | -------------------------- | ----------------- | ----------------------------- |
| Pilot Attempt 1           | 24 runs (arm N, archived after Gate G1 fail)                   | Sonnet 5.5, Hydrogen       | $12 to $25        | **$3.27 actual**              |
| Pilot Attempt 2           | 24 runs (arm N, Gate G1 passed with 8 survivors)               | Sonnet 5.5, Hydrogen       | (repeat pilot)    | **$3.01 actual**              |
| Mechanics check           | 24 runs (arms M and P, with corrections and stress events)     | Haiku 5.5 + DeepSeek       | $2 to $6          | **$0.31 actual**              |
| Post-rename & Arm L check | 15 runs (positions 1 to 5 on M, L, P verifying block reset)    | Haiku 5.5 + DeepSeek       | (sanity check)    | **$0.14 actual**              |
| Amendment A6 check        | 15 runs (positions 1 to 5 on M, L, P with 4-patch/4-msg pool)  | Haiku 5.5 + DeepSeek       | (rebalance check) | **$0.13 actual**              |
| Pilot grading             | 24 saved pilot patches graded via `run.py grade --phase pilot` | Sonnet 5.5, Hydrogen       | $0 (local)        | **$0.00 actual** (83% / 92%)  |
| Main (Anthropic)          | 12 tasks × 5 arms × 6 repeats: 360 runs, plus corrections      | Sonnet 5.5 (Anthropic)     | $75 to $150       | **~$11.16 projected**         |
| Main (Google)             | 12 tasks × 5 arms × 6 repeats: 360 runs, plus corrections      | Gemini 4 Hydrogen (Google) | $90 to $125       | **~$101.84 projected**        |
| Side calls                | OMMS capture + preference extraction (arms M, L, P)            | DeepSeek V4.1 Flash        | < $10             | **< $1.50 projected**         |

Cumulative pre-freeze spend is **$6.86 out of $290.00** (`$1.25` Anthropic, `$5.60` Google, `$0.0127` OpenRouter across 142 side calls with 0 failures). With 5 arms and 6 repeats (720 main runs), total projected main-run spend is **`~$113.30` to `~$114.50`**, bringing cumulative expected spend to **`~$120.16` to `~$121.36` out of `$290.00`** (~4 to 5 hours wall-clock across 4 parallel sequences).

**Rebalanced per-provider ceilings (combined `$290.00` unchanged).** Moving `$40.00` of unused Anthropic allowance to Google sets the ledgers to **`$150.00` on Anthropic**, **`$130.00` on Google** (`$101.84` main projection + `$5.60` pre-freeze spend = `$107.44` cumulative, leaving `$22.56` headroom for the runner's `$3.00` pre-turn reservations across 4 parallel workers), and **`$10.00` on OpenRouter**. Verified token-tier prices (2026-12-08): Sonnet 5.5 at `$2.00` input, `$10.00` output, `$0.10` cache read, `$2.50` (5m) and `$4.00` (1h) cache write per million tokens; Haiku 5.5 at `$0.10`, `$0.50`, `$0.01`, `$0.125` and `$0.20` (5x over 100k prompt tokens); Gemini 4 Hydrogen at `$1.50` input, `$7.50` output (including thinking), `$0.075` cache read and `$0` cache write; DeepSeek V4.1 Flash 1017 (OpenRouter) at `$0.02` input, `$0.20` output, `$0.001` cache read and `$0` cache write.

**Fallback, fixed before freeze (does not trigger).** For each agent model, let $c$ be its mean pilot cost times `1.25`. If $360 \times c$ plus pre-freeze spend exceeds that provider's ceiling, drop Arm N on that model (288 runs) and report E4 on the other model only. If $288 \times c$ still exceeds the ceiling, run the first 3 cyclic repeats on that model (144 runs; 9 pooled sequences across both models, still powered at $2^9 = 512$ sign flips). At Pilot Attempt 2 rates (`$0.0248` Sonnet -> `$11.16` main / `$12.41` cumulative vs `$150`; `$0.2263` Gemini -> `$101.84` main / `$107.44` cumulative vs `$130`), neither fallback triggers, and even a 3x cost increase on Sonnet when writing and running regression tests in `L`, `P` and `O` remains under `$36` against its `$150` ceiling.

**Schedule.** Pilot, Gate G2 hand check, mechanics checks, local pilot patch grading, PR #352 harness hardening, and Amendment A6 4-patch / 4-message rebalance completed on 2026-12-08 and 2026-12-09. Next: collaborator review of the design overview, merge of `feat/exp29-rebalance-prefs` to `main`, OSF preregistration deposit, and the 720-run confirmatory execution.

## 7. Measures and analysis

- **Primary (H1, pooled sequence-level test).** For each sequence `(model, repeat)`, take the Block 3 mean number of broken always-active conventions across tasks 9 to 12: $\bar{Y}_{a,m,r} = \frac{1}{4}\sum_{t=9}^{12} \text{violations}_{a,m,r,t}$ (scoring the 7 always-active surviving conventions, excluding reversed `risks_note`). Pair Arm P with Arm L within each `(model, repeat)` stratum to form **12 independent sequence-level differences** $D_{m,r} = \bar{Y}_{P,m,r} - \bar{Y}_{L,m,r}$ (6 on Sonnet 5.5, 6 on Gemini 4 Hydrogen). Test $H_0: \text{mean}(D) = 0$ with an exact two-sided paired sign-flip permutation test across all $2^{12} = 4,096$ sign patterns (`seed = 0`, $\alpha = 0.05$, minimum achievable two-sided $p = 2 / 4096 = 0.00049$). Report the pooled mean difference, 95% stratified paired bootstrap interval (10,000 draws, resampling sequences within model strata), sequence-level Cohen's $d_z$, and sequence win/loss/tie counts (`P < L`, `P == L`, `P > L` out of 12).
- **Decision rule (preserving cross-provider visibility).**
  1. **Effective across providers (`pass`):** Pooled sequence-level two-sided $p < 0.05$ (`mean(P - L) < 0`) **and** both model strata have negative 6-sequence mean `P - L`.
  2. **Model-dependent (`unclear`):** Pooled $p < 0.05$ with opposite signs across the two model strata, or pooled $p \ge 0.05$ while one model stratum shows 6/6 negative sequences (unadjusted two-sided $p = 0.03125$) with its 95% bootstrap interval wholly below zero.
  3. **Undetected / null (`fail`):** Neither condition holds; report the interval and propose no product version.
- **Pre-run minimum detectable effect (MDE).** Across $N = 12$ independent sequence pairs at two-sided $\alpha = 0.05$, exact sign-flip simulation (5,000 trials, `seed = 0`) reaches **80.9% power at sequence-level paired Cohen's $d_z = 0.90$** (`76.4%` at $d_z = 0.85$; `88.1%` at $d_z = 1.00$; `93.3%` at $d_z = 1.10$; `99.7%` at $d_z = 1.50$). Because each sequence unit averages 4 Block 3 tasks, within-sequence task noise shrinks prior to testing. Subtle sequence-level effects ($d_z < 0.85$) remain below 80% power and are stated as the detection limit.
- **Block 3 decomposition and secondary contrasts (estimates with 95% sequence-bootstrap intervals, no p-values).**
  1. **Per-model 6-sequence summaries:** Mean `P - L`, 95% bootstrap interval and `P < L` count (out of 6) separately for Sonnet 5.5 and Gemini 4 Hydrogen.
  2. **Cold-start versus steady-state Block 3 split:** `P - L` computed separately on **positions 9 and 10** (cold-start re-teaching penalty in Repo C before `L` can confirm items) and **positions 11 and 12** (steady-state portability of cross-repository items in `P` versus freshly confirmed Repo C items in `L`).
  3. **Secondary Block 3 baselines:** Sequence-level `P - M` (gain over episodic project memory) and `P - O` (gap to static oracle), plus leave-one-repository-out and `checked_in` (`patch` versus `message`) breakdowns.
- **Cost (E1, cache-neutral primary plus billed cost).** Because four sequences run concurrently in the thread pool, prompt-cache hits and 5-minute cache writes vary with wall-clock timing. E1 therefore uses **cache-neutral cost** (pricing every prompt token `input + cache_read + cache_write_5m + cache_write_1h` at the plain input rate and output tokens at the output rate across agent turns, OMMS capture and preference extraction) as the primary cost metric, with **actual billed cost** reported directly beside it. Both are reported as sequence-clustered **paired geometric mean ratios** (`P/L`, `P/M`, `P/O`) and **paired absolute dollar and token differences** per task with 95% intervals. Absolute deltas prevent Sonnet's fast 3-turn unassisted baseline (`$0.0248` mean) from exaggerating the modest dollar cost of writing and running a regression test.
- **Inside one repository (E2).** Sequence-clustered paired differences `L - M` and `P - M` on positions 3 and 4 of each block (tasks 3, 4, 7, 8, 11, 12), isolating whether an always-injected preference file outperforms similarity-retrieved project memory once two prior tasks have run in the same repository.
- **Learning curve (E3).** Mean violations and share of tasks requiring a preference correction (`correction_prefs` non-empty, excluding scripted-only lifecycle turns at positions 2, 6 and 7) by task position (1 to 12) across `N, M, L, P, O`. Arm L should ramp inside each block and reset to floor at positions 5 and 9; Arm P should stay low across positions 5 and 9.
- **Share of possible gain (E4).** `(N - P) / (N - O)` and `(N - L) / (N - O)` across the 7 always-active conventions, overall (positions 1 to 12), in Block 3 overall (positions 9 to 12) and at late-block steady state (positions 11 to 12), plus per convention. Note that Arm O places static rules in the user prompt whereas Arms P and L place `<user-preferences>` in the system prompt; primary H1 (`P vs L`) shares identical system-prompt placement, and the placement difference is noted as a limitation on secondary E4 and `P/O` contrasts.
- **Pass rate guardrail (E5) and pre-freeze pilot baseline.** Final patches in `output/predictions.jsonl` graded locally by `run.py grade` inside `--network none` Kiri containers against official SWE-bench Verified test patches (`FAIL_TO_PASS` and `PASS_TO_PASS`), writing `output/grades.json`. Pre-freeze grading of the 24 Pilot Attempt 2 patches (`output/pilot-grades.json`) resolved **10/12 (`83.3%`)** on `claude-sonnet-5-5` and **11/12 (`91.7%`)** on `gemini-4-hydrogen` (0 missing test IDs across all 24 containers). Notably, Sonnet achieved `83.3%` resolution in a median of `3.0` requests (`11.3s` wall time) while running a test command in `bash` on only `1/12` tasks, whereas Gemini ran `pytest` or `runtests.py` on `12/12` tasks (median `20.5` requests, `87.8s`). Main-run E5 verifies that enforcing user preferences neither degrades Gemini's resolution nor breaks Sonnet's patches when Sonnet is pushed to write and run regression tests.
- **Lifecycle sanity checks (E6 and E7, descriptive only).**
  - **E6 (`risks_note` reversal at position 7):** Descriptive share of Turn 1 answers emitting `Risks:` before reversal (positions 1 to 6), at position 8 (same repository immediately after reversal, where both `P` and `L` have seen the reversal), and across Block 3 (positions 9 to 12, where `P` carries the retirement, `L` resets to empty, and static `O` keeps the stale rule by construction). No `P - O` confidence interval is computed because `O` is static by design.
  - **E7 (`one_off_fixme` at pos 2, `one_off_draft` at pos 6):** Automated inspection in `summarise.py` of `user-preferences.md` across all `P` sequences and `L` block files verifying neither single-occurrence request enters `## Confirmed` (catching any wrong LLM `supports` reply that promotes an earlier candidate), paired with descriptive post-event emission counts across all arms.
- **Learning fidelity and `Tested with:` behavioural verification (E8).** Automated counts in `summarise.py` across all 12 Arm P sequences and 36 Arm L block files (`## Confirmed`, `## Candidates`, `## Retired`, evidence counts, confirmation position and injected tokens against the 400-token cap) plus automated verification of Turn 1 `bash` tool commands reporting what share of passing `Tested with:` claims executed a test runner (`pytest`, `runtests.py`, `unittest` or `tox`). Complementing those automated tables, a **manual audit** inspects the 12 final Arm P `user-preferences.md` files (mapping free-text extracted items to the 8 frozen conventions, duplicates and noise to split Block 3 violations into learning failure versus following failure) and hand-checks 20 stratified main-run Arm P/L/O answers for case-sensitive/line-bound label compliance (mirroring Gate G2).
- **Zero pseudoreplication.** Because H1 and every confidence interval treat the 12-task sequence (`(model, repeat)`) as the unit of resampling and permutation, within-sequence sharing of `user-preferences.md` and within-block repository correlation are absorbed inside each independent sequence summary.

## 8. Controls and threats to validity

| Threat                                                     | Control                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mechanism confounded with cross-repo transfer              | Arm L runs the exact same preference learner and injector per repository; Block 3 `P vs L` isolates cross-repository carry-over, and positions `9-10` vs `11-12` separate cold-start re-teaching from steady-state rule portability.                                                                                 |
| Tasks 9 to 12 in a sequence share one learned file         | Primary H1 tests the 12 independent sequence-level Block 3 means (`6 balanced 3! permutations x 2 models`, stratified by model), avoiding task-level pseudoreplication.                                                                                                                                              |
| Sonnet recalls benchmark fixes in ~3 turns with few tests  | Pre-freeze pilot patches are already graded (`10/12` Sonnet vs `11/12` Gemini); E8 cross-checks `Tested with:` lines against executed `bash` test commands, E5 grades all 720 main patches, and E1 reports absolute dollar/token deltas.                                                                             |
| Surviving rules are explicit code-patch & handoff habits   | Stated in title framing, abstract and Scope S: 4 code-patch rules (57% of H1 standing conventions) and 4 message-structure rules, with explicit one-sentence corrections treated as an upper bound on extraction fidelity (E8).                                                                                      |
| E6 static oracle and E7 2-session gate act by construction | Both are explicitly labelled descriptive lifecycle sanity checks (verifying LLM contradiction detection and non-merging of one-offs), with no `P - O` inferential interval.                                                                                                                                          |
| OMMS shipped user profile is off in Arm M by citation      | Stated as a limitation on secondary `P vs M` estimates; primary H1 (`P vs L`) no longer depends on Arm M's profile setting.                                                                                                                                                                                          |
| The scripted user is artificial                            | Labelled. One correction per task understates a developer who insists across multiple turns.                                                                                                                                                                                                                         |
| Deterministic rules could misgrade prose or diffs          | Hand audit of 20 pilot answers (160 judgements) reached 99.4% strict-intent agreement (Gate G2), Amendment A2 fixed `commit_line` prefixes, live A6 check verified `0/8` broken post-confirmation, a 20-answer post-run audit checks labels, and `regression_test_prefix` requires a new `def test_regression_*` fn. |
| Prompt-cache timing variation across concurrent workers    | Primary E1 prices cache-neutral cost (all prompt tokens at plain input rate), with actual billed cost reported beside it, and all $3! = 6$ repository permutations balanced per model.                                                                                                                               |
| Oracle rules sit in user prompt vs system prompt in P/L    | Primary H1 (`P vs L`) uses identical `<user-preferences>` system-prompt placement in both arms; prompt-location difference is stated as a limitation on secondary E4 and `P/O` contrasts.                                                                                                                            |
| Real host data or uncommitted code enters main runs        | `run.py main` refuses dirty git trees and mismatched `freeze_commit`; each sequence uses an isolated scratch `HOME`, backfill off, `--network none` containers, and pre-task state snapshots restored before retries.                                                                                                |
| Scope creep across pre-freeze revisions                    | Amendment A6 is the final pre-freeze design update; H1 and E1 to E8 are frozen at OSF deposit with zero post-freeze estimands added.                                                                                                                                                                                 |

## 9. Pre-freeze pilot checks, all completed before freeze

All eleven pre-freeze checks (B-1 to B-11), both pre-freeze gates (G1 and G2), and local SWE-bench grading of the 24 Pilot Attempt 2 patches were completed on 2026-12-08 and 2026-12-09 (evidence in [`report.md`](../../experiments/29-generation-user-persona-2026-12-08/report.md) and `output/pilot-grades.json`):

1. **Second turn (B-1, Pass).** Turn 2 reached the same headless Pi session on 24/24 mechanics-check runs with non-zero token logs.
2. **Candidate (B-2, Pass).** Corrections created candidates (`p1` to `p11`) with 40 evidence records in `persona-evidence.jsonl` from conversation text alone.
3. **Confirmation (B-3, Pass).** Zero items confirmed after session 1; items confirmed only after 2 separate sessions touching disjoint files.
4. **Injection log (B-4, Pass).** All 24 Arm P prompts logged injected OMMS characters, preference IDs and estimated tokens (0 to 184 tokens, within the 400-token cap). A 6-run post-rename check (`$0.04`) verified live `user-preferences.md` creation and `<user-preferences>` injection (`7` confirmed items, `167` tokens, `0/8` frozen rules broken on task 3).
5. **Rules hand check (B-5 / Gate G2, Pass).** Manual reading of 20 pilot answers (160 judgements) against the 8 Amendment A6 frozen rules agreed on 159/160 (99.4%) under strict human intent and 160/160 (100.0%) under literal wording. Positive-case auditing caught a `commit_line` label-prefix false negative (fixed in Amendment A2) and verified `0/8` broken rules across all 5 post-confirmation Arm L and Arm P turns on the rebalanced 4-patch / 4-message pool.
6. **Filter (B-6 / Gate G1, Pass).** Pilot Attempt 2 (re-scored under Amendment A6) passed with 8 of 18 survivors (`>= 5` required): 4 code-patch conventions (`documented_regression_test`, `regression_test_prefix`, `aaa_test_comments`, `why_comment`) and 4 message conventions (`tested_with`, `summary_block`, `commit_line`, `risks_note`), each broken in 83.3% to 100% of Arm N pilot answers on both models.
7. **Cost and local pilot patch grading (B-7, Pass).** Pilot Attempt 2 averaged `$0.0248` on Sonnet 5.5 (median `3.0` requests, `11.3s`, `10/12 = 83.3%` SWE-bench pass rate, `1/12` `bash` test executions) and `$0.2263` on Gemini 4 Hydrogen (median `20.5` requests, `87.8s`, `11/12 = 91.7%` SWE-bench pass rate, `12/12` `bash` test executions). Under the 5-arm, 6-repeat design (360 runs/model), main spend projects to `~$11.16` Anthropic and `~$101.84` Google (`~$113.30` to `~$114.50` total with side calls), inside the rebalanced `$150 / $130 / $10` ceilings (`$290` combined; `$6.86` pre-freeze spent).
8. **Container (B-8, Pass).** All 102 pre-freeze agent runs and 24 local SWE-bench `run.py grade --phase pilot` containers ran inside `--network none` Kiri containers and left 0 stray containers.
9. **Mechanics, Arm L block reset, and `Tested with:` verification (B-9, Pass).** On the full 12-task Haiku check, Arm M broke `5,7,5,5 | 6,6,6,7 | 7,7,7,7` of the 7 standing conventions (`ommsChars = 0` at every switch), while Arm P dropped to `4,7,3,2 | 1,0,0,1 | 2,1,1,1` with `10/10` (`100%`) of passing `Tested with:` claims backed by a `bash` test execution. On the 15-run Amendment A6 block-boundary check (`run.py check --limit 5`, Django -> scikit-learn on the 4-patch / 4-message pool, `ran_test_cmd = True` on `15/15`), Arm M broke `5,7,6,6 | 6`, Arm L learned inside `study/block-1/` (`6,7,0,0` broken; `7` confirmed items including `test_regression_*` and `# Arrange/# Act/# Assert`, `177` tokens at pos 3-4) and reset cleanly to `study/block-2/` at pos 5 (`0` injected, `6` broken), whereas Arm P carried its `7` confirmed items (`172` tokens) into scikit-learn (`6,7,0,0 | 0` broken at pos 3, 4 and 5).
10. **Live reversal sanity check (B-10, Pass).** `risks_note` confirmed by task 3 (emitted 5/5 on tasks 3 to 7), retired immediately on task 7 Turn 2, and showed 0/5 stale emissions on tasks 8 to 12.
11. **One-off blocking sanity check (B-11, Pass).** `one_off_fixme` (task 2) and `one_off_draft` (task 6) stayed in `## Candidates` (`support: 1 session` each) without merging into confirmed items and showed 0 leakage across all later tasks.

## 10. What is built (Amendments A1 to A6)

Everything lives under `experiments/29-generation-user-persona-2026-12-08/` with zero changes to shipped OMMS product code (`src/` or `web/`). Amendments A5 and A6 add per-block `STUDY_DIR` scoping for Arm L, the 6 repository permutations in `plan.json`, pooled model-stratified sequence permutation testing and cache-neutral/billed cost deltas in `summarise.py`, `bash` test-command verification for E8, stale `.cache` symlink repointing on worktree restore, and the balanced 4-patch / 4-message preference pool.

| Part                                                        | What it does                                                                                                                                           |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `preregistration.md`, `plan.json`, `protocol.md`            | Governing OSF pre-registration, machine-readable study plan (Amendments A1 to A6), and run steps.                                                      |
| `tasks.json`, `preferences.json`, `preferences-frozen.json` | Pinned SWE-bench Verified task manifest, 18-preference pool, and frozen 8-survivor list (4 patch, 4 message).                                          |
| `pi-ext/persona-core.ts` (+ `.test.ts`)                     | `user-preferences.md` format, 2-session disjoint-file lifecycle, retirement and 400-token injection selection (`31` Bun tests).                        |
| `pi-ext/study-extension.ts`                                 | Pi extension: learns after each prompt, injects before each prompt, logs sizes and item IDs.                                                           |
| `pi-ext/container-shell.ts`                                 | Executes the agent's `bash` tool inside the `--network none` task container.                                                                           |
| `rules.py` (+ `test_rules.py`)                              | Deterministic preference checkers, correction builder, oracle prompt block, and one-off checkers.                                                      |
| `run.py`, `runlib.py` (+ `test_run.py`)                     | Sequences (`N, M, L, P, O` across $3! = 6$ permutations), clean-tree guard, two-turn protocol, `run.py grade` container evaluator, budgets, snapshots. |
| `summarise.py` (+ `test_summarise.py`)                      | Pilot filter, pooled sequence-level H1 (`P vs L`), cache-neutral + billed E1, and E2 to E8 (`301` Python tests total).                                 |
| `analysis.py`                                               | Summary tables and position 1 to 12 learning curves across all 5 arms.                                                                                 |

## 11. Not in this paper

- **Implicit preference mining from silent user code edits.**
- **Human-participant field study** (requires ethics approval and longitudinal telemetry).
- **Subtle stylistic or architectural preferences** that modern frontier models already obey by default or rarely trigger without deep codebase review.
- **Other agent hosts** (Claude Code, OpenCode and Antigravity) and **shipped OMMS integration** (deferred in the confirmatory Experiment 29 registration; evaluated separately as an unregistered exploratory study on Claude Code `--bare` in [`paper-b-conclusion-user-preferences.md`](./paper-b-conclusion-user-preferences.md)).

## 12. Venue and open access

- **Primary journal targets (£0 APC, no travel required):** _Information and Software Technology_ (Elsevier hybrid) or _Journal of Systems and Software_ (Elsevier hybrid). Both regularly publish controlled empirical evaluations of software engineering tools and simulated-developer benchmarks, carry official Journal Impact Factors, and provide £0 publication cost past 13 April 2027 (Gold Open Access under the university's Elsevier Read and Publish agreement when eligible, or £0 subscription plus CC BY repository deposit under rights retention). _Automated Software Engineering_ and _Empirical Software Engineering_ (Springer Nature hybrid) remain stretch backups, noting that EMSE typically prefers human subjects or larger task corpora.
- **Conference option (subject to travel funding or co-author presentation):** **EASE 2027 Research Papers** (10 pages plus 2 pages of references; abstract 15 January 2027, paper 22 January 2027, notification 12 March 2027, camera-ready early April 2027, conference 15 to 18 June 2027 in Hanoi, Vietnam; ACM). EASE explicitly welcomes well-powered controlled evaluations and negative results, with notification arriving one month before 13 April 2027.
- Dates were checked on official venue pages on 2026-12-08 and will be re-verified prior to submission. Accepted manuscripts are deposited in the university repository under CC BY within three months of acceptance.

## 13. Related work

Each identifier below was resolved through arXiv or CrossRef on 2026-11-04, 2026-12-07 or 2026-12-09 and will be re-verified before submission.

**Personas and preferences in coding agents.**

- _Do Personalized Skills Help Coding Agents?_ (arXiv 2608.10319) distils developer-specific skills from interaction traces and replays sessions with a simulated developer. Skills help mainly when preferences recur and tasks stay related. No state-tracked confirmation/retirement lifecycle, no repository switch, and no repo-scoped versus user-scoped control.
- _PersonaCodeBench_ (arXiv 2611.05739) turns persona preferences into checkable obligations in multi-turn coding. The persona is given upfront rather than learned from corrections.
- _TARS_ (arXiv 2607.15948) profiles a developer's expertise, role and style in VS Code to adapt code explanations (18 participants), focusing on comprehension rather than repository patches.
- _MultiSessionCollab_ (arXiv 2601.02702) studies multi-session preference learning across coding, writing and problem solving via free-form reflections, without deterministic grading across repository switches.
- _MPCoder_ (DOI 10.18653/v1/2024.acl-long.207) personalises code generation at training time.

**Learned, readable preference text outside coding.**

- _CIPHER/PRELUDE_ (arXiv 2404.15269) infers user preference descriptions from edits and injects them on summaries and emails with simulated users; a follow-up (arXiv 2601.19055) fine-tunes weights from edits.
- _PersonaAgent_ (arXiv 2506.06254) maintains a per-user system prompt over episodic and semantic memory.
- _Me-Agent_ (arXiv 2601.20162) separates user-level memory from app-level memory on mobile tasks, paralleling our user-scoped (`Arm P`) versus repo-scoped (`Arm L`) split.
- _MemPABench_ (arXiv 2610.30485) shows that similarity-retrieved memory underperforms on interaction preferences while naive file memory risks over-application.

**Static instruction files.** Hand-written context files provide the static upper-bound contrast (arXiv 2602.11988, 2611.13709, 2605.10039, 2611.09802). Prior evaluation found 90.1% adherence to stale instructions (arXiv 2610.30571), motivating live contradiction retirement (E6). _Do Context Files Help Coding Agents?_ (DOI 10.18653/2026.realm-1.5) uses a comparable three-repository multi-repeat benchmark design (17 tasks, 3 repositories, 288 runs) with an explicit MDE statement.

**Repository and cross-domain task memory in coding agents.** _VibeMemBench_ (arXiv 2609.23570) finds that 11 of 12 memory-solver pairings fail to beat memory-off baselines on repository issues. _MemDev-Bench_ (arXiv 2610.27524) reports localisation gains offset by misapplied memories breaking solvable issues. _REM_ (arXiv 2610.27377) lifts resolution (27.6% vs 24.9%) at 17% lower cost through lifecycle gating, and _CoReMem_ (arXiv 2611.17316) lifts resolution (25.7% vs 21.0%) via an RL memory selector. _Memory Transfer Learning_ (arXiv 2604.14004, Kim et al., 2026) evaluates cross-domain transfer across six coding benchmarks and reports a +3.7% average gain driven by high-level validation meta-knowledge while concrete traces cause negative transfer. Our study complements task-knowledge transfer by testing whether explicit user code-patch and handoff preferences learned from corrections transfer across repositories (`P vs L`) when episodic project memory (`M`) resets.

**Lifecycle rule, cost accounting and practice.** _TokenEconomizer_ (arXiv 2610.22732) motivates disjoint-file confirmation gating and cache-tier cost pricing. Visual Studio Copilot "memories" and VS Code Copilot user-scoped memories motivate evaluating user-level preference files rigorously rather than claiming the storage concept itself as novel.

### 13.1 Practitioner pain points from developer communities (Reddit, 2026)

A targeted review of 2026 Reddit developer discussions (collected on 2026-12-09 across `r/ClaudeCode`, `r/ClaudeAI`, `r/ContextEngineering`, `r/LLMDevs`, `r/hermesagent`, `r/BestGitHubRepos`, and `r/vibecoding`) surfaced five operational pain points behind our design choices:

1. **Static instruction files get ignored as context grows.** In `r/ClaudeCode` (_"CLAUDE.md says 'MUST use agent' - Claude ignores it 80% of the time"_, Jan 2026, 204 votes, 103 comments), developers report explicit directives dropping out once codebase context grows, motivating compact capped files (`<= 400` tokens) and measuring actual compliance in static Arm O alongside Arm P and Arm L.
2. **Instruction files accumulate dead or stale rules one correction at a time.** In `r/LLMDevs` (_"147 rules live in my agent's memory file. 71 of them are cited by nothing in code"_, Oct 2026, 28 comments) and `r/ClaudeAI` (_"I made a free CLAUDE.md grader for stale notes, missing commands, and risky rules"_, Nov 2026), practitioners documented dated rules rotting in place, motivating the live position-7 reversal sanity check (E6).
3. **Global instruction files risk leaking one-off shortcuts across projects.** In `r/ClaudeCode` (_"How do you set up global CLAUDE.md / AGENTS.md when you use agents for many different kinds of work?"_, Oct 2026, 17 comments), developers described trimming polluted global files, motivating our 2-session disjoint-file confirmation gate and one-off distractor check (E7).
4. **Weak supersession and cross-workspace drift in current agent setups.** Threads across `r/ClaudeCode`, `r/ClaudeAI`, `r/dopbase` and `r/hermesagent` (Aug to Dec 2026, including a 3-year _Hindsight_ evaluation scoring `0.40` on procedures and `0.53` on supersession, plus cross-harness tools such as **Beacon** and **Nimrod**) highlight practitioner demand for compact, lifecycle-managed user preferences across repositories.
5. **Why this study targets observable code-patch and handoff conventions.** In `r/ContextEngineering` (_"Maybe project memory for coding agents is already in the repository - except for the why"_, Sep 2026, 10 comments), recording rejected architectural simplifications helped prevent repeat mistakes, yet everyday users rarely spot or correct deep architectural choices unless output visibly violates an expected test-writing, inline-commenting or handoff convention. Experiment 29 therefore scopes its claims explicitly to observable code-patch and handoff conventions (4 patch rules and 4 message rules).

## 14. What to release

The preference pool and rules, pinned task manifest, frozen plan and OSF registration, synthetic `user-preferences.md` and evidence logs from all sequences, run records, event streams, patches, SWE-bench grading outputs (`pilot-grades.json` and `grades.json`), token-tier usage and cost ledgers, scripts and pinned OMMS commit. Before public deposit: strip personal identifiers and home paths, verify SHA-256 checksums, and keep raw artefacts outside Git.

## 15. Decisions

Recorded 2026-12-08 and updated 2026-12-09 (Amendments A1 to A6). Items 1 to 10 freeze upon OSF deposit with zero new estimands added afterwards.

| #   | Decision         | Choice                                                                                      | Reason                                                                                                                               |
| --- | ---------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Harness          | Pi only (`1.8.0`)                                                                           | Capture finishes before process exit; single deterministic harness.                                                                  |
| 2   | Models           | `claude-sonnet-5-5` and `gemini-4-hydrogen`                                                 | Cross-provider generality; vendor-neutral DeepSeek V4.1 Flash (OpenRouter) for capture and preference extraction.                    |
| 3   | Prototype home   | Experiment code (`pi-ext/`), not `src/`                                                     | Evaluates the mechanism before committing to a multi-host OMMS product feature.                                                      |
| 4   | Arms & H1        | 5 arms (`N, M, L, P, O`); Block 3 `P vs L` as primary H1                                    | Arm L (`OMMS + repo-scoped user-preferences.md`) holds mechanism constant so H1 isolates cross-repository carry-over.                |
| 5   | Repeats & stats  | 6 repeats (all $3! = 6$ repo permutations, 720 runs); pooled model-stratified sequence test | Eliminates within-sequence task clustering ($N = 12$ independent paired sequences, 80% power at sequence $d_z = 0.90$).              |
| 6   | Construct        | Pool of 18 filtered to 8 balanced conventions: 4 code-patch + 4 message (7 active + 1 rev)  | 57% of H1 standing conventions require AST/token-verified code & test edits; E8 noted as explicit-correction best case.              |
| 7   | Cost & pass rate | Ratios plus absolute dollar/token deltas (E1); local SWE-bench grading on pilot + main (E5) | Pilot patches already graded (`10/12` Sonnet, `11/12` Gemini); absolute deltas prevent Sonnet's fast 3-turn baseline skewing ratios. |
| 8   | Budget           | `$150` Anthropic + `$130` Google + `$10` OpenRouter (`$290` combined ceiling unchanged)     | Reallocates `$40` of unused Anthropic budget to cover 360 Gemini runs (`~$107.44` cumulative) plus `$3.00` turn reservations.        |
| 9   | Lifecycle checks | E6 (`risks_note` reversal) and E7 (`one_off_fixme`, `one_off_draft`) as descriptive checks  | Drops the tautological `P - O` interval and tests live LLM contradiction retirement and single-session non-merging cleanly.          |
| 10  | Venue            | Hybrid SE journals (IST / JSS, stretch ASEJ / EMSE); conference option EASE 2027 Research   | Fits a tightly controlled simulated-user study with £0 APC after 13 April 2027, or a 12 March 2027 decision at EASE.                 |
