# Proposal

## Why

Experiments 29 to 31 show that a learned per-user rules file carries a user's standing rules into a new repository, but the evidence stops short of a publishable paper in three ways: the tested design is a prototype and not the released product, no third-party memory tool was compared, and the data exists as one local copy of each archive. This change records the remaining research programme in one place so that no step is lost between sessions: the Experiment 31 wrap-up, a second registered experiment against competitors, an exploratory model-size sweep, the paper, and the data release.

## What Changes

- Add a tracked plan for the rest of the Paper B programme. It changes no product behaviour.
- **Experiment 31 wrap-up.** Remove home-path strings from its runner, tests, protocol and report, set `experiment.json` status to `DONE`, add the folder `AGENTS.md` and `CLAUDE.md` symlink, then commit, review and merge its report and index entry.
- **Experiment 32 (Confirmatory, own OSF registration).** Compare the released OMMS `user-preferences` feature with third-party memory tools on the Pi coding agent, on two coding models from two providers. The design fixes the freeze clause, the amendment clause and fifteen pre-declared edge cases before any paid run.
- **Claude Code host study (exploratory, next free index number at planning time).** Compare the released OMMS Claude Code plugin hooks against Claude Code's built-in auto memory (default per-repository and shared-folder settings) as its own experiment, because `experiments/CLAUDE.md` says one experiment answers one question.
- **Gemini size sweep (exploratory, next free index number at planning time).** A model-size sweep of the prototype against the per-repository file on two larger Gemini models, started only after a cost probe.
- **Paper.** Write the sections that depend only on Experiments 29 to 31 now. Target a single-anonymous journal in March 2027.
- **Data release.** Make a private second copy of the raw archives now, build a logged scrub, and deposit one versioned Zenodo record at submission. End the OSF embargo of the Experiment 29 registration at that point.
- Fix a home-path string in one tracked proposal document, and record five historical `DONE` experiment files that hold a home path as a known read-only item for the owner to decide at data release.

This change depends on `add-user-preferences`: Experiment 32 and the Claude Code exploratory study test the released feature and pin its npm version, so neither can start before that change is released. Neither depends on `fix-embedding-task-format`.

## Capabilities

### New Capabilities

None. The change adds experiment folders, documents and files outside `src/`. It sets `skip_specs: true` because no requirement of the product changes.

### Modified Capabilities

None.

## Impact

- New folders under `experiments/` for Experiment 32, the Claude Code exploratory study and the Gemini size sweep (the latter two taking the next free index number at planning time), each with its own `AGENTS.md`, `CLAUDE.md` symlink, plan, protocol, runner, tests and report, plus index entries in `experiments/EXP_README.md`.
- Edits to `docs/proposals/paper-b-conclusion-user-preferences.md` (one path string) and to Experiment 31 in its own branch (`run.py`, `test_exp31.py`, `protocol.md`, `report.md`, `experiment.json`, plus `AGENTS.md` and `CLAUDE.md` symlink).
- Nothing under `src/`, `web/`, `tests/` or `hooks/` changes. `ci:local` is unaffected: it globs `tests/*.test.ts`, and ESLint, Prettier and `tsc` ignore `experiments/`.
- Paid model calls on Anthropic, Google, OpenRouter and any other provider a competitor uses. Each experiment needs the owner's approval before any paid call, and each stops at its registered spending ceiling.
- Third-party memory tools are installed only in scratch homes and containers, from pinned artefacts, with their telemetry switched off.
- Outside the repository: an OSF registration, a Zenodo record, and copies of the raw archives. The repository is public, so no new or edited committed file may hold personal names, home paths or keys. Five older committed files in `DONE` experiment folders (`experiments/01`, `05`, `06`, `24`) already hold a home path and stay read-only under the experiment rule; they are recorded as a known item for the data-release scrub and for the owner to decide.
