import { translateSettings } from "$lib/i18n/settings";
import { selectedSection } from "./page-sections";

/** The six chip sections on the Skills page, in page order. */
export const SKILLS_CHIP_SECTIONS = [
  { id: "skills-section-ranked", title: "Skills" },
  { id: "skills-section-pending", title: "Pending proposals" },
  { id: "skills-section-recent", title: "Recent proposals" },
  { id: "skills-section-ideas", title: "Ideas" },
  { id: "skills-section-folders", title: "Watched folders" },
  { id: "skills-section-recording", title: "Recording" },
] as const;

export type SkillsChipSectionId = (typeof SKILLS_CHIP_SECTIONS)[number]["id"];

/** Activity plus the six chip sections, in page order, for the sidebar Skills tree. */
export const SKILLS_SECTIONS = [
  { id: "skills-section-activity", title: "Activity" },
  ...SKILLS_CHIP_SECTIONS,
] as const;

export type SkillsSectionId = (typeof SKILLS_SECTIONS)[number]["id"];

/**
 * The Skills chip selected by `path`. `#skills-section-activity` is not a chip,
 * so it keeps `last` (the previously selected chip).
 */
export function selectedSkillsSection(
  path: string,
  last: SkillsChipSectionId = "skills-section-ranked"
): SkillsChipSectionId {
  const hash = path.includes("#") ? path.slice(path.indexOf("#") + 1) : "";
  if (hash === "skills-section-activity") return last;
  if (hash.startsWith("skill-proposal-")) return "skills-section-pending";
  return selectedSection(path, SKILLS_CHIP_SECTIONS, "skills-section-ranked");
}

/** The sidebar links under Skills, labelled in the chosen language. */
export const skillsSections = (language: "en" | "zh" | "ar") =>
  SKILLS_SECTIONS.map((section) => ({
    id: section.id,
    label: translateSettings(section.title, language),
  }));
