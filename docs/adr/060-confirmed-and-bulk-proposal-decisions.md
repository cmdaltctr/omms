# ADR-060: Every proposal decision confirms first; bulk runs in the browser

- **Date:** 2026-12-03
- **Status:** Accepted
- **Deciders:** OMMS owner

## Context

Pending proposal cards on the Skills page and in the Skill detail view previously ran **Apply** and **Reject** immediately on click without a confirmation dialog. This conflicted with `web/CLAUDE.md` (every state-changing action confirms first) and made a single misclick reject a proposal permanently. In addition, reviewing several waiting proposals required clicking through each card one by one.

## Decision

1. **One confirmation dialog for single and bulk decisions:** `ProposalDecisionDialog.tsx` handles both single-card and bulk **Apply** and **Reject** actions. It names the action and count, explains the effect in plain English, lists every selected proposal (skill name, kind, summary first line, line diff chip) in a bounded scroll area, and sends nothing until the user confirms.
2. **Sequential browser execution over existing routes:** On confirmation, the browser calls `POST /api/skills/apply` or `POST /api/skills/reject` one proposal at a time in list order, reporting live progress (`role="status"`). No bulk server route is added. Each completed proposal updates its card through `onChange`. If every call succeeds, the dialog closes; if any fails, the dialog stays open with per-row results and keeps failed proposals selected.
3. **One proposal per skill for bulk apply:** When two or more selected pending proposals belong to the same skill, **Apply selected** stays visible and disabled with a reason in its tooltip and `sr-only` description, because applying the first would stale the others. **Reject selected** has no such restriction.

## Consequences

### Positive

- Fixes the unconfirmed single-click Reject/Apply gap across both the Skills page and the Skill detail view.
- Two writes to `SKILL.md` never race because calls run sequentially and reuse the server's existing stale and file-changed guards.
- No new server endpoint or partial-failure batch response format is needed.

### Negative

- Applying many proposals sequentially takes slightly longer than a single batched request, though pending queues are small in practice.

### Neutral

- Bulk selection state stays in the browser across pagination and section chip switches, dropping proposals that leave the pending state.

## Alternatives Considered

| Option                                                | Rejected Because                                                                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Add a server `POST /api/skills/bulk-decide` route** | Duplicates single-proposal validation, stale handling and partial-error reporting without adding safety over sequential calls. |
| **Parallel `Promise.all` requests in the browser**    | Can race on disk writes and database updates when proposals interact, and gives worse progress reporting.                      |
| **Keep single Apply/Reject without confirmation**     | Violates `web/CLAUDE.md` and leaves irreversible single-click rejection unguarded.                                             |

## References

- `openspec/changes/skills-page-charts-and-tabs/design.md` (decision 13)
- `web/src/lib/components/skills/ProposalDecisionDialog.tsx`
- `web/src/lib/components/skills/ProposalList.tsx`
- `web/src/lib/components/skills/ProposalCard.tsx`
- `web/CLAUDE.md` (Actions)
