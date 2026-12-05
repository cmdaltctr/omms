import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import * as fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

let logThrows = false;
mock.module("../src/services/logger.js", () => ({
  log: () => {
    if (logThrows) throw new Error("ENOSPC");
  },
}));

// Restore all puts every archived skill back where it was, from Archive, Archive all
// or Auto archive alike. A skill that cannot go back is reported and stays archived.

const NOW = Date.UTC(2026, 11, 5, 12);

let baseDir: string;
let watched: string;

function addSkill(relDir: string): string {
  const dir = join(watched, relDir);
  mkdirSync(dir, { recursive: true });
  const name = relDir.split("/").at(-1)!;
  writeFileSync(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: ${name} skill\n---\n`);
  return dir;
}

/** A grouped archive entry, as Auto archive leaves it. */
function addGroupedEntry(group: string, name: string, originalPath: string): string {
  const dir = join(watched, "archived", group, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md.archived"), `---\nname: ${name}\n---\nBody\n`);
  writeFileSync(
    join(dir, ".omms-archived.json"),
    JSON.stringify({
      version: 1,
      name,
      group,
      originalPath,
      indexedPath: join(originalPath, "SKILL.md"),
      archivedAt: 1_700_000_000_000,
      files: 1,
      links: [],
    })
  );
  return dir;
}

/** Makes the folder move of one archived skill throw, the same way on every system. */
function failMoveOf(name: string) {
  const real = fs.renameSync;
  return spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (String(from).endsWith(join("archived", name))) {
      throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    }
    return real(from, to);
  });
}

async function setup() {
  const { CONFIG } = await import("../src/config.js");
  CONFIG.storagePath = join(baseDir, "store");
  const { SkillStore, skillsDbPath } = await import("../src/services/storage/skills/store.js");
  const { clearSkillIndexCache } = await import("../src/services/skill-learning/skill-index.js");
  const ops = await import("../src/core/skill-operations.js");
  clearSkillIndexCache();
  const deps = {
    enabled: false,
    store: new SkillStore(skillsDbPath(join(baseDir, "store"))),
    folders: [watched],
    model: { ready: false, callTool: async () => ({ success: false, code: "no", message: "" }) },
    appliedBy: "agent" as const,
    now: () => NOW,
    home: baseDir,
  };
  return (mode: string, args: Record<string, unknown> = {}) =>
    ops.runSkillOperation(mode, args, deps);
}

beforeEach(() => {
  baseDir = mkdtempSync(join(tmpdir(), "skill-restore-all-"));
  watched = join(baseDir, ".agents", "skills");
  mkdirSync(watched, { recursive: true });
});

afterEach(async () => {
  logThrows = false;
  await cleanupTursoTestDirectory(baseDir);
});

describe("restore all archived skills", () => {
  it("previews every archived skill, flat and grouped, and changes no file", async () => {
    addSkill("s-old");
    mkdirSync(join(watched, "vendor"));
    const run = await setup();
    await run("archive", { skill: "s-old", confirm: true });
    const grouped = addGroupedEntry("tools", "s-grp", join(watched, "vendor", "s-grp"));

    const preview = await run("restore-all");

    expect(preview.success).toBe(true);
    expect(preview.code).toBe("preview");
    expect(preview.text).toContain("Restore all preview: 2 skills go back to their folders.");
    expect(preview.text).toContain("- s-old -> ~/.agents/skills/s-old");
    expect(preview.text).toContain("- s-grp -> ~/.agents/skills/vendor/s-grp");
    expect(existsSync(join(grouped, "SKILL.md.archived"))).toBe(true);
    expect(existsSync(join(watched, "s-old"))).toBe(false);
  });

  it("restores every archived skill with confirm: true", async () => {
    addSkill("s-old");
    mkdirSync(join(watched, "vendor"));
    const run = await setup();
    await run("archive", { skill: "s-old", confirm: true });
    addGroupedEntry("tools", "s-grp", join(watched, "vendor", "s-grp"));

    const done = await run("restore-all", { confirm: true });

    expect(done.success).toBe(true);
    expect(done.code).toBe("restored");
    expect((done.data as { restored: number }).restored).toBe(2);
    expect(existsSync(join(watched, "s-old", "SKILL.md"))).toBe(true);
    expect(existsSync(join(watched, "vendor", "s-grp", "SKILL.md"))).toBe(true);
    expect(existsSync(join(watched, "archived", "tools"))).toBe(false);
  });

  it("leaves a skill whose folder is taken archived and restores the rest", async () => {
    addSkill("s-old");
    addSkill("s-two");
    const run = await setup();
    await run("archive", { skill: "s-old", confirm: true });
    await run("archive", { skill: "s-two", confirm: true });
    addSkill("s-old"); // a new skill now uses the old folder

    const preview = await run("restore-all");
    expect(preview.text).toContain("Restore all preview: 1 skills go back to their folders.");
    expect(preview.text).toContain("Cannot restore (1):");
    expect(preview.text).toMatch(/- s-old: .+/);

    const done = await run("restore-all", { confirm: true });
    expect(done.success).toBe(true);
    expect((done.data as { restored: number }).restored).toBe(1);
    expect(existsSync(join(watched, "s-two", "SKILL.md"))).toBe(true);
    expect(existsSync(join(watched, "archived", "s-old", "SKILL.md.archived"))).toBe(true);
    expect(done.text).toContain("Not restored (1):");
  });

  it("previews only one of two archives from the same folder, as confirm restores only one", async () => {
    addSkill("s-dup");
    const run = await setup();
    await run("archive", { skill: "s-dup", confirm: true });
    addSkill("s-dup"); // a second copy, archived again from the same folder
    await run("archive", { skill: "s-dup", confirm: true });

    const preview = await run("restore-all");
    expect(preview.text).toContain("Restore all preview: 1 skills go back to their folders.");
    expect(preview.text).toContain("Cannot restore (1):");
    const data = preview.data as { skills: unknown[]; refused: { code: string }[] };
    expect(data.skills).toHaveLength(1);
    expect(data.refused.map((r) => r.code)).toEqual(["target-exists"]);

    const done = await run("restore-all", { confirm: true });
    expect((done.data as { restored: number }).restored).toBe(1);
  });

  it("restores the rest when one move throws, and reports that skill", async () => {
    addSkill("s-a");
    addSkill("s-b");
    addSkill("s-c");
    const run = await setup();
    for (const name of ["s-a", "s-b", "s-c"]) await run("archive", { skill: name, confirm: true });
    const spy = failMoveOf("s-b");

    const done = await run("restore-all", { confirm: true });
    spy.mockRestore();
    expect(done.success).toBe(true);
    expect(done.code).toBe("restored");
    expect((done.data as { restored: number }).restored).toBe(2);
    expect(existsSync(join(watched, "s-a", "SKILL.md"))).toBe(true);
    expect(existsSync(join(watched, "s-c", "SKILL.md"))).toBe(true);
    const refused = (done.data as { refused: { name: string; code: string }[] }).refused;
    expect(refused.map((r) => [r.name, r.code])).toEqual([["s-b", "error"]]);
  });

  it("restores every skill when the log cannot be written", async () => {
    addSkill("s-a");
    addSkill("s-b");
    const run = await setup();
    await run("archive", { skill: "s-a", confirm: true });
    await run("archive", { skill: "s-b", confirm: true });
    const spy = failMoveOf("s-a");
    logThrows = true;

    const done = await run("restore-all", { confirm: true });
    spy.mockRestore();
    expect(done.success).toBe(true);
    expect(existsSync(join(watched, "s-b", "SKILL.md"))).toBe(true);
    const refused = (done.data as { refused: { name: string; code: string }[] }).refused;
    expect(refused.map((r) => [r.name, r.code])).toEqual([["s-a", "error"]]);
    expect((done.data as { restored: number }).restored).toBe(1);
  });

  it("says so when no skill is archived", async () => {
    const run = await setup();
    const reply = await run("restore-all", { confirm: true });
    expect(reply.success).toBe(true);
    expect(reply.code).toBe("none");
    expect(reply.text).toBe("No archived skill to restore.");
  });
});
