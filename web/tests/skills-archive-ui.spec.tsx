import { beforeEach, describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ArchivedSkillEntry, FolderRow, SkillRow } from "../src/lib/skills-api.ts";

const skill = (
  name: string,
  folder = "/home/u/.agents/skills",
  over: Partial<SkillRow> = {}
): SkillRow => ({
  name,
  path: `${folder}/${name}/SKILL.md`,
  notInWatchedFolder: false,
  uses: 0,
  failedTurns: 0,
  attention: 0.5,
  lastUsedAt: null,
  mode: "manual",
  suggested: false,
  modified: false,
  lastAppliedAt: null,
  ...over,
});

const foldersTwo: FolderRow[] = [
  {
    path: "/home/u/.agents/skills",
    display: "~/.agents/skills",
    skills: 2,
    realSkills: 2,
    exists: true,
  },
  {
    path: "/home/u/.claude/skills",
    display: "~/.claude/skills",
    skills: 1,
    realSkills: 1,
    exists: true,
  },
];

const foldersOneHome: FolderRow[] = [
  {
    path: "/home/u/.agents/skills",
    display: "~/.agents/skills",
    skills: 2,
    realSkills: 2,
    exists: true,
  },
  {
    path: "/home/u/.claude/skills",
    display: "~/.claude/skills",
    skills: 0,
    realSkills: 0,
    exists: true,
  },
];

const archivedEntry: ArchivedSkillEntry = {
  id: "~/.agents/skills/archived/s-old",
  name: "s-old",
  originalPath: "/home/u/.agents/skills/s-old",
  originalDisplay: "~/.agents/skills/s-old",
  archivePath: "/home/u/.agents/skills/archived/s-old",
  archiveDisplay: "~/.agents/skills/archived/s-old",
  homeFolder: "/home/u/.agents/skills",
  homeDisplay: "~/.agents/skills",
  archivedAt: Date.UTC(2026, 9, 15),
  files: 3,
  bytes: 1200,
  links: [],
  linkDisplays: [],
  byHand: false,
};

beforeEach(() => {});

describe("Group 8: folders, unused skills, archive and delete UI", () => {
  it("drops folder path from ranked rows, shows display in Watched folders, and shows home-folder callout only with >=2 real-skill folders", async () => {
    const { SkillList } = await import("../src/lib/components/skills/SkillList.tsx");
    const { SkillFolders } = await import("../src/lib/components/skills/SkillFolders.tsx");

    const rowHtml = renderToStaticMarkup(
      <SkillList skills={[skill("s-plan")]} folders={foldersTwo} onOpen={() => {}} />
    );
    expect(rowHtml).toContain("s-plan");
    expect(rowHtml).not.toContain("/home/u/.agents/skills");
    expect(rowHtml).not.toContain("~/.agents/skills");

    const twoHtml = renderToStaticMarkup(
      <SkillFolders folders={foldersTwo} onChanged={() => {}} />
    );
    expect(twoHtml).toContain("~/.agents/skills");
    expect(twoHtml).toContain('title="/home/u/.agents/skills"');
    expect(twoHtml).toContain("Keep your skills in one home folder");

    const oneHomeHtml = renderToStaticMarkup(
      <SkillFolders folders={foldersOneHome} onChanged={() => {}} />
    );
    expect(oneHomeHtml).not.toContain("Keep your skills in one home folder");
  });

  it("renders UnusedSkills list with Archive and Delete actions and empty message", async () => {
    const { UnusedSkills } = await import("../src/lib/components/skills/UnusedSkills.tsx");
    const html = renderToStaticMarkup(
      <UnusedSkills
        skills={[skill("s-old")]}
        folders={foldersTwo}
        period="Last 30 days"
        lastDays={true}
        onOpen={() => {}}
        onArchive={() => {}}
        onDelete={() => {}}
      />
    );
    expect(html).toContain("s-old");
    expect(html).toContain("~/.agents/skills");
    expect(html).toContain("Never used");
    expect(html).toContain("Archive");
    expect(html).toContain("Delete");

    const emptyHtml = renderToStaticMarkup(
      <UnusedSkills
        skills={[]}
        folders={foldersTwo}
        period="Last 30 days"
        lastDays={true}
        onOpen={() => {}}
        onArchive={() => {}}
        onDelete={() => {}}
      />
    );
    expect(emptyHtml).toContain("Every watched skill was used in the last 30 days.");
  });

  it("renders ArchivedSkills with Restore, Delete permanently, row index id and empty state", async () => {
    const { ArchivedSkills } = await import("../src/lib/components/skills/ArchivedSkills.tsx");
    const html = renderToStaticMarkup(
      <ArchivedSkills
        entries={[
          archivedEntry,
          {
            ...archivedEntry,
            id: "~/.claude/skills/archived/s-hand",
            name: "s-hand",
            archivedAt: null,
            byHand: true,
          },
        ]}
        onChanged={() => {}}
      />
    );
    expect(html).toContain("Archived skills");
    expect(html).toContain('id="skill-archived-0"');
    expect(html).toContain('id="skill-archived-1"');
    expect(html).toContain("Was in");
    expect(html).toContain("Archived by hand");
    expect(html).toContain("Restore");
    expect(html).toContain("Delete permanently");
    expect(html).toContain("Restore all");
    // The heading takes focus back when Restore all empties the list and its button goes.
    expect(html).toMatch(/<h3[^>]*tabindex="-1"[^>]*>Archived skills<\/h3>/);

    const empty = renderToStaticMarkup(<ArchivedSkills entries={[]} onChanged={() => {}} />);
    expect(empty).toContain("No archived skills.");
    expect(empty).not.toContain("Restore all");

    const loadingHtml = renderToStaticMarkup(
      <ArchivedSkills entries={[]} loading onChanged={() => {}} />
    );
    expect(loadingHtml).toContain("Loading archived skills");
    expect(loadingHtml).not.toContain("No archived skills.");

    const errHtml = renderToStaticMarkup(
      <ArchivedSkills entries={[]} error="Server down" onChanged={() => {}} />
    );
    expect(errHtml).toContain("Server down");
    expect(errHtml).not.toContain("No archived skills.");
  });

  it("exports SkillArchiveDialog and SkillDeleteDialog and shows all-time lastUsedAt from activity.unused", async () => {
    const archMod = await import("../src/lib/components/skills/SkillArchiveDialog.tsx");
    const delMod = await import("../src/lib/components/skills/SkillDeleteDialog.tsx");
    const { SkillsSections } = await import("../src/lib/components/skills/SkillsSections.tsx");
    const { archiveReasonText } = await import("../src/lib/skills-api.ts");
    expect(typeof archMod.SkillArchiveDialog).toBe("function");
    expect(typeof delMod.SkillDeleteDialog).toBe("function");

    const oldDate = Date.UTC(2026, 9, 3);
    const html = renderToStaticMarkup(
      <SkillsSections
        selectedSection="skills-section-ranked"
        overview={{
          recording: true,
          skills: [skill("s-old", "/home/u/.agents/skills", { lastUsedAt: null })],
          folders: foldersTwo,
        }}
        activity={{
          bucket: "day",
          series: [],
          days: [],
          topSkills: [],
          topTotal: 0,
          hosts: [],
          projects: [],
          projectTotal: 0,
          methods: [],
          previous: null,
          unused: [
            { name: "s-old", path: "/home/u/.agents/skills/s-old/SKILL.md", lastUsedAt: oldDate },
          ],
          totals: { uses: 0, failed: 0, activeSkills: 0 },
          available: { months: [], years: [] },
        }}
        archived={[]}
        turns={5}
        pending={[]}
        recent={[]}
        query=""
        folderFilter=""
        modifiedFilter="unused"
        onQuery={() => {}}
        onFolderFilter={() => {}}
        onModifiedFilter={() => {}}
        onOpen={() => {}}
        onPendingChange={() => {}}
        onRecentChange={() => {}}
        onSelectSection={() => {}}
        onReload={() => {}}
      />
    );
    expect(html).toContain("Last use");
    expect(html).not.toContain("Never used");
    expect(archiveReasonText("target-exists", "raw", (k) => `TR:${k}`)).toBe(
      "TR:A folder already exists at the original location."
    );
  });
});
