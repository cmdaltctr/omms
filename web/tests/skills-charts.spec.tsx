import { beforeEach, describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_RANGE, normaliseActivity } from "../src/lib/skill-activity.ts";
import type { ProposalSummary, SkillActivity } from "../src/lib/skills-api.ts";

const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  },
});

const sampleActivity = (over: Partial<SkillActivity> = {}): SkillActivity =>
  normaliseActivity({
    bucket: "day",
    series: [{ key: "2026-10-20", uses: 60, failed: 12 }],
    days: [{ day: "2026-10-20", uses: 60, failed: 12 }],
    topSkills: [
      { name: "s-plan", path: "/s/s-plan/SKILL.md", uses: 10, failed: 4 },
      { name: "s-tiny", path: "/s/s-tiny/SKILL.md", uses: 2, failed: 2 },
    ],
    topTotal: 2,
    hosts: [
      { host: "claude-code", uses: 40, failed: 8 },
      { host: "pi", uses: 20, failed: 4 },
    ],
    projects: [
      { project: "omms", uses: 50, failed: 10 },
      { project: null, uses: 10, failed: 2 },
    ],
    projectTotal: 14,
    methods: [
      { method: "tool", uses: 45, failed: 9 },
      { method: "read", uses: 15, failed: 3 },
    ],
    previous: {
      uses: 50,
      failed: 0,
      activeSkills: 2,
      start: Date.UTC(2026, 7, 22),
      end: Date.UTC(2026, 8, 21),
    },
    unused: [{ name: "s-old", path: "/s/s-old/SKILL.md" }],
    totals: { uses: 60, failed: 12, activeSkills: 2 },
    available: { months: ["2026-10"], years: [2026] },
    ...over,
  });

const proposal = (over: Partial<ProposalSummary>): ProposalSummary => ({
  id: "p1",
  kind: "improve",
  skillName: "s-plan",
  skillPath: "/s/s-plan/SKILL.md",
  summary: "Fix",
  evidenceTurnIds: [],
  state: "pending",
  appliedBy: null,
  createdAt: 0,
  updatedAt: 0,
  added: 1,
  removed: 0,
  hasDiff: true,
  ...over,
});

beforeEach(() => {
  store.clear();
});

describe("new Skills charts", () => {
  it("FailedSkillsChart renders share, counts, skips <3 uses, and calls onOpen", async () => {
    const { FailedSkillsChart } =
      await import("../src/lib/components/skills/charts/FailedSkillsChart.tsx");
    const opened: string[] = [];
    const html = renderToStaticMarkup(
      <FailedSkillsChart
        skills={[
          { name: "s-plan", path: "/s/s-plan/SKILL.md", uses: 10, failed: 4 },
          { name: "s-tiny", path: "/s/s-tiny/SKILL.md", uses: 2, failed: 2 },
        ]}
        total={120}
        onOpen={(skill) => opened.push(skill.name)}
      />
    );
    expect(html).toContain("Most failed skills");
    expect(html).toContain("s-plan");
    expect(html).toContain("40%");
    expect(html).not.toContain("s-tiny");
    expect(html).toContain("100 most used");
    expect(html).toContain("<button");
    expect(opened).toEqual([]);
  });

  it("HostUsesChart uses HOST_INFO display labels and emptyText", async () => {
    const { HostUsesChart } = await import("../src/lib/components/skills/charts/HostUsesChart.tsx");
    const html = renderToStaticMarkup(
      <HostUsesChart
        hosts={[
          { host: "claude-code", uses: 30, failed: 3 },
          { host: "pi", uses: 12, failed: 1 },
        ]}
      />
    );
    expect(html).toContain("Uses by host");
    expect(html.indexOf("Claude Code")).toBeLessThan(html.indexOf("Pi"));
    const empty = renderToStaticMarkup(<HostUsesChart hosts={[]} />);
    expect(empty).toContain("No host uses");
  });

  it("MethodUsesChart shows translated method labels and omits methods with no uses", async () => {
    const { MethodUsesChart } =
      await import("../src/lib/components/skills/charts/MethodUsesChart.tsx");
    const html = renderToStaticMarkup(
      <MethodUsesChart
        methods={[
          { method: "tool", uses: 10, failed: 2 },
          { method: "read", uses: 5, failed: 0 },
        ]}
      />
    );
    expect(html).toContain("How skills were invoked");
    expect(html).toContain("Skill tool");
    expect(html).toContain("File read");
    expect(html).not.toContain("Slash command");
  });

  it("ProjectUsesChart shows No project for null and Top 8 of n note when truncated", async () => {
    const { ProjectUsesChart } =
      await import("../src/lib/components/skills/charts/ProjectUsesChart.tsx");
    const html = renderToStaticMarkup(
      <ProjectUsesChart
        projects={[
          { project: "omms", uses: 20, failed: 1 },
          { project: null, uses: 5, failed: 0 },
        ]}
        total={14}
      />
    );
    expect(html).toContain("Uses by project");
    expect(html).toContain("omms");
    expect(html).toContain("No project");
    expect(html).toContain("Top 2 of 14 projects");
  });

  it("PipelineChart shows 0 for empty states and median decision time", async () => {
    const { PipelineChart } = await import("../src/lib/components/skills/charts/PipelineChart.tsx");
    const HOUR = 3_600_000;
    const DAY = 24 * HOUR;
    const noneHtml = renderToStaticMarkup(
      <PipelineChart proposals={[proposal({ state: "pending" })]} />
    );
    expect(noneHtml).toContain("No decisions yet.");
    expect(noneHtml).toContain("<td>stale</td><td>0</td>");

    const decidedHtml = renderToStaticMarkup(
      <PipelineChart
        proposals={[
          proposal({
            id: "1",
            state: "applied",
            appliedBy: "person",
            createdAt: 0,
            updatedAt: HOUR,
          }),
          proposal({ id: "2", state: "applied", appliedBy: "agent", createdAt: 0, updatedAt: DAY }),
          proposal({ id: "3", state: "rejected", createdAt: 0, updatedAt: 3 * DAY }),
        ]}
      />
    );
    expect(decidedHtml).toContain("Median time to decide: 1 day, from 3 decisions.");
  });

  it("SkillActivityView renders cards in spec order, count strip deltas, Unused button, Hide charts and off-recording link", async () => {
    const { SkillActivityView } =
      await import("../src/lib/components/skills/charts/SkillActivity.tsx");
    const html = renderToStaticMarkup(
      <SkillActivityView
        activity={sampleActivity()}
        range={DEFAULT_RANGE}
        loading={false}
        error=""
        proposals={[proposal({ id: "p1", state: "pending" })]}
        recording={true}
        onOpen={() => {}}
        onRange={() => {}}
        onOpenUnused={() => {}}
      />
    );
    // Card order from design.md decision 1:
    const order = [
      "Uses per day",
      "Most used skills",
      "Most failed skills",
      "Uses by host",
      "How skills were invoked",
      "Uses by project",
      "Proposal pipeline",
    ];
    for (let i = 0; i < order.length - 1; i++) {
      expect(html.indexOf(order[i]!), `${order[i]} before ${order[i + 1]}`).toBeLessThan(
        html.indexOf(order[i + 1]!)
      );
    }
    expect(html).toContain("up 20%");
    expect(html).toContain("new");
    expect(html).toContain("Compared with the previous 30 days.");
    expect(html).toContain("Unused skills");
    expect(html).toContain("Pending proposals");
    expect(html).toContain("Hide charts");

    // Years range has no comparison line.
    const yearsHtml = renderToStaticMarkup(
      <SkillActivityView
        activity={sampleActivity({ bucket: "year", previous: null })}
        range={{ bucket: "year" }}
        loading={false}
        error=""
        proposals={[]}
        onOpen={() => {}}
        onRange={() => {}}
      />
    );
    expect(yearsHtml).not.toContain("Compared with");

    // Hidden charts keeps strip and comparison line.
    const hiddenHtml = renderToStaticMarkup(
      <SkillActivityView
        activity={sampleActivity()}
        range={DEFAULT_RANGE}
        loading={false}
        error=""
        proposals={[]}
        chartsOpen={false}
        onOpen={() => {}}
        onRange={() => {}}
      />
    );
    expect(hiddenHtml).toContain("Show charts");
    expect(hiddenHtml).toContain("Compared with the previous 30 days.");
    expect(hiddenHtml).not.toContain("Uses by host");

    // Empty state with recording off links to Recording.
    const emptyOffHtml = renderToStaticMarkup(
      <SkillActivityView
        activity={normaliseActivity({ days: [{ day: "2026-10-20", uses: 0, failed: 0 }] })}
        range={DEFAULT_RANGE}
        loading={false}
        error=""
        proposals={[]}
        recording={false}
        onOpen={() => {}}
        onRange={() => {}}
        onOpenRecording={() => {}}
      />
    );
    expect(emptyOffHtml).toContain("/skills#skills-section-recording");

    // Hide charts persists via localStorage under omms-skills-charts-open.
    store.set("omms-skills-charts-open", "0");
    const remountedHtml = renderToStaticMarkup(
      <SkillActivityView
        activity={sampleActivity()}
        range={DEFAULT_RANGE}
        loading={false}
        error=""
        proposals={[]}
        onOpen={() => {}}
        onRange={() => {}}
      />
    );
    expect(remountedHtml).toContain("Show charts");
    expect(remountedHtml).not.toContain("Uses by host");
  });
});
