import { describe, expect, it } from "bun:test";

describe("normaliseActivity with new fields", () => {
  it("defaults missing new fields to empty and reads populated breakdowns, previous and unused", async () => {
    const { normaliseActivity } = await import("../src/lib/skill-activity.ts");
    const empty = normaliseActivity({ days: [], topSkills: [], totals: {} });
    expect(empty.hosts).toEqual([]);
    expect(empty.projects).toEqual([]);
    expect(empty.projectTotal).toBe(0);
    expect(empty.methods).toEqual([]);
    expect(empty.previous).toBeNull();
    expect(empty.unused).toEqual([]);

    const full = normaliseActivity({
      bucket: "day",
      series: [{ key: "2026-10-01", uses: 5, failed: 1 }],
      days: [{ day: "2026-10-01", uses: 5, failed: 1 }],
      topSkills: [{ name: "s-a", path: "/p/s-a/SKILL.md", uses: 5, failed: 1 }],
      topTotal: 1,
      hosts: [{ host: "pi", uses: 5, failed: 1 }, { uses: 2 }],
      projects: [
        { project: "omms", uses: 4, failed: 1 },
        { project: null, uses: 1, failed: 0 },
      ],
      projectTotal: 14,
      methods: [
        { method: "tool", uses: 3, failed: 1 },
        { method: "command", uses: 2, failed: 0 },
        { method: "bogus", uses: 1, failed: 0 },
      ],
      previous: { uses: 4, failed: 2, activeSkills: 1, start: 100, end: 200 },
      unused: [
        { name: "s-old", path: "/p/s-old/SKILL.md", lastUsedAt: 12345 },
        {
          name: "s-rare",
          path: "/p/s-rare/SKILL.md",
          lastUsedAt: null,
          locked: true,
          description: "Rare work",
        },
        { name: "bad" },
      ],
      totals: { uses: 5, failed: 1, activeSkills: 1 },
      available: { months: ["2026-10"], years: [2026] },
    });
    expect(full.hosts).toEqual([{ host: "pi", uses: 5, failed: 1 }]);
    expect(full.projects).toEqual([
      { project: "omms", uses: 4, failed: 1 },
      { project: null, uses: 1, failed: 0 },
    ]);
    expect(full.projectTotal).toBe(14);
    expect(full.methods).toEqual([
      { method: "tool", uses: 3, failed: 1 },
      { method: "command", uses: 2, failed: 0 },
    ]);
    expect(full.previous).toEqual({ uses: 4, failed: 2, activeSkills: 1, start: 100, end: 200 });
    // An older server sends no lock or description; they read as unlocked and empty.
    expect(full.unused).toEqual([
      {
        name: "s-old",
        path: "/p/s-old/SKILL.md",
        lastUsedAt: 12345,
        locked: false,
        description: "",
      },
      {
        name: "s-rare",
        path: "/p/s-rare/SKILL.md",
        lastUsedAt: null,
        locked: true,
        description: "Rare work",
      },
    ]);
  });
});

describe("failedShareRows", () => {
  it("filters to uses >= 3 and failed > 0, sorts by share desc and caps to limit", async () => {
    const { failedShareRows } = await import("../src/lib/skill-activity.ts");
    const rows = failedShareRows(
      [
        { name: "too-few", path: "/a", uses: 2, failed: 2 },
        { name: "no-fail", path: "/b", uses: 10, failed: 0 },
        { name: "low", path: "/c", uses: 10, failed: 2 },
        { name: "high", path: "/d", uses: 10, failed: 4 },
        { name: "mid", path: "/e", uses: 3, failed: 1 },
      ],
      { minUses: 3, limit: 2 }
    );
    expect(rows).toEqual([
      { name: "high", path: "/d", uses: 10, failed: 4, share: 40 },
      { name: "mid", path: "/e", uses: 3, failed: 1, share: 33 },
    ]);
  });
});

describe("periodChange", () => {
  it("handles up, down, same, new, none and the 999% cap", async () => {
    const { periodChange } = await import("../src/lib/skill-activity.ts");
    expect(periodChange(60, 50)).toEqual({ kind: "up", percent: 20, capped: false });
    expect(periodChange(19, 20)).toEqual({ kind: "down", percent: 5, capped: false });
    expect(periodChange(10, 10)).toEqual({ kind: "same", percent: 0, capped: false });
    expect(periodChange(5, 0)).toEqual({ kind: "new", percent: 0, capped: false });
    expect(periodChange(0, 0)).toEqual({ kind: "none", percent: 0, capped: false });
    expect(periodChange(5, null)).toEqual({ kind: "none", percent: 0, capped: false });
    expect(periodChange(1500, 1)).toEqual({ kind: "up", percent: 999, capped: true });
  });
});

describe("decisionTimes and formatDuration", () => {
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const id = (msg: string) => msg;

  it("computes median for person/agent applied and rejected proposals, skipping automatic/undone/stale/pending", async () => {
    const { decisionTimes } = await import("../src/lib/skill-activity.ts");
    expect(decisionTimes([])).toEqual({ median: null, count: 0 });

    const base = 1_700_000_000_000;
    const proposals = [
      {
        state: "applied" as const,
        appliedBy: "person" as const,
        createdAt: base,
        updatedAt: base + HOUR,
      },
      {
        state: "applied" as const,
        appliedBy: "agent" as const,
        createdAt: base,
        updatedAt: base + DAY,
      },
      { state: "rejected" as const, appliedBy: null, createdAt: base, updatedAt: base + 3 * DAY },
      // Excluded:
      {
        state: "applied" as const,
        appliedBy: "automatic" as const,
        createdAt: base,
        updatedAt: base + 10,
      },
      {
        state: "undone" as const,
        appliedBy: "person" as const,
        createdAt: base,
        updatedAt: base + 10 * DAY,
      },
      { state: "stale" as const, appliedBy: null, createdAt: base, updatedAt: base + 5 * DAY },
      { state: "pending" as const, appliedBy: null, createdAt: base, updatedAt: base + 5 * DAY },
    ];
    expect(decisionTimes(proposals)).toEqual({ median: DAY, count: 3 });

    // Even count averages the two middle values.
    const even = decisionTimes([
      {
        state: "applied" as const,
        appliedBy: "person" as const,
        createdAt: base,
        updatedAt: base + 2 * HOUR,
      },
      { state: "rejected" as const, appliedBy: null, createdAt: base, updatedAt: base + 4 * HOUR },
    ]);
    expect(even).toEqual({ median: 3 * HOUR, count: 2 });
  });

  it("formats durations in minutes under 1 hour, hours under 1 day, then days and hours", async () => {
    const { formatDuration } = await import("../src/lib/skill-activity.ts");
    expect(formatDuration(30_000, id)).toBe("< 1 minute");
    expect(formatDuration(15 * 60_000, id)).toBe("15 minutes");
    expect(formatDuration(HOUR, id)).toBe("1 hour");
    expect(formatDuration(5 * HOUR, id)).toBe("5 hours");
    expect(formatDuration(DAY, id)).toBe("1 day");
    expect(formatDuration(DAY + 4 * HOUR, id)).toBe("1 day 4 hours");
    expect(formatDuration(3 * DAY, id)).toBe("3 days");
  });
});
