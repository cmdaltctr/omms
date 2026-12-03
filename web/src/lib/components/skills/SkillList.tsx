import { PagedList, usePagedList } from "$lib/components/paged-list";
import { useSettingsText } from "$lib/i18n/settings";
import { formatDate } from "$lib/format";
import type { FolderRow, SkillRow } from "$lib/skills-api";
import { countText, fill } from "$lib/skills-model";
import type { ModifiedFilter } from "$lib/skills-modified";
import { SKILL_SORTS } from "$lib/skills-sorts";
import { cn } from "$lib/utils";
import { HuePill } from "./HuePill";
import { ModifiedMark } from "./ModifiedMark";

/** The folder that holds a skill: the watched folder whose path starts its path. */
export function folderOf(skill: SkillRow, folders: readonly FolderRow[]): string | null {
  if (!skill.path) return null;
  const home = folders
    .filter((folder) => skill.path!.startsWith(folder.path))
    .sort((a, b) => b.path.length - a.path.length)[0];
  return home?.path ?? null;
}

/** Skill rows. Each row opens one skill without repeating its watched-folder path. */
export function SkillList({
  skills,
  onOpen,
}: {
  skills: SkillRow[];
  folders?: FolderRow[];
  onOpen: (skill: SkillRow) => void;
}) {
  const s = useSettingsText();
  return (
    <ul className="space-y-3">
      {skills.map((skill) => {
        return (
          <li key={skill.path ?? `name:${skill.name}`} className="relative">
            <button
              type="button"
              onClick={() => onOpen(skill)}
              className="w-full min-w-0 cursor-pointer space-y-1.5 rounded-xl border border-border bg-card px-3 py-2.5 text-start transition-colors duration-150 hover:bg-interactive-hover focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className={cn("flex flex-wrap items-center gap-2", skill.modified && "ps-6")}>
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
              <span className="block text-xs text-muted-foreground">
                {s("Uses")} {countText(skill.uses)} · {s("Failed turns")}{" "}
                {countText(skill.failedTurns)} · {s("Attention")} {skill.attention.toFixed(2)} ·{" "}
                {s("Last use")} {skill.lastUsedAt ? formatDate(skill.lastUsedAt) : s("Never")}
              </span>
            </button>
            {skill.modified && skill.lastAppliedAt !== null ? (
              <ModifiedMark at={skill.lastAppliedAt} className="absolute start-3 top-3" />
            ) : null}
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
