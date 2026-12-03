import { useState } from "react";
import { Check, Loader, X } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "$lib/components/ui/dialog";
import { ScrollArea } from "$lib/components/ui/scroll-area";
import { arabicCount } from "$lib/i18n/arabic-count";
import { useI18n } from "$lib/i18n/index";
import { useSettingsText } from "$lib/i18n/settings";
import { firstSummaryLine, markStale, replyProblem } from "$lib/proposal-decisions";
import { skillsApi, type ProposalSummary } from "$lib/skills-api";
import { countText, fill, summaryOf } from "$lib/skills-model";
import { HuePill } from "./HuePill";

export type ProposalDecisionAction = "apply" | "reject";

type RowResult = { status: "ok"; label: string } | { status: "failed"; error: string };

/**
 * Confirmation and sequential runner for single and bulk Apply / Reject
 * decisions (ADR-060). Runs one proposal at a time in list order so writes
 * never race, updates each succeeded card through `onChange`, closes when all
 * succeed and stays open when any fails.
 */
export function ProposalDecisionDialog({
  action,
  proposals,
  onChange,
  onSettled,
  onClose,
}: {
  action: ProposalDecisionAction;
  proposals: readonly ProposalSummary[];
  onChange: (next: ProposalSummary) => void;
  onSettled?: (results: ReadonlyMap<string, "ok" | "failed">) => void;
  onClose: () => void;
}) {
  const s = useSettingsText();
  const { language } = useI18n();
  // Snapshot the list on open so parent state updates from `onChange` never remove rows mid-run.
  const [items] = useState<readonly ProposalSummary[]>(() => [...proposals]);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [progress, setProgress] = useState("");
  const [results, setResults] = useState<ReadonlyMap<string, RowResult>>(() => new Map());

  const total = items.length;
  const titleKey = action === "apply" ? "Apply {count} proposals?" : "Reject {count} proposals?";
  const arabicTitle = language === "ar" ? arabicCount(titleKey, total) : undefined;
  const title =
    arabicTitle ??
    (action === "apply"
      ? fill(s(total === 1 ? "Apply 1 proposal?" : "Apply {count} proposals?"), {
          count: countText(total),
        })
      : fill(s(total === 1 ? "Reject 1 proposal?" : "Reject {count} proposals?"), {
          count: countText(total),
        }));
  const description =
    action === "apply"
      ? s("OMMS writes each change to its SKILL.md file. You can undo each one later.")
      : s("Rejected proposals move to Recent proposals. A reject cannot be undone.");

  const confirmLabel =
    action === "apply"
      ? total === 1
        ? s("Apply")
        : fill(s("Apply {count}"), { count: countText(total) })
      : total === 1
        ? s("Reject")
        : fill(s("Reject {count}"), { count: countText(total) });

  async function run() {
    setRunning(true);
    const nextResults = new Map<string, RowResult>();
    const summaryMap = new Map<string, "ok" | "failed">();
    let failed = 0;

    for (let i = 0; i < items.length; i += 1) {
      const proposal = items[i]!;
      setProgress(
        fill(
          s(
            action === "apply"
              ? "Applying {current} of {total}…"
              : "Rejecting {current} of {total}…"
          ),
          {
            current: countText(i + 1),
            total: countText(items.length),
          }
        )
      );
      const reply =
        action === "apply"
          ? await skillsApi.apply(proposal.id)
          : await skillsApi.reject(proposal.id);

      if (reply.ok) {
        nextResults.set(proposal.id, {
          status: "ok",
          label: s(action === "apply" ? "Applied" : "Rejected"),
        });
        summaryMap.set(proposal.id, "ok");
        onChange(summaryOf(reply.data.proposal));
      } else {
        failed += 1;
        const problem = replyProblem(reply.code, reply.error);
        nextResults.set(proposal.id, { status: "failed", error: s(problem.message) });
        summaryMap.set(proposal.id, "failed");
        if (problem.reload) {
          void skillsApi.proposal(proposal.id).then((fresh) => {
            if (fresh.ok) onChange(summaryOf(fresh.data.proposal));
          });
        }
        if (reply.code === "stale") {
          onChange(markStale(proposal, Date.now()));
        }
      }
      setResults(new Map(nextResults));
    }

    setRunning(false);
    setProgress("");
    setFinished(true);
    onSettled?.(summaryMap);
    if (failed === 0) onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => (open || running ? undefined : onClose())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-64 rounded-lg border border-border bg-muted/40">
          <ul className="divide-y divide-border p-2">
            {items.map((proposal) => {
              const line = firstSummaryLine(proposal.summary);
              const result = results.get(proposal.id);
              return (
                <li key={proposal.id} className="space-y-1.5 py-2 first:pt-1 last:pb-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 break-words text-sm font-semibold">
                      <bdi>{proposal.skillName}</bdi>
                    </span>
                    <HuePill
                      label={s(proposal.kind === "new" ? "New skill" : "Improvement")}
                      colourKey={proposal.kind}
                    />
                    {proposal.added > 0 || proposal.removed > 0 ? (
                      <span
                        dir="ltr"
                        className="inline-flex w-fit items-center gap-1 rounded-[7px] border border-border bg-background px-1.5 font-mono text-xs tabular-nums leading-5"
                      >
                        <span className="text-status-success">+{proposal.added}</span>
                        <span className="text-destructive-label">−{proposal.removed}</span>
                      </span>
                    ) : null}
                  </div>
                  {line ? (
                    <p className="truncate text-xs text-muted-foreground" dir="auto">
                      {line}
                    </p>
                  ) : null}
                  {result ? (
                    result.status === "ok" ? (
                      <p className="text-xs font-medium text-status-success">{result.label}</p>
                    ) : (
                      <p role="alert" className="text-xs text-destructive-label">
                        {result.error}
                      </p>
                    )
                  ) : null}
                </li>
              );
            })}
          </ul>
        </ScrollArea>

        {running && progress ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader className="size-4 animate-spin" aria-hidden="true" />
            {progress}
          </p>
        ) : null}

        <DialogFooter>
          {finished ? (
            <Button type="button" onClick={onClose}>
              {s("Close")}
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" disabled={running} onClick={onClose}>
                {s("Cancel")}
              </Button>
              <Button
                type="button"
                variant={action === "reject" ? "destructive" : "default"}
                disabled={running}
                onClick={() => void run()}
              >
                {action === "apply" ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
                {confirmLabel}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
