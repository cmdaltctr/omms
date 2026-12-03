import { firstSummaryLine } from "$lib/proposal-decisions";
import {
  folderDisplay,
  type ArchivedSkillEntry,
  type FolderRow,
  type ProposalSummary,
  type SkillRow,
} from "$lib/skills-api";
import { folderOf } from "$lib/components/skills/SkillList";

export type SkillsSearchData = {
  skills: readonly SkillRow[];
  pending: readonly ProposalSummary[];
  recent: readonly ProposalSummary[];
  folders: readonly FolderRow[];
  archived: readonly ArchivedSkillEntry[];
};

export type SkillsSearchKind = "skill" | "pending" | "recent" | "folder" | "archived";

export type SkillsSearchResult =
  | { kind: "skill"; key: string; title: string; detail: string; skill: SkillRow }
  | { kind: "pending"; key: string; title: string; detail: string; proposal: ProposalSummary }
  | { kind: "recent"; key: string; title: string; detail: string; proposal: ProposalSummary }
  | { kind: "folder"; key: string; title: string; detail: string; folder: FolderRow; index: number }
  | {
      kind: "archived";
      key: string;
      title: string;
      detail: string;
      entry: ArchivedSkillEntry;
      index: number;
    };

const MAX_RESULTS = 20;

const includes = (haystack: string | null | undefined, needle: string) =>
  Boolean(haystack && haystack.toLowerCase().includes(needle));

/**
 * Case-insensitive search across the five kinds on the Skills page: skills,
 * pending proposals, recent proposals, watched folders and archived skills.
 * Returns at most 20 hits, grouped in that order and sorted by name within
 * each group.
 */
export function searchSkillsPage(query: string, data: SkillsSearchData): SkillsSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const folderDisplayByPath = new Map(data.folders.map((f) => [f.path, folderDisplay(f)]));

  const skillHits: SkillsSearchResult[] = data.skills
    .map((skill) => {
      const folderPath = folderOf(skill, data.folders);
      const display = folderPath ? (folderDisplayByPath.get(folderPath) ?? folderPath) : "";
      return { skill, display };
    })
    .filter(({ skill, display }) => includes(skill.name, needle) || includes(display, needle))
    .sort((a, b) => a.skill.name.localeCompare(b.skill.name))
    .map(({ skill, display }) => ({
      kind: "skill",
      key: `skill:${skill.path ?? skill.name}`,
      title: skill.name,
      detail: display || "Not in a watched folder",
      skill,
    }));

  const pendingHits: SkillsSearchResult[] = data.pending
    .filter((p) => includes(p.skillName, needle) || includes(p.summary, needle))
    .sort((a, b) => a.skillName.localeCompare(b.skillName) || a.id.localeCompare(b.id))
    .map((proposal) => ({
      kind: "pending",
      key: `pending:${proposal.id}`,
      title: proposal.skillName,
      detail: firstSummaryLine(proposal.summary) || "Pending",
      proposal,
    }));

  const recentHits: SkillsSearchResult[] = data.recent
    .filter((p) => includes(p.skillName, needle) || includes(p.summary, needle))
    .sort((a, b) => a.skillName.localeCompare(b.skillName) || a.id.localeCompare(b.id))
    .map((proposal) => ({
      kind: "recent",
      key: `recent:${proposal.id}`,
      title: proposal.skillName,
      detail: firstSummaryLine(proposal.summary) || proposal.state,
      proposal,
    }));

  const folderHits: SkillsSearchResult[] = data.folders
    .map((folder, index) => ({ folder, index, display: folderDisplay(folder) }))
    .filter(({ folder, display }) => includes(display, needle) || includes(folder.path, needle))
    .sort((a, b) => a.display.localeCompare(b.display))
    .map(({ folder, index, display }) => ({
      kind: "folder",
      key: `folder:${folder.path}`,
      title: display,
      detail: folder.path,
      folder,
      index,
    }));

  const archivedHits: SkillsSearchResult[] = data.archived
    .map((entry, index) => ({ entry, index }))
    .filter(
      ({ entry }) =>
        includes(entry.name, needle) ||
        includes(entry.originalDisplay, needle) ||
        includes(entry.archiveDisplay, needle)
    )
    .sort((a, b) => a.entry.name.localeCompare(b.entry.name))
    .map(({ entry, index }) => ({
      kind: "archived",
      key: `archived:${entry.id}`,
      title: entry.name,
      detail: entry.originalDisplay,
      entry,
      index,
    }));

  return [...skillHits, ...pendingHits, ...recentHits, ...folderHits, ...archivedHits].slice(
    0,
    MAX_RESULTS
  );
}
