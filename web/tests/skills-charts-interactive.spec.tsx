import { beforeEach, describe, expect, it } from "bun:test";
import { byText, installReact, resetRender, settle } from "./space-kit.tsx";

installReact();

const { FailedSkillsChart } =
  await import("../src/lib/components/skills/charts/FailedSkillsChart.tsx");
const { SkillActivityView } = await import("../src/lib/components/skills/charts/SkillActivity.tsx");
const { ChartCard } = await import("../src/lib/components/skills/charts/ChartCard.tsx");
const { Card, CardContent, CardDescription, CardHeader, CardTitle } =
  await import("../src/lib/components/ui/card.tsx");
const { Tooltip } = await import("../src/lib/components/ui/tooltip.tsx");
const { Button } = await import("../src/lib/components/ui/button.tsx");
const { DEFAULT_RANGE, normaliseActivity } = await import("../src/lib/skill-activity.ts");

const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  },
});

const own = [
  FailedSkillsChart,
  SkillActivityView,
  ChartCard,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Tooltip,
  Button,
];

beforeEach(() => {
  resetRender();
  store.clear();
});

describe("interactive chart actions", () => {
  it("opens the skill when clicking a name in FailedSkillsChart", async () => {
    const opened: string[] = [];
    const tree = await settle(
      <FailedSkillsChart
        skills={[{ name: "s-plan", path: "/s/s-plan/SKILL.md", uses: 10, failed: 4 }]}
        total={1}
        onOpen={(skill) => opened.push(skill.name)}
      />,
      own
    );
    const btn = byText(tree, "button", "s-plan")[0];
    expect(btn).toBeDefined();
    (btn!.props.onClick as () => void)();
    expect(opened).toEqual(["s-plan"]);
  });

  it("calls onOpenUnused from the count strip and persists Hide charts toggle", async () => {
    let unusedClicks = 0;
    const activity = normaliseActivity({
      bucket: "day",
      series: [{ key: "2026-10-20", uses: 5, failed: 1 }],
      days: [{ day: "2026-10-20", uses: 5, failed: 1 }],
      topSkills: [{ name: "s-a", path: "/a", uses: 5, failed: 1 }],
      unused: [{ name: "s-old", path: "/old" }],
      totals: { uses: 5, failed: 1, activeSkills: 1 },
    });
    const el = (
      <SkillActivityView
        activity={activity}
        range={DEFAULT_RANGE}
        loading={false}
        error=""
        proposals={[]}
        onOpen={() => {}}
        onRange={() => {}}
        onOpenUnused={() => {
          unusedClicks += 1;
        }}
      />
    );
    const tree = await settle(el, own);
    const unusedBtn = byText(tree, "button", "Unused skills")[0];
    expect(unusedBtn).toBeDefined();
    (unusedBtn!.props.onClick as () => void)();
    expect(unusedClicks).toBe(1);

    const hideBtn = byText(tree, "button", "Hide charts")[0];
    expect(hideBtn).toBeDefined();
    (hideBtn!.props.onClick as () => void)();
    expect(store.get("omms-skills-charts-open")).toBe("0");
  });
});
