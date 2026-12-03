import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowRight, Loader, Repeat } from "lucide-react";
import { PagedList, usePagedList } from "$lib/components/paged-list";
import { Button } from "$lib/components/ui/button";
import { Checkbox } from "$lib/components/ui/checkbox";
import { Label } from "$lib/components/ui/label";
import { Tooltip } from "$lib/components/ui/tooltip";
import { arabicCount } from "$lib/i18n/arabic-count";
import { useI18n } from "$lib/i18n/index";
import { useSettingsText } from "$lib/i18n/settings";
import {
  skillsApi,
  type FolderRow,
  type PromotableWorkflow,
  type Proposal,
  type WorkflowIneligibleReason,
} from "$lib/skills-api";
import { countText, fill } from "$lib/skills-model";
import { WORKFLOW_SORTS } from "$lib/skills-sorts";
import { HuePill } from "./HuePill";
import { PromoteWorkflowDialog } from "./PromoteWorkflowDialog";

export const WORKFLOW_IDEAS_LIST_KEY = "omms-list-workflow-ideas";

const REASON_LABELS: Record<WorkflowIneligibleReason, string> = {
  "pending-validation": "Pending validation",
  "too-few-steps": "Too few steps",
  "low-frequency": "Low frequency",
};

export function WorkflowIdeaRow({
  workflow,
  onPromote,
  onOpenPending,
}: {
  workflow: PromotableWorkflow;
  onPromote: (wf: PromotableWorkflow) => void;
  onOpenPending: (proposalId: string) => void;
}) {
  const s = useSettingsText();
  const blockedId = useId();
  const reasonLabels = workflow.ineligibleReasons.map((reason) => s(REASON_LABELS[reason]));
  const blockedReason = workflow.eligible
    ? ""
    : fill(s("This workflow cannot be promoted yet: {reasons}."), {
        reasons: reasonLabels.join(", "),
      });

  const promoteButton = (
    <Button
      type="button"
      size="sm"
      disabled={!workflow.eligible}
      aria-describedby={blockedReason ? blockedId : undefined}
      onClick={() => onPromote(workflow)}
    >
      <Repeat aria-hidden="true" />
      {s("Promote to loop skill")}
    </Button>
  );

  return (
    <li className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-3">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="min-w-0 break-words text-sm font-semibold" dir="auto">
            <bdi>{workflow.description}</bdi>
          </h4>
          {workflow.eligible ? (
            <HuePill label={s("Ready")} colourKey="ready" />
          ) : (
            reasonLabels.map((label) => <HuePill key={label} label={label} colourKey={label} />)
          )}
          {workflow.existingProposalId ? (
            <HuePill label={s("Proposal waiting")} colourKey="pending" />
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          {fill(s("{runs} runs · {steps} steps · {confidence}% confidence · readiness {score}"), {
            runs: countText(workflow.frequency),
            steps: countText(workflow.steps.length),
            confidence: Math.round(workflow.confidence * 100),
            score: workflow.readinessScore.toFixed(2),
          })}
        </p>
        {workflow.matchedSkills.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">{s("Matched skills")}:</span>
            {workflow.matchedSkills.map((skill) => (
              <HuePill key={skill} label={skill} colourKey={skill} />
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {blockedReason ? (
          <>
            <Tooltip content={blockedReason}>
              <span tabIndex={0} className="inline-flex">
                {promoteButton}
              </span>
            </Tooltip>
            <span id={blockedId} className="sr-only">
              {blockedReason}
            </span>
          </>
        ) : (
          promoteButton
        )}

        {workflow.existingProposalId ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenPending(workflow.existingProposalId!)}
          >
            <ArrowRight className="rtl:-scale-x-100" aria-hidden="true" />
            {s("Review waiting proposal")}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/**
 * Ranked promotable profile workflows rendered inside Skills -> Ideas
 * (`#skills-section-ideas`, ADR-063). Always available when an active profile
 * exists, even while turn recording is off.
 */
export function WorkflowLoopIdeas({
  folders,
  onPromoted,
  onOpenPending,
  onOpenFolders,
}: {
  folders: readonly FolderRow[];
  onPromoted: (proposal: Proposal) => void;
  onOpenPending: (proposalId: string) => void;
  onOpenFolders?: () => void;
}) {
  const s = useSettingsText();
  const { language } = useI18n();
  const toggleId = useId();
  const [includeIneligible, setIncludeIneligible] = useState(false);
  const [workflows, setWorkflows] = useState<PromotableWorkflow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [promoting, setPromoting] = useState<PromotableWorkflow | null>(null);
  const latestRequest = useRef(0);
  // The filter the shown rows were loaded with, or null before the first load.
  const loadedFilter = useRef<boolean | null>(null);

  const load = useCallback(async () => {
    const requestId = ++latestRequest.current;
    setLoading(true);
    const reply = await skillsApi.workflows({ includeIneligible });
    if (requestId !== latestRequest.current) return;
    setLoading(false);
    if (reply.ok) {
      loadedFilter.current = includeIneligible;
      setWorkflows(reply.data.workflows);
      setError("");
    } else {
      // A failed refresh keeps its rows; rows from another filter would not match the checkbox.
      if (loadedFilter.current !== includeIneligible) {
        loadedFilter.current = null;
        setWorkflows([]);
      }
      setError(reply.error);
    }
  }, [includeIneligible]);

  useEffect(() => {
    void load();
  }, [load]);

  const { view, pageItems } = usePagedList({
    storageKey: WORKFLOW_IDEAS_LIST_KEY,
    items: workflows,
    sorts: WORKFLOW_SORTS,
    resetKey: String(includeIneligible),
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-subsection-title font-semibold">{s("From profile workflows")}</h3>
        <div className="flex items-center gap-2">
          <Checkbox
            id={toggleId}
            checked={includeIneligible}
            onCheckedChange={(checked) => setIncludeIneligible(checked === true)}
          />
          <Label htmlFor={toggleId} className="cursor-pointer text-xs text-muted-foreground">
            {s("Show ineligible workflows")}
          </Label>
        </div>
      </div>

      <p className="max-w-3xl text-sm text-muted-foreground">
        {s(
          "Turn validated recurring workflows from your user profile into loop-ready SKILL.md proposals. Offline generation needs no external API and works even while turn recording is off."
        )}
      </p>

      {loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader className="size-4 animate-spin" aria-hidden="true" />
          {s("Loading workflows…")}
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive-label">
          {error}
        </p>
      ) : null}

      {!loading && !error && workflows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {s("No promotable profile workflows found.")}
        </p>
      ) : null}

      {!loading && workflows.length > 0 ? (
        <PagedList
          view={view}
          totalLabel={
            (language === "ar" ? arabicCount("{count} workflows", view.total) : undefined) ??
            fill(s(view.total === 1 ? "{count} workflow" : "{count} workflows"), {
              count: view.total,
            })
          }
        >
          <ul className="space-y-3">
            {pageItems.map((workflow) => (
              <WorkflowIdeaRow
                key={workflow.id}
                workflow={workflow}
                onPromote={setPromoting}
                onOpenPending={onOpenPending}
              />
            ))}
          </ul>
        </PagedList>
      ) : null}

      {promoting ? (
        <PromoteWorkflowDialog
          workflow={promoting}
          folders={folders}
          onPromoted={(proposal) => {
            onPromoted(proposal);
            void load();
          }}
          onOpenPending={onOpenPending}
          onOpenFolders={onOpenFolders}
          onClose={() => setPromoting(null)}
        />
      ) : null}
    </div>
  );
}
