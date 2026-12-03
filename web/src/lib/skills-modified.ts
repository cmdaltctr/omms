import type { FolderRow, SkillRow } from "./skills-api";

/**
 * Which ranked skills show: every one, the ones used in the ranking window
 * (most used first), the ones no applied proposal changed, the ones one did,
 * the ones marked Suggested, or the ones unused in the chosen Activity range.
 */
export type ModifiedFilter =
  "all" | "most-used" | "not-modified" | "modified" | "suggested" | "unused";
export const MODIFIED_FILTERS: readonly ModifiedFilter[] = [
  "all",
  "most-used",
  "not-modified",
  "modified",
  "suggested",
  "unused",
];
export const MODIFIED_FILTER_KEY = "omms-skills-modified-filter";
export const FOLDER_FILTER_KEY = "omms-skills-folder-filter";

export function modifiedCounts(
  skills: readonly Pick<SkillRow, "modified" | "suggested" | "uses">[],
  unused = 0
): Record<ModifiedFilter, number> {
  const modified = skills.filter((skill) => skill.modified).length;
  const suggested = skills.filter((skill) => skill.suggested).length;
  return {
    all: skills.length,
    "most-used": skills.filter((skill) => skill.uses > 0).length,
    "not-modified": skills.length - modified,
    modified,
    suggested,
    unused,
  };
}

export function applyModifiedFilter(skills: SkillRow[], filter: ModifiedFilter): SkillRow[] {
  if (filter === "all" || filter === "unused") return skills;
  if (filter === "most-used") return skills.filter((skill) => skill.uses > 0);
  if (filter === "suggested") return skills.filter((skill) => skill.suggested);
  return skills.filter((skill) => skill.modified === (filter === "modified"));
}

/** The saved folder filter, or `""` (All folders) when missing or no longer watched. */
export function readFolderFilter(folders: readonly Pick<FolderRow, "path">[]): string {
  try {
    const raw = localStorage.getItem(FOLDER_FILTER_KEY) ?? "";
    return raw && folders.some((folder) => folder.path === raw) ? raw : "";
  } catch {
    return "";
  }
}

export function saveFolderFilter(folder: string): void {
  try {
    if (folder) localStorage.setItem(FOLDER_FILTER_KEY, folder);
    else localStorage.removeItem(FOLDER_FILTER_KEY);
  } catch {
    // Private mode or blocked site data; the choice lasts for this visit.
  }
}

/** The saved choice. Blocked storage or an unknown value gives All. */
export function readModifiedFilter(): ModifiedFilter {
  try {
    const raw = localStorage.getItem(MODIFIED_FILTER_KEY);
    return MODIFIED_FILTERS.find((filter) => filter === raw) ?? "all";
  } catch {
    return "all";
  }
}

export function saveModifiedFilter(filter: ModifiedFilter): void {
  try {
    localStorage.setItem(MODIFIED_FILTER_KEY, filter);
  } catch {
    // Private mode or blocked site data; the choice lasts for this visit.
  }
}
