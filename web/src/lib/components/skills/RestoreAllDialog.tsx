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
import { archiveReasonText } from "$lib/skills-api";
import {
  skillsArchiveApi,
  type RestoreAllPreview,
  type RestoreRefusal,
} from "$lib/skills-archive-api";
import { fill } from "$lib/skills-model";
import { BulkConfirmButton, BulkSkillRows, BulkWait } from "./BulkArchiveParts";
import { Callout } from "./Callout";
import { DisabledHint } from "./DisabledHint";

function refusedList(
  heading: string,
  refused: readonly RestoreRefusal[],
  s: (key: string) => string
) {
  if (refused.length === 0) return null;
  return (
    <Callout tone="warning">
      <p>{heading}</p>
      <ul className="list-disc space-y-1 ps-4 text-xs">
        {refused.map((item) => (
          <li key={item.id}>
            <bdi className="font-medium">{item.name}</bdi>
            {": "}
            {archiveReasonText(item.code, item.message, s)}
          </li>
        ))}
      </ul>
    </Callout>
  );
}

/**
 * Restore all: previews every archived skill with the folder it goes back to and
 * any skill that cannot go back, and restores them only after Confirm. `onDone`
 * reloads the page; the dialog stays open on the result until the reader closes it.
 */
export function RestoreAllDialog({
  onDone,
  onClose,
  onCloseAutoFocus,
}: {
  onDone: () => void;
  onClose: () => void;
  /** Lets the page move focus when the button that opened the dialog is gone. */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const s = useSettingsText();
  const hintId = useId();
  const cancelHintId = useId();
  const [preview, setPreview] = useState<RestoreAllPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ restored: number; refused: RestoreRefusal[] } | null>(null);

  useEffect(() => {
    let live = true;
    void skillsArchiveApi.restoreAllPreview().then((reply) => {
      if (!live) return;
      setLoading(false);
      if (reply.ok) setPreview(reply.data);
      else setError(archiveReasonText(reply.code, reply.error, s));
    });
    return () => {
      live = false;
    };
    // The preview loads once when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function confirm() {
    setRunning(true);
    setError("");
    const reply = await skillsArchiveApi.restoreAllConfirm();
    setRunning(false);
    if (!reply.ok) {
      setError(archiveReasonText(reply.code, reply.error, s));
      return;
    }
    setDone({ restored: reply.data.restored, refused: reply.data.refused ?? [] });
    onDone();
  }

  const skills = preview?.skills ?? [];
  const count = skills.length;
  const busyText = s("Restoring…");
  const hint = loading
    ? s("Loading preview…")
    : !preview
      ? error || s("Preview unavailable.")
      : count === 0
        ? s("No archived skill can be restored.")
        : "";

  return (
    <Dialog open onOpenChange={(open) => (open || running ? undefined : onClose())}>
      <DialogContent className="sm:max-w-xl" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>{s("Restore all archived skills?")}</DialogTitle>
          <DialogDescription>
            {s(
              "OMMS moves each archived skill folder back to where it was and renames SKILL.md.archived to SKILL.md."
            )}
          </DialogDescription>
        </DialogHeader>

        {loading ? <BulkWait text={s("Loading preview…")} /> : null}

        {preview && !done ? (
          <div className="space-y-3 text-sm">
            {count > 0 ? (
              <BulkSkillRows
                rows={skills.map((row) => ({ name: row.name, path: row.id, target: row.target }))}
                label={fill(
                  s(count === 1 ? "{count} skill to restore" : "{count} skills to restore"),
                  { count }
                )}
              />
            ) : (preview.refused ?? []).length === 0 ? (
              <p className="text-muted-foreground">{s("No archived skill can be restored.")}</p>
            ) : null}
            {refusedList(s("These skills cannot be restored."), preview.refused ?? [], s)}
          </div>
        ) : null}

        {done ? (
          <div className="space-y-3 text-sm">
            <p role="status">
              {fill(
                s(done.restored === 1 ? "Restored {count} skill." : "Restored {count} skills."),
                {
                  count: done.restored,
                }
              )}
            </p>
            {refusedList(s("These skills were not restored."), done.refused, s)}
          </div>
        ) : null}

        {error ? (
          <Callout tone="danger">
            <p role="alert">{error}</p>
          </Callout>
        ) : null}

        {running ? <BulkWait text={busyText} /> : null}

        <DialogFooter>
          {done ? (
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
                    ? fill(s(count === 1 ? "Restore {count} skill" : "Restore {count} skills"), {
                        count,
                      })
                    : s("Restore all")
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
