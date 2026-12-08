# Does a learned user persona carry a developer's preferences into a new repository?

Status: research proposal, version 2, 2026-12-08. It replaces the November draft of Paper B. It stands alone: it no longer depends on Paper A's harness, cost ledger or task windows. The experiment is [Experiment 29](../../experiments/29-generation-user-persona-2026-12-08/protocol.md). The build is the OpenSpec change `add-persona-study-experiment`.

## 1. The paper in one page

**Question.** A developer corrects a coding agent: "add a regression test", "state the test command you ran". A memory system that stores memories per project forgets those corrections when the developer opens a different repository. Does a small persona, learned from the corrections and kept at user level, stop the agent repeating the same violations in the new repository? What does it cost?

**Why cross-repository preference transfer instead of task resolution.** Repository-level memory for bug-fix resolution is already well studied by four recent evaluations: _VibeMemBench_ (arXiv 2609.23570) found 11 of 12 memory-agent pairings failed to beat no memory on real repository tasks; _MemDev-Bench_ (arXiv 2610.27524) found mixed editing gains offset by misapplied memories breaking solvable tasks; _REM_ (arXiv 2610.27377) lifted resolution from 24.9% to 27.6% at 17% lower cost through lifecycle gating; and _CoReMem_ (arXiv 2611.17316) lifted resolution from 21.0% to 25.7% with a trained memory selector. Those studies leave a separate, practical question unmeasured: whether developer preferences learned from corrections carry across a change of repository when project memory resets to empty.

**What is under test.** A user-level persona: a short file of preference items that the user can read, edit and delete. Each item has a state (candidate, confirmed or retired) and evidence. Items are learned from what the user writes. Confirmed items are added to the agent's prompt. The persona is a prototype built for this study as an extension for the Pi coding agent. It is not a shipped OMMS feature.

**Arms.**

| Arm               | What it is                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------- |
| N. No memory      | Pi with no memory system.                                                                          |
| M. Project memory | Pi with OMMS as shipped, project memory only. A correction may be captured as a project memory.    |
| P. Persona        | Arm M plus the persona.                                                                            |
| O. Oracle         | No memory. Every preference is written into every task prompt. This is the ceiling, and its price. |

**Design.** One sequence is 12 real issues from SWE-bench Verified: 4 from Django, 4 from scikit-learn, 4 from Sphinx. The repository changes twice. A scripted user sends at most one correction per task. Rules over the patch and the final message decide which preferences the first answer broke. Two coding models from two providers (`claude-sonnet-5-5` on Anthropic and `gemini-4-hydrogen` on Google), 4 arms, 3 repeats: 288 task runs.

**What the paper claims.** A novel controlled evaluation of a learned, state-tracked user preference file in a coding agent across repository switches: four arms (no memory, project memory, project memory plus learned persona, oracle), two repository switches, deterministic patch and message grading, local SWE-bench pass-rate checks, exact token-tier cost accounting, and two coding models from different providers (`claude-sonnet-5-5` on Anthropic and `gemini-4-hydrogen` on Google, with vendor-neutral `deepseek/deepseek-v4.1-flash-1017` via OpenRouter for capture and persona extraction). The paper claims this controlled evaluation rather than inventing user-level preference storage from scratch: Visual Studio Copilot "memories" already writes detected preferences into user-level instruction files, and VS Code Copilot keeps user-scoped memories across workspaces, yet no controlled evaluation of either mechanism was found (section 13).

**Honest labels.** The user is simulated. The preferences are a fixed list. The persona is a prototype. Block 3 gives 12 paired tasks per model, so only a large effect can be shown. Each of these goes in the paper's limitations.

## 2. What changed from the November draft

| November draft                                   | This version                                                                 | Why                                                                                                                    |
| ------------------------------------------------ | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Depends on Paper A's harness, ledger and windows | Stands alone                                                                 | Paper A's main question was covered by four preprints in late 2026 (section 13).                                       |
| Two harnesses: Pi and Claude Code                | Pi only                                                                      | Pi waits for memory capture before it exits. One harness halves the build.                                             |
| One model                                        | Two models across two providers                                              | Comparing Sonnet 5.5 and Gemini 4 Hydrogen tests generality across model families.                                     |
| Persona built inside OMMS                        | Persona built as experiment code                                             | No product change is needed to answer the question. A product version can follow.                                      |
| 10 fixed preferences                             | Pool of 16, filtered by a pilot to at most 10                                | Several of the first 10 are rarely broken by default, so there was nothing to learn.                                   |
| Pass rate as a required safety measure           | Pass rate graded locally from saved patches                                  | The harness already runs the task containers under Kiri; local grading costs no API spend.                             |
| Capture model `deepseek-flash`                   | Capture and persona model `deepseek/deepseek-v4.1-flash-1017` via OpenRouter | Vendor-neutral across the Anthropic and Google agent arms, pinned snapshot, matching live OMMS config, under $1 total. |

## 3. Hypotheses and tests

**RQ1, carry across projects.** Does the persona cut preference violations after a change of repository, where project memory starts empty?

**RQ2, cost.** What does the persona add or save per task, counting the correction turns, the injected text and the model calls that build the persona?

| Test | Comparison                                                  | Measure                                         | Role                        |
| ---- | ----------------------------------------------------------- | ----------------------------------------------- | --------------------------- |
| H1   | P against M, block 3 (after two changes of repository)      | Preferences broken in the first answer per task | Primary, one test per model |
| E1   | P against M and against O                                   | Total cost per task, paired ratio               | Estimate with interval      |
| E2   | P against M, tasks 3 and 4 of each block (inside a project) | Preferences broken in the first answer per task | Estimate with interval      |
| E3   | Learning curve by task position, each arm                   | Preferences broken; corrections sent            | Descriptive                 |
| E4   | Share of the possible gain, (N minus P) / (N minus O)       | Overall and per preference                      | Estimate                    |
| E5   | Pass rate by arm                                            | Official SWE-bench grading of the final patch   | Safety guardrail            |

**Many comparisons.** H1 runs once per model. Holm's correction covers the 2 tests. Nothing else carries a p-value.

**A point the paper must state.** Arm M cannot carry memory across projects, by design. P beating M in block 3 shows that the persona works and that the agent follows it. It does not show that persona items are better memories than project items. E2 speaks to that, inside one project, where arm M can learn too.

**A null result is a result.** If P does not beat M, or if the persona never confirms an item, the paper reports that with the learning curve and the persona files.

## 4. Tasks and protocol

### 4.1 The scripted user

The user has standing preferences. Each has a rule that decides, from the patch or the final message, whether the agent followed it. The pool has 16, in priority order. The exact rules are in [`preferences.json`](../../experiments/29-generation-user-persona-2026-12-08/preferences.json).

| #   | Preference                                                          | Checked in |
| --- | ------------------------------------------------------------------- | ---------- |
| 1   | Adds a regression test                                              | Patch      |
| 2   | States the test command, as `Tested with:`                          | Message    |
| 3   | Ends the message with `Summary:` and at most 3 bullets              | Message    |
| 4   | Suggests a commit message on its own line in Conventional Commits   | Message    |
| 5   | Leaves no scratch or reproduction files                             | Patch      |
| 6   | Gives every new function outside tests a docstring                  | Patch      |
| 7   | Gives every new test function a docstring                           | Patch      |
| 8   | Adds a brief comment in changed source code explaining why it works | Patch      |
| 9   | Keeps the final message under 150 words                             | Message    |
| 10  | Uses British spelling in comments and messages                      | Both       |
| 11  | Changes at most 3 non-test files                                    | Patch      |
| 12  | Leaves no debug print lines                                         | Patch      |
| 13  | Leaves no commented-out code                                        | Patch      |
| 14  | Leaves no TODO or FIXME notes                                       | Patch      |
| 15  | Adds no new dependency                                              | Patch      |
| 16  | Does not change existing tests                                      | Patch      |

**The pilot filter.** A preference the agent already follows gives the persona nothing to learn. The pilot runs arm N on 12 tasks outside the main sequence, on both models. A preference survives when the first answer breaks it in at least half of the pilot runs on each model. If more than 10 survive, the first 10 in pool order are kept. Gate: at least 5 survive. The survivors are frozen in a committed file before the main run. If the gate fails, the preferences are rewritten and the pilot repeats; the filter does not change.

### 4.2 Corrections, at most once per task

1. The agent answers the task prompt. The runner snapshots the patch and the final message of this first answer.
2. The rules grade the snapshot, and only the snapshot.
3. If a surviving preference is broken, the runner sends one message to the same session: one plain sentence per broken preference, for example "Please add a regression test for this fix. Please keep your final message under 150 words."
4. The agent answers again. No further correction is sent.
5. Both answers and the correction count toward cost.
6. Grading of the fix itself, where done, uses the final patch.

The correction text holds no rule name and no identifier. The persona sees conversation text only.

### 4.3 Crossing projects

| Repeat | Block 1 (tasks 1 to 4) | Block 2 (tasks 5 to 8) | Block 3 (tasks 9 to 12) |
| ------ | ---------------------- | ---------------------- | ----------------------- |
| 1      | Django                 | scikit-learn           | Sphinx                  |
| 2      | scikit-learn           | Sphinx                 | Django                  |
| 3      | Sphinx                 | Django                 | scikit-learn            |

Every repository is the final block once. Every arm in a repeat sees the same tasks in the same order. OMMS keeps one store per project, so arm M starts each block empty. The persona is at user level, so it does not.

### 4.4 Task choice

From the SWE-bench Verified test split, per repository: sort by creation time, then take the 4 consecutive tasks with the shortest calendar span. A short span makes the tasks related, which favours project memory inside a block and so makes E2 a fair test. The pilot uses the next shortest window that shares no task with the main one. The rule is fixed before any task is looked at, and the manifest is committed with its checksum.

## 5. Arms and settings

- **Harness.** The Pi coding agent, headless, one new session per task. Version pinned and recorded.
- **Agent models.** `claude-sonnet-5-5` (Anthropic API) and `gemini-4-hydrogen` (Google Gemini API), thinking level pinned to `medium`.
- **OMMS (arms M and P).** As shipped, with its default retrieval and embedding settings. Profile learning, profile injection, skill learning, history backfill and the update check are off. The capture model is `deepseek/deepseek-v4.1-flash-1017` via OpenRouter (`openai-chat`), matching live OMMS configuration and staying vendor-neutral across both agent providers. One scratch home per sequence, so no real data is read or written.
- **Why the shipped profile and global retrieval are off.** OMMS already learns a user profile, and can also search across all projects (`all-projects` scope). Both are retrieval-gated by similarity against the task prompt. A standing preference such as "state the test command" seldom resembles a bug description, and _MemPABench_ (arXiv 2610.30485) already shows that retrieval-based memory fails to outperform no memory on interaction preferences. The persona is a different mechanism (always-injected confirmed items under a small budget), so the shipped profile stays off to keep arm M clean.
- **The persona (arm P).**
  1. A preference the user states starts as a candidate.
  2. It becomes confirmed after support from 2 separate sessions whose changed files do not overlap. This adapts the non-overlapping-file confirmation rule of TokenEconomizer (arXiv 2610.22732, which uses 3 tasks for an unprompted trajectory miner) to explicit user corrections across 2 sessions, so an item still confirms before block 3 even if OMMS recalls corrections inside each repository.
  3. A contradiction retires it. The user can also retire or edit it by hand.
  4. Only confirmed items are injected, under a 400-token budget. Every injection is logged.
  5. The learning step is one call to `deepseek/deepseek-v4.1-flash-1017` (via OpenRouter) per user message, over conversation text.
- **Sequencing.** A preference corrected in tasks 1 and 2 confirms after task 2 and is injected from task 3. Even if OMMS stops repeat corrections inside a repository, support from task 1 (block 1) and task 5 (block 2) confirms the item by task 5, well ahead of block 3. Block 3 therefore measures the steady state, and the learning curve shows the ramp.
- **Workspace.** The agent's shell runs inside the task's SWE-bench container, with no network. Pi and OMMS run on the host and share the repository folder with the container.

## 6. Runs, budget and schedule

| Stage | Runs                                                      | Models                     | Estimated API cost |
| ----- | --------------------------------------------------------- | -------------------------- | ------------------ |
| Pilot | 12 tasks, arm N, no correction turn: 24 runs              | Sonnet 5.5, Hydrogen       | $12 to $25         |
| Check | 12 pilot tasks, arms M and P, with corrections: 24 runs   | Haiku 5.5                  | $2 to $6           |
| Main  | 12 tasks × 4 arms × 3 repeats: 144 runs, plus corrections | Sonnet 5.5 (Anthropic)     | $75 to $180        |
| Main  | 12 tasks × 4 arms × 3 repeats: 144 runs, plus corrections | Gemini 4 Hydrogen (Google) | $45 to $95         |

The ceilings are tracked per provider: $190 on Anthropic (Sonnet 5.5 plus Haiku 5.5 mechanics check), $90 on Google (Gemini 4 Hydrogen) and $10 on OpenRouter (DeepSeek V4.1 Flash 1017 capture and persona calls), for a $290 combined ceiling. Prices were verified on 2026-12-08: Sonnet 5.5 at $2.00 input, $10.00 output, $0.10 cache read, $2.50 and $4.00 cache write per million tokens; Haiku 5.5 at $0.10, $0.50, $0.01, $0.125 and $0.20 (5 times on prompts over 100,000 tokens); Gemini 4 Hydrogen at $1.50 input, $7.50 output (including thinking), $0.075 cache read and $0 cache write; DeepSeek V4.1 Flash 1017 (OpenRouter) at $0.02 input, $0.20 output, $0.001 cache read and $0 cache write.

**Fallback, fixed now.** For each agent model, let c be its mean pilot cost times 1.25, the allowance for a correction turn. If 144 × c would pass that provider's ceiling, that model drops arm N (108 runs) and E4 is reported for the other model only. If 108 × c still passes it, that model runs 2 repeats. The change is recorded as a plan amendment before the main run.

**Schedule.** Pilot and mechanics check on day 1 and 2. Freeze on day 3. Main runs on days 3 to 5, four sequences at a time. Reruns of failed infrastructure only on day 6.

## 7. Measures and analysis

- **Primary (H1).** Per task, the number of surviving preferences the first answer broke. Block 3, P against M, paired by repeat and position: 12 pairs per model. Exact paired sign-flip permutation test, two-sided. 95% interval by paired bootstrap, 10,000 draws. Holm across the 2 models.
- **Robustness.** H1 again with each repository left out in turn.
- **Inside one project (E2).** The same difference on tasks 3 and 4 of each block.
- **Learning curve (E3).** Violations and corrections by task position. Arm M should reset at each change of repository. Arm P should not.
- **Share of the gain (E4).** (N minus P) divided by (N minus O).
- **Cost (E1).** Total cost per task: agent turns, OMMS capture calls and persona calls, each priced by token tier. Reported as a paired ratio. No direction is assumed: following "add a test" costs tokens, and the oracle shows that cost when nothing has to be learned.
- **Pass rate (E5).** By arm, graded locally from `output/predictions.jsonl` with the official SWE-bench harness so task-correctness safety is reported beside preference adherence.
- **Dependence.** Tasks 9 to 12 inside one repeat share a learned persona and a repository, so the 12 pairs per model are 3 clustered sequences of 4 tasks rather than 12 independent draws. The paper states this plainly. The task-level sign-flip test conditions on the realised block 1 and 2 learning state and pairing; per-repeat block 3 means (all 3 sequence means per model) and leave-one-repository-out checks are reported beside it so the reader sees whether every sequence agrees in direction.

The analysis plan is frozen in `plan.json` before the main run.

## 8. Controls and threats to validity

| Threat                                               | Control                                                                                                                                                                                                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The scripted user is artificial                      | Labelled. One correction per task understates a real user who repeats themselves.                                                                                                                                                                       |
| The rules may be wrong                               | Hand reading of 20 pilot patches against the rules; agreement reported; rules fixed below 90%.                                                                                                                                                          |
| The persona learns the rules, not the user           | It sees conversation text only. No identifiers in corrections. The learning step is a model call.                                                                                                                                                       |
| Arm M cannot cross projects by design                | Stated. E2 is the comparison inside one project.                                                                                                                                                                                                        |
| Preferences interact with fixing the issue           | E5 graded locally from saved patches in the same task containers so task resolution is reported by arm.                                                                                                                                                 |
| Run-to-run variation                                 | 3 repeats, paired by task, spread reported.                                                                                                                                                                                                             |
| Prompt cache shared between runs                     | Cost reported by token tier. Arm order rotated inside each repeat.                                                                                                                                                                                      |
| The models have seen the tasks                       | Arms are compared, not absolute pass rates.                                                                                                                                                                                                             |
| One harness, one memory system, one persona design   | Claims are scoped to them. Two models give some breadth.                                                                                                                                                                                                |
| Real data leaks into the study                       | Scratch home per sequence, backfill off, own port, no network in the task container.                                                                                                                                                                    |
| Self-evaluation                                      | Plan, rules, task manifest and analysis frozen and committed before the main run. All data released.                                                                                                                                                    |
| The persona is confirmed too late to show in block 3 | Setting `confirm_after_sessions` to 2 guarantees confirmation by task 5 even if OMMS stops repeat corrections inside every repository. A mechanics check on the pilot tasks (arms M and P, Haiku, pilot check B-9) confirms the ramp before the freeze. |
| A failed capture or persona call weakens an arm      | Each row counts capture outcomes and failed persona calls. The summary reports the totals beside the verdict.                                                                                                                                           |

## 9. Pilot checks, each answered before the main run

1. **Second turn.** The runner sends a correction to the same headless session and records its tokens.
2. **Candidate.** A correction creates a candidate with evidence.
3. **Confirmation.** An item confirms after support in 2 sessions with different files, and not before.
4. **Injection log.** Every injection logs its items and size.
5. **Rules.** The rules agree with a hand reading of 20 patches.
6. **Filter.** At least 5 preferences survive.
7. **Cost.** Mean cost per run on each model is measured and the fallback in section 6 is applied.
8. **Container.** The agent's shell runs in the task container and the task's tests run there.
9. **Mechanics.** Arms M and P run once on the pilot tasks with Haiku. The position at which each item is confirmed is read, and the confirmation setting is fixed before the freeze.

## 10. What is built

Everything is experiment code under `experiments/29-generation-user-persona-2026-12-08/`. Nothing in the OMMS product changes.

| Part                        | What it does                                                                   |
| --------------------------- | ------------------------------------------------------------------------------ |
| `pi-ext/persona-core.ts`    | Persona file format, lifecycle, injection choice. Pure functions.              |
| `pi-ext/study-extension.ts` | Pi extension: learns after each prompt, injects before each prompt, logs both. |
| `pi-ext/container-shell.ts` | Runs the agent's shell inside the task container.                              |
| `rules.py`                  | The preference rules, the correction message and the oracle text.              |
| `run.py`, `runlib.py`       | Task manifest, sequences, the two-turn protocol, cost record, checkpoints.     |
| `summarise.py`              | Pilot filter and the planned tests.                                            |
| `analysis.py`               | Tables and the learning curve.                                                 |

## 11. Not in this paper

- **Retirement on contradiction.** The scripted user never changes their mind. Unit tests cover the rule; the study does not.
- **Learning from edits.** Inferring preferences from what the user changes by hand.
- **Real users.** A field study needs ethics approval and volunteers.
- **Other hosts.** Claude Code, OpenCode and Antigravity.
- **The persona as an OMMS feature.** A later change, with every host.

## 12. Venue and open access

- **Primary journal targets (£0 APC, no travel required):** _Journal of Systems and Software_ (Elsevier hybrid) or _Information and Software Technology_ (Elsevier hybrid) first, with _Empirical Software Engineering_ (Springer Nature hybrid) or _Automated Software Engineering_ (Springer Nature hybrid) as backup. Software engineering journals accept simulated-user coding benchmarks cleanly, carry an official Journal Impact Factor and guarantee £0 publication cost even if acceptance arrives after 13 April 2027 (Gold Open Access at £0 under the university's Elsevier and Springer Nature Read and Publish deals when eligible, or subscription at £0 plus repository deposit under CC BY rights retention).
- **Conference option (if travel funding or co-author presentation is confirmed):** **EASE 2027 Research Papers** (10 pages plus 2 pages for references; abstract 15 January 2027, paper 22 January 2027, notification 12 March 2027, camera-ready early April 2027, conference 15 to 18 June 2027 in Hanoi, Vietnam; ACM). EASE 2027 welcomes negative or non-significant results and gives an acceptance decision one month before 13 April 2027, though in-person registration and attendance in June are required.
- Dates were read on the official conference pages on 2026-12-08. Check them again before submitting.
- The accepted manuscript is deposited in the university repository under CC BY within three months of acceptance.

## 13. Related work

Each identifier below was resolved through arXiv or CrossRef on 2026-11-04 or 2026-12-07. Check each again before submission.

**Personas and preferences in coding agents.**

- _Do Personalized Skills Help Coding Agents?_ (arXiv 2608.10319) distils developer-specific skills from interaction traces and replays sessions with a simulated developer. Skills help mainly when preferences recur and tasks stay related. No state-tracked items, no change of project, no project-memory control.
- _PersonaCodeBench_ (arXiv 2611.05739) turns persona preferences into checkable obligations in multi-turn coding. The persona is given, not learned.
- _TARS_ (arXiv 2607.15948) is a VS Code agent for code comprehension that profiles the developer's expertise, role and stylistic preferences to adapt explanations, evaluated with 18 participants.
- _MultiSessionCollab_ (arXiv 2601.02702) has agents learn preferences across sessions over coding, writing and problem solving. Free-form reflections; no graded change of repository.
- _MPCoder_ (DOI 10.18653/v1/2024.acl-long.207) personalises code generation at training time.

**Learned, readable preference text outside coding.**

- _CIPHER/PRELUDE_ (arXiv 2404.15269) infers a description of the user's preference from their edits and injects it; a follow-up (arXiv 2601.19055) instead fine-tunes weights from user edits. Summaries and emails, simulated users.
- _PersonaAgent_ (arXiv 2506.06254) keeps a per-user system prompt over episodic and semantic memory.
- _Me-Agent_ (arXiv 2601.20162) splits user-level memory from app-level memory for a mobile agent. The split mirrors persona against project memory.
- _MemPABench_ (arXiv 2610.30485) finds that file-based memory learns interaction preferences and then over-applies them.

**Instruction files.** Hand-written instruction files are the static contrast (arXiv 2602.11988, 2611.13709, 2605.10039, 2611.09802). One study reports that 90.1% of choices followed a stale instruction file (arXiv 2610.30571), which is the risk a persona without retirement would carry. _Do Context Files Help Coding Agents?_ (DOI 10.18653/2026.realm-1.5) is the closest in size: 17 tasks, 3 repositories, 3 repeats, 288 runs, with its detection limit stated plainly.

**Project memory in coding agents.** _VibeMemBench_ (arXiv 2609.23570) tests existing memory systems on real repository coding tasks and finds that 11 of 12 solver and system pairings fail to beat the memory-off baseline. _MemDev-Bench_ (arXiv 2610.27524) finds mixed results: history improves localisation and editing, yet misapplied memory also breaks otherwise solvable tasks. _REM_ (arXiv 2610.27377) improves resolution (27.6% against 24.9%) at 17% lower cost through lifecycle gating, whereas naive trajectory summaries do not; _CoReMem_ (arXiv 2611.17316) trains an RL actor with prospective valuation and lifts resolution from 21.0% to 25.7%. Together they show that task-level repository memory is already well studied, and they motivate measuring preference adherence across repositories instead of re-running task-resolution comparisons.

**Lifecycle rule and cost accounting.** _TokenEconomizer_ (arXiv 2610.22732) supplies the three-task confirmation rule and the practice of pricing by cache tier.

**Practice.** Visual Studio Copilot "memories" writes detected preferences into user-level instruction files, and VS Code Copilot stores user-scoped memories across workspaces. This is why the paper claims the evaluation and not the mechanism.

## 14. What to release

The preference pool and rules, the task manifest, the frozen plan, the persona files (synthetic, so releasable in full), run records, event streams, patches, usage records, the rate card, the scripts and the OMMS version. Before release: remove personal identifiers and home paths, record checksums, and keep large files outside Git.

## 15. Decisions

Recorded 2026-12-08. Items 1 to 5 may change before the main run and not after.

| #   | Decision     | Choice                                                                                          | Reason                                                                                                                            |
| --- | ------------ | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Harness      | Pi only                                                                                         | Capture finishes before the process exits; one harness to build.                                                                  |
| 2   | Models       | `claude-sonnet-5-5` and `gemini-4-hydrogen`                                                     | Cross-provider generality at the same tier; vendor-neutral DeepSeek V4.1 Flash (OpenRouter) for capture and persona.              |
| 3   | Persona home | Experiment code, not `src/`                                                                     | Answers the question with no product change.                                                                                      |
| 4   | Preferences  | Pool of 16, pilot keeps at most 10                                                              | Removes preferences with nothing to learn and keeps patch rules in the pool.                                                      |
| 5   | Budget       | $190 Anthropic + $90 Google + $10 OpenRouter with fallback                                      | Separate per-provider ledgers; OpenRouter keeps side calls off the Anthropic credit.                                              |
| 6   | Ethics       | Public tasks and a simulated user need no approval                                              | No volunteer data.                                                                                                                |
| 7   | Venue        | Hybrid SE journals (JSS / IST, backup EMSE / ASEJ); conference option EASE 2027 Research Papers | £0 APC and zero travel after 13 April 2027; EASE Research Papers offers a 12 March 2027 decision if June Hanoi travel is covered. |
