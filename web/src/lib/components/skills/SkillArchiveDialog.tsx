import { useEffect, useState } from "react";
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
import { useSettingsText } from "$lib/i18n/settings";
import { archiveReasonText, skillsApi, type SkillArchivePreview } from "$lib/skills-api";
import { countText, fill } from "$lib/skills-model";
import { Callout } from "./Callout";

/**
 * Loads the archive preview for a watched skill, names the real path, target
 * `archived/` folder, links and pending proposals, refuses when blocked, and
 * archives only after the user confirms.
 */
export function SkillArchiveDialog({
  skill,
  pendingCount,
  onDone,
  onClose,
}: {
  skill: { name: string; path: string };
  pendingCount: number;
  onDone: () => void;
  onClose: () => void;
}) {
  const s = useSettingsText();
  const [preview, setPreview] = useState<SkillArchivePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    void skillsApi.archivePreview({ path: skill.path, action: "archive" }).then((reply) => {
      if (!live) return;
      setLoading(false);
      if (!reply.ok) {
        setError(reply.error);
        return;
      }
      setPreview(reply.data.preview);
    });
    return () => {
      live = false;
    };
  }, [skill.path]);

  async function confirm() {
    setRunning(true);
    setError("");
    const reply = await skillsApi.archiveSkill(skill.path);
    setRunning(false);
    if (reply.ok) {
      onDone();
      onClose();
    } else {
      setError(archiveReasonText(reply.code, reply.error, s));
    }
  }

  const blocked = Boolean(preview?.blocked);

  return (
    <Dialog open onOpenChange={(open) => (open || running ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{fill(s("Archive {name}?"), { name: skill.name })}</DialogTitle>
          <DialogDescription>
            {s(
              "OMMS moves the skill folder into archived/ and renames SKILL.md so no host loads it. You can restore it later."
            )}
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
              {preview.targetDisplay ? (
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-muted-foreground">{s("Archive location")}</dt>
                  <dd className="break-all font-mono" dir="ltr">
                    <bdi>{preview.targetDisplay}</bdi>
                  </dd>
                </div>
              ) : null}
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
                <p>
                  {s(
                    "Other tools that link to this folder lose this skill too. The links work again after a restore."
                  )}
                </p>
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
                        ? "This skill has 1 pending proposal. Applying it while archived marks it stale."
                        : "This skill has {count} pending proposals. Applying them while archived marks them stale."
                    ),
                    { count: countText(pendingCount) }
                  )}
                </p>
              </Callout>
            ) : null}

            {preview.blocked ? (
              <Callout tone="danger">
                <p>
                  {archiveReasonText(
                    preview.blocked,
                    preview.blockedMessage ?? s("This skill cannot be archived."),
                    s
                  )}
                </p>
              </Callout>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <Callout tone="danger">
            <p role="alert">{error}</p>
          </Callout>
        ) : null}

        {running ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader className="size-4 animate-spin" aria-hidden="true" />
            {s("Archiving…")}
          </p>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={running} onClick={onClose}>
            {s("Cancel")}
          </Button>
          <Button
            type="button"
            disabled={loading || running || blocked || !preview}
            onClick={() => void confirm()}
          >
            {s("Archive")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
