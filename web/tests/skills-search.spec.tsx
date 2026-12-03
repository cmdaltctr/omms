import { beforeEach, describe, expect, it } from "bun:test";
import type {
  ArchivedSkillEntry,
  FolderRow,
  ProposalSummary,
  SkillRow,
} from "../src/lib/skills-api.ts";
import { allText, byType, installReact, resetRender, settle } from "./space-kit.tsx";

installReact();

const mkSkill = (name: string, folder = "/home/u/.agents/skills"): SkillRow => ({
  name,
  path: `${folder}/${name}/SKILL.md`,
  notInWatchedFolder: false,
  uses: 3,
  failedTurns: 0,
  attention: 0.2,
  lastUsedAt: 1000,
  mode: "manual",
  suggested: false,
  modified: false,
  lastAppliedAt: null,
});

const mkProposal = (
  id: string,
  skillName: string,
  state: ProposalSummary["state"],
  createdAt: number,
  summary = `Improve ${skillName}`
): ProposalSummary => ({
  id,
  kind: "improve",
  skillName,
  skillPath: `/home/u/.agents/skills/${skillName}/SKILL.md`,
  summary,
  evidenceTurnIds: [],
  state,
  appliedBy: null,
  createdAt,
  updatedAt: createdAt + 10,
  added: 2,
  removed: 1,
  hasDiff: true,
});

const mkFolder = (path: string, display: string): FolderRow => ({
  path,
  display,
  skills: 2,
  realSkills: 2,
  exists: true,
});

const mkArchived = (name: string): ArchivedSkillEntry => ({
  id: `~/.agents/skills/archived/${name}`,
  name,
  originalPath: `/home/u/.agents/skills/${name}`,
  originalDisplay: `~/.agents/skills/${name}`,
  archivePath: `/home/u/.agents/skills/archived/${name}`,
  archiveDisplay: `~/.agents/skills/archived/${name}`,
  homeFolder: "/home/u/.agents/skills",
  homeDisplay: "~/.agents/skills",
  archivedAt: 2000,
  files: 2,
  bytes: 500,
  links: [],
  linkDisplays: [],
  byHand: false,
});

beforeEach(() => {
  resetRender();
});

describe("searchSkillsPage (Group 10.1)", () => {
  it("matches case-insensitively across all five kinds, groups and sorts by name, and caps at 20", async () => {
    const { searchSkillsPage } = await import("../src/lib/skills-search.ts");
    const data = {
      skills: [mkSkill("s-zeta"), mkSkill("s-alpha")],
      pending: [mkProposal("p1", "s-plan", "pending", 100, "Fix alpha edge case")],
      recent: [mkProposal("r1", "s-old-alpha", "applied", 50, "Done")],
      folders: [mkFolder("/home/u/.agents/alpha-dir", "~/.agents/alpha-dir")],
      archived: [mkArchived("alpha-archived")],
    };

    expect(searchSkillsPage("   ", data)).toEqual([]);

    const hits = searchSkillsPage("ALPHA", data);
    expect(hits.map((h) => `${h.kind}:${h.title}`)).toEqual([
      "skill:s-alpha",
      "pending:s-plan",
      "recent:s-old-alpha",
      "folder:~/.agents/alpha-dir",
      "archived:alpha-archived",
    ]);

    const manySkills = Array.from({ length: 25 }, (_, i) =>
      mkSkill(`match-${String(25 - i).padStart(2, "0")}`)
    );
    const capped = searchSkillsPage("match-", {
      skills: manySkills,
      pending: [],
      recent: [],
      folders: [],
      archived: [],
    });
    expect(capped).toHaveLength(20);
    expect(capped[0]?.title).toBe("match-01");
    expect(capped[19]?.title).toBe("match-20");
  });
});

describe("SkillsSearch and ProposalList focusId (Group 10.2)", () => {
  it("shows Nothing on this page matches on no hit, and moves ProposalList to page 2 for a focused proposal", async () => {
    const { SkillsSearch } = await import("../src/lib/components/skills/SkillsSearch.tsx");
    const { ProposalList } = await import("../src/lib/components/skills/ProposalList.tsx");
    const { ProposalCard } = await import("../src/lib/components/skills/ProposalCard.tsx");
    const { PagedList } = await import("../src/lib/components/paged-list/index.ts");
    const { PagedFooter } = await import("../src/lib/components/paged-list/PagedFooter.tsx");
    const { Button } = await import("../src/lib/components/ui/button.tsx");
    const { Input } = await import("../src/lib/components/ui/input.tsx");
    const { HuePill } = await import("../src/lib/components/skills/HuePill.tsx");
    const own = [
      SkillsSearch,
      ProposalList,
      ProposalCard,
      PagedList,
      PagedFooter,
      Button,
      Input,
      HuePill,
    ];

    const pending = [
      mkProposal("p1", "s-one", "pending", 400),
      mkProposal("p2", "s-two", "pending", 300),
      mkProposal("p3", "s-three", "pending", 200),
      mkProposal("p4", "s-page-two", "pending", 100, "Page two target"),
    ];
    const data = {
      skills: [mkSkill("s-alpha")],
      pending,
      recent: [],
      folders: [mkFolder("/home/u/.agents/skills", "~/.agents/skills")],
      archived: [mkArchived("s-old")],
    };

    const chosen: string[] = [];
    const el = <SkillsSearch data={data} onChoose={(r) => chosen.push(`${r.kind}:${r.title}`)} />;
    let tree = await settle(el, own);

    const input = () => byType(tree, "input")[0]!;
    (input().props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "zzzz-no-hit" },
    });
    tree = await settle(el, own);
    expect(allText(tree)).toContain("Nothing on this page matches.");

    (input().props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "page-two" },
    });
    tree = await settle(el, own);
    const resultBtn = byType(tree, "button")[0]!;
    (resultBtn.props.onClick as () => void)();
    expect(chosen).toEqual(["pending:s-page-two"]);

    // ProposalList moves from page 1 (3 per page) to page 2 when focusId is p4.
    resetRender();
    const listEl = (
      <ProposalList
        storageKey="omms-test-focus-pending"
        proposals={pending}
        focusId="p4"
        onChange={() => {}}
      />
    );
    const listTree = await settle(listEl, own);
    expect(allText(listTree)).toContain("s-page-two");
    expect(allText(listTree)).not.toContain("s-one");
    expect(allText(listTree)).toContain("Showing 4 to 4 of 4 results");

    // Proposal with empty summary renders its translated fallback state ("Rejected", not raw "rejected").
    resetRender();
    const stateData = {
      skills: [],
      pending: [],
      recent: [mkProposal("r-empty", "s-no-summary", "rejected", 10, "")],
      folders: [],
      archived: [],
    };
    const stateEl = <SkillsSearch data={stateData} onChoose={() => {}} />;
    let stateTree = await settle(stateEl, own);
    (byType(stateTree, "input")[0]!.props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "no-summary" },
    });
    stateTree = await settle(stateEl, own);
    expect(allText(stateTree)).toContain("Rejected");
  });

  it("allows skill-proposal-, skill-folder- and skill-archived- in revealPageAnchor", async () => {
    const { revealPageAnchor } = await import("../src/lib/settings-navigation.ts");
    const scrolled: string[] = [];
    const fakeEl = (id: string) => ({
      classList: { remove() {}, add() {} },
      offsetWidth: 10,
      scrollIntoView() {
        scrolled.push(id);
      },
      querySelector: () => null,
      tabIndex: -1,
      hasAttribute: () => true,
      setAttribute() {},
      focus() {},
    });
    const prevDoc = globalThis.document;
    const prevRaf = globalThis.requestAnimationFrame;
    try {
      (globalThis as unknown as { document: unknown }).document = {
        getElementById: (id: string) => fakeEl(id),
      };
      (
        globalThis as unknown as { requestAnimationFrame: (cb: () => void) => number }
      ).requestAnimationFrame = (cb) => {
        cb();
        return 1;
      };

      revealPageAnchor("#skill-proposal-prop_123");
      revealPageAnchor("#skill-folder-0");
      revealPageAnchor("#skill-archived-1");
      revealPageAnchor("#skill-archived-../evil");
      expect(scrolled).toEqual(["skill-proposal-prop_123", "skill-folder-0", "skill-archived-1"]);
    } finally {
      (globalThis as unknown as { document: unknown }).document = prevDoc;
      (globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = prevRaf;
    }
  });
});
