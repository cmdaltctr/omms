import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  chmodSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

const logged: string[] = [];
let logThrows = false;
mock.module("../src/services/logger.js", () => ({
  log: (message: string) => {
    if (logThrows) throw new Error("ENOSPC");
    logged.push(message);
  },
}));

// A skill folder moved inside a watched folder (for example into a vendor
// subfolder) keeps its recorded uses, proposals, mode and lock.

const DAY = 86_400_000;
const NOW = 100 * DAY;

let baseDir: string;
let skillsDir: string;
let seq = 0;

async function setup() {
  const { CONFIG } = await import("../src/config.js");
  CONFIG.storagePath = baseDir;
  const { SkillStore, skillsDbPath } = await import("../src/services/storage/skills/store.js");
  const store = new SkillStore(skillsDbPath(baseDir));
  await store.init();
  return {
    store,
    ...(await import("../src/services/skill-learning/skill-index.js")),
    ...(await import("../src/services/skill-learning/ranking.js")),
    ...(await import("../src/services/skill-learning/activity.js")),
    ...(await import("../src/services/storage/skills/proposals.js")),
    ...(await import("../src/services/storage/skills/locks.js")),
    ...(await import("../src/services/storage/skills/relink.js")),
    ...(await import("../src/services/skill-learning/moved-skills.js")),
    ...(await import("../src/services/skill-learning/agent-proposals.js")),
    ops: await import("../src/core/skill-operations.js"),
  };
}

function addSkill(relDir: string, name = relDir.split("/").at(-1)!): string {
  const dir = join(skillsDir, relDir);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "SKILL.md");
  writeFileSync(path, `---\nname: ${name}\ndescription: ${name} skill\n---\nBody\n`);
  return path;
}

function moveSkill(fromRel: string, toRel: string): string {
  const to = join(skillsDir, toRel);
  mkdirSync(join(to, ".."), { recursive: true });
  renameSync(join(skillsDir, fromRel), to);
  return join(to, "SKILL.md");
}

function turn(name: string, path: string, at: number) {
  seq += 1;
  return {
    turnKey: `pi:s1:m${seq}`,
    host: "pi",
    sessionId: "s1",
    projectTag: null,
    projectName: null,
    provider: null,
    model: null,
    createdAt: at,
    prompt: "prompt",
    replies: ["reply"],
    redacted: true,
    toolCalls: [],
    skillUses: [{ name, path, method: "tool" as const }],
  };
}

const draft = (name: string, path: string) => ({
  kind: "improve" as const,
  skillName: name,
  skillPath: path,
  baseHash: "h",
  content: "new",
  diff: "",
  summary: "",
  evidenceTurnIds: [],
});

describe("moved skill paths", () => {
  beforeEach(() => {
    baseDir = mkdtempSync(join(tmpdir(), "skill-moved-"));
    skillsDir = join(baseDir, "skills");
    mkdirSync(skillsDir);
  });

  afterEach(async () => {
    await cleanupTursoTestDirectory(baseDir);
  });

  it("keeps uses, proposals and mode when a skill moves into a subfolder", async () => {
    const oldPath = addSkill("alpha");
    const m = await setup();
    for (let i = 1; i <= 3; i++) await m.store.insertTurn(turn("alpha", oldPath, NOW - i * DAY));
    const p = await m.createProposal(m.store, draft("alpha", oldPath), NOW - 5 * DAY);
    await m.updateProposalState(m.store, p.id, "applied", NOW - 4 * DAY, "person");
    await m.setSkillMode(m.store, oldPath, "automatic");
    await m.saveSkillVersion(
      m.store,
      { proposalId: p.id, path: oldPath, previousContent: "old", writtenHash: "w" },
      NOW - 4 * DAY
    );

    const newPath = moveSkill("alpha", "vendor/alpha");
    const index = m.buildSkillIndex([skillsDir]);
    const rows = await m.rankSkills(m.store, index, NOW);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "alpha",
      path: newPath,
      notInWatchedFolder: false,
      uses: 3,
      modified: true,
      mode: "automatic",
    });
    const history = await m.listProposalRows(m.store, { skillPath: newPath });
    expect(history.map((r) => r.id)).toEqual([p.id]);
    expect((await m.getLatestVersion(m.store, p.id))?.path).toBe(newPath);
  });

  it("keeps the lock of an unused skill that moved, and lists it as used", async () => {
    const usedOld = addSkill("alpha");
    const lockedOld = addSkill("beta");
    const m = await setup();
    await m.store.insertTurn(turn("alpha", usedOld, NOW - DAY));
    await m.lockSkill(m.store, lockedOld, NOW - DAY);

    const usedNew = moveSkill("alpha", "vendor/alpha");
    const lockedNew = moveSkill("beta", "vendor/beta");
    const index = m.buildSkillIndex([skillsDir]);
    const activity = await m.skillActivity(m.store, index, NOW, 30);

    expect(activity.unused.map((u) => [u.path, u.locked])).toEqual([[lockedNew, true]]);
    expect(activity.topSkills.map((s) => s.path)).toEqual([usedNew]);
  });

  it("keeps the mode already set at the new path and drops the old one", async () => {
    const oldPath = addSkill("alpha");
    const m = await setup();
    await m.setSkillMode(m.store, oldPath, "automatic");
    const newPath = moveSkill("alpha", "vendor/alpha");
    await m.setSkillMode(m.store, newPath, "manual");

    const [row] = await m.rankSkills(m.store, m.buildSkillIndex([skillsDir]), NOW);
    expect(row).toMatchObject({ path: newPath, mode: "manual" });
    expect(await m.recordedSkillPaths(m.store)).toEqual([newPath]);
  });

  it("leaves a recorded path alone when two watched skills share the folder name", async () => {
    const oldPath = addSkill("alpha");
    const m = await setup();
    await m.store.insertTurn(turn("alpha", oldPath, NOW - DAY));
    moveSkill("alpha", "one/alpha");
    addSkill("two/alpha");

    const rows = await m.rankSkills(m.store, m.buildSkillIndex([skillsDir]), NOW);
    const used = rows.filter((r) => r.uses > 0);
    expect(used).toMatchObject([{ name: "alpha", path: null, notInWatchedFolder: true }]);
  });

  it("leaves a recorded path alone when its file still exists outside the watched folders", async () => {
    const outside = join(baseDir, "other", "alpha");
    mkdirSync(outside, { recursive: true });
    const outsidePath = join(outside, "SKILL.md");
    writeFileSync(outsidePath, "---\nname: alpha\n---\n");
    addSkill("alpha");
    const m = await setup();
    await m.store.insertTurn(turn("alpha", outsidePath, NOW - DAY));

    const rows = await m.rankSkills(m.store, m.buildSkillIndex([skillsDir]), NOW);
    expect(rows.find((r) => r.uses > 0)).toMatchObject({ path: null, notInWatchedFolder: true });
  });

  it("leaves a recorded path alone when its watched folder is missing", async () => {
    const goneFolder = join(baseDir, "drive", "skills");
    const goneSkill = join(goneFolder, "alpha", "SKILL.md");
    addSkill("alpha");
    const m = await setup();
    await m.store.insertTurn(turn("alpha", goneSkill, NOW - DAY));

    // The second watched folder is missing, as on an unmounted drive.
    const index = m.buildSkillIndex([skillsDir, goneFolder]);
    const rows = await m.rankSkills(m.store, index, NOW);
    expect(rows.find((r) => r.uses > 0)).toMatchObject({ path: null, notInWatchedFolder: true });
  });

  it("does not move the uses of an archived skill to another skill with its name", async () => {
    const oldPath = addSkill("alpha");
    const m = await setup();
    await m.store.insertTurn(turn("alpha", oldPath, NOW - DAY));
    // Archived by hand: the folder sits in archived/ and its SKILL.md is renamed.
    mkdirSync(join(skillsDir, "archived"));
    renameSync(join(skillsDir, "alpha"), join(skillsDir, "archived", "alpha"));
    renameSync(
      join(skillsDir, "archived", "alpha", "SKILL.md"),
      join(skillsDir, "archived", "alpha", "SKILL.md.archived")
    );
    const other = addSkill("vendor/alpha");

    const rows = await m.rankSkills(m.store, m.buildSkillIndex([skillsDir]), NOW);
    expect(rows.find((r) => r.path === other)).toMatchObject({ uses: 0 });
  });

  it("serves the list and the activity read together after a move, and keeps the lock", async () => {
    const usedOld = addSkill("alpha");
    const lockedOld = addSkill("beta");
    const m = await setup();
    await m.store.insertTurn(turn("alpha", usedOld, NOW - DAY));
    await m.lockSkill(m.store, lockedOld, NOW - DAY);
    const usedNew = moveSkill("alpha", "vendor/alpha");
    const lockedNew = moveSkill("beta", "vendor/beta");

    // The Skills page asks for both at once with the same cached index.
    const index = m.buildSkillIndex([skillsDir]);
    const [rows, activity] = await Promise.all([
      m.rankSkills(m.store, index, NOW),
      m.skillActivity(m.store, index, NOW, 30),
    ]);

    expect(rows.find((r) => r.uses > 0)?.path).toBe(usedNew);
    expect(activity.unused.map((u) => [u.path, u.locked])).toEqual([[lockedNew, true]]);
  });

  it("does not fail a read when the relink fails, and tries again on the next read", async () => {
    addSkill("alpha");
    const m = await setup();
    const index = m.buildSkillIndex([skillsDir]);
    let calls = 0;
    const broken = {
      filePath: () => "broken.db",
      existingDb: async () => {
        calls += 1;
        throw new Error("SQLITE_BUSY");
      },
    } as unknown as typeof m.store;
    logged.length = 0;

    await m.relinkMovedSkills(broken, index);
    await m.relinkMovedSkills(broken, index);

    expect(calls).toBe(2);
    expect(logged).toEqual(["Skill path relink failed", "Skill path relink failed"]);
  });

  it("gives skill evidence for a moved skill before any list is read", async () => {
    const oldPath = addSkill("alpha");
    const m = await setup();
    await m.store.insertTurn(turn("alpha", oldPath, NOW - DAY));
    const newPath = moveSkill("alpha", "vendor/alpha");

    const index = m.buildSkillIndex([skillsDir]);
    const evidence = await m.skillEvidence(newPath, 4, { store: m.store, index, now: NOW });
    expect(evidence.ok && evidence.turns).toHaveLength(1);
  });

  it("leaves a recorded path inside archived/ alone", async () => {
    const archivedPath = join(skillsDir, "archived", "alpha", "SKILL.md");
    addSkill("vendor/alpha");
    const m = await setup();
    await m.store.insertTurn(turn("alpha", archivedPath, NOW - DAY));

    await m.rankSkills(m.store, m.buildSkillIndex([skillsDir]), NOW);
    expect(await m.recordedSkillPaths(m.store)).toEqual([archivedPath]);
  });

  it("does not move the uses of a skill OMMS archived from a subfolder", async () => {
    const oldPath = addSkill("grp/alpha");
    const m = await setup();
    await m.store.insertTurn(turn("alpha", oldPath, NOW - DAY));
    const entry = join(skillsDir, "archived", "alpha");
    mkdirSync(join(skillsDir, "archived"));
    renameSync(join(skillsDir, "grp", "alpha"), entry);
    renameSync(join(entry, "SKILL.md"), join(entry, "SKILL.md.archived"));
    writeFileSync(
      join(entry, ".omms-archived.json"),
      JSON.stringify({ name: "alpha", originalPath: join(skillsDir, "grp", "alpha") })
    );
    addSkill("other/alpha");

    await m.rankSkills(m.store, m.buildSkillIndex([skillsDir]), NOW);
    expect(await m.recordedSkillPaths(m.store)).toEqual([oldPath]);
  });

  it("keeps a moved lock when the relink fails, and moves it on the next read", async () => {
    const oldPath = addSkill("beta");
    const m = await setup();
    await m.lockSkill(m.store, oldPath, NOW - DAY);
    const newPath = moveSkill("beta", "vendor/beta");
    const realExisting = m.store.existingDb.bind(m.store);
    m.store.existingDb = async () => {
      const db = await realExisting();
      if (!db) return db;
      return new Proxy(db, {
        get: (target, key) =>
          key === "transaction"
            ? async () => {
                throw new Error("SQLITE_BUSY");
              }
            : Reflect.get(target, key),
      });
    };

    await m.skillActivity(m.store, m.buildSkillIndex([skillsDir]), NOW, 30);
    expect(await m.recordedSkillPaths(m.store)).toEqual([oldPath]);

    m.store.existingDb = realExisting;
    const activity = await m.skillActivity(m.store, m.buildSkillIndex([skillsDir]), NOW, 30);
    expect(activity.unused.map((u) => [u.path, u.locked])).toEqual([[newPath, true]]);
  });

  it("moves a real path recorded through a linked watched folder to the new real path", async () => {
    const realDir = join(baseDir, "real-skills");
    mkdirSync(realDir);
    rmSync(skillsDir, { recursive: true });
    symlinkSync(realDir, skillsDir);
    const linkedOld = addSkill("alpha");
    const realOld = realpathSync(linkedOld);
    const m = await setup();
    await m.store.insertTurn(turn("alpha", linkedOld, NOW - DAY));
    const p = await m.createProposal(m.store, draft("alpha", linkedOld), NOW - 5 * DAY);
    await m.saveSkillVersion(
      m.store,
      { proposalId: p.id, path: realOld, previousContent: "old", writtenHash: "w" },
      NOW - 4 * DAY
    );

    const linkedNew = moveSkill("alpha", "vendor/alpha");
    await m.rankSkills(m.store, m.buildSkillIndex([skillsDir]), NOW);

    expect((await m.getLatestVersion(m.store, p.id))?.path).toBe(realpathSync(linkedNew));
    expect(await m.recordedSkillPaths(m.store)).toEqual(
      [linkedNew, realpathSync(linkedNew)].sort()
    );
  });

  it("relinks before any operation, so unlock reaches a moved lock", async () => {
    const oldPath = addSkill("beta");
    const m = await setup();
    await m.lockSkill(m.store, oldPath, NOW - DAY);
    m.getSkillIndex([skillsDir], NOW); // a warm cache from before the move
    moveSkill("beta", "vendor/beta");

    const deps = {
      enabled: true,
      store: m.store,
      folders: [skillsDir],
      model: { ready: false, callTool: async () => ({ success: false }) },
      appliedBy: "person" as const,
      now: () => NOW,
    } as unknown as Parameters<typeof m.ops.runSkillOperation>[2];
    const result = await m.ops.runSkillOperation("unlock", { skill: "beta" }, deps);

    expect(result.success).toBe(true);
    expect(await m.listSkillLocks(m.store)).toEqual([]);
  });

  it("keeps a moved lock when the cached index is from before the move", async () => {
    const oldPath = addSkill("beta");
    const m = await setup();
    await m.lockSkill(m.store, oldPath, NOW - DAY);
    const stale = m.getSkillIndex([skillsDir], NOW);
    const newPath = moveSkill("beta", "vendor/beta");

    await m.skillActivity(m.store, stale, NOW, 30);

    expect(await m.listSkillLocks(m.store)).toEqual([
      expect.objectContaining({ skillPath: newPath }),
    ]);
  });

  it("does not move a new-skill proposal that is not applied", async () => {
    addSkill("vendor/gamma");
    const m = await setup();
    const planned = join(skillsDir, "gamma", "SKILL.md");
    const p = await m.createProposal(
      m.store,
      { ...draft("gamma", planned), kind: "new" as const },
      NOW - DAY
    );

    await m.rankSkills(m.store, m.buildSkillIndex([skillsDir]), NOW);

    expect((await m.getProposal(m.store, p.id))?.skillPath).toBe(planned);
  });

  it("leaves the cached index in step with the relinked paths", async () => {
    const oldPath = addSkill("alpha");
    const m = await setup();
    await m.store.insertTurn(turn("alpha", oldPath, NOW - DAY));
    m.getSkillIndex([skillsDir], NOW); // a warm cache from before the move
    const newPath = moveSkill("alpha", "vendor/alpha");

    const index = await m.relinkedSkillIndex(m.store, [skillsDir], NOW);

    expect(index.entries.map((e) => e.path)).toEqual([newPath]);
    expect(m.getSkillIndex([skillsDir], NOW).entries.map((e) => e.path)).toEqual([newPath]);
  });

  it("runs calls queued for the same store and folders once", async () => {
    addSkill("alpha");
    const m = await setup();
    let reads = 0;
    const real = m.store.existingDb.bind(m.store);
    m.store.existingDb = async () => {
      reads += 1;
      return real();
    };

    await Promise.all([1, 2, 3].map(() => m.relinkMovedSkills(m.store, { folders: [skillsDir] })));

    expect(reads).toBe(1);
  });

  it("does not walk again for an index a relink has just walked", async () => {
    addSkill("alpha");
    const m = await setup();
    const index = await m.relinkedSkillIndex(m.store, [skillsDir], NOW);
    let reads = 0;
    const real = m.store.existingDb.bind(m.store);
    m.store.existingDb = async () => {
      reads += 1;
      return real();
    };

    expect(await m.relinkMovedSkills(m.store, index)).toBe(true);
    expect(reads).toBe(0);
  });

  it("keeps working when the warning log cannot be written", async () => {
    addSkill("alpha");
    const m = await setup();
    let calls = 0;
    const broken = {
      filePath: () => "broken.db",
      existingDb: async () => {
        calls += 1;
        throw new Error("SQLITE_BUSY");
      },
    } as unknown as typeof m.store;
    logThrows = true;
    try {
      expect(await m.relinkMovedSkills(broken, { folders: [skillsDir] })).toBe(false);
      expect(await m.relinkMovedSkills(broken, { folders: [skillsDir] })).toBe(false);
    } finally {
      logThrows = false;
    }
    expect(calls).toBe(2);
    expect(await m.relinkMovedSkills(m.store, { folders: [skillsDir] })).toBe(true);
  });

  it("walks again for another store given an index walked for the first", async () => {
    addSkill("alpha");
    const m = await setup();
    const index = await m.relinkedSkillIndex(m.store, [skillsDir], NOW);
    mkdirSync(join(baseDir, "other"));
    const other = new m.store.constructor(join(baseDir, "other", "skills.db")) as typeof m.store;
    await other.init();
    let reads = 0;
    const real = other.existingDb.bind(other);
    other.existingDb = async () => {
      reads += 1;
      return real();
    };

    await m.relinkMovedSkills(other, index);
    expect(reads).toBe(1);
  });

  it("serves two different index objects at the same time", async () => {
    const usedOld = addSkill("alpha");
    const lockedOld = addSkill("beta");
    const m = await setup();
    await m.store.insertTurn(turn("alpha", usedOld, NOW - DAY));
    await m.lockSkill(m.store, lockedOld, NOW - DAY);
    const usedNew = moveSkill("alpha", "vendor/alpha");
    const lockedNew = moveSkill("beta", "vendor/beta");

    const [rows, activity] = await Promise.all([
      m.rankSkills(m.store, m.buildSkillIndex([skillsDir]), NOW),
      m.skillActivity(m.store, m.buildSkillIndex([skillsDir]), NOW, 30),
    ]);

    expect(rows.find((r) => r.uses > 0)?.path).toBe(usedNew);
    expect(activity.unused.map((u) => [u.path, u.locked])).toEqual([[lockedNew, true]]);
  });

  it("does not write to a skills.db from a newer OMMS", async () => {
    const oldPath = addSkill("alpha");
    const m = await setup();
    await m.store.insertTurn(turn("alpha", oldPath, NOW - DAY));
    await (
      await m.store.db()
    ).run("UPDATE skill_meta SET value = '99' WHERE key = 'schema_version'");
    moveSkill("alpha", "vendor/alpha");

    await m.rankSkills(m.store, m.buildSkillIndex([skillsDir]), NOW);
    expect(await m.recordedSkillPaths(m.store)).toEqual([oldPath]);
  });

  it("leaves a gone path that sat outside the watched folders alone", async () => {
    const outsidePath = join(baseDir, "other", "alpha", "SKILL.md");
    addSkill("alpha");
    const m = await setup();
    await m.store.insertTurn(turn("alpha", outsidePath, NOW - DAY));

    await m.rankSkills(m.store, m.buildSkillIndex([skillsDir]), NOW);
    expect(await m.recordedSkillPaths(m.store)).toEqual([outsidePath]);
  });
});

describe("a skill folder that cannot be read", () => {
  const canTest = process.platform !== "win32" && process.getuid?.() !== 0;
  it.skipIf(!canTest)(
    "keeps the history when the old path fails with a permission error",
    async () => {
      const watched = join(baseDir, "skills");
      for (const dir of ["restricted/alpha", "vendor/alpha"]) {
        mkdirSync(join(watched, dir), { recursive: true });
        writeFileSync(join(watched, dir, "SKILL.md"), "---\nname: alpha\ndescription: a\n---\n");
      }
      const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
      const { movedSkillPaths } = await import("../src/services/skill-learning/moved-skills.js");
      const restricted = join(watched, "restricted");
      chmodSync(restricted, 0o000);
      try {
        const index = buildSkillIndex([watched]);
        expect(movedSkillPaths(index, [join(restricted, "alpha", "SKILL.md")])).toEqual([]);
      } finally {
        chmodSync(restricted, 0o755);
      }
    }
  );
});
