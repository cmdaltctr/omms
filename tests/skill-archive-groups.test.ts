import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

mock.module("../src/services/logger.js", () => ({ log: () => {} }));

let tempHome: string;
let watched: string;

function addSkill(parent: string, folderName: string, skillName = folderName): string {
  const dir = join(parent, folderName);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "SKILL.md");
  writeFileSync(file, `---\nname: ${skillName}\ndescription: ${skillName} skill\n---\nBody\n`);
  writeFileSync(join(dir, "notes.txt"), "extra helper file");
  return file;
}

/** Writes a grouped archive entry the way archiveSkill would, without calling it. */
function addGroupedEntry(group: string, name: string, originalPath = join(watched, name)): string {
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

function hasAnySkillMd(root: string): boolean {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) {
      if (hasAnySkillMd(full)) return true;
    } else if (entry.name === "SKILL.md") {
      return true;
    }
  }
  return false;
}

beforeEach(() => {
  tempHome = mkdtempSync(join(tmpdir(), "skill-archive-groups-"));
  watched = join(tempHome, ".agents", "skills");
  mkdirSync(watched, { recursive: true });
});

afterEach(() => {
  rmSync(tempHome, { recursive: true, force: true });
});

describe("grouped archive readers", () => {
  it("lists archived/<group>/<name>/ with the group, a path id and the sidecar original path", async () => {
    const svc = await import("../src/services/skill-learning/skill-archive.js");
    addGroupedEntry("cloudflare", "cloudflare-one");
    addSkill(join(watched, "archived"), "s-flat");

    const listed = svc.listArchivedSkills([watched], tempHome);
    const grouped = listed.find((e) => e.name === "cloudflare-one");
    expect(grouped).toBeDefined();
    expect(grouped?.id).toBe("~/.agents/skills/archived/cloudflare/cloudflare-one");
    expect(grouped?.group).toBe("cloudflare");
    expect(grouped?.byHand).toBe(false);
    expect(grouped?.originalPath).toBe(join(watched, "cloudflare-one"));
    expect(grouped?.archivePath).toBe(join(watched, "archived", "cloudflare", "cloudflare-one"));

    const flat = listed.find((e) => e.name === "s-flat");
    expect(flat?.id).toBe("~/.agents/skills/archived/s-flat");
    expect(flat?.group).toBeUndefined();
  });

  it("lists a folder moved by hand into a group as archived by hand, original path <watched>/<name>", async () => {
    const svc = await import("../src/services/skill-learning/skill-archive.js");
    addSkill(join(watched, "archived", "misc"), "s-hand");

    const [entry] = svc.listArchivedSkills([watched], tempHome);
    expect(entry?.id).toBe("~/.agents/skills/archived/misc/s-hand");
    expect(entry?.name).toBe("s-hand");
    expect(entry?.group).toBe("misc");
    expect(entry?.byHand).toBe(true);
    expect(entry?.originalPath).toBe(join(watched, "s-hand"));
  });

  it("keeps ids unique when two groups hold the same skill name", async () => {
    const svc = await import("../src/services/skill-learning/skill-archive.js");
    addGroupedEntry("alpha", "shared");
    addGroupedEntry("beta", "shared");
    const ids = svc.listArchivedSkills([watched], tempHome).map((e) => e.id);
    expect(ids.sort()).toEqual([
      "~/.agents/skills/archived/alpha/shared",
      "~/.agents/skills/archived/beta/shared",
    ]);
  });

  it("stops at depth two", async () => {
    const svc = await import("../src/services/skill-learning/skill-archive.js");
    const { archivedExclusions } = await import("../src/services/skill-learning/archive-rule.js");
    // Three levels down: never read.
    const deep = join(watched, "archived", "a", "b", "c");
    mkdirSync(deep, { recursive: true });
    writeFileSync(join(deep, "SKILL.md.archived"), "---\nname: deep\n---\n");
    // Two levels down without any marker holds a skill one level deeper: never read.
    const bare = join(watched, "archived", "g", "no-marker", "inner");
    mkdirSync(bare, { recursive: true });
    writeFileSync(join(bare, "SKILL.md.archived"), "---\nname: inner\n---\n");

    expect(svc.listArchivedSkills([watched], tempHome)).toEqual([]);
    expect(archivedExclusions([watched], new Set())).toEqual({ paths: [], names: [] });
  });

  it("ignores a hidden group folder and a symlinked group folder", async () => {
    const { symlinkSync } = await import("node:fs");
    const svc = await import("../src/services/skill-learning/skill-archive.js");
    addGroupedEntry(".hidden", "s-hidden");
    const target = join(tempHome, "elsewhere");
    addSkill(target, "s-linked");
    symlinkSync(target, join(watched, "archived", "linked-group"));

    expect(svc.listArchivedSkills([watched], tempHome)).toEqual([]);
  });

  it("archivedExclusions covers sidecar and by-hand grouped entries", async () => {
    const { archivedExclusions } = await import("../src/services/skill-learning/archive-rule.js");
    addGroupedEntry("cloudflare", "cloudflare-one");
    addSkill(join(watched, "archived", "misc"), "s-hand");

    const excluded = archivedExclusions([watched], new Set());
    expect(excluded.paths).toContain(join(watched, "cloudflare-one", "SKILL.md"));
    expect(excluded.paths).toContain(join(watched, "s-hand", "SKILL.md"));
    expect(excluded.names.sort()).toEqual(["cloudflare-one", "s-hand"]);
  });

  it("findArchivedSkill resolves a grouped entry by id and by absolute path", async () => {
    const svc = await import("../src/services/skill-learning/skill-archive.js");
    const dir = addGroupedEntry("cloudflare", "cloudflare-one");

    const byId = svc.findArchivedSkill(
      "~/.agents/skills/archived/cloudflare/cloudflare-one",
      [watched],
      tempHome
    );
    expect(byId?.name).toBe("cloudflare-one");
    const byPath = svc.findArchivedSkill(dir, [watched], tempHome);
    expect(byPath?.id).toBe("~/.agents/skills/archived/cloudflare/cloudflare-one");
    // A group folder itself is not an entry.
    expect(
      svc.findArchivedSkill("~/.agents/skills/archived/cloudflare", [watched], tempHome)
    ).toBeNull();
  });
});

describe("restore and delete from a group", () => {
  it("restores to originalPath and removes the group folder when it is empty", async () => {
    const svc = await import("../src/services/skill-learning/skill-archive.js");
    addGroupedEntry("cloudflare", "cloudflare-one");

    const result = svc.restoreArchivedSkill(
      "~/.agents/skills/archived/cloudflare/cloudflare-one",
      [watched],
      { home: tempHome }
    );
    expect(result.ok).toBe(true);
    expect(existsSync(join(watched, "cloudflare-one", "SKILL.md"))).toBe(true);
    expect(existsSync(join(watched, "cloudflare-one", "SKILL.md.archived"))).toBe(false);
    expect(existsSync(join(watched, "cloudflare-one", ".omms-archived.json"))).toBe(false);
    expect(existsSync(join(watched, "archived", "cloudflare"))).toBe(false);
    // The archived folder itself stays.
    expect(existsSync(join(watched, "archived"))).toBe(true);
  });

  it("keeps the group folder while another skill is still in it", async () => {
    const svc = await import("../src/services/skill-learning/skill-archive.js");
    addGroupedEntry("cloudflare", "cloudflare-one");
    addGroupedEntry("cloudflare", "cloudflare-two");

    const result = svc.restoreArchivedSkill(
      "~/.agents/skills/archived/cloudflare/cloudflare-one",
      [watched],
      { home: tempHome }
    );
    expect(result.ok).toBe(true);
    expect(existsSync(join(watched, "archived", "cloudflare", "cloudflare-two"))).toBe(true);
  });

  it("keeps a group folder that holds a stray file", async () => {
    const svc = await import("../src/services/skill-learning/skill-archive.js");
    addGroupedEntry("cloudflare", "cloudflare-one");
    writeFileSync(join(watched, "archived", "cloudflare", "README.txt"), "mine");

    svc.restoreArchivedSkill("~/.agents/skills/archived/cloudflare/cloudflare-one", [watched], {
      home: tempHome,
    });
    expect(existsSync(join(watched, "archived", "cloudflare", "README.txt"))).toBe(true);
  });

  it("refuses restore when the original location is taken and leaves the group alone", async () => {
    const svc = await import("../src/services/skill-learning/skill-archive.js");
    addGroupedEntry("cloudflare", "cloudflare-one");
    addSkill(watched, "cloudflare-one");

    const result = svc.restoreArchivedSkill(
      "~/.agents/skills/archived/cloudflare/cloudflare-one",
      [watched],
      { home: tempHome }
    );
    expect(result).toMatchObject({ ok: false, code: "target-exists" });
    expect(existsSync(join(watched, "archived", "cloudflare", "cloudflare-one"))).toBe(true);
  });

  it("deletes a grouped entry permanently with the exact name, and tidies an empty group", async () => {
    const svc = await import("../src/services/skill-learning/skill-archive.js");
    addGroupedEntry("cloudflare", "cloudflare-one");
    addGroupedEntry("cloudflare", "cloudflare-two");
    const id = "~/.agents/skills/archived/cloudflare/cloudflare-one";

    const wrong = svc.deleteArchivedSkill(id, "nope", [watched], { home: tempHome });
    expect(wrong).toMatchObject({ ok: false, code: "confirm-mismatch" });
    expect(existsSync(join(watched, "archived", "cloudflare", "cloudflare-one"))).toBe(true);

    const first = svc.deleteArchivedSkill(id, "cloudflare-one", [watched], { home: tempHome });
    expect(first.ok).toBe(true);
    expect(existsSync(join(watched, "archived", "cloudflare", "cloudflare-one"))).toBe(false);
    expect(existsSync(join(watched, "archived", "cloudflare", "cloudflare-two"))).toBe(true);

    const second = svc.deleteArchivedSkill(
      "~/.agents/skills/archived/cloudflare/cloudflare-two",
      "cloudflare-two",
      [watched],
      { home: tempHome }
    );
    expect(second.ok).toBe(true);
    expect(existsSync(join(watched, "archived", "cloudflare"))).toBe(false);
  });
});

describe("group name rules", () => {
  it("accepts lowercase kebab-case names up to 40 characters", async () => {
    const { validateGroupName } =
      await import("../src/services/skill-learning/skill-archive-groups.js");
    expect(validateGroupName("cloudflare")).toEqual({ ok: true });
    expect(validateGroupName("web-design-2")).toEqual({ ok: true });
    expect(validateGroupName("a".repeat(40))).toEqual({ ok: true });
  });

  it("refuses with a code and a plain-English message", async () => {
    const { validateGroupName } =
      await import("../src/services/skill-learning/skill-archive-groups.js");
    const cases: Array<[string, string]> = [
      ["", "group-empty"],
      ["a".repeat(41), "group-too-long"],
      ["archived", "group-reserved"],
      ["Cloudflare", "group-bad-characters"],
      ["has space", "group-bad-characters"],
      ["under_score", "group-bad-characters"],
      ["a/b", "group-bad-characters"],
      ["a\\b", "group-bad-characters"],
      ["..", "group-bad-characters"],
      ["-lead", "group-bad-dashes"],
      ["trail-", "group-bad-dashes"],
      ["dou--ble", "group-bad-dashes"],
    ];
    for (const [name, code] of cases) {
      const result = validateGroupName(name);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect([name, result.code]).toEqual([name, code]);
      expect(result.message.length).toBeGreaterThan(10);
      expect(result.message).not.toContain("group-");
    }
  });

  it("sanitises a free label into a valid group name", async () => {
    const { sanitiseGroupName, validateGroupName } =
      await import("../src/services/skill-learning/skill-archive-groups.js");
    expect(sanitiseGroupName("Cloudflare Workers")).toBe("cloudflare-workers");
    expect(sanitiseGroupName("  --Web__Design!!  ")).toBe("web-design");
    expect(sanitiseGroupName("a//b")).toBe("ab");
    expect(sanitiseGroupName("x".repeat(60))).toBe("x".repeat(40));
    expect(sanitiseGroupName(`${"x".repeat(39)}-yy`)).toBe("x".repeat(39));
    expect(sanitiseGroupName("???")).toBe("");
    for (const label of ["Cloudflare Workers", "  --Web__Design!!  ", "x".repeat(60)]) {
      expect(validateGroupName(sanitiseGroupName(label))).toEqual({ ok: true });
    }
  });
});

describe("archive into a group", () => {
  async function setup(names: string[]) {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const svc = await import("../src/services/skill-learning/skill-archive.js");
    const paths = names.map((n) => addSkill(watched, n));
    return { svc, index: buildSkillIndex([watched]), paths };
  }

  it("moves to archived/<group>/<name>/, writes the group in the sidecar and builds a path id", async () => {
    const { svc, index, paths } = await setup(["cloudflare-one"]);
    const result = svc.archiveSkill(paths[0] as string, [watched], index, {
      home: tempHome,
      now: 1_700_000_000_000,
      group: "cloudflare",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entry.id).toBe("~/.agents/skills/archived/cloudflare/cloudflare-one");
    expect(result.entry.group).toBe("cloudflare");
    expect(result.entry.archivePath).toBe(
      join(watched, "archived", "cloudflare", "cloudflare-one")
    );
    expect(existsSync(join(watched, "cloudflare-one"))).toBe(false);
    const dir = join(watched, "archived", "cloudflare", "cloudflare-one");
    expect(existsSync(join(dir, "SKILL.md.archived"))).toBe(true);
    expect(hasAnySkillMd(join(watched, "archived"))).toBe(false);
    const meta = JSON.parse(readFileSync(join(dir, ".omms-archived.json"), "utf8"));
    expect(meta.group).toBe("cloudflare");
    expect(meta.originalPath).toBe(join(realpathSync(watched), "cloudflare-one"));
    // The archive lists it back with the group.
    expect(svc.listArchivedSkills([watched], tempHome).map((e) => [e.id, e.group])).toEqual([
      ["~/.agents/skills/archived/cloudflare/cloudflare-one", "cloudflare"],
    ]);
  });

  it("reuses an existing group folder", async () => {
    const { svc, index, paths } = await setup(["cloudflare-one", "cloudflare-two"]);
    const opts = { home: tempHome, group: "cloudflare" };
    const first = svc.archiveSkill(paths[0] as string, [watched], index, opts);
    expect(first.ok).toBe(true);
    const second = svc.archiveSkill(paths[1] as string, [watched], index, opts);
    expect(second.ok).toBe(true);
    expect(readdirSync(join(watched, "archived", "cloudflare")).sort()).toEqual([
      "cloudflare-one",
      "cloudflare-two",
    ]);
  });

  it("appends -2 inside the group when the name is taken there, never merging", async () => {
    const { svc, index, paths } = await setup(["dup"]);
    addGroupedEntry("g", "dup");
    const result = svc.archiveSkill(paths[0] as string, [watched], index, {
      home: tempHome,
      group: "g",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entry.id).toBe("~/.agents/skills/archived/g/dup-2");
    expect(existsSync(join(watched, "archived", "g", "dup", "SKILL.md.archived"))).toBe(true);
    expect(existsSync(join(watched, "archived", "g", "dup-2", "SKILL.md.archived"))).toBe(true);
  });

  it("refuses when archived/<group> is itself a skill entry, and moves nothing", async () => {
    const { svc, index, paths } = await setup(["s-new"]);
    addSkill(join(watched, "archived"), "flat-one");
    const result = svc.archiveSkill(paths[0] as string, [watched], index, {
      home: tempHome,
      group: "flat-one",
    });
    expect(result).toMatchObject({ ok: false, code: "group-is-skill" });
    if (!result.ok) expect(result.message.length).toBeGreaterThan(10);
    expect(existsSync(join(watched, "s-new", "SKILL.md"))).toBe(true);
    expect(existsSync(join(watched, "archived", "flat-one", "s-new"))).toBe(false);
  });

  it("refuses when archived/<group> is a plain file, and moves nothing", async () => {
    const { svc, index, paths } = await setup(["s-new"]);
    mkdirSync(join(watched, "archived"), { recursive: true });
    writeFileSync(join(watched, "archived", "cloud"), "not a folder");
    const result = svc.archiveSkill(paths[0] as string, [watched], index, {
      home: tempHome,
      group: "cloud",
    });
    expect(result).toMatchObject({ ok: false, code: "group-is-skill" });
    expect(existsSync(join(watched, "s-new", "SKILL.md"))).toBe(true);
  });

  it("refuses an invalid group name with its code and moves nothing", async () => {
    const { svc, index, paths } = await setup(["s-new"]);
    for (const [group, code] of [
      ["archived", "group-reserved"],
      ["../evil", "group-bad-characters"],
      ["Bad", "group-bad-characters"],
    ] as const) {
      const result = svc.archiveSkill(paths[0] as string, [watched], index, {
        home: tempHome,
        group,
      });
      expect(result).toMatchObject({ ok: false, code });
    }
    expect(existsSync(join(watched, "s-new", "SKILL.md"))).toBe(true);
    expect(existsSync(join(watched, "archived"))).toBe(false);
  });

  it("leaves the flat path unchanged when no group is given", async () => {
    const { svc, index, paths } = await setup(["s-flat"]);
    const result = svc.archiveSkill(paths[0] as string, [watched], index, { home: tempHome });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entry.id).toBe("~/.agents/skills/archived/s-flat");
    expect("group" in result.entry).toBe(false);
    const meta = JSON.parse(
      readFileSync(join(watched, "archived", "s-flat", ".omms-archived.json"), "utf8")
    );
    expect("group" in meta).toBe(false);
  });

  it("restores a skill archived into a group, and removes the emptied group", async () => {
    const { svc, index, paths } = await setup(["cloudflare-one"]);
    const archived = svc.archiveSkill(paths[0] as string, [watched], index, {
      home: tempHome,
      group: "cloudflare",
    });
    expect(archived.ok).toBe(true);
    if (!archived.ok) return;
    const restored = svc.restoreArchivedSkill(archived.entry.id, [watched], { home: tempHome });
    expect(restored.ok).toBe(true);
    expect(existsSync(join(watched, "cloudflare-one", "SKILL.md"))).toBe(true);
    expect(existsSync(join(watched, "archived", "cloudflare"))).toBe(false);
  });
});
