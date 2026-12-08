# Design

## Context

Experiment 29 asks one question: does a persona learned from a user's corrections cut the preference violations of a coding agent after the user moves to a new repository? The research plan is in [the proposal](../../../docs/proposals/paper-b-user-persona.md). The experiment plan is in [the protocol](../../../experiments/29-generation-user-persona-2026-12-08/protocol.md).

OMMS has a user profile today. It cannot stand in for the persona. It injects a profile item only when a project memory also matched the prompt and the item passes a similarity check against the prompt (`src/core/retrieval.ts`, `src/services/user-profile/profile-context.ts`). A standing preference such as "add a regression test" seldom resembles an issue description, so it would seldom be injected.

The study runs on one host, the Pi coding agent, across two agent providers (`anthropic/claude-sonnet-5-5` and `google/gemini-4-hydrogen`), with vendor-neutral `openrouter/deepseek/deepseek-v4.1-flash-1017` fixed for OMMS capture and persona extraction (matching live OMMS configuration) and `anthropic/claude-haiku-5-5` for the mechanics check. OMMS runs as shipped. Nothing in `src/` or `web/` changes.

## Goals / Non-Goals

**Goals**

- A persona prototype that works as a Pi extension: it learns preference items from what the user writes, tracks each item as candidate, confirmed or retired, keeps them in a file the user can read and edit, and injects confirmed items into the prompt.
- A runner that plays a scripted user over a fixed sequence of SWE-bench Verified tasks, in four arms and two models, with one correction turn per task.
- Rule checkers that decide from the patch and the final message which preferences the first answer broke.
- A cost record per task that counts agent turns, OMMS capture calls and persona-building calls.
- A summariser and an analysis file that run only the tests named in `plan.json`.
- Unit tests for all of it that need no model call, no Docker and no network.

**Non-Goals**

- No persona feature in the OMMS product. Moving the prototype into `src/` is a later change, with host parity for every host.
- No change to the shipped user profile.
- No paid model run and no experiment run in this change. A run needs separate approval.
- No Claude Code, OpenCode or Antigravity arm.
- No comparison of embedding models or rerankers.

## Decisions

### D1. The persona is experiment code, in TypeScript

The persona lives in `experiments/29-generation-user-persona-2026-12-08/pi-ext/`. Pi loads extensions as TypeScript, and a later product version would be TypeScript in `src/services/`, so the pure logic is written once in the language it will keep.

- `persona-core.ts`: pure functions. No file access, no network, no Pi import.
- `persona-core.test.ts`: Bun tests for it.
- `study-extension.ts`: the Pi glue. It reads and writes files, calls the model and registers Pi handlers.

Alternative considered: Python logic behind a thin extension. Rejected because every prompt would start a Python process and the logic would need a second port later.

### D2. The persona file is the source of truth for state

`user-persona.md` holds every item, its state and its support count. Only lines under `## Confirmed` are injected. A user who deletes a line or moves it under `## Retired` stops its injection, whatever the evidence says.

```markdown
# User persona

Preferences learned from what you wrote. Edit or delete any line.
Only the items under "Confirmed" are sent to the agent.

## Confirmed

- [p1] Add a regression test with every fix. (support: 3 sessions)

## Candidates

- [p4] Keep the final message under 150 words. (support: 1 session)

## Retired
```

Evidence lives beside it in `persona-evidence.jsonl`, one line per support event: time, item id, session id, project path, the files that session changed, and the preference sentence. The lifecycle reads the evidence; the file gates injection.

### D3. Lifecycle

1. A preference the user states starts as a candidate.
2. A candidate becomes confirmed when it has support from 2 separate sessions whose changed-file sets do not overlap. A file is its project path plus its path in the project, so `setup.py` in two repositories is two files. This adapts the non-overlapping-file confirmation rule of TokenEconomizer (arXiv 2610.22732, which uses 3 tasks for an unprompted miner) to explicit user corrections so items confirm before block 3 even if OMMS recalls corrections inside each repository. Both numbers come from `settings.persona` in `plan.json`.
3. A statement that contradicts an item retires it. The study never triggers this, because the scripted user never changes their mind. Unit tests cover it.
4. Retired and deleted items never come back from old evidence. New support after retirement starts a new candidate.

### D4. Learning step

Learning runs once per finished prompt, in the Pi event that fires when the agent has settled. The extension takes the user messages of the session that it has not yet processed and sends them to the persona model with the current item list. It makes no call when there is no new user message. The task prompt goes through the same step as any other user text; the model is told to return only standing preferences about how the user wants work done, and nothing about the task at hand. The model returns JSON: for each standing preference it found, either the id of the item it supports, the id of the item it contradicts, or the text of a new item. `persona-core.ts` validates the JSON and applies the lifecycle. A reply that fails validation changes nothing and is logged. An item gains at most one support event per session.

The persona model is fixed at `openrouter/deepseek/deepseek-v4.1-flash-1017` for every agent model, keeping extraction vendor-neutral across the Anthropic and Google agent arms. The extension calls it through Pi's model registry using `OPENROUTER_API_KEY` passed by the runner (from the environment or `~/.config/omms/secrets/openrouter.key`). Each call appends one line to `persona-usage.jsonl`: time, session id, model, the five token counts, `ok`, and an error code when it failed. A failed call changes no state, and the agent run carries on.

The persona sees conversation text only. It never sees the rule checkers, their names or their results.

### D5. Injection

On every prompt the extension reads `user-persona.md`, takes the confirmed items in file order, and stops before the estimated size passes the budget (default 400 tokens, estimated as characters divided by 4). It appends this block to the end of the system prompt:

```text
<user-persona>
The user stated these standing preferences in earlier sessions. Follow them unless the current request says otherwise.
- Add a regression test with every fix.
</user-persona>
```

The extension returns the whole prompt with the block added, as OMMS does. It does not use a Pi prompt section. Pi 1.8.0 ignores every prompt section once an earlier extension has returned a whole prompt, so a section would be lost on each prompt where OMMS recalled a memory. A no-cost run with a stand-in for OMMS proved both orders give a prompt that holds both blocks, and proved that the section route loses the persona.

Every prompt, in every arm, appends one line to `injections.jsonl`: time, session id, the size of the OMMS block in characters, the persona item ids and their estimated tokens.

### D6. Arms

| Arm | Extensions loaded                       | Prompt                                      |
| --- | --------------------------------------- | ------------------------------------------- |
| N   | study extension, persona off            | task prompt                                 |
| M   | OMMS, then study extension, persona off | task prompt                                 |
| P   | OMMS, then study extension, persona on  | task prompt                                 |
| O   | study extension, persona off            | task prompt plus every surviving preference |

OMMS in arms M and P runs with its shipped retrieval defaults. Profile learning, profile injection, skill learning, backfill, the capture retry queue and the update check are off, so that "project memory" means project memory only and every capture attempt stays tied to its own session. The OMMS capture model is fixed at `deepseek/deepseek-v4.1-flash-1017` via OpenRouter (`openai-chat` at `https://openrouter.ai/api/v1`, `memoryApiKey: "env://OPENROUTER_API_KEY"`).

Extensions load in this order: `container-shell.ts`, then OMMS in arms M and P, then `study-extension.ts`. The container shell and the study extension load in every arm, so that the shell and the logging are the same everywhere.

### D7. Sequence

One sequence is 12 tasks: 4 from each of Django, scikit-learn and Sphinx. Three repeats rotate the repository order so that each repository is the final block once. Every arm in a repeat sees the same tasks in the same order. One scratch home serves one sequence, so OMMS and the persona carry state across its 12 tasks and nowhere else.

Each task is a new Pi session with at most two turns: the task prompt, then one bundled correction if the first answer broke a preference.

### D8. Runner contract

`run.py` owns the sequence. For each task it:

1. prepares the working folder for the task at its base commit;
2. runs Pi headless on the task prompt and stores the event stream;
3. snapshots the patch (tracked and untracked changes against the base commit, so a commit made by the agent still shows) and the final message;
4. grades the snapshot with `rules.py`;
5. if a surviving preference is broken, sends one correction message to the same session, built by `rules.correction_message`;
6. snapshots the final patch and writes one line of `predictions.jsonl` in SWE-bench format;
7. reads token usage for both turns, the OMMS capture attempts and the persona usage, and prices them with the rate card in `plan.json`;
8. appends one row to `output/rows.jsonl` and writes the checkpoint.

The runner never starts a paid request before it has appended a run record and reserved worst-case cost in the combined budget ledger (`experiments/spending.py`) and the matching per-provider ledger (`output/spending-<provider>.json` when `ceilings_by_provider` is set in `plan.json`). It stops when the next reservation would pass either ceiling. A turn that costs more than its reservation books the excess as a second ledger entry. If the ledger refuses that entry, the excess goes to `output/budget-overruns.jsonl` (and `budget-overruns-<provider>.jsonl`), counts as spent, and the runner stops. A later start refuses when any ledger plus its overruns pass its ceiling.

Before each task the runner copies the OMMS store and the study files of the sequence to `task-snapshot/` and writes `in-progress.json`. It restores that copy before every retry, after an exhausted `infra_error` task, and on `--resume` when the marker names the same task. Neither a retry nor a later task therefore builds on memory that a failed attempt wrote. The marker goes when the row is written. Any error inside one attempt counts as an infrastructure failure and the sequence carries on; a budget stop and an interrupt still end it.

The runner refuses to start when:

- `plan.json` pins no SHA-256 for `tasks.json` in `frozen`, or the file does not match the pin;
- for the check and the main run, `preferences-frozen.json` is missing or its `preferences_sha256` does not match `preferences.json`;
- another runner holds the lock on `output/.lock`.

OMMS capture is priced without the long-prompt rule. One `capture_attempts` record sums several model rounds, so the size of a single request is unknown. The row and the budget use the same price.

`PI_BIN` and `DOCKER_BIN` name the executables. Tests point them at fakes.

One Pi turn is this command, run in the task's working folder with standard input closed and `ANTHROPIC_BASE_URL` removed from the environment:

```text
pi -p --mode json --offline --no-extensions --no-skills --no-prompt-templates --no-context-files
   --no-mcp --no-themes --no-approve --session-dir <sequence>/sessions --model <provider>/<model>
   --thinking medium --tools read,edit,write,bash,grep,find,ls
   -e pi-ext/container-shell.ts [-e dist/adapters/pi/extension.js] -e pi-ext/study-extension.ts
   [--session <id>] "<prompt>"
```

`HOME` and `PI_CODING_AGENT_DIR` point into the sequence's scratch home. That home holds an OMMS config file (`env://` key reference only, never a raw secret), a link to the shared embedding cache and nothing else from the operator's machine, when the required provider keys are available in the environment (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`) or in mode-600 single-line files under `~/.config/omms/secrets/` (`anthropic.key`, `gemini.key`, `openrouter.key`, overridable with `OMMS_SECRETS_DIR`). Environment variables take precedence over files. This is the recommended route: Pi's file tools run on the host and could follow a link. Without those keys the home also holds a link to Pi's credential file. The run record says which route was used (`credential`: `env`, `secrets` or `pi-auth-link`).

Every scratch home links to one embedding cache, `output/embedding-cache/`. Before any sequence with OMMS starts, the runner fills an empty cache with one OMMS search in a scratch home (`node dist/cli/index.js memory search warm`), and stops if the model does not arrive. The run record holds the SHA-256 of each model file.

The workspace for one task is made in three steps. The image is the official `swebench/sweb.eval.x86_64.<instance id with "__" written "_1776_">:latest`.

```text
docker create --name <copier> <image>
docker cp <copier>:/testbed <work>          # then remove the copier
docker run -d --init --platform linux/amd64 --name <name> --network none
           -v <work>:/testbed -v <work>:<work> -w <work> <image> sleep infinity
```

The second mount gives the folder the same absolute path on the host and in the container. Pi's file tools work on the host and its shell works in the container, and both mean the same file. The working folder keeps one host path per repository in a sequence, because OMMS takes the project identity from the real path of `.git`.

### D9. Row schema

One JSON object per task run in `output/rows.jsonl`:

```json
{
  "phase": "main",
  "run_id": "claude-haiku-5-5/P/r2",
  "model": "claude-haiku-5-5",
  "arm": "P",
  "repeat": 2,
  "position": 9,
  "block": 3,
  "repo": "django/django",
  "instance_id": "django__django-11099",
  "session_id": "…",
  "status": "ok",
  "error": null,
  "first": { "followed": { "regression_test": false }, "broken": ["regression_test"] },
  "correction_sent": true,
  "correction_prefs": ["regression_test"],
  "final": { "followed": { "regression_test": true }, "broken": [] },
  "usage": {
    "turn1": {
      "input": 0,
      "output": 0,
      "cache_read": 0,
      "cache_write_5m": 0,
      "cache_write_1h": 0,
      "requests": 0
    },
    "turn2": null,
    "capture": null,
    "persona": null
  },
  "cost_usd": {
    "agent": 0.0,
    "capture": 0.0,
    "persona": 0.0,
    "total": 0.0,
    "failed_attempts": 0.0
  },
  "injected": { "omms_chars": null, "persona_item_ids": [], "persona_est_tokens": 0 },
  "side_calls": { "capture_outcomes": { "saved": 1 }, "persona_failed": 0 },
  "wall_seconds": { "turn1": 0.0, "turn2": null },
  "artefacts": { "patch_first": "output/artefacts/…", "message_first": "…", "patch_final": "…" },
  "started_at": "2026-12-11T09:00:00Z",
  "attempts": 1
}
```

- `status` is `ok`, `agent_error` (the agent ran and failed cleanly: it keeps its cost and its grades) or `infra_error` (provider outage, Docker failure, zero-token abort: retried up to 3 times, then excluded from paired comparisons and counted per arm).
- `first.followed` holds every preference in the pool, so that the pilot filter and the main analysis read the same rows.
- `usage.capture` and `usage.persona` use the same six keys as the turns.
- `injected` describes the first turn, the answer that H1 grades.
- `side_calls` counts OMMS capture attempts by outcome and failed persona calls. A failed side call leaves an arm weaker than its label, so the summary reports the totals per model and arm beside the verdict.
- `artefacts` also holds `message_final`. The copied `HEAD` is stored as `base-commit.txt` in the same folder.
- `attempts` counts the attempts the task took. `cost_usd.failed_attempts` is the cost of the earlier failed ones; `total` leaves it out. A row with `infra_error` has no cost block: the ledger holds what its attempts spent.

### D10. Preferences and the pilot filter

`preferences.json` holds a pool of 16 preferences in priority order. Each has an id, a rule, a correction sentence and an oracle sentence. The pilot runs arm N on 12 tasks that are not in the main sequence, on both models. A preference survives when the first answer breaks it in at least half of the pilot runs on each model. If more than 10 survive, the first 10 in pool order are kept. The gate is at least 5 survivors. The survivors are written to `preferences-frozen.json`, which is committed before the main run. The main run refuses to start without it.

### D11. Task manifest

`run.py manifest` reads the SWE-bench Verified test split from the Hugging Face dataset viewer, keeps the three repositories, sorts each by `created_at` then `instance_id`, and picks per repository the 4 consecutive tasks with the shortest calendar span (earliest start wins a tie) for the main sequence. The pilot takes the 4 consecutive tasks with the next shortest span that share no task with the main window. It writes `tasks.json`, which is committed and pinned by SHA-256 in `plan.json`.

### D12. Analysis

- H1, primary: surviving preferences broken in the first answer per task, block 3, P against M, paired by task and repeat. Exact paired sign-flip permutation test, two-sided, one test per model, Holm across the 2 tests. 95% interval by paired bootstrap, 10,000 draws.
- Everything else is an estimate with an interval: net cost, the inside-one-project comparison, the learning curve, the share of the possible gain, and the pass rate.
- Leave-one-repository-out and per-repeat block 3 means for H1.
- The summariser withholds a verdict when a cell that H1 needs is missing. A cell that a budget amendment removed (`design.main_cells_exclude`, `design.main_repeats_by_model` in `plan.json`) is not missing.
- It also withholds the verdict when a model has too few complete block 3 pairs for the test to reach the Holm threshold. The verdict is then withheld, never "fail".
- `summarise.py pilot` refuses to write the frozen file when the pilot rows do not cover every pilot task on every model.

### D13. Where tests run

- Python: `uv run --no-project --with pytest==8.4.2 python -m pytest experiments/29-generation-user-persona-2026-12-08`. Standard library only; no new dependency.
- TypeScript: `bash scripts/run-tests-isolated.sh experiments/29-generation-user-persona-2026-12-08/pi-ext/persona-core.test.ts`.
- Neither joins `ci:local`, which globs `tests/*.test.ts` only. ESLint, Prettier and `tsc` already ignore `experiments/`.

### D14. Mechanics check before the freeze

`run.py check` runs arms M and P once, on Haiku, on the pilot tasks, with the correction turn on. It needs `preferences-frozen.json`. Its rows have phase `check`; the pilot filter and the main analysis read neither. It answers one question before the plan is frozen: at which task position is a persona item confirmed when OMMS runs beside it? The main tasks stay unseen until the freeze. `design.check` in `plan.json` holds its arms, model and repeats.

## Risks / Trade-offs

- **The persona is a prototype, not a product feature.** The paper says so. Mitigation: the pure core is written to move into `src/services/` unchanged.
- **A scripted user is artificial.** The corrections are template sentences. Mitigation: the learning step is a model call over conversation text with no access to the rules, and the paper labels the user as simulated.
- **Few paired tasks.** Block 3 gives 12 pairs per model. The expected effect is large, since arm M starts each new repository with an empty store. A small or absent effect is reported as found.
- **Pi rewrites the system prompt when OMMS or the persona injects.** That can lose the prompt cache on the correction turn in arms M and P. Mitigation: cost is reported by token tier, so the reader sees it.
- **Shared prompt cache across parallel sequences.** Arms that start close together can read each other's cached prefix. Mitigation: arm order is rotated inside each repeat, and the shared prefix is small against the task context.
- **Agent shell on the operator's machine.** Mitigation: the shell runs inside the task container with no network and with none of the host's environment variables. Pi's file tools still run on the host, inside the working folder.
- **The persona may be confirmed too late to show in block 3.** With `confirm_after_sessions` at 3, if OMMS recalls a correction inside each repository, an item gains only one support per repository and confirms after task 9 (start of block 3). Mitigation: `settings.persona.confirm_after_sessions` is set to 2 in `plan.json`, so support from block 1 and block 2 confirms the item by task 5 even under full within-repository recall, and the mechanics check (D14) verifies confirmation timing before the freeze.
- **Files that overlap inside a repository delay confirmation.** Tasks close in time often touch the same module or the same test file. The rule then needs a further session. The learning curve shows it.
- **x86 images under emulation.** The official SWE-bench images are amd64 only. On Apple Silicon they run under emulation. The agent's shell is light work, so this costs little: a 22-test Django file took 1.0 s against 0.4 s on a native image. A complete set of native arm64 images was not found.

## Spike findings

Both spikes ran on 2026-12-08 on macOS (Apple Silicon), Pi 1.8.0, Kiri engine 0.3.0 (Docker API 1.47).

**Pi spike.** Proved with runs that cost nothing, on an invalid model id:

- The command in D8 gives a clean headless run. No user extension, skill, prompt template, context file, MCP server or theme loads.
- Pi waits for standard input when it is open, so the runner closes it.
- The first line of the JSON stream is `{"type":"session","id":…}`. `--session <id>` adds a turn to that session.
- `-e` loads a TypeScript extension. Handlers run in `-e` order.
- Pi awaits `agent_settled` handlers before the process exits, so the learning step and the OMMS capture finish inside the turn.
- `ctx.sessionManager.getBranch()` gives the user messages. `ctx.modelRegistry.find` and `ctx.modelRegistry.complete` make a model call with Pi's own credential.
- In JSON mode Pi exits 0 on an API error. The runner reads `stopReason` and the error message from the stream.
- Usage is `{input, output, cacheRead, cacheWrite, cacheWrite1h}`. `cacheWrite1h` is part of `cacheWrite`.
- A scratch `PI_CODING_AGENT_DIR` that holds only a link to `auth.json` authenticates. Four runs in parallel work.

**Not proved: a successful model reply.** The Anthropic key stored in Pi on the test machine returned `401 invalid x-api-key` on every direct request. The reply shape of `complete` on success, and cache reads on the correction turn, are therefore unproved. The extension reads the reply defensively and logs a failed call. Task 2.1 stays open until one paid Haiku turn has run.

**Container spike.** Proved without a model:

- The recipe in D8 works. `docker cp` of `/testbed` took 4.7 s. Git works on both sides of the mount.
- `docker exec` costs 0.02 s; a login shell 0.22 s; a login shell with the conda environment 0.47 s.
- `container-shell.ts`, loaded by a small harness with a stand-in for Pi, ran commands in the container, passed exit codes through, returned large output, and killed a command on timeout.
- `--init` is needed. Without it the killed processes stay as zombies.
- The kill runs under `bash`. The `kill` of `dash` rejects `--`.
- No host environment variable enters the container.
- The official x86 image for one Django task is 1.15 GB compressed and took 2 min 18 s to pull.
- The Docker command needs `DOCKER_HOST` set to the engine's socket. It also needs a `DOCKER_CONFIG` folder without a `credsStore` entry when the credential helper that entry names is not installed.

**Not proved: one Pi turn with the container shell on a real model**, for the same reason as above. Task 2.2 stays open with task 2.1.

**OMMS in a scratch home.** A no-cost run loaded the built OMMS Pi extension with the config file the runner writes:

- OMMS creates its store under the scratch home, and `user-prompts.db` with its `capture_attempts` table is where the runner reads it.
- With a cold cache OMMS downloads the embedding model, 529 MB, into the scratch home. That took 64 s, and the first recall failed with `Timeout after 30000ms`.
- With the model cached, the same run took 0.9 s and the recall did not fail.
- The runner's own warm-up fetched the model in 87.5 s. A second call returned at once.
- The failed persona call was logged with `ok: false` and the agent run carried on.

**Credential.** One Haiku request with `ANTHROPIC_BASE_URL` removed and one with the operator's proxy both returned `401 invalid x-api-key`. The key that Pi holds for the `anthropic` provider is not valid.

## Open Questions

1. Does `complete` return the expected shape on success, and does the correction turn read the prompt cache? One paid Haiku turn answers both.
2. Does OMMS recall a correction inside a repository often enough to delay the persona (see Risks)? The mechanics check answers it.
3. Does the Anthropic credit in question pay for requests that Pi makes with the stored key? The operator checks the billing page after the first paid turn.
