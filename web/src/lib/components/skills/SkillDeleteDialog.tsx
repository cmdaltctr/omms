import { useEffect, useId, useState } from "react";
import { Loader } from "lucide-react";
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
import { Tooltip } from "$lib/components/ui/tooltip";
import { useSettingsText } from "$lib/i18n/settings";
import { archiveReasonText, skillsApi, type SkillArchivePreview } from "$lib/skills-api";
import { countText, fill } from "$lib/skills-model";
import { Callout, fillBdi } from "./Callout";

export type DeleteSkillTarget =
  { kind: "skill"; name: string; path: string } | { kind: "archived"; name: string; id: string };

/**
 * Deletes a skill folder permanently after showing the preview and requiring
 * the user to type the exact skill name (web/CLAUDE.md rule). For non-archived
 * skills, offers **Archive instead** to switch to the reversible archive dialog.
 */
export function SkillDeleteDialog({
  target,
  pendingCount = 0,
  onArchiveInstead,
  onDone,
  onClose,
}: {
  target: DeleteSkillTarget;
  pendingCount?: number;
  onArchiveInstead?: () => void;
  onDone: () => void;
  onClose: () => void;
}) {
  const s = useSettingsText();
  const reasonId = useId();
  const [preview, setPreview] = useState<SkillArchivePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [typed, setTyped] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  const targetKind = target.kind;
  const targetPath = target.kind === "skill" ? target.path : undefined;
  const targetId = target.kind === "archived" ? target.id : undefined;

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    const req =
      targetKind === "archived"
        ? { id: targetId, action: "delete" as const }
        : { path: targetPath, action: "delete" as const };
    void skillsApi.archivePreview(req).then((reply) => {
      if (!live) return;
      setLoading(false);
      if (!reply.ok) {
        setError({ code: reply.code, message: reply.error });
        return;
      }
      setPreview(reply.data.preview);
    });
    return () => {
      live = false;
    };
  }, [targetKind, targetPath, targetId]);

  async function confirm() {
    setRunning(true);
    setError(null);
    const req =
      target.kind === "archived"
        ? { id: target.id, confirm: typed }
        : { path: target.path, confirm: typed };
    const reply = await skillsApi.deleteSkill(req);
    setRunning(false);
    if (reply.ok) {
      onDone();
      onClose();
    } else {
      setError({ code: reply.code, message: reply.error });
    }
  }

  const expectedName = preview?.name ?? target.name;
  const blocked = Boolean(preview?.blocked);
  const matches = typed === expectedName;
  const errorText = error ? archiveReasonText(error.code, error.message, s) : "";
  const blockedText = preview?.blocked
    ? archiveReasonText(
        preview.blocked,
        preview.blockedMessage ?? s("This skill cannot be deleted."),
        s
      )
    : "";
  const disabledReason = running
    ? ""
    : loading
      ? s("Loading preview…")
      : blocked
        ? blockedText
        : !preview
          ? errorText || s("Preview unavailable.")
          : !matches
            ? fill(s("Type {name} to confirm permanent deletion."), { name: expectedName })
            : "";

  return (
    <Dialog open onOpenChange={(open) => (open || running ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {fillBdi(s("Delete {name} permanently?"), "{name}", expectedName)}
          </DialogTitle>
          <DialogDescription>
            {s("This removes the skill folder and its files for good. This cannot be undone.")}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader className="size-4 animate-spin" aria-hidden="true" />
            {s("Loading preview…")}
          </p>
        ) : null}

        {preview ? (
          <div className="space-y-3 text-sm">
            <dl className="space-y-1.5 rounded-lg border border-border bg-muted p-3 text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted-foreground">{s("Folder")}</dt>
                <dd className="break-all font-mono" dir="ltr">
                  <bdi>{preview.display}</bdi>
                </dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted-foreground">{s("Files")}</dt>
                <dd className="tabular-nums">
                  {fill(s(preview.files === 1 ? "{count} file" : "{count} files"), {
                    count: countText(preview.files),
                  })}
                </dd>
              </div>
            </dl>

            {preview.linkDisplays.length > 0 ? (
              <Callout tone="warning">
                <p>{s("Other tools that link to this folder lose this skill too.")}</p>
                <ul className="list-disc ps-4 font-mono text-xs" dir="ltr">
                  {preview.linkDisplays.map((link) => (
                    <li key={link} className="break-all">
                      <bdi>{link}</bdi>
                    </li>
                  ))}
                </ul>
              </Callout>
            ) : null}

            {pendingCount > 0 ? (
              <Callout tone="info">
                <p>
                  {fill(
                    s(
                      pendingCount === 1
                        ? "This skill has 1 pending proposal. It cannot apply once the skill is deleted."
                        : "This skill has {count} pending proposals. They cannot apply once the skill is deleted."
                    ),
                    { count: countText(pendingCount) }
                  )}
                </p>
              </Callout>
            ) : null}

            {preview.blocked ? (
              <Callout tone="danger">
                <p>{blockedText}</p>
              </Callout>
            ) : (
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">
                  {fillBdi(s("Type {name} to confirm permanent deletion."), "{name}", expectedName)}
                </p>
                <Input
                  value={typed}
                  disabled={running}
                  dir="ltr"
                  aria-label={s("Type the skill name to confirm")}
                  placeholder={expectedName}
                  onChange={(event) => setTyped(event.target.value)}
                />
              </div>
            )}
          </div>
        ) : null}

        {errorText ? (
          <Callout tone="danger">
            <p role="alert">{errorText}</p>
          </Callout>
        ) : null}

        {running ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader className="size-4 animate-spin" aria-hidden="true" />
            {s("Deleting…")}
          </p>
        ) : null}

        <DialogFooter className="flex-wrap gap-2">
          {target.kind === "skill" && onArchiveInstead ? (
            <Button type="button" variant="outline" disabled={running} onClick={onArchiveInstead}>
              {s("Archive instead")}
            </Button>
          ) : null}
          <Button type="button" variant="outline" disabled={running} onClick={onClose}>
            {s("Cancel")}
          </Button>
          {disabledReason ? (
            <Tooltip content={disabledReason}>
              <span tabIndex={0} className="inline-flex">
                <Button type="button" variant="destructive" disabled aria-describedby={reasonId}>
                  {s("Delete for good")}
                </Button>
                <span id={reasonId} className="sr-only">
                  {disabledReason}
                </span>
              </span>
            </Tooltip>
          ) : (
            <Button
              type="button"
              variant="destructive"
              disabled={running}
              onClick={() => void confirm()}
            >
              {s("Delete for good")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
