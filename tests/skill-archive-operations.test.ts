import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

mock.module("../src/services/logger.js", () => ({ log: () => {} }));

const NOW = Date.UTC(2026, 11, 3, 12);

let baseDir: string;
let watchedA: string;
let watchedB: string;
let outsideDir: string;

function addSkill(parent: string, folderName: string, skillName = folderName): string {
  const dir = join(parent, folderName);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "SKILL.md");
  writeFileSync(path, `---\nname: ${skillName}\ndescription: ${skillName} skill\n---\nBody\n`);
  return path;
}

async function setup(folders?: string[]) {
  const { CONFIG } = await import("../src/config.js");
  CONFIG.storagePath = join(baseDir, "store");
  const { SkillStore, skillsDbPath } = await import("../src/services/storage/skills/store.js");
  const { clearSkillIndexCache } = await import("../src/services/skill-learning/skill-index.js");
  const ops = await import("../src/core/skill-operations.js");
  clearSkillIndexCache();
  const store = new SkillStore(skillsDbPath(join(baseDir, "store")));
  const deps = {
    enabled: false,
    store,
    folders: folders ?? [watchedA, watchedB],
    model: { ready: false, callTool: async () => ({ success: false, code: "no", message: "" }) },
    appliedBy: "agent" as const,
    now: () => NOW,
    home: baseDir,
  };
  return {
    run: (mode: string, args: Record<string, unknown> = {}) =>
      ops.runSkillOperation(mode, args, deps),
  };
}

beforeEach(() => {
  baseDir = mkdtempSync(join(tmpdir(), "skill-archive-ops-"));
  watchedA = join(baseDir, ".agents", "skills");
  watchedB = join(baseDir, ".claude", "skills");
  outsideDir = join(baseDir, "outside");
  mkdirSync(watchedA, { recursive: true });
  mkdirSync(watchedB, { recursive: true });
  mkdirSync(outsideDir, { recursive: true });
});

afterEach(async () => {
  await cleanupTursoTestDirectory(baseDir);
});

describe("skill archive operations", () => {
  it("previews without confirm, archives with confirm: true, lists archived, and restores", async () => {
    addSkill(watchedA, "s-old");
    const { run } = await setup();

    const preview = await run("archive", { skill: "s-old" });
    expect(preview.success).toBe(true);
    expect(preview.code).toBe("preview");
    expect(preview.text).toContain("~/.agents/skills/s-old");
    expect(existsSync(join(watchedA, "s-old", "SKILL.md"))).toBe(true);

    const archived = await run("archive", { skill: "s-old", confirm: true });
    expect(archived.success).toBe(true);
    expect(archived.code).toBe("archived");
    expect(existsSync(join(watchedA, "s-old"))).toBe(false);
    expect(existsSync(join(watchedA, "archived", "s-old", "SKILL.md.archived"))).toBe(true);

    const listed = await run("archived");
    expect(listed.success).toBe(true);
    expect(listed.code).toBe("ok");
    const entries = listed.data?.archived as Array<{ id: string; name: string }>;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: "~/.agents/skills/archived/s-old", name: "s-old" });

    const restored = await run("restore", { id: "~/.agents/skills/archived/s-old" });
    expect(restored.success).toBe(true);
    expect(restored.code).toBe("restored");
    expect(existsSync(join(watchedA, "s-old", "SKILL.md"))).toBe(true);
  });

  it("names the real path and warns that other tools lose a linked skill", async () => {
    addSkill(watchedA, "s-linked");
    symlinkSync(join(watchedA, "s-linked"), join(watchedB, "s-linked"));
    const { run } = await setup([watchedB, watchedA]);

    const preview = await run("archive", { skill: "s-linked" });
    expect(preview.success).toBe(true);
    expect(preview.code).toBe("preview");
    expect(preview.text).toContain("~/.agents/skills/s-linked");
    expect(preview.text).toContain("Other tools that link to this folder lose this skill too.");
    expect(preview.text).toContain("The links work again after a restore.");
  });

  it("previews delete without confirm, refuses wrong confirm, and deletes on exact name", async () => {
    addSkill(watchedA, "s-del");
    const { run } = await setup();

    const preview = await run("delete", { skill: "s-del" });
    expect(preview.success).toBe(true);
    expect(preview.code).toBe("preview");
    expect(preview.text).toContain("~/.agents/skills/s-del");
    expect(existsSync(join(watchedA, "s-del", "SKILL.md"))).toBe(true);

    const wrongBool = await run("delete", { skill: "s-del", confirm: true });
    expect(wrongBool.success).toBe(false);
    expect(wrongBool.code).toBe("confirm-mismatch");
    expect(existsSync(join(watchedA, "s-del", "SKILL.md"))).toBe(true);

    const wrongName = await run("delete", { skill: "s-del", confirm: "s-de" });
    expect(wrongName.success).toBe(false);
    expect(wrongName.code).toBe("confirm-mismatch");
    expect(existsSync(join(watchedA, "s-del", "SKILL.md"))).toBe(true);

    const deleted = await run("delete", { skill: "s-del", confirm: "s-del" });
    expect(deleted.success).toBe(true);
    expect(deleted.code).toBe("deleted");
    expect(existsSync(join(watchedA, "s-del"))).toBe(false);
  });

  it("propagates service refusal codes (outside-watched, archive-folder-taken)", async () => {
    addSkill(outsideDir, "s-out");
    symlinkSync(join(outsideDir, "s-out"), join(watchedA, "s-out"));
    const { run } = await setup();

    const refused = await run("archive", { skill: "s-out", confirm: true });
    expect(refused.success).toBe(false);
    expect(refused.code).toBe("outside-watched");

    const delRefused = await run("delete", { skill: "s-out", confirm: "s-out" });
    expect(delRefused.success).toBe(false);
    expect(delRefused.code).toBe("outside-watched");
  });

  it("refuses deleting a replaced skill using a cached old name within the index window", async () => {
    const dir = join(watchedA, "tools");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "SKILL.md"), "---\nname: old-tool\n---\n# old\n");
    const { run } = await setup();

    // Warm the 60s skill index cache.
    const preview = await run("delete", { skill: join(dir, "SKILL.md") });
    expect(preview.success).toBe(true);
    expect(preview.code).toBe("preview");

    // Replace the skill at the same path without clearing the cache.
    writeFileSync(join(dir, "SKILL.md"), "---\nname: new-tool\n---\n# new\n");

    const delByPath = await run("delete", { skill: join(dir, "SKILL.md"), confirm: "old-tool" });
    expect(delByPath.success).toBe(false);
    expect(delByPath.code).toBe("confirm-mismatch");
    expect(existsSync(join(dir, "SKILL.md"))).toBe(true);

    const delByName = await run("delete", { skill: "old-tool", confirm: "old-tool" });
    expect(delByName.success).toBe(false);
    expect(existsSync(join(dir, "SKILL.md"))).toBe(true);
  });
});
