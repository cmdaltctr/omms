import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "bun:test";

const view = readFileSync(
  join(import.meta.dir, "../web/src/lib/components/skills/SkillsView.tsx"),
  "utf8"
);
const detail = readFileSync(
  join(import.meta.dir, "../web/src/lib/components/skills/SkillDetail.tsx"),
  "utf8"
);
const toc = readFileSync(
  join(import.meta.dir, "../web/src/lib/components/skills/SkillToc.tsx"),
  "utf8"
);
// Read, not import: the module's own $lib import only resolves inside the app.
const sectionsSource = readFileSync(
  join(import.meta.dir, "../web/src/lib/skills-sections.ts"),
  "utf8"
);
const ids = [...sectionsSource.matchAll(/id: "(skills-section-[a-z-]+)"/g)].map((m) => m[1]);

describe("the Skills page sections and table of contents", () => {
  it("no longer mounts PageToc on the list view, uses SectionChips, and keeps PageToc on the skill view", () => {
    expect(view).not.toContain("PageToc");
    expect(view).toContain("<SectionChips");
    expect(view).toContain("<SkillDetail");
    expect(detail).toContain("<SkillToc");
    expect(toc).toContain("<PageToc");
  });

  it("lists Activity and all six Skills chip sections, each with a unique skills-section id", () => {
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      "skills-section-ranked",
      "skills-section-pending",
      "skills-section-recent",
      "skills-section-ideas",
      "skills-section-folders",
      "skills-section-recording",
      "skills-section-activity",
    ]);
  });
});
