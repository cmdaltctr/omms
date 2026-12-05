import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { FolderRow, SkillRow } from "../src/lib/skills-api.ts";

const FOLDER = "/home/u/.agents/skills";

const folders: FolderRow[] = [
  { path: FOLDER, display: "~/.agents/skills", skills: 2, realSkills: 2, exists: true },
];

const skill = (path: string): SkillRow => ({
  name: path.split("/").at(-2)!,
  path,
  notInWatchedFolder: false,
  uses: 0,
  failedTurns: 0,
  attention: 0.5,
  lastUsedAt: null,
  mode: "manual",
  suggested: false,
  modified: false,
  lastAppliedAt: null,
  description: "",
});

describe("skill subfolder", () => {
  it("names the folders between the watched folder and the skill folder", async () => {
    const { subfolderOf } = await import("../src/lib/skills-model.ts");
    expect(subfolderOf(`${FOLDER}/s-skills/s-handoff/SKILL.md`, FOLDER)).toBe("s-skills/");
    expect(subfolderOf(`${FOLDER}/web/search/s-web/SKILL.md`, FOLDER)).toBe("web/search/");
    expect(subfolderOf(`${FOLDER}/s-plan/SKILL.md`, FOLDER)).toBeNull();
    expect(subfolderOf(`${FOLDER}-extra/vendor/alpha/SKILL.md`, FOLDER)).toBeNull();
    expect(subfolderOf(`${FOLDER}/vendor/alpha/SKILL.md`, `${FOLDER}/`)).toBe("vendor/");
    expect(subfolderOf("C:\\u\\skills\\vendor\\x\\SKILL.md", "C:\\u\\skills")).toBe("vendor\\");
  });

  it("shows the subfolder after the watched folder on an unused row", async () => {
    const { UnusedSkills } = await import("../src/lib/components/skills/UnusedSkills.tsx");
    const render = (path: string) =>
      renderToStaticMarkup(
        <UnusedSkills
          skills={[skill(path)]}
          folders={folders}
          period="Last 30 days"
          lastDays={true}
          onOpen={() => {}}
          onArchive={() => {}}
          onDelete={() => {}}
          onLockChanged={() => {}}
          onBulk={() => {}}
        />
      ).replace(/<[^>]+>/g, "");

    expect(render(`${FOLDER}/s-skills/s-handoff/SKILL.md`)).toContain(
      "~/.agents/skills · s-skills/ · Never used"
    );
    expect(render(`${FOLDER}/s-plan/SKILL.md`)).toContain("~/.agents/skills · Never used");
  });
});
