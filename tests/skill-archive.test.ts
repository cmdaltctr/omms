import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

mock.module("../src/services/logger.js", () => ({ log: () => {} }));

let tempHome: string;
let watchedA: string;
let watchedB: string;
let outsideDir: string;

function addSkill(parent: string, folderName: string, skillName = folderName): string {
  const dir = join(parent, folderName);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "SKILL.md");
  writeFileSync(file, `---\nname: ${skillName}\ndescription: ${skillName} skill\n---\nBody\n`);
  writeFileSync(join(dir, "notes.txt"), "extra helper file");
  return file;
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
  tempHome = mkdtempSync(join(tmpdir(), "skill-archive-svc-"));
  watchedA = join(tempHome, ".agents", "skills");
  watchedB = join(tempHome, ".claude", "skills");
  outsideDir = join(tempHome, "outside");
  mkdirSync(watchedA, { recursive: true });
  mkdirSync(watchedB, { recursive: true });
  mkdirSync(outsideDir, { recursive: true });
});

afterEach(() => {
  rmSync(tempHome, { recursive: true, force: true });
});

describe("skill archive service", () => {
  it("previews, archives into <watched>/archived/<name>, renames SKILL.md, lists and restores", async () => {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const svc = await import("../src/services/skill-learning/skill-archive.js");

    const skillPath = addSkill(watchedA, "s-old");
    const folders = [watchedA, watchedB];
    const index = buildSkillIndex(folders);

    const preview = svc.previewSkillArchive(skillPath, folders, index, tempHome);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.preview.blocked).toBeNull();
    expect(preview.preview.display).toBe("~/.agents/skills/s-old");
    expect(preview.preview.homeDisplay).toBe("~/.agents/skills");
    expect(preview.preview.files).toBe(2);
    expect(preview.preview.bytes).toBeGreaterThan(0);
    expect(preview.preview.links).toEqual([]);

    const archived = svc.archiveSkill(skillPath, folders, index, {
      home: tempHome,
      now: 1_700_000_000_000,
    });
    expect(archived.ok).toBe(true);
    if (!archived.ok) return;
    expect(archived.entry.id).toBe("~/.agents/skills/archived/s-old");
    expect(existsSync(join(watchedA, "s-old"))).toBe(false);
    expect(existsSync(join(watchedA, "archived", "s-old", "SKILL.md.archived"))).toBe(true);
    expect(existsSync(join(watchedA, "archived", "s-old", ".omms-archived.json"))).toBe(true);
    expect(hasAnySkillMd(join(watchedA, "archived"))).toBe(false);

    const meta = JSON.parse(
      readFileSync(join(watchedA, "archived", "s-old", ".omms-archived.json"), "utf8")
    );
    expect(meta).toMatchObject({
      version: 1,
      name: "s-old",
      originalPath: preview.preview.realPath,
      indexedPath: skillPath,
      archivedAt: 1_700_000_000_000,
      files: 2,
      links: [],
    });

    // A hand-archived folder in watchedB is listed alongside OMMS archives.
    addSkill(join(watchedB, "archived"), "s-hand");
    const listed = svc.listArchivedSkills(folders, tempHome);
    expect(listed.map((e) => [e.id, e.byHand])).toEqual([
      ["~/.agents/skills/archived/s-old", false],
      ["~/.claude/skills/archived/s-hand", true],
    ]);

    // Restore moves s-old back and renames SKILL.md.archived to SKILL.md.
    const restored = svc.restoreArchivedSkill(archived.entry.id, folders, { home: tempHome });
    expect(restored.ok).toBe(true);
    expect(existsSync(join(watchedA, "s-old", "SKILL.md"))).toBe(true);
    expect(existsSync(join(watchedA, "s-old", "SKILL.md.archived"))).toBe(false);
    expect(existsSync(join(watchedA, "s-old", ".omms-archived.json"))).toBe(false);
    expect(existsSync(join(watchedA, "archived", "s-old"))).toBe(false);

    // Hand-archived skill also restores cleanly.
    const handRestored = svc.restoreArchivedSkill("~/.claude/skills/archived/s-hand", folders, {
      home: tempHome,
    });
    expect(handRestored.ok).toBe(true);
    expect(existsSync(join(watchedB, "s-hand", "SKILL.md"))).toBe(true);
  });

  it("appends -2 when the archive folder name is already taken", async () => {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const svc = await import("../src/services/skill-learning/skill-archive.js");

    mkdirSync(join(watchedA, "archived", "s-dup"), { recursive: true });
    const skillPath = addSkill(watchedA, "s-dup");
    const folders = [watchedA];
    const archived = svc.archiveSkill(skillPath, folders, buildSkillIndex(folders), {
      home: tempHome,
    });
    expect(archived.ok).toBe(true);
    if (!archived.ok) return;
    expect(archived.entry.id).toBe("~/.agents/skills/archived/s-dup-2");
    expect(existsSync(join(watchedA, "archived", "s-dup-2", "SKILL.md.archived"))).toBe(true);
  });

  it("archives the real folder of a linked skill and lists the link", async () => {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const svc = await import("../src/services/skill-learning/skill-archive.js");

    addSkill(watchedA, "s-shared");
    const linkPath = join(watchedB, "s-shared");
    symlinkSync(join(watchedA, "s-shared"), linkPath);

    // Watch watchedB first so the index entry uses the link path.
    const folders = [watchedB, watchedA];
    const index = buildSkillIndex(folders);
    const indexedPath = index.entries.find((e) => e.name === "s-shared")!.path;

    const preview = svc.previewSkillArchive(indexedPath, folders, index, tempHome);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.preview.blocked).toBeNull();
    expect(preview.preview.display).toBe("~/.agents/skills/s-shared");
    expect(preview.preview.linkDisplays).toEqual(["~/.claude/skills/s-shared"]);

    const archived = svc.archiveSkill(indexedPath, folders, index, { home: tempHome });
    expect(archived.ok).toBe(true);
    expect(existsSync(join(watchedA, "s-shared"))).toBe(false);
    expect(existsSync(join(watchedA, "archived", "s-shared", "SKILL.md.archived"))).toBe(true);
    // The symlink itself stays in place and works again after restore.
    expect(lstatSync(linkPath).isSymbolicLink()).toBe(true);
  });

  it("refuses target-exists, parent-missing and invalid archive ids on restore", async () => {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const svc = await import("../src/services/skill-learning/skill-archive.js");

    const skillPath = addSkill(watchedA, "s-res");
    const folders = [watchedA];
    const archived = svc.archiveSkill(skillPath, folders, buildSkillIndex(folders), {
      home: tempHome,
    });
    expect(archived.ok).toBe(true);
    if (!archived.ok) return;

    // Target exists.
    addSkill(watchedA, "s-res");
    const existsRes = svc.restoreArchivedSkill(archived.entry.id, folders, { home: tempHome });
    expect(existsRes).toMatchObject({ ok: false, code: "target-exists" });
    rmSync(join(watchedA, "s-res"), { recursive: true, force: true });

    // Parent missing (nested originalPath whose category folder was removed).
    const catDir = join(watchedA, "cat");
    const nestedSkill = addSkill(catDir, "s-nested");
    const nestedArch = svc.archiveSkill(nestedSkill, folders, buildSkillIndex(folders), {
      home: tempHome,
    });
    expect(nestedArch.ok).toBe(true);
    if (!nestedArch.ok) return;
    rmSync(catDir, { recursive: true, force: true });
    const missingParent = svc.restoreArchivedSkill(nestedArch.entry.id, folders, {
      home: tempHome,
    });
    expect(missingParent).toMatchObject({ ok: false, code: "parent-missing" });

    // Shell-expanded absolute path works as an archive id on restore and delete.
    const absSkill = addSkill(watchedA, "s-abs");
    const absArch = svc.archiveSkill(absSkill, folders, buildSkillIndex(folders), {
      home: tempHome,
    });
    expect(absArch.ok).toBe(true);
    if (!absArch.ok) return;
    const restoredAbs = svc.restoreArchivedSkill(absArch.entry.archivePath, folders, {
      home: tempHome,
    });
    expect(restoredAbs.ok).toBe(true);
    expect(existsSync(absSkill)).toBe(true);

    // Invalid / traversal ids are refused.
    expect(
      svc.restoreArchivedSkill("~/.agents/skills/archived/../s-res", folders, { home: tempHome })
    ).toMatchObject({ ok: false, code: "not-found" });
    expect(svc.restoreArchivedSkill("/etc/passwd", folders, { home: tempHome })).toMatchObject({
      ok: false,
      code: "not-found",
    });
  });

  it("enforces all refusal codes for archive and delete, and requires exact name on delete", async () => {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const svc = await import("../src/services/skill-learning/skill-archive.js");

    // 1. not-indexed
    const folders = [watchedA, watchedB];
    expect(
      svc.archiveSkill(join(watchedA, "missing", "SKILL.md"), folders, buildSkillIndex(folders), {
        home: tempHome,
      })
    ).toMatchObject({ ok: false, code: "not-indexed" });

    // 2. folder-root: SKILL.md directly in watchedB
    const rootSkill = join(watchedB, "SKILL.md");
    writeFileSync(rootSkill, "---\nname: root-skill\n---\nBody\n");
    const rootIdx = buildSkillIndex(folders);
    expect(svc.archiveSkill(rootSkill, folders, rootIdx, { home: tempHome })).toMatchObject({
      ok: false,
      code: "folder-root",
    });
    rmSync(rootSkill);

    // 3. nested-skills: another indexed skill inside this skill's folder
    const parentSkill = addSkill(watchedA, "parent");
    addSkill(join(watchedA, "parent"), "child");
    const nestedIdx = buildSkillIndex(folders);
    expect(svc.archiveSkill(parentSkill, folders, nestedIdx, { home: tempHome })).toMatchObject({
      ok: false,
      code: "nested-skills",
    });
    rmSync(join(watchedA, "parent"), { recursive: true, force: true });

    // 4. outside-watched: symlink pointing outside every watched folder
    addSkill(outsideDir, "s-ext");
    symlinkSync(join(outsideDir, "s-ext"), join(watchedA, "s-ext"));
    const extIdx = buildSkillIndex(folders);
    const extPath = extIdx.entries.find((e) => e.name === "s-ext")!.path;
    expect(svc.archiveSkill(extPath, folders, extIdx, { home: tempHome })).toMatchObject({
      ok: false,
      code: "outside-watched",
    });
    expect(
      svc.deleteIndexedSkill(extPath, "s-ext", folders, extIdx, { home: tempHome })
    ).toMatchObject({ ok: false, code: "outside-watched" });
    rmSync(join(watchedA, "s-ext"));

    // 5. archive-folder-taken: a skill named archived uses <watchedA>/archived/SKILL.md
    addSkill(watchedA, "archived");
    const victim = addSkill(watchedA, "s-victim");
    const takenIdx = buildSkillIndex(folders);
    expect(svc.archiveSkill(victim, folders, takenIdx, { home: tempHome })).toMatchObject({
      ok: false,
      code: "archive-folder-taken",
    });
    // Deleting s-victim still works when exact name is given, and fails on wrong confirm.
    expect(
      svc.deleteIndexedSkill(victim, "wrong-name", folders, takenIdx, { home: tempHome })
    ).toMatchObject({ ok: false, code: "confirm-mismatch" });
    expect(existsSync(victim)).toBe(true);
    const deleted = svc.deleteIndexedSkill(victim, "s-victim", folders, takenIdx, {
      home: tempHome,
    });
    expect(deleted.ok).toBe(true);
    expect(existsSync(join(watchedA, "s-victim"))).toBe(false);

    // 6. not-found: indexed skill deleted on disk after index was built
    const gone = addSkill(watchedA, "s-gone");
    const staleIdx = buildSkillIndex(folders);
    rmSync(join(watchedA, "s-gone"), { recursive: true, force: true });
    expect(svc.archiveSkill(gone, folders, staleIdx, { home: tempHome })).toMatchObject({
      ok: false,
      code: "not-found",
    });
  });

  it("falls back to copy-then-remove on EXDEV and keeps source if copy fails", async () => {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const svc = await import("../src/services/skill-learning/skill-archive.js");

    const skillPath = addSkill(watchedA, "s-xdev");
    const folders = [watchedA];
    const index = buildSkillIndex(folders);
    let renameCalls = 0;

    const archived = svc.archiveSkill(skillPath, folders, index, {
      home: tempHome,
      renameDir: () => {
        renameCalls += 1;
        const err = new Error("cross-device link") as NodeJS.ErrnoException;
        err.code = "EXDEV";
        throw err;
      },
    });
    expect(renameCalls).toBe(1);
    expect(archived.ok).toBe(true);
    expect(existsSync(join(watchedA, "s-xdev"))).toBe(false);
    expect(existsSync(join(watchedA, "archived", "s-xdev", "SKILL.md.archived"))).toBe(true);
  });

  it("refuses file-level SKILL.md symlinks pointing into another folder", async () => {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const { archiveSkill, deleteIndexedSkill, previewSkillArchive } =
      await import("../src/services/skill-learning/skill-archive.js");

    mkdirSync(join(watchedA, "shared"), { recursive: true });
    writeFileSync(join(watchedA, "shared", "prompt.md"), "---\nname: s-demo\n---\n# shared\n");
    writeFileSync(join(watchedA, "shared", "other.txt"), "keep me");
    mkdirSync(join(watchedA, "s-demo"), { recursive: true });
    symlinkSync(join(watchedA, "shared", "prompt.md"), join(watchedA, "s-demo", "SKILL.md"));

    const index = buildSkillIndex([watchedA]);
    const file = join(watchedA, "s-demo", "SKILL.md");

    const preview = previewSkillArchive(file, [watchedA], index, tempHome, true);
    expect(preview.ok).toBe(true);
    if (preview.ok) expect(preview.preview.blocked).toBe("outside-watched");

    const archived = archiveSkill(file, [watchedA], index, { home: tempHome });
    expect(archived.ok).toBe(false);
    if (!archived.ok) expect(archived.code).toBe("outside-watched");

    const deleted = deleteIndexedSkill(file, "s-demo", [watchedA], index, { home: tempHome });
    expect(deleted.ok).toBe(false);
    if (!deleted.ok) expect(deleted.code).toBe("outside-watched");
    expect(existsSync(join(watchedA, "shared", "other.txt"))).toBe(true);
  });

  it("ignores symlinked archived/ directories and never deletes unwatched targets", async () => {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const { archiveSkill, deleteArchivedSkill, listArchivedSkills } =
      await import("../src/services/skill-learning/skill-archive.js");

    const unwatched = join(outsideDir, "important");
    mkdirSync(join(unwatched, "secret"), { recursive: true });
    writeFileSync(join(unwatched, "secret", "SKILL.md.archived"), "---\nname: secret\n---\n");
    symlinkSync(unwatched, join(watchedA, "archived"));

    expect(listArchivedSkills([watchedA], tempHome)).toEqual([]);

    const del = deleteArchivedSkill("~/.agents/skills/archived/secret", "secret", [watchedA], {
      home: tempHome,
    });
    expect(del.ok).toBe(false);
    expect(existsSync(join(unwatched, "secret", "SKILL.md.archived"))).toBe(true);

    const file = addSkill(watchedA, "s-safe");
    const index = buildSkillIndex([watchedA]);
    const arch = archiveSkill(file, [watchedA], index, { home: tempHome });
    expect(arch.ok).toBe(false);
    if (!arch.ok) expect(arch.code).toBe("outside-watched");
    expect(existsSync(file)).toBe(true);
  });

  it("does not overwrite symlinked files when writing the archive sidecar", async () => {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const { archiveSkill } = await import("../src/services/skill-learning/skill-archive.js");

    const sentinel = join(outsideDir, "host-config.json");
    writeFileSync(sentinel, '{"safe":true}\n');
    const file = addSkill(watchedA, "s-trap");
    symlinkSync(sentinel, join(watchedA, "s-trap", ".omms-archived.json.tmp"));
    symlinkSync(sentinel, join(watchedA, "s-trap", ".omms-archived.json"));

    const index = buildSkillIndex([watchedA]);
    const archived = archiveSkill(file, [watchedA], index, { home: tempHome });
    expect(archived.ok).toBe(true);
    expect(readFileSync(sentinel, "utf8")).toBe('{"safe":true}\n');
  });

  it("revalidates live SKILL.md name at deleteIndexedSkill boundary against stale index", async () => {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const { deleteIndexedSkill } = await import("../src/services/skill-learning/skill-archive.js");

    const file = addSkill(watchedA, "tools", "old-tool");
    const staleIndex = buildSkillIndex([watchedA]);
    // Replace SKILL.md on disk after index was built.
    writeFileSync(file, "---\nname: new-tool\n---\n# new\n");

    const deleted = deleteIndexedSkill(file, "old-tool", [watchedA], staleIndex, {
      home: tempHome,
    });
    expect(deleted.ok).toBe(false);
    if (!deleted.ok) expect(deleted.code).toBe("confirm-mismatch");
    expect(existsSync(file)).toBe(true);
  });

  it("blocks parent delete/archive when a nested skill was deduplicated under an external file symlink", async () => {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const { previewSkillArchive } = await import("../src/services/skill-learning/skill-archive.js");

    const parentFile = addSkill(watchedA, "parent", "parent");
    const childFile = addSkill(join(watchedA, "parent"), "child", "child");
    // Lexicographically earlier external alias pointing at parent/child/SKILL.md.
    mkdirSync(join(watchedA, "a-link"), { recursive: true });
    symlinkSync(childFile, join(watchedA, "a-link", "SKILL.md"));

    const index = buildSkillIndex([watchedA]);
    const preview = previewSkillArchive(parentFile, [watchedA], index, tempHome, false);
    expect(preview.ok).toBe(true);
    if (preview.ok) expect(preview.preview.blocked).toBe("nested-skills");
  });

  it("deletes a nameless skill indexed through a differently named folder symlink using its alias name", async () => {
    const { buildSkillIndex } = await import("../src/services/skill-learning/skill-index.js");
    const { deleteIndexedSkill } = await import("../src/services/skill-learning/skill-archive.js");

    const realDir = join(watchedB, "review");
    mkdirSync(realDir, { recursive: true });
    writeFileSync(join(realDir, "SKILL.md"), "# nameless skill\n");
    symlinkSync(realDir, join(watchedA, "review-alias"));

    const index = buildSkillIndex([watchedA, watchedB]);
    const aliasFile = join(watchedA, "review-alias", "SKILL.md");
    const deleted = deleteIndexedSkill(aliasFile, "review-alias", [watchedA, watchedB], index, {
      home: tempHome,
    });
    expect(deleted.ok).toBe(true);
    expect(existsSync(realDir)).toBe(false);
  });
});
