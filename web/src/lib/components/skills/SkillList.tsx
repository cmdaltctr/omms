import { PagedList, usePagedList } from "$lib/components/paged-list";
import { useI18n } from "$lib/i18n";
import { useSettingsText } from "$lib/i18n/settings";
import { formatDate } from "$lib/format";
import type { FolderRow, SkillRow } from "$lib/skills-api";
import { countText, fill } from "$lib/skills-model";
import type { ModifiedFilter } from "$lib/skills-modified";
import { usesLine, type MostUsedRow } from "$lib/skills-most-used";
import { SKILL_SORTS } from "$lib/skills-sorts";
import { cn } from "$lib/utils";
import { HuePill } from "./HuePill";
import { ModifiedMark } from "./ModifiedMark";
import { SkillInfo } from "./SkillInfo";

/** The folder that holds a skill: the watched folder whose path starts its path. */
export function folderOf(
  skill: Pick<SkillRow, "path">,
  folders: readonly FolderRow[]
): string | null {
  if (!skill.path) return null;
  const home = folders
    .filter((folder) => skill.path!.startsWith(folder.path))
    .sort((a, b) => b.path.length - a.path.length)[0];
  return home?.path ?? null;
}

/**
 * Skill rows. Each row opens one skill without repeating its watched-folder
 * path. The "i" button sits outside the row button, at the end of the name
 * line, so no button holds another. `rankOf` turns the rows into the Most used
 * list: a rank label before the name and the share of calls in the line below.
 */
export function SkillList({
  skills,
  folders = [],
  rankOf,
  onOpen,
}: {
  skills: SkillRow[];
  folders?: FolderRow[];
  rankOf?: (skill: SkillRow) => MostUsedRow | undefined;
  onOpen: (skill: SkillRow) => void;
}) {
  const s = useSettingsText();
  const { language } = useI18n();
  return (
    <ul className="space-y-3">
      {skills.map((skill) => {
        const ranked = rankOf?.(skill);
        return (
          <li key={skill.path ?? `name:${skill.name}`} className="relative">
            <button
              type="button"
              onClick={() => onOpen(skill)}
              className="w-full min-w-0 cursor-pointer space-y-1.5 rounded-xl border border-border bg-card px-3 py-2.5 text-start transition-colors duration-150 hover:bg-interactive-hover focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span
                className={cn("flex flex-wrap items-center gap-2 pe-7", skill.modified && "ps-6")}
              >
                {ranked ? (
                  <span className="text-sm font-semibold tabular-nums text-muted-foreground">
                    ({ranked.rank})
                  </span>
                ) : null}
                <span className="min-w-0 break-words text-sm font-semibold">
                  <bdi>{skill.name}</bdi>
                </span>
                {skill.suggested ? <HuePill label={s("Suggested")} colourKey="Suggested" /> : null}
                <HuePill
                  label={s(skill.mode === "manual" ? "Manual" : "Automatic")}
                  colourKey={skill.mode}
                />
                {skill.notInWatchedFolder ? (
                  <HuePill label={s("Not in a watched folder")} colourKey="not-watched" />
                ) : null}
              </span>
              {ranked ? (
                <span className="block text-xs text-muted-foreground">
                  {usesLine(skill.uses, ranked.total, language, s)}
                </span>
              ) : (
                <span className="block text-xs text-muted-foreground">
                  {s("Uses")} {countText(skill.uses)} · {s("Failed turns")}{" "}
                  {countText(skill.failedTurns)} · {s("Attention")} {skill.attention.toFixed(2)} ·{" "}
                  {s("Last use")} {skill.lastUsedAt ? formatDate(skill.lastUsedAt) : s("Never")}
                </span>
              )}
            </button>
            {skill.modified && skill.lastAppliedAt !== null ? (
              <ModifiedMark at={skill.lastAppliedAt} className="absolute start-3 top-3" />
            ) : null}
            <SkillInfo skill={skill} folders={folders} className="absolute end-2 top-2" />
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The ranked skills, sorted in the browser and paged five to a page. A new
 * name filter, folder filter or modified filter returns the list to page 1.
 */
export function RankedSkills({
  skills,
  folders,
  query,
  modifiedFilter = "all",
  folderFilter = "",
  onOpen,
}: {
  skills: SkillRow[];
  folders: FolderRow[];
  query: string;
  modifiedFilter?: ModifiedFilter;
  folderFilter?: string;
  onOpen: (skill: SkillRow) => void;
}) {
  const s = useSettingsText();
  const { view, pageItems } = usePagedList({
    storageKey: "omms-list-skills",
    items: skills,
    sorts: SKILL_SORTS,
    resetKey: `${modifiedFilter}|${folderFilter}|${query.trim().toLowerCase()}`,
  });
  return (
    <PagedList
      view={view}
      totalLabel={fill(s(view.total === 1 ? "{count} skill" : "{count} skills"), {
        count: view.total,
      })}
    >
      <SkillList skills={pageItems} folders={folders} onOpen={onOpen} />
    </PagedList>
  );
}
