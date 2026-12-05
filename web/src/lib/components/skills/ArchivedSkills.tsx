import { useEffect, useRef, useState } from "react";
import { ArchiveRestore, Loader, Trash2 } from "lucide-react";
import { PagedList, usePagedList, type SortOption } from "$lib/components/paged-list";
import { Button } from "$lib/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "$lib/components/ui/dialog";
import { Tooltip } from "$lib/components/ui/tooltip";
import { formatDateOnly } from "$lib/format";
import { useSettingsText } from "$lib/i18n/settings";
import { archiveReasonText, skillsApi, type ArchivedSkillEntry } from "$lib/skills-api";
import { countText, fill } from "$lib/skills-model";
import { Callout, fillBdi } from "./Callout";
import { HuePill } from "./HuePill";
import { RestoreAllDialog } from "./RestoreAllDialog";
import { SkillDeleteDialog } from "./SkillDeleteDialog";

const ARCHIVED_SORTS: readonly SortOption<"archivedAt" | "name", ArchivedSkillEntry>[] = [
  {
    value: "archivedAt",
    label: "Archived date",
    first: "desc",
    compare: (a, b) => (a.archivedAt ?? 0) - (b.archivedAt ?? 0) || a.name.localeCompare(b.name),
    last: (entry) => entry.archivedAt === null,
  },
  {
    value: "name",
    label: "Name",
    first: "asc",
    compare: (a, b) => a.name.localeCompare(b.name),
  },
];

export function RestoreSkillDialog({
  entry,
  onDone,
  onClose,
}: {
  entry: ArchivedSkillEntry;
  onDone: () => void;
  onClose: () => void;
}) {
  const s = useSettingsText();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  async function confirm() {
    setRunning(true);
    setError("");
    const reply = await skillsApi.restoreSkill(entry.id);
    setRunning(false);
    if (reply.ok) {
      onDone();
      onClose();
    } else {
      setError(archiveReasonText(reply.code, reply.error, s));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open || running ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{fillBdi(s("Restore {name}?"), "{name}", entry.name)}</DialogTitle>
          <DialogDescription>
            {fillBdi(
              s("OMMS moves the folder back to {path} and renames SKILL.md.archived to SKILL.md."),
              "{path}",
              entry.originalDisplay,
              "ltr"
            )}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <Callout tone="danger">
            <p role="alert">{error}</p>
          </Callout>
        ) : null}
        {running ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader className="size-4 animate-spin" aria-hidden="true" />
            {s("Restoring…")}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={running} onClick={onClose}>
            {s("Cancel")}
          </Button>
          <Button type="button" disabled={running} onClick={() => void confirm()}>
            {s("Restore")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Archived skills under Watched folders, in the Backups-list row style. Each
 * row carries `id="skill-archived-<index>"` by its place in `entries` so the
 * slash-containing archive id never appears as a DOM id.
 */
export function ArchivedSkills({
  entries,
  loading = false,
  error = "",
  onChanged,
  focusId,
  focusSeq,
}: {
  entries: ArchivedSkillEntry[];
  loading?: boolean;
  error?: string;
  onChanged: () => void;
  focusId?: string | null;
  focusSeq?: number;
}) {
  const s = useSettingsText();
  const [restoring, setRestoring] = useState<ArchivedSkillEntry | null>(null);
  const [deleting, setDeleting] = useState<ArchivedSkillEntry | null>(null);
  const [restoringAll, setRestoringAll] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const restoreAllRef = useRef<HTMLButtonElement>(null);

  const indexById = new Map(entries.map((entry, idx) => [entry.id, idx]));
  const { view, pageItems, sorted } = usePagedList({
    storageKey: "omms-list-archived-skills",
    items: entries,
    sorts: ARCHIVED_SORTS,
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
    <section className="space-y-3" aria-label={s("Archived skills")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          ref={headingRef}
          tabIndex={-1}
          className="text-subsection-title font-semibold outline-none"
        >
          {s("Archived skills")}
        </h3>
        {entries.length > 0 ? (
          <Button
            ref={restoreAllRef}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRestoringAll(true)}
          >
            <ArchiveRestore aria-hidden="true" />
            {s("Restore all")}
          </Button>
        ) : null}
      </div>
      {error ? (
        <Callout tone="danger">
          <p role="alert">{error}</p>
        </Callout>
      ) : null}
      {loading && entries.length === 0 ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader className="size-4 animate-spin" aria-hidden="true" />
          {s("Loading archived skills…")}
        </p>
      ) : entries.length === 0 && !error ? (
        <p className="text-sm text-muted-foreground">{s("No archived skills.")}</p>
      ) : entries.length > 0 ? (
        <PagedList
          view={view}
          totalLabel={fill(s(view.total === 1 ? "{count} skill" : "{count} skills"), {
            count: view.total,
          })}
        >
          <ul className="space-y-3" aria-label={s("Archived skills")}>
            {pageItems.map((entry) => {
              const rowIndex = indexById.get(entry.id) ?? 0;
              return (
                <li
                  key={entry.id}
                  id={`skill-archived-${rowIndex}`}
                  className="flex scroll-mt-4 flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-words text-sm font-semibold">
                        <bdi>{entry.name}</bdi>
                      </p>
                      {entry.group ? (
                        <HuePill
                          label={fill(s("In group {name}"), { name: entry.group })}
                          colourKey={entry.group}
                        />
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {s("Was in")}{" "}
                      <bdi dir="ltr" className="break-all font-mono">
                        {entry.originalDisplay}
                      </bdi>
                      {" · "}
                      {entry.byHand || entry.archivedAt === null
                        ? s("Archived by hand")
                        : fill(s("Archived {date}"), { date: formatDateOnly(entry.archivedAt) })}
                      {" · "}
                      {fill(s(entry.files === 1 ? "{count} file" : "{count} files"), {
                        count: countText(entry.files),
                      })}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setRestoring(entry)}
                    >
                      <ArchiveRestore aria-hidden="true" />
                      {s("Restore")}
                    </Button>
                    <Tooltip content={s("Delete permanently")}>
                      <Button
                        type="button"
                        variant="destructive"
                        size="icon-sm"
                        aria-label={fill(s("Delete {name} permanently"), { name: entry.name })}
                        onClick={() => setDeleting(entry)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </Tooltip>
                  </div>
                </li>
              );
            })}
          </ul>
        </PagedList>
      ) : null}
      {restoring ? (
        <RestoreSkillDialog
          entry={restoring}
          onDone={onChanged}
          onClose={() => setRestoring(null)}
        />
      ) : null}
      {restoringAll ? (
        <RestoreAllDialog
          onDone={onChanged}
          onClose={() => setRestoringAll(false)}
          onCloseAutoFocus={(event) => {
            // Restoring everything removes the button; the heading keeps the reader's place.
            if (restoreAllRef.current?.isConnected) return;
            event.preventDefault();
            headingRef.current?.focus();
          }}
        />
      ) : null}
      {deleting ? (
        <SkillDeleteDialog
          target={{ kind: "archived", id: deleting.id, name: deleting.name }}
          onDone={onChanged}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </section>
  );
}
