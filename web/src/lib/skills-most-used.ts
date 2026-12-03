import { arabicCount } from "./i18n/arabic-count";
import type { SkillRow } from "./skills-api";
import { countText, fill } from "./skills-model";

/** One row of the Most used list: its place among used skills and the uses of all of them. */
export type MostUsedRow = { rank: number; skill: SkillRow; total: number };

/**
 * The skills used at least once in the ranking window, most used first, then
 * by name, numbered from 1. `total` is the uses of every skill in the list, so
 * each row can show its share of calls.
 */
export function mostUsed(skills: readonly SkillRow[]): MostUsedRow[] {
  const total = skills.reduce((sum, skill) => sum + skill.uses, 0);
  return skills
    .filter((skill) => skill.uses > 0)
    .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name))
    .map((skill, index) => ({ rank: index + 1, skill, total }));
}

/** Rows whose name holds the text, ignoring case. Each row keeps the rank it had before. */
export function filterMostUsed(rows: readonly MostUsedRow[], query: string): MostUsedRow[] {
  const needle = query.trim().toLowerCase();
  return needle ? rows.filter((row) => row.skill.name.toLowerCase().includes(needle)) : [...rows];
}

/** The share as a whole percent, or "<1%" when it is above zero and below one percent. */
export function shareText(uses: number, total: number): string {
  const percent = total > 0 ? (uses / total) * 100 : 0;
  if (percent > 0 && percent < 1) return "<1%";
  return `${Math.round(percent)}%`;
}

/**
 * "N uses · P% of calls" in the page language. Arabic counted nouns change form
 * with the number, so that part comes from the Arabic count table.
 */
export function usesLine(
  uses: number,
  total: number,
  language: string,
  t: (message: string) => string
): string {
  const arabic = language === "ar" ? arabicCount("{count} uses", uses) : undefined;
  const count =
    arabic ?? fill(t(uses === 1 ? "{count} use" : "{count} uses"), { count: countText(uses) });
  return fill(t("{uses} · {share} of calls"), { uses: count, share: shareText(uses, total) });
}
