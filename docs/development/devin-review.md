# Devin Review Setup

This guide records the repository files and Devin web settings configured for `cmdaltctr/omms` so automated pull request reviews run side by side with CodeRabbit while staying within strict quota limits.

## Repository files

| File             | Purpose                                                                                                                                                                                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REVIEW.md`      | Distils OMMS's critical security, privacy, architecture, host-parity, and modularity rules into `< 8 KB` because `AGENTS.md` exceeds Devin's 16 KiB auto-injection cap.                                                                                                                     |
| `web/REVIEW.md`  | Scoped web UI review rules covering semantic theme variables, shared UI primitives, confirmation dialogs, accessibility, space transfer/export/import invariants, and `en`/`zh`/`ar` RTL parity.                                                                                            |
| `.gitattributes` | Marks lockfiles (`bun.lock`, `web/bun.lock`, `experiments/uv.lock`), `CHANGELOG.md`, `dist/**`, and `openspec/changes/archive/**` with `linguist-generated` so large diffs do not trip Devin Review's diff size limit. Custom reviewers read `.gitattributes` from the merge base (`main`). |

## Devin web settings (`Settings > Review`)

Configured on 2 December 2026 for the `cmdaltctr` organisation on `https://app.devin.ai/settings/review`:

### Automatic analysis (`Review` tab)

- **Repository rule (`Analyze`):** `cmdaltctr/omms`
  - **Starts:** `the PR is ready` (skips draft PRs)
  - **Frequency:** `Every push` (incremental re-reviews, auto-resolves fixed findings)
  - **Effort:** `Organization default (Normal)`
- **Exclusion rule (`Skip`):** `cmdaltctr/omms` when `Author type` is `Bot` (skips Dependabot and release-please PRs)

### Git provider interaction & effort (`Review` tab)

- **Let Devin Review edit the PR description:** `Off` (Devin posts a single status comment instead of editing the PR body)
- **Post CI check:** `On`, passing condition `Reviewer finishes` (non-blocking commit status; requires `Commit statuses: Read and write` on the Devin GitHub App installation)
- **Default effort level:** `Normal`

### Context files (`Review` tab)

- `**/REVIEW.md` (default, plus auto-ingested `AGENTS.md`, `CONTRIBUTING.md`, `.coderabbit.yaml`)
- `docs/development/shared-core.md` (shared core and host-adapter layer contract)

### Custom reviewers (`Custom reviewers` tab)

Both reviewers have **Run with Devin Review** turned `Off`, are scoped strictly to `cmdaltctr/omms`, run `Whenever Devin Review runs` at `Normal` effort, use `Part of Devin Review` for CI checks, and share `Part of Devin Review limit`:

| Reviewer                         | Urgency    | Path globs (`Changed file matches`)                                                                          | Focus                                                                                                                                                                                                                                                                                                     |
| -------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **OMMS Security & Architecture** | `Severe`   | `src/**`, `hooks/**`, `opencode/**`, `bin/**`, `package.json`, `.claude-plugin/**`, `.antigravity-plugin/**` | Privacy and redaction boundaries, global-only opt-ins, read-only OpenCode/Pi stores, layer and `CONFIG`/SQL ratchets, `resettable()` store handles, host-registry parity, `live-model-choice.ts` order, `llama.cpp` default, hook stdout JSON purity, release-please version protection.                  |
| **OMMS Web UI & Localisation**   | `Moderate` | `web/src/**`, `web/index.html`                                                                               | Semantic CSS variables (no hardcoded hex), shared `ui/` primitives, state-mutation confirmation dialogs and feedback, accessible disabled tooltips, space transfer/export/import invariants, `en`/`zh`/`ar` `t(...)` parity, RTL logical classes and `<bdi>`, 500-line ceiling (`AppSidebar.tsx` freeze). |

### Spend control (`Billing` tab)

- **Per-PR on-demand spend limit:** `$2` (pauses automatic analysis if reached; manual `/devin review` remains available).

## Quota & side-by-side operation with CodeRabbit

- **Connected automatic reviews** on `cmdaltctr/omms` draw from the organisation's Devin Pro quota and on-demand credits even though the repository is public.
- **Free on-demand alternative:** Replacing `github.com` with `devinreview.com` in any public PR URL reviews the PR without consuming credits (without org custom reviewers or GitHub comments).
- **CodeRabbit remains active** (`.coderabbit.yaml`) so both reviewers can be compared side by side on pull requests. Keep deterministic linters, typechecks, and tests in `bun run ci:local` and GitHub Actions.
