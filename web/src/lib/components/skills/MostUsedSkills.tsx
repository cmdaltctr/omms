import { PagedList, usePaging, type SortOption } from "$lib/components/paged-list";
import { useSettingsText } from "$lib/i18n/settings";
import type { FolderRow, SkillRow } from "$lib/skills-api";
import { fill } from "$lib/skills-model";
import type { MostUsedRow } from "$lib/skills-most-used";
import { SkillList } from "./SkillList";

// Paging needs one sort; the rows arrive in rank order and the toolbar hides the menu.
const RANK_ORDER: readonly SortOption<"rank", MostUsedRow>[] = [
  { value: "rank", label: "Most used", first: "asc", compare: (a, b) => a.rank - b.rank },
];

/**
 * The Most used list: used skills in rank order whatever the sort menu of the
 * ranked list says, paged like it. Rows keep the rank they had before the name
 * filter, so "(7)" always means the seventh most used skill.
 */
export function MostUsedSkills({
  rows,
  folders,
  query,
  folderFilter = "",
  onOpen,
}: {
  rows: MostUsedRow[];
  folders: FolderRow[];
  query: string;
  folderFilter?: string;
  onOpen: (skill: SkillRow) => void;
}) {
  const s = useSettingsText();
  const view = usePaging({
    storageKey: "omms-list-most-used-skills",
    total: rows.length,
    sorts: RANK_ORDER,
    resetKey: `${folderFilter}|${query.trim().toLowerCase()}`,
  });
  const page = rows.slice(Math.max(0, view.from - 1), view.to);
  const bySkill = new Map(page.map((row) => [row.skill, row]));
  return (
    <PagedList
      view={{ ...view, sorts: [] }}
      totalLabel={fill(s(view.total === 1 ? "{count} skill" : "{count} skills"), {
        count: view.total,
      })}
    >
      <SkillList
        skills={page.map((row) => row.skill)}
        folders={folders}
        rankOf={(skill) => bySkill.get(skill)}
        onOpen={onOpen}
      />
    </PagedList>
  );
}
