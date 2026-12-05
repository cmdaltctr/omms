import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const src = (path: string) =>
  JSON.stringify(pathToFileURL(join(import.meta.dir, "../src", path)).href);

const ALPHA = "---\nname: alpha\ndescription: First skill\n---\nAlpha body\n";
const BETA = "---\nname: beta\ndescription: Second skill\n---\nBeta body\n";

async function scenario(
  body: string,
  extraSetup?: (home: string, skills: string) => string[] | void,
  extraConfig: Record<string, unknown> = {}
) {
  const home = mkdtempSync(join(tmpdir(), "omms-skill-archive-routes-"));
  dirs.push(home);
  const skills = join(home, ".agents", "skills");
  mkdirSync(join(skills, "alpha"), { recursive: true });
  mkdirSync(join(skills, "beta"), { recursive: true });
  writeFileSync(join(skills, "alpha", "SKILL.md"), ALPHA);
  writeFileSync(join(skills, "beta", "SKILL.md"), BETA);
  const extraFolders = extraSetup?.(home, skills) ?? [];
  const project = join(home, "project");
  mkdirSync(project, { recursive: true });
  const configPath = join(home, ".config", "omms", "omms.jsonc");
  mkdirSync(join(home, ".config", "omms"), { recursive: true });
  writeFileSync(
    configPath,
    JSON.stringify({ skillFolders: [skills, ...extraFolders], ...extraConfig }, null, 2)
  );

  const script = `
    const { join } = await import("node:path");
    const { existsSync } = await import("node:fs");
    const { WebServer } = await import(${src("services/web-server.ts")});
    const { getOrCreateAuthToken } = await import(${src("services/auth-token.ts")});
    const token = getOrCreateAuthToken();
    const skills = ${JSON.stringify(skills)};
    const alphaPath = join(skills, "alpha", "SKILL.md");
    const betaPath = join(skills, "beta", "SKILL.md");
    const server = new WebServer({ enabled: true, host: "127.0.0.1", port: 4747, directory: ${JSON.stringify(project)} });
    const json = { "content-type": "application/json" };
    const call = async (path, method = "GET", body) => {
      const response = await server.handleRequest(
        new Request("http://127.0.0.1:4747" + path, {
          method,
          headers: { "x-omms-token": token, ...(method === "GET" ? {} : json) },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
        "127.0.0.1"
      );
      return { status: response.status, body: await response.json() };
    };
    const output = await (async () => { ${body} })();
    console.log("RESULT:" + JSON.stringify(output));
  `;
  const scriptPath = join(home, "scenario.mjs");
  writeFileSync(scriptPath, script);
  const proc = Bun.spawn(["bun", "run", scriptPath], {
    env: { ...process.env, HOME: home, USERPROFILE: home, OMMS_LOG_FILE: join(home, "omms.log") },
  });
  const text = await new Response(proc.stdout).text();
  const error = await new Response(proc.stderr).text();
  expect(await proc.exited, error).toBe(0);
  const match = text.match(/RESULT:(.*)$/m);
  if (!match) throw new Error(text + error);
  return JSON.parse(match[1]!);
}

describe("skill archive HTTP routes", () => {
  it("previews, archives, lists, restores and deletes with exact confirm", async () => {
    const out = await scenario(`
      const empty = await call("/api/skills/archive");
      const preview = await call("/api/skills/archive/preview?path=" + encodeURIComponent(alphaPath));
      const archived = await call("/api/skills/archive", "POST", { path: alphaPath });
      const listed = await call("/api/skills/archive");
      const id = archived.body.data.entry.id;
      const restored = await call("/api/skills/restore", "POST", { id });
      const badDel = await call("/api/skills/delete-skill", "POST", { path: betaPath, confirm: "bet" });
      const missingConfirm = await call("/api/skills/delete-skill", "POST", { path: betaPath });
      const betaStillThere = existsSync(betaPath);
      const deleted = await call("/api/skills/delete-skill", "POST", { path: betaPath, confirm: "beta" });
      const betaGone = !existsSync(betaPath);
      return { empty, preview, archived, listed, restored, badDel, missingConfirm, betaStillThere, deleted, betaGone };
    `);

    expect(out.empty.status).toBe(200);
    expect(out.empty.body.data.archived).toEqual([]);

    expect(out.preview.status).toBe(200);
    expect(out.preview.body.data.preview).toMatchObject({
      name: "alpha",
      display: "~/.agents/skills/alpha",
      blocked: null,
    });

    expect(out.archived.status).toBe(200);
    expect(out.archived.body.data.entry.id).toBe("~/.agents/skills/archived/alpha");

    expect(out.listed.status).toBe(200);
    expect(out.listed.body.data.archived).toHaveLength(1);

    expect(out.restored.status).toBe(200);
    expect(out.restored.body.code).toBe("restored");

    expect(out.badDel.status).toBe(409);
    expect(out.badDel.body.code).toBe("confirm-mismatch");
    expect(out.missingConfirm.status).toBe(409);
    expect(out.missingConfirm.body.code).toBe("confirm-mismatch");
    expect(out.betaStillThere).toBe(true);

    expect(out.deleted.status).toBe(200);
    expect(out.deleted.body.code).toBe("deleted");
    expect(out.betaGone).toBe(true);
  });

  it("previews Restore all without moving files, then restores every archived skill on confirm", async () => {
    const out = await scenario(`
      await call("/api/skills/archive", "POST", { path: alphaPath });
      await call("/api/skills/archive", "POST", { path: betaPath });
      const preview = await call("/api/skills/restore-all", "POST", {});
      const stillArchived = !existsSync(alphaPath) && !existsSync(betaPath);
      const restored = await call("/api/skills/restore-all", "POST", { confirm: true });
      const back = existsSync(alphaPath) && existsSync(betaPath);
      const listed = await call("/api/skills/archive");
      return { preview, stillArchived, restored, back, listed };
    `);
    expect(out.preview.status).toBe(200);
    expect(out.preview.body.code).toBe("preview");
    expect(out.preview.body.data.skills.map((s: { name: string }) => s.name).sort()).toEqual([
      "alpha",
      "beta",
    ]);
    expect(out.stillArchived).toBe(true);
    expect(out.restored.status).toBe(200);
    expect(out.restored.body.code).toBe("restored");
    expect(out.restored.body.data.restored).toBe(2);
    expect(out.back).toBe(true);
    expect(out.listed.body.data.archived).toEqual([]);
  });

  it("reports realSkills separately from symlinked skills per watched folder", async () => {
    const out = await scenario(
      `
      const { mkdirSync, writeFileSync } = await import("node:fs");
      const second = join(skills, "..", "..", ".claude", "skills");
      const first = await call("/api/skills");
      mkdirSync(join(second, "gamma"), { recursive: true });
      writeFileSync(join(second, "gamma", "SKILL.md"), "---\\nname: gamma\\ndescription: Real\\n---\\nBody\\n");
      const { clearSkillIndexCache } = await import(${src("services/skill-learning/skill-index.ts")});
      clearSkillIndexCache();
      const withReal = await call("/api/skills");
      return { first: first.body.data.folders, withReal: withReal.body.data.folders };
    `,
      (home, skills) => {
        const second = join(home, ".claude", "skills");
        mkdirSync(second, { recursive: true });
        symlinkSync(join(skills, "alpha"), join(second, "alpha"), "dir");
        return [second];
      }
    );

    const primary1 = out.first.find((f: { display: string }) => f.display === "~/.agents/skills");
    const linked1 = out.first.find((f: { display: string }) => f.display === "~/.claude/skills");
    expect(primary1.skills).toBe(2);
    expect(primary1.realSkills).toBe(2);
    expect(linked1.realSkills).toBe(0);

    const linked2 = out.withReal.find((f: { display: string }) => f.display === "~/.claude/skills");
    expect(linked2.realSkills).toBe(1);
  });

  it("previews and confirms Archive all, Auto archive, lock and unlock", async () => {
    const out = await scenario(
      `
      const { mkdirSync, writeFileSync } = await import("node:fs");
      for (const n of ["cloud-one", "cloud-two"]) {
        mkdirSync(join(skills, n), { recursive: true });
        writeFileSync(join(skills, n, "SKILL.md"), "---\\nname: " + n + "\\n---\\nBody\\n");
      }
      const off = await call("/api/skills/lock", "POST", {});
      const locked = await call("/api/skills/lock", "POST", { skill: alphaPath });
      const allPreview = await call("/api/skills/archive-all", "POST", { query: "a" });
      const unlocked = await call("/api/skills/unlock", "POST", { path: alphaPath });
      const autoPreview = await call("/api/skills/auto-archive", "POST", { method: "name" });
      const unsafe = await call("/api/skills/auto-archive", "POST", {
        confirm: true,
        groups: [{ name: "../x", skills: ["cloud-one", "cloud-two"] }],
      });
      const noGroups = await call("/api/skills/auto-archive", "POST", { confirm: true });
      const stillThere = existsSync(join(skills, "cloud-one", "SKILL.md"));
      const autoDone = await call("/api/skills/auto-archive", "POST", {
        confirm: true,
        groups: autoPreview.body.data.groups,
        skills: [],
      });
      const allDone = await call("/api/skills/archive-all", "POST", { confirm: true });
      return {
        off, locked, allPreview, unlocked, autoPreview, unsafe, noGroups, stillThere, autoDone, allDone,
        grouped: existsSync(join(skills, "archived", "cloud", "cloud-one", "SKILL.md.archived")),
        alphaFlat: existsSync(join(skills, "archived", "alpha", "SKILL.md.archived")),
      };
    `,
      undefined,
      { skillLearning: true }
    );

    expect(out.off.status).toBe(400);
    expect(out.locked.status).toBe(200);
    expect(out.locked.body).toMatchObject({ success: true, code: "ok", data: { locked: true } });

    expect(out.allPreview.status).toBe(200);
    expect(out.allPreview.body.code).toBe("preview");
    expect(out.allPreview.body.data.skills.map((s: { name: string }) => s.name)).toEqual(["beta"]);
    expect(out.allPreview.body.data.locked).toBe(1);
    expect(out.unlocked.body.data.locked).toBe(false);

    expect(out.autoPreview.body.data.method).toBe("name");
    expect(out.autoPreview.body.data.groups[0].name).toBe("cloud");
    expect(out.unsafe.status).toBe(400);
    expect(out.unsafe.body.code).toBe("group-bad-characters");
    expect(out.noGroups.status).toBe(400);
    expect(out.noGroups.body.code).toBe("groups-required");
    expect(out.stillThere).toBe(true);

    expect(out.autoDone.status).toBe(200);
    expect(out.autoDone.body.data.archived).toBe(2);
    expect(out.grouped).toBe(true);
    expect(out.allDone.body.data.archived).toBe(2);
    expect(out.alphaFlat).toBe(true);
  });

  it("passes the Activity range of the body through to the bulk modes", async () => {
    const out = await scenario(
      `
      const month = await call("/api/skills/archive-all", "POST", { bucket: "day", month: "2026-13" });
      const bucket = await call("/api/skills/auto-archive", "POST", { bucket: "week" });
      const year = await call("/api/skills/archive-all", "POST", { bucket: "year" });
      return { month, bucket, year };
    `,
      undefined,
      { skillLearning: true }
    );
    expect(out.month.status).toBe(400);
    expect(out.month.body.code).toBe("invalid-args");
    expect(out.month.body.error ?? out.month.body.message).toContain("month must be YYYY-MM");
    expect(out.bucket.body.code).toBe("invalid-args");
    expect(out.year.status).toBe(200);
    expect(out.year.body.code).toBe("preview");
  });

  it("refuses Archive all while skill learning is off", async () => {
    const out = await scenario(`return await call("/api/skills/archive-all", "POST", {});`);
    expect(out.status).toBe(409);
    expect(out.body.code).toBe("recording-off");
  });
});
