import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

const logged: unknown[] = [];
mock.module("../src/services/logger.js", () => ({
  log: (...args: unknown[]) => logged.push(args),
}));

const NOW = Date.UTC(2026, 11, 3, 12);

let baseDir: string;
let watched: string;
let outsideDir: string;
let seq = 0;

type Embed = (texts: string[]) => Promise<number[][]>;
type Row = { name: string; path: string; code: string; message?: string; group?: string };

function addSkill(parent: string, name: string, description = `${name} skill`): string {
  const dir = join(parent, name);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "SKILL.md");
  writeFileSync(path, `---\nname: ${name}\ndescription: ${description}\n---\nBody\n`);
  return path;
}

function turnUsing(name: string, path: string, at = NOW - 60_000) {
  seq += 1;
  return {
    turnKey: `pi:s1:u${seq}`,
    host: "pi",
    sessionId: "s1",
    projectTag: null,
    projectName: null,
    provider: null,
    model: null,
    createdAt: at,
    prompt: "do it",
    replies: ["done"],
    redacted: true,
    toolCalls: [],
    skillUses: [{ name, path, method: "tool" as const }],
  };
}

async function setup(
  options: {
    enabled?: boolean;
    embed?: Embed;
    /** Wraps the store the operations read, so a test can act in the middle of a confirm. */
    wrapStore?: <T extends object>(store: T) => T;
  } = {}
) {
  const { CONFIG } = await import("../src/config.js");
  CONFIG.storagePath = join(baseDir, "store");
  const { SkillStore, skillsDbPath } = await import("../src/services/storage/skills/store.js");
  const { clearSkillIndexCache } = await import("../src/services/skill-learning/skill-index.js");
  const locks = await import("../src/services/storage/skills/locks.js");
  const ops = await import("../src/core/skill-operations.js");
  clearSkillIndexCache();
  const store = new SkillStore(skillsDbPath(join(baseDir, "store")));
  const deps = {
    enabled: options.enabled ?? true,
    store: options.wrapStore ? options.wrapStore(store) : store,
    folders: [watched],
    model: { ready: false, callTool: async () => ({ success: false, code: "no", message: "" }) },
    appliedBy: "agent" as const,
    now: () => NOW,
    home: baseDir,
    ...(options.embed ? { embed: options.embed } : {}),
  };
  const use = async (name: string, at?: number) => {
    await store.init();
    await store.insertTurn(turnUsing(name, join(watched, name, "SKILL.md"), at));
  };
  const lock = async (name: string) => {
    await store.init();
    await locks.lockSkill(store, join(watched, name, "SKILL.md"), NOW);
  };
  return {
    store,
    use,
    lock,
    run: (mode: string, args: Record<string, unknown> = {}) =>
      ops.runSkillOperation(mode, args, deps),
  };
}

const inPlace = (name: string) => existsSync(join(watched, name, "SKILL.md"));
const archivedFlat = (name: string) =>
  existsSync(join(watched, "archived", name, "SKILL.md.archived"));
const archivedIn = (group: string, name: string) =>
  existsSync(join(watched, "archived", group, name, "SKILL.md.archived"));
const names = (rows: Array<{ name: string }>) => rows.map((r) => r.name);
const byName = (rows: Row[], name: string) => rows.find((r) => r.name === name);

/**
 * Wraps a store so `onRead` runs, awaited, right after the lock read for `path`.
 * That read is the confirm's check of one skill, so the hook acts in the middle of a running confirm.
 */
function afterLockRead<T extends object>(path: string, onRead: () => Promise<void>) {
  const wrapDb = (db: object) =>
    new Proxy(db, {
      get(target, key) {
        const value = Reflect.get(target, key, target);
        if (key !== "get" || typeof value !== "function") return value;
        return async (sql: string, params?: unknown[]) => {
          const found = await value.call(target, sql, params);
          if (params?.[0] === path) await onRead();
          return found;
        };
      },
    });
  return (store: T): T =>
    new Proxy(store, {
      get(target, key) {
        const value = Reflect.get(target, key, target);
        if (key !== "existingDb" || typeof value !== "function") return value;
        return async () => {
          const db = await value.call(target);
          return db ? wrapDb(db) : db;
        };
      },
    });
}

beforeEach(() => {
  baseDir = mkdtempSync(join(tmpdir(), "skill-bulk-ops-"));
  watched = join(baseDir, ".agents", "skills");
  outsideDir = join(baseDir, "outside");
  mkdirSync(watched, { recursive: true });
  mkdirSync(outsideDir, { recursive: true });
  logged.length = 0;
});

afterEach(async () => {
  await cleanupTursoTestDirectory(baseDir);
});

describe("archive-all", () => {
  it("previews every unlocked unused skill, honours folder and query, and moves nothing", async () => {
    for (const n of ["a-old", "b-old", "c-used", "d-locked"]) addSkill(watched, n);
    const s = await setup();
    await s.use("c-used");
    await s.lock("d-locked");

    const preview = await s.run("archive-all");
    expect(preview.success).toBe(true);
    expect(preview.code).toBe("preview");
    const skills = preview.data?.skills as Array<{ name: string; path: string; target: string }>;
    expect(names(skills)).toEqual(["a-old", "b-old"]);
    expect(skills[0]).toEqual({
      name: "a-old",
      path: join(watched, "a-old", "SKILL.md"),
      target: "~/.agents/skills/archived/a-old",
    });
    expect(preview.data?.locked).toBe(1);
    expect(preview.data?.refused).toEqual([]);
    for (const n of ["a-old", "b-old", "c-used", "d-locked"]) expect(inPlace(n)).toBe(true);

    const filtered = await s.run("archive-all", { query: "B-O" });
    expect(names(filtered.data?.skills as Row[])).toEqual(["b-old"]);
    expect(filtered.data?.locked).toBe(0);

    const inFolder = await s.run("archive-all", { folder: watched });
    expect(names(inFolder.data?.skills as Row[])).toEqual(["a-old", "b-old"]);
    const badFolder = await s.run("archive-all", { folder: outsideDir });
    expect(badFolder.success).toBe(false);
    expect(badFolder.code).toBe("not-watched");

    const badDays = await s.run("archive-all", { days: "soon" });
    expect(badDays.code).toBe("invalid-args");
  });

  it("archives each skill flat on confirm, and one refusal does not stop the rest", async () => {
    addSkill(watched, "a-old");
    addSkill(watched, "z-old");
    addSkill(outsideDir, "m-out");
    symlinkSync(join(outsideDir, "m-out"), join(watched, "m-out"));
    const s = await setup();

    const preview = await s.run("archive-all");
    expect(preview.data?.refused).toEqual([
      {
        name: "m-out",
        path: join(watched, "m-out", "SKILL.md"),
        code: "outside-watched",
        message: expect.any(String),
      },
    ]);

    const done = await s.run("archive-all", { confirm: true });
    expect(done.success).toBe(true);
    expect(done.code).toBe("archived");
    const results = done.data?.results as Row[];
    expect(byName(results, "a-old")?.code).toBe("archived");
    expect(byName(results, "z-old")?.code).toBe("archived");
    expect(byName(results, "m-out")?.code).toBe("outside-watched");
    expect(done.data?.archived).toBe(2);
    expect(archivedFlat("a-old")).toBe(true);
    expect(archivedFlat("z-old")).toBe(true);
    expect(existsSync(join(outsideDir, "m-out", "SKILL.md"))).toBe(true);
  });

  it("keeps a moving failure to one skill", async () => {
    addSkill(watched, "a-old");
    addSkill(watched, "b-old");
    // A file where the archive folder should be makes every move fail; each fails alone.
    writeFileSync(join(watched, "archived"), "not a folder");
    const s = await setup();
    const done = await s.run("archive-all", { confirm: true });
    expect(done.success).toBe(true);
    const results = done.data?.results as Row[];
    expect(results).toHaveLength(2);
    expect(results.every((r) => r.code !== "archived")).toBe(true);
    expect(inPlace("a-old")).toBe(true);
    expect(inPlace("b-old")).toBe(true);
  });

  it("re-checks at confirm: a skill used or locked since the preview stays", async () => {
    for (const n of ["a-old", "b-old", "c-old"]) addSkill(watched, n);
    const s = await setup();
    const preview = await s.run("archive-all");
    const listed = (preview.data?.skills as Row[]).map((r) => r.path);
    expect(listed).toHaveLength(3);

    await s.use("b-old");
    await s.lock("c-old");

    const done = await s.run("archive-all", { confirm: true, skills: listed });
    const results = done.data?.results as Row[];
    expect(byName(results, "a-old")?.code).toBe("archived");
    expect(byName(results, "b-old")?.code).toBe("now-used");
    expect(byName(results, "c-old")?.code).toBe("locked");
    expect(done.data?.archived).toBe(1);
    expect(inPlace("b-old")).toBe(true);
    expect(inPlace("c-old")).toBe(true);
  });

  it("reads each lock just before its move: a lock set during the confirm keeps that skill in place", async () => {
    for (const n of ["a-old", "b-old", "c-old"]) addSkill(watched, n);
    let lockLate = async () => {};
    let fired = 0;
    const s = await setup({
      wrapStore: afterLockRead(join(watched, "a-old", "SKILL.md"), () => {
        fired += 1;
        return lockLate();
      }),
    });
    lockLate = () => s.lock("b-old");
    await s.store.init();

    const done = await s.run("archive-all", { confirm: true });
    const results = done.data?.results as Row[];
    expect(byName(results, "a-old")?.code).toBe("archived");
    expect(byName(results, "b-old")?.code).toBe("locked");
    expect(byName(results, "c-old")?.code).toBe("archived");
    expect(done.data?.archived).toBe(2);
    expect(inPlace("b-old")).toBe(true);
    expect(archivedFlat("a-old")).toBe(true);
    expect(archivedFlat("c-old")).toBe(true);
    expect(fired).toBe(1);
  });

  it("never moves a locked or used skill without a list either", async () => {
    for (const n of ["a-old", "b-used", "c-locked"]) addSkill(watched, n);
    const s = await setup();
    await s.use("b-used");
    await s.lock("c-locked");
    const done = await s.run("archive-all", { confirm: true });
    expect(names(done.data?.results as Row[])).toEqual(["a-old"]);
    expect(inPlace("b-used")).toBe(true);
    expect(inPlace("c-locked")).toBe(true);
  });

  it("follows the Activity range: a skill used last month is unused for this month only", async () => {
    for (const n of ["a-late", "b-fresh", "c-never"]) addSkill(watched, n);
    const s = await setup();
    // Five days before NOW is 28 November: inside the last 30 days, outside December 2026.
    await s.use("a-late", NOW - 5 * 86_400_000);
    await s.use("b-fresh");
    const december = { bucket: "day", month: "2026-12" };

    const lastDays = await s.run("archive-all", { days: 30 });
    expect(names(lastDays.data?.skills as Row[])).toEqual(["c-never"]);
    const month = await s.run("archive-all", december);
    expect(names(month.data?.skills as Row[])).toEqual(["a-late", "c-never"]);
    const auto = await s.run("auto-archive", { ...december, method: "name" });
    expect(names([...(auto.data?.flat as Row[])])).toEqual(["a-late", "c-never"]);

    const done = await s.run("archive-all", { ...december, confirm: true });
    expect(done.success).toBe(true);
    expect(names(done.data?.results as Row[])).toEqual(["a-late", "c-never"]);
    expect(archivedFlat("a-late")).toBe(true);
    expect(inPlace("b-fresh")).toBe(true);
  });

  it("reads a month, a year and every year like the Activity route", async () => {
    for (const n of ["a-old", "b-used"]) addSkill(watched, n);
    const s = await setup();
    await s.use("b-used", Date.UTC(2025, 5, 10));
    const sets = async (args: Record<string, unknown>) =>
      names((await s.run("archive-all", args)).data?.skills as Row[]);
    expect(await sets({ bucket: "month", year: 2025 })).toEqual(["a-old"]);
    expect(await sets({ bucket: "month", year: 2026 })).toEqual(["a-old", "b-used"]);
    expect(await sets({ bucket: "year" })).toEqual(["a-old"]);
  });

  it("refuses a bad month or bucket with invalid-args and the Activity route's words", async () => {
    addSkill(watched, "a-old");
    const s = await setup();
    for (const mode of ["archive-all", "auto-archive"]) {
      const month = await s.run(mode, { bucket: "day", month: "2026-13" });
      expect(month.success).toBe(false);
      expect(month.code).toBe("invalid-args");
      expect(month.text).toContain("month must be YYYY-MM");
      const bucket = await s.run(mode, { bucket: "week" });
      expect(bucket.code).toBe("invalid-args");
      expect(bucket.text).toContain("bucket must be one of");
    }
    const bad = await s.run("archive-all", { month: "1969-12" });
    expect(bad.code).toBe("invalid-args");
    expect(inPlace("a-old")).toBe(true);
  });

  it("refuses while skill learning is off, since unused is then unknown", async () => {
    addSkill(watched, "a-old");
    const s = await setup({ enabled: false });
    for (const mode of ["archive-all", "auto-archive"]) {
      const result = await s.run(mode, { confirm: true });
      expect(result.success).toBe(false);
      expect(result.code).toBe("recording-off");
    }
    expect(inPlace("a-old")).toBe(true);
  });
});

const CLOUD = ["cloudflare-email-service", "cloudflare-one", "cloudflare-workers"];

function topicEmbed(topics: Record<string, number[]>): Embed {
  return async (texts) =>
    texts.map((text) => {
      const key = Object.keys(topics).find((k) => text.startsWith(k));
      if (!key) throw new Error(`no topic for ${text}`);
      return topics[key]!;
    });
}

describe("auto-archive", () => {
  it("previews by name: groups shared words, leaves lone skills flat, moves nothing", async () => {
    for (const n of [...CLOUD, "lonely-thing"]) addSkill(watched, n);
    const s = await setup();
    const preview = await s.run("auto-archive", { method: "name" });
    expect(preview.success).toBe(true);
    expect(preview.code).toBe("preview");
    expect(preview.data?.method).toBe("name");
    const groups = preview.data?.groups as Array<{ name: string; skills: Row[] }>;
    expect(groups).toHaveLength(1);
    expect(groups[0]!.name).toBe("cloudflare");
    expect(names(groups[0]!.skills)).toEqual(CLOUD);
    expect(groups[0]!.skills[2]!.target).toBe(
      "~/.agents/skills/archived/cloudflare/cloudflare-workers"
    );
    expect(preview.data?.flat).toEqual([
      {
        name: "lonely-thing",
        path: join(watched, "lonely-thing", "SKILL.md"),
        target: "~/.agents/skills/archived/lonely-thing",
      },
    ]);
    for (const n of [...CLOUD, "lonely-thing"]) expect(inPlace(n)).toBe(true);
  });

  it("previews by similarity with the injected embed function", async () => {
    addSkill(watched, "cloudflare-kv", "Key value store");
    addSkill(watched, "wrangler", "Cloudflare CLI");
    addSkill(watched, "paper-search", "Find papers");
    const embed = topicEmbed({ cloudflare: [1, 0], wrangler: [1, 0], paper: [0, 1] });
    const s = await setup({ embed });
    const preview = await s.run("auto-archive", {});
    expect(preview.data?.method).toBe("similarity");
    expect(preview.data?.fallbackReason).toBeUndefined();
    const groups = preview.data?.groups as Array<{ name: string; skills: Row[] }>;
    expect(groups).toHaveLength(1);
    expect(names(groups[0]!.skills)).toEqual(["cloudflare-kv", "wrangler"]);
    expect(names(preview.data?.flat as Row[])).toEqual(["paper-search"]);
  });

  it("falls back to by name when embed is missing or fails, and keeps the error out of the reply", async () => {
    for (const n of CLOUD) addSkill(watched, n);
    const missing = await (await setup()).run("auto-archive", { method: "similarity" });
    expect(missing.success).toBe(true);
    expect(missing.data?.method).toBe("name");
    expect(missing.data?.fallbackReason).toEqual(expect.any(String));
    expect((missing.data?.groups as Row[])[0]!.name).toBe("cloudflare");

    const failing: Embed = async () => {
      throw new Error("connect failed https://user:sk-secret-123@example.test");
    };
    const failed = await (await setup({ embed: failing })).run("auto-archive", {});
    expect(failed.data?.method).toBe("name");
    expect(failed.data?.fallbackReason).toEqual(expect.any(String));
    expect(JSON.stringify(failed)).not.toContain("sk-secret-123");
    expect(JSON.stringify(failed)).not.toContain("connect failed");
    expect(JSON.stringify(logged)).toContain("embed");
    expect(JSON.stringify(logged)).not.toContain("sk-secret-123");
  });

  it("moves an edited group into archived/<group>/<name>/ and the rest flat", async () => {
    for (const n of [...CLOUD, "lonely-thing"]) addSkill(watched, n);
    const s = await setup();
    const done = await s.run("auto-archive", {
      confirm: true,
      groups: [{ name: "cf", skills: CLOUD }],
    });
    expect(done.success).toBe(true);
    expect(done.code).toBe("archived");
    for (const n of CLOUD) expect(archivedIn("cf", n)).toBe(true);
    expect(archivedFlat("lonely-thing")).toBe(true);
    const results = done.data?.results as Row[];
    expect(byName(results, "cloudflare-one")).toMatchObject({ code: "archived", group: "cf" });
    expect(byName(results, "lonely-thing")?.group).toBeUndefined();
    expect(done.data?.archived).toBe(4);
    const sidecar = JSON.parse(
      readFileSync(join(watched, "archived", "cf", "cloudflare-one", ".omms-archived.json"), "utf8")
    );
    expect(sidecar.group).toBe("cf");
  });

  it("refuses the whole request when a group name is unsafe, and moves nothing", async () => {
    for (const n of [...CLOUD, "lonely-thing"]) addSkill(watched, n);
    const s = await setup();
    for (const [bad, code] of [
      ["../x", "group-bad-characters"],
      ["archived", "group-reserved"],
      ["", "group-empty"],
    ] as const) {
      const refused = await s.run("auto-archive", {
        confirm: true,
        groups: [
          { name: "fine", skills: ["cloudflare-one", "cloudflare-workers"] },
          { name: bad, skills: ["cloudflare-email-service", "lonely-thing"] },
        ],
      });
      expect(refused.success).toBe(false);
      expect(refused.code).toBe(code);
      for (const n of [...CLOUD, "lonely-thing"]) expect(inPlace(n)).toBe(true);
    }
    const shape = await s.run("auto-archive", { confirm: true, groups: [{ name: "x" }] });
    expect(shape.code).toBe("invalid-args");
    const missing = await s.run("auto-archive", { confirm: true });
    expect(missing.success).toBe(false);
    expect(missing.code).toBe("groups-required");
    for (const n of [...CLOUD, "lonely-thing"]) expect(inPlace(n)).toBe(true);
  });

  it("accepts the preview's own groups back on confirm", async () => {
    for (const n of [...CLOUD, "lonely-thing"]) addSkill(watched, n);
    const s = await setup();
    const preview = await s.run("auto-archive", { method: "name" });
    const done = await s.run("auto-archive", { confirm: true, groups: preview.data?.groups });
    expect(done.data?.archived).toBe(4);
    for (const n of CLOUD) expect(archivedIn("cloudflare", n)).toBe(true);
    expect(archivedFlat("lonely-thing")).toBe(true);
  });

  it("archives everything flat when the caller drops every group", async () => {
    for (const n of CLOUD) addSkill(watched, n);
    const s = await setup();
    const done = await s.run("auto-archive", { confirm: true, groups: [] });
    expect(done.data?.archived).toBe(3);
    for (const n of CLOUD) expect(archivedFlat(n)).toBe(true);
  });

  it("refuses only the group whose archive name a skill entry already holds, and moves the rest", async () => {
    for (const n of CLOUD) addSkill(watched, n);
    for (const n of ["tool-alpha", "tool-beta", "lonely-thing"]) addSkill(watched, n);
    mkdirSync(join(watched, "archived", "cloudflare"), { recursive: true });
    writeFileSync(join(watched, "archived", "cloudflare", "SKILL.md.archived"), "x");
    const s = await setup();
    const preview = await s.run("auto-archive", { method: "name" });
    const previewed = preview.data?.groups as Array<{ name: string }>;
    expect(previewed.map((g) => g.name)).not.toContain("cloudflare");
    const done = await s.run("auto-archive", {
      confirm: true,
      groups: [
        { name: "cloudflare", skills: CLOUD },
        { name: "tools", skills: ["tool-alpha", "tool-beta"] },
      ],
    });
    expect(done.success).toBe(true);
    expect(done.code).toBe("archived");
    const results = done.data?.results as Row[];
    for (const n of CLOUD) {
      expect(byName(results, n)).toMatchObject({
        code: "group-is-skill",
        group: "cloudflare",
        message: expect.any(String),
      });
      expect(inPlace(n)).toBe(true);
      expect(archivedFlat(n)).toBe(false);
    }
    for (const n of ["tool-alpha", "tool-beta"]) {
      expect(byName(results, n)).toMatchObject({ code: "archived", group: "tools" });
      expect(archivedIn("tools", n)).toBe(true);
    }
    expect(byName(results, "lonely-thing")?.code).toBe("archived");
    expect(archivedFlat("lonely-thing")).toBe(true);
    expect(done.data?.archived).toBe(3);
  });

  it("archives a one-skill group flat and reports names outside the unused set", async () => {
    for (const n of ["a-old", "b-old", "c-old", "d-old"]) addSkill(watched, n);
    const s = await setup();
    await s.use("c-old");
    await s.lock("d-old");
    const done = await s.run("auto-archive", {
      confirm: true,
      groups: [{ name: "solo", skills: ["a-old", "c-old", "d-old", "nope"] }],
      skills: ["a-old", "b-old"],
    });
    const results = done.data?.results as Row[];
    expect(byName(results, "a-old")?.code).toBe("archived");
    expect(byName(results, "a-old")?.group).toBeUndefined();
    expect(archivedFlat("a-old")).toBe(true);
    expect(existsSync(join(watched, "archived", "solo"))).toBe(false);
    expect(byName(results, "b-old")?.code).toBe("archived");
    expect(byName(results, "c-old")?.code).toBe("now-used");
    expect(byName(results, "d-old")?.code).toBe("locked");
    expect(byName(results, "nope")?.code).toBe("not-unused");
    expect(inPlace("c-old")).toBe(true);
    expect(inPlace("d-old")).toBe(true);
  });
});

describe("auto-archive group size", () => {
  it("counts only skills that can move: a group of one movable plus one blocked skill stays flat", async () => {
    addSkill(watched, "a-old");
    addSkill(outsideDir, "m-out");
    symlinkSync(join(outsideDir, "m-out"), join(watched, "m-out"));
    const s = await setup();
    const done = await s.run("auto-archive", {
      confirm: true,
      groups: [{ name: "mixed", skills: ["a-old", "m-out"] }],
    });
    const results = done.data?.results as Row[];
    expect(byName(results, "a-old")?.code).toBe("archived");
    expect(byName(results, "a-old")?.group).toBeUndefined();
    expect(byName(results, "m-out")?.code).toBe("outside-watched");
    expect(archivedFlat("a-old")).toBe(true);
    expect(existsSync(join(watched, "archived", "mixed"))).toBe(false);
    expect(existsSync(join(outsideDir, "m-out", "SKILL.md"))).toBe(true);
  });
});

describe("auto-archive group size with repeated entries", () => {
  it("counts a skill listed twice once: the group of one skill archives flat", async () => {
    addSkill(watched, "a-old");
    const s = await setup();
    const path = join(watched, "a-old", "SKILL.md");
    const done = await s.run("auto-archive", {
      confirm: true,
      groups: [{ name: "twice", skills: [path, "a-old", path] }],
    });
    const results = done.data?.results as Row[];
    expect(results.filter((r) => r.name === "a-old")).toHaveLength(1);
    expect(byName(results, "a-old")?.group).toBeUndefined();
    expect(archivedFlat("a-old")).toBe(true);
    expect(existsSync(join(watched, "archived", "twice"))).toBe(false);
  });

  it("still groups two distinct skills, even when one is listed twice", async () => {
    addSkill(watched, "a-old");
    addSkill(watched, "b-old");
    const s = await setup();
    const done = await s.run("auto-archive", {
      confirm: true,
      groups: [{ name: "pair", skills: ["a-old", "a-old", "b-old"] }],
    });
    const results = done.data?.results as Row[];
    expect(byName(results, "a-old")?.group).toBe("pair");
    expect(byName(results, "b-old")?.group).toBe("pair");
    expect(archivedIn("pair", "a-old")).toBe(true);
    expect(archivedIn("pair", "b-old")).toBe(true);
  });
});

describe("lock and unlock", () => {
  it("locks by name or path, archive-all skips it, and unlock clears it", async () => {
    addSkill(watched, "a-old");
    addSkill(watched, "b-old");
    const s = await setup();

    const locked = await s.run("lock", { skill: "a-old" });
    expect(locked.success).toBe(true);
    expect(locked.code).toBe("ok");
    expect(locked.data).toMatchObject({ name: "a-old", locked: true });
    const again = await s.run("lock", { skill: join(watched, "a-old", "SKILL.md") });
    expect(again.code).toBe("ok");

    const preview = await s.run("archive-all");
    expect(names(preview.data?.skills as Row[])).toEqual(["b-old"]);
    expect(preview.data?.locked).toBe(1);

    const unlocked = await s.run("unlock", { skill: "a-old" });
    expect(unlocked.code).toBe("ok");
    expect(unlocked.data).toMatchObject({ name: "a-old", locked: false });
    const after = await s.run("archive-all");
    expect(names(after.data?.skills as Row[])).toEqual(["a-old", "b-old"]);

    expect((await s.run("lock", { skill: "ghost" })).code).toBe("not-found");
    expect((await s.run("unlock", { skill: join(watched, "x", "SKILL.md") })).code).toBe(
      "not-found"
    );
    expect((await s.run("lock", {})).code).toBe("invalid-args");
  });

  it("unlock does not create skills.db", async () => {
    addSkill(watched, "a-old");
    const s = await setup();
    const result = await s.run("unlock", { skill: "a-old" });
    expect(result.code).toBe("ok");
    expect(existsSync(join(baseDir, "store", "skills.db"))).toBe(false);
  });

  it("refuses a lock on a read-only skills.db", async () => {
    addSkill(watched, "a-old");
    const s = await setup();
    await s.store.init();
    const db = await s.store.db();
    await db.run("UPDATE skill_meta SET value = '999' WHERE key = 'schema_version'");
    const result = await s.run("lock", { skill: "a-old" });
    expect(result.success).toBe(false);
    expect(result.code).toBe("read-only");
  });
});
