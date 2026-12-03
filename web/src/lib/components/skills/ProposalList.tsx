import { useEffect } from "react";
import { PagedList, usePagedList } from "$lib/components/paged-list";
import { useSettingsText } from "$lib/i18n/settings";
import type { ProposalSummary } from "$lib/skills-api";
import { fill } from "$lib/skills-model";
import { PROPOSAL_SORTS } from "$lib/skills-sorts";
import { ProposalCard } from "./ProposalCard";

/** Cards are tall, so the proposal lists start at three to a page. */
export const PROPOSAL_PAGE_SIZE = 3;

/**
 * Saved-view keys of the three proposal lists. They are versioned so a page size
 * saved under the old default of 5 does not hide the default of 3.
 */
export const PENDING_LIST_KEY = "omms-list-pending-v2";
export const RECENT_LIST_KEY = "omms-list-recent-v2";
export const SKILL_PROPOSALS_LIST_KEY = "omms-list-skill-proposals-v2";

/** The key each versioned list used before, so a size the reader chose carries over. */
export const LEGACY_LIST_KEY: Readonly<Record<string, string>> = {
  [PENDING_LIST_KEY]: "omms-list-pending",
  [RECENT_LIST_KEY]: "omms-list-recent",
  [SKILL_PROPOSALS_LIST_KEY]: "omms-list-skill-proposals",
};

/** Proposals paged in the browser, newest first by default, three to a page. */
export function ProposalList({
  storageKey,
  proposals,
  onChange,
  selection,
  focusId,
  focusSeq,
}: {
  /** localStorage key for this list's page size and sort. */
  storageKey: string;
  proposals: readonly ProposalSummary[];
  onChange: (next: ProposalSummary) => void;
  selection?: { isSelected: (id: string) => boolean; toggle: (id: string) => void };
  /** When set, jumps to the page that holds this proposal id. */
  focusId?: string | null;
  focusSeq?: number;
}) {
  const s = useSettingsText();
  const { view, pageItems, sorted } = usePagedList({
    storageKey,
    legacyKey: LEGACY_LIST_KEY[storageKey],
    items: proposals,
    sorts: PROPOSAL_SORTS,
    defaultPerPage: PROPOSAL_PAGE_SIZE,
  });

  useEffect(() => {
    if (!focusId) return;
    const index = sorted.findIndex((item) => item.id === focusId);
    if (index < 0) return;
    const targetPage = Math.floor(index / view.perPage) + 1;
    if (view.page !== targetPage) view.setPage(targetPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, focusSeq]);
  return (
    <PagedList
      view={view}
      totalLabel={fill(s(view.total === 1 ? "{count} proposal" : "{count} proposals"), {
        count: view.total,
      })}
    >
      <div className="space-y-3">
        {pageItems.map((proposal) => (
          <ProposalCard
            key={proposal.id}
            proposal={proposal}
            onChange={onChange}
            selection={
              selection
                ? {
                    checked: selection.isSelected(proposal.id),
                    onToggle: () => selection.toggle(proposal.id),
                  }
                : undefined
            }
          />
        ))}
      </div>
    </PagedList>
  );
}
