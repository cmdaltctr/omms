import { useId, useState } from "react";
import { Loader, Repeat } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import { Tooltip } from "$lib/components/ui/tooltip";
import { useSettingsText } from "$lib/i18n/settings";
import { navigate, ROUTES } from "$lib/router";
import {
  skillsApi,
  type FolderRow,
  type PromotableWorkflow,
  type WorkflowIneligibleReason,
} from "$lib/skills-api";
import { fill } from "$lib/skills-model";
import { PromoteWorkflowDialog } from "$lib/components/skills/PromoteWorkflowDialog";
import type { ProfileItem } from "$lib/types";
import { profileWorkflowId } from "$lib/workflow-id";

const REASON_LABELS: Record<WorkflowIneligibleReason, string> = {
  "pending-validation": "Pending validation",
  "too-few-steps": "Too few steps",
  "low-frequency": "Low frequency",
};

function profileWorkflowReasons(item: ProfileItem): WorkflowIneligibleReason[] {
  const reasons: WorkflowIneligibleReason[] = [];
  if (item.pendingValidation === true) reasons.push("pending-validation");
  const steps = Array.isArray(item.steps)
    ? item.steps.filter((step) => typeof step === "string" && step.trim().length > 0)
    : [];
  if (steps.length < 3) reasons.push("too-few-steps");
  if ((item.frequency || 0) < 2) reasons.push("low-frequency");
  return reasons;
}

/**
 * Co-located "Promote to loop skill" action on User profile workflow cards
 * (ADR-063). Keeps ProfileView.tsx below the 500-line ceiling and opens the
 * shared PromoteWorkflowDialog.
 */
export function WorkflowPromoteAction({
  item,
  onPromote,
}: {
  item: ProfileItem;
  /** Optional override for unit tests; when omitted, opens the shared dialog directly. */
  onPromote?: (item: ProfileItem) => void;
}) {
  const s = useSettingsText();
  const hintId = useId();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [dialogData, setDialogData] = useState<{
    workflow: PromotableWorkflow;
    folders: FolderRow[];
  } | null>(null);

  const reasons = profileWorkflowReasons(item);
  const blocked = reasons.length > 0;
  const blockedReason = blocked
    ? fill(s("This workflow cannot be promoted yet: {reasons}."), {
        reasons: reasons.map((r) => s(REASON_LABELS[r])).join(", "),
      })
    : "";

  async function handleClick() {
    if (blocked) return;
    if (onPromote) {
      onPromote(item);
      return;
    }
    setLoading(true);
    setError("");
    const [wfReply, overviewReply] = await Promise.all([
      skillsApi.workflows({ includeIneligible: true }),
      skillsApi.overview(),
    ]);
    setLoading(false);
    if (!wfReply.ok) {
      setError(wfReply.error);
      return;
    }
    const targetDesc = (item.description || "").trim().toLowerCase();
    const targetSteps = Array.isArray(item.steps)
      ? item.steps.map((step) => step.trim().toLowerCase()).filter(Boolean)
      : [];
    const sameSteps = (steps: readonly string[]) =>
      steps.length === targetSteps.length &&
      steps.every((step, idx) => step.trim().toLowerCase() === targetSteps[idx]);
    // Match on the id of the unredacted text first: the list redacts
    // `<private>` text and secrets, so its descriptions can differ.
    const sourceId = await profileWorkflowId(item.description || "", item.steps ?? []);
    const matched =
      wfReply.data.workflows.find((wf) => wf.id === sourceId) ??
      wfReply.data.workflows.find(
        (wf) => wf.description.trim().toLowerCase() === targetDesc && sameSteps(wf.steps)
      ) ??
      wfReply.data.workflows.find((wf) => wf.description.trim().toLowerCase() === targetDesc);
    if (!matched) {
      setError(s("No promotable profile workflows found."));
      return;
    }
    if (!overviewReply.ok && wfReply.data.folders.length === 0) {
      setError(overviewReply.error);
      return;
    }
    const folders: FolderRow[] = overviewReply.ok
      ? overviewReply.data.folders
      : wfReply.data.folders.map((path) => ({ path, skills: 0, exists: true }));
    setDialogData({ workflow: matched, folders });
  }

  const button = (
    <Button
      type="button"
      variant="outline"
      size="xs"
      disabled={blocked || loading}
      aria-describedby={blockedReason ? hintId : undefined}
      onClick={() => void handleClick()}
    >
      {loading ? (
        <Loader className="size-3 animate-spin" aria-hidden="true" />
      ) : (
        <Repeat className="size-3" aria-hidden="true" />
      )}
      {s("Promote to loop skill")}
    </Button>
  );

  return (
    <>
      <div className="ms-auto flex items-center gap-2">
        {blockedReason ? (
          <>
            <Tooltip content={blockedReason}>
              <span tabIndex={0} className="inline-flex">
                {button}
              </span>
            </Tooltip>
            <span id={hintId} className="sr-only">
              {blockedReason}
            </span>
          </>
        ) : (
          button
        )}
        {loading ? (
          <span role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader className="size-3 animate-spin" aria-hidden="true" />
            {s("Loading workflows…")}
          </span>
        ) : null}
        {error ? (
          <span role="alert" dir="auto" className="text-xs text-destructive-label">
            {error}
          </span>
        ) : null}
      </div>

      {dialogData ? (
        <PromoteWorkflowDialog
          workflow={dialogData.workflow}
          folders={dialogData.folders}
          onPromoted={() => {}}
          onOpenPending={(proposalId) => {
            navigate(`${ROUTES.skills}#skill-proposal-${encodeURIComponent(proposalId)}`);
          }}
          onOpenFolders={() => {
            navigate(`${ROUTES.skills}#skills-section-folders`);
          }}
          onClose={() => setDialogData(null)}
        />
      ) : null}
    </>
  );
}
