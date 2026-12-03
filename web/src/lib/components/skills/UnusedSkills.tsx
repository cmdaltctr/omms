import { Archive, Trash2 } from "lucide-react";
import { PagedList, usePagedList, type SortOption } from "$lib/components/paged-list";
import { Button } from "$lib/components/ui/button";
import { Tooltip } from "$lib/components/ui/tooltip";
import { formatDateOnly } from "$lib/format";
import { useSettingsText } from "$lib/i18n/settings";
import { folderDisplay, type FolderRow, type SkillRow } from "$lib/skills-api";
import { fill } from "$lib/skills-model";
import { folderOf } from "./SkillList";

const UNUSED_SORTS: readonly SortOption<"name" | "lastUsed", SkillRow>[] = [
  { value: "name", label: "Name", first: "asc", compare: (a, b) => a.name.localeCompare(b.name) },
  {
    value: "lastUsed",
    label: "Last used",
    first: "desc",
    compare: (a, b) => (a.lastUsedAt ?? 0) - (b.lastUsedAt ?? 0) || a.name.localeCompare(b.name),
    last: (s) => s.lastUsedAt === null,
  },
];

/**
 * Watched skills with no recorded use in the chosen Activity range, in the
 * Backups-list row style. Archive is the safe default; Delete is icon-only
 * behind a typed-name confirmation dialog.
 */
export function UnusedSkills({
  skills,
  folders,
  period,
  lastDays,
  query = "",
  folderFilter = "",
  onOpen,
  onArchive,
  onDelete,
}: {
  skills: SkillRow[];
  folders: FolderRow[];
  period: string;
  lastDays: boolean;
  query?: string;
  folderFilter?: string;
  onOpen: (skill: SkillRow) => void;
  onArchive: (skill: SkillRow) => void;
  onDelete: (skill: SkillRow) => void;
}) {
  const s = useSettingsText();
  const { view, pageItems } = usePagedList({
    storageKey: "omms-list-unused-skills",
    items: skills,
    sorts: UNUSED_SORTS,
    resetKey: `${folderFilter}|${query.trim().toLowerCase()}`,
  });

  if (skills.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {query.trim() || folderFilter
          ? s("No unused skill matches this filter.")
          : lastDays
            ? s("Every watched skill was used in the last 30 days.")
            : fill(s("Every watched skill was used in {period}."), { period })}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {fill(s("Watched skills with no recorded use in {period}."), {
          period: lastDays ? s("the last 30 days") : period,
        })}
      </p>
      <PagedList
        view={view}
        totalLabel={fill(s(view.total === 1 ? "{count} skill" : "{count} skills"), {
          count: view.total,
        })}
      >
        <ul className="space-y-3" aria-label={s("Unused skills")}>
          {pageItems.map((skill) => {
            const folderPath = folderOf(skill, folders);
            const matchedFolder = folders.find((f) => f.path === folderPath);
            const display = matchedFolder ? folderDisplay(matchedFolder) : folderPath;
            return (
              <li
                key={skill.path ?? skill.name}
                className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto max-w-full justify-start whitespace-normal break-words p-0 text-start text-sm font-semibold text-foreground"
                    onClick={() => onOpen(skill)}
                  >
                    <bdi>{skill.name}</bdi>
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    {display ? (
                      <>
                        <bdi dir="ltr" className="font-mono">
                          {display}
                        </bdi>
                        {" · "}
                      </>
                    ) : null}
                    {skill.lastUsedAt
                      ? fill(s("Last use {date}"), { date: formatDateOnly(skill.lastUsedAt) })
                      : s("Never used")}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onArchive(skill)}
                  >
                    <Archive aria-hidden="true" />
                    {s("Archive")}
                  </Button>
                  <Tooltip content={s("Delete")}>
                    <Button
                      type="button"
                      variant="destructive"
                      size="icon-sm"
                      aria-label={fill(s("Delete {name}"), { name: skill.name })}
                      onClick={() => onDelete(skill)}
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
    </div>
  );
}
