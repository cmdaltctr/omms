import { describe, expect, it } from "bun:test";
import {
  archiveAllConfirmBody,
  autoArchiveConfirmBody,
  bulkReasonText,
  bulkScopeBody,
  bulkRangeFields,
  groupNameProblem,
  retargetGroup,
  summariseResults,
  type BulkRow,
} from "../src/lib/skills-bulk-archive.ts";

const row = (name: string, group?: string): BulkRow => ({
  name,
  path: `/home/u/.agents/skills/${name}/SKILL.md`,
  target: `~/.agents/skills/archived/${group ? `${group}/` : ""}${name}`,
});
const same = (text: string) => text;

const LAST_30 = { bucket: "day", month: null } as const;

describe("bulkRangeFields", () => {
  it("maps every Activity range to the request fields the server reads", () => {
    expect(bulkRangeFields(LAST_30)).toEqual({ days: 30 });
    expect(bulkRangeFields({ bucket: "day", month: "2026-09" })).toEqual({
      bucket: "day",
      month: "2026-09",
    });
    expect(bulkRangeFields({ bucket: "month", year: 2025 })).toEqual({
      bucket: "month",
      year: 2025,
    });
    expect(bulkRangeFields({ bucket: "year" })).toEqual({ bucket: "year" });
  });
});

describe("bulkScopeBody", () => {
  it("carries the folder, the trimmed name filter and the range fields", () => {
    expect(bulkScopeBody({ folder: "/f", query: " run ", range: LAST_30 })).toEqual({
      folder: "/f",
      query: "run",
      days: 30,
    });
    expect(bulkScopeBody({ query: "run", range: { bucket: "day", month: "2026-09" } })).toEqual({
      query: "run",
      bucket: "day",
      month: "2026-09",
    });
    expect(bulkScopeBody({ range: { bucket: "month", year: 2025 } })).toEqual({
      bucket: "month",
      year: 2025,
    });
    expect(bulkScopeBody({ range: { bucket: "year" } })).toEqual({ bucket: "year" });
  });
  it("leaves out an empty folder and an empty name filter", () => {
    expect(bulkScopeBody({ folder: "", query: "  ", range: LAST_30 })).toEqual({ days: 30 });
  });
});

describe("confirm bodies", () => {
  it("archive all sends the scope, confirm and the previewed paths", () => {
    const rows = [row("s-a"), row("s-b")];
    expect(archiveAllConfirmBody({ query: "s-", range: LAST_30 }, rows)).toEqual({
      query: "s-",
      days: 30,
      confirm: true,
      skills: rows.map((r) => r.path),
    });
  });
  it("auto archive sends the edited groups, every previewed path and the method", () => {
    const a = row("cloudflare-one", "cloudflare");
    const b = row("cloudflare-workers", "cloudflare");
    const c = row("s-solo");
    expect(
      autoArchiveConfirmBody(
        { range: LAST_30 },
        "name",
        [{ name: "cf", skills: [a, b] }],
        [a, b, c]
      )
    ).toEqual({
      days: 30,
      method: "name",
      confirm: true,
      groups: [{ name: "cf", skills: [a.path, b.path] }],
      skills: [a.path, b.path, c.path],
    });
  });
});

describe("groupNameProblem mirrors the server rule", () => {
  it.each([
    ["", "group-empty"],
    ["a".repeat(41), "group-too-long"],
    ["archived", "group-reserved"],
    ["../x", "group-bad-characters"],
    ["Cloud", "group-bad-characters"],
    ["my group", "group-bad-characters"],
    ["-a", "group-bad-dashes"],
    ["a-", "group-bad-dashes"],
    ["a--b", "group-bad-dashes"],
  ])("refuses %p with %s", (name, code) => {
    expect(groupNameProblem(name)).toBe(code);
  });
  it.each(["cloudflare", "cf-2", "a".repeat(40), "archived-old", "2026"])("accepts %p", (name) => {
    expect(groupNameProblem(name)).toBeNull();
  });
});

describe("retargetGroup", () => {
  const target = "~/.agents/skills/archived/cloudflare/cloudflare-workers";
  it("swaps the group folder", () => {
    expect(retargetGroup(target, "cf")).toBe("~/.agents/skills/archived/cf/cloudflare-workers");
  });
  it("drops the group folder for a skill that goes flat", () => {
    expect(retargetGroup(target, null)).toBe("~/.agents/skills/archived/cloudflare-workers");
  });
});

describe("summariseResults", () => {
  it("splits moved skills from refused ones", () => {
    const moved = { name: "s-a", path: "p1", code: "archived", group: "g" };
    const used = { name: "s-b", path: "p2", code: "now-used", message: "m" };
    expect(summariseResults([moved, used])).toEqual({ moved: [moved], refused: [used] });
  });
});

describe("bulkReasonText", () => {
  it("words the codes only the bulk routes return", () => {
    expect(bulkReasonText("now-used", "raw", same)).toBe(
      "This skill was used after the preview, so it stays in place."
    );
    expect(bulkReasonText("locked", "raw", same)).toBe(
      "This skill was locked after the preview, so it stays in place."
    );
    expect(bulkReasonText("not-unused", "raw", same)).toBe(
      "This skill is not among the unused skills shown, so it stays in place."
    );
    expect(bulkReasonText("recording-off", "raw", same)).toContain("Skill learning is off");
    expect(bulkReasonText("group-reserved", "raw", same)).toBe(
      "The name archived is reserved. Pick another group name."
    );
  });
  it("uses the single skill wording for archive refusals and the server text for the rest", () => {
    expect(bulkReasonText("outside-watched", "raw", same)).toContain(
      "outside every watched folder"
    );
    expect(bulkReasonText("error", "Disk full", same)).toBe("Disk full");
  });
});
