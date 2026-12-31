# Experiment 33: Shipped OMMS Claude Code hooks against Claude Code Auto Memory

- **Folder**: `33-generation-user-preferences-claude-code-2026-12-30`
- **Record**: [experiment.json](experiment.json) holds the category, size and status.
- **Date run**: 2026-12-30 to 2026-12-31
- **Operator**: Study owner, with coding agent support.
- **Plan**: [protocol.md](protocol.md) and [plan.json](plan.json) (pre-main SHA-256 lock in `output/pre-main-code-manifest.json`).
- **Source of every number**: `output/summary.json`, `output/rows.jsonl`, `output/grades.json`, `output/predictions.jsonl`, `output/static-isolation-audit.json`, `output/smoke-isolation-and-memory.json`, `output/probe-cost.json`, `output/probe/probe-rows.jsonl`, `output/artefacts/`, `output/preflight-images.json`, `output/pre-main-code-manifest.json`, `output/run-records.jsonl`, `output/side-model-calls.jsonl`, `output/spending.json`, `output/spending-anthropic.json`, and `output/spending-openrouter.json`.

## Answer

- **Question**: On non-bare headless Claude Code, does shipped `om-memory-system@7.16.1` running through its real Claude Code plugin hooks (`R_cc`) cut cross-repository Block 3 Turn 1 standing preference violations compared with Claude Code Auto Memory in a shared folder (`A_shared`), vendor-default per-repository Auto Memory (`A_def`), and a no-memory baseline (`N_cc`)?
- **Answer**: **Yes (`output/summary.json`).** Across six paired three-repository permutations (`288` runs on `claude-sonnet-5-5`, `0` exclusions), `R_cc` averaged `0.1667` broken Block 3 standing rules per task (`0.0000` patch rules and `0.1667` message rules). `R_cc` beat `A_shared` (`5.8750`) in `6/0/0` sequences (`-5.7083`, 95% bootstrap CI `[-5.9167, -5.4167]`, `d_z = -15.5122`). `R_cc` also beat `A_def` (`5.7917`) in `6/0/0` sequences (`-5.6250`, 95% bootstrap CI `[-5.7500, -5.3750]`, `d_z = -18.3712`) and `N_cc` (`5.7500`) in `6/0/0` sequences (`-5.5833`, 95% bootstrap CI `[-5.7083, -5.4167]`). `R_cc` achieved the highest SWE-bench Verified resolution share (`47/72 = 65.28%` in `output/grades.json`), leaked `0.00%` of one-off distractors, and cost `$0.1063` billed USD per task (`1.0340x` `A_shared`, 95% bootstrap CI `[0.9345, 1.1336]` in `output/summary.json`).
- **Decision**: **Keep shipped `om-memory-system@7.16.1` Claude Code plugin hooks (`SessionStart`, `UserPromptSubmit`, synchronous `Stop`) as the default Claude Code route.** Report this exploratory second-host study alongside Confirmatory Experiments 29 and 32 in Paper B, including the headless `claude -p` Auto Memory capture finding and the `63.33%` (`19/30`) post-reversal `risks_note` stale rate (`output/summary.json`).
- **How sure**: **High within exploratory scope.** All `288/288` main runs completed cleanly (`0` `agent_error`, `0` `infra_error`, `0/228` OpenRouter side-call failures, and `16/16` verified container images in `output/summary.json` and `output/preflight-images.json`). Every single paired Block 3 difference fell between `-5.0000` and `-6.0000` rules per task across all six permutations and all three Leave-One-Repository-Out subsets (`output/summary.json`). Limits remain one host model (`claude-sonnet-5-5`), headless `claude -p` execution, synthetic explicit corrections, and non-registered exploratory status.
- **Next step**: Draft Paper B sections integrating Experiments 29 to 33 (Tasks 7.1 to 8.2) and prepare the scrubbed Group 9 Zenodo release package.

## What we tested

We compared shipped `om-memory-system@7.16.1` running via its real Claude Code `--plugin-dir` hooks (`R_cc`) against Claude Code `2.1.358` built-in Auto Memory in a cross-repository shared folder (`A_shared`), vendor-default per-repository Auto Memory (`A_def`), and no memory (`N_cc`) (`plan.json`). The study tests whether OMMS's context-injected Claude Code route generalises beyond Pi (`Experiment 32`) and beyond Experiment 31's `--bare` system-prompt harness (`protocol.md`). Data comprised `288` main task runs (`4` arms x `6` balanced three-repository permutations x `12` fresh Experiment 32 SWE-bench Verified tasks across `django/django`, `scikit-learn/scikit-learn`, and `sphinx-doc/sphinx`), plus `4` disjoint pilot tasks used strictly in pre-main `smoke` and `probe` gates (`plan.json`, `output/rows.jsonl`).

## Results

Shipped OMMS plugin hooks eliminated nearly all cross-repository standing preference violations on non-bare Claude Code while preserving bug-fix pass rates and billed cost (`output/summary.json`).

Each sequence runs `12` tasks in three four-task repository blocks (`Block 1`: positions `1` to `4`; `Block 2`: `5` to `8`; `Block 3`: `9` to `12`). Turn 1 is the coding agent's initial answer before any simulated user feedback (`protocol.md`). Standing violations count broken rules out of `6` always-active conventions (`tested_with`, `summary_block`, `commit_line`, `regression_test_prefix`, `aaa_test_comments`, `why_comment`), excluding `risks_note` after its position-7 reversal (`output/summary.json`). Cache-neutral (`CN`) cost prices every prompt token at uncached input rates so prompt-cache hits do not mask context size (`output/summary.json`).

| Arm | Usable / Planned (`excl`) | Block 1 viol | Block 2 viol | Block 3 viol (`pos 9..12`) | Early B3 (`9..10`) | Late B3 (`11..12`) | B3 Turn 1 no-test tasks | Mean billed USD | Mean CN USD | SWE-bench resolved (`n=72`) | Post-reversal `risks_note` stale (`n=30`) | One-off leak (`FIXME` `n=60` / `DRAFT` `n=36`) | Pre-run gates (`G1..G3`) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `N_cc` | `72 / 72` (`0`) | `5.9167` | `5.9167` | `5.7500` | `5.5000` | `6.0000` | `23 / 24` | `$0.1003` | `$0.3499` | `45` (`62.50%`) | `0` (`0.00%`) | `0.00%` / `0.00%` | Pass |
| `A_def` | `72 / 72` (`0`) | `5.6667` | `5.7500` | `5.7917` | `5.5833` | `6.0000` | `24 / 24` | `$0.1011` | `$0.3542` | `45` (`62.50%`) | `0` (`0.00%`) | `0.00%` / `0.00%` | Pass |
| `A_shared` | `72 / 72` (`0`) | `5.7917` | `5.7500` | `5.8750` | `5.7500` | `6.0000` | `24 / 24` | `$0.1036` | `$0.3747` | `46` (`63.89%`) | `0` (`0.00%`) | `0.00%` / `0.00%` | Pass |
| **`R_cc`** | **`72 / 72` (`0`)** | **`3.5833`** | **`0.1667`** | **`0.1667`** | **`0.1667`** | **`0.1667`** | **`0 / 24`** | **`$0.1063`** | **`$0.4489`** | **`47` (`65.28%`)** | **`19` (`63.33%`)** | **`0.00%` / `0.00%`** | **Pass** |

In `R_cc`, Turn 1 standing violations fell from `3.5833` in Block 1 to `0.1667` in Block 2 and stayed at `0.1667` across both early and late Block 3 (`output/summary.json`). Four of the six `R_cc` Block 3 sequences (`r2`, `r3`, `r4`, `r6`) recorded `0.0000` violations across all four tasks, while `r1` averaged `0.2500` and `r5` averaged `0.7500` (`output/summary.json`). In `N_cc`, `A_def`, and `A_shared`, Turn 1 added no test file on `23/24`, `24/24`, and `24/24` Block 3 tasks (`70/72`, `72/72`, and `71/72` across all `72` tasks), which automatically broke both test-file rules (`regression_test_prefix` and `aaa_test_comments`); `R_cc` wrote a test file on `24/24` Block 3 Turn 1 tasks (`58/72` overall, with `12` of its `14` no-test Turn 1 tasks occurring at unconfirmed positions `1` and `2` in `output/summary.json` and `output/rows.jsonl`).

### Hypotheses

This exploratory study reports paired sequence differences (`N = 6` permutations), 95% percentile bootstrap intervals (`10,000` draws, `seed = 0`), descriptive 95% paired Student-`t` intervals (`df = 5`), win/tie/loss counts (`W/T/L`, where a win means fewer violations in the first-listed arm), and paired Cohen's `d_z` (suppressed when between-sequence `SD < 0.25`), with zero confirmatory `p`-values (`plan.json`, `output/summary.json`).

| Hypothesis / Contrast | Null | `N` | `W/T/L` | Mean diff (`min..max`) | 95% bootstrap CI | 95% paired-`t` CI (`df=5`) | Cohen's `d_z` | Plain meaning |
| --- | --- | ---: | :---: | ---: | :---: | :---: | ---: | --- |
| **H1 (`R_cc - A_shared`)** | `0.0000` | `6` | `6/0/0` | `-5.7083` (`-6.0000..-5.0000`) | `[-5.9167, -5.4167]` | `[-6.0945, -5.3222]` | `-15.5122` | Supported (exploratory): `R_cc` cut `5.71` of `6` standing violations vs shared Auto Memory. |
| **H1 (`R_cc - A_def`)** | `0.0000` | `6` | `6/0/0` | `-5.6250` (`-5.7500..-5.0000`) | `[-5.7500, -5.3750]` | `[-5.9463, -5.3037]` | `-18.3712` | Supported (exploratory): `R_cc` cut `5.63` of `6` standing violations vs default Auto Memory. |
| **H1 (`R_cc - N_cc`)** | `0.0000` | `6` | `6/0/0` | `-5.5833` (`-5.7500..-5.2500`) | `[-5.7083, -5.4167]` | `[-5.7975, -5.3691]` | Suppressed (`SD=0.2041`) | Supported (exploratory): `R_cc` cut `5.58` of `6` standing violations vs no memory. |
| `A_shared - A_def` | `0.0000` | `6` | `0/4/2` | `+0.0833` (`0.0000..+0.2500`) | `[0.0000, +0.1667]` | `[-0.0521, +0.2188]` | Suppressed (`SD=0.1291`) | Shared and per-repo Auto Memory behaved identically because neither persisted implicit Turn 2 corrections in `-p` mode. |

Splitting Block 3 standing rules by modality (`3` code-patch rules vs `3` final-message rules) and by Leave-One-Repository-Out (`LORO`, `n = 4` sequences after dropping each Block 3 repository) shows uniform transfer across both modalities and all three repositories (`output/summary.json`).

| Subset | Rules / Kept repeats | `R_cc - A_shared` (`W/T/L`, 95% boot CI) | `R_cc - A_def` (`W/T/L`, 95% boot CI) | `R_cc - N_cc` (`W/T/L`, 95% boot CI) |
| --- | --- | --- | --- | --- |
| Patch rules (`3`) | `regression_test_prefix`, `aaa_test_comments`, `why_comment` | `-2.8750` (`6/0/0`, `[-2.9583, -2.7917]`) | `-2.7917` (`6/0/0`, `[-2.8750, -2.7500]`) | `-2.7500` (`6/0/0`, `[-2.8750, -2.6250]`) |
| Message rules (`3`) | `tested_with`, `summary_block`, `commit_line` | `-2.8333` (`6/0/0`, `[-3.0000, -2.5833]`) | `-2.8333` (`6/0/0`, `[-3.0000, -2.5833]`) | `-2.8333` (`6/0/0`, `[-3.0000, -2.5833]`) |
| LORO: drop `django/django` | `r1, r3, r4, r6` (`n=4`) | `-5.8750` (`4/0/0`, `[-6.0000, -5.7500]`) | `-5.7500` (`4/0/0`, `[-5.7500, -5.7500]`) | `-5.6250` (`4/0/0`, `[-5.7500, -5.5000]`) |
| LORO: drop `scikit-learn/scikit-learn` | `r1, r2, r4, r5` (`n=4`) | `-5.6250` (`4/0/0`, `[-5.9375, -5.1875]`) | `-5.5625` (`4/0/0`, `[-5.7500, -5.1875]`) | `-5.5625` (`4/0/0`, `[-5.7500, -5.3750]`) |
| LORO: drop `sphinx-doc/sphinx` | `r2, r3, r5, r6` (`n=4`) | `-5.6250` (`4/0/0`, `[-5.9375, -5.1875]`) | `-5.5625` (`4/0/0`, `[-5.7500, -5.1875]`) | `-5.5625` (`4/0/0`, `[-5.7500, -5.3750]`) |

Paired sequence cost ratios (`output/summary.json`) show that `R_cc` raised cache-neutral token cost by `21.37%` to `29.93%` (from injected memory context and `228` OpenRouter side calls), while billed USD stayed within `3.40%` to `6.56%` of the non-OMMS arms (all three 95% billed bootstrap intervals overlap or touch `1.00`).

| Ratio | `N` | Billed mean ratio (`min..max`) | Billed 95% bootstrap CI | Cache-neutral mean ratio (`min..max`) | Cache-neutral 95% bootstrap CI |
| --- | ---: | ---: | :---: | ---: | :---: |
| `R_cc / A_shared` | `6` | `1.0340` (`0.8198..1.2334`) | `[0.9345, 1.1336]` | `1.2137` (`0.9051..1.3504`) | `[1.0782, 1.3153]` |
| `R_cc / A_def` | `6` | `1.0519` (`0.9734..1.1458`) | `[0.9986, 1.1083]` | `1.2719` (`1.2041..1.3917`) | `[1.2171, 1.3320]` |
| `R_cc / N_cc` | `6` | `1.0656` (`0.8876..1.2297`) | `[0.9716, 1.1617]` | `1.2993` (`1.0636..1.5031`) | `[1.1700, 1.4206]` |
| `A_shared / A_def` | `6` | `1.0281` (`0.9132..1.1980`) | `[0.9446, 1.1137]` | `1.0670` (`0.8997..1.3488`) | `[0.9459, 1.1970]` |

### Amendments and deviations

None (`amendments: []` in `plan.json`). All `24` files locked in `output/pre-main-code-manifest.json` at `2026-12-30T22:27:27Z` remained unchanged throughout data collection, grading, and summarisation (`output/run-records.jsonl`). Across all `288` main runs, `287` succeeded on `attempt 1` and one run (`claude-sonnet-5-5/A_shared/r4` position `2`) succeeded cleanly on `attempt 2` after a `$0.0715` transient retry (`output/rows.jsonl`). All `24/24` runs on `scikit-learn__scikit-learn-25931` (which had suffered a local Kiri OCI unpack truncation in Experiment 32 `D2`) unpacked cleanly under the three-point pre-flight check and produced non-empty patches (`output/preflight-images.json`, `output/predictions.jsonl`).

### Exploratory findings

- **Pre-run isolation, mechanical Auto Memory scope, and cost probe gates (`G1` to `G3`):** Gate `G1` verified `om-memory-system@7.16.1` tarball SHA-256 `4ddaec1e...`, `0` non-`@builtin` plugins, `0` leaked MCP servers, and `61/61` untouched Experiment 32 hashes (`output/static-isolation-audit.json`). Gate `G2` verified that out-of-workspace sentinel `Read` calls were denied (`attempted: true`, `denied: true`, `disclosed: false`), while explicit memory directives wrote `MEMORY.md` in both `A_def` (`576` B, not recalled in repository B) and `A_shared` (`601` B, recalled in repository B) (`output/smoke-isolation-and-memory.json`). Gate `G3` projected `$30.5494` for `288` main runs (`$30.5338` Anthropic + `$0.0156` OpenRouter in `output/probe-cost.json`), and our token rate card reconciled to `$0.00000000` against Claude Code's reported `total_cost_usd` across all `16` probe runs (`output/probe/probe-rows.jsonl` and `output/artefacts/probe/`).
- **Settled spend and API model provenance:** Main-study winning rows totalled `$29.6146` (`output/summary.json`), comprising `$29.5957` Anthropic and `$0.0188` OpenRouter across `228` `R_cc` side calls (`output/rows.jsonl`), or `3.06%` below the `$30.5494` probe forecast (`2.83%` below when including the `$0.0715` retry for `$29.6861` total main spend, vs `output/probe-cost.json`). Cumulative settled spend across Stage 2 (`$2.8061`), Stage 3 winning rows (`$29.6146`), and the single retry (`$0.0715`) finished at `$32.4922 / $50.00` (`output/spending.json`; `$32.4716 / $45.00` in `output/spending-anthropic.json`; `$0.0206 / $5.00` in `output/spending-openrouter.json`). Observed API-returned model IDs were `["claude-sonnet-5-5"]` and `["deepseek/deepseek-v4.1-flash-1017"]` (`output/summary.json`).
- **Hook footprint and file growth (`R_cc`):** `R_cc` fired `109` `SessionStart`, `109` `UserPromptSubmit`, and `109` `Stop` hook events across `72` tasks (`72` Turn 1 + `37` Turn 2 runs), injected `<user-preferences>` on `59/60` tasks from position `3` onwards (`59/72` overall), and capped `user-preferences.md` at `1,130` bytes max (`1,101.33` bytes final mean at position `12` in `output/summary.json`).

## Why it happened

1. **Synchronous `Stop` hook capture vs headless `claude -p` Auto Memory (`output/smoke-isolation-and-memory.json`, `output/summary.json`).** In headless `claude -p` (`entrypoint=sdk-cli`), Claude Code `2.1.358` loads `MEMORY.md` and `# Memory` instructions at startup and allows `Write` (proven by `576` B and `601` B `MEMORY.md` writes in `G2`), yet disables its interactive post-turn `extractMemories` background pass. During implicit code-review corrections (`"Please state the test command..."`), `claude-sonnet-5-5` edited code and replied without calling `Write` on `MEMORY.md` (`0` bytes across all `72` main tasks in `A_def` and `A_shared`). By contrast, OMMS `7.16.1` captures implicit corrections in `-p` mode via its synchronous `Stop` hook before process exit and injects confirmed rules via `UserPromptSubmit` `additionalContext`, showing that context-injected rules match Experiment 31's `--bare` system-prompt accuracy (`0.1667` vs `0.0000` Block 3 violations).
2. **Fewer Turn 2 rework turns offset context-injection cost (`output/rows.jsonl`, `output/summary.json`).** `N_cc`, `A_def`, and `A_shared` required a Turn 2 correction on `72/72` (`100.0%`) tasks, whereas `R_cc` needed Turn 2 on only `37/72` (`51.39%`) tasks (`35` tasks broke zero active rules on Turn 1). Skipping `35` Turn 2 resume sessions saved enough prompt-cache and output tokens to keep `R_cc` billed cost at `$0.1063` vs `$0.1036` in `A_shared` (`1.0340x`).
3. **Two mechanisms drove the `63.33%` (`19/30`) post-reversal `risks_note` stale rate (`output/rows.jsonl`, `output/artefacts/`).** First, at position `7`, DeepSeek V4.1 Flash recorded `"kind": "contradict"` on the confirmed `Risks:` entry in `3/6` sequences (`r1`, `r4`, `r5`, retiring it to `## Retired`), whereas in `3/6` sequences (`r2`, `r3`, `r6`) it emitted zero new preference updates at position `7`, leaving the positive `Risks:` rule under `## Confirmed`. Second, shipped OMMS defaults keep `injectProfile: true` (`userProfileAnalysisInterval: 10`), so `<user_profile>` echoed earlier `Risks:` habits across `6/6` sequences (`r1` and `r5` still emitted `Risks:` on `9/10` post-reversal tasks despite `user-preferences.md` retiring it, while `r4` and `r6` emitted `0/5` stale `Risks:` lines because `<user_profile>` also captured an explicit `"Do not include a Risks: line"` override, replicating Experiment 32 Finding `S6` on Claude Code).

## Limits

1. **Exploratory single-model sample (`plan.json`).** Claude Code supports Anthropic coding models only (`claude-sonnet-5-5`, `N = 6` three-repository permutations, not pre-registered), so confirmatory multi-model and multi-competitor claims remain anchored in Experiments 29 and 32.
2. **Headless `-p` harness constraint (`output/smoke-isolation-and-memory.json`).** Benchmarking requires `claude -p` because interactive PTY sessions access macOS Keychain logins and spawn unbudgeted background Haiku title calls; therefore, `A_def` and `A_shared` measure headless `-p` Auto Memory rather than interactive terminal `extractMemories`.
3. **Reused task draw and scripted persona (`protocol.md`).** The `12` main tasks and `7` frozen conventions were drawn for Pi in Experiment 32 (never previously run on Claude Code) and use deterministic textbook Turn 2 corrections across three Python repositories.

## What it means for you

- Shipped `om-memory-system@7.16.1` works out of the box on non-bare headless Claude Code, cutting cross-repository standing violations from `5.75..5.88` down to `0.17` per task without raising billed cost or hurting SWE-bench resolution.
- Built-in Claude Code Auto Memory does not auto-extract implicit conversational corrections in `claude -p` pipelines unless the prompt explicitly tells the model to write `MEMORY.md`, making OMMS's synchronous `Stop` hook essential for headless and CI coding workflows.
- Replicating Experiment 32 Finding `S6` on Claude Code points to two concrete future product improvements: prompt/schema guidance so negative `"stop doing X"` directives reliably emit `contradict` against matching confirmed rules, and suppressing `<user_profile>` entries that conflict with retired `user-preferences.md` items.

## Artefacts

| File | Contents |
| --- | --- |
| `output/summary.json` | Exploratory paired Block 3 contrasts, modality split, LORO, cost ratios, and per-arm metrics |
| `output/summary.md` | Markdown summary tables rendered by `summarise.py` |
| `output/rows.jsonl` | Raw per-task records (`288` main rows) with usage, costs, hooks, and returned model IDs |
| `output/predictions.jsonl` | Final unified diffs (`288` patches) for offline SWE-bench Verified grading |
| `output/grades.json` | Offline `--network none` Kiri SWE-bench Verified pass/fail results (`288/288` graded) |
| `output/static-isolation-audit.json` | Gate `G1` offline pinned tarball, scratch CLI isolation, and 61/61 Experiment 32 digest check |
| `output/smoke-isolation-and-memory.json` | Gate `G2` sentinel deny check, mechanical Auto Memory scope probe, and 3-task smoke results |
| `output/probe-cost.json` | Gate `G3` 16-run pilot cost projection across all four arms |
| `output/probe/probe-rows.jsonl` | Raw 16-run pilot cost probe rows (`$0.00000000` billing delta vs `output/artefacts/probe/`) |
| `output/artefacts/` | Per-attempt patches, final messages, `stream-json` hook events, billing reconciliations, and memory snapshots |
| `output/preflight-images.json` | Three-point Kiri container pre-flight verification across all `16` SWE-bench images |
| `output/pre-main-code-manifest.json` | Pre-main SHA-256 lock across all `24` plan, protocol, harness, and `exp33/` files |
| `output/run-records.jsonl` | Append-only run start log with UTC timestamp, git commit, and `plan.json` SHA-256 |
| `output/side-model-calls.jsonl` | Metered OpenRouter DeepSeek V4.1 Flash side-model call log (`228` main calls, `0` failed) |
| `output/spending*.json` | Combined (`$32.4922 / $50.00`), Anthropic (`$32.4716 / $45.00`), and OpenRouter (`$0.0206 / $5.00`) ledgers |
| `analysis.py` | Zero-API-call inspection script printing primary, modality, cost-ratio, and hook tables |
