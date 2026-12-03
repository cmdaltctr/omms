import { useEffect, useId, useState } from "react";
import { Button } from "$lib/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "$lib/components/ui/dialog";
import { useSettingsText } from "$lib/i18n/settings";
import { skillsArchiveApi } from "$lib/skills-archive-api";
import {
  bulkReasonText,
  type ArchiveAllPreview,
  type BulkResult,
  type BulkScope,
} from "$lib/skills-bulk-archive";
import { fill } from "$lib/skills-model";
import { BulkConfirmButton, BulkSkillRows, BulkSkipped, BulkWait } from "./BulkArchiveParts";
import { BulkResultSummary } from "./BulkResultSummary";
import { Callout } from "./Callout";
import { DisabledHint } from "./DisabledHint";

type Failure = { code: string; message: string };

/**
 * Archive all: previews every unlocked unused skill the list shows, with its target
 * folder, the locked count and any refusal, and moves them only after Confirm. Then
 * it shows what moved and what stayed. `onDone` reloads the list; this dialog stays
 * open until the reader closes it.
 */
export function ArchiveAllDialog({
  scope,
  onDone,
  onClose,
}: {
  scope: BulkScope;
  onDone: () => void;
  onClose: () => void;
}) {
  const s = useSettingsText();
  const hintId = useId();
  const cancelHintId = useId();
  const [preview, setPreview] = useState<ArchiveAllPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const [results, setResults] = useState<BulkResult[] | null>(null);

  useEffect(() => {
    let live = true;
    void skillsArchiveApi.archiveAllPreview(scope).then((reply) => {
      if (!live) return;
      setLoading(false);
      if (reply.ok) setPreview(reply.data);
      else setError({ code: reply.code, message: reply.error });
    });
    return () => {
      live = false;
    };
    // The scope is fixed when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function confirm() {
    if (!preview) return;
    setRunning(true);
    setError(null);
    const reply = await skillsArchiveApi.archiveAllConfirm(scope, preview.skills);
    setRunning(false);
    if (!reply.ok) {
      setError({ code: reply.code, message: reply.error });
      return;
    }
    setResults(reply.data.results);
    onDone();
  }

  const count = preview?.skills.length ?? 0;
  const errorText = error ? bulkReasonText(error.code, error.message, s) : "";
  // While the request runs the blocked buttons still say why.
  const busyText = s("Archiving…");
  const hint = loading
    ? s("Loading preview…")
    : !preview
      ? errorText || s("Preview unavailable.")
      : count === 0
        ? s("No unlocked unused skill to archive.")
        : "";

  return (
    <Dialog open onOpenChange={(open) => (open || running ? undefined : onClose())}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{s("Archive all unused skills?")}</DialogTitle>
          <DialogDescription>
            {s(
              "OMMS moves each skill folder into archived/ and renames its SKILL.md so no host loads it. Locked skills stay. You can restore each skill later."
            )}
          </DialogDescription>
        </DialogHeader>

        {loading ? <BulkWait text={s("Loading preview…")} /> : null}

        {preview && !results ? (
          <div className="space-y-3 text-sm">
            {count > 0 ? (
              <BulkSkillRows
                rows={preview.skills}
                label={fill(
                  s(count === 1 ? "{count} skill to archive" : "{count} skills to archive"),
                  {
                    count,
                  }
                )}
              />
            ) : null}
            <BulkSkipped locked={preview.locked} refused={preview.refused} />
          </div>
        ) : null}

        {results ? <BulkResultSummary results={results} /> : null}

        {errorText ? (
          <Callout tone="danger">
            <p role="alert">{errorText}</p>
          </Callout>
        ) : null}

        {running ? <BulkWait text={busyText} /> : null}

        <DialogFooter>
          {results ? (
            <Button type="button" onClick={onClose}>
              {s("Close")}
            </Button>
          ) : (
            <>
              <DisabledHint hint={running ? busyText : ""} id={cancelHintId}>
                <Button
                  type="button"
                  variant="outline"
                  disabled={running}
                  aria-describedby={running ? cancelHintId : undefined}
                  onClick={onClose}
                >
                  {s("Cancel")}
                </Button>
              </DisabledHint>
              <BulkConfirmButton
                label={
                  preview
                    ? fill(s(count === 1 ? "Archive {count} skill" : "Archive {count} skills"), {
                        count,
                      })
                    : s("Archive all")
                }
                hint={running ? busyText : hint}
                hintId={hintId}
                busy={running}
                onClick={() => void confirm()}
              />
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
