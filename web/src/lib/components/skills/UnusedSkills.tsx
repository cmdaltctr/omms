import { PagedList, usePagedList, type SortOption } from "$lib/components/paged-list";
import { useSettingsText } from "$lib/i18n/settings";
import type { FolderRow, SkillRow } from "$lib/skills-api";
import { fill } from "$lib/skills-model";
import { BulkArchiveButtons, type BulkKind } from "./BulkArchiveButtons";
import { RefreshSkillsButton } from "./RefreshSkillsButton";
import { UnusedSkillRow, type UnusedSkillRowData } from "./UnusedSkillRow";

const UNUSED_SORTS: readonly SortOption<"name" | "lastUsed", UnusedSkillRowData>[] = [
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
 * behind a typed-name confirmation dialog. Lock keeps a skill out of the bulk
 * archive buttons, which act on the range the list covers.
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
  onLockChanged,
  onBulk,
  onRefreshed,
}: {
  skills: UnusedSkillRowData[];
  folders: FolderRow[];
  period: string;
  lastDays: boolean;
  query?: string;
  folderFilter?: string;
  onOpen: (skill: SkillRow) => void;
  onArchive: (skill: SkillRow) => void;
  onDelete: (skill: SkillRow) => void;
  onLockChanged: () => void;
  onBulk: (kind: BulkKind) => void;
  onRefreshed?: () => void;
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {query.trim() || folderFilter
            ? s("No unused skill matches this filter.")
            : lastDays
              ? s("Every watched skill was used in the last 30 days.")
              : fill(s("Every watched skill was used in {period}."), { period })}
        </p>
        {onRefreshed ? <RefreshSkillsButton onRefreshed={onRefreshed} /> : null}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* The header row wraps, so buttons for the whole list can sit beside the line. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {fill(s("Watched skills with no recorded use in {period}."), {
            period: lastDays ? s("the last 30 days") : period,
          })}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <BulkArchiveButtons skills={skills} onBulk={onBulk} />
          {onRefreshed ? <RefreshSkillsButton onRefreshed={onRefreshed} /> : null}
        </div>
      </div>
      <PagedList
        view={view}
        totalLabel={fill(s(view.total === 1 ? "{count} skill" : "{count} skills"), {
          count: view.total,
        })}
      >
        <ul className="space-y-3" aria-label={s("Unused skills")}>
          {pageItems.map((skill) => (
            <UnusedSkillRow
              key={skill.path ?? skill.name}
              skill={skill}
              folders={folders}
              onOpen={onOpen}
              onArchive={onArchive}
              onDelete={onDelete}
              onLockChanged={onLockChanged}
            />
          ))}
        </ul>
      </PagedList>
    </div>
  );
}
