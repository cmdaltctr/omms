import { useCallback, useEffect, useState } from "react";
import { SectionChips } from "$lib/components/SectionChips";
import { useSettingsText } from "$lib/i18n/settings";
import { navigate, ROUTES, usePath } from "$lib/router";
import { revealPageAnchor } from "$lib/settings-navigation";
import {
  skillsApi,
  type ArchivedSkillEntry,
  type ProposalSummary,
  type SkillRow,
  type SkillsOverview,
  type TopSkill,
} from "$lib/skills-api";
import { recentProposals } from "$lib/skills-model";
import {
  readFolderFilter,
  readModifiedFilter,
  saveFolderFilter,
  saveModifiedFilter,
  type ModifiedFilter,
} from "$lib/skills-modified";
import {
  SKILLS_CHIP_SECTIONS,
  selectedSkillsSection,
  type SkillsChipSectionId,
} from "$lib/skills-sections";
import type { SkillsSearchResult } from "$lib/skills-search";
import { Callout } from "./Callout";
import { SkillActivitySection, SkillActivityView } from "./charts/SkillActivity";
import { useSkillActivity, type SkillActivityState } from "./charts/use-skill-activity";
import { SkillDetail } from "./SkillDetail";
import { SkillsSearch } from "./SkillsSearch";
import { SkillsSections } from "./SkillsSections";

const RECORDING_SECTION_HREF = `${ROUTES.skills}#skills-section-recording`;

type PageProps = {
  overview: SkillsOverview | null;
  turns: number | null;
  pending: ProposalSummary[];
  /** Every proposal that is no longer pending, newest first, so a rejected or undone new skill still shows. */
  recent: ProposalSummary[];
  error: string;
  query: string;
  /** Which watched folder filters the Skills section (`""` means All folders). */
  folderFilter?: string;
  /** Which ranked skills show by modification. Defaults to All. */
  modifiedFilter?: ModifiedFilter;
  /** Which section chip is currently active. Defaults to Skills. */
  selectedSection?: SkillsChipSectionId;
  /** Archived skills across watched folders. */
  archived?: ArchivedSkillEntry[];
  /** True before the first archive fetch completes. */
  archivedLoading?: boolean;
  /** Server error from loading archived skills. */
  archivedError?: string;
  /** Lifted activity state when rendered by `SkillsView`. */
  activityState?: SkillActivityState;
  /** Bumped after each reload, so the Activity charts load again. */
  reloadKey?: number;
  onSelectSection?: (section: SkillsChipSectionId) => void;
  onQuery: (query: string) => void;
  onFolderFilter?: (folder: string) => void;
  onModifiedFilter?: (filter: ModifiedFilter) => void;
  onOpen: (skill: SkillRow) => void;
  onPendingChange: (next: ProposalSummary) => void;
  onRecentChange: (next: ProposalSummary) => void;
  onReload: () => void;
};

/** The Skills page as markup: Activity band, section chips, and one visible section at a time. */
export function SkillsPage({
  overview,
  turns,
  pending,
  recent,
  error,
  query,
  folderFilter = "",
  modifiedFilter = "all",
  selectedSection = "skills-section-ranked",
  archived = [],
  archivedLoading = false,
  archivedError = "",
  activityState,
  reloadKey = 0,
  onSelectSection = () => {},
  onQuery,
  onFolderFilter = () => {},
  onModifiedFilter = () => {},
  onOpen,
  onPendingChange,
  onRecentChange,
  onReload,
}: PageProps) {
  const s = useSettingsText();
  const [focus, setFocus] = useState<{
    pending: { id: string; seq: number } | null;
    recent: { id: string; seq: number } | null;
    archived: { id: string; seq: number } | null;
  }>({ pending: null, recent: null, archived: null });
  const openPendingProposal = (id: string) => {
    const seq = Date.now();
    onSelectSection("skills-section-pending");
    setFocus((prev) => ({ ...prev, pending: { id, seq } }));
    revealPageAnchor(`#skill-proposal-${id}`, { focus: true });
  };
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith("#skill-proposal-")) return;
    let id = "";
    try {
      id = decodeURIComponent(hash.slice("#skill-proposal-".length));
    } catch {
      return;
    }
    if (!id || !pending.some((p) => p.id === id)) return;
    setFocus((prev) =>
      prev.pending?.id === id ? prev : { ...prev, pending: { id, seq: Date.now() } }
    );
    revealPageAnchor(`#skill-proposal-${id}`, { focus: true });
  }, [pending]);
  const allProposals = [...pending, ...recent];
  const openTop = (top: TopSkill) => {
    const row = (overview?.skills ?? []).find((skill) =>
      top.path ? skill.path === top.path : skill.name === top.name
    );
    if (row) onOpen(row);
  };
  const waitingCount = pending.filter((p) => p.state === "pending").length;
  const chips = SKILLS_CHIP_SECTIONS.map(({ id, title }) => ({
    id,
    label: s(title),
    ...(id === "skills-section-pending" && waitingCount > 0 ? { count: waitingCount } : {}),
  }));

  const openUnused = () => {
    onModifiedFilter("unused");
    onSelectSection("skills-section-ranked");
  };

  const handleSearchChoose = (result: SkillsSearchResult) => {
    const seq = Date.now();
    if (result.kind === "skill") {
      onOpen(result.skill);
      return;
    }
    if (result.kind === "pending") {
      onSelectSection("skills-section-pending");
      setFocus((prev) => ({ ...prev, pending: { id: result.proposal.id, seq } }));
      revealPageAnchor(`#skill-proposal-${result.proposal.id}`, { focus: true });
      return;
    }
    if (result.kind === "recent") {
      onSelectSection("skills-section-recent");
      setFocus((prev) => ({ ...prev, recent: { id: result.proposal.id, seq } }));
      revealPageAnchor(`#skill-proposal-${result.proposal.id}`, { focus: true });
      return;
    }
    if (result.kind === "folder") {
      onSelectSection("skills-section-folders");
      revealPageAnchor(`#skill-folder-${result.index}`, { focus: true });
      return;
    }
    onSelectSection("skills-section-folders");
    setFocus((prev) => ({ ...prev, archived: { id: result.entry.id, seq } }));
    revealPageAnchor(`#skill-archived-${result.index}`, { focus: true });
  };
  return (
    <div className="space-y-8">
      <div className="max-w-3xl space-y-2 text-sm text-muted-foreground">
        <p>
          {s(
            "Skill learning watches how your agents use your skills on Pi, OpenCode, Claude Code and Antigravity. It ranks each skill by use and failed tool calls, and drafts better versions from real turns."
          )}
        </p>
        <p>
          {s(
            "Every draft is a proposal with a diff. Nothing changes a SKILL.md file until you apply it, unless you set that skill to Automatic. Undo restores the previous version."
          )}
        </p>
      </div>
      {overview && !overview.recording ? (
        <Callout tone="info">
          <p>{s("Nothing is recorded yet. Agent turns are recorded only after you turn it on.")}</p>
          <a
            className="underline"
            href={RECORDING_SECTION_HREF}
            onClick={(event) => {
              event.preventDefault();
              onSelectSection("skills-section-recording");
            }}
          >
            {s("Open Recording")}
          </a>
        </Callout>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive-label">
          {error}
        </p>
      ) : null}

      {activityState ? (
        <SkillActivityView
          {...activityState}
          proposals={allProposals}
          recording={overview?.recording}
          onOpen={openTop}
          onOpenUnused={openUnused}
          onOpenRecording={() => onSelectSection("skills-section-recording")}
        />
      ) : (
        <SkillActivitySection
          proposals={allProposals}
          recording={overview?.recording}
          onOpen={openTop}
          onOpenUnused={openUnused}
          onOpenRecording={() => onSelectSection("skills-section-recording")}
          reloadKey={reloadKey}
        />
      )}

      <div className="space-y-6">
        <SkillsSearch
          data={{
            skills: overview?.skills ?? [],
            pending,
            recent,
            folders: overview?.folders ?? [],
            archived,
          }}
          onChoose={handleSearchChoose}
        />
        <SectionChips
          sections={chips}
          selected={selectedSection}
          groupLabel={s("Sections")}
          onSelect={onSelectSection}
        />
        <SkillsSections
          selectedSection={selectedSection}
          overview={overview}
          activity={activityState?.activity ?? null}
          shownRange={activityState?.shownRange}
          archived={archived}
          archivedLoading={archivedLoading}
          archivedError={archivedError}
          turns={turns}
          pending={pending}
          recent={recent}
          query={query}
          folderFilter={folderFilter}
          modifiedFilter={modifiedFilter}
          onQuery={onQuery}
          onFolderFilter={onFolderFilter}
          onModifiedFilter={onModifiedFilter}
          onOpen={onOpen}
          onPendingChange={onPendingChange}
          onRecentChange={onRecentChange}
          onSelectSection={onSelectSection}
          onOpenPending={openPendingProposal}
          onReload={onReload}
          pendingFocus={focus.pending}
          recentFocus={focus.recent}
          archivedFocus={focus.archived}
        />
      </div>
    </div>
  );
}

/** Loads the page data. One skill opens as its own view, with a way back. */
export function SkillsView() {
  const [overview, setOverview] = useState<SkillsOverview | null>(null);
  const [turns, setTurns] = useState<number | null>(null);
  const [pending, setPending] = useState<ProposalSummary[]>([]);
  const [recent, setRecent] = useState<ProposalSummary[]>([]);
  const [archived, setArchived] = useState<ArchivedSkillEntry[]>([]);
  const [archivedLoading, setArchivedLoading] = useState(true);
  const [archivedError, setArchivedError] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [folderFilter, setFolderFilter] = useState("");
  const [modifiedFilter, setModifiedFilter] = useState<ModifiedFilter>(readModifiedFilter);
  const [open, setOpen] = useState<SkillRow | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [lastChip, setLastChip] = useState<SkillsChipSectionId>("skills-section-ranked");

  const path = usePath();
  const selectedSection = selectedSkillsSection(path, lastChip);

  useEffect(() => {
    const hash = path.includes("#") ? path.slice(path.indexOf("#") + 1) : "";
    if (hash && hash !== "skills-section-activity" && selectedSection !== lastChip) {
      setLastChip(selectedSection);
    }
  }, [path, selectedSection, lastChip]);

  useEffect(() => {
    revealPageAnchor(window.location.hash);
  }, []);

  const activityState = useSkillActivity(reloadKey);

  const load = useCallback(async () => {
    const [list, stats, proposals, arch] = await Promise.all([
      skillsApi.overview(),
      skillsApi.stats(),
      skillsApi.proposals(),
      skillsApi.archive(),
    ]);
    if (list.ok) {
      setOverview(list.data);
      setFolderFilter((current) =>
        current && list.data.folders.some((f) => f.path === current)
          ? current
          : readFolderFilter(list.data.folders)
      );
      setError("");
    } else setError(list.error);
    if (stats.ok) setTurns(stats.data.turns);
    if (proposals.ok) {
      const all = proposals.data.proposals;
      setPending(all.filter((p) => p.state === "pending"));
      setRecent(recentProposals(all));
    }
    if (arch.ok) {
      setArchived(arch.data.archived);
      setArchivedError("");
    } else {
      setArchivedError(arch.error);
    }
    setArchivedLoading(false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  // A reload after a change also refreshes the Activity charts.
  const reload = () => {
    setReloadKey((key) => key + 1);
    void load();
  };

  // A sidebar link to a section leaves the open skill and shows the page.
  useEffect(() => {
    if (path.includes("#skills-section-")) setOpen(null);
  }, [path]);

  const selectSection = (section: SkillsChipSectionId) => {
    setLastChip(section);
    navigate(`${ROUTES.skills}#${section}`, false, { reveal: false });
  };

  if (open) {
    return (
      <SkillDetail
        skill={open}
        onBack={() => {
          setOpen(null);
          reload();
        }}
        onChanged={() => void load()}
      />
    );
  }
  return (
    <SkillsPage
      {...{
        overview,
        turns,
        pending,
        recent,
        archived,
        archivedLoading,
        archivedError,
        error,
        query,
        folderFilter,
        modifiedFilter,
        selectedSection,
        activityState,
        reloadKey,
      }}
      onSelectSection={selectSection}
      onQuery={setQuery}
      onFolderFilter={(next) => {
        setFolderFilter(next);
        saveFolderFilter(next);
      }}
      onModifiedFilter={(next) => {
        setModifiedFilter(next);
        saveModifiedFilter(next);
      }}
      onOpen={setOpen}
      onPendingChange={(next) =>
        setPending((list) => list.map((item) => (item.id === next.id ? next : item)))
      }
      onRecentChange={(next) =>
        setRecent((list) => list.map((item) => (item.id === next.id ? next : item)))
      }
      onReload={reload}
    />
  );
}
