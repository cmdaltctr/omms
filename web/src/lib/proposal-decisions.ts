import type { ProposalSummary } from "$lib/skills-api";

/**
 * What the card or decision dialog shows for a failed apply or undo. When the
 * server could not save the new state it rolled the file back, so the UI shows
 * a fixed translatable message and loads the proposal again.
 */
export function replyProblem(code: string, error: string): { message: string; reload: boolean } {
  if (code === "state-write-failed") {
    return {
      message: "The state could not be saved, so SKILL.md is as it was. Try again.",
      reload: true,
    };
  }
  if (code === "not-pending") {
    return {
      message: "This proposal has already been decided.",
      reload: true,
    };
  }
  return { message: error, reload: false };
}

/** The proposal as the server now holds it after a "stale" answer. */
export const markStale = <T extends Pick<ProposalSummary, "state" | "updatedAt">>(
  proposal: T,
  now: number
): T => ({
  ...proposal,
  state: "stale",
  updatedAt: now,
});

/** True when two or more selected proposals belong to the same skill. */
export function hasDuplicateSkill(proposals: readonly ProposalSummary[]): boolean {
  const seen = new Set<string>();
  for (const proposal of proposals) {
    const key = proposal.skillPath ?? proposal.skillName;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

/** First non-empty line of a proposal summary for compact decision-dialog rows. */
export function firstSummaryLine(summary: string | null | undefined): string {
  if (!summary) return "";
  for (const line of summary.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return "";
}
