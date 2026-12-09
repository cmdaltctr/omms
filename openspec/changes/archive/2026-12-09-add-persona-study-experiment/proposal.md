# Proposal

## Why

OMMS stores memory per project, so a correction a user gives in one repository is lost when they open another. A user-level persona could carry such standing preferences across projects, but there is no measured evidence that it works or what it costs. Experiment 29 gets that evidence with a prototype, before any product work, and gives the project a short paper.

## What Changes

- Add the research plan [`docs/proposals/paper-b-user-preferences.md`](../../../docs/proposals/paper-b-user-preferences.md), version 3 of the learned user-preferences study (5 arms `N, M, L, P, O`, 6 balanced $3!$ repository permutations = 720 main runs, pooled sequence-level H1 `P vs L`).
- Add `experiments/29-generation-user-persona-2026-12-08/` with its protocol, frozen plan, preference pool and folder rules.
- Add a learned user-preferences prototype as a Pi extension inside that folder: preference items with the states candidate, confirmed and retired, a `user-preferences.md` file the user can read and edit, a learning step over the user's messages, and injection of confirmed items under a token budget.
- Add a Pi extension that runs the agent's shell inside the task's SWE-bench container.
- Add rule checkers for the scripted user's preferences, a correction message builder and an oracle prompt block.
- Add a runner that builds the task manifest, drives the Pi coding agent headless through the sequences with one correction turn per task, records token usage by billing tier, prices it, checkpoints, and enforces a budget ceiling.
- Add a summariser for the pilot filter and the planned tests, and an analysis file.
- Add unit tests for all of the above that need no model call, no Docker and no network.
- Add the experiment to the index in `experiments/EXP_README.md`.

Running the pilot or the main experiment is outside this change. Each paid run needs the operator's approval.

A persona feature in the OMMS product is outside this change. If the experiment supports it, a later change proposes it for every host.

## Capabilities

### New Capabilities

None in the production memory system. This change adds experiment code and records its plan.

### Modified Capabilities

None. `profile-learning`, the retrieval capabilities and the host contracts keep their requirements. The change sets `skip_specs: true` because experiment code does not change them.

## Impact

- New files live under `experiments/29-generation-user-persona-2026-12-08/`, `docs/proposals/` and this change folder. One table is added to `experiments/EXP_README.md`.
- No file under `src/`, `web/`, `tests/` or `hooks/` changes. No dependency, lockfile or version changes.
- Python code uses the standard library only. The TypeScript code imports Pi's types for type checking only.
- `ci:local` is unaffected: it globs `tests/*.test.ts`, and ESLint, Prettier and `tsc` ignore `experiments/`.
- A later run reads the Anthropic API through the Pi coding agent, pulls SWE-bench container images, and writes only inside the experiment's ignored `output/` and `corpus/` folders.
- The repository is public. Committed files hold no personal names, home paths or keys.
