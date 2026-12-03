import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

const NOW = Date.UTC(2026, 9, 20, 12);

let baseDir: string;
let watchedA: string;
let watchedB: string;

function writeSkill(dir: string, name: string, fileName = "SKILL.md"): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, fileName);
  writeFileSync(file, `---\nname: ${name}\ndescription: ${name} skill\n---\nBody\n`);
  return file;
}

beforeEach(() => {
  baseDir = mkdtempSync(join(tmpdir(), "skill-archive-skip-"));
  watchedA = join(baseDir, "watched-a");
  watchedB = join(baseDir, "watched-b");
  mkdirSync(watchedA, { recursive: true });
  mkdirSync(watchedB, { recursive: true });
});

afterEach(async () => {
  await cleanupTursoTestDirectory(baseDir);
});

describe("archived folder skip rule", () => {
  it("isArchivedFolder identifies direct archived/ unless it holds SKILL.md, and ignores nested archived/", async () => {
    const { isArchivedFolder } = await import("../src/services/skill-learning/archive-rule.js");
    const archivedDir = join(watchedA, "archived");
    mkdirSync(archivedDir, { recursive: true });
    expect(isArchivedFolder(archivedDir, watchedA)).toBe(true);

    // Nested web/archived is not a direct child of the watched folder.
    const nested = join(watchedA, "web", "archived");
    mkdirSync(nested, { recursive: true });
    expect(isArchivedFolder(nested, watchedA)).toBe(false);

    // A watched folder whose direct archived/ holds SKILL.md is a real skill named archived.
    writeSkill(join(watchedB, "archived"), "archived");
    expect(isArchivedFolder(join(watchedB, "archived"), watchedB)).toBe(false);
  });

  it("buildSkillIndex skips archived/s-old/SKILL.md but still lists a skill named archived and nested web/archived", async () => {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    writeSkill(join(watchedA, "s-live"), "s-live");
    writeSkill(join(watchedA, "archived", "s-old"), "s-old");
    writeSkill(join(watchedA, "archived", "s-renamed"), "s-renamed", "SKILL.md.archived");
    writeSkill(join(watchedA, "web", "archived"), "web-archived");
    writeSkill(join(watchedB, "archived"), "archived");

    const index = buildSkillIndex([watchedA, watchedB]);
    const names = index.entries.map((e) => e.name).sort();
    expect(names).toEqual(["archived", "s-live", "web-archived"]);
  });

  it("excludes archived skills from ranking, activity unused, use detection, recorded archived uses and skills list", async () => {
    const { CONFIG } = await import("../src/config.js");
    CONFIG.storagePath = baseDir;
    const { SkillStore, skillsDbPath } = await import("../src/services/storage/skills/store.js");
    const { buildSkillIndex, clearSkillIndexCache } =
      await import("../src/services/skill-learning/skill-index.js");
    const { rankSkills } = await import("../src/services/skill-learning/ranking.js");
    const { skillActivity } = await import("../src/services/skill-learning/activity.js");
    const { detectSkillUses } = await import("../src/services/skill-learning/skill-detect.js");
    const { runSkillOperation } = await import("../src/core/skill-operations.js");

    clearSkillIndexCache();
    const livePath = writeSkill(join(watchedA, "s-live"), "s-live");
    const archivedSkillPath = writeSkill(join(watchedA, "archived", "s-old"), "s-old");

    const index = buildSkillIndex([watchedA]);
    // Detection skips reads of SKILL.md inside archived/ and slash commands for archived skills.
    const detected = detectSkillUses(
      {
        prompt: "/s-old please run",
        toolCalls: [
          { name: "Read", input: `file_path: "${archivedSkillPath}"`, path: archivedSkillPath },
        ],
      },
      index
    );
    expect(detected).toEqual([]);

    const store = new SkillStore(skillsDbPath(baseDir));
    await store.init();
    // Insert a recorded turn whose skill_path sits under archived/ (e.g. from before the skip rule).
    await store.insertTurn({
      turnKey: "pi:s1:u1",
      host: "pi",
      sessionId: "s1",
      projectTag: null,
      projectName: "demo",
      provider: null,
      model: null,
      createdAt: NOW - 60_000,
      prompt: "old turn",
      replies: ["done"],
      redacted: true,
      toolCalls: [{ name: "Read", input: "x", outcome: "ok", error: null }],
      skillUses: [{ name: "s-old", path: archivedSkillPath, method: "read", position: 0 }],
    });

    const ranked = await rankSkills(store, index, NOW);
    expect(ranked.map((r) => r.name)).toEqual(["s-live"]);
    expect(ranked.some((r) => r.name === "s-old")).toBe(false);

    const act = await skillActivity(store, index, NOW, 30);
    expect(act.totals).toEqual({ uses: 0, failed: 0, activeSkills: 0 });
    expect(act.unused).toEqual([{ name: "s-live", path: livePath, lastUsedAt: null }]);

    const listResult = await runSkillOperation(
      "list",
      {},
      {
        enabled: true,
        store,
        folders: [watchedA],
        model: {
          ready: false,
          callTool: async () => ({ success: false, code: "no", message: "" }),
        },
        appliedBy: "agent",
        now: () => NOW,
      }
    );
    expect(listResult.success).toBe(true);
    const listed = listResult.data?.skills as Array<{ name: string }>;
    expect(listed.map((s) => s.name)).toEqual(["s-live"]);
  });

  it("excludes recorded uses at the original path while a skill is archived and brings them back on restore", async () => {
    const { CONFIG } = await import("../src/config.js");
    CONFIG.storagePath = baseDir;
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const { archiveSkill, restoreArchivedSkill } =
      await import("../src/services/skill-learning/skill-archive.js");
    const { rankSkills } = await import("../src/services/skill-learning/ranking.js");
    const { skillActivity } = await import("../src/services/skill-learning/activity.js");
    const { SkillStore, skillsDbPath } = await import("../src/services/storage/skills/store.js");

    const origPath = writeSkill(join(watchedA, "s-old"), "s-old");
    const store = new SkillStore(skillsDbPath(baseDir));
    await store.init();
    await store.insertTurn({
      turnKey: "pi:orig:u1",
      host: "pi",
      sessionId: "orig",
      projectTag: null,
      projectName: "demo",
      provider: null,
      model: null,
      createdAt: NOW - 3 * 86_400_000,
      prompt: "use s-old",
      replies: ["ok"],
      redacted: true,
      toolCalls: [{ name: "Read", input: origPath, outcome: "ok", error: null }],
      skillUses: [{ name: "s-old", path: origPath, method: "read", position: 0 }],
    });

    const beforeIdx = buildSkillIndex([watchedA]);
    const archived = archiveSkill(origPath, [watchedA], beforeIdx, { home: baseDir });
    expect(archived.ok).toBe(true);
    if (!archived.ok) return;

    const afterIdx = buildSkillIndex([watchedA]);
    const ranked = await rankSkills(store, afterIdx, NOW);
    expect(ranked.some((r) => r.name === "s-old")).toBe(false);
    const act = await skillActivity(store, afterIdx, NOW, 30);
    expect(act.totals).toEqual({ uses: 0, failed: 0, activeSkills: 0 });
    expect(act.topSkills).toEqual([]);

    const restored = restoreArchivedSkill(archived.entry.id, [watchedA], { home: baseDir });
    expect(restored.ok).toBe(true);
    const restoredIdx = buildSkillIndex([watchedA]);
    const afterRestore = await skillActivity(store, restoredIdx, NOW, 30);
    expect(afterRestore.totals).toEqual({ uses: 1, failed: 0, activeSkills: 1 });
  });
});
