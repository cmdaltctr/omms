# Tasks

Groups 1, 2 and 7 can start now. Groups 3 and 5 wait for the release of `add-user-preferences`. Group 4 waits for group 3. Group 6 waits only for Google credit. Groups 8 and 9 close the programme. No task makes a paid model call without the owner's approval for that experiment, and every experiment follows `experiments/CLAUDE.md`.

## 1. Housekeeping that has no dependency

- [x] 1.1 Make an encrypted second copy of the three raw output archives (Experiments 29, 30, 31) and the offline embedding replay archive on separate media; verify each against its recorded SHA-256 and record the copy in the data-locations file kept outside the repository. Done when all four checksums match and the entries read "second copy: made".
- [x] 1.2 Replace the home-path string in `docs/proposals/paper-b-conclusion-user-preferences.md` with a neutral placeholder. Five historical committed files in already-`DONE` experiment folders on `main` (`experiments/01`, `05`, `06`, `24`) also hold a home path and stay read-only under `experiments/CLAUDE.md`; record them as a known item for the owner's decision in task 9.2. Done when a search of tracked files for a home-directory prefix returns no hit in `docs/` and Prettier passes on the file.
- [x] 1.3 In the Experiment 31 branch, replace the hard-coded home-directory path in all four files that hold it: `run.py` default and `test_exp31.py` (read from the environment or use neutral test paths), `protocol.md` (neutral placeholder), and `report.md` (tilde or neutral archive path). Done when `test_exp31.py` passes and a search of non-output files in that folder for a home-directory prefix returns no hit.
- [x] 1.4 In the Experiment 31 branch, set `"status": "DONE"` in `experiment.json` and add the folder `AGENTS.md` and `CLAUDE.md` symlink required by `experiments/AGENTS.md`, then commit, review and merge the branch (report, `experiment.json`, `AGENTS.md`/`CLAUDE.md`, index row). Done when `experiment.json` reads `"DONE"`, the folder meets `experiments/AGENTS.md`, and `experiments/EXP_README.md` on `main` lists Experiment 31 as DONE and links its report.
- [x] 1.5 Verify on the live OSF registration history that Experiment 29 post-freeze amendments A7 and A8 appear under the approved OSF update `6b1d90103be03d3b13faf729` already recorded in `experiments/EXP_README.md`. Done when the live history matches the recorded update, or a follow-up update is drafted for the owner if anything is missing.

## 2. Draft the Experiment 32 registration

- [x] 2.1 Write the registration draft for Experiment 32 (Pi only) from `design.md` R3 to R13 (excluding R8, which is its own exploratory experiment), using the section structure of the Experiment 29 `preregistration.md`, with a marked placeholder for every value that the gates in group 3 will supply (OMMS version and hash, competitor versions and hashes, host versions, fresh-draw or reused task manifest and frozen preferences, committed power table, measured costs, and ceilings for coding models, the memory side model and each competitor's model provider). Done when the draft exists and a list of every placeholder is at its top.
- [x] 2.2 Write the freeze clause, the amendment clause and the fifteen edge cases in full registration wording, each traceable to an incident in Experiments 29 to 31. Done when each clause names its trigger, the action and who decides.
- [x] 2.3 List the owner's choices from `design.md` Open Questions with the default and the consequence of each alternative, and get the owner's answers. Done when each choice has a recorded answer.
- [x] 2.4 Record the existing-data statement: every earlier use of the tasks and rules, and what was inspected in each. Done when Experiments 29, 30 and 31 and the offline replay are each listed.

## 3. Experiment 32 registration gates (after `add-user-preferences` is released)

- [x] 3.1 Create the Experiment 32 folder (`32-generation-user-preferences-competitors-<YYYY-MM-DD>/`) with `AGENTS.md`, the `CLAUDE.md` link, `protocol.md`, `plan.json`, and a PLANNED index entry; choose Confirmatory size with the owner. Done when the folder passes the experiment format check and the index lists it.
- [x] 3.2 Record the released OMMS npm version and tarball hash and confirm the published Pi extension loads on the pinned Pi version with the feature on and with it off. Done when a two-task run shows a `<user-preferences>` block in arm R and none in arm R0.
- [x] 3.3 Write the neutral recorder extension that records each model request of the study's synthetic benchmark sessions, and load it in every arm. It is study tooling, not part of OMMS: it writes only to the experiment's gitignored `output/` folder, never to the OMMS log, and it runs only inside the experiment harness. Done when its test shows the recorded request for a fixed prompt, it changes no request, and no record lands outside `output/`.
- [x] 3.4 Run the live two-task smoke test for each primary competitor in its vendor-default and cross-repository settings (`Hindsight` with `codebaseSurvey: false`, and `claude-mem` proving `CLAUDE_MEM_PROJECT_ENVIRONMENTS` cross-repository recall on Pi), telemetry off, from pinned artefacts (testing star-ranked fallbacks `OpenViking`, `agentmemory`, `pi-memory` only if a primary fails three substantive attempts). Done when each tested tool has a pass or a documented drop after three attempts, with the recorded requests kept as evidence.
- [x] 3.5 If the task draw is fresh, draw fresh deterministic 12-task main and pilot windows (excluding tasks from Experiments 29 to 31) and run the 24-run arm-N pilot filter on the unchanged 18-item pool and checker (Gate G1 >= 5 survivors broken in >= 50% on both models; Gate G2 20-answer hand check >= 90% agreement) to confirm the eight Experiment 29 frozen preferences or derive Experiment 32's `preferences-frozen.json`. Done when Gate G1 and Gate G2 pass and `preferences-frozen.json` is written, or the fallback to the Experiment 29 tasks and frozen preferences is recorded with the reason.
- [x] 3.6 Run the cost probe on pilot tasks for both coding models and every passing arm. Done when billed and cache-neutral cost per run, rate-limit headroom, returned model ids, memory side-model spend, and each competitor's own model spend by provider are written to the plan.
- [x] 3.7 Commit the power simulation script and its output, replacing the provisional 3,000-trial figures in `design.md` R6. Done when the script reproduces the registered power table (including the 5,000-trial `d_z = 0.90` check) from a fixed seed.
- [x] 3.8 Build the runner, summariser and analysis within the Confirmatory script limit, reusing the earlier tasks, rule checker, ledger, outage guard and stranded-reservation settlement; add the hidden-outcome progress view, immediate stuck-cell notification and 1-hour sequence restart, provider and returned-model-id logging per row, the fixed-sequence R6 test (`H1a` `R` vs `R0`, then `H1b` competitor IUT with the three-outcome reading: superior, not worse, inconclusive or worse), per-provider competitor ledgers, and the `registered_commit` clean-tree and frozen-file check. Done when the experiment's test file passes with fake hosts and proves that the runner refuses a dirty or unrelated tree.
- [x] 3.9 Fill every placeholder in the draft, set the coding-model, memory-side-model, competitor-provider and combined ceilings (with combined buffer) from the probe (using the matching smoke-test row from R13), and check external provider spend caps and prepaid balances against the ceilings. Done when the draft has no placeholder left and provider caps or planned top-ups are recorded.

## 4. Register and run Experiment 32

- [x] 4.1 Freeze the plan in an approved commit, export the registration, and have the owner file it on OSF before 2027-02-19. Done when the OSF link and date are recorded in `plan.json` by an operational commit.
- [x] 4.2 Run Experiment 32 on both coding models (and vendor-default arms on Sonnet, if any competitor passed) under the registered ceilings, with checkpoints and resume. Done when every planned cell has a usable row or a counted exclusion, and every ledger is under its ceiling.
- [x] 4.3 Run the pre-unblinding checks allowed by the registration (positive-case audit, hand check with arm labels hidden). Done when agreement is recorded.
- [x] 4.4 Run the registered analysis once, write `report.md` with the `H1a` and `H1b` verdicts (including superior, not worse, or inconclusive or worse per competitor), every amendment and every exclusion, and update the index. Done when each number in the report cites an output file.
- [x] 4.5 Archive the raw output with a checksum, make its second copy, set `experiment.json` status to `DONE`, and merge the experiment branch. Done when the archive is recorded outside the repository and the index on `main` lists Experiment 32 as DONE.

## 5. Claude Code exploratory study (after `add-user-preferences` is released)

- [ ] 5.1 Plan the Claude Code study as its own exploratory experiment with the next free index number at planning time (`AGENTS.md`, `CLAUDE.md` symlink, `protocol.md`, `plan.json`, PLANNED index entry; arms, ceilings and owner size choice). Done when the folder passes the experiment format check and the index lists it.
- [ ] 5.2 Redo the Claude Code isolation audit without `--bare`, and check that auto memory is forced on and writes to the expected folder in both the default and shared-folder settings. Done when the audit lists every source of configuration and shows none leaks from the operator's own setup.
- [ ] 5.3 Run a short cost probe on Claude Code for the OMMS hooks arm and auto memory arms, set the ceilings (including the memory side-model ceiling), and get owner approval. Done when probe costs and ceilings are recorded in `plan.json`.
- [ ] 5.4 Run the Claude Code study on Sonnet under its ceilings, write `report.md` labelled exploratory with intervals and no confirmatory test, archive the output with a checksum, set `experiment.json` status to `DONE`, and merge. Done when the index on `main` lists the experiment as DONE.

## 6. Gemini size sweep (exploratory)

- [ ] 6.1 Plan the Gemini size sweep with the next free index number at planning time: question, go or no-go cost threshold per model, ceilings, and the owner's size choice. Done when the folder (`AGENTS.md`, `CLAUDE.md` symlink, `protocol.md`, `plan.json`) and PLANNED index entry exist.
- [ ] 6.2 Run a four-task probe on Gemini 4 Neon and Gemini 4 Carbon. Done when billed and cache-neutral cost per run and the cache-read share are recorded and the go or no-go rule is applied.
- [ ] 6.3 Run the sweep for each model that passed, the prototype rules file against the per-repository file, 144 runs per model. Done when every cell has a usable row or a counted exclusion.
- [ ] 6.4 Write the report with the savings by model size beside the Anthropic figures from Experiment 30, labelled exploratory, archive the output, set `experiment.json` status to `DONE`, and merge. Done when the index lists the experiment as DONE.

## 7. Paper sections that need no new data

- [ ] 7.1 Write the method section: tasks, rules, the simulated user, arms, outcome, test, and the lifecycle of the rules file. Done when each design fact cites the registration or a protocol file.
- [ ] 7.2 Write the results for Experiment 29, with amendments A7 and A8 reported as deviations and the two freeze commits explained. Done when every figure matches the report.
- [ ] 7.3 Write the exploratory results for Experiments 30 and 31 and the offline embedding replay, each labelled exploratory. Done when every figure matches its report.
- [ ] 7.4 Write related work, threats to validity, the conflict-of-interest statement and the AI-use disclosure, following the empirical standards and the language-model study guidelines. Done when each listed threat states its direction and its mitigation.
- [ ] 7.5 Re-check the target journal's guide for authors (word limit, data policy, open-access cost) and the fallback's, and record the dates checked. Done when the checks are dated within a month of submission.

## 8. Paper sections that need Experiment 32 and the Claude Code study

- [ ] 8.1 Write the product comparison (from Experiment 32 and the Claude Code exploratory study), the abstract and the conclusions. Done when every claim maps to a registered analysis or is labelled exploratory.
- [ ] 8.2 Check the manuscript against the empirical standards checklist and the word limit. Done when the checklist is filled and attached.

## 9. Data release

- [ ] 9.1 Write the scrub script: deterministic, logs every change, covers the items in `design.md` R16. Done when its tests show a planted path, key and database row are removed and the log lists each.
- [ ] 9.2 Run the scrub on copies of all archives, then a zero-hit scan and a manual spot check; present the five historical `DONE` experiment files on `main` (`experiments/01`, `05`, `06`, `24`) that hold a home-directory path so the owner decides whether to leave them untouched under the read-only `DONE` rule or scrub them in an authorised follow-up commit. Done when the scan report shows no hit for home paths, usernames, emails, key patterns or billing ids in the release package and the owner's decision on the historical files is recorded.
- [ ] 9.3 Check the providers' terms on publishing model outputs and the benchmark's terms on redistributing issue text. Done when each is recorded with the page and the date read.
- [ ] 9.4 Prepare the Zenodo draft with a reserved DOI, licences, and fresh `SHA256SUMS`. Done when the owner has reviewed the draft record.
- [ ] 9.5 With the owner's explicit approval: publish the record, end the Experiment 29 OSF embargo, and link the DOI under both registrations. Done when the DOI resolves and both registrations show it.

## Workflow follow-up

- Archive this change when groups 1 to 9 are done, or split what remains into a new change if the programme is cut short.
- Experiment folders, once DONE, are read-only.
