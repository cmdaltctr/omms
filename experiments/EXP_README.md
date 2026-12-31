# OMMS experiments

Experiments test proposed changes against reviewed data before production behaviour changes. Each experiment has its own dated folder and a complete `protocol.md`.

**Record numbers.** These experiments were written on a branch where the review-first decision was ADR-024 and the incomplete-response finding was TDR-037. `main` already used those numbers, so they are [ADR-027](../docs/adr/027-review-first-label-assignment.md) and [TDR-046](../docs/tdr/046-handle-incomplete-experiment-http-responses.md) here. Reports and protocols use the new numbers; the preregistered `plan.json` files of Experiments 15 and 20 keep the old text. Experiments 04 to 23 ran after the three listed in the first table; the rows below the first table list every experiment with its status.

| ID  | Question                                                                   | Status  | Protocol                                                             | Report             |
| --- | -------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------- | ------------------ |
| 01  | Can bounded decisions reuse profile categories safely?                     | PLANNED | [Label decisions](01-label-decisions-2026-10-07/protocol.md)         | Pending evaluation |
| 02  | Can decisions select more useful memory and profile context?               | PLANNED | [Retrieval decisions](02-retrieval-decisions-2026-10-07/protocol.md) | Pending evaluation |
| 03  | Can a decision model make duplicate and conflict checks safely and faster? | PLANNED | [Pair decisions](03-pair-decisions-2026-10-10/protocol.md)           | Pending evaluation |

All three experiments belong to the [evaluate-memory-decision-models proposal](../openspec/changes/archive/2026-10-13-evaluate-memory-decision-models/proposal.md). One change covers their evaluation setup. Results are judged separately.

## Approval and run status

The human-reviewed evaluations remain planned. Shared tooling and a profile snapshot now exist. Experiment 03 also has a separately approved AI-labelled diagnostic pilot, described below.

1. Approve the OpenSpec proposal before implementation.
2. Approve installations and model downloads before setup.
3. Review ground truth and freeze the controls before inference.
4. Approve hosted data transfer and a spending limit before hosted calls.

Mark a protocol READY TO RUN only after its prerequisites and approvals are complete. Use ACTIVE during evaluation. Finish with PASS, FAIL or INCONCLUSIVE, and record the reason in `report.md`.

A result supports a later production proposal. It cannot authorise a production change.

## Files and data

- Commit protocols, runner code, analysis code and reviewed synthetic fixtures.
- Keep profile snapshots, real queries, ground truth, raw results and model weights in ignored local paths.
- Create ignore rules before exporting data.
- Use metadata-only logs and redact `<private>` content and secrets before inference.
- Checkpoint under each experiment's `output/` directory, using `.tmp` followed by rename.
- Use `--resume` only when the saved manifest and evaluation settings match.
- Keep one human-readable results document per experiment: `report.md`.
- Generate `analysis.py` from local JSON after results exist. Keep generated notebooks ignored.

## Scope

The pilot compares the current language model, Jev and Julia-1 against simpler controls. OpenJev is optional until its exact repository and backend are selected.

The experiments leave production stores, host sessions and live configuration unchanged. Profile translation, performing entry merges, Jev integration and coloured category badges need separate changes.

## Implemented shared tooling

Use the existing Python 3.11 or later. Obtain installation approval before setup:

```bash
UV_PYTHON_DOWNLOADS=never uv sync --project experiments --python python3.11
uv run --project experiments --no-sync python -m pytest experiments/tests/test_setup.py
```

After separate snapshot approval, run the read-only copy command. Replace the source and target with the approved paths:

```bash
uv run --project experiments --no-sync python experiments/tooling.py snapshot \
  --source /approved/source.db \
  --target experiments/03-pair-decisions-2026-10-10/corpus/snapshot.db \
  --root experiments/03-pair-decisions-2026-10-10 --snapshot-approved
```

The Unix SQLite command uses `mode=ro`, `readonly_shm=1` and normal locking. Missing shared memory fails without creating source sidecars. Empty shared memory and linked paths are refused. Pin the tested SQLite executable before real-data preparation. The raw copy remains private and ignored. Redact exported text before corpus generation.

Check the frozen manifest before inference. This command makes no model calls:

```bash
uv run --project experiments --no-sync python experiments/tooling.py validate \
  --manifest experiments/03-pair-decisions-2026-10-10/corpus/manifest.json \
  --hosted-arm P1 --hosted-arm P2
```

Validation requires reviewed ground truth, both grouped splits, matching file hashes, model pins, frozen settings and explicit call approval. Hosted approval must name the corpus hash and include a spending limit. Preparation manifests remain invalid for inference until these fields are complete.

Verify checkpoint and resume with synthetic metadata only:

```bash
uv run --project experiments --no-sync python experiments/tooling.py resume-probe \
  --root experiments/03-pair-decisions-2026-10-10/output/probe
uv run --project experiments --no-sync python experiments/tooling.py resume-probe \
  --root experiments/03-pair-decisions-2026-10-10/output/probe --resume
```

The first command records one result. The second records none. Existing results require `--resume`; changed fingerprints are refused. Failed records remain stored and require an explicit retry. Each write flushes a `.tmp` file before atomic replacement.

The snapshot and resume commands are tested against temporary synthetic data in `experiments/tests/test_tooling.py`. The human-reviewed pair benchmark still requires independent review and complete approvals.

## Experiment 03: human-reviewed benchmark (corpus v2)

The reviewed benchmark enriches the approved reduced selection with likely positives before blind review. `prepare_v2.py` keeps all 213 original pairs and splits unchanged, adds every unused duplicate candidate at cosine 0.75 or above, and refuses snapshot drift, changed original pairs and fresh conflict candidates. It makes no model calls and holds every inference approval false in `corpus/manifest-v2.json`.

```bash
uv run --project experiments --no-sync python \
  experiments/03-pair-decisions-2026-10-10/prepare_v2.py \
  --root experiments/03-pair-decisions-2026-10-10
```

The result is 282 blind review pairs (129 development and 105 test duplicate pairs; 12 and 36 conflict pairs). The reviewer labels them in the generated local page, which shows descriptions only:

```bash
uv run --project experiments --no-sync python \
  experiments/03-pair-decisions-2026-10-10/build_review_page.py \
  --review experiments/03-pair-decisions-2026-10-10/corpus/blind-review-v2.json \
  --out experiments/03-pair-decisions-2026-10-10/corpus/review.html
```

Validate the exported labels before any inference. The validator rejects incomplete outcomes, changed text, smuggled scores or model answers, and private content:

```bash
uv run --project experiments --no-sync python \
  experiments/03-pair-decisions-2026-10-10/validate_review.py \
  --review experiments/03-pair-decisions-2026-10-10/corpus/blind-review-v2.json \
  --file review-export.json
```

The synthetic tests in `experiments/tests/test_prepare_v2.py` and `experiments/tests/test_review_tooling.py` cover the enrichment guards and the review validation. Inference waits for the reviewed ground truth and the transfer and spending approvals.

Each review page keeps its progress under its own browser key (`omms-blind-review-progress:<corpus hash>`), so the two pages can share one browser.

On 2026-10-10 the user chose AI labels instead of a human review. `corpus/ai-review-export.json` and `corpus/ai-challenge-export.json` hold them, and `corpus/ai-review-provenance.json` records `human_reviewed: false`. They are a diagnostic reference only. `approvals.review` stays false and merge-safety verdicts stay INCONCLUSIVE. The AI labels give 10 `same` duplicates and zero contradictions in the test split, too few for the false-merge bound in `P-G1` to pass.

#### AI-labelled diagnostic on corpus v2

The user approved a diagnostic run against the AI labels on 2026-10-10, with a US$5 cap on a fresh ledger. It runs `P0` embeddings, `P1` DeepSeek and local Clef on the production pairs and the challenge set. Jev and the hybrid are withheld. `experiments/review_pilot.py` refuses any other arm before a call. It imports the frozen pilot helpers and does not change them, so earlier results still reproduce.

```bash
D=experiments/03-pair-decisions-2026-10-10
uv run --project experiments --no-sync python $D/run_review_pilot.py \
  --manifest $D/corpus/review-pilot-manifest.json --prepare --spend-usd 5
uv run --project experiments --no-sync python -u $D/run_review_pilot.py \
  --manifest $D/corpus/review-pilot-manifest.json --split development --resume
uv run --project experiments --no-sync python -u $D/run_review_pilot.py \
  --manifest $D/corpus/review-pilot-test-manifest.json --split test --resume
uv run --project experiments --no-sync python -u $D/run_review_pilot.py \
  --manifest $D/corpus/review-pilot-test-manifest.json --split challenge --resume
uv run --project experiments --no-sync python $D/run_review_pilot.py \
  --manifest $D/corpus/review-pilot-test-manifest.json --verify
```

The development run picks the embedding and Clef cut-offs from development cells only, then writes the frozen test manifest. The test and challenge runs refuse to start without it. Clef needs the pinned llama.cpp server on `127.0.0.1:3002`. Results, the ledger and `report.md` stay under the ignored `output/review-pilot/` directory. The synthetic tests in `experiments/tests/test_review_pilot.py` cover the arm guard, the freeze, the spending stop and the summary.

Result (2026-10-10): 1,791 of 1,791 records, 1,006 DeepSeek calls, 503 Clef calls, zero Jev or hybrid calls, US$0.29 accounted. Merge safety is INCONCLUSIVE. Frozen cut-offs: embeddings 0.9, Clef 0.9 for duplicates and 0.5 for conflicts. On the challenge set Clef made no wrong YES and found 18 of 20 duplicates and 24 of 24 contradictions, at about 5x DeepSeek's speed. On production test duplicates Clef said YES twice, both on pairs labelled `uncertain`, and found none of the 10 labelled `same`. DeepSeek found 4 of them. `rescore_clef.py` adds an unfrozen extra table to `report.md` from the saved probabilities, with no model calls. At a cut-off of 0.8 Clef finds 4 of the 10 with no wrong YES; the frozen 0.9 cut-off causes the miss. `--verify` reproduces every metric but refuses on the spending total, which differs by 4×10⁻¹⁶ USD. The ledger file stores its keys sorted, so the reloaded sum adds in a different order. Round that total in the summariser before the next run; the pinned code stays unchanged for this run.

### Supplemental challenge cases

The user approved 80 clearly-marked synthetic cases because the snapshot holds no conflict positives. They are reviewed blind in their own page and reported as a separate diagnostic outside the production-band gates:

```bash
uv run --project experiments --no-sync python \
  experiments/03-pair-decisions-2026-10-10/challenge_cases.py \
  --root experiments/03-pair-decisions-2026-10-10
uv run --project experiments --no-sync python \
  experiments/03-pair-decisions-2026-10-10/build_review_page.py \
  --review experiments/03-pair-decisions-2026-10-10/corpus/challenge-blind-review.json \
  --out experiments/03-pair-decisions-2026-10-10/corpus/challenge-review.html
```

Intended outcomes stay in `corpus/challenge-design.json`, away from the review page. The synthetic tests in `experiments/tests/test_challenge_cases.py` verify the approved shape, unique ids and blindness.

## Experiment 03: AI-labelled diagnostic pilot

The user approved using AI-generated draft labels for an early comparison. This pilot measures agreement, latency and usage costs. Merge safety remains INCONCLUSIVE. It leaves the original human-review manifest and benchmark unchanged.

Keep the AI-reference provenance, corpus checksums, model pins, code hashes and explicit transfer and spending approvals in a separate local manifest. Both providers share one spending ledger. Unknown usage retains a worst-case reservation; provider failures receive no automatic retry.

```bash
uv run --project experiments --no-sync python \
  experiments/03-pair-decisions-2026-10-10/run_ai_pilot.py \
  --manifest experiments/03-pair-decisions-2026-10-10/corpus/ai-pilot-development-manifest.json \
  --split development --resume
```

Development completion saves `corpus/ai-pilot-test-manifest.json` before test inference. Questions stay fixed. Thresholds and the fallback band use development records only. Run the same command with that test manifest and `--split test --resume`.

Results, checkpoints, the shared ledger and `report.md` stay under the ignored `output/ai-pilot/` directory. The read-only analysis command makes no model calls:

```bash
uv run --project experiments --no-sync python \
  experiments/03-pair-decisions-2026-10-10/analysis.py
```

The focused synthetic tests in `experiments/tests/test_ai_pilot.py` exercise both CLI phases, approval failures, spending limits, interruptions and the separation from human ground truth.

### Standalone local Clef comparison

The user separately approved Clef Flash Q8_0 through an existing llama.cpp b11510 server. This add-on reuses the frozen pairs and questions. It calls only loopback, disables proxies and redirects, and sends one Noul question at a time. It has no hybrid fallback or hosted spending.

The local development manifest pins the existing GGUF, server executable, launch flags, hardware, code and original pilot artefacts. It also records local inference approval. Start the pinned server separately on `127.0.0.1:3002` with offline mode and logging disabled. The runner checks its served model path before sending pair descriptions.

```bash
uv run --project experiments --no-sync python \
  experiments/03-pair-decisions-2026-10-10/run_clef.py \
  --manifest experiments/03-pair-decisions-2026-10-10/corpus/clef-development-manifest.json \
  --split development
```

Development includes A/B swaps. Clef's cutoff uses the original development-only threshold grid, without copying Jev's cutoff. Completion saves `corpus/clef-test-manifest.json` before test inference. Run the command again with that manifest and `--split test`. Existing checkpoints require `--resume`; failed records are retried only with explicit `--retry-failed` approval.

Clef's raw results and checkpoints stay under ignored `output/clef/`. The existing hosted results, manifests and spending ledger stay unchanged. Add Clef's column to the existing `output/ai-pilot/report.md` after checking the metrics. There is no additional results report.

```bash
uv run --project experiments --no-sync python \
  experiments/03-pair-decisions-2026-10-10/run_clef.py \
  --manifest experiments/03-pair-decisions-2026-10-10/corpus/clef-test-manifest.json \
  --verify
```

Verification reproduces the saved metrics without making HTTP calls or writing files. The synthetic tests in `experiments/tests/test_clef_pilot.py` cover the documented commands, local-only requests, frozen evidence, invalid probabilities, resume and development-only tuning. Local inference has no API charge; hardware and electricity costs are not measured. AI-reference merge safety remains INCONCLUSIVE.

### Recover an interrupted response

An incomplete HTTP response becomes a transport error. Its unknown usage retains the full reservation. Resume skips that failed record.

The first pilot stopped before this error handling existed. The user separately approved a transport-only recovery. Its helper verifies the exact patch, preserves the original checkpoint and records both code versions. It refuses changes to other code or ambiguous reservations. Questions, thresholds and the shared spending ledger stay unchanged.

```bash
uv run --project experiments --no-sync python \
  experiments/03-pair-decisions-2026-10-10/recover_ai_pilot.py \
  --manifest experiments/03-pair-decisions-2026-10-10/corpus/ai-pilot-test-manifest.json \
  --approve-transport-recovery
```

This is a one-off recovery command. Obtain separate approval before using it. Resume with `corpus/ai-pilot-test-recovery-manifest.json`, `--split test` and `--resume`. The interrupted call remains an error with unknown timing; it is never silently retried.

Verify the saved summary against the raw records and ledger without making calls or changing files:

```bash
uv run --project experiments --no-sync python \
  experiments/03-pair-decisions-2026-10-10/analysis.py --verify \
  --manifest experiments/03-pair-decisions-2026-10-10/corpus/ai-pilot-test-recovery-manifest.json
```

## Retrieval: Experiment 04 (alias Experiment 1a)

| ID      | Category  | Size  | Question                                                                                                              | Status       | Plan and report                                                                  |
| ------- | --------- | ----- | --------------------------------------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------- |
| 04 (1a) | retrieval | Quick | Can acceptance-threshold calibration reduce Clef's wrong existing-label reuse while retaining useful correct matches? | INCONCLUSIVE | [Clef label thresholds](04-retrieval-clef-label-thresholds-2026-10-10/report.md) |

This follow-up completed post-hoc rescoring of saved Experiment 01 Clef probabilities.
It made no new inference calls or model restarts.
AI-reference labels leave final validity INCONCLUSIVE.

The user approved implementation and the retention guard of 19 correct accepted existing labels on 2026-10-10.
No listed threshold meets both gates. At 0.8, 21 correct matches remain with 16% wrong reuse.
At 0.95, wrong reuse falls to zero while only three correct matches remain.
Source: [Experiment 04 summary](04-retrieval-clef-label-thresholds-2026-10-10/output/summary.json).
Results can guide later independent evaluation; production approval remains outside scope.

## Retrieval: Experiment 05 (alias Experiment 1b)

| ID      | Category  | Size  | Question                                                                                               | Status       | Plan and report                                                                |
| ------- | --------- | ----- | ------------------------------------------------------------------------------------------------------ | ------------ | ------------------------------------------------------------------------------ |
| 05 (1b) | retrieval | Quick | Can Qwen3-0.6B reuse existing labels safely while retaining useful correct matches compared with Clef? | INCONCLUSIVE | [Qwen label decisions](05-retrieval-qwen-label-decisions-2026-10-10/report.md) |

This pilot completed local Qwen3-0.6B Q8_0 inference against saved Clef answers, with earlier experiments unchanged.
Source: Experiment 05 `output/summary.json`. All 140 cases completed; 21 correct existing-label matches passed the coverage gate.
Wrong reuse was 44/65, or 67.7%, which failed the safety gate. Functional verdict: FAIL.
Overall accuracy improved from 48.6% to 55.7%, through more correct `none_fit` answers.
Validity remains INCONCLUSIVE. Production settings remain unchanged; no fresh Clef calls were made.

## Retrieval: planned follow-ups 06 and 07

| ID  | Category  | Size  | Question                                                                                                 | Status       | Plan and report                                                                              |
| --- | --------- | ----- | -------------------------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------- |
| 06  | retrieval | Quick | Can a primary-intent instruction help Qwen meet the fixed label-reuse gates?                             | INCONCLUSIVE | [Primary-intent selection](06-retrieval-primary-intent-label-selection-2026-10-10/report.md) |
| 07  | retrieval | Quick | Can scoped exact reuse honour approvals and corrections while preserving classifier responses on misses? | INCONCLUSIVE | [Scoped assignment reuse](07-retrieval-scoped-assignment-reuse-2026-10-10/report.md)         |

The user selected Quick scope for both experiments. These plans await implementation and execution approval.
Experiment 06 changes one instruction against saved Experiment 05 Qwen answers.
Experiment 07 independently replays verified assignment events offline against that same frozen classifier baseline.
Keep synthetic replay outcomes separate from the 140-case label-accuracy score.
Neither plan authorises production changes or new inference calls.

The user subsequently approved implementation and execution of both experiments.
Experiment 07 completed its offline replay: functional PASS, with real-world validity INCONCLUSIVE.
All 48 synthetic queries matched expected routing; eight correction hits honoured precedence.
The 140 original responses stayed unchanged. Source: Experiment 07 `output/summary.json`.

Experiment 06 also completed in its parallel session: functional FAIL, with reference validity INCONCLUSIVE.
Fresh Qwen calls with the primary-intent instruction produced 23 correct and 48 wrong existing-label choices.
Overall accuracy fell from 78/140 to 72/140; wrong reuse remained about 67.6%.
Source: Experiment 06 `output/summary.json`. Read-only reproduction and ten focused tests passed on 2026-10-11.
The completed run was verified without repeating inference or replacing its outputs.

## Retrieval: Experiment 08, delegated draft replay

| ID  | Category  | Size  | Question                                                                                               | Status       | Plan and report                                                                           |
| --- | --------- | ----- | ------------------------------------------------------------------------------------------------------ | ------------ | ----------------------------------------------------------------------------------------- |
| 08  | retrieval | Quick | Can scoped exact lookup reuse eligible AI drafts while preserving saved classifier outcomes on misses? | INCONCLUSIVE | [AI-drafted assignment replay](08-retrieval-draft-assignment-replay-2026-10-11/report.md) |

The user authorised drafting labels and completing this small offline follow-up without further questions.
Assignments remain AI-drafted and lack individual human adjudication.
The replay uses saved Experiment 05 responses and preserves Experiments 01–07.

Completed: functional PASS across 30 queries, with three eligible draft hits and 27 preserved fallbacks.
All ten unseen-observation responses stayed unchanged. Seven seed drafts lacked a suitable existing label and remained uncached.
Classification validity remains INCONCLUSIVE; the assignments were AI-drafted rather than independently reviewed.
Source: Experiment 08 `output/summary.json`.

## Retrieval: Experiment 09, verification gate before first label reuse

| ID  | Category  | Size     | Question                                                                                                                                           | Status                                       | Plan and report                                                              |
| --- | --------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------- |
| 09  | retrieval | Standard | Can a calibrated binary verification gate on the classifier's chosen label bring wrong reuse below 2% while retaining at least 19 correct matches? | INCONCLUSIVE (AI reference); functional FAIL | [Verify label reuse](09-retrieval-verify-label-reuse-2026-10-11/protocol.md) |

Completed on 2026-10-11. Both verifier arms (NLI ONNX, Clef yes/no) failed the frozen calibration rule on the development split, so neither ran on the test cases and no test inference occurred. The decision rule says stop; do not propose another prompt or model change from this evidence. Report: [09 report](09-retrieval-verify-label-reuse-2026-10-11/report.md).

## Review: Experiment 10, blind adjudication of the reference labels

| ID  | Category | Size     | Question                                                                                                                                                | Status                      | Plan and report                                                                 |
| --- | -------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------- |
| 10  | review   | Standard | How often do the AI-authored reference labels disagree with blind human adjudication, and does the Experiment 06 verdict change on the human reference? | COMPLETE — reference frozen | [Adjudicate reference](10-review-reference-adjudication-2026-10-11/protocol.md) |

Completed on 2026-10-11. An independent draft, a blind second-agent judge and a reconsideration round produced a two-agent consensus; the operator arbitrated the 10 remaining disputes and accepted the 130 consensus cases wholesale (recorded as batch confirmation). The frozen reference disagrees with the old AI reference on 22 of 140 cases (15.7%), mostly turning over-conservative `none_fit` into labels. Experiment 06 re-scored on it: 29 of 71 picks correct, wrong reuse 59.15% — the FAIL verdict stands. Report: [10 report](10-review-reference-adjudication-2026-10-11/report.md).
The gate verifies each of the 71 saved Experiment 06 existing-label picks once; `none_fit` answers pass through unchanged.
Two arms share the frozen baseline: an NLI cross-encoder (`cross-encoder/nli-deberta-v3-small`, official int8 ARM64 ONNX) and the Experiment 03-pinned Clef model answering yes or no.
Both thresholds are calibrated on the 60 development cases, then frozen before test inference.
Planning authorises no installs, downloads or inference. Cached-repeat routing from Experiments 07 and 08 stays out of scope.

## Retrieval: Experiment 11, catalogue consolidation replay and the new scoring ruler

| ID  | Category  | Size     | Question                                                                                                                                             | Status                      | Plan and report                                                                            |
| --- | --------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------ |
| 11  | retrieval | Standard | How much of Experiment 06's wrong label reuse disappears when confusable labels merge into a smaller catalogue built from development evidence only? | FAIL (post-hoc exploratory) | [Consolidation replay](11-retrieval-catalogue-consolidation-replay-2026-10-11/protocol.md) |

Completed on 2026-10-11. FAIL: at 20 labels, 1 of 13 label-versus-label wrong picks became correct (7 needed); wrong reuse 57.75% to 56.34%. The 28 picks on `none_fit` cases cannot change by merging. Experiment 12 keeps 41 labels. Report: [11 report](11-retrieval-catalogue-consolidation-replay-2026-10-11/report.md).
Post-hoc exploratory: it replays the saved Experiment 06 answers through merge maps built from Experiment 09 development scores, with no model calls. It also freezes the scoring ruler for later experiments: acceptable-label sets, Tier 1 screening (zero wrong and at least 29 correct on the 140 cases) and Tier 2 production evidence (upper bound at most 5% on fresh data). The flat 2% gate is retired.

## Retrieval: Experiment 12, neighbour check against reviewed members

| ID  | Category  | Size     | Question                                                                                                                                                       | Status                  | Plan and report                                                            |
| --- | --------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------- |
| 12  | retrieval | Standard | Can a gate that compares each observation with already-labelled observations reuse labels with zero wrong picks and at least 29 correct on the 140 test cases? | FAIL (safe but starved) | [Neighbour gate](12-retrieval-neighbour-reuse-gate-2026-10-11/protocol.md) |

Completed on 2026-10-11. FAIL: 1 correct, 0 wrong, 139 parked; all 28 forced-label errors parked. Exploratory: the nearest neighbour is acceptable for only 32 of 67 labelled cases, so the embeddings do not separate intent labels. Report: [12 report](12-retrieval-neighbour-reuse-gate-2026-10-11/report.md).
It used the cached Experiment 01 vectors, so it makes no model calls. Thresholds are chosen inside 5 group-based folds, never on the case being scored. The gate parks unsure cases and never writes `none_fit`. Review load is reported, not gated.

## Retrieval: Experiment 13, compare check with Clef

| ID  | Category  | Size     | Question                                                                                                                                                                         | Status              | Plan and report                                                         |
| --- | --------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------- |
| 13  | retrieval | Standard | Does asking Clef to choose between the two closest labels, shown with their past examples, keep more correct matches than the neighbour gate alone, still with zero wrong picks? | WITHDRAWN (not run) | [Compare check](13-retrieval-compare-check-gate-2026-10-11/protocol.md) |

Withdrawn on 2026-10-11 without a run: Experiment 12 capped this design at 32 correct, and the operator chose review-first assignment ([ADR-027](../docs/adr/027-review-first-label-assignment.md)). The plan stays for the record. About 280 local Clef calls on an owned loopback server. The cut-off of 0.9 in both A/B orders is fixed before any call.

## Retrieval: Experiment 14, neighbour gate with 1 or 2 neighbours

| ID  | Category  | Size  | Question                                                                                                      | Status                      | Plan and report                                                                       |
| --- | --------- | ----- | ------------------------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------- |
| 14  | retrieval | Quick | Does the Experiment 12 neighbour gate pass Tier 1 when it needs only 1 or 2 agreeing neighbours instead of 3? | FAIL (post-hoc exploratory) | [Fewer neighbours](14-retrieval-neighbour-gate-fewer-neighbours-2026-10-11/report.md) |

Completed on 2026-10-11. Reruns Experiment 12's frozen runner with k = 1 and k = 2, using the same fair fold method. Both accepted nothing: 0 correct, 0 wrong, 140 parked. With k = 1, no fold found a threshold with zero wrong picks among its training cases. The Experiment 12 conclusion stands.

## Retrieval: Experiment 15, Clef selects the intent label

| ID  | Category  | Size     | Question                                                                                                                                                                              | Status                  | Plan and report                                                              |
| --- | --------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------- |
| 15  | retrieval | Standard | Can Clef, choosing among every same-section label with its definition and closest past examples, reuse labels with zero wrong picks and at least 29 correct, under two option orders? | FAIL (safe but starved) | [Clef intent select](15-retrieval-clef-intent-select-2026-10-11/protocol.md) |

Completed on 2026-10-11. FAIL: Clef never reached 0.9 confidence across 20 to 23 options, so nothing was accepted. Exploratory: the most confident wrong pick had 0.725, and only 9 correct picks sit above it. Clef recognised `none_fit` in 10 of 73 cases. Its scoring ignores option order, so the shuffle check tested nothing. Attempt 1 failed on the server batch size (amendment 1). Report: [15 report](15-retrieval-clef-intent-select-2026-10-11/report.md). Applies the literature review: select among candidates (ComEM), retrieved examples per option (KATE), order-shuffle consistency and abstention.

## Retrieval: Experiment 16, neighbour gate with the larger Qwen3 4B embedder

| ID  | Category  | Size  | Question                                                                                                        | Status                      | Plan and report                                                                |
| --- | --------- | ----- | --------------------------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------ |
| 16  | retrieval | Quick | Does Experiment 12's neighbour gate pass Tier 1 with `qwen3-embedding:4b`, plain or with an intent instruction? | FAIL (post-hoc exploratory) | [Qwen3 4B embedder](16-retrieval-neighbour-gate-qwen3-4b-2026-10-11/report.md) |

Completed on 2026-10-11. FAIL: plain 4B accepted nothing; with the intent instruction it accepted 1 wrong pick. The instruction lifted nearest-neighbour accuracy from 32 to 41 of 67, the best embedding result, but forced labels on `none_fit` cases remain. Report: [16 report](16-retrieval-neighbour-gate-qwen3-4b-2026-10-11/report.md).
It swaps only the embedder in Experiment 12's frozen gate, and records how often the nearest neighbour has an acceptable label (Experiment 12: 32 of 67). Uses the pinned llama.cpp server and a 4.28 GB Q8_0 GGUF download, approved by the operator.

## Retrieval: Experiment 17, reranker label suggestions for the review queue

| ID  | Category  | Size     | Question                                                                                                                                 | Status             | Plan and report                                                                        |
| --- | --------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------- |
| 17  | retrieval | Standard | Does Qwen3-Reranker-0.6B put the right label first more often than cosine similarity, when suggesting a label for a reviewer to confirm? | PASS (weak margin) | [Reranker suggestions](17-retrieval-reranker-label-suggestions-2026-10-12/protocol.md) |

Completed on 2026-10-12. Route B (reranker scores label definitions) got 46 of 67 first suggestions right, meeting the target; cosine on the same shortlist got 44, so the gain is not significant (p = 0.85). Reranking past observations (Route A) did worse, 41. Exploratory: when reranker and cosine agree they are right 31 of 33 times, and showing both methods' suggestions puts the right label on screen for 60 of 67. Safety ceiling 13, so no automatic labelling. Report: [17 report](17-retrieval-reranker-label-suggestions-2026-10-12/report.md).
Measures suggestion quality for the review queue, not automatic labelling. Target: at least 46 of 67 first suggestions right (best cosine 41; Clef 49).

## Retrieval: Experiment 18, fresh-data confirmation of all methods together

| ID  | Category  | Size         | Question                                                                                                                                                      | Status                 | Plan and report                                                                          |
| --- | --------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------- |
| 18  | retrieval | Confirmatory | Do the Experiment 17 findings hold on 400 fresh observations: three methods' picks together contain the right label, and their agreement marks a right label? | PASS (H1, H2); H4 FAIL | [Fresh confirmation](18-retrieval-fresh-confirmation-all-methods-2026-10-12/protocol.md) |

Completed on 2026-10-12. On 400 fresh observations (197 labelled, 195 no label, 8 disputed): the three methods' picks contain the right label for 169 of 197 (85.8%); all three agree on 62 and are right on 60 (96.8%), but also agree on 17 no-label cases, so automatic use fails (H4). First pick: Clef 141, cosine 105, reranker 102; the reranker equals cosine. Exploratory: Clef's own top three contains the right label for 186 of 197 (94.4%). Report: [18 report](18-retrieval-fresh-confirmation-all-methods-2026-10-12/report.md).
Preregistered in commit `571b393`, before selection, labelling or any model run. 400 fresh, privacy-filtered observations from the Experiment 01 snapshot; two blind AI labelling passes plus reconciliation; cosine, reranker and Clef run together with fixed combination rules (H1 to H4).

## Review: Experiment 19, catalogue version 2 candidates

| ID  | Category | Size  | Question                                                                                           | Status                    | Plan and report                                                                   |
| --- | -------- | ----- | -------------------------------------------------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------- |
| 19  | review   | Quick | Do the 195 no-label observations from Experiment 18 group into a small set of coherent new labels? | FAIL (count rule, by one) | [Catalogue v2 candidates](19-review-catalogue-v2-candidates-2026-10-12/report.md) |

Completed on 2026-10-12. 147 of 195 no-label observations (75%) group into 26 candidate labels; the frozen limit was 25. Recommended: accept 15 distinct labels and hold 11 thin or overlapping ones. The operator decides. Catalogue version 2 must be tested on observations outside Experiment 18's 400.

## Retrieval: Experiment 20, catalogue version 2 on new observations

| ID  | Category  | Size     | Question                                                                                                                                                           | Status           | Plan and report                                                                  |
| --- | --------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- | -------------------------------------------------------------------------------- |
| 20  | retrieval | Standard | On 200 observations never used before, does catalogue version 2 leave fewer observations without a label, and does Clef's top three still contain the right label? | H1 PASS; H2 FAIL | [Catalogue v2 test](20-retrieval-catalogue-v2-fresh-test-2026-10-12/protocol.md) |

Completed on 2026-10-12. Under catalogue version 2, 64 of 192 scored observations (33.3%) fit no label, down from 49.7% under version 1: H1 holds. Clef's top three contains the right label for 112 of 128 (87.5%), under the 90% mark: H2 fails. Exploratory: five suggestions reach 91.4%. Adopt version 2; show five suggestions. Report: [20 report](20-retrieval-catalogue-v2-fresh-test-2026-10-12/report.md).
200 new privacy-filtered observations, outside Experiments 01 and 18. Targets fixed in advance: at most 35% with no label (Experiment 18 under version 1: 49.7%), and Clef's top three right for at least 90%.

## Retrieval: Experiment 21, final summary of Experiments 01 to 20

| ID  | Category  | Size  | Question                                              | Status   | Plan and report                                                  |
| --- | --------- | ----- | ----------------------------------------------------- | -------- | ---------------------------------------------------------------- |
| 21  | retrieval | Quick | What do Experiments 01 to 20 mean for OMMS labelling? | COMPLETE | [Final summary](21-retrieval-final-summary-2026-10-12/report.md) |

Completed on 2026-10-12. OMMS cannot safely label new observations on its own yet. Adopt catalogue version 2, show Clef's five best guesses in the review queue, and keep review-first assignment (ADR-027).

## Retrieval: Experiment 22, confidence cut-off for up to three labels

| ID  | Category  | Size  | Question                                                                                                                | Status | Plan and report                                                         |
| --- | --------- | ----- | ----------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------- |
| 22  | retrieval | Quick | If OMMS tags each memory with up to three labels, can a confidence cut-off remove wrong tags without losing right ones? | FAIL   | [Tag cut-off check](22-retrieval-tag-cutoff-check-2026-10-12/report.md) |

Planned and completed 2026-10-12. Offline check on saved Clef probabilities from Experiments 18 and 20: choose the cut-off on Experiment 18, confirm on Experiment 20. No model calls. A new blind AI pass gave up to three valid labels per observation (Amendment 1). Cut-off 0.08, chosen on Experiment 18, lost 6 points of hits on Experiment 20: use plain top three. About 3 in 10 observations fit only a label from the other section, which Clef never sees. Report: [22 report](22-retrieval-tag-cutoff-check-2026-10-12/report.md).

## Retrieval: Experiment 23, all label methods, one section against both sections

| ID  | Category  | Size     | Question                                                                                                                 | Status | Plan and report                                                                           |
| --- | --------- | -------- | ------------------------------------------------------------------------------------------------------------------------ | ------ | ----------------------------------------------------------------------------------------- |
| 23  | retrieval | Standard | Which method gives the best three tags per memory, and does choosing from both sections (preferences and patterns) help? | MIXED  | [All methods, both sections](23-retrieval-all-methods-both-sections-2026-10-12/report.md) |

Planned 2026-10-12. Same 600 observations as Experiments 18 and 20, scored against the Experiment 22 multi-label key. Eight arms: cosine, reranker, Clef and their combination, each with one section and with both. Saved answers are reused; new local calls are about 800 reranker and 600 Clef. Targets: Clef gains at least 10 points with both sections and loses no more than 3 within a section; the best method wins unless a cheaper one is within 3 points.

## Retrieval: Experiment 24, reranker for memory retrieval

| ID  | Category  | Size     | Question                                                                                                      | Status  | Plan and report                                                        |
| --- | --------- | -------- | ------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------- |
| 24  | retrieval | Standard | Does a reranker over the top 50 memories find more relevant memories in the final 10 than the current scorer? | FAIL (delay), validity INCONCLUSIVE | [Memory reranker](24-retrieval-memory-reranker-2026-10-17/report.md) |

Run 2026-10-17. The reranker beat the current scorer by 0.32 recall@10, but removing the 0.6 cut-off alone gave 0.30 of that. Reranker delay was 2.5 s median, over the 0.5 s limit. AI answer key, checked on 20 pairs. Plan: 60 real omms prompts against a read-only copy of 1,519 omms memories. Arm A is the current scorer (top 10 above 0.6); Arm B reranks the top 50 with Qwen3-Reranker-0.6B and keeps 10. A blind AI judge labels the pooled pairs; the operator checks 20. Target: recall@10 gain of at least 0.05 with sign test p < 0.05, precision loss no more than 0.10, reranker p95 delay no more than 500 ms.

## Retrieval: Experiment 25, similarity threshold sweep

| ID  | Category  | Size  | Question                                                                                                                   | Status  | Plan and report                                                      |
| --- | --------- | ----- | -------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------- |
| 25  | retrieval | Quick | Which `similarityThreshold` gives the best balance of recall and noise for the current scorer with `qwen3-embedding:0.6b`? | PASS (post-hoc), validity INCONCLUSIVE | [Threshold sweep](25-retrieval-threshold-sweep-2026-10-17/report.md) |

Run 2026-10-17. Threshold 0.50 lifts recall@10 from 0.36 to 0.60 and cuts empty prompts from 21 to 4 of 60, with 1.2 more irrelevant memories per prompt. Needs a fresh-prompt check before the default changes. Plan: post-hoc rescoring of the Experiment 24 prompts and labels; no new judging. Seven thresholds from 0.60 down to none. Target: a threshold that lifts recall@10 by at least 0.10 over 0.60 with no more than 2 extra irrelevant memories per prompt.

## Retrieval: Experiment 26, threshold check on fresh prompts

| ID  | Category  | Size  | Question                                                                                                     | Status  | Plan and report                                                       |
| --- | --------- | ----- | ------------------------------------------------------------------------------------------------------------ | ------- | --------------------------------------------------------------------- |
| 26  | retrieval | Quick | Does the Experiment 25 threshold result hold on prompts that no earlier experiment used?                     | INCONCLUSIVE (G5), H1 holds | [Fresh prompts](26-retrieval-threshold-fresh-prompts-2026-10-17/report.md) |

Run 2026-10-17. On fresh prompts 0.50 lifts recall@10 from 0.54 to 0.88 with 1.85 extra irrelevant memories per prompt; pick 0.50 on every key. Operator check agreed on 23 of 40 (30 needed). Plan: 60 omms prompts outside the Experiment 24 sample and its sessions, scored against the same memory snapshot. Thresholds 0.60, 0.55, 0.50 and 0.45. Haiku labels the pool with the Experiment 24 v2 rule; the operator checks 40 pairs, half of them marked not relevant by the AI. Target: 0.50 lifts recall@10 by at least 0.10 with at most 2 extra irrelevant memories per prompt.

## Retrieval: Experiment 27, keyword boost against rank fusion

| ID  | Category  | Size  | Question                                                                                                     | Status  | Plan and report                                                       |
| --- | --------- | ----- | ------------------------------------------------------------------------------------------------------------ | ------- | --------------------------------------------------------------------- |
| 27  | retrieval | Quick | Does the keyword boost of 0.10, or RRF with the cut-off first, find more relevant memories in the top 10 than meaning alone? | INCONCLUSIVE (G6); boost helps, RRF not shown | [Boost against RRF](27-retrieval-keyword-boost-vs-rrf-2026-10-18/report.md) |

Run 2026-10-18. With the 0.10 boost, recall@10 rises from 0.54 to 0.62 on 58 prompts for 0.40 extra irrelevant memories per prompt. Rank fusion (RRF) reaches 0.68 with 0.8 more irrelevant memories per prompt than the boost. Gate G6 (judge stability) failed, so the result is INCONCLUSIVE. All labels are AI labels. Output files are local only.

## Retrieval: Experiment 28, rank fusion with one judge

| ID  | Category  | Size  | Question                                                                                                     | Status  | Plan and report                                                       |
| --- | --------- | ----- | ------------------------------------------------------------------------------------------------------------ | ------- | --------------------------------------------------------------------- |
| 28  | retrieval | Quick | When one judge labels every pair, does RRF find more relevant memories in the top 10 than the keyword boost, on two prompt sets? | PLANNED | [RRF with one judge](28-retrieval-rrf-one-judge-fresh-prompts-2026-10-18/report.md) |

Planned 2026-10-18. Not run: no run approval yet. It would re-judge every pair with one judge in one run, on the Experiment 24 prompts and the Experiment 26 fresh prompts (about 13 Haiku subagents).

## Generation: Experiment 29, learned user preferences across repositories

| ID  | Category   | Size         | Question                                                                                                                                             | Status  | Plan and report                                                                                                              |
| --- | ---------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 29  | generation | Confirmatory | Does a user-level preference file (`user-preferences.md`) learned from corrections cut preference violations after moving to a new repository?       | DONE    | [Protocol](29-generation-user-persona-2026-12-08/protocol.md), [report](29-generation-user-persona-2026-12-08/report.md) |

Completed 2026-12-12 (OSF registration https://osf.io/jzfpq, frozen at `6a02654a`; Amendments A7 and A8 recorded in approved OSF update `6b1d90103be03d3b13faf729`). H1 PASS: user-scoped `user-preferences.md` (`Arm P`) beat repo-scoped `Arm L` in 12 of 12 paired Block 3 sequences (exact two-sided `p = 0.0004883`, mean `P - L = -3.98`, 95% CI `[-4.52, -3.40]`, Cohen's `dz = -3.76`; Sonnet `-3.92`, Gemini `-4.04`), cut cache-neutral cost by 16% to 21% vs `L` and 23% to 27% vs `M`, preserved local SWE-bench pass rates (81.9% Sonnet, 83.3% Gemini across 717 of 717 graded patches), retired reversed `risks_note` cleanly (0.0% stale), and blocked both one-off distractors (0.0% leakage). Driven on the Pi coding agent (1.8.0) across 12 SWE-bench Verified issues in 3 repositories, 5 arms (no memory `N`, project memory `M`, project memory plus repo-scoped `user-preferences.md` `L`, project memory plus user-scoped `user-preferences.md` `P`, static oracle `O`), 2 models across 2 providers (`claude-sonnet-5-5` and `gemini-4-hydrogen`, with vendor-neutral `deepseek/deepseek-v4.1-flash-1017` via OpenRouter for capture and preference extraction), and all 6 repository permutations: 720 main task runs (717 ok, 3 Block 1 Gemini HTTP 429 `infra_error` rows; 12/12 complete Block 3 H1 pairs), cumulative ledger spend $153.52 / $290.00 (estimated actual spend ~$141.26). The research plan is [Paper B](../docs/proposals/paper-b-user-preferences.md). The build belongs to the OpenSpec change `add-persona-study-experiment`.

## Generation: Experiment 30, robustness and model-scale generalisation of learned user preferences

| ID  | Category   | Size     | Question                                                                                                                                                                  | Status  | Plan and report                                                                                                                                       |
| --- | ---------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 30  | generation | Standard | Do cross-repository learned user preferences stay effective across shipped-profile and system-oracle controls, naturalistic messy corrections, and Anthropic model scale? | DONE   | [Protocol](30-generation-user-preferences-robustness-2026-12-12/protocol.md), [report](30-generation-user-preferences-robustness-2026-12-12/report.md) |

Completed 2026-12-13 (exploratory post-hoc companion to Confirmatory Experiment 29; pre-run freeze `0fc25a29`, Amendments `A1`–`A3`, `1,224` runs, `1,221` locally graded SWE-bench Verified patches, `$96.07` actual Anthropic / `$0.17` actual OpenRouter / `$0.00` Google spend; `output/` archived locally with SHA-256). Study A (`144` Sonnet): Experiment 29 `Arm P` beat OMMS's shipped similarity-gated profile `Arm U` in 6/6 Block 3 sequences (`P - U = -5.083`, 95% CI `[-5.750, -4.500]`, `d_z = -6.005`), while `Arm O_sys` matched `Arm O` (`-0.042` `[-0.125, 0.000]`, `E4` `95.7%` vs `96.3%`). Study B (`360` Sonnet messy): `Arm P` beat `Arm L` in 6/6 Block 3 sequences (`-4.042` `[-4.625, -3.500]`, `E4 = 99.4%`, `100%` E8 recall, `-19.4%` cache-neutral cost vs `L`). Study C (`360` Haiku + `360` Opus): `Arm P` beat `Arm L` in 6/6 Block 3 sequences on both `claude-haiku-5-5` (`-3.722` `[-4.167, -3.292]`, `E4 = 102.0%`, `-5.7%` CN cost, `78.9%` SWE-bench) and `claude-opus-5-5` (`-3.917` `[-4.333, -3.500]`, `P = 0.000`, `E4 = 100.0%`, `-25.0%` CN cost, `83.1%` SWE-bench). Adopt `user-preferences.md` for OMMS with a safeguard against spurious single-turn contradiction retirement from pasted issue text.

## Generation: Experiment 31, mechanism ablation and second-host generalisation of learned user preferences

| ID  | Category   | Size     | Question                                                                                                                                                                                                    | Status | Plan and report                                                                                                                                             |
| --- | ---------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 31  | generation | Standard | Do learned cross-repository user preferences retain their gains across concurrent and unconditional-profile ablations on Pi, a paired contradiction-guard replay, and a second hermetic coding host (Claude Code)? | DONE   | [Protocol](31-generation-user-preferences-ablation-host-2026-12-13/protocol.md), [report](31-generation-user-preferences-ablation-host-2026-12-13/report.md) |

Completed 2026-12-14 (exploratory post-hoc companion to Confirmatory Experiment 29 and Exploratory Experiment 30, following [Paper B concluding proposal](../docs/proposals/paper-b-conclusion-user-preferences.md) v1.2; pre-run freeze `0f3b49d1`, Amendment `A1` `60078ab8`, `360/360 ok` live `claude-sonnet-5-5` runs, `9,840` `ED3` OpenRouter replay calls, `360/360` locally graded SWE-bench Verified patches with `82.8%` resolved; final ledger spend `$24.82 / $65.00` Anthropic, `$0.88 / $2.00` OpenRouter, `$0.00` Google; `output/` archived locally with SHA-256). Study D (`216` Pi `1.8.0` runs): concurrent `P_ref` replicated Experiment 29 `P` (`-0.125` `[-0.875, +0.500]`) and beat unconditional shipped-profile `U_always` in `6/6` Block 3 sequences (`-2.958` `[-3.375, -2.500]`, `d_z = -5.108`, `83.3%` vs `81.9%` SWE-bench), while 1-session `P_c1` sped Block 1 (`-1.958`, `6/6`) at the cost of `80.0%` (`48/60`) FIXME and `100.0%` (`36/36`) DRAFT downstream leaks (vs `0.0%` in `P_ref`). `ED3` (`30/30` byte-exact reconstruction, `536/536` calls): `strip_only` cut quoted-distractor false retirements from `53/60` (`88.3%`) to `1/60` (`1.67%`) with `60/60` cue-free recall, but kept `10/1,820` (`0.55%`) Turn 1 false retirements on unfenced SWE-bench prompts; only `full` reached `0/1,820` Turn 1 and `0/60` distractor false retirements (`600/600` `pos=7` recall, `0/60` cue-free recall) and is recommended as the automatic default. Study E (`144` Claude Code `2.1.346 --bare` runs, `"full"` approved by results-blind `G1_cc_cost`): `P_cc` beat `L_cc` in `6/6` Block 3 sequences (`-4.208` `[-4.792, -3.625]`, `d_z = -4.907`; early `-6.667`, `0.000` Block 3 violations, `100.0%` E8 recall and precision, `-13.4%` billed cost, `83.3%` vs `81.9%` SWE-bench).

## Generation: Experiment 32, confirmatory competitor evaluation of released OMMS user preferences

| ID  | Category   | Size         | Question                                                                                                                                                                                 | Status | Plan and report                                                                                                                                          |
| --- | ---------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 32  | generation | Confirmatory | Does released OMMS `user-preferences` (`om-memory-system@7.16.1`) outperform product-feature ablation (`R0`) and top third-party open-source coding-agent memory tools across repositories? | DONE   | [Protocol](32-generation-user-preferences-competitors-2026-12-14/protocol.md), [report](32-generation-user-preferences-competitors-2026-12-14/report.md) |

Completed 2026-12-16 (`purpose: "publication"`, OpenSpec change `complete-paper-b-research`; OSF registration https://osf.io/w3q7f filed `2026-12-15T14:39:29Z`, embargoed until `2029-12-31`, freeze commit `C_0` `f7da60ea`, pointer commit `C_1` `7224a036`; zero post-freeze amendments; Deviation D2 and Blind Audit E8 Option B recorded in approved OSF update `6b2413d5abf9130072bd5938`; `1,008 / 1,008` main runs `ok` with `0` HTTP side-call failures across `18,541` calls; `1,008 / 1,008` locally graded SWE-bench Verified patches; Blind Audit E8 Option B `138 / 140 = 98.57%` strict and `140 / 140 = 100.0%` literal agreement; cumulative ledger spend `$166.76 / $250.00` across Anthropic `$43.71 / $60.00`, Google `$110.13 / $170.00`, OpenRouter `$12.91 / $50.00`; `output/` archived locally with SHA-256). **H1 PASS and H2 PASS:** under the fixed-sequence Choice 10 test on Block 3 Turn 1 standing violations (6 standing rules), shipped `om-memory-system@7.16.1` defaults (`Arm R`, `0.5417` broken rules/task; `0.2045` on the 11 intact tasks excluding local Kiri unpack fault `D2` on `scikit-learn-25931`) was **superior** to `Hindsight` `v1.3.2` (`Arm C1`, `5.8542`; `R - C1 = -5.3125`, 95% bootstrap CI `[-5.7083, -4.8958]`, `12/0/0` wins, exact two-sided `p = 0.0004883`, `d_z = -6.97`) and **superior** to `claude-mem` `v17.4.1` (`Arm C2`, `3.0833`; `R - C2 = -2.5417`, 95% bootstrap CI `[-3.6667, -1.5208]`, `10/2/0` wins, exact two-sided `p = 0.0019531`, `d_z = -1.17`), and beat OMMS profile-only `Arm R0` (`2.2292`; `R - R0 = -1.6875`, 95% bootstrap CI `[-2.2917, -1.0833]`, `12/0/0` wins, exact two-sided `p = 0.0004883`, `d_z = -1.43`). Vendor-default competitor arms on Sonnet (`C1d = 5.9583`, `C2d = 6.0000`) remained repo-isolated, and stripping vendor attribution lines changed every arm by `0.0000`. `Arm R` captured `95.2%` of Oracle `O`'s gain (`0.2708`), matched `O` and `R0` on SWE-bench bug-fix resolution (`93/144 = 64.58%` all 12 tasks; `93/132 = 70.45%` on 11 intact tasks), showed `0.0%` one-off distractor leakage and `0.0%` E10 memory-step failures (vs `DEGRADED(E10)` on `C1` at `26.39%` and `C2` at `34.03%`), and gave identical verdicts, win-tie-loss counts, and `p`-values on the `924`-run 11-task sensitivity check.

## Generation: Experiment 33, shipped OMMS Claude Code hooks against Claude Code Auto Memory

| ID  | Category   | Size     | Question                                                                                                                                                     | Status | Plan and report                                                                                                                                            |
| --- | ---------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 33  | generation | Standard | Does shipped `om-memory-system@7.16.1` via its Claude Code plugin hooks outperform built-in Claude Code Auto Memory across repositories on non-bare Claude Code? | DONE   | [Protocol](33-generation-user-preferences-claude-code-2026-12-30/protocol.md), [report](33-generation-user-preferences-claude-code-2026-12-30/report.md) |

Completed 2026-12-31 (exploratory companion study for OpenSpec change `complete-paper-b-research`, `design.md` R8 and `tasks.md` 5.1 to 5.4; not pre-registered; pre-main code manifest `output/pre-main-code-manifest.json` locked `24/24` SHA-256 digests; `288 / 288` main runs `ok` on `claude-sonnet-5-5` under non-`--bare` headless Claude Code `2.1.358` with `0` exclusions and `0 / 228` OpenRouter side-call failures; `288 / 288` locally graded SWE-bench Verified patches; cumulative settled spend `$32.49 / $50.00` across Anthropic `$32.47 / $45.00` and OpenRouter `$0.02 / $5.00`, with `$29.61` across the `288` main rows; `output/` archived locally with SHA-256). **Exploratory primary contrasts (estimates and 95% intervals, zero confirmatory `p`-values):** on Block 3 Turn 1 standing violations (`6` standing rules across `6` balanced three-repository permutations), shipped `om-memory-system@7.16.1` plugin hooks (`R_cc`, `0.1667` broken rules/task; `0.0000` patch rules and `0.1667` message rules, writing a test file on `24 / 24` Block 3 Turn 1 tasks) beat built-in Claude Code Auto Memory in a cross-repository shared folder (`A_shared`, `5.8750`; `R_cc - A_shared = -5.7083`, 95% bootstrap CI `[-5.9167, -5.4167]`, `6/0/0` wins, `d_z = -15.51`), vendor-default per-repository Auto Memory (`A_def`, `5.7917`; `R_cc - A_def = -5.6250`, 95% bootstrap CI `[-5.7500, -5.3750]`, `6/0/0` wins, `d_z = -18.37`), and no memory (`N_cc`, `5.7500`; `R_cc - N_cc = -5.5833`, 95% bootstrap CI `[-5.7083, -5.4167]`, `6/0/0` wins). Gate `G2` proved `A_def` and `A_shared` write `MEMORY.md` (`576` B and `601` B) and recall cross-repository markers when explicitly instructed, whereas headless `claude -p` disables Claude Code's interactive post-turn `extractMemories` background pass (`0` B written during implicit Turn 2 code-review corrections), while OMMS captures implicit corrections via its synchronous `Stop` hook. Cutting Turn 2 rework from `72 / 72` tasks down to `37 / 72` kept `R_cc` billed cost at `$0.1063 / task` (`1.0340x` `A_shared`, 95% bootstrap CI `[0.9345, 1.1336]`, cache-neutral `1.2137x`), while `R_cc` led SWE-bench Verified resolution (`47 / 72 = 65.28%` vs `62.50%` to `63.89%`), leaked `0.0%` of one-off distractors, unpacked `24 / 24` `scikit-learn-25931` workspaces cleanly under the three-point pre-flight check, and replicated Experiment 32's post-reversal stale `Risks:` effect (`19 / 30 = 63.33%`).

