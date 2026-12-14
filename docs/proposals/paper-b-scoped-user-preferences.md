# Scoped learned user preferences across mixed-language repositories

Status: proposed, not approved, not run (research proposal, version 1.0, dated 2026-12-14). This plan sets out a follow-up study and four product options for language- and tool-scoped rules in `user-preferences.md`. It builds on Confirmatory Experiment 29 ([`paper-b-user-preferences.md`](./paper-b-user-preferences.md); [`experiments/29-generation-user-persona-2026-12-08/report.md`](../../experiments/29-generation-user-persona-2026-12-08/report.md)), Exploratory Experiment 30 ([`paper-b-followup-user-preferences.md`](./paper-b-followup-user-preferences.md); [`experiments/30-generation-user-preferences-robustness-2026-12-12/report.md`](../../experiments/30-generation-user-preferences-robustness-2026-12-12/report.md)), and Exploratory Experiment 31 ([`paper-b-conclusion-user-preferences.md`](./paper-b-conclusion-user-preferences.md)). It also builds on [`openspec/changes/add-user-preferences/design.md`](../../openspec/changes/add-user-preferences/design.md) and [`openspec/changes/complete-paper-b-research/design.md`](../../openspec/changes/complete-paper-b-research/design.md). No code has changed, no experiment number is reserved, and no paid runs are authorised.

## 1. The gap in one page

**What Paper B showed.** Experiment 29 (`720` runs; `experiments/29-generation-user-persona-2026-12-08/report.md`) showed that one learned per-user rules file (`user-preferences.md`, `Arm P`) carries standing rules into a new repository. `Arm P` beat the same file scoped per repository (`Arm L`) in `12` of `12` paired Block 3 sequences (`p = 0.0004883`, pooled `P - L = -3.98` broken rules per task, 95% CI `[-4.52, -3.40]`, `d_z = -3.76`). It captured `96.3%` (`claude-sonnet-5-5`) and `100.0%` (`gemini-4-hydrogen`) of static-oracle gain. It also cut cache-neutral cost by `16.1%` to `21.1%` against `Arm L` (`docs/proposals/paper-b-followup-user-preferences.md`, section 1). Experiment 30 (`1,224` runs; `experiments/30-generation-user-preferences-robustness-2026-12-12/report.md`) confirmed that the gain held under messy feedback (`P - L = -4.042`, `6/6`) and across `claude-haiku-5-5` (`-3.722`, `6/6`) and `claude-opus-5-5` (`-3.917`, `6/6`). In the same study, OMMS's shipped `<user_profile>` (`Arm U`) broke `5.375` of `7` rules (`P - U = -5.083`). Experiment 31 (`360` live runs, exploratory, not yet on `main`; `openspec/changes/complete-paper-b-research/design.md`) showed that always injecting the old profile still lost. It also showed that 1-session confirmation leaked one-off requests into `80` to `100%` of later work, and that carry-over held on Claude Code (`--bare` with `--append-system-prompt`).

**The scoping gap.** Under `openspec/changes/add-user-preferences/design.md` (decisions D4, D6 and D9), OMMS keeps one `user-preferences.md` per memory space. Every confirmed rule is injected into every session in that space, up to a `400`-token cap. A user working across Python, Rust and TypeScript repositories inside one space has three kinds of rule:

1. **Kind 1 — universal user rules:** rules about the user that fit any project, such as adding a `Tested with:` line or using British spelling. These belong in `user-preferences.md`.
2. **Kind 2 — repository-specific rules:** rules about one repository, such as how its test suite runs. These belong in project memory or committed repository files, not in `user-preferences.md`.
3. **Kind 3 — language- or tool-scoped user rules:** rules about the user that fit only one language or tool, such as "use type hints" or "prefer pytest fixtures". As designed today, a kind 3 rule confirmed across two Python repositories becomes space-wide and is injected into Rust and TypeScript sessions too.

**Why Paper B missed it.** All three tested repositories (`django/django`, `scikit-learn/scikit-learn`, `sphinx-doc/sphinx`) are Python codebases (`docs/proposals/paper-b-user-preferences.md`; `docs/proposals/paper-b-conclusion-user-preferences.md`, section 6). All seven tested standing rules applied in every repository as kind 1 rules. No rule ever went out of scope at a repository switch.

**What the experiments say about project memory (kind 2).** Keeping kind 2 rules out of `user-preferences.md` does not mean OMMS project memory enforces them. In Experiment 29, `Arm M` (per-project OMMS episodic memory only) broke **`6.667` of `7`** rules in Block 3 on `claude-sonnet-5-5` (`experiments/30-generation-user-preferences-robustness-2026-12-12/report.md`, Study A and Study B tables). Across all `12` positions in Experiment 29, `Arm M` broke `6.50` to `7.00` rules on Sonnet and `5.83` to `6.67` on Gemini, triggering correction on `100%` of tasks (`experiments/29-generation-user-persona-2026-12-08/report.md`, E3; pooled Block 3 `P - M = -6.29`). Even inside one repository (E2, tasks 3 and 4 of each block), `Arm M` trailed repo-scoped `Arm L` by `4.61` broken rules on Sonnet and `4.39` on Gemini. Meanwhile, SWE-bench Verified bug-fix pass rates (E5) were about the same in every arm. Sonnet ranged from `80.6%` to `83.3%` (`M = 83.3%`, `P = 81.9%`, `N = 83.3%`), and Gemini ranged from `83.1%` to `83.3%` (`82.7%` overall in Experiment 29; `80.9%` in Experiment 30). **The experiments therefore give no evidence that per-project OMMS memory carries rules well.** Enforcing repository-specific kind 2 rules is a separate problem. It is likely better served by committed files such as `AGENTS.md` or a repo-scoped rules file, and sits outside this study.

## 2. Product options

| Option | Mechanism                                                | Build cost     | Main failure risks                                      | Key study metrics                             |
| ------ | -------------------------------------------------------- | -------------- | ------------------------------------------------------- | --------------------------------------------- |
| **A**  | No scoping; flat file per space (today's design)         | Zero           | Kind 3 leakage; `400`-token budget crowding             | Baseline leakage; token footprint             |
| **B**  | Scope written into rule text; all confirmed injected     | Very low       | Model ignores qualifier; kind 1 narrowed; no cap saving | Leakage vs A; kind 1 loss; model-size effect  |
| **C**  | Scope tag per rule; injection filtered by repo detection | Medium to high | Over-scoped kind 1 silently dropped; detector mistakes  | Kind 1 loss vs B; leakage; token savings      |
| **D**  | Named rule sets chosen in committed `.omms.json`         | Medium         | Unconfigured repos lose kind 3; shared-repo friction    | Configured ceiling vs unconfigured cold-start |

### Option A. No scoping (today's design)

- **How it works.** One flat `user-preferences.md` lives in the active space (`openspec/changes/add-user-preferences/design.md`, D4). Every `## Confirmed` rule is injected into every session up to `400` tokens (`D9`).
- **Build cost.** Zero beyond `add-user-preferences`.
- **How it could fail.** Python kind 3 rules leak into Rust or TypeScript sessions. Agents may write invalid syntax, force awkward idioms, or waste turns running `pytest`. Out-of-scope rules also burn the `400`-token budget. In Experiments 29 and 30, seven rules already averaged `181.2` to `186.5` tokens, peaking at `221` of `400` (`experiments/29-generation-user-persona-2026-12-08/report.md`, E8; `experiments/30-generation-user-preferences-robustness-2026-12-12/report.md`). Rules for two or three stacks can crowd out universal kind 1 rules. Option A cannot drop a kind 1 rule through bad scoping because nothing is filtered out.
- **What the study measures.** Baseline kind 3 leakage in the second language, kind 1 carry-over, token footprint, task cost, and bug-fix pass rate.

### Option B. Scope written into rule text, all confirmed rules injected

- **How it works.** File format and injection stay unchanged. The learning prompt (`src/core/user-preferences/prompt.ts`) writes stack scope into the rule text, such as "In Python, use type hints". All confirmed rules are still injected, and the coding model decides whether each rule applies.
- **Build cost.** Very low: a prompt edit, unit tests, and docs. No parser change, detector, config key, or UI filter is needed.
- **How it could fail.** First, seeing two Python repositories can lead the extractor to narrow a kind 1 rule ("In Python, add a `Tested with:` line"). The agent then drops that rule in Rust. Second, the extractor may omit the qualifier, or a smaller coding model may obey the command anyway, so kind 3 rules still leak. Third, every language's rules remain in every prompt, saving zero tokens against the `400`-token cap.
- **What the study measures.** Leakage drop against Option A, kind 1 loss from over-scoping, extractor scope-text accuracy, token usage, and sensitivity to model size.

### Option C. Structured scope tag with filtered injection

- **How it works.** Each rule carries an optional tag (`scope: global`, `scope: lang:python`, `scope: tool:pytest`, or a project group). The parser in `src/core/user-preferences/format.ts` reads it, and users can edit it in the file or in `PreferencesView.tsx` (`openspec/changes/add-user-preferences/design.md`, D11). The learning step assigns the tag. At injection time (`injection.ts`), a repository detector inspects the session's `cwd` (manifest files such as `pyproject.toml`, `Cargo.toml`, `package.json`, or tracked extensions) and injects only `global` plus matching rules.
- **Build cost.** Medium to high. It needs a backwards-compatible parser and serialiser, prompt and lifecycle updates, and a deterministic detector across all four hosts (including non-git folders). It also needs fingerprint updates (`D9`), UI/CLI editing, and docs.
- **How it could fail.** First, over-scoping is harsher than in Option B. A kind 1 rule wrongly tagged `lang:python` is filtered out before prompt assembly, so the model never sees it. Second, a kind 3 rule tagged `global` leaks directly. Third, detection can fail on empty repositories, nested subdirectories, or polyglot monorepos (Python helper scripts inside a Rust repo trigger Python rules). On single-language repositories, Option C directly frees token budget.
- **What the study measures.** Tagging precision and recall (kind 1 vs kind 3), kind 1 loss against Option B, leakage from under-scoping or detector mistakes, token savings, and detector accuracy.

### Option D. Named rule sets chosen in committed project config

- **How it works.** The user keeps named rule sets in the space folder (`global`, `python`, `rust`). A committed line in `.omms.json` selects which sets apply to that repository. Because Git tracks `.omms.json`, the choice carries into sibling worktrees and clones. Unconfigured repositories get `global` only.
- **Build cost.** Medium. It requires extending `PROJECT_CONFIG_ALLOWLIST` and `src/services/user-preferences/settings.ts` (today project config can only turn `userPreferences` off; `openspec/changes/add-user-preferences/design.md`, D10). It also needs multi-set storage and injection, UI/CLI controls, and a learning-step routing rule.
- **How it could fail.** First, any new or third-party repository without `.omms.json` gets no kind 3 rules, breaking cold-start carry-over. Second, committing personal set names into a shared repo ties it to one developer's naming scheme. Third, automatic learning must still choose between `global` and the active set. That risks the same kind 1 vs kind 3 misrouting as Option C unless users curate sets by hand. Token budget stays tight whenever config is present.
- **What the study measures.** Configured-scope ceiling (`.omms.json` present) versus unconfigured cold-start loss, plus learning-step routing accuracy between `global` and named sets.

## 3. Proposed study sketch

**Exploratory unless registered.** This study is **exploratory** unless formally pre-registered before data collection. Like Experiments 30 and 31, it would report sequence-level mean differences, min–max ranges, win/tie/loss counts, and 95% paired sequence bootstrap intervals where `N >= 6`, with no confirmatory p-values (`docs/proposals/paper-b-conclusion-user-preferences.md`, section 3). If registered inside the existing Paper B OSF project, note that OSF projects become read-only on `2027-02-19` (`openspec/changes/complete-paper-b-research/design.md`).

**Mixed-language repositories and sequences.** Each sequence runs `12` tasks across three `4`-task blocks (`Block 1 -> Block 2 -> Block 3`). It reuses Paper B's headless Pi harness, `--network none` containers, one plain-English Turn 2 correction per task, `confirm_after_sessions = 2` with disjoint files, and the `400`-token cap (`docs/proposals/paper-b-user-preferences.md`, section 5). Blocks 1 and 2 use two repositories in Language X so kind 3 rules confirm across two repositories before Block 3 switches to Language Y. Running `3` sequences of **Python -> Python -> Rust** and `3` of **Rust -> Rust -> Python** (or Python and TypeScript) gives `6` balanced sequences (`72` runs) per arm.

**Rules of kind 1 and kind 3.** Each sequence tests a balanced frozen pool, such as `4` kind 1 rules and `4` kind 3 rules for Language X. An optional stress condition can add extra confirmed rules to test `400`-token crowding.

- **Kind 1:** language-independent rules checkable in any repository (`tested_with`, `summary_block`, `commit_line`, and a language-neutral `why` comment rule). British spelling was item 12 in Experiment 29's `18`-item pool and was filtered out in the pilot (`docs/proposals/paper-b-user-preferences.md`, section 4.1). Every candidate rule must therefore pass the `>= 50%` broken Arm N pilot filter first.
- **Kind 3:** stack-specific rules whose leakage in Language Y is deterministically visible in diffs, replies, or container bash logs. Python examples include type hints, `pytest` fixtures, and `# Arrange` / `# Act` / `# Assert` comments. Rust or TypeScript rules provide the mirror set.

**Arms.** Four core arms — **A** (unscoped), **B** (inline scope text), **C** (scope tags + repo detection), and **D** (named sets via `.omms.json`). All four use `deepseek/deepseek-v4.1-flash-1017` via OpenRouter for extraction and identical Turn 2 corrections. Option D tests Block 3 with config present, absent, or split across both. No-memory `Arm N` runs only in the pilot.

**Outcomes and guardrails.**

1. **Kind 3 leakage (Block 3, Language Y):** mean count and share of tasks applying, echoing, or invoking a Language X rule in Language Y.
2. **Kind 1 carry-over (Block 3, Language Y):** mean broken kind 1 rules in Turn 1 after the language switch.
3. **Extractor scope-labelling accuracy (E8-style audit):** manual and automated audit of final `user-preferences.md` files. It separates **over-scoping** (kind 1 narrowed to Language X) from **under-scoping** (kind 3 left global).
4. **Guardrails:** injected tokens and truncation against the `400`-token cap, cache-neutral and billed cost (E1), and local container bug-fix pass rate (E5).

**Rough run count and cost band.** Cost bands are projected from Paper B's measured billed costs plus a `25%` margin. Measured inputs are `~$0.06`/run on `claude-sonnet-5-5` and `~$0.31`/run on `gemini-4-hydrogen` (`openspec/changes/complete-paper-b-research/design.md`, section R13), `$0.0084`/run on `claude-haiku-5-5` (`experiments/30-generation-user-preferences-robustness-2026-12-12/report.md`, Study C), `~$0.00004`/task for DeepSeek (`experiments/29-generation-user-persona-2026-12-08/report.md`, E1), and `$0.40` to `$0.55` for offline `ED3` replay (`docs/proposals/paper-b-conclusion-user-preferences.md`, section 5). At Python turn counts, `288` Sonnet runs with a `25%` margin cost `~$22`; the `$22` to `$40` band allows for longer Rust or TypeScript build-and-test loops.

| Stage                                | Scope                                                | Projected runs / calls | Model(s)                         | Rough cost band (billed) |
| ------------------------------------ | ---------------------------------------------------- | ---------------------: | -------------------------------- | -----------------------: |
| Stage 0: Offline extractor replay    | Synthetic mixed-language transcripts (B vs C prompt) |  `~300` to `900` calls | DeepSeek V4.1 Flash (OpenRouter) |                   `< $1` |
| Stage 1: Pilot filter and cost probe | Arm N rule filter (`>= 50%`) + 4-task non-Python     |          `~24` to `36` | `claude-sonnet-5-5`              |             `$2` to `$6` |
| Stage 2: Core 4-arm live study       | Arms A, B, C, D × `6` sequences × `12` tasks         |                  `288` | `claude-sonnet-5-5` + DeepSeek   |           `$22` to `$40` |
| Optional Stage 3a: Small-model check | Repeat Arms A, B, C, D (tests B qualifier following) |                 `+288` | `claude-haiku-5-5` + DeepSeek    |           `+$3` to `+$8` |
| Optional Stage 3b: Second provider   | Repeat Arms A, B, C, D on second provider            |                 `+288` | `gemini-4-hydrogen` + DeepSeek   |       `+$112` to `+$135` |

Stage 0 tests whether the extractor separates kind 1 from kind 3 rules for under `$1` before any coding-agent spend.

## 4. Decisions required before running

- **item 1 — Study status and venue.** Decide whether this stays exploratory or is pre-registered. Also decide whether it sits outside Paper B, which currently covers Experiments 29 to 32 (`openspec/changes/complete-paper-b-research/design.md`, section R15).
- **item 2 — Release order.** Decide whether `add-user-preferences` ships first with Option A (or low-cost Option B) while this study runs, or waits on the results.
- **item 3 — Second language and containers.** Choose Rust or TypeScript (or both), pick pinned repositories with `--network none` local grading, and verify container builds offline.
- **item 4 — Frozen rules and leakage checkers.** Finalise the kind 1 and kind 3 pool and run the `>= 50%` pilot filter. Verify deterministic leakage checkers by hand (`>= 90%` agreement, matching Gate G2 in `experiments/29-generation-user-persona-2026-12-08/report.md`).
- **item 5 — Option C tags and detector.** Fix the scope vocabulary (language only vs language plus tool) and define detector behaviour on empty repositories and polyglot monorepos.
- **item 6 — Option D config policy.** Decide whether `.omms.json` may select rule-set names (relaxing the off-only rule in `openspec/changes/add-user-preferences/design.md`, D10). Decide whether Block 3 tests configured, unconfigured, or both.
- **item 7 — Models and spending caps.** Pick the `288`-run Sonnet core (`~$25` to `$47` with Stages 0 and 1), the `576`-run Sonnet + Haiku study (`~$28` to `$55`), or a second provider (`gemini-4-hydrogen`). Set hard ceilings after Stage 1.
- **item 8 — Stage 0 gate.** Set the minimum offline kind 1 / kind 3 labelling accuracy required before starting live runs for Options B and C.
