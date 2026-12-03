import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ModifiedFilterControl } from "../src/lib/components/skills/ModifiedFilterControl.tsx";
import { SkillInfoPanel, SkillInfo } from "../src/lib/components/skills/SkillInfo.tsx";
import { SkillList } from "../src/lib/components/skills/SkillList.tsx";
import { SkillsPage } from "../src/lib/components/skills/SkillsView.tsx";
import { UnusedSkills } from "../src/lib/components/skills/UnusedSkills.tsx";
import type { SkillActivity, SkillRow, SkillsOverview } from "../src/lib/skills-api.ts";
import { applyModifiedFilter, modifiedCounts } from "../src/lib/skills-modified.ts";
import { filterMostUsed, mostUsed, shareText, usesLine } from "../src/lib/skills-most-used.ts";
import { translateSettings } from "../src/lib/i18n/settings.ts";
import { DEFAULT_RANGE } from "../src/lib/skill-activity.ts";

const skill = (name: string, uses: number, over: Partial<SkillRow> = {}): SkillRow => ({
  name,
  path: `/home/u/.agents/skills/${name}/SKILL.md`,
  notInWatchedFolder: false,
  uses,
  failedTurns: 0,
  attention: 0.5,
  lastUsedAt: null,
  mode: "manual",
  suggested: false,
  modified: false,
  lastAppliedAt: null,
  description: "",
  ...over,
});
const folders = [
  { path: "/home/u/.agents/skills", display: "~/.agents/skills", skills: 6, exists: true },
];
const en = (message: string) => message;

describe("most used ranking", () => {
  const list = [
    skill("zeta", 0),
    skill("openspec-propose", 21),
    skill("s-handoff", 32),
    skill("beta", 21),
    skill("never", 0),
  ];

  it("keeps used skills only, most used first, then by name, numbered from 1", () => {
    const rows = mostUsed(list);
    expect(rows.map((row) => [row.rank, row.skill.name])).toEqual([
      [1, "s-handoff"],
      [2, "beta"],
      [3, "openspec-propose"],
    ]);
  });

  it("gives each row its share of every use in the list", () => {
    const rows = mostUsed([skill("s-handoff", 32), skill("openspec-propose", 21), skill("x", 0)]);
    expect(rows.map((row) => shareText(row.skill.uses, row.total))).toEqual(["60%", "40%"]);
  });

  it("keeps the rank a row had before the name filter", () => {
    const rows = filterMostUsed(mostUsed(list), "OPENSPEC");
    expect(rows.map((row) => [row.rank, row.skill.name])).toEqual([[3, "openspec-propose"]]);
    expect(filterMostUsed(mostUsed(list), "  ").map((row) => row.rank)).toEqual([1, 2, 3]);
  });
});

describe("share of calls", () => {
  it("rounds to a whole percent", () => {
    expect(shareText(32, 53)).toBe("60%");
    expect(shareText(21, 53)).toBe("40%");
    expect(shareText(5, 5)).toBe("100%");
  });

  it('says "<1%" above zero and below one percent, before rounding', () => {
    expect(shareText(1, 400)).toBe("<1%");
    // 0.75% would round up to 1%; the rule looks at the share itself.
    expect(shareText(3, 400)).toBe("<1%");
    expect(shareText(4, 400)).toBe("1%");
    expect(shareText(0, 400)).toBe("0%");
  });

  it("writes the line with the right plural in English", () => {
    expect(usesLine(1, 400, "en", en)).toBe("1 use · <1% of calls");
    expect(usesLine(32, 53, "en", en)).toBe("32 uses · 60% of calls");
    expect(usesLine(1200, 1200, "en", en)).toBe("1,200 uses · 100% of calls");
  });

  it("writes the line in Chinese", () => {
    const zh = (message: string) => translateSettings(message, "zh");
    expect(usesLine(1, 400, "zh", zh)).toBe("1 次使用 · 占调用 <1%");
    expect(usesLine(32, 53, "zh", zh)).toBe("32 次使用 · 占调用 60%");
  });

  it("writes the line with the Arabic count forms", () => {
    const ar = (message: string) => translateSettings(message, "ar");
    expect(usesLine(1, 400, "ar", ar)).toBe("استخدام واحد · <1% من الاستدعاءات");
    expect(usesLine(2, 4, "ar", ar)).toBe("استخدامان · 50% من الاستدعاءات");
    expect(usesLine(3, 6, "ar", ar)).toBe("3 استخدامات · 50% من الاستدعاءات");
    expect(usesLine(11, 22, "ar", ar)).toBe("11 استخداماً · 50% من الاستدعاءات");
    expect(usesLine(100, 200, "ar", ar)).toBe("100 استخدام · 50% من الاستدعاءات");
  });
});

describe("filter row", () => {
  const counts = {
    all: 273,
    "most-used": 12,
    "not-modified": 270,
    modified: 3,
    suggested: 5,
    unused: 2,
  };
  const render = (value: keyof typeof counts) =>
    renderToStaticMarkup(
      <ModifiedFilterControl value={value} counts={counts} onChange={() => {}} />
    );
  const button = (html: string, label: string) =>
    html.split("<button").find((part) => part.includes(label)) ?? "";

  it("offers Most used with its count right after All", () => {
    const html = render("all");
    const labels = [...html.matchAll(/role="radio"[^>]*>([^<]+)</g)].map((m) => m[1]);
    expect(labels).toEqual([
      "All (273)",
      "Most used (12)",
      "Not modified (270)",
      "Modified (3)",
      "Suggested (5)",
      "Unused (2)",
    ]);
  });

  it("makes Most used the only blue chip, Not modified neutral and Unused red, chosen or not", () => {
    for (const value of ["all", "most-used", "not-modified", "unused"] as const) {
      const html = render(value);
      expect(button(html, "Most used (12)")).toContain("text-status-info");
      expect(button(html, "Not modified (270)")).not.toContain("status-info");
      expect(button(html, "Not modified (270)")).not.toContain("text-status-");
      expect(button(html, "Unused (2)")).toContain("text-destructive-label");
      expect(button(html, "Unused (2)")).not.toContain("status-warning");
      expect(html.split("status-info").length).toBeGreaterThan(1);
      for (const other of ["All (273)", "Not modified", "Modified (3)", "Unused (2)"]) {
        expect(button(html, other)).not.toContain("status-info");
      }
    }
    expect(render("most-used")).toContain("bg-status-info/20");
    expect(render("unused")).toContain("bg-destructive/20");
    expect(render("all")).not.toContain("bg-destructive/20");
  });

  it("gives Not modified the tone of All", () => {
    const idle = render("all");
    const strip = (part: string) => /class="([^"]*)"/.exec(part)?.[1];
    expect(strip(button(render("most-used"), "Not modified"))).toBe(
      strip(button(render("most-used"), "All (273)"))
    );
    expect(strip(button(render("not-modified"), "Not modified"))).toBe(
      strip(button(idle, "All (273)"))
    );
  });

  it("counts used skills for Most used", () => {
    const list = [skill("a", 3), skill("b", 0), skill("c", 1)];
    expect(modifiedCounts(list, 4)["most-used"]).toBe(2);
    expect(applyModifiedFilter(list, "most-used").map((row) => row.name)).toEqual(["a", "c"]);
  });
});

describe("info button", () => {
  it("names the skill in its accessible label", () => {
    const html = renderToStaticMarkup(
      <SkillInfo skill={skill("cloudflare-workers", 1)} folders={folders} />
    );
    expect(html).toContain('aria-label="About cloudflare-workers"');
    expect(html).toContain('aria-expanded="false"');
  });

  it("shows the name, the folder and the description", () => {
    const html = renderToStaticMarkup(
      <SkillInfoPanel
        skill={skill("cloudflare-workers", 1, {
          description: "Deploy and debug Cloudflare Workers",
        })}
        folders={folders}
      />
    );
    expect(html).toContain("cloudflare-workers");
    expect(html).toContain("~/.agents/skills/cloudflare-workers");
    expect(html).toContain("Deploy and debug Cloudflare Workers");
    expect(html).not.toContain("This skill has no description.");
  });

  it("says so when the skill has no description, in every language", () => {
    const html = renderToStaticMarkup(
      <SkillInfoPanel skill={skill("s-bare", 1, { description: "  " })} folders={folders} />
    );
    expect(html).toContain("This skill has no description.");
    // Server rendering is always English; the tables carry the other two languages.
    for (const language of ["zh", "ar"] as const) {
      for (const message of ["This skill has no description.", "About {name}"]) {
        expect(translateSettings(message, language)).not.toBe(message);
      }
    }
  });

  it("sits beside the name in ranked rows, outside the row button", () => {
    const html = renderToStaticMarkup(
      <SkillList skills={[skill("alpha", 2)]} folders={folders} onOpen={() => {}} />
    );
    expect(html).toContain('aria-label="About alpha"');
    // The row button closes before the info button opens, so no button sits inside another.
    const row = html.indexOf("<button");
    const rowEnd = html.indexOf("</button>", row);
    expect(html.indexOf('aria-label="About alpha"')).toBeGreaterThan(rowEnd);
  });

  it("sits beside the name in Unused rows", () => {
    const html = renderToStaticMarkup(
      <UnusedSkills
        skills={[{ ...skill("s-rare", 0), locked: false }]}
        folders={folders}
        period="the last 30 days"
        lastDays
        onOpen={() => {}}
        onArchive={() => {}}
        onDelete={() => {}}
        onLockChanged={() => {}}
      />
    );
    expect(html).toContain('aria-label="About s-rare"');
  });
});

describe("the page", () => {
  const overview = (skills: SkillRow[]): SkillsOverview => ({ recording: true, skills, folders });
  const activity = (unused: SkillActivity["unused"]) =>
    ({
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
      unused,
      totals: { uses: 0, failed: 0, activeSkills: 0 },
      available: { months: [], years: [] },
    }) as SkillActivity;
  const page = (
    skills: SkillRow[],
    filter: "all" | "most-used" | "unused",
    query = "",
    unused: SkillActivity["unused"] = []
  ) =>
    renderToStaticMarkup(
      <SkillsPage
        overview={overview(skills)}
        turns={10}
        pending={[]}
        recent={[]}
        error=""
        query={query}
        modifiedFilter={filter}
        activityState={{
          activity: activity(unused),
          loading: false,
          error: "",
          range: DEFAULT_RANGE,
          shownRange: DEFAULT_RANGE,
          onRange: () => {},
        }}
        onModifiedFilter={() => {}}
        onQuery={() => {}}
        onOpen={() => {}}
        onPendingChange={() => {}}
        onRecentChange={() => {}}
        onReload={() => {}}
      />
    );
  const used = [skill("other", 0), skill("openspec-propose", 21), skill("s-handoff", 32)];

  it("lists Most used with rank labels and the share line", () => {
    const html = page(used, "most-used");
    expect(html).toContain("Most used (2)");
    expect(html).toMatch(/\(1\)[\s\S]*s-handoff[\s\S]*32 uses · 60% of calls/);
    expect(html).toMatch(/\(2\)[\s\S]*openspec-propose[\s\S]*21 uses · 40% of calls/);
    expect(html).not.toContain(">other<");
  });

  it("keeps the rank when the name filter hides higher rows", () => {
    const html = page(used, "most-used", "openspec");
    expect(html).toContain("openspec-propose");
    expect(html).not.toContain("s-handoff");
    expect(html).toMatch(/\(2\)[\s\S]*openspec-propose/);
    expect(html).not.toContain("(1)");
  });

  it("says so when no skill was used", () => {
    expect(page([skill("a", 0)], "most-used")).toContain("No skill was used in the last 30 days.");
    expect(page(used, "most-used", "zzz")).toContain("No skill matches this name.");
  });

  it("filters the Unused list by name", () => {
    const names = ["cloudflare-workers", "cloudflare-email-service", "s-rare"];
    const unused = names.map((name) => ({
      name,
      path: `/home/u/.agents/skills/${name}/SKILL.md`,
      lastUsedAt: null,
      locked: false,
      description: "",
    }));
    const html = page(
      names.map((name) => skill(name, 0)),
      "unused",
      "clou",
      unused
    );
    expect(html).toContain("cloudflare-workers");
    expect(html).toContain("cloudflare-email-service");
    expect(html).not.toContain("s-rare");
  });

  it("keeps one name box in a wrapping row with the chips", () => {
    for (const filter of ["all", "most-used", "unused"] as const) {
      const html = page(used, filter);
      expect(html.match(/aria-label="Filter skills by name"/g)).toHaveLength(1);
      const row = /<div[^>]*data-skills-filter-row[^>]*>/.exec(html)?.[0] ?? "";
      expect(row).toContain("flex-wrap");
      const start = html.indexOf(row);
      const inside = html.slice(start);
      expect(inside.indexOf('role="radiogroup"')).toBeGreaterThan(-1);
      expect(inside.indexOf('aria-label="Filter skills by name"')).toBeGreaterThan(-1);
      // The box takes the full width when the row wraps, so it never sits off screen.
      expect(/<input[^>]*aria-label="Filter skills by name"[^>]*>/.exec(html)?.[0]).toContain(
        "w-full"
      );
    }
  });
});
