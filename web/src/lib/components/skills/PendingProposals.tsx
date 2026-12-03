import { useEffect, useId, useState } from "react";
import { Check, X } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import { Checkbox } from "$lib/components/ui/checkbox";
import { Label } from "$lib/components/ui/label";
import { Tooltip } from "$lib/components/ui/tooltip";
import { useSettingsText } from "$lib/i18n/settings";
import { hasDuplicateSkill } from "$lib/proposal-decisions";
import type { ProposalSummary } from "$lib/skills-api";
import { countText, fill } from "$lib/skills-model";
import { ProposalDecisionDialog, type ProposalDecisionAction } from "./ProposalDecisionDialog";
import { PENDING_LIST_KEY, ProposalList } from "./ProposalList";

/**
 * Pending proposals section body with a bulk selection toolbar (ADR-060).
 * Keeps selection across pages and chip switches; drops proposals that leave
 * pending unless they failed in the last bulk run.
 */
export function PendingProposals({
  proposals,
  onChange,
  focusId,
  focusSeq,
}: {
  proposals: readonly ProposalSummary[];
  onChange: (next: ProposalSummary) => void;
  focusId?: string | null;
  focusSeq?: number;
}) {
  const s = useSettingsText();
  const selectAllId = useId();
  const selectAllHintId = useId();
  const applyHintId = useId();
  const rejectHintId = useId();
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [failedIds, setFailedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [dialogAction, setDialogAction] = useState<ProposalDecisionAction | null>(null);

  useEffect(() => {
    if (dialogAction) return;
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const byId = new Map(proposals.map((p) => [p.id, p]));
      const next = new Set<string>();
      for (const id of prev) {
        const item = byId.get(id);
        if (!item) continue;
        if (item.state === "pending" || failedIds.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [proposals, failedIds, dialogAction]);

  const selectable = proposals.filter((p) => p.state === "pending");
  const selectedProposals = proposals.filter((p) => selectedIds.has(p.id));
  const selectedCount = selectedProposals.length;
  const allSelected = selectable.length > 0 && selectable.every((p) => selectedIds.has(p.id));
  const someSelected = !allSelected && selectedCount > 0;
  const selectAllState: boolean | "indeterminate" = allSelected
    ? true
    : someSelected
      ? "indeterminate"
      : false;

  const duplicateSkill = hasDuplicateSkill(selectedProposals);
  const applyDisabledReason =
    selectedCount === 0
      ? s("Select at least one proposal first.")
      : duplicateSkill
        ? s("Pick one proposal per skill before applying.")
        : "";
  const rejectDisabledReason = selectedCount === 0 ? s("Select at least one proposal first.") : "";

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
      setFailedIds(new Set());
    } else {
      setSelectedIds(new Set(selectable.map((p) => p.id)));
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        setFailedIds((f) => {
          if (!f.has(id)) return f;
          const nf = new Set(f);
          nf.delete(id);
          return nf;
        });
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSettled = (results: ReadonlyMap<string, "ok" | "failed">) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const [id, status] of results) {
        if (status === "ok") next.delete(id);
        else next.add(id);
      }
      return next;
    });
    setFailedIds((prev) => {
      const next = new Set(prev);
      for (const [id, status] of results) {
        if (status === "ok") next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const applyButton = (
    <Button
      type="button"
      size="sm"
      disabled={Boolean(applyDisabledReason)}
      aria-describedby={applyDisabledReason ? applyHintId : undefined}
      onClick={() => setDialogAction("apply")}
    >
      <Check aria-hidden="true" />
      {fill(s("Apply selected ({count})"), { count: countText(selectedCount) })}
    </Button>
  );

  const rejectButton = (
    <Button
      type="button"
      variant="destructive"
      size="sm"
      disabled={Boolean(rejectDisabledReason)}
      aria-describedby={rejectDisabledReason ? rejectHintId : undefined}
      onClick={() => setDialogAction("reject")}
    >
      <X aria-hidden="true" />
      {fill(s("Reject selected ({count})"), { count: countText(selectedCount) })}
    </Button>
  );

  const selectAllDisabledReason =
    selectable.length === 0 ? s("No pending proposals left to select.") : "";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2">
        {selectAllDisabledReason ? (
          <Tooltip content={selectAllDisabledReason}>
            <span tabIndex={0} className="inline-flex items-center gap-2">
              <Checkbox
                id={selectAllId}
                checked={selectAllState}
                disabled
                aria-describedby={selectAllHintId}
                onCheckedChange={toggleAll}
              />
              <Label htmlFor={selectAllId} className="text-sm text-muted-foreground">
                {fill(s("Select all ({count})"), { count: countText(selectable.length) })}
              </Label>
              <span id={selectAllHintId} className="sr-only">
                {selectAllDisabledReason}
              </span>
            </span>
          </Tooltip>
        ) : (
          <div className="flex items-center gap-2">
            <Checkbox id={selectAllId} checked={selectAllState} onCheckedChange={toggleAll} />
            <Label htmlFor={selectAllId} className="cursor-pointer text-sm">
              {fill(s("Select all ({count})"), { count: countText(selectable.length) })}
            </Label>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {applyDisabledReason ? (
            <>
              <Tooltip content={applyDisabledReason}>
                <span tabIndex={0} className="inline-flex">
                  {applyButton}
                </span>
              </Tooltip>
              <span id={applyHintId} className="sr-only">
                {applyDisabledReason}
              </span>
            </>
          ) : (
            applyButton
          )}
          {rejectDisabledReason ? (
            <>
              <Tooltip content={rejectDisabledReason}>
                <span tabIndex={0} className="inline-flex">
                  {rejectButton}
                </span>
              </Tooltip>
              <span id={rejectHintId} className="sr-only">
                {rejectDisabledReason}
              </span>
            </>
          ) : (
            rejectButton
          )}
        </div>
      </div>

      <ProposalList
        storageKey={PENDING_LIST_KEY}
        proposals={proposals}
        onChange={onChange}
        focusId={focusId}
        focusSeq={focusSeq}
        selection={{
          isSelected: (id) => selectedIds.has(id),
          toggle: toggleOne,
        }}
      />

      {dialogAction ? (
        <ProposalDecisionDialog
          action={dialogAction}
          proposals={selectedProposals}
          onChange={onChange}
          onSettled={handleSettled}
          onClose={() => setDialogAction(null)}
        />
      ) : null}
    </div>
  );
}
