import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement, ReactNode } from "react";
import * as react from "react";
import { SkillsPage } from "../src/lib/components/skills/SkillsView.tsx";
import { SkillIdeas } from "../src/lib/components/skills/SkillIdeas.tsx";
import type { ProposalSummary, SkillRow, SkillsOverview } from "../src/lib/skills-api.ts";

const skill = (name = "s-plan"): SkillRow => ({
  name,
  path: `/home/u/.agents/skills/${name}/SKILL.md`,
  notInWatchedFolder: false,
  uses: 5,
  failedTurns: 1,
  attention: 0.29,
  lastUsedAt: Date.UTC(2026, 9, 28),
  mode: "manual",
  suggested: false,
  modified: false,
  lastAppliedAt: null,
});

const proposal = (id: string): ProposalSummary => ({
  id,
  kind: "improve",
  skillName: "s-plan",
  skillPath: "/home/u/.agents/skills/s-plan/SKILL.md",
  summary: "Fix steps",
  evidenceTurnIds: [],
  state: "pending",
  appliedBy: null,
  createdAt: 1,
  updatedAt: 2,
  added: 1,
  removed: 1,
  hasDiff: true,
});

const overview = (recording = true): SkillsOverview => ({
  recording,
  skills: [skill()],
  folders: [
    { path: "/home/u/.agents/skills", display: "~/.agents/skills", skills: 1, exists: true },
  ],
});

describe("skills sections & chips", () => {
  it("lists Activity plus the six chip sections in skills-sections.ts", async () => {
    const mod = await import("../src/lib/skills-sections.ts");
    expect(mod.SKILLS_SECTIONS.map((s) => s.id)).toEqual([
      "skills-section-activity",
      "skills-section-ranked",
      "skills-section-pending",
      "skills-section-recent",
      "skills-section-ideas",
      "skills-section-folders",
      "skills-section-recording",
    ]);
    expect(mod.selectedSkillsSection("/skills")).toBe("skills-section-ranked");
    expect(mod.selectedSkillsSection("/skills#skills-section-folders")).toBe(
      "skills-section-folders"
    );
    expect(
      mod.selectedSkillsSection("/skills#skills-section-activity", "skills-section-recording")
    ).toBe("skills-section-recording");
  });

  it("renders section chips in order, pending count, only selected section visible, and no PageToc", () => {
    const html = renderToStaticMarkup(
      <SkillsPage
        overview={overview(false)}
        turns={0}
        pending={[proposal("p1"), proposal("p2")]}
        recent={[]}
        error=""
        query=""
        selectedSection="skills-section-folders"
        onSelectSection={() => {}}
        onQuery={() => {}}
        onOpen={() => {}}
        onPendingChange={() => {}}
        onRecentChange={() => {}}
        onReload={() => {}}
      />
    );
    expect(html).not.toContain("Show contents");
    expect(html).toContain("Pending proposals (2)");
    expect(html).toContain('id="skills-section-ideas"');
    expect(html).toContain('id="skills-section-recording"');
    expect(html).toContain('href="/skills#skills-section-recording"');

    // Only Watched folders is not hidden among the 6 chip sections.
    const rankedHidden = /id="skills-section-ranked"[^>]*hidden/.test(html);
    const foldersHidden = /id="skills-section-folders"[^>]*hidden/.test(html);
    expect(rankedHidden).toBe(true);
    expect(foldersHidden).toBe(false);

    // Already-decided entries kept in pending state must not inflate the Pending chip count.
    const decidedHtml = renderToStaticMarkup(
      <SkillsPage
        overview={overview(true)}
        turns={2}
        pending={[proposal("p1"), { ...proposal("p2"), state: "applied" }]}
        recent={[]}
        error=""
        query=""
        selectedSection="skills-section-pending"
        onSelectSection={() => {}}
        onQuery={() => {}}
        onOpen={() => {}}
        onPendingChange={() => {}}
        onRecentChange={() => {}}
        onReload={() => {}}
      />
    );
    expect(decidedHtml).toContain("Pending proposals (1)");
    expect(decidedHtml).not.toContain("Pending proposals (2)");
  });

  it("gives SkillIdeas a heading and explains itself when recording is off", () => {
    const offHtml = renderToStaticMarkup(
      <SkillIdeas folders={[]} recording={false} onDrafted={() => {}} onOpenRecording={() => {}} />
    );
    expect(offHtml).toContain("<h2");
    expect(offHtml).toContain("Ideas");
    expect(offHtml).toContain("recorded turns");
    expect(offHtml).not.toContain("Find new skill ideas");
    expect(offHtml).toContain("/skills#skills-section-recording");

    const onHtml = renderToStaticMarkup(
      <SkillIdeas folders={[]} recording={true} onDrafted={() => {}} onOpenRecording={() => {}} />
    );
    expect(onHtml).toContain("Find new skill ideas");
  });
});

// Keep react import used for JSX
void (react as unknown as ReactElement | ReactNode);
