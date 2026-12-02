# Does Passive Project Memory Help Repository-Level Coding Agents, and at What Cache-Aware Cost?

> **Status:** v3 full academic research proposal (updated 2026-12-02 with Split B standardised `claude-sonnet-5-5` design across Claude Code on Claude Ultra subscription and Pi on a $200 API budget).
> **Target venue:** ACM Transactions on Software Engineering and Methodology (TOSEM) Registered Papers (Stage 1 submitted after pilot sign-off, before Stage 2 execution), with FSE / ICSE (Technical Track + Artefact Evaluation) as conference alternatives.
> **Previous draft archived:** `docs/proposals/archive/paper-a-project-memory-2026-11-04.md` (SHA-256 `a945f962d31b323c7d7983bc45cb261f85ced643269f2d78c6cfdeac0f5d7a37`).
> **Companion proposal:** Paper B (user persona study) at `docs/proposals/paper-b-user-persona.md`.
> **Date:** 2026-12-02

---

## Structured Abstract

**Context.** Autonomous coding agents such as Claude Code and Pi are increasingly paired with persistent project-memory plugins that summarise completed sessions into structured memories and inject matching items into later prompts ("digest-then-retrieve"). Recent chat and single-shot coding benchmarks challenge this architecture, showing that plain retrieval over raw conversation transcripts ("Raw-RAG") often matches or outperforms lossy distilled memory at lower ingestion cost.

**Objective.** We evaluate whether passive prompt-time project memory improves effectiveness or reduces full cache-aware cost during sequential, repository-level software issue resolution, compared against both a no-memory control and an equal-architecture raw-transcript retrieval baseline.

**Method.** We conduct a pre-registered, controlled empirical study standardised on a single frontier agent model (`claude-sonnet-5-5` at medium effort) across two coding-agent harnesses. The primary confirmatory study runs on **Claude Code** (executed under a Claude Ultra subscription) across five permissive-licence SWE-Bench repositories, 21 consecutive chronological tasks per repository (1 excluded seed task plus 20 memory-exposed treated tasks; 100 treated tasks total), 3 primary arms (no memory `N`, OMMS digest-then-retrieve `D`, raw-transcript retrieval `R`), and 4 repeats (1,260 primary runs), accompanied by 3 mechanistic secondary arms (`R-Match`, `D-Default`, `D-StrongWriter`; 756 runs) and 25 standardised ground-truth recall probes per repeat. A nested cross-harness replication slice runs on **Pi** (executed via the Anthropic API within a $200 cash budget) over the first 13 tasks of 3 repositories (36 shared treated tasks × 3 primary arms × 3 repeats = 351 runs plus 135 probes). All dollar costs across both harnesses are computed uniformly from logged per-turn token counts on published Anthropic and DeepSeek rate cards, separating uncached input, 5-minute and 1-hour cache writes, cache reads, output tokens, and capture calls, alongside wall-clock latency and local inference time. Primary inference uses logistic generalised linear mixed-effects models with task and sequence random effects, Holm-Bonferroni correction across 4 pre-registered confirmatory tests, and sequence-clustered permutation robustness checks.

**Expected contribution.** Whether digest memory wins, loses to raw retrieval, or produces no detectable Pass@1 change, the four-layer diagnostic framework (offline retrieval, context coverage/utilisation and failed-task memory poisoning, execution-graded outcomes plus controlled recall, and full cache-aware cost) provides practitioners and memory-system builders with reproducible, decision-grade evidence and a complete public artefact package.

---

## 1. Introduction

Software engineers rarely ask a coding agent to fix one isolated issue and then abandon the repository. Real maintenance work unfolds as a chronological stream of related bugs, refactors, and test runs inside the same codebase. Standard coding agents start each new session without persistent memory of prior sessions, forcing the agent to rediscover project conventions, test commands, module boundaries, and recurring pitfalls from scratch.

To eliminate this repeated exploration, developer tools and research prototypes increasingly attach persistent memory layers to coding agents. Most deployed plugins follow a **digest-then-retrieve** architecture: after each coding turn or session, a background language model extracts concise structured memories (decisions, conventions, root causes, file locations) into a vector store, and a hook injects relevant memories into the prompt of future sessions. OMMS (`om-memory-system`), an open-source memory plugin supporting Claude Code, Pi, OpenCode, and Antigravity, exemplifies this architecture.

Despite rapid adoption, two major empirical questions remain open for repository-level coding agents:

1. **Does digesting past sessions outperform retrieving raw transcripts?** Recent studies on conversational benchmarks (_Raw-RAG_, Bao et al., 2026) and single-shot code generation (_Memory Tax_, He et al., 2026) found that summarising history into structured memories frequently destroys subtle details, causing dedicated memory systems to score _below_ simple dense-plus-reranker retrieval over raw transcripts. Meanwhile, peer-reviewed sequential coding-agent papers from 2026 (_Exp-SWE-Agent_, _TwinMem-Agent_, _Stop the Retrieval Thrash_, and _Subtask-Level Memory_) compared distilled memory only against a no-memory baseline, omitting a raw-transcript retrieval control.
2. **What is the true net cost once prompt caching and capture overhead are counted?** Modern coding agents serve 70% to 85% of their prompt tokens from provider prompt caches (priced at 5% of base input on Claude Sonnet 5.5). Injecting memory changes the prompt prefix, incurs capture-model calls on every completed task, and adds local embedding or reranking latency. Evaluating memory purely by pass rate or raw token counts hides whether the memory layer saves money or imposes a net tax.

This proposal defines a pre-registered empirical study to answer both questions rigorously on real repository-level issue resolution (SWE-Bench). To ensure methodological integrity and guard against self-evaluation bias (as OMMS is our own system), we follow the ACM SIGSOFT Empirical Standards for Benchmarking and Controlled Experiments (Hasselbring, 2021) and design the study for submission as an **ACM TOSEM Stage 1 Registered Paper** prior to main-run execution.

---

## 2. Problem Statement and Research Motivation

### 2.1 The empirical gap

Practitioners adopting persistent project memory for coding agents currently face three unresolved tensions:

1. **Lossy compression versus raw fidelity.** Digesting transcripts into short memories reduces prompt size and removes noisy tool logs, yet risks discarding exact error messages, stack traces, file paths, or test flags needed on later tasks. Conversely, retrieving raw 256-token transcript windows avoids capture LLM calls and preserves exact syntax, yet risks filling the context budget with verbose terminal output. No published study compares these two paradigms head to head inside interactive, repository-level coding agents under an execution-based test grader.
2. **Incomplete cost accounting.** Existing coding-agent memory evaluations report Pass@1 without cache-aware dollar pricing, capture-model token overhead, or local reranker latency. Because Claude Sonnet 5.5 prices 5-minute cache writes at 1.25× base input ($2.50/M) and cache reads at 0.05× ($0.10/M), a modest reduction in agent turns may fail to offset capture calls and extra injected tokens, or a raw-retrieval arm with zero capture cost may dominate on total cost even when injecting more context tokens.
3. **Unmeasured failure mechanisms.** When sequential agents run without an oracle grader at capture time, failed repair attempts are also stored as memories or indexed transcripts. Recent evidence from _No Reset_ (Froger et al., 2026) shows persistent agents carry unchecked assumptions into later tasks, and _MemoryTax: The Bitter Lesson_ (Peng, 2026) identifies a writer-model ceiling in which a cheaper capture model limits what a stronger coding model can recover. Existing benchmarks rarely separate retrieval failure, context-budget mismatch, writer-model weakness, and failed-task memory poisoning.

### 2.2 Scope boundary

This study evaluates **passive, one-shot prompt-time memory injection** during single-prompt sequential coding tasks. Recall fires automatically when the issue prompt is submitted; the agent's interactive `memory` search tool is disabled. Because one implementation (OMMS) cannot represent every memory architecture (such as graph-based or active tool-driven memory), our claims are scoped explicitly to passive digest-then-retrieve versus passive raw-transcript retrieval under identical retrieval components and token budgets. We include a strong-writer ablation (`D-StrongWriter`) and OMMS's shipped default (`D-Default`) so readers can separate architectural effects from capture-model and reranker choices.

---

## 3. Background and Related Work

All peer-reviewed DOIs below were verified via CrossRef and all preprints via arXiv and Scopus on 2026-12-01/02. Unreviewed preprints are explicitly labelled as such and will be re-checked for publication status before manuscript submission.

### 3.1 Peer-reviewed software engineering and agent-memory literature

- **SWE-bench** (Jimenez et al., ICLR 2024; MIT licence): repository-level GitHub issue resolution benchmark with Docker-based unit-test grading. SWE-bench Verified (500 human-validated instances) addresses underspecified descriptions and brittle test patches present in the full split.
- **ACM SIGSOFT Empirical Standards and Benchmarking** (Hasselbring, EASE 2021, `DOI: 10.1145/3463274.3463361`): defines community standards for fair benchmarking, specifically requiring that competing configurations compete on their merits without artificial limitations, with documented workloads, sufficient repetitions, and replication packages.
- **Structurally Aligned Subtask-Level Memory for Software Engineering Agents** (Shen et al., ICML 2026 / `arXiv:2602.21611`): decomposes repair trajectories into functional stages (analyse, edit, verify) to reduce instance-level granularity mismatch, improving SWE-bench Verified Pass@1 by **+4.7 percentage points** across four backbones. Evaluates against vanilla and instance-level memory baselines, with no raw-transcript retrieval arm and no cache-aware cost accounting.
- **Exp-SWE-Agent: A Memory-Enhanced Coding Agent for Sequential Issue Resolution** (Li et al., FSE Companion 2026, pp. 1442–1446, `DOI: 10.1145/3803437.3807663`): 5-page companion paper testing digest-then-retrieve against no-memory on an 8×25 sequential SWE-Bench Pro subset across 5 runs (42.7% vs 47.5%, **+4.8 pp**). Includes no raw-transcript retrieval arm and no cache-aware cost analysis.
- **TwinMem-Agent: Episodic and Semantic Memory for Repository-Level Program Repair** (Wu et al., FSE Companion 2026, pp. 1447–1451, `DOI: 10.1145/3803437.3807664`): combines episodic and semantic memory stores for repository-level repair. Includes no raw-transcript control or cache-aware cost model.
- **Stop the Retrieval Thrash: Brain-Guided Episodic Memory for Repository-Scale Coding Agents** (Zhang, Fang & Leach, FSE Companion 2026, pp. 1793–1794, `DOI: 10.1145/3803437.3806703`): short companion paper addressing repetitive retrieval behaviour in repository-scale coding agents.

### 3.2 Unreviewed 2025–2026 preprints (closest methodological neighbours)

- **TokenEconomizer: Experience-Driven Black-Box Cost Control for Coding Agents** (Li et al., `arXiv:2610.22732`, 15 Oct 2026): establishes sequential chronological SWE-Bench evaluation and cache-aware cost accounting across Claude Code, Codex, and Copilot CLI (cutting cost 18.4% to 30.9% via tool pruning, micro-skills, and loop guards; tested Sonnet 5 at high effort). Leaves Pi untested under this protocol and studies inference-time cost controllers rather than persistent digest-vs-raw project memory.
- **Is Complex Agentic Memory Always Needed? Naive RAG Is Stronger Than We Thought (Raw-RAG)** (Bao et al., `arXiv:2610.30755`, 22 Oct 2026): shows that dense retrieval plus cross-encoder reranking over 256-token raw chat windows (32-token overlap, 128 candidates reranked to 15) outperforms dedicated agentic memory systems in 6 of 7 conversational QA settings (MemMachine leads in 1). Atomic-fact extraction reduces accuracy by 19.62 points and summarisation by 5.81 points; removing the reranker costs 3.92 points. Offline chat only; no coding agents or cache-aware cost.
- **Memory Tax: Dissecting the Net Value of Agent Memory** (He et al., `arXiv:2610.34073`, 25 Oct 2026): benchmarks 11 memory systems against Naive RAG and defines _memory benefit_ versus _memory tax_. On BigCodeBench Hard, Naive RAG (21.6 Pass@1) beats No Memory (16.9) and every distilled memory system (11.5 to 20.3). Single-shot code generation only; no multi-turn agent loop, no repository context, no cache-aware cost.
- **MemoryTax: The Bitter Lesson of Agent Memory** (Peng, `arXiv:2610.29823`, 21 Oct 2026; distinct from He et al., `2610.34073`): compares Mem0, Zep, BM25, and full context across **Pi, Codex, and Claude Code** with build and rollout cost on one LoCoMo conversation (1 run per cell). Identifies the **writer-model ceiling** (a weaker memory writer caps what a stronger reader can recover), motivating our `D-StrongWriter` ablation.
- **LEDGER: Auditable Agent Memory Under Change** (Islam, Shuvo, Waseem & Abrahamsson, `arXiv:2611.20927`, 16 Nov 2026): compares structured auditable memory (`LEDGER+EP`) against no memory, full replay, raw-transcript retrieval, and Mem0 on LongMemEval and a synthetic multi-session coding QA workload (authors flag the synthetic workload as the primary limitation).
- **BECOS: Consolidating Session Evidence for Coding Teams** (Jha & Cheema, `arXiv:2611.40983`, 30 Nov 2026): consolidates past coding sessions into sourced claims and evaluates team questions and 10 sequential coding tasks, reporting substantial token and cost savings.
- **No Reset: Evaluating and Training Persistent Agents on Task Sequences** (Froger et al., `arXiv:2611.41417`, 30 Nov 2026): runs persistent sessions of up to 40 sequential SWE-Bench Pro tasks, finding up to 60% fewer output tokens alongside unchecked-assumption propagation (some models lose 5.9 pp). Directly motivates our Layer 2b failed-task memory poisoning metric.
- **Everything Is a Commit: git-harness** (Sang, `arXiv:2611.40368`, 30 Nov 2026): evaluates Pi against a Git-native harness on Terminal-Bench v2.1 (89 tasks) and examines KV-cache invalidation.
- **Earlier sequential SWE-agent memory preprints:** _SWE-Bench-CL_ (Joshi et al., `arXiv:2507.00014`), _SWE-Exp_ (Chen et al., `arXiv:2507.23361`), _Why Git Is the Memory Solution for the ADLC_ (Guo, `arXiv:2607.14390`), and _Evo-Harness_ (Wei et al., `arXiv:2608.15071`) propose continual-learning protocols or experience compilation without raw-transcript retrieval controls or cache-aware cost accounting.

### 3.3 Positioning matrix

| Study                               | Status                    | Interactive repo agent | Execution grader (SWE-Bench) | Digest vs Raw-RAG           | Cache-aware + capture cost              | Poisoning / writer ceiling            |
| ----------------------------------- | ------------------------- | ---------------------- | ---------------------------- | --------------------------- | --------------------------------------- | ------------------------------------- |
| Exp-SWE-Agent (`3807663`)           | Peer-reviewed (FSE-C '26) | Yes                    | Yes                          | No                          | No                                      | No                                    |
| Subtask-Level Memory (`2602.21611`) | Peer-reviewed (ICML '26)  | Yes                    | Yes                          | No                          | No                                      | No                                    |
| Raw-RAG (`2610.30755`)              | Preprint                  | No (chat QA)           | No                           | Yes                         | Ingestion tokens only                   | No                                    |
| Memory Tax (He, `2610.34073`)       | Preprint                  | No (single-shot)       | Unit tests (BCB)             | Yes                         | No                                      | No                                    |
| MemoryTax (Peng, `2610.29823`)      | Preprint                  | Yes (LoCoMo QA)        | No                           | BM25 vs Mem0/Zep            | Rollout + build                         | Writer ceiling                        |
| LEDGER (`2611.20927`)               | Preprint                  | Synthetic QA           | No                           | Yes                         | Context size                            | No                                    |
| TokenEconomizer (`2610.22732`)      | Preprint                  | Yes                    | Yes                          | No (cost controller)        | Yes                                     | No                                    |
| **Paper A (this study)**            | **Pre-registered**        | **Yes (CC + Pi)**      | **Yes (SWE-Bench)**          | **Yes (`D` vs `R` vs `N`)** | **Yes (5m/1h cache + capture + local)** | **Yes (Layer 2b + `D-StrongWriter`)** |

---

## 4. Research Questions, Hypotheses, and Power Analysis

### 4.1 Research questions

- **RQ1 (Task effectiveness):** On sequential repository-level SWE-Bench issues, does passive project memory (`D`) improve Pass@1 over no memory (`N`), and how does it compare with raw-transcript retrieval (`R`) under matched retrieval components and token caps?
- **RQ2 (Controlled repository recall):** When git history is stripped, does passive project memory (`D`) improve accuracy on standardised ground-truth repository recall probes compared with `N` and `R`?
- **RQ3 (Full cache-aware cost and overhead):** What is the net effect of `D` and `R` on full cache-aware API cost (including capture calls and 5m/1h cache tiers), raw token volume, wall-clock latency, and local inference time?
- **RQ4 (Mechanisms and cross-harness replication):** (a) How much of the `D` vs `R` vs `N` behaviour is explained by context coverage/utilisation, equal-token density (`R-Match`), OMMS's reranker-free default (`D-Default`), capture-model capacity (`D-StrongWriter`), and failed-task memory poisoning (Layer 2b)? (b) Do the primary direction and magnitude of effects replicate on an open-source harness (**Pi**) running the exact same agent model (`claude-sonnet-5-5`)?

### 4.2 Pre-registered hypotheses and statistical roles

To keep primary statistical power high and model comparisons unconfounded, the study is structured into a **primary confirmatory study on Claude Code** (100 treated tasks × 4 repeats) and a **nested cross-harness replication slice on Pi** (36 shared treated tasks × 3 repeats), both standardised on **`claude-sonnet-5-5` (medium effort)**.

| ID     | Harness & sample                                     | Contrast                                 | Outcome                                                  | Statistical role                             |
| ------ | ---------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------- | -------------------------------------------- |
| **H1** | Claude Code (100 treated tasks × 4)                  | `D` vs `N`                               | Pass@1 (two-sided)                                       | Primary confirmatory (1 of 4)                |
| **H2** | Claude Code (100 treated tasks × 4)                  | `D` vs `R`                               | Pass@1 (two-sided)                                       | Primary confirmatory (2 of 4)                |
| **H3** | Claude Code (25 fixed probes × 4)                    | `D` vs `N`                               | Probe accuracy (two-sided)                               | Primary confirmatory (3 of 4)                |
| **H4** | Claude Code (25 fixed probes × 4)                    | `D` vs `R`                               | Probe accuracy (two-sided)                               | Primary confirmatory (4 of 4)                |
| **R1** | Pi nested slice (36 shared tasks × 3; 15 probes × 3) | `D` vs `N`, `D` vs `R`                   | Pass@1, probe accuracy, cost + harness × arm interaction | Secondary cross-harness replication (95% CI) |
| **E1** | Claude Code + Pi                                     | `D` vs `N`, `R` vs `N`, `D` vs `R`       | Paired log-ratio of full cache-aware API cost            | Pre-specified estimate + 95% CI              |
| **E2** | Claude Code + Pi                                     | `D` vs `N`, `R` vs `N`, `D` vs `R`       | Wall-clock latency and local inference overhead          | Pre-specified estimate + 95% CI              |
| **E3** | Claude Code + Pi                                     | `D` vs `N`, `R` vs `N`, `D` vs `R`       | Turns and cache-aware cost on recall probes              | Pre-specified estimate + 95% CI              |
| **E4** | Claude Code (mechanistic arms)                       | `R-Match`, `D-Default`, `D-StrongWriter` | Pass@1, probe accuracy, cost, poisoning                  | Secondary mechanistic estimates + 95% CI     |

**Multiplicity control.** Apply the **Holm-Bonferroni step-down procedure** (Aickin & Gensler, 1996) across the **4 explicitly enumerated primary confirmatory tests** (`H1`–`H4`, family-wise $\alpha = 0.05$; strictest threshold $\alpha/4 = 0.0125$). All secondary, replication, cost, and mechanistic comparisons (`R` vs `N` Pass@1, `R1`, `E1`–`E4`, per-repository breakdowns, Layer 2b poisoning) are reported as point estimates with 95% confidence intervals and clearly labelled secondary or exploratory.

**Conflicting outcomes rule.** Do not collapse Pass@1 and cost into a single weighted score or declare an overall winner when outcomes point in opposite directions. Report Pass@1 and full cost jointly on a Pareto frontier so practitioners can inspect the exact trade-off.

### 4.3 Power analysis and frozen pilot decision rule

On the primary Claude Code confirmatory study ($N = 100$ treated tasks × 4 repeats = 800 binary outcomes per pairwise contrast), assuming 50% to 60% of tasks are deterministic across arms and 40% to 50% are swing tasks, the standard deviation of paired task-mean differences is $\text{SD}(d_i) \approx 0.16\text{–}0.20$, yielding $\text{SE}(\bar{d}) \approx 0.016\text{–}0.020$. At Holm's strictest step ($\alpha/4 = 0.0125$, two-sided $z = 2.498$) and 80% power ($z = 0.842$), the Pass@1 minimum detectable effect (MDE) is **5.3 to 6.7 percentage points**, closely bracketing the two peer-reviewed SWE-Bench memory effect sizes (+4.8 pp in Exp-SWE-Agent; +4.7 pp in Shen et al., ICML 2026). Cost changes of ~8% to 10% are well powered due to tighter within-task log-cost variance.

On the nested Pi replication slice ($N = 36$ treated tasks × 3 repeats = 216 binary outcomes per contrast), Pass@1 MDE is wider (~11 to 14 pp); accordingly, Pi is pre-registered as a **directional and effect-size replication check (`R1`)** rather than a standalone significance gate, while still providing well-powered cross-harness cost and probe-efficiency comparisons.

**Pilot power gate (applied after Pilot Check 9, frozen before Stage 2).** Using empirical pilot $\text{SD}(d_i)$ and within-sequence intraclass correlation (ICC), run 1,000 parametric simulations of the primary GLMM (Section 8.2) to compute the exact cluster-adjusted Pass@1 MDE on Claude Code:

- If simulated Pass@1 MDE $\le 6.5$ pp, retain `H1` and `H2` alongside `H3` and `H4` as headline tests.
- If simulated Pass@1 MDE $> 6.5$ pp, either increase Claude Code primary repeats from 4 to 5 (using Claude Ultra capacity at zero extra cash cost, trimming `D-Default` to 3 repos to conserve wall-clock time) OR freeze the Stage 1 Registered Report framing so that controlled recall (`H3`, `H4`) and full cache-aware cost (`E1`, `E2`) lead the abstract while Pass@1 (`H1`, `H2`) is framed as bounded interval evidence.
- In all outcomes, a 95% confidence interval spanning zero is reported as **"no detectable effect at this precision"**, never as proof of equivalence.

---

## 5. Experimental Design and Methodology

### 5.1 Repositories, licences, and task selection

We draw tasks from **SWE-bench** (Jimenez et al., ICLR 2024; MIT licence, verified at `github.com/SWE-bench/SWE-bench`), taking 5 of TokenEconomizer's 6 repositories (`xarray` is dropped because only 9 of its 39 tasks are SWE-bench Verified).

| Repository       | Licence (checked 2026-11-04)                              | TokenEconomizer pool             | Claude Code window (seed + treated)  | Pi nested replication slice        |
| ---------------- | --------------------------------------------------------- | -------------------------------- | ------------------------------------ | ---------------------------------- |
| **Django**       | BSD-3-Clause                                              | 40 Verified (earliest 40 of 231) | 21 tasks (1 + 20)                    | First 13 tasks (1 + 12)            |
| **scikit-learn** | BSD-3-Clause                                              | 60 (31 Verified, 29 full split)  | 21 tasks (1 + 20)                    | First 13 tasks (1 + 12)            |
| **Sphinx**       | BSD-2-Clause                                              | 44 Verified                      | 21 tasks (1 + 20)                    | First 13 tasks (1 + 12)            |
| **SymPy**        | BSD-3-Clause style (verify bundled parts before `NOTICE`) | 60 (41 Verified, 19 full split)  | 21 tasks (1 + 20)                    | Excluded from Pi slice             |
| **Matplotlib**   | Matplotlib licence (PSF-based, permissive)                | 34 Verified                      | 21 tasks (1 + 20)                    | Excluded from Pi slice             |
| **Total**        | All permissive                                            | 238 tasks                        | **105 tasks (5 seed + 100 treated)** | **39 tasks (3 seed + 36 treated)** |

**Deterministic window rule (frozen before Stage 1):**

1. Obtain TokenEconomizer's exact instance lists per repository (if unpublished, reconstruct via its documented filter on `princeton-nlp/SWE-bench` and `princeton-nlp/SWE-bench_Verified` and document the reconstruction).
2. Sort tasks within each repository by SWE-Bench **`created_at` UTC timestamp** ascending, tie-breaking by `instance_id` ascending (log `git show -s --format=%ct <base_commit>` alongside to audit release-branch ordering).
3. Select the contiguous 21-task window with the **shortest calendar span** (`created_at[20] - created_at[0]`), tie-breaking by earliest start timestamp.
4. **Task 0 (seed task) exclusion:** Task 0 starts with an empty memory store in every arm. It is excluded from `H1`–`H4`, `R1`, and `E1`–`E4`, and analysed separately as a pre-treatment balance check.
5. **Nested Pi subset:** Pi runs the exact first 13 tasks (`Task 0` through `Task 12`) of Django, scikit-learn, and Sphinx, giving 36 treated tasks that overlap 1-to-1 with Claude Code for exact paired cross-harness analysis.
6. **Favourable-conditions framing & split reporting:** Tight temporal windows represent a favourable-conditions stress test for memory carryover (high file and module overlap). Because scikit-learn and SymPy mix Verified and full-split tasks to prevent frontier-model pass-rate ceilings, all Pass@1 tables will report Verified and full-split subgroups separately in supplementary results.
7. **Pilot split:** 9 consecutive Django tasks (1 seed + 8 treated) strictly outside Django's main 21-task window; Pi pilot uses the first 5 of those 9 (1 seed + 4 treated). Freeze the complete manifest (task IDs, date spans, SHA-256 checksum) prior to Stage 1.

### 5.2 Experimental arms and retrieval parity

| Arm                  | Harnesses                                   | Tasks/repo        | Repeats         | Memory ingestion                                       | Retrieval pipeline                                                            | Token cap                       | Role                                            |
| -------------------- | ------------------------------------------- | ----------------- | --------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------- |
| **`N`**              | Claude Code (5 repos) + Pi (3 repos)        | 21 (CC) / 13 (Pi) | 4 (CC) / 3 (Pi) | None                                                   | None                                                                          | 0                               | No-memory control                               |
| **`D`**              | Claude Code (5 repos) + Pi (3 repos)        | 21 (CC) / 13 (Pi) | 4 (CC) / 3 (Pi) | OMMS (`deepseek-flash`, reasoning off)                 | Pure dense (`keywordBoost: 0`) + `Qwen3-Reranker-4B` (128→15) + cutoff $\tau$ | 2,000                           | Primary digest-then-retrieve                    |
| **`R`**              | Claude Code (5 repos) + Pi (3 repos)        | 21 (CC) / 13 (Pi) | 4 (CC) / 3 (Pi) | Raw transcripts (256-token chunks, 32 overlap; no LLM) | Pure dense + `Qwen3-Reranker-4B` (128→15) + same cutoff $\tau$                | 2,000                           | Primary Raw-RAG baseline                        |
| **`R-Match`**        | Claude Code (5 repos)                       | 21                | 3               | Same as `R`                                            | Same as `R`                                                                   | Pilot-frozen $B_{\text{pilot}}$ | Equal-realised-token density control            |
| **`D-Default`**      | Claude Code (5 repos)                       | 21                | 3               | Same as `D`                                            | OMMS shipped default (dense + FTS5 BM25 `keywordBoost: 0.1`, no reranker)     | 2,000                           | Real-world OMMS default (no 4B reranker)        |
| **`D-StrongWriter`** | Claude Code (2 repos: Django, scikit-learn) | 21                | 3               | OMMS (`claude-sonnet-5-5`, medium effort)              | Same as `D`                                                                   | 2,000                           | Tests writer-model ceiling (Peng, `2610.29823`) |

**Four strict parity rules fixing known OMMS code confounds (verified 2026-12-01):**

1. **No test-set budget tuning:** Primary arms `D` and `R` share the exact same `retrievalMaxTokens = 2000` ceiling so `R` competes on its merits without artificial single-chunk truncation. The equal-token-density question is isolated cleanly in `R-Match` using a **pilot-frozen** scalar $B_{\text{pilot}}$ (D's mean realised injected tokens per recall across the 8 Django pilot treated tasks).
2. **Eliminate hidden FTS5 boost in primary `D`:** OMMS defaults `keywordBoost` to `0.1` (`src/utils/keyword-boost.ts:6`), applying SQLite FTS5 BM25 (`memories_fts`) even when reranking (`src/services/client.ts:163`). Primary `D` and `D-StrongWriter` set `keywordBoost: 0` so `D` vs `R` isolates digesting alone; `D-Default` measures OMMS's shipped default (`keywordBoost: 0.1`, reranker off).
3. **Matched post-rerank abstinence ($\tau$):** In OMMS's current code (`src/services/retrieval-rerank.ts:59-80`), `rerankedSearch` queries with `similarityThreshold = 0` and skips post-rerank filtering for project recall, causing 100% injection regardless of relevance. Section 11 (item 7) adds an explicit `rerankerMinScore` threshold $\tau$ calibrated once on the pilot and applied identically to cross-encoder scores in both `D` and `R`.
4. **Matched candidate pool (128→15):** OMMS currently hardcodes `RERANKER_POOL_SIZE = 50` (`src/services/request-timeouts.ts:28`) and `maxMemories = 10`. Section 11 (item 6) makes pool size configurable so both `D` and `R` retrieve 128 dense candidates and rerank to top 15 (matching _Raw-RAG_). If Pilot Check 13 shows 128-candidate latency is prohibitive under parallel load, both `D` and `R` freeze identically at 50→10 and document the deviation.

**Why hybrid BM25+dense RRF runs offline first.** OMMS already implements FTS5 BM25 and RRF (`src/services/turso/keyword-search.ts`, `keywordMode: "rrf"`, $k=60$). Rather than spending 960 live agent runs upfront on hybrid arms outside `H1`–`H4`, we benchmark BM25+dense RRF ($k=60$) plus reranking **offline** on all captured memories and transcripts (Layer 1, zero API spend) and promote to live agent runs only if offline Recall@15 improves by $\ge 5$ points.

### 5.3 Standardised ground-truth recall probes (H3 and H4)

To guarantee identical questions across arms and prevent scoring against wrong earlier patches, we pre-define **5 ground-truth probes per repository** (25 total on Claude Code; 15 on the 3 shared Pi repos) before Stage 2. After Task 20 (or Task 12 on Pi), following one cache-expiry gap, each sequence runs all 5 probes in a clean snapshot of the final task workspace with git history stripped:

1. **Early file-location probe (Tasks 1–6):** _"An earlier issue in this repository addressed: `<canonical title + 1-sentence symptom>`. Which source file(s) implement the affected logic?"_ Binary exact match against the canonical gold-patch file path(s).
2. **Late file-location probe (Tasks 7–12 on Pi / 11–19 on CC):** Same template, testing recency versus longer-range retention. (Note: for the 3 shared Pi repos, Probe 2 targets a task inside Tasks 7–11 so the exact same 5 probes run identically on both Pi and Claude Code!)
3. **Test-command probe A (module 1):** _"What exact command runs the unit tests for `<module_1>` in this environment?"_ Binary execution check inside the task container (exit code 0, $\ge 1$ target test collected).
4. **Test-command probe B (module 2):** Same execution check on a second module exercised earlier in the window.
5. **Root-cause / API-constraint probe:** _"What internal API constraint or error condition caused `<concrete symptom from earlier fixed task>`?"_ Binary deterministic checklist rubric (exact file/symbol/condition key frozen in the pre-registration manifest).

Because the workspace holds no git commits, arm `N` must search files with `grep`/`read` tools to answer, establishing the code-search floor for both accuracy (`H3`, `H4`) and turns/tokens saved (`E3`).

### 5.4 Model standardisation and honest billing architecture

Both harnesses are strictly standardised on **`claude-sonnet-5-5` at `medium` effort** (pinned model identifier, never an alias), eliminating model-tier confounds between harnesses:

- **Claude Code (`2.1.333`):** Executed via the researcher's **Claude Ultra subscription** (`CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY` unset).
- **Pi (`1.5.0`):** Executed via the **Anthropic Messages API** (`ANTHROPIC_API_KEY`) within a fixed **$200 USD** cash API budget.
- **Capture model:** `deepseek-flash` (resolves to `DeepSeek-V4.1-Flash-1017`, non-thinking mode via `memoryExtraParams`) via the DeepSeek API in `D` and `D-Default`; `claude-sonnet-5-5` via the Anthropic API in `D-StrongWriter`.
- **Transparent reporting & uniform pricing:** The manuscript states both authentication paths explicitly. All dollar cost comparisons across both harnesses are computed identically from the logged per-turn token counts on the published Anthropic and DeepSeek API rate cards (Section 8.3), ensuring strict comparability independent of billing plan.

---

## 6. Execution Environment, Isolation, and Reproducibility Protocol

### 6.1 Pinned settings matrix

| Parameter            | Fixed setting                                                                                                                                                                    | Notes                                                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Harnesses            | Claude Code `2.1.333`, Pi `1.5.0` (auto-update disabled)                                                                                                                         | Verified locally on 2026-12-01                                                           |
| Agent model & effort | `claude-sonnet-5-5`, `medium` effort                                                                                                                                             | Identical across both harnesses                                                          |
| Embedding model      | Pinned local llama.cpp / Xenova embedder                                                                                                                                         | Identical in `D` and `R`; SHA-256 logged                                                 |
| Reranker             | `Qwen3-Reranker-4B` on one shared local server                                                                                                                                   | `rerankerTimeoutMs` > 3× pilot p99; all fallbacks logged                                 |
| OMMS isolation pins  | `injectProfile: false`, `skillLearning: false`, `openingContext: false`, `autoBackfill: false`, `OMMS_DISABLE_AUTO_BACKFILL=1`, `OMMS_DISABLE_UPDATE_CHECK=1`                    | Disables opening-context double search (`src/core/opening-context.ts`) and profile calls |
| Memory tool          | Disabled (`--disallowedTools "mcp__omms__memory"` on CC; `--exclude-tools memory` on Pi)                                                                                         | Enforces passive prompt-time injection only                                              |
| Compaction & savers  | Disabled (`compaction.enabled: false` on Pi; autocompact off in CC study settings; `--no-mcp` on Pi; `--strict-mcp-config` on CC; scratch `HOME` excludes Headroom/context-mode) | Record any unexpected compaction; drop none                                              |
| Execution limits     | Identical wall-clock timer (external `SIGINT`) and per-task budget cap across arms                                                                                               | `--max-turns` does not exist in Claude Code `2.1.333`                                    |

### 6.2 Verified headless CLI commands (checked against official docs and `--help`, 2026-12-02)

**Claude Code (`2.1.333`, Claude Ultra subscription, clean scratch-folder isolation):**

Official Claude Code documentation (`code.claude.com/docs/en/headless`, `code.claude.com/docs/en/cli-reference`) specifies that `--bare` disables claude.ai OAuth/subscription login and requires `ANTHROPIC_API_KEY`. Therefore, subscription runs **omit `--bare`** and achieve equivalent full isolation through `--setting-sources ""` (disables user/project/local settings, `CLAUDE.md`, `.claude/` skills and hooks), `--strict-mcp-config` (blocks all external MCP servers), `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, and an empty scratch `HOME` / `CLAUDE_CONFIG_DIR`:

```bash
cd "$RUN/work" && \
env -u ANTHROPIC_API_KEY \
HOME="$RUN/home" \
CLAUDE_CONFIG_DIR="$RUN/claude-config" \
CLAUDE_CODE_OAUTH_TOKEN="$STUDY_CLAUDE_OAUTH_TOKEN" \
CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
DISABLE_AUTOUPDATER=1 \
claude -p "$TASK_PROMPT" \
  --setting-sources "" \
  --strict-mcp-config \
  --settings "$RUN/claude-study-settings.json" \
  --plugin-dir "$OMMS_CHECKOUT" \
  --model "claude-sonnet-5-5" --effort medium \
  --output-format json --max-budget-usd "$BUDGET_USD" \
  --permission-mode dontAsk \
  --tools "Read,Edit,Write,Glob,Grep,Bash" \
  --disallowedTools "mcp__omms__memory" \
  --allowedTools "Read,Edit,Write,Glob,Grep,Bash"
```

_(Note: If an API key is used in place of subscription login during any future replication, `--bare` can be added directly. Do not pass `--no-session-persistence` or `--fallback-model`, because OMMS capture and token extraction read the session `.jsonl` transcript.)_

**Pi (`1.5.0`, Anthropic API):**

```bash
cd "$RUN/work" && \
HOME="$RUN/home" \
PI_CODING_AGENT_DIR="$RUN/pi-agent" \
PI_CODING_AGENT_SESSION_DIR="$RUN/pi-sessions" \
PI_SKIP_VERSION_CHECK=1 PI_TELEMETRY=0 \
ANTHROPIC_API_KEY="$STUDY_ANTHROPIC_API_KEY" \
pi -p --mode json --model "anthropic/claude-sonnet-5-5" --thinking medium \
   --no-extensions -e "$OMMS_CHECKOUT" --no-mcp \
   --no-skills --no-prompt-templates --no-context-files \
   --tools read,bash,edit,write --exclude-tools memory "$TASK_PROMPT"
```

Set `cacheWarming: "off"` and `compaction.enabled: false` inside `$RUN/pi-agent/settings.json`. Arm `N` runs the identical commands without `--plugin-dir "$OMMS_CHECKOUT"` (Claude Code) or `-e "$OMMS_CHECKOUT"` (Pi).

### 6.3 Mandatory Docker egress-proxy isolation and raw-turn harness

1. **Container-level network firewall (mandatory for Stage 2):** Every task executes inside its official x86 SWE-Bench Docker image with `$RUN/home` and `$RUN/work` mounted and outbound networking restricted through a local allowlist egress proxy permitting **only** `api.anthropic.com` (plus claude.ai OAuth endpoint for Ultra runs), `api.deepseek.com`, and host loopback ports for OMMS and `Qwen3-Reranker-4B`. All traffic to GitHub, PyPI, and external web hosts is blocked at the network layer.
2. **Stripped workspace history:** Before each task, `$RUN/work` is rebuilt from `base_commit` as a fresh single-commit git repository with no remotes, keeping the exact directory path constant so `src/services/tags.ts` preserves one project identity across all tasks in a sequence.
3. **Raw-transcript harness (`R` and `R-Match`):** Implemented inside `experiments/29-paper-a-project-memory/` (keeping OMMS's product boundary intact so project memory never reads `skills.db`). After each task, the indexer parses the transcript into 256-token chunks (32-token overlap, tool output included) and embeds locally with OMMS's pinned embedder. A thin harness injector hooks `UserPromptSubmit` (Claude Code) and `before_agent_start` (Pi), fetches 128 dense candidates, reranks via the same `Qwen3-Reranker-4B` server to top 15, applies the same score cutoff $\tau$, packs to the arm's token cap (2,000 or $B_{\text{pilot}}$), and writes identical usage rows.

### 6.4 Sequence lifecycle and symmetric rate-limit pacing

1. Initialise empty scratch `HOME`, dedicated `webServerPort` (never `4747`), and empty memory/raw index.
2. For `task_idx = 0..20` (or `0..12` on Pi):
   1. Rebuild `$RUN/work` at `base_commit` (single commit, no remote).
   2. Execute the harness headless inside the egress-isolated task container.
   3. Save patch, JSON usage output, and transcript copy.
   4. Await indexing completion (Claude Code: HTTP capture-idle endpoint, Section 11 item 5; Pi: `agent_settled` event + `omms.log` verification; `R`/`R-Match`: local chunk indexer).
   5. Wait the fixed cache-expiry gap (Section 10.2) in **all** arms including `N`.
   6. Export text-free usage metrics.
3. After one cache-expiry gap following the final task, execute the 5 standardised ground-truth recall probes.
4. Grade all patches offline in clean official SWE-Bench containers and execute probe test commands.
5. Join each recalled memory/chunk to its source task's final pass/fail verdict (Layer 2b). Stop the OMMS server and archive outputs.
6. **Symmetric Claude Ultra rate-limit handling:** Interleave sequences across arms (`N`, `D`, `R` round-robin) rather than running one arm to completion first. Whenever a rolling subscription quota limit is reached, pause cleanly until quota resets, log exact pause durations per sequence, and resume the interrupted task cleanly; never drop or truncate runs due to subscription throttling.

---

## 7. Results Presentation Plan

To ensure complete transparency before data collection, every planned table and figure is specified below. All tables report both point estimates and 95% confidence intervals; no p-value is reported without its effect size and interval.

### 7.1 Planned tables

**Table 1. Primary confirmatory results on Claude Code (`claude-sonnet-5-5`, 100 treated tasks × 4 repeats; 25 fixed probes × 4 repeats).**

| Arm               | Task 0 Balance Pass@1 (%) | Treated Pass@1 (%) | $\Delta$ vs `N` (pp, 95% CI, $p_{\text{Holm}}$) | $\Delta$ vs `R` (pp, 95% CI, $p_{\text{Holm}}$) | Probe Accuracy (%) | Probe $\Delta$ vs `N` / `R` (pp, $p_{\text{Holm}}$) | Mean API Cost / Task (USD) | Cost Ratio vs `N` (95% CI) | Median Latency Overhead (s) |
| ----------------- | ------------------------- | ------------------ | ----------------------------------------------- | ----------------------------------------------- | ------------------ | --------------------------------------------------- | -------------------------- | -------------------------- | --------------------------- |
| `N` (No memory)   | TBD                       | TBD                | ref                                             | -                                               | TBD                | ref                                                 | TBD                        | 1.00                       | 0.0                         |
| `D` (OMMS Digest) | TBD                       | TBD                | **H1**                                          | **H2**                                          | TBD                | **H3 / H4**                                         | TBD                        | **E1**                     | **E2**                      |
| `R` (Raw-RAG, 2k) | TBD                       | TBD                | secondary                                       | ref                                             | TBD                | secondary                                           | TBD                        | **E1**                     | **E2**                      |

**Table 2. Cross-harness replication on the 36 shared treated tasks (Claude Code vs Pi, both `claude-sonnet-5-5`, Django + scikit-learn + Sphinx).**

| Harness     | Arm             | Shared-36 Pass@1 (%) | $\Delta$ vs `N` (pp, 95% CI) | Shared-15 Probe Acc. (%) | Probe Turns (median) | Mean API Cost / Task (USD) | Cost Ratio vs `N` (95% CI) | Harness × Arm Interaction $p$ |
| ----------- | --------------- | -------------------- | ---------------------------- | ------------------------ | -------------------- | -------------------------- | -------------------------- | ----------------------------- |
| Claude Code | `N` / `D` / `R` | TBD                  | TBD                          | TBD                      | TBD                  | TBD                        | TBD                        | ref                           |
| Pi          | `N` / `D` / `R` | TBD                  | **R1**                       | **R1**                   | **E3**               | TBD                        | **R1 / E1**                | **R1**                        |

**Table 3. Full token breakdown by billing tier and local compute overhead (mean per treated task).**

| Harness & Arm      | Uncached Input (tok) | 5m Cache Write (tok) | 1h Cache Write (tok) | Cache Read (tok) | Output (tok) | Capture Input/Output (tok) | Agent USD | Capture USD | Total USD | Local Embed + Rerank (s) |
| ------------------ | -------------------- | -------------------- | -------------------- | ---------------- | ------------ | -------------------------- | --------- | ----------- | --------- | ------------------------ |
| CC `N` / `D` / `R` | TBD                  | TBD                  | TBD                  | TBD              | TBD          | TBD                        | TBD       | TBD         | TBD       | TBD                      |
| Pi `N` / `D` / `R` | TBD                  | TBD                  | TBD                  | TBD              | TBD          | TBD                        | TBD       | TBD         | TBD       | TBD                      |

**Table 4. Mechanistic ablations and Layer 2 diagnostic breakdown (Claude Code, 5 repositories unless noted).**

| Arm / Mechanism                   | Repos | Injection Rate (%) | Mean Injected Tokens | Gold-File Coverage (%) | Coverage / 1k Tok | File Utilisation vs Shuffled | Failed-Task Memory Share (%) | Pass@1 (0 Failed Mems vs ≥1 Failed Mem) | Overall Pass@1 (%) | Total Cost / Task (USD) |
| --------------------------------- | ----- | ------------------ | -------------------- | ---------------------- | ----------------- | ---------------------------- | ---------------------------- | --------------------------------------- | ------------------ | ----------------------- |
| `D` (Primary)                     | 5     | TBD                | TBD                  | TBD                    | TBD               | TBD                          | TBD                          | TBD                                     | TBD                | TBD                     |
| `R` (Primary, 2k)                 | 5     | TBD                | TBD                  | TBD                    | TBD               | TBD                          | TBD                          | TBD                                     | TBD                | TBD                     |
| `R-Match` ($B_{\text{pilot}}$)    | 5     | TBD                | TBD                  | TBD                    | TBD               | TBD                          | TBD                          | TBD                                     | TBD                | TBD                     |
| `D-Default` (BM25, no rerank)     | 5     | TBD                | TBD                  | TBD                    | TBD               | TBD                          | TBD                          | TBD                                     | TBD                | TBD                     |
| `D-StrongWriter` (Sonnet capture) | 2     | TBD                | TBD                  | TBD                    | TBD               | TBD                          | TBD                          | TBD                                     | TBD                | TBD                     |

**Table 5 (Supplementary). Per-repository, leave-one-repository-out, Verified vs full-split subgroup, and offline Layer 1 hybrid RRF ($k=60$) sensitivity results.**

### 7.2 Planned figures

1. **Figure 1 (Cost-effectiveness Pareto frontier):** Scatter plot of Pass@1 (y-axis, with 95% CIs) versus full cache-aware API cost per task in USD (x-axis, with 95% CIs) for all arms on Claude Code (Panel A) and the 36-task cross-harness comparison of Claude Code vs Pi (Panel B).
2. **Figure 2 (Sequence-position trajectory plot):** Mean Pass@1 (top panel) and mean cumulative/per-task cache-aware cost (bottom panel) plotted against sequence position `Task 0` through `Task 20` for `N`, `D`, and `R`. Shows baseline equality at `Task 0` and whether divergence grows or plateaus as the memory store accumulates.
3. **Figure 3 (Four-layer diagnostic funnel & memory poisoning breakdown):** Paired bar/dot panels showing (a) Layer 1 offline Recall@15 (dense, dense+rerank, hybrid RRF+rerank), (b) Layer 2a gold-file coverage vs actual agent utilisation compared against shuffled-task baselines, and (c) Layer 2b Pass@1 stratified by whether injected memories came from earlier passing vs failing tasks.
4. **Figure 4 (Controlled recall probe performance):** Accuracy (left) and turns/cost required (right) across the 5 probe types (early file, late file, test command A/B, root cause) for `N`, `D`, and `R` on both harnesses.

---

## 8. Statistical Analysis Plan

All statistical scripts (`analysis.R` / `analysis.py`) will be frozen in the Stage 1 pre-registration repository prior to running Stage 2.

### 8.1 Data hygiene and Task 0 exclusion

- **Task 0 (seed task):** Excluded from all treatment models (`H1`–`H4`, `R1`, `E1`–`E4`); tested separately as a balance check to verify arms start level when memory is empty.
- **Infrastructure vs agent failures:** Clean agent failures (wrong patch, empty patch, budget or timeout limit reached cleanly) receive `pass = 0` and retain their full recorded cost. Infrastructure failures (HTTP 429/500/529 provider outages, proxy drops, Docker crashes, zero-token aborts) are retried up to 3 times with exponential backoff; persistent failures are logged as `infra_error` and excluded from `log(cost_arm / cost_ref)` rather than coerced to zero. Infrastructure retry and exclusion rates are reported per arm.

### 8.2 Primary confirmatory models (`H1`–`H4`)

Because tasks 1 through 20 inside a single sequence share an evolving memory store and repository codebase, observations within a sequence are **not independent**. Ordinary i.i.d. task-level bootstraps underestimate standard errors. We therefore model clustering explicitly using **generalised linear mixed-effects models (GLMM, logistic link)** fitted with `lme4` (Bates et al., 2015, `DOI: 10.18637/jss.v067.i01`):

1. **Task effectiveness (`H1`: `D` vs `N`; `H2`: `D` vs `R`) on Claude Code ($N = 800$ binary outcomes per contrast):**
   $$\text{logit}\,P(\text{pass}_{ijk} = 1) = \beta_0 + \beta_1\,\mathbb{I}(\text{arm}_{ik}) + \beta_2\,\text{pos}_j + u_{\text{repo/task}} + v_{\text{sequence}}$$
   where $u_{\text{repo/task}} \sim \mathcal{N}(0, \sigma_t^2)$ captures nested repository and task-level pairing, $v_{\text{sequence}} \sim \mathcal{N}(0, \sigma_s^2)$ captures within-sequence autocorrelation from the shared memory store, and $\text{pos}_j \in \{1,\dots,20\}$ adjusts for sequence-position trend. We compute the average marginal effect (risk difference in percentage points), Wald/parametric-bootstrap 95% CI, and two-sided p-value for $\beta_1$.
2. **Standardised recall probes (`H3`: `D` vs `N`; `H4`: `D` vs `R`) on Claude Code ($N = 200$ binary outcomes per contrast):**
   $$\text{logit}\,P(\text{correct}_{ijk} = 1) = \gamma_0 + \gamma_1\,\mathbb{I}(\text{arm}_{ik}) + u_{\text{repo/probe}} + v_{\text{sequence}}$$
3. **Multiplicity:** Apply Holm-Bonferroni step-down adjustment across the 4 p-values from `H1`–`H4` ($\alpha = 0.05$).
4. **Distribution-free robustness checks:**
   - **Sequence-clustered paired permutation test (10,000 permutations):** Permute arm labels strictly at the _sequence level within each repository_ to obtain an exact non-parametric p-value respecting full within-sequence dependence.
   - **Leave-one-repository-out sensitivity:** Refit `H1`–`H4` dropping each of the 5 repositories in turn to verify no single repository drives the conclusion.
   - **Subgroup check:** Report Verified vs full-split task Pass@1 separately.

### 8.3 Cross-harness replication (`R1`) and cost/mechanism models (`E1`–`E4`)

1. **Cross-harness replication (`R1`, Pi vs Claude Code on the 36 shared treated tasks):**
   - Fit the same GLMM on Pi alone to obtain Pi's point estimates and 95% CIs for `D` vs `N` and `D` vs `R`.
   - Fit a pooled interaction model across both harnesses on the 36 shared tasks (`pass ~ arm * harness + pos + (1 | repo/task) + (1 | sequence)`) to test whether the arm effect differs significantly by harness (report interaction term and 95% CI).
2. **Cache-aware API cost (`E1`, verified against official rate cards on 2026-12-02):**
   - Per Anthropic Pricing (`platform.claude.com/docs/en/about-claude/pricing`): `claude-sonnet-5-5` is priced at **$2.00/M** base input, **$2.50/M** 5-minute cache write (`1.25x`), **$4.00/M** 1-hour cache write (`2.0x`), **$0.10/M** cache read (`0.05x`), and **$10.00/M** output.
   - Per DeepSeek Pricing (`api-docs.deepseek.com/quick_start/pricing`): `deepseek-flash` (`DeepSeek-V4.1-Flash-1017`) is priced at fixed peak rates of **$0.30/M** cache-miss input, **$0.006/M** cache-hit input, and **$1.20/M** output (off-peak 50% rate reported as a sensitivity column so time-of-day scheduling never biases `D` vs `R`).
   - Total per-task API cost sums agent turns plus capture calls triggered by that task:
     $$\text{cost}_{\text{task}} = \sum_{\text{agent}} \left(u \cdot p_{\text{in}} + w_{5\text{m}} \cdot p_{w5} + w_{1\text{h}} \cdot p_{w1} + r \cdot p_{\text{cr}} + o \cdot p_{\text{out}}\right) + \sum_{\text{capture}} \left(u_c \cdot p_{c,\text{in}} + r_c \cdot p_{c,\text{cr}} + o_c \cdot p_{c,\text{out}}\right)$$
   - Estimate relative cost change via the geometric mean ratio $\exp\left(\overline{\log(\text{cost}_{\text{arm}} / \text{cost}_{\text{ref}})}\right)$ paired by task, with **sequence-clustered bootstrap** (10,000 draws), alongside raw total-spend ratio and raw token counts by tier.
3. **Latency & local compute (`E2`), probe efficiency (`E3`), and mechanistic ablations (`E4`):** Report medians, means, and sequence-clustered bootstrap 95% CIs.
4. **Failed-task memory poisoning (Layer 2b):** For every recalled memory or raw chunk, join its `source_task_id` to the final SWE-Bench grader verdict. Report (i) the proportion of injected tokens originating from failing tasks, and (ii) a secondary GLMM adding `has_failed_source_mem` as a predictor of downstream Pass@1.

---

## 9. Threats to Validity and ACM SIGSOFT Compliance

| Validity class  | Threat                                                                          | Mitigation in this study                                                                                               |
| --------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Internal**    | Test-set leakage in `R`'s token cap                                             | Eliminated: primary `D` and `R` share a 2,000-token cap; `R-Match` uses a pilot-frozen scalar $B_{\text{pilot}}$       |
| **Internal**    | Hidden retrieval differences (`keywordBoost`, pool size, post-rerank threshold) | Eliminated: `keywordBoost: 0`, matched 128→15 pool, shared cross-encoder cutoff $\tau$ in `D` and `R`                  |
| **Internal**    | Non-identical recall probes across arms                                         | Eliminated: fixed 25 ground-truth probes identical across arms and repeats, graded against canonical truth             |
| **Internal**    | Subscription rate-limit asymmetry on Claude Code                                | Interleaved round-robin arm scheduling; clean pause/resume on quota windows; all pauses logged                         |
| **Internal**    | Cross-task prompt cache leakage in `N`                                          | Fixed cache-expiry gap in all arms (verified against 5m vs 1h TTL in Pilot Check 2)                                    |
| **Internal**    | Online solution leakage from GitHub/web                                         | Mandatory Docker egress proxy allowlisting only model API and local loopback hosts + stripped git history              |
| **Statistical** | Within-sequence autocorrelation                                                 | GLMM `(1                                                                                                               | sequence_id)` random effect + sequence-clustered permutation test + leave-one-repo-out |
| **Statistical** | Task 0 dilution & multiple testing                                              | Task 0 excluded from treatment models; Holm-Bonferroni across all 4 primary confirmatory tests                         |
| **Construct**   | Passive one-shot injection vs interactive memory search                         | Scoped explicitly in title, abstract, and Section 2.2; active `memory` tool deferred to follow-up                      |
| **Construct**   | Weak capture model (`deepseek-flash`) capping frontier reader                   | Directly tested via `D-StrongWriter` (`claude-sonnet-5-5` capture ablation on 2 repos)                                 |
| **External**    | Single agent model (`claude-sonnet-5-5`) & single digest system (OMMS)          | Narrowed claims; cross-harness replication on Pi; Stage 1 Registered Report neutralises developer self-evaluation bias |
| **External**    | Full-split SWE-Bench task noise in scikit-learn & SymPy                         | Verified vs full-split Pass@1 reported separately in Table 5                                                           |

**ACM SIGSOFT Empirical Standards alignment.** This proposal directly satisfies the essential attributes of the ACM SIGSOFT **Benchmarking** and **Controlled Experiments** checklists (`acmsigsoft.github.io/EmpiricalStandards`): standard public benchmark justified, configurations compete without artificial limitations, repetition stability assessed via mixed-effects modelling, threats explicitly classified, and complete FAIR artefact package planned.

---

## 10. Staged Execution Plan, Pilot Gates, and Budget

### 10.1 Run matrix across stages

| Stage / Group                 | Harness & auth      | Repos                                             | Tasks/repo (seed + treated) | Arms                                        | Repeats | Main runs | Sequences | Probe runs (5/seq) |
| ----------------------------- | ------------------- | ------------------------------------------------- | --------------------------- | ------------------------------------------- | ------- | --------- | --------- | ------------------ |
| **Stage 0: Build**            | Local dev           | -                                                 | -                           | -                                           | -       | 0         | 0         | 0                  |
| **Stage 1: Pilot (CC)**       | Claude Code (Ultra) | 1 (Django pilot)                                  | 9 (1 + 8)                   | `N`, `D`, `R` (2×) + 3 secondary smoke (1×) | 2 / 1   | 81        | 9         | 45                 |
| **Stage 1: Pilot (Pi)**       | Pi (API)            | 1 (Django pilot)                                  | 5 (1 + 4)                   | `N`, `D`, `R`                               | 1       | 15        | 3         | 15                 |
| **Stage 2: Primary (CC)**     | Claude Code (Ultra) | 5                                                 | 21 (1 + 20)                 | `N`, `D`, `R`                               | 4       | 1,260     | 60        | 300                |
| **Stage 2: Mechanistic (CC)** | Claude Code (Ultra) | 5 (`R-Match`, `D-Default`) / 2 (`D-StrongWriter`) | 21 (1 + 20)                 | 3                                           | 3       | 756       | 36        | 180                |
| **Stage 2: Replication (Pi)** | Pi (API)            | 3 (Django, scikit-learn, Sphinx)                  | 13 (1 + 12)                 | `N`, `D`, `R`                               | 3       | 351       | 27        | 135                |
| **Stage 2 Total**             | -                   | -                                                 | -                           | -                                           | -       | **2,367** | **123**   | **615**            |

### 10.2 Cash API budget ($200 USD ceiling) and schedule

| Cost line item                                          | Billing channel           | Estimated unit rate (verified 2026-12-02) | Volume                | Cash API spend (USD) |
| ------------------------------------------------------- | ------------------------- | ----------------------------------------- | --------------------- | -------------------- |
| Claude Code Stage 1 + Stage 2 (2,097 runs + 525 probes) | Claude Ultra subscription | Included in existing subscription         | 2,097 runs            | **$0.00**            |
| Pi Stage 1 pilot (`claude-sonnet-5-5`)                  | Anthropic API             | ~$0.45–$0.50 / task                       | 15 runs + 15 probes   | **~$8.00**           |
| Pi Stage 2 replication (`claude-sonnet-5-5`)            | Anthropic API             | ~$0.45–$0.50 / task + ~$0.05 / probe      | 351 runs + 135 probes | **~$165.00–$182.00** |
| DeepSeek capture (`deepseek-flash`, peak rate card)     | DeepSeek API              | ~$0.003 / capture call                    | ~1,080 capture tasks  | **~$3.50**           |
| `D-StrongWriter` capture (`claude-sonnet-5-5`)          | Anthropic API             | ~$0.03 / capture call                     | 126 + 9 capture tasks | **~$4.00**           |
| **Total estimated cash API spend**                      | -                         | -                                         | -                     | **~$180.50–$197.50** |

_Compute host note:_ Run Stage 1 Pilot locally on Mac (M5 Pro, 64 GB). For Stage 2, rent an x86 Linux VM with Docker and GPU/high-RAM support for `Qwen3-Reranker-4B` so SWE-Bench x86 containers execute natively without arm64 emulation overhead (budgeted separately from the $200 LLM API cap).

**Pre-specified cash fallback ladder (applied after Pilot Check 9, before Stage 2):** If Pilot Check 9 shows Pi Sonnet 5.5 averages above $0.52/run (projecting >$200 cash spend):

1. Reduce Pi cross-harness replication from 3 repeats to **2 repeats** (351 → 234 runs; 135 → 90 probes), lowering Pi API spend to ~$115–$135 while preserving all 36 shared treated tasks across all 3 repositories.
2. If still above $200, restrict Pi replication to **2 repositories** (Django + scikit-learn, 24 shared treated tasks × 3 arms × 2 repeats = 156 runs, ~$80–$95).

**Cache-expiry pacing:** If Pilot Check 2 confirms 5-minute caching, insert a 6-minute wait between consecutive tasks and before probes in all arms (126 min/sequence on 21-task CC sequences; 78 min/sequence on 13-task Pi sequences). If either harness requests 1-hour extended caching, either force 5-minute TTL or switch both arms to matched back-to-back pacing with explicit 1h cache-write accounting (never mix a 6-minute wait with a 1-hour cache).

### 10.3 Pilot verification gates (all 15 must pass before Stage 1 Registered Report / Stage 2)

1. **Claude Code subscription isolation (no `--bare`):** Verify `claude -p --setting-sources "" --strict-mcp-config --plugin-dir "$OMMS_CHECKOUT"` authenticates via `CLAUDE_CODE_OAUTH_TOKEN` inside a scratch `HOME`, ignores user `CLAUDE.md`/hooks/MCPs, and fires OMMS `UserPromptSubmit` and `Stop` hooks cleanly.
2. **Exact usage schema & cache TTL:** Verify `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`, and 5m vs 1h cache-write breakdown in JSON logs on both Claude Code and Pi.
3. **Transcript persistence:** Verify `.jsonl` transcripts save under scratch `HOME` in headless mode on both harnesses.
4. **Capture completion on exit:** Verify OMMS capture drains deterministically via the HTTP `whenClaudeCaptureIdle()` route (Section 11 item 5) after `claude -p` exits.
5. **Pi `1.5.0` verification:** Verify OMMS loads cleanly on Pi `1.5.0`, `message_end` carries complete token usage, and `--no-mcp --exclude-tools memory` work as specified.
6. **Project identity stability:** Confirm `src/services/tags.ts` resolves rebuilt single-commit `$RUN/work` directories to the same project tag across Tasks 0–8.
7. **Cutoff $\tau$ & $B_{\text{pilot}}$ calibration:** Verify recall fires on Task 1 after Task 0, calibrate shared cross-encoder cutoff $\tau$ on pilot recalls, and freeze $B_{\text{pilot}}$ (D's pilot mean injected tokens) for `R-Match`.
8. **Tool parity:** Confirm `memory` tool is absent on both harnesses, bundled skills do not instruct the agent to invoke it, and Claude Code can write test files and execute Django's `./tests/runtests.py`.
9. **Empirical cost, variance & GLMM MDE:** Measure exact Pi cost/run (apply Section 10.2 fallback if >$0.52/run), empirical $\text{SD}(d_i)$, sequence ICC, and simulated GLMM MDE (apply Section 4.3 decision rule in writing).
10. **Docker egress proxy & official grading:** Confirm `github.com` is blocked inside task containers while Anthropic/DeepSeek APIs succeed; benchmark official SWE-Bench grader runtime.
11. **Raw-turn injector parity:** Verify `R` and `R-Match` inject with matching wrapper format and `usage-metrics.db` schema on both harnesses.
12. **Layer 2 manual audit:** Inspect 20 pilot recalls manually to validate coverage, utilisation, and failed-task poisoning tagging.
13. **Reranker latency & secondary smoke:** Confirm 128→15 candidate pool runs cleanly under parallel sequences on `Qwen3-Reranker-4B` (measure median/p95 latency and fallback count), and confirm `D-Default` and `D-StrongWriter` execute cleanly on Claude Code.
14. **Probe discriminability:** Run the 5 Django pilot ground-truth probes on `N`, `D`, and `R`; confirm probes are deterministically gradable and non-trivial for `N` (either imperfect accuracy or visibly higher turns/tokens).
15. **Zero unexpected compaction:** Confirm autocompact never triggers mid-task on either harness.

---

## 11. Required OMMS Code Changes (Verified Against Codebase, 2026-12-02)

Each group requires its own OpenSpec proposal and sibling git worktree before implementation (`AGENTS.md`).

### Group A: Text-free usage metrics and capture-idle route (OpenSpec change 1)

| #   | Current file(s)                                                                                                                                       | Required change                                                                                                                                                                                                                                                                        |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `src/core/claude-conversation.ts`; `PiSessionEntry` in `src/importer/pi-conversation.ts`                                                              | Parse per-turn token usage (uncached input, 5m/1h cache write, cache read, output).                                                                                                                                                                                                    |
| 2   | New store `usage-metrics.db` beside `skills.db` (avoids colliding with `import-ledger.db` / `src/importer/ledger.ts`), registered with `resettable()` | Text-free per-turn rows: hashed session/task IDs, model, token tiers, recalled memory IDs, recalled source session IDs, injected tokens, bytes trimmed, reranker latency/fallback flag, arm label. Runs with `skillLearning` off; never reads `skills.db` or stores prompt/reply text. |
| 3   | `src/services/capture-attempt-store.ts`; `PiAssistantReply` in `src/adapters/pi/provider.ts`                                                          | Persist capture-model token usage per capture attempt (Pi currently drops it).                                                                                                                                                                                                         |
| 4   | `src/services/hooks/claude-hook-context.ts`; `buildRetrievalSection` in `src/core/retrieval.ts`; Pi injection path                                    | Record recalled memory IDs, cross-encoder scores, injected tokens, and trimmed bytes in `usage-metrics.db`.                                                                                                                                                                            |
| 5   | `src/services/hooks/claude-hook-api.ts` and web server routes                                                                                         | Expose existing `whenClaudeCaptureIdle()` (`claude-hook-api.ts:298`) via a loopback HTTP route so the runner awaits capture deterministically.                                                                                                                                         |

_Host parity note:_ Per `AGENTS.md`, wire usage metrics into OpenCode V2 in the same OpenSpec change even though Paper A measures Claude Code and Pi.

### Group B: Retrieval parity controls (OpenSpec change 2)

| #   | Current file(s)                                                                                                     | Required change                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 6   | `src/services/request-timeouts.ts` (`RERANKER_POOL_SIZE = 50`); `src/services/retrieval-rerank.ts`; `src/config.ts` | Make candidate pool size configurable (`rerankerPoolSize`, default 50, supporting 128) and support `maxMemories: 15`.                   |
| 7   | `src/services/retrieval-rerank.ts`; `src/services/reranker.ts`                                                      | Add optional post-rerank cross-encoder relevance score threshold (`rerankerMinScore`), enabling matched abstinence between `D` and `R`. |

_Note on FTS5 BM25:_ Already implemented in `src/services/turso/keyword-search.ts` (`memories_fts` over `content` and `tags`, `keywordMode: "rrf"`). Only if offline Layer 1 promotes live hybrid arms would `src/services/client.ts:164` need a 1-line edit to forward `keywordMode` instead of hardcoded `"boost"` into `rerankedSearch`.

**Experiment folder:** Runner scripts, raw-turn harness, Docker egress proxy, and analysis scripts live in `experiments/29-paper-a-project-memory/`, following `experiments/AGENTS.md` and `experiments/EXP_README.md`.

---

## 12. Artefact Release, Open-Science Hygiene, and Ethics

- **FAIR archival package (Zenodo):** Supports ACM Artefact Evaluation and TOSEM Replicated Computational Results (RCR) Reports (`dl.acm.org/journal/tosem/replicated-computational-results`). Includes the frozen Stage 1 pre-registration manifest, all 2,367 main run records, patches, official grader outputs, transcripts, 615 probe logs, `usage-metrics.db` exports, dated Anthropic/DeepSeek price tables, Dockerfiles, egress proxy config, R/Python statistical scripts, `NOTICE` file covering MIT (SWE-bench) and all 5 repository licences, and pinned OMMS commit SHA.
- **Personal-identifier hygiene before release:** Run `grep -rIn -E "<username>|/Users/|/home/|@" <release-dir>` and strip all personal paths/emails (replace with `~` or placeholders). Store large archives in `~/Development/DATA/omms/` with SHA-256 checksums and off-device backup; never commit large archives to git. Verify SymPy's bundled third-party licences before writing `NOTICE`.
- **Research ethics:** All tasks come from public permissive-licence open-source repositories (SWE-Bench) and all runs are executed by automated coding agents with zero human participants or volunteer developer data. No institutional ethics board approval is required; if human developer data is ever added in follow-up work, Edinburgh Napier University ethics approval will be obtained prior to collection.

---

## 13. Design Decisions Log (Frozen 2026-12-02)

| #   | Decision                       | Choice                                                                                                                                                                                                        | Rationale                                                                                                                                                                                                       |
| --- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Model standardisation          | `claude-sonnet-5-5` (`medium` effort) on **both** Claude Code and Pi                                                                                                                                          | Eliminates model-tier confounds across harnesses; Sonnet 5.5 charges half the cache-read rate of Sonnet 5 ($0.10/M vs $0.20/M). Pilot Check 9 verifies pass rates sit clear of floor (<25%) and ceiling (>85%). |
| 2   | Billing & auth split           | Claude Code on **Claude Ultra subscription** (primary 1,260 + mechanistic 756 runs); Pi on **$200 Anthropic API** budget (nested 351-run replication slice)                                                   | Fits a fully powered two-harness, single-model design inside $200 cash. Both auth paths are disclosed honestly; all dollar costs are priced uniformly from token counts on published rate cards.                |
| 3   | Claude Code isolation          | Omit `--bare`; isolate via `--setting-sources ""`, `--strict-mcp-config`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, empty scratch `HOME` / `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_OAUTH_TOKEN`, `--plugin-dir` | Verified against official Claude Code docs (`code.claude.com/docs/en/headless`): `--bare` blocks OAuth subscription login.                                                                                      |
| 4   | Primary vs replication roles   | Claude Code = 4 pre-registered Holm-corrected confirmatory tests (`H1`–`H4`, 100 treated tasks × 4); Pi = nested directional/interaction replication (`R1`, 36 shared tasks × 3)                              | Concentrates statistical power on `H1`–`H4` (Holm $\alpha/4 = 0.0125$, MDE ~5.3–6.7 pp) while giving exact 1-to-1 paired cross-harness replication on the same 36 tasks.                                        |
| 5   | Retrieval parity & budget      | Shared 2,000-token cap, `keywordBoost: 0`, 128→15 pool, `Qwen3-Reranker-4B`, shared pilot-frozen cutoff $\tau$; `R-Match` uses pilot-frozen $B_{\text{pilot}}$                                                | Satisfies ACM SIGSOFT Benchmarking standard (no test-set leakage, no artificial single-chunk truncation of `R`).                                                                                                |
| 6   | Capture model & writer ceiling | `deepseek-flash` (`DeepSeek-V4.1-Flash-1017`, reasoning off) in `D`/`D-Default`; `claude-sonnet-5-5` in `D-StrongWriter` (2 repos)                                                                            | Tests OMMS's production capture setup (~$3.50 total API cost) while isolating Peng's (`2610.29823`) writer-model ceiling.                                                                                       |
| 7   | Network isolation & host       | Pilot on Mac (M5 Pro, 64 GB); Stage 2 on rented x86 Linux host with mandatory Docker egress allowlist proxy                                                                                                   | Native x86 SWE-Bench containers and publication-grade network isolation against online solution leakage.                                                                                                        |
| 8   | Target publication track       | **ACM TOSEM Registered Papers** (Stage 1 submitted after pilot); **FSE / ICSE** (Artefact Track) as alternative                                                                                               | Peer-reviews methodology prior to Stage 2 execution, neutralises author self-evaluation bias, and protects valid null/negative findings.                                                                        |

---

## 14. Verified References

### Peer-reviewed publications

1. Aickin, M., & Gensler, H. (1996). Adjusting for multiple testing when reporting research results: the Bonferroni vs Holm methods. _American Journal of Public Health_, 86(5), 726–728. `DOI: 10.2105/ajph.86.5.726`
2. Bates, D., Mächler, M., Bolker, B., & Walker, S. (2015). Fitting Linear Mixed-Effects Models Using lme4. _Journal of Statistical Software_, 67(1). `DOI: 10.18637/jss.v067.i01`
3. Hasselbring, W. (2021). Benchmarking as Empirical Standard in Software Engineering Research. In _Evaluation and Assessment in Software Engineering (EASE 2021)_, pp. 365–372. ACM. `DOI: 10.1145/3463274.3463361`
4. Jimenez, C. E., Yang, J., Wettig, A., Yao, S., Pei, K., Press, O., & Narasimhan, K. R. (2024). SWE-bench: Can Language Models Resolve Real-World GitHub Issues? In _ICLR 2024_. Dataset & harness (MIT licence): `https://github.com/SWE-bench/SWE-bench`
5. Li, Y., Zeng, Z., Xie, R., Ye, W., & Zhang, S. (2026). Exp-SWE-Agent: A Memory-Enhanced Coding Agent for Sequential Issue Resolution. In _FSE Companion 2026 (34th ACM International Conference on the Foundations of Software Engineering)_, pp. 1442–1446. `DOI: 10.1145/3803437.3807663`
6. Shen, K., Zhang, J., Sun, C., Zeng, W., & Yue, Y. (2026). Structurally Aligned Subtask-Level Memory for Software Engineering Agents. In _ICML 2026 (Proceedings of Machine Learning Research)_ / `arXiv:2602.21611`
7. Wu, B., Luo, Z., Mu, F., & Xiang, L. (2026). TwinMem-Agent: Episodic and Semantic Memory for Repository-Level Program Repair. In _FSE Companion 2026_, pp. 1447–1451. `DOI: 10.1145/3803437.3807664`
8. Zhang, Y., Fang, Z., & Leach, K. (2026). Stop the Retrieval Thrash: Brain-Guided Episodic Memory for Repository-Scale Coding Agents. In _FSE Companion 2026_, pp. 1793–1794. `DOI: 10.1145/3803437.3806703`

### Preprints (unreviewed as of 2026-12-02)

9. Bao, Z., Zhang, S., Zhang, H., Lou, S., Wen, M., & Luo, M. (2026). Is Complex Agentic Memory Always Needed? Naive RAG Is Stronger Than We Thought. `arXiv:2610.30755` (22 Oct 2026)
10. Chen, S., et al. (2025). SWE-Exp: Experience-Driven Software Issue Resolution. `arXiv:2507.23361` (31 Jul 2025)
11. Froger, R., Bettini, M., Laurent, T., Kopparapu, K., Mialon, G., Benhalloum, A., Seddah, D., & Scialom, T. (2026). No Reset: Evaluating and Training Persistent Agents on Task Sequences. `arXiv:2611.41417` (30 Nov 2026)
12. Guo, F. (2026). Why Git Is the Memory Solution for the Agentic Development Lifecycle. `arXiv:2607.14390` (15 Jul 2026)
13. He, X., Zhoubian, S., Yang, R., Wen, Y., Wang, Z., Hu, Y., Yang, K., Zhang, Y., Nie, P., Han, J., & Zhai, C. (2026). Memory Tax: Dissecting the Net Value of Agent Memory. `arXiv:2610.34073` (25 Oct 2026)
14. Islam, M. A., Shuvo, M. N. U., Waseem, M., & Abrahamsson, P. (2026). LEDGER: Auditable Agent Memory Under Change. `arXiv:2611.20927` (16 Nov 2026)
15. Jha, N. K., & Cheema, A. (2026). BECOS: Consolidating Session Evidence for Coding Teams. `arXiv:2611.40983` (30 Nov 2026)
16. Joshi, T., Chowdhury, S., & Uysal, F. (2025). SWE-Bench-CL: Continual Learning for Coding Agents. `arXiv:2507.00014` (13 Jun 2025)
17. Li, A. J., Xu, W., Singh, C., Chen, Z., Inala, J. P., Siska, C., Tamersoy, A., Yu, B., Stoica, I., Galley, M., & Gao, J. (2026). TokenEconomizer: Experience-Driven Black-Box Cost Control for Coding Agents. `arXiv:2610.22732` (15 Oct 2026)
18. Peng, Z. (2026). MemoryTax: The Bitter Lesson of Agent Memory. `arXiv:2610.29823` (21 Oct 2026)
19. Sang, H. (2026). Everything Is a Commit: git-harness, a Git-Native Coding Agent Harness. `arXiv:2611.40368` (30 Nov 2026)
20. Wei, T., et al. (2026). Evo-Harness: Context-to-Harness Skill Compilation for Self-Evolving Agents. `arXiv:2608.15071` (15 Aug 2026)

### Official technical documentation and standards (verified 2026-12-01/02)

21. ACM SIGSOFT Empirical Standards (Benchmarking & Controlled Experiments): `https://acmsigsoft.github.io/EmpiricalStandards` and `https://github.com/acmsigsoft/EmpiricalStandards/blob/master/docs/standards/Benchmarking.md`
22. ACM TOSEM Registered Papers & RCR Reports: `https://dl.acm.org/journal/tosem/registered-papers` and `https://dl.acm.org/journal/tosem/replicated-computational-results`
23. Anthropic Claude API Pricing & Prompt Caching: `https://platform.claude.com/docs/en/about-claude/pricing#prompt-caching`
24. Claude Code Headless Mode, CLI Reference & Authentication: `https://code.claude.com/docs/en/headless`, `https://code.claude.com/docs/en/cli-reference`, `https://code.claude.com/docs/en/authentication`
25. DeepSeek API Models & Pricing (`deepseek-flash` / `DeepSeek-V4.1-Flash-1017`): `https://api-docs.deepseek.com/quick_start/pricing`
