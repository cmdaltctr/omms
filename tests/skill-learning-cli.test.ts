import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { initConfig } from "../src/config.js";
import {
  confirmWithPreviewGroups,
  parseOperationArgs,
  runSkillsCommand,
} from "../src/cli/skills-command.js";
import { hashSkillContent } from "../src/services/skill-learning/apply.js";
import { createProposal, getProposal } from "../src/services/storage/skills/proposals.js";
import { SkillStore, skillsDbPath } from "../src/services/storage/skills/store.js";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

/**
 * `om-memory-system skills` from a terminal and from the Claude Code tool.
 * The global config is a real file in the test home folder; the store and
 * the skills sit in a temporary project folder.
 */

const OLD = "---\nname: s-web-search\ndescription: Search the web\n---\nOld body\n";
const NEW = "---\nname: s-web-search\ndescription: Search the web\n---\nNew body\n";
const globalConfigFile = join(homedir(), ".config", "omms", "omms.jsonc");
const startCwd = process.cwd();

let project: string;
let skillPath: string;
let store: SkillStore;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "skills-cli-"));
  const skillsDir = join(project, "skills");
  mkdirSync(join(skillsDir, "s-web-search"), { recursive: true });
  skillPath = join(skillsDir, "s-web-search", "SKILL.md");
  writeFileSync(skillPath, OLD);
  const storage = join(project, "store");
  mkdirSync(join(homedir(), ".config", "omms"), { recursive: true });
  writeFileSync(
    globalConfigFile,
    JSON.stringify({ skillLearning: true, storagePath: storage, skillFolders: [skillsDir] })
  );
  process.chdir(project);
  initConfig(project);
  store = new SkillStore(skillsDbPath(storage));
});

afterEach(async () => {
  process.chdir(startCwd);
  rmSync(globalConfigFile, { force: true });
  await cleanupTursoTestDirectory(project);
});

async function seed(): Promise<string> {
  await store.init();
  const proposal = await createProposal(
    store,
    {
      kind: "improve",
      skillName: "s-web-search",
      skillPath,
      baseHash: hashSkillContent(OLD),
      content: NEW,
      diff: "-Old body\n+New body",
      summary: "Explain the failure",
      evidenceTurnIds: [],
    },
    Date.now() - 1_000
  );
  return proposal.id;
}

async function command(argv: string[]) {
  const lines: string[] = [];
  const errors: string[] = [];
  const code = await runSkillsCommand(
    argv,
    (line) => lines.push(line),
    (line) => errors.push(line)
  );
  return { code, text: lines.join("\n"), errors: errors.join("\n") };
}

describe("skills proposals --json", () => {
  it("prints summaries, and show prints the full proposal", async () => {
    const id = await seed();
    const listed = JSON.parse((await command(["proposals", "--json"])).text);
    expect(listed.data.proposals).toHaveLength(1);
    expect(listed.data.proposals[0]).toMatchObject({
      id,
      state: "pending",
      added: 1,
      removed: 1,
      hasDiff: true,
      canUndo: false,
    });
    expect("content" in listed.data.proposals[0]).toBe(false);
    expect("diff" in listed.data.proposals[0]).toBe(false);
    const shown = JSON.parse((await command(["show", "--id", id, "--json"])).text);
    expect(shown.data.proposal).toMatchObject({ content: NEW, diff: "-Old body\n+New body" });
  });
});

describe("skills apply --applied-by", () => {
  it("records agent with --applied-by agent", async () => {
    const id = await seed();
    const run = await command(["apply", "--id", id, "--applied-by", "agent", "--json"]);
    expect(run.code).toBe(0);
    expect((await getProposal(store, id))?.appliedBy).toBe("agent");
    expect(readFileSync(skillPath, "utf8")).toBe(NEW);
  });

  it("records person without the option", async () => {
    const id = await seed();
    expect((await command(["apply", "--id", id])).code).toBe(0);
    expect((await getProposal(store, id))?.appliedBy).toBe("person");
  });

  it("refuses any other value and applies nothing", async () => {
    const id = await seed();
    const run = await command(["apply", "--id", id, "--applied-by", "robot"]);
    expect(run.code).toBe(1);
    expect(run.errors).toContain("--applied-by");
    expect((await getProposal(store, id))?.state).toBe("pending");
    expect(readFileSync(skillPath, "utf8")).toBe(OLD);
  });
});

describe("skills evidence and propose", () => {
  it("evidence prints the file and its recorded turns as JSON", async () => {
    await store.init();
    await store.insertTurn({
      turnKey: "pi:s1:u1",
      host: "pi",
      sessionId: "s1",
      projectTag: null,
      projectName: null,
      provider: null,
      model: null,
      createdAt: Date.now() - 60_000,
      prompt: "search the docs",
      replies: ["I searched"],
      redacted: true,
      toolCalls: [{ name: "Bash", input: "curl", outcome: "error", error: "exit 7" }],
      skillUses: [{ name: "s-web-search", path: skillPath, method: "tool" }],
    });
    const run = await command(["evidence", "--skill", "s-web-search", "--limit", "5", "--json"]);
    expect(run.code).toBe(0);
    const reply = JSON.parse(run.text);
    expect(reply.data.content).toBe(OLD);
    expect(reply.data.turns).toHaveLength(1);
    expect(reply.data.turns[0].prompt).toBe("search the docs");
  });

  it("propose reads the content from --content-file and saves a pending proposal", async () => {
    const file = join(project, "new-skill.md");
    writeFileSync(file, NEW);
    const run = await command([
      "propose",
      "--skill",
      "s-web-search",
      "--summary",
      "Explain the failure",
      "--content-file",
      file,
      "--json",
    ]);
    expect(run.code).toBe(0);
    const id = JSON.parse(run.text).data.proposal.id;
    expect(await getProposal(store, id)).toMatchObject({
      state: "pending",
      draftedBy: "agent",
      content: NEW,
    });
    expect(readFileSync(skillPath, "utf8")).toBe(OLD);
  });

  it("propose refuses a missing content file", async () => {
    const run = await command(["propose", "--skill", "s-web-search", "--content-file", "/no/file"]);
    expect(run.code).toBe(1);
    expect(run.errors).toContain("/no/file");
  });
});

describe("skills options from the Claude Code tool", () => {
  // The launcher's npx fallback runs from the temp folder, so the tool names the project.
  it("--directory reads that project's config, not the working folder's", async () => {
    mkdirSync(join(project, ".opencode"), { recursive: true });
    writeFileSync(
      join(project, ".opencode", "omms.jsonc"),
      JSON.stringify({ skillLearning: false })
    );
    const elsewhere = mkdtempSync(join(tmpdir(), "skills-cli-cwd-"));
    try {
      process.chdir(elsewhere);
      expect(JSON.parse((await command(["list", "--json"])).text).code).not.toBe("recording-off");
      const run = await command(["list", "--json", "--directory", project]);
      expect(JSON.parse(run.text).code).toBe("recording-off");
    } finally {
      process.chdir(project);
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it("passes the idea's reason and evidence turns", () => {
    const { args } = parseOperationArgs([
      "--idea-name",
      "deploy",
      "--idea-description",
      "Deploy steps",
      "--idea-reason",
      "Seen often",
      "--idea-evidence",
      "12,T14",
    ]);
    expect(args.idea).toEqual({
      name: "deploy",
      description: "Deploy steps",
      reason: "Seen often",
      evidenceTurnIds: [12, 14],
    });
  });
});

describe("skills archive, restore, delete and archived", () => {
  it("lists the four archive modes in help text", async () => {
    const run = await command(["--help"]);
    expect(run.code).toBe(0);
    expect(run.text).toContain("archived");
    expect(run.text).toContain("archive");
    expect(run.text).toContain("restore");
    expect(run.text).toContain("delete");
    expect(run.text).toContain("--confirm");
  });

  it("previews archive without --yes, archives with --yes, lists archived and restores", async () => {
    const preview = await command(["archive", "s-web-search"]);
    expect(preview.code).toBe(0);
    expect(preview.text).toContain("s-web-search");
    expect(existsSync(skillPath)).toBe(true);

    const archived = await command(["archive", "s-web-search", "--yes", "--json"]);
    expect(archived.code).toBe(0);
    const entry = JSON.parse(archived.text).data.entry;
    expect(existsSync(skillPath)).toBe(false);

    const listed = await command(["archived", "--json"]);
    expect(listed.code).toBe(0);
    expect(JSON.parse(listed.text).data.archived).toHaveLength(1);

    const restored = await command(["restore", entry.id, "--json"]);
    expect(restored.code).toBe(0);
    expect(existsSync(skillPath)).toBe(true);
  });

  it("parses workflows and promote-workflow flags cleanly", () => {
    const wfParsed = parseOperationArgs(
      ["--include-ineligible", "--min-frequency", "5", "--json"],
      "workflows"
    );
    expect(wfParsed.args.includeIneligible).toBe(true);
    expect(wfParsed.args.minFrequency).toBe("5");

    const promoteParsed = parseOperationArgs(
      [
        "1",
        "--folder",
        "/skills",
        "--name",
        "openspec-loop",
        "--max-retries",
        "4",
        "--use-model",
        "--include-unvalidated",
        "--dry-run",
        "--json",
      ],
      "promote-workflow"
    );
    expect(promoteParsed.args).toMatchObject({
      workflow: "1",
      folder: "/skills",
      name: "openspec-loop",
      maxRetries: "4",
      useModel: true,
      includeUnvalidated: true,
      dryRun: true,
    });
  });

  it("previews delete without --confirm, refuses --yes alone, and deletes with --confirm <name>", async () => {
    const preview = await command(["delete", "s-web-search"]);
    expect(preview.code).toBe(0);
    expect(preview.text).toContain("s-web-search");
    expect(existsSync(skillPath)).toBe(true);

    const withYes = await command(["delete", "s-web-search", "--yes"]);
    expect(withYes.code).toBe(1);
    expect(withYes.errors).toContain("--confirm");
    expect(existsSync(skillPath)).toBe(true);

    const wrong = await command(["delete", "s-web-search", "--confirm", "wrong"]);
    expect(wrong.code).toBe(1);
    expect(existsSync(skillPath)).toBe(true);

    const deleted = await command(["delete", "s-web-search", "--confirm", "s-web-search"]);
    expect(deleted.code).toBe(0);
    expect(existsSync(skillPath)).toBe(false);
  });
});

describe("skills archive-all, auto-archive, lock and unlock", () => {
  it("lists the bulk archive and lock modes in help text", async () => {
    const run = await command(["--help"]);
    for (const text of [
      "archive-all",
      "auto-archive",
      "--by",
      "--query",
      "--days",
      "--groups",
      "--skills",
    ]) {
      expect(run.text).toContain(text);
    }
    expect(run.text).toContain("lock <skill>");
    expect(run.text).toContain("unlock <skill>");
  });

  it("restore-all is in the help text and confirms only with --yes", async () => {
    const run = await command(["--help"]);
    expect(run.text).toContain("restore-all [--yes]");
    expect(parseOperationArgs(["--json"], "restore-all").args.confirm).toBeUndefined();
    expect(parseOperationArgs(["--yes"], "restore-all").args.confirm).toBe(true);
  });

  it("archive-all passes folder, query and days, and confirms only with --yes", () => {
    const preview = parseOperationArgs(
      ["--folder", "/skills", "--query", "cloud", "--days", "30", "--json"],
      "archive-all"
    );
    expect(preview.args).toMatchObject({ folder: "/skills", query: "cloud", days: 30 });
    expect(preview.args.confirm).toBeUndefined();
    expect(parseOperationArgs(["--yes"], "archive-all").args.confirm).toBe(true);
  });

  it("auto-archive maps --by to method, reads --groups as JSON and confirms only with --yes", () => {
    const preview = parseOperationArgs(["--by", "name", "--query", "cloud"], "auto-archive");
    expect(preview.args).toMatchObject({ method: "name", query: "cloud" });
    expect(preview.args.confirm).toBeUndefined();
    const groups = [{ name: "cloudflare", skills: ["cloudflare-workers", "cloudflare-d1"] }];
    const confirmed = parseOperationArgs(
      ["--by", "similarity", "--groups", JSON.stringify(groups), "--yes"],
      "auto-archive"
    );
    expect(confirmed.args).toMatchObject({ method: "similarity", groups, confirm: true });
  });

  it("refuses a bad --by, --days or --groups value", () => {
    expect(() => parseOperationArgs(["--by", "size"], "auto-archive")).toThrow("--by");
    expect(() => parseOperationArgs(["--days", "soon"], "archive-all")).toThrow("--days");
    expect(() => parseOperationArgs(["--groups", "not json"], "auto-archive")).toThrow("--groups");
    expect(() => parseOperationArgs(["--groups", '{"name":"x"}'], "auto-archive")).toThrow(
      "--groups"
    );
  });

  it("refuses --groups with object skills and names the string form", () => {
    const rows = [
      { name: "cloudflare", skills: [{ name: "a", path: "/s/a/SKILL.md", target: "x" }] },
    ];
    expect(() => parseOperationArgs(["--groups", JSON.stringify(rows)], "auto-archive")).toThrow(
      /--groups.*path string/s
    );
  });

  it("lock and unlock take the skill as a positional argument", () => {
    expect(parseOperationArgs(["s-rare"], "lock").args.skill).toBe("s-rare");
    expect(parseOperationArgs(["s-rare"], "unlock").args.skill).toBe("s-rare");
    expect(parseOperationArgs(["--skill", "s-rare"], "lock").args.skill).toBe("s-rare");
  });

  it("auto-archive --yes without --groups confirms the preview's groups and flat skills only", async () => {
    const groups = [{ name: "cloudflare", skills: ["cloudflare-workers", "cloudflare-d1"] }];
    const flat = [{ name: "lonely", path: "/s/lonely/SKILL.md", target: "~/s/archived/lonely" }];
    const calls: Array<{ mode: string; args: any }> = [];
    const result = await confirmWithPreviewGroups(
      "auto-archive",
      { method: "name", query: "cloud", confirm: true },
      async (mode, args) => {
        calls.push({ mode, args });
        return args.confirm
          ? { success: true, mode, code: "archived", text: "Archived 2" }
          : { success: true, mode, code: "preview", text: "Preview", data: { groups, flat } };
      }
    );
    // The flat skills travel as paths, so a skill the preview never listed cannot be swept in.
    expect(calls).toEqual([
      { mode: "auto-archive", args: { method: "name", query: "cloud" } },
      {
        mode: "auto-archive",
        args: {
          method: "name",
          query: "cloud",
          confirm: true,
          groups,
          skills: ["/s/lonely/SKILL.md"],
        },
      },
    ]);
    expect(result.code).toBe("archived");
  });

  it("pins an empty flat list too, so no other skill is swept in", async () => {
    const groups = [{ name: "cloudflare", skills: ["a", "b"] }];
    const seen: any[] = [];
    await confirmWithPreviewGroups("auto-archive", { confirm: true }, async (mode, args) => {
      seen.push(args);
      return { success: true, mode, code: "preview", text: "ok", data: { groups, flat: [] } };
    });
    expect(seen[1]).toMatchObject({ confirm: true, groups, skills: [] });
  });

  it("reads --skills as a JSON list of path strings and refuses anything else", () => {
    const skills = ["/s/a/SKILL.md", "b"];
    expect(
      parseOperationArgs(["--skills", JSON.stringify(skills)], "archive-all").args.skills
    ).toEqual(skills);
    expect(() => parseOperationArgs(["--skills", "not json"], "archive-all")).toThrow("--skills");
    expect(() => parseOperationArgs(["--skills", '[{"name":"a"}]'], "archive-all")).toThrow(
      "--skills"
    );
  });

  it("from the terminal: lock, auto-archive preview, then --yes groups and skips the lock", async () => {
    const skillsDir = join(project, "skills");
    const file = (name: string) => join(skillsDir, name, "SKILL.md");
    for (const name of ["cloudflare-workers", "cloudflare-d1", "cloudflare-r2"]) {
      mkdirSync(join(skillsDir, name), { recursive: true });
      writeFileSync(file(name), `---\nname: ${name}\ndescription: ${name}\n---\nBody\n`);
    }

    expect((await command(["lock", "cloudflare-d1"])).code).toBe(0);

    const preview = await command(["auto-archive", "--by", "name"]);
    expect(preview.code).toBe(0);
    expect(preview.text).toContain("cloudflare-workers");
    expect(preview.text).toContain("cloudflare-r2");
    expect(existsSync(file("cloudflare-workers"))).toBe(true);

    const done = await command(["auto-archive", "--by", "name", "--yes", "--json"]);
    expect(done.code).toBe(0);
    const grouped = join(skillsDir, "archived", "cloudflare");
    expect(existsSync(join(grouped, "cloudflare-workers", "SKILL.md.archived"))).toBe(true);
    expect(existsSync(join(grouped, "cloudflare-r2", "SKILL.md.archived"))).toBe(true);
    // The locked skill stays where it was.
    expect(existsSync(file("cloudflare-d1"))).toBe(true);
  });

  it("auto-archive --yes --skills without --groups keeps the explicit skills, not the preview's flat rows", async () => {
    const groups = [{ name: "cloudflare", skills: ["a", "b"] }];
    const flat = [
      { name: "x", path: "/s/x/SKILL.md", target: "t" },
      { name: "y", path: "/s/y/SKILL.md", target: "t" },
    ];
    const seen: any[] = [];
    const run = async (mode: string, args: any) => {
      seen.push(args);
      return { success: true, mode, code: "preview", text: "ok", data: { groups, flat } };
    };
    await confirmWithPreviewGroups(
      "auto-archive",
      { confirm: true, skills: ["/s/x/SKILL.md"] },
      run
    );
    expect(seen[1]).toMatchObject({ confirm: true, groups, skills: ["/s/x/SKILL.md"] });
    seen.length = 0;
    await confirmWithPreviewGroups("auto-archive", { confirm: true, skills: [] }, run);
    expect(seen[1]).toMatchObject({ confirm: true, groups, skills: [] });
  });

  it("from the terminal: auto-archive --yes --skills moves only the named flat skills", async () => {
    const skillsDir = join(project, "skills");
    const file = (name: string) => join(skillsDir, name, "SKILL.md");
    for (const name of ["alpha-one", "beta-two", "gamma-three"]) {
      mkdirSync(join(skillsDir, name), { recursive: true });
      writeFileSync(file(name), `---\nname: ${name}\ndescription: ${name}\n---\nBody\n`);
    }
    const done = await command([
      "auto-archive",
      "--by",
      "name",
      "--yes",
      "--skills",
      JSON.stringify([file("alpha-one")]),
    ]);
    expect(done.code).toBe(0);
    expect(existsSync(file("alpha-one"))).toBe(false);
    expect(existsSync(file("beta-two"))).toBe(true);
    expect(existsSync(file("gamma-three"))).toBe(true);
  });

  it("auto-archive --yes stops at a failed preview and moves nothing", async () => {
    const calls: string[] = [];
    const result = await confirmWithPreviewGroups(
      "auto-archive",
      { confirm: true },
      async (mode, args) => {
        calls.push(args.confirm ? "confirm" : "preview");
        return { success: false, mode, code: "recording-off", text: "Skill learning is off" };
      }
    );
    expect(calls).toEqual(["preview"]);
    expect(result.code).toBe("recording-off");
  });

  it("runs one call for given groups, a preview, or any other mode", async () => {
    const groups = [{ name: "cloudflare", skills: ["a", "b"] }];
    const seen: Array<{ mode: string; args: any }> = [];
    const run = async (mode: string, args: any) => {
      seen.push({ mode, args });
      return { success: true, mode, code: "ok", text: "ok" };
    };
    await confirmWithPreviewGroups("auto-archive", { groups, confirm: true }, run);
    await confirmWithPreviewGroups("auto-archive", { method: "name" }, run);
    await confirmWithPreviewGroups("archive-all", { confirm: true }, run);
    expect(seen).toEqual([
      { mode: "auto-archive", args: { groups, confirm: true } },
      { mode: "auto-archive", args: { method: "name" } },
      { mode: "archive-all", args: { confirm: true } },
    ]);
  });
});
