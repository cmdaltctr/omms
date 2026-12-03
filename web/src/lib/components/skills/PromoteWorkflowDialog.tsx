import { useEffect, useId, useState } from "react";
import { ArrowRight, ChevronDown, ChevronUp, Loader, Sparkles, Workflow } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "$lib/components/ui/dialog";
import { Input } from "$lib/components/ui/input";
import { Label } from "$lib/components/ui/label";
import { Select } from "$lib/components/ui/select";
import { useI18n } from "$lib/i18n/index";
import { useSettingsText } from "$lib/i18n/settings";
import { workflowMetricsText } from "$lib/i18n/workflow-metrics";
import { ROUTES } from "$lib/routes";
import {
  folderDisplay,
  skillsApi,
  workflowReasonText,
  type FolderRow,
  type PromotableWorkflow,
  type Proposal,
  type WorkflowPreviewData,
} from "$lib/skills-api";
import { Callout } from "./Callout";
import { DisabledHint } from "./DisabledHint";
import { HuePill } from "./HuePill";
import { LoopContractChecklist } from "./LoopContractChecklist";

const SKILL_NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** A refusal is kept as its code and server text, and translated when it is shown. */
type Failure = { code: string; error: string };

export interface PromoteWorkflowDialogProps {
  workflow: PromotableWorkflow;
  folders: readonly FolderRow[];
  onPromoted: (proposal: Proposal) => void;
  onOpenPending: (proposalId: string) => void;
  onOpenFolders?: () => void;
  onClose: () => void;
}

/**
 * Shared preview-and-confirm dialog for promoting a profile workflow into a
 * pending 4-part loop-ready SKILL.md proposal (ADR-061, ADR-062, ADR-063).
 */
export function PromoteWorkflowDialog({
  workflow,
  folders,
  onPromoted,
  onOpenPending,
  onOpenFolders,
  onClose,
}: PromoteWorkflowDialogProps) {
  const s = useSettingsText();
  const nameId = useId();
  const folderId = useId();
  const retriesId = useId();
  const modeId = useId();
  const submitHintId = useId();
  const previewHintId = useId();
  const cancelHintId = useId();
  const fieldHintId = useId();
  const folderHintId = useId();
  const { language } = useI18n();

  const [name, setName] = useState(workflow.suggestedName);
  const [folder, setFolder] = useState(folders[0]?.path ?? "");
  const [maxRetriesText, setMaxRetriesText] = useState("3");
  const [mode, setMode] = useState<"offline" | "model">("offline");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [preview, setPreview] = useState<WorkflowPreviewData | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewFailure, setPreviewFailure] = useState<Failure | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitFailure, setSubmitFailure] = useState<Failure | null>(null);
  const [created, setCreated] = useState<Proposal | null>(null);

  const trimmedName = name.trim();
  const nameValid = SKILL_NAME_PATTERN.test(trimmedName);
  const trimmedRetries = maxRetriesText.trim();
  const parsedRetries = /^\d+$/.test(trimmedRetries) ? Number(trimmedRetries) : Number.NaN;
  const retriesValid = Number.isInteger(parsedRetries) && parsedRetries >= 1 && parsedRetries <= 10;
  const maxRetries = retriesValid ? parsedRetries : 3;
  const hasFolder = Boolean(folder);

  useEffect(() => {
    if (!folder && folders[0]?.path) setFolder(folders[0].path);
  }, [folder, folders]);

  useEffect(() => {
    if (!nameValid || !retriesValid || !hasFolder) {
      setPreview(null);
      setPreviewLoading(false);
      setPreviewFailure(null);
      return;
    }
    let cancelled = false;
    setPreview(null);
    setPreviewLoading(true);
    setPreviewFailure(null);
    void skillsApi
      .previewWorkflow({
        workflow: workflow.id,
        folder,
        name: trimmedName,
        maxRetries,
      })
      .then((reply) => {
        if (cancelled) return;
        setPreviewLoading(false);
        if (reply.ok) {
          setPreview(reply.data);
          setPreviewFailure(null);
        } else {
          setPreview(null);
          setPreviewFailure({ code: reply.code, error: reply.error });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [workflow.id, folder, trimmedName, maxRetries, nameValid, retriesValid, hasFolder]);

  async function confirmPromote() {
    if (!nameValid || !retriesValid || !hasFolder) return;
    setSubmitting(true);
    setSubmitFailure(null);
    const reply = await skillsApi.promoteWorkflow({
      workflow: workflow.id,
      folder,
      name: trimmedName,
      maxRetries,
      useModel: mode === "model",
    });
    setSubmitting(false);
    if (reply.ok) {
      setCreated(reply.data.proposal);
      onPromoted(reply.data.proposal);
    } else {
      setSubmitFailure({ code: reply.code, error: reply.error });
    }
  }

  const previewError = previewFailure
    ? workflowReasonText(previewFailure.code, previewFailure.error, s)
    : "";
  const submitError = submitFailure
    ? workflowReasonText(submitFailure.code, submitFailure.error, s)
    : "";
  // With no current preview a part is unchecked (null), never passed.
  const parts = preview && !previewLoading ? preview.contract.parts : null;

  const previewReady =
    Boolean(preview && preview.contract.valid) && !previewLoading && !previewError;
  const canSubmit =
    !submitting && !created && nameValid && retriesValid && hasFolder && previewReady;
  const savingHint = submitting ? s("Saving…") : "";
  // Fields disabled while saving, and the folder picker with no watched folders, say why.
  const fieldHint = savingHint;
  const folderHint =
    savingHint ||
    (folders.length === 0
      ? s("Add a watched folder in Watched folders before promoting a workflow.")
      : "");
  const disabledSubmitReason = created
    ? ""
    : submitting
      ? savingHint
      : !hasFolder
        ? s("Add a watched folder in Watched folders before promoting a workflow.")
        : !nameValid
          ? s("Lower-case letters, digits and single hyphens only.")
          : !retriesValid
            ? s("Enter a whole number between 1 and 10.")
            : previewLoading
              ? s("Loading preview…")
              : previewError ||
                (preview?.contract.missing.includes("too-large")
                  ? s("The generated SKILL.md is larger than 100 KB.")
                  : !preview?.contract.valid
                    ? s("4-part loop contract")
                    : "");
  // The same reason the Create button gives explains why there is no preview to show yet.
  const previewHint = preview ? "" : disabledSubmitReason;
  const Chevron = previewOpen ? ChevronUp : ChevronDown;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
    >
      <DialogContent
        showCloseButton={!submitting}
        className="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-2xl"
      >
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <Workflow className="size-4 shrink-0" aria-hidden="true" />
            <span>{s("Promote to loop skill")}</span>
          </DialogTitle>
          <DialogDescription>
            {s(
              "Create a pending 4-part loop-ready SKILL.md proposal. No file is written until you apply it in Pending proposals."
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pe-1">
          <div className="space-y-2 rounded-lg border border-border bg-muted p-3">
            <p className="break-words text-sm font-medium" dir="auto">
              <bdi>{workflow.description}</bdi>
            </p>
            <p className="text-xs text-muted-foreground">
              {workflowMetricsText({ ...workflow, steps: workflow.steps.length }, language, s)}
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

          {folders.length === 0 ? (
            <Callout tone="warning">
              <p>{s("Add a watched folder in Watched folders before promoting a workflow.")}</p>
              {onOpenFolders ? (
                <a
                  href={`${ROUTES.skills}#skills-section-folders`}
                  className="underline"
                  onClick={(event) => {
                    event.preventDefault();
                    onClose();
                    onOpenFolders();
                  }}
                >
                  {s("Open Watched folders")}
                </a>
              ) : null}
            </Callout>
          ) : null}

          {!created ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor={nameId}>{s("Skill name")}</Label>
                  <Input
                    id={nameId}
                    dir="ltr"
                    value={name}
                    disabled={submitting}
                    aria-describedby={fieldHint ? fieldHintId : undefined}
                    onChange={(event) => setName(event.target.value)}
                  />
                  {!nameValid ? (
                    <p role="alert" className="text-xs text-destructive-label">
                      {s("Lower-case letters, digits and single hyphens only.")}
                    </p>
                  ) : null}
                </div>

                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor={folderId}>{s("Folder for the new skill")}</Label>
                  <DisabledHint hint={folderHint} id={folderHintId} className="flex w-full">
                    <Select
                      id={folderId}
                      value={folder}
                      valueDir="ltr"
                      disabled={submitting || folders.length === 0}
                      aria-describedby={folderHint ? folderHintId : undefined}
                      onChange={(event) => setFolder(event.target.value)}
                      className="w-full"
                    >
                      {folders.map((item) => (
                        <option key={item.path} value={item.path}>
                          {folderDisplay(item)}
                        </option>
                      ))}
                    </Select>
                  </DisabledHint>
                </div>

                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor={retriesId}>{s("Max retries")}</Label>
                  <Input
                    id={retriesId}
                    dir="ltr"
                    type="number"
                    min={1}
                    max={10}
                    value={maxRetriesText}
                    disabled={submitting}
                    aria-describedby={fieldHint ? fieldHintId : undefined}
                    onChange={(event) => setMaxRetriesText(event.target.value)}
                  />
                  {!retriesValid ? (
                    <p role="alert" className="text-xs text-destructive-label">
                      {s("Enter a whole number between 1 and 10.")}
                    </p>
                  ) : null}
                </div>

                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor={modeId}>{s("Generation mode")}</Label>
                  <Select
                    id={modeId}
                    value={mode}
                    disabled={submitting}
                    aria-describedby={fieldHint ? fieldHintId : undefined}
                    onChange={(event) =>
                      setMode(event.target.value === "model" ? "model" : "offline")
                    }
                    className="w-full"
                  >
                    <option value="offline">{s("Deterministic (offline, no model call)")}</option>
                    <option value="model">{s("Refine with External API")}</option>
                  </Select>
                </div>
              </div>

              {fieldHint ? (
                <span id={fieldHintId} className="sr-only">
                  {fieldHint}
                </span>
              ) : null}

              {mode === "offline" ? (
                <p className="text-xs text-muted-foreground">
                  {s("No model call. Saves a pending proposal only.")}
                </p>
              ) : (
                <Callout tone="info">
                  <p>
                    {s(
                      "Workflow details will be sent to the configured External API model and may incur cost before saving the pending proposal."
                    )}
                  </p>
                </Callout>
              )}

              <div className="space-y-2 rounded-lg border border-border bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{s("4-part loop contract")}</span>
                  <DisabledHint hint={previewHint} id={previewHintId}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={!preview}
                      aria-expanded={previewOpen}
                      aria-describedby={previewHint ? previewHintId : undefined}
                      onClick={() => setPreviewOpen((open) => !open)}
                    >
                      <Chevron aria-hidden="true" />
                      {s(previewOpen ? "Hide preview" : "Show preview")}
                    </Button>
                  </DisabledHint>
                </div>
                <LoopContractChecklist parts={parts} />
                {previewLoading ? (
                  <p
                    role="status"
                    className="flex items-center gap-2 text-xs text-muted-foreground"
                  >
                    <Loader className="size-3.5 animate-spin" aria-hidden="true" />
                    {s("Loading preview…")}
                  </p>
                ) : null}
                {previewError ? (
                  <p role="alert" dir="auto" className="text-xs text-destructive-label">
                    {previewError}
                  </p>
                ) : null}
                {previewOpen && preview ? (
                  <pre
                    dir="ltr"
                    className="max-h-64 overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-xs whitespace-pre-wrap break-words"
                  >
                    {preview.content}
                  </pre>
                ) : null}
              </div>
            </>
          ) : (
            <Callout tone="info">
              <p role="status">
                {s("Saved pending proposal {id} for {name}. No file changed yet.")
                  .split(/(\{id\}|\{name\})/)
                  .map((part, idx) =>
                    part === "{id}" ? (
                      <bdi key={idx} dir="ltr" className="font-mono">
                        {created.id}
                      </bdi>
                    ) : part === "{name}" ? (
                      <bdi key={idx} dir="ltr" className="font-mono">
                        {created.skillName}
                      </bdi>
                    ) : (
                      part
                    )
                  )}
              </p>
            </Callout>
          )}
        </div>

        {/* Outside the scrolling body, so a long preview cannot push these out of view. */}
        <div data-slot="promote-status" className="shrink-0 space-y-1 empty:hidden">
          {submitting ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader className="size-4 animate-spin" aria-hidden="true" />
              {s(mode === "model" ? "Refining with External API…" : "Creating pending proposal…")}
            </p>
          ) : null}
          {submitError ? (
            <p role="alert" dir="auto" className="text-sm text-destructive-label">
              {submitError}
            </p>
          ) : null}
        </div>

        <DialogFooter className="shrink-0 flex flex-wrap gap-2 border-t border-border pt-3">
          {created ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                {s("Close")}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onClose();
                  onOpenPending(created.id);
                }}
              >
                <ArrowRight className="rtl:-scale-x-100" aria-hidden="true" />
                {s("Review in Pending proposals")}
              </Button>
            </>
          ) : (
            <>
              <DisabledHint hint={savingHint} id={cancelHintId}>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submitting}
                  aria-describedby={savingHint ? cancelHintId : undefined}
                  onClick={onClose}
                >
                  {s("Cancel")}
                </Button>
              </DisabledHint>
              <DisabledHint hint={disabledSubmitReason} id={submitHintId}>
                <Button
                  type="button"
                  size="sm"
                  disabled={!canSubmit}
                  aria-describedby={disabledSubmitReason ? submitHintId : undefined}
                  onClick={() => void confirmPromote()}
                >
                  <Sparkles aria-hidden="true" />
                  {s("Create pending proposal")}
                </Button>
              </DisabledHint>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
