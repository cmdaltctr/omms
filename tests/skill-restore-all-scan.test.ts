import { afterEach, beforeEach, expect, it, mock, spyOn } from "bun:test";
import * as fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

mock.module("../src/services/logger.js", () => ({ log: () => {} }));

// Restore all reads the archive once, not once per skill: each read opens every
// sidecar and counts every file, so a large archive would read it hundreds of times.

let baseDir: string;
beforeEach(() => {
  baseDir = mkdtempSync(join(tmpdir(), "skill-restore-all-scan-"));
});
afterEach(async () => {
  await cleanupTursoTestDirectory(baseDir);
});

it("reads the archive once for a confirm of many skills", async () => {
  const watched = join(baseDir, "skills");
  const names = ["s-1", "s-2", "s-3", "s-4", "s-5"];
  for (const name of names) {
    const dir = join(watched, "archived", name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "SKILL.md.archived"), `---\nname: ${name}\n---\n`);
    writeFileSync(
      join(dir, ".omms-archived.json"),
      JSON.stringify({ version: 1, name, originalPath: join(watched, name), files: 1, links: [] })
    );
  }
  const { CONFIG } = await import("../src/config.js");
  CONFIG.storagePath = join(baseDir, "store");
  const { SkillStore, skillsDbPath } = await import("../src/services/storage/skills/store.js");
  const { restoreAllMode } = await import("../src/core/skill-archive-operations.js");
  const read = spyOn(fs, "readFileSync");
  const done = restoreAllMode(
    { confirm: true },
    {
      enabled: false,
      store: new SkillStore(skillsDbPath(join(baseDir, "store"))),
      folders: [watched],
      model: { ready: false, callTool: async () => ({ success: false, code: "no", message: "" }) },
      appliedBy: "agent",
      now: () => 0,
      home: baseDir,
    }
  );
  expect((done.data as { restored: number }).restored).toBe(5);
  for (const name of names) expect(existsSync(join(watched, name, "SKILL.md"))).toBe(true);
  const sidecarReads = read.mock.calls.filter((c) => String(c[0]).endsWith(".omms-archived.json"));
  read.mockRestore();
  // One read per skill when the archive is listed once; a rescan per restore reads 15 more.
  expect(sidecarReads).toHaveLength(names.length);
});
