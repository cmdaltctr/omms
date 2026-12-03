import { useState } from "react";
import { Input } from "$lib/components/ui/input";
import { Select } from "$lib/components/ui/select";
import { useSettingsText } from "$lib/i18n/settings";
import { SkillLearningSection } from "$lib/components/settings/SkillLearningSection";
import { dateContext } from "$lib/format";
import { DEFAULT_RANGE, periodName, type ActivityRange } from "$lib/skill-activity";
import {
  folderDisplay,
  type ArchivedSkillEntry,
  type ProposalSummary,
  type SkillActivity,
  type SkillRow,
  type SkillsOverview,
} from "$lib/skills-api";
import { filterSkills } from "$lib/skills-model";
import { applyModifiedFilter, modifiedCounts, type ModifiedFilter } from "$lib/skills-modified";
import { rangeDays, type BulkScope } from "$lib/skills-bulk-archive";
import { filterMostUsed, mostUsed } from "$lib/skills-most-used";
import type { SkillsChipSectionId } from "$lib/skills-sections";
import { ArchiveAllDialog } from "./ArchiveAllDialog";
import { ArchivedSkills } from "./ArchivedSkills";
import { AutoArchiveDialog } from "./AutoArchiveDialog";
import type { BulkKind } from "./BulkArchiveButtons";
import { ModifiedFilterControl } from "./ModifiedFilterControl";
import { PendingProposals } from "./PendingProposals";
import { ProposalList, RECENT_LIST_KEY } from "./ProposalList";
import { RecordPast } from "./RecordPast";
import { SkillArchiveDialog } from "./SkillArchiveDialog";
import { SkillDeleteDialog } from "./SkillDeleteDialog";
import { SkillFolders } from "./SkillFolders";
import { SkillIdeas } from "./SkillIdeas";
import { WorkflowLoopIdeas } from "./WorkflowLoopIdeas";
import { MostUsedSkills } from "./MostUsedSkills";
import { folderOf, RankedSkills } from "./SkillList";
import { UnusedSkills } from "./UnusedSkills";

export type SkillsSectionsProps = {
  selectedSection: SkillsChipSectionId;
  overview: SkillsOverview | null;
  activity: SkillActivity | null;
  shownRange?: ActivityRange;
  archived: ArchivedSkillEntry[];
  archivedLoading?: boolean;
  archivedError?: string;
  turns: number | null;
  pending: ProposalSummary[];
  recent: ProposalSummary[];
  query: string;
  folderFilter: string;
  modifiedFilter: ModifiedFilter;
  onQuery: (query: string) => void;
  onFolderFilter: (folder: string) => void;
  onModifiedFilter: (filter: ModifiedFilter) => void;
  onOpen: (skill: SkillRow) => void;
  onPendingChange: (next: ProposalSummary) => void;
  onRecentChange: (next: ProposalSummary) => void;
  onSelectSection: (section: SkillsChipSectionId) => void;
  onOpenPending?: (proposalId: string) => void;
  onReload: () => void;
  pendingFocus?: { id: string; seq: number } | null;
  recentFocus?: { id: string; seq: number } | null;
  archivedFocus?: { id: string; seq: number } | null;
};

function emptyMessage(
  query: string,
  nameMatches: number,
  loaded: number,
  filter: ModifiedFilter
): string {
  if (query.trim()) {
    return nameMatches === 0
      ? "No skill matches this name."
      : "No skill matches this name in this tab.";
  }
  if (loaded > 0 && filter === "modified") return "No skill has been modified yet.";
  if (loaded > 0 && filter === "not-modified") return "Every skill has been modified.";
  if (loaded > 0 && filter === "suggested") return "No skill is suggested for a change yet.";
  if (loaded > 0 && filter === "most-used") return "No skill was used in the last 30 days.";
  return "No skills found in the watched folders.";
}

/**
 * The six section bodies of the Skills page. Every section stays mounted and
 * unselected ones carry `hidden`, so drafts, found ideas and paging survive
 * chip switches (ADR-058).
 */
export function SkillsSections({
  selectedSection,
  overview,
  activity,
  shownRange = DEFAULT_RANGE,
  archived,
  archivedLoading = false,
  archivedError = "",
  turns,
  pending,
  recent,
  query,
  folderFilter,
  modifiedFilter,
  onQuery,
  onFolderFilter,
  onModifiedFilter,
  onOpen,
  onPendingChange,
  onRecentChange,
  onSelectSection,
  onOpenPending,
  onReload,
  pendingFocus,
  recentFocus,
  archivedFocus,
}: SkillsSectionsProps) {
  const s = useSettingsText();
  const [archiving, setArchiving] = useState<SkillRow | null>(null);
  const [deleting, setDeleting] = useState<SkillRow | null>(null);
  // The scope is fixed when a bulk dialog opens, so a filter change cannot widen it.
  const [bulk, setBulk] = useState<{ kind: BulkKind; scope: BulkScope } | null>(null);

  const folders = overview?.folders ?? [];
  const activeFolder = folders.some((f) => f.path === folderFilter) ? folderFilter : "";
  const loaded = overview?.skills ?? [];
  const inFolder = activeFolder
    ? loaded.filter((skill) => folderOf(skill, folders) === activeFolder)
    : loaded;
  const nameMatches = filterSkills(inFolder, query);
  const skills = applyModifiedFilter(nameMatches, modifiedFilter);
  // Rank before the name filter, so a row keeps its place among all used skills.
  const mostUsedRows = filterMostUsed(mostUsed(inFolder), query);

  const unusedByPath = new Map((activity?.unused ?? []).map((u) => [u.path, u]));
  const unusedRows = inFolder
    .filter((skill) => skill.path !== null && unusedByPath.has(skill.path))
    .map((skill) => {
      const entry = unusedByPath.get(skill.path!);
      return {
        ...skill,
        lastUsedAt: entry?.lastUsedAt ?? skill.lastUsedAt,
        locked: entry?.locked ?? false,
      };
    });
  // `filterSkills` only drops rows, so each kept row still has its lock.
  const unusedFiltered = filterSkills(unusedRows, query) as typeof unusedRows;
  const allUnusedCount = (activity?.unused ?? []).filter((u) =>
    activeFolder ? folderOf(u, folders) === activeFolder : true
  ).length;

  const ctx = dateContext();
  const period = activity ? periodName(shownRange, activity.series, ctx, s) : s("Last 30 days");
  const lastDays = shownRange.bucket === "day" && !shownRange.month;
  const days = rangeDays(shownRange);

  const pendingFor = (skill: SkillRow | null) =>
    skill
      ? pending.filter((p) =>
          skill.path ? p.skillPath === skill.path : p.skillName === skill.name
        ).length
      : 0;

  return (
    <>
      <div
        id="skills-section-ranked"
        hidden={selectedSection !== "skills-section-ranked"}
        className="scroll-mt-4"
      >
        <section className="space-y-3" aria-label={s("Skills")}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-section-title font-semibold">{s("Ranked skills")}</h2>
            {/* One row that wraps, so the name box stays on screen at 390 px and beside the chips when wide. */}
            <div
              data-skills-filter-row
              className="flex min-w-0 max-w-full flex-wrap items-center gap-3"
            >
              {loaded.length > 0 ? (
                <ModifiedFilterControl
                  value={modifiedFilter}
                  counts={modifiedCounts(inFolder, allUnusedCount)}
                  onChange={onModifiedFilter}
                />
              ) : null}
              {folders.length >= 2 ? (
                <Select
                  className="w-60 max-w-full"
                  value={activeFolder}
                  aria-label={s("Folder")}
                  onChange={(event) => onFolderFilter(event.target.value)}
                >
                  <option value="">{s("All folders")}</option>
                  {folders.map((folder) => (
                    <option key={folder.path} value={folder.path}>
                      {folderDisplay(folder)} ({folder.skills})
                    </option>
                  ))}
                </Select>
              ) : null}
              <Input
                type="search"
                className="w-full sm:w-72"
                value={query}
                aria-label={s("Filter skills by name")}
                placeholder={s("Filter skills by name")}
                onChange={(event) => onQuery(event.target.value)}
              />
            </div>
          </div>
          {overview && overview.recording && turns === 0 ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">{s("No turns are recorded yet.")}</p>
              <RecordPast onEnd={onReload} />
            </div>
          ) : null}
          {modifiedFilter === "unused" ? (
            <UnusedSkills
              skills={unusedFiltered}
              folders={folders}
              period={period}
              lastDays={lastDays}
              days={days}
              query={query}
              folderFilter={activeFolder}
              onOpen={onOpen}
              onArchive={setArchiving}
              onDelete={setDeleting}
              onLockChanged={onReload}
              onBulk={(kind) => {
                if (days !== null) setBulk({ kind, scope: { folder: activeFolder, query, days } });
              }}
            />
          ) : modifiedFilter === "most-used" ? (
            <>
              {overview && mostUsedRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {s(emptyMessage(query, nameMatches.length, inFolder.length, modifiedFilter))}
                </p>
              ) : null}
              {mostUsedRows.length > 0 ? (
                <MostUsedSkills
                  rows={mostUsedRows}
                  folders={folders}
                  query={query}
                  folderFilter={activeFolder}
                  onOpen={onOpen}
                />
              ) : null}
            </>
          ) : (
            <>
              {overview && skills.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {s(emptyMessage(query, nameMatches.length, inFolder.length, modifiedFilter))}
                </p>
              ) : null}
              {skills.length > 0 ? (
                <RankedSkills
                  skills={skills}
                  folders={folders}
                  query={query}
                  modifiedFilter={modifiedFilter}
                  folderFilter={activeFolder}
                  onOpen={onOpen}
                />
              ) : null}
            </>
          )}
        </section>
      </div>

      <div
        id="skills-section-pending"
        hidden={selectedSection !== "skills-section-pending"}
        className="scroll-mt-4"
      >
        <section className="space-y-3" aria-label={s("Pending proposals")}>
          <h2 className="text-section-title font-semibold">{s("Pending proposals")}</h2>
          {pending.length > 0 ? (
            <PendingProposals
              proposals={pending}
              onChange={onPendingChange}
              focusId={pendingFocus?.id}
              focusSeq={pendingFocus?.seq}
            />
          ) : (
            <p className="text-sm text-muted-foreground">{s("No proposals are waiting.")}</p>
          )}
        </section>
      </div>

      <div
        id="skills-section-recent"
        hidden={selectedSection !== "skills-section-recent"}
        className="scroll-mt-4"
      >
        <section className="space-y-3" aria-label={s("Recent proposals")}>
          <h2 className="text-section-title font-semibold">{s("Recent proposals")}</h2>
          {recent.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">
                {s(
                  "Each card shows when the proposal was created and when it was last applied, rejected or undone."
                )}
              </p>
              <ProposalList
                storageKey={RECENT_LIST_KEY}
                proposals={recent}
                onChange={onRecentChange}
                focusId={recentFocus?.id}
                focusSeq={recentFocus?.seq}
              />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              {s("No proposals have been decided yet.")}
            </p>
          )}
        </section>
      </div>

      <div
        id="skills-section-ideas"
        hidden={selectedSection !== "skills-section-ideas"}
        className="scroll-mt-4 space-y-6"
      >
        <h2 className="text-section-title font-semibold">{s("Ideas")}</h2>
        <WorkflowLoopIdeas
          folders={folders}
          onPromoted={() => onReload()}
          onOpenPending={(id) => {
            if (onOpenPending) onOpenPending(id);
            else onSelectSection("skills-section-pending");
          }}
          onOpenFolders={() => onSelectSection("skills-section-folders")}
        />
        <SkillIdeas
          folders={folders}
          recording={overview?.recording ?? false}
          hideHeading
          onDrafted={onReload}
          onOpenRecording={() => onSelectSection("skills-section-recording")}
        />
      </div>

      <div
        id="skills-section-folders"
        hidden={selectedSection !== "skills-section-folders"}
        className="scroll-mt-4 space-y-6"
      >
        <SkillFolders folders={folders} onChanged={onReload} />
        <ArchivedSkills
          entries={archived}
          loading={archivedLoading}
          error={archivedError}
          onChanged={onReload}
          focusId={archivedFocus?.id}
          focusSeq={archivedFocus?.seq}
        />
      </div>

      <div
        id="skills-section-recording"
        hidden={selectedSection !== "skills-section-recording"}
        className="scroll-mt-4"
      >
        <SkillLearningSection onSaved={onReload} />
      </div>

      {archiving && archiving.path ? (
        <SkillArchiveDialog
          skill={{ name: archiving.name, path: archiving.path }}
          pendingCount={pendingFor(archiving)}
          onDone={onReload}
          onClose={() => setArchiving(null)}
        />
      ) : null}

      {bulk?.kind === "archive-all" ? (
        <ArchiveAllDialog scope={bulk.scope} onDone={onReload} onClose={() => setBulk(null)} />
      ) : null}

      {bulk?.kind === "auto-archive" ? (
        <AutoArchiveDialog scope={bulk.scope} onDone={onReload} onClose={() => setBulk(null)} />
      ) : null}

      {deleting && deleting.path ? (
        <SkillDeleteDialog
          target={{ kind: "skill", name: deleting.name, path: deleting.path }}
          pendingCount={pendingFor(deleting)}
          onArchiveInstead={() => {
            const next = deleting;
            setDeleting(null);
            setArchiving(next);
          }}
          onDone={onReload}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </>
  );
}
