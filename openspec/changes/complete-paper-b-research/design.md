# Design

## Context

See `proposal.md` for the motivation. The facts below shape the plan. Each was checked on 2026-12-14.

**What the three experiments established.**

| Experiment | Status                         | Runs  | Main result                                                                                                                                                                                                                                                                                                                                                                    |
| ---------- | ------------------------------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 29         | Confirmatory, registered       | 720   | Pooled across 12 paired Block 3 sequences (7 standing rules): learned file mean 0.15 (per model: 0.29 Sonnet, 0.00 Gemini) vs per-repository file mean 4.13 (per model: 4.21 Sonnet, 4.04 Gemini); pooled mean difference -3.98 (95% CI [-4.52, -3.40], d_z = -3.76), 12 of 12 wins, p = 0.0004883. Per-model total cost was 16 to 21% lower than L and 23 to 27% lower than M |
| 30         | Exploratory                    | 1,224 | The result held with messy feedback and on a small and a large Anthropic model. The shipped `<user_profile>` broke 5.4 of 7                                                                                                                                                                                                                                                    |
| 31         | Exploratory, not yet on `main` | 360   | Always injecting the old profile still lost. Confirming after one session leaked one-off requests into 80 to 100% of later work. The idea carried over to Claude Code                                                                                                                                                                                                          |

**Limits of that evidence.**

- Every test used the experiment prototype (`experiments/29-generation-user-persona-2026-12-08/pi-ext/persona-core.ts`). The released product has no such feature until `add-user-preferences` ships.
- The `full` retirement guard was measured only in an offline replay with one model. The live Experiment 31 runs had the guard off.
- The Claude Code study passed the rules with `--append-system-prompt` in `--bare` mode. The shipped Claude Code plugin cannot use that route, and `--bare` also switches off Claude Code's own auto memory.
- The Experiment 29 rules file scored between 0.00 and 0.29 broken rules per task in the third repository (0.00 on Gemini 4 Hydrogen and 0.29 on Claude Sonnet 5.5; pooled mean 0.15). A competitor that also learns rules will often tie, and exact ties add nothing to the sign-flip test used in Experiment 29.
- Only Gemini 4 Hydrogen ran in Experiment 29. No Gemini model ran in Experiments 30 or 31.
- An offline replay of the Experiment 29 and 30 archives showed that the embedding setup did not weaken the baselines, so no re-run of those experiments is needed.

**Incidents in Experiments 29 to 31.** Every change made after a freeze was operational, and none changed a treatment. Grouped by cause: provider spend caps and stranded budget reservations (twice), rate limits that grew with concurrency (three times), a container outage (109 failed cells), harness and configuration bugs (three), host-version drift in Claude Code, and two rule-checker or grading bugs, one found after the freeze. The freeze and amendment clauses below are written from this list.

**Constraints from outside the repository.**

- OSF projects become read-only on 2027-02-19. After that date a new registration is a standalone record and cannot sit in the existing project.
- The Experiment 29 registration is embargoed until 2029-12-31. Its own section 15 promises release of the data on publication, so the embargo must end earlier.
- The Google monthly credit was used up during Experiment 29. The AI Studio monthly spend cap, not the balance, stopped that run.
- One tracked proposal document (`docs/proposals/paper-b-conclusion-user-preferences.md`), four files in the Experiment 31 branch (`run.py`, `test_exp31.py`, `protocol.md` and `report.md`), and five historical committed files in already-`DONE` experiment folders on `main` (`experiments/01-label-decisions-2026-10-07/build_inputs.py`, `experiments/05-retrieval-qwen-label-decisions-2026-10-10/report.md`, `experiments/06-retrieval-primary-intent-label-selection-2026-10-10/report.md`, and `experiments/24-retrieval-memory-reranker-2026-10-17/plan.json` and `run_eval.py`) hold a home-directory path. Merging Experiment 31 unchanged would add four new occurrences to `main`. Because `DONE` experiment folders are read-only by project rule, the five historical files stay untouched here and are listed as a known item for the data-release scrub (R16) and for the owner to decide.

## Goals / Non-Goals

**Goals:**

- One written plan for everything between now and submission, with the dependencies explicit.
- A registered comparison against real competitors that a reviewer can check: fixed versions, fixed settings, a neutral host, deterministic graders.
- Clauses that say in advance what is frozen, what may change, and what happens in each foreseeable failure, so that an operational problem does not cost the confirmatory status.
- No paid run without a cheap probe first.

**Non-Goals:**

- Building the product feature. That is `add-user-preferences`.
- Fixing the embedding format. That is `fix-embedding-task-format`.
- Re-running Experiments 29, 30 or 31, or adding models to them. Experiment 29 is registered and closed.
- A registered-report submission. It would move data collection to about June 2027.
- Human participants. The simulated user stays, and the paper states it as a limit.

## Decisions

### R1. Order of work

1. Now, with no dependency: second copy of the archives, the path fixes, the Experiment 31 merge, the draft of the Experiment 32 registration, and the paper sections that rest on Experiments 29 to 31.
2. After `add-user-preferences` is released on npm: the Experiment 32 registration gates (R9), then the registration, then the Experiment 32 run; in parallel or after it, the separate Claude Code exploratory study (R8).
3. The Gemini size sweep (R14) runs whenever Google credit allows. Nothing waits for it.
4. Submission follows Experiment 32 (and the Claude Code exploratory study).

Alternative rejected: registering Experiment 32 before the feature is released. The registered treatment is a pinned npm version and tarball hash, which does not exist yet, and a competitor that fails its smoke test after registration may not be replaced.

### R2. Experiment 31 wrap-up

Replace the hard-coded home-directory path in all four files in the Experiment 31 branch: `run.py` default and `test_exp31.py` (read from the environment or use neutral test paths), `protocol.md` (neutral placeholder), and `report.md` (tilde or neutral archive path). Set `"status": "DONE"` in `experiment.json` and add the folder `AGENTS.md` and `CLAUDE.md` symlink required by `experiments/AGENTS.md`. Re-run `test_exp31.py`, confirm no home-directory prefix remains in any non-output file in that folder, then commit, open a pull request, and merge. The index row for 31 lands with it. Its raw output is already archived with a checksum.

### R3. Experiment 32 is a new registered study

It takes index number 32, size Confirmatory, Pi only, and its own OSF registration. It is not an update to the Experiment 29 registration, because the product code under test differs from the build that registration pins. Folder: `experiments/32-generation-user-preferences-competitors-<YYYY-MM-DD>/`. File it before 2027-02-19 so that it sits in the same OSF project. The embargo, if any, ends at the planned submission date. Later experiments (the Claude Code exploratory study in R8 and the Gemini size sweep in R14) do not hard-code index numbers: each takes the next free index number in `experiments/EXP_README.md` at planning time.

### R4. Experiment 32 arms (Pi coding agent)

| Arm      | Treatment                                                                                  |
| -------- | ------------------------------------------------------------------------------------------ |
| N        | No memory                                                                                  |
| O        | Oracle: the rules given in the prompt                                                      |
| R        | The released OMMS, `user-preferences` on                                                   |
| R0       | The same release, `user-preferences` off (the shipped profile, with its search gate fixed) |
| C1       | Competitor 1, cross-repository setting                                                     |
| C2       | Competitor 2, cross-repository setting                                                     |
| C1d, C2d | Each competitor in its vendor-default setting. Sonnet only, secondary                      |

Two coding models, Claude Sonnet 5.5 and Gemini 4 Hydrogen, six repository orders each, so twelve paired sequences as in Experiment 29. Arms R and R0 load the published OMMS Pi extension from the pinned tarball. They do not load `persona-core.ts` or the study extension. The memory side model is the same for every arm that needs one, where the tool allows it: DeepSeek V4.1 Flash through an OpenAI-compatible endpoint. Where a tool does not allow it, its vendor default is used and registered.

Why both settings for a competitor: both shortlisted tools scope memory to one repository by default, so they are expected to forget across repositories. Testing only the default would be an easy win and a reviewer would say so. The cross-repository setting is each vendor's own documented option, set by configuration only.

### R5. Competitors

Chosen from primary sources, by three outcome-free criteria: the tool captures and recalls on its own without the model choosing to call it, it attaches to Pi through the vendor's own extension with no adapter code from us, and it runs locally.

1. **Hindsight** (coding-agents package, MIT). An official Pi extension, automatic in both directions, a published coding-agent benchmark of its own. Default: one memory bank per git repository. Cross-repository setting: one fixed bank id.
2. **claude-mem** (Apache-2.0). The most widely used tool. A native Pi extension and a local worker. Its own documents say automatic capture is reviewed for Pi 1.0.x only, so it enters only if its smoke test passes on the pinned Pi version. Default: current project. Cross-repository setting: all projects. Its rules-injection mode is registered too.
3. **Fallback for claude-mem:** the most used memory extension built for Pi (`pi-memory`). Its date-based daily log would carry text across repositories on a same-day run, so the harness must control for that or the fallback is reported with that confound.

Rejected, with the reason recorded in the registration: tools that only expose MCP tools (the model decides when to save and search, and making them automatic needs injection code written by us), tools that need a hosted service, and tools that are themselves a coding agent.

Telemetry is switched off for every tool. Each tool is installed from a pinned artefact with auto-update off.

### R6. Primary test

An intersection-union test: R must beat every competitor arm in its cross-repository setting (C1 and C2). Each component is the Experiment 29 exact two-sided paired sign-flip test on the twelve sequence differences, alpha 0.05, with a negative mean on both coding models. The primary hypothesis passes only if every component passes. This needs no multiplicity adjustment and no choice of a "strongest" competitor in advance; the strongest is reported afterwards as the component with the largest p.

Because ties are likely, and a two-sided interval inside `[-margin, +margin]` would wrongly call "fail" a case where R is clearly better but on fewer than six non-tied pairs, the registration defines three gap-free outcomes for each competitor component:

1. **Superior:** the registered primary test passes for that competitor (exact two-sided sign-flip `p < 0.05`, pooled mean `R - competitor < 0`, and negative 6-sequence mean on both coding models).
2. **Not worse:** the registered test does not pass, and the upper bound of the 95% model-stratified paired sequence bootstrap interval for `R - competitor` is below `+margin` (non-inferiority; covers both near-ties and cases where R beats the competitor on fewer than six non-tied pairs).
3. **Inconclusive or worse:** otherwise (the upper bound of the 95% interval is at or above `+margin`).

The margin is the owner's choice before registration, with default 0.5 broken rules per task.

Power: the Experiment 29 registration reports 80.9% power at `d_z = 0.90` from 5,000 simulation trials (with 76.4% at `d_z = 0.85` and 88.1% at `d_z = 1.00`). Provisional smaller-effect values of about 0.48 at `d_z = 0.6` and 0.73 at `d_z = 0.8` come from an uncommitted 3,000-trial re-run and will be replaced by the committed power simulation script's output before registration. The Experiment 29 power simulation is in no committed script, so Experiment 32 commits it. With ties, at least six sequences must differ, all in one direction.

Secondary estimates, with intervals and no p-values: R against R0, R against each vendor-default arm, early against late tasks in the third repository, cost (billed and cache-neutral), bug-fix pass rate, the reversal and one-off checks, injection size, and each tool's side-call health.

Alternatives rejected: naming one competitor in advance (it invites the charge of choosing a weak one), and choosing the competitor from a pilot (a second analysis path that needs its own registration).

### R7. Tasks and rules

Default: draw a fresh task window while keeping the rule machinery unchanged.

- **Kept unchanged from Experiment 29:** the deterministic rule checker (`rules.py`), the 18-item candidate preference pool (`preferences.json`), the plain-English correction text, the lifecycle stress schedule (`one_off_fixme`, `one_off_draft`, `reverse:risks_note`), and the 50% both-models pilot filter rule.
- **Re-derived by a fresh task draw:** a fresh deterministic 12-task main window and a disjoint 12-task pilot window (excluding all tasks used in Experiments 29 to 31) selected by the same shortest-calendar-span rule per repository; and `preferences-frozen.json`, confirmed or re-derived by running the 24-run arm-N pilot filter on the fresh pilot window (Gate G1: at least 5 survivors broken in >= 50% of runs on both models; Gate G2: 20-answer manual hand check >= 90% agreement).
- **Confirming frozen preferences on new tasks:** if all eight Experiment 29 frozen preferences pass the >= 50% both-models filter on the fresh pilot window, those same eight preferences are confirmed for Experiment 32. If any drops below 50% or another pool item enters, the fresh pilot filter output becomes Experiment 32's `preferences-frozen.json` (still drawn from the unchanged 18-item pool and checker, fixed before freeze).

The current twelve tasks have now been used in three experiments, and the product was built from a prototype tuned on them. If the fresh draw cannot pass Gate G1 or Gate G2 within its pilot budget, fall back to reusing the Experiment 29 main tasks and its already-frozen eight preferences, declaring every earlier use in the registration. The owner may choose reuse from the start to save the pilot cost.

### R8. Claude Code exploratory study (separate experiment)

This study is packaged as its own exploratory experiment with the next free index number at planning time, separate from Experiment 32's OSF registration, because `experiments/CLAUDE.md` says one experiment answers one question.

Arms: OMMS through its real plugin hooks, Claude Code auto memory in its default per-repository setting, auto memory pointed at one shared folder, and optionally no memory. Sonnet only. Estimates with intervals; no confirmatory test.

- It cannot run in `--bare` mode. Isolation uses a scratch configuration folder, an `env -i` allowlist, user-only setting sources, strict MCP configuration and telemetry off. The Experiment 31 isolation audit is redone for this setup before any paid run.
- Auto memory is forced on explicitly and the run checks that it is, because it is off by default in some environments.
- The OMMS arm runs the hooks against a scratch web app per sequence. This is the first test of the shipped Claude Code route, where rules arrive as context and not as system prompt.

### R9. Gates before registration (Experiment 32)

All must pass before Experiment 32 is registered on OSF, and each result goes into the registration's list of existing data:

1. `add-user-preferences` is released; the npm version and tarball hash are recorded; it works with the pinned Pi version.
2. Each competitor passes a two-task smoke test (a correction in repository A, then repository B). Pass means: the tool's own store shows the saved item, and the first model request of task B contains a marker from the correction, seen by a neutral recorder extension loaded in every arm. A memory-off control must not contain the marker. A tool that fails three attempts under its documented setting is dropped and reported. It is not replaced by a newly chosen tool.
3. A cost probe on pilot tasks: billed and cache-neutral cost per run, token and request rates against provider limits at the planned concurrency, the model id each API returns, the memory side model spend, and each competitor's own model spend and latency across every provider it calls.
4. The power simulation script is committed and replaces the provisional 3,000-trial power figures.
5. Provider spend caps are raised to cover all registered ceilings (coding models, memory side model, and each competitor's model provider).

The Claude Code isolation audit (R8) is a pre-run gate for the separate Claude Code exploratory study and does not block Experiment 32's OSF registration.

### R10. Freeze clause

Frozen at one git commit, with the SHA-256 of each file in `plan.json`:

- the hypotheses, the null, the primary outcome and contrast, the test, alpha, the three-outcome decision rule (superior, not worse, inconclusive or worse), the non-inferiority margin for the not-worse outcome, the conditions for a withheld verdict;
- the task manifest, the repository orders and the arm rotation;
- the preference pool, the frozen preferences, the rule checker, the correction text and style, the lifecycle stress schedule;
- each arm's treatment: the OMMS npm version and tarball hash and its configuration per arm; each competitor's name, version, artefact hash and configuration; the hash of anything we wrote to attach a tool;
- host versions with auto-update off, flags, tool sets, model ids as the API reports them, thinking level, the side model, the embedding model with file hashes;
- the runner, summariser and analysis code and every imported module from earlier experiments, seeds, bootstrap settings;
- rate cards, ceilings per provider and combined, per-turn reserves, concurrency per model, retry count and backoff, turn timeouts, the budget fallback order;
- the list of existing data: every earlier use of these tasks and rules, and every pilot, probe and smoke run, with what was looked at in each.

Two commit fields replace the single one that caused confusion in Experiment 29: `registered_commit` never changes, and `run_gate_commit` moves only in the same commit as a numbered amendment. The runner refuses to start unless the working tree is clean and descends from `run_gate_commit`.

### R11. Amendment clause

- **Operational change.** Documentation, recording the OSF link, logging that changes no prompt, tool, budget or score. Committed and listed in the report. No amendment needed.
- **Results-blind amendment.** Keeps the confirmatory test only if all of these hold: no outcome has been inspected for any cell in any arm; the trigger is not an outcome (an error code, a crash, a ledger value, a quota message, a failed smoke check, an injection of size zero, a version mismatch); it is appended to `plan.json` with its id, time, trigger, change, the original value, the affected cells and `outcomes_inspected: false` before any affected work resumes; it does not alter the outcome, contrast, test, decision rule, tasks, rules or any arm's treatment, except to restore a registered treatment after a defect; and it is posted as an OSF update before unblinding.
- **Change after unblinding.** The registered analysis stays the confirmatory result. The changed analysis is reported beside it as post-hoc exploratory.
- **Preservation.** No amendment edits or deletes a recorded row or ledger entry. Superseded rows move to an archive folder with checksums.

"Results-blind" is enforced by tooling this time: the runner's progress view shows status, cost and side-call health only, and hides grades.

### R12. Pre-declared edge cases

| Case                                            | Handling                                                                                                                                                                                                                                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| E1 Provider outage, transient errors            | Retry three times with backoff on the restored snapshot. An outage detector stops all workers after a run of consecutive errors. A sequence never moves past an unresolved cell. Unresolved after the restart window: the whole sequence restarts in a fresh home                    |
| E2 Rate limits                                  | Treated as infrastructure errors. Concurrency may be lowered by amendment, never raised above the registered value                                                                                                                                                                   |
| E3 Spend caps and ledgers                       | Stranded reservations are settled at startup and logged. A ceiling may rise by amendment only to cover stranded reservations or the settled cost of registered cells, never to add cells                                                                                             |
| E4 Model withdrawn or updated                   | Each turn logs the model id the API returns. A mismatch stops that model's half. Completed sequences are kept. A silent update under the same id cannot be detected and is stated as a limit. Arms rotate within each repeat so drift hits all arms alike                            |
| E5 Budget shortfall                             | Decided from probe cost only, in this order: drop N on that model, then O, then run three repository orders. Never drop R or a competitor                                                                                                                                            |
| E6 Usable rows                                  | Completed turns and agent errors are usable. An exhausted infrastructure error is excluded and counted by model and arm. The latest usable row wins                                                                                                                                  |
| E7 Harness bug during the run                   | Must be found through a non-outcome signal. Rows where an arm's registered treatment was not delivered are invalid. Fix by amendment with a regression test; re-run every arm of each affected sequence                                                                              |
| E8 Rule-checker or grading bug after unblinding | The registered checker gives the confirmatory verdict. The corrected checker is a post-hoc sensitivity analysis. Before unblinding, a positive-case audit on pilot rows and a hand check of 20 answers with arm labels hidden are allowed; agreement under 90% withholds the verdict |
| E9 Competitor fails its smoke test              | See R9. Dropped and reported, not replaced. If every competitor fails, the primary falls back to R against R0                                                                                                                                                                        |
| E10 Competitor crashes during the run           | If the agent turn completes, the row is usable and the failure is logged. Above a registered share of failed memory steps the arm is flagged "degraded"; it stays in the test and the flag is reported                                                                               |
| E11 Competitor releases a new version           | No upgrades. Noted and ignored                                                                                                                                                                                                                                                       |
| E12 Attachment code we wrote                    | Kept to harness flags and configuration. Anything more is pinned, published with the data, written only from the vendor's documented interface, checked against the vendor's own minimal example, and listed as a limit                                                              |
| E13 Only one coding model completes             | The cross-provider pass needs both. With one, the verdict is labelled single-model; with six sequences one tie puts 0.05 out of reach, and the verdict is then withheld                                                                                                              |
| E14 Stopping rule                               | No interim look at outcomes. Stop when every planned cell is done or a reservation would pass a ceiling. Missing primary cells withhold the verdict. No extension after unblinding                                                                                                   |
| E15 Bug in the released feature                 | Not patched during the run: the released behaviour is what is under test. A fault in our harness is E7                                                                                                                                                                               |

### R13. Budget

Measured figures: Sonnet about $0.06 per run; Hydrogen about $0.31 per run; Claude Code between $0.07 and $0.15 per run. Planned coding-model costs with a 25% margin:

| Study and part                                                   | Runs       | Anthropic  | Google       |
| ---------------------------------------------------------------- | ---------- | ---------- | ------------ |
| Experiment 32 (2 competitors pass): six primary arms, Sonnet     | 432        | $35        |              |
| Experiment 32 (2 competitors pass): six primary arms, Hydrogen   | 432        |            | $168         |
| Experiment 32 (2 competitors pass): two vendor-default, Sonnet   | 144        | $11        |              |
| Experiment 32 (1 competitor passes): five primary arms, Sonnet   | 360        | $27        |              |
| Experiment 32 (1 competitor passes): five primary arms, Hydrogen | 360        |            | $140         |
| Experiment 32 (1 competitor passes): one vendor-default, Sonnet  | 72         | $6         |              |
| Experiment 32 (0 competitors pass, E9): four arms, Sonnet        | 288        | $22        |              |
| Experiment 32 (0 competitors pass, E9): four arms, Hydrogen      | 288        |            | $112         |
| Claude Code exploratory study (R8), three or four arms, Sonnet   | 216 to 288 | $20 to $43 |              |
| Gemini size sweep (R14), Neon                                    | 144        |            | $78 to $280  |
| Gemini size sweep (R14), Carbon                                  | 144        |            | $104 to $373 |

Experiment 32 coding-model totals by smoke-test outcome: 1,008 runs ($46 Anthropic, $168 Google) when both competitors pass; 792 runs ($33 Anthropic, $140 Google) when one competitor passes; and 576 runs ($22 Anthropic, $112 Google; no vendor-default arms, primary becomes R against R0) when neither competitor passes.

**Memory side-model and competitor-provider ceilings (set from the probe).** In addition to the coding-model ceilings above, Experiment 32 registers:

- a ceiling for the memory side model (DeepSeek V4.1 Flash on OpenRouter, tracked on `output/spending-openrouter.json`), sized from the probe with a 25% margin (in Experiment 29, OMMS side-model settled spend was $0.12 across 720 runs under a $10.00 ceiling; if a competitor also routes calls through OpenRouter, the OpenRouter ceiling covers all OpenRouter-using arms); and
- a separate per-provider ledger and ceiling (`output/spending-<provider>.json`) for every other provider called by a passing competitor (OpenRouter or any other API), also set from the probe with a 25% margin and summed into the combined ledger (`output/spending.json`).

Pre-freeze costs budgeted outside the main-run ceiling table: the pilot for a fresh task draw, and the probe and smoke runs. The wide range for the Gemini size sweep comes from caching: Hydrogen's billed cost was about 27% of its cache-neutral cost, and it is unknown whether the larger models cache as well. The probe settles it.

### R14. Gemini size sweep (exploratory)

Exploratory, not registered, taking the next free index number at planning time. The prototype rules file against the per-repository file on Gemini 4 Neon and Gemini 4 Carbon, 144 runs each, so that the result lines up with the Hydrogen half of Experiment 29. Question: do the savings grow with model size as they did on Anthropic models (about 6%, 16% and 25%)? A four-task probe per model comes first. Each model has a go or no-go threshold on probe cost, fixed in the plan before the probe.

### R15. Paper

One journal paper covering Experiments 29 to 32 plus the Claude Code exploratory study (and the Gemini size sweep if completed). Target Information and Software Technology in about mid-March 2027, with Journal of Systems and Software as the fallback. Both are single-anonymous, which matters because the product name leads to a public repository that names its author. A double-anonymous conference would need an anonymised package and could still be traced.

Write now: introduction, related work, method, the confirmatory results of Experiment 29 with its two post-freeze amendments reported as deviations, the exploratory results of Experiments 30 and 31, threats to validity, the conflict-of-interest statement and the AI-use disclosure. Wait for Experiment 32 and the Claude Code exploratory study: the product comparison, the abstract, the conclusions, the final package.

Framing: lead with the lifecycle (confirm, retire, guard) and the ablations, not with the comparison against a per-repository file, which a reviewer may find close to self-evident. Follow the ACM SIGSOFT Empirical Standards and the published guidelines for studies that use language models. Every coding model so far is closed-weight; state that as a limit unless the Gemini size sweep adds an open-weight model.

### R16. Data release

1. Now: an encrypted private second copy of the three raw archives on separate media, verified against the recorded checksums, and recorded in the data-locations file kept outside the repository.
2. Before submission: a deterministic scrub script that logs every change, run on copies only, followed by a zero-hit scan and a manual spot check. It covers absolute paths in evidence logs, session files, run records, container mounts and folder names; the Claude Code scratch home; key patterns; and SQLite files, which need a query-level scrub and a vacuum because a text search misses write-ahead pages. Benchmark issue text is replaced by instance ids and the dataset revision. Separately, record the five historical already-committed `DONE` experiment files on `main` (`experiments/01`, `05`, `06`, `24`) that hold a home-directory path so the owner decides whether to leave them untouched under the read-only `DONE` rule or scrub them in an authorised follow-up commit.
3. At submission: one Zenodo record with a reserved DOI holding Experiments 29 to 32 and any completed companion exploratory studies (the Claude Code study and the Gemini size sweep), published then because the journal expects a data link. End the Experiment 29 OSF embargo and link the DOI under the registration. Code under the repository licence, data under CC BY 4.0.
4. After acceptance: a new version if needed. The concept DOI is the one cited.

Not to be undone once done: ending the embargo, publishing a DOI, and anything pushed to the public repository. Each needs the owner's explicit word.

Experiments 30 and 31, the Claude Code study and the Gemini size sweep stay labelled exploratory and not pre-registered. A retrospective OSF record is optional and, if filed, is titled as retrospective.

## Risks / Trade-offs

- [The feature slips, and the registration slips with it] → The draft, the gates and the paper sections proceed in parallel; only the filing waits.
- [A competitor ties or R wins on fewer than six non-tied pairs, so the primary test fails] → The three-outcome reading in R6 (superior, not worse, inconclusive or worse) lets the result be stated without a gap. Matching or edging out a widely used tool is still a publishable result for a simpler design.
- [Both competitors fail the smoke test] → Registered fallback to R against R0, reported as such.
- [Fairness of settings is challenged] → Both vendor-default and cross-repository settings are run and reported; settings come from vendor documents and are fixed before data collection.
- [Hydrogen cost exceeds the Google credit] → The fallback order in E5, decided from probe cost only.
- [The Claude Code route injects rules as context and performs worse than the system-prompt route tested before] → That is a finding. The Claude Code study is its own exploratory experiment (R8) and cannot sink Experiment 32's primary test.
- [The scrub misses an identifier] → Zero-hit scan, manual check, and a restricted record first if there is any doubt.
- [Author evaluates own product] → Declared. Mitigated by a neutral host, deterministic graders, pinned competitor versions and a public package.

## Open Questions

These are the owner's choices. Each has a default, and the tasks are written for the default. None changes the task breakdown.

1. Margin for the not-worse outcome in R6 (default 0.5 broken rules per task).
2. Fresh task draw or reuse of the Experiment 29 tasks (default fresh, with reuse as the fallback).
3. Restart window for an unresolved cell (default 72 hours).
4. Whether the combined spending ceiling may move at all by amendment (default no; only per-provider ceilings under E3).
5. The share of failed memory steps that flags a competitor arm as degraded (default 10%).
6. Whether a single-model verdict is registered at all (default yes, labelled).
7. Whether a patch release of OMMS during the run voids it (default no; the pinned version is tested).
8. Whether the Gemini size sweep adds an open-weight coding model to answer the open-model guideline (default no; stated as a limit).
9. Whether to ask each competitor's maintainer to review its settings before registration (default yes, by a public issue, with a two-week window).
