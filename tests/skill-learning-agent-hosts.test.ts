import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

mock.module("../src/services/logger.js", () => ({ log: () => {} }));

/**
 * The agent path through each host's `skills` tool, over the real operations:
 * `evidence`, then `propose`. The external API is not set up, so a model call
 * would fail; neither mode makes one.
 */

const OLD = "---\nname: s-web-search\ndescription: Search the web\n---\nOld body\n";
const NEW = "---\nname: s-web-search\ndescription: Search the web\n---\nNew body\n";

let baseDir: string;
let skillPath: string;

beforeEach(async () => {
  baseDir = mkdtempSync(join(tmpdir(), "skill-agent-hosts-"));
  const skillsDir = join(baseDir, "skills");
  mkdirSync(join(skillsDir, "s-web-search"), { recursive: true });
  skillPath = join(skillsDir, "s-web-search", "SKILL.md");
  writeFileSync(skillPath, OLD);
  const { CONFIG } = await import("../src/config.js");
  Object.assign(CONFIG, {
    storagePath: baseDir,
    skillLearning: true,
    skillFolders: [skillsDir],
    memoryApiUrl: undefined,
    memoryApiKey: undefined,
    memoryModel: undefined,
  });
  const { SkillStore, skillsDbPath } = await import("../src/services/storage/skills/store.js");
  const store = new SkillStore(skillsDbPath(baseDir));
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
  const { clearSkillIndexCache } = await import("../src/services/skill-learning/skill-index.js");
  clearSkillIndexCache();
});

afterEach(async () => {
  await cleanupTursoTestDirectory(baseDir);
});

type Call = (args: Record<string, unknown>) => Promise<any>;

async function agentPath(call: Call) {
  const evidence = await call({ mode: "evidence", skill: "s-web-search" });
  expect(evidence).toMatchObject({ success: true, code: "ok" });
  expect(evidence.data.content).toBe(OLD);
  expect(evidence.data.turns[0].tools[0]).toEqual({
    name: "Bash",
    outcome: "error",
    error: "exit 7",
  });
  const proposed = await call({
    mode: "propose",
    skill: "s-web-search",
    content: NEW,
    summary: "Explain the curl failure",
    evidence: [evidence.data.turns[0].id],
  });
  expect(proposed).toMatchObject({ success: true, code: "proposed" });
  expect(proposed.data.proposal).toMatchObject({ draftedBy: "agent", state: "pending" });
  expect(proposed.data.proposal.diff).toContain("+New body");
  expect(readFileSync(skillPath, "utf8")).toBe(OLD);
}

// `ideas` returns each idea's reason and evidence turns; draft needs both to send the turn text.
it("every host's skills tool takes the idea's reason and evidence turns", async () => {
  const want = ["description", "evidenceTurnIds", "name", "reason"];
  const { SKILLS_TOOL_INPUT_SCHEMA } = await import("../src/core/skills-tool.js");
  expect(Object.keys(SKILLS_TOOL_INPUT_SCHEMA.properties.idea.properties).sort()).toEqual(want);
  const { registerPiSkillsTool } = await import("../src/adapters/pi/skills-tool.js");
  const tools: any[] = [];
  registerPiSkillsTool(
    { registerTool: (def: any) => tools.push(def) } as any,
    await import("../src/config.js")
  );
  expect(Object.keys(tools[0].parameters.properties.idea.properties).sort()).toEqual(want);
  // OpenCode V2 registers the shared JSON schema as the skills tool input.
  const { registerOpencodeTools, createOpencodeTools } = await import("../src/v2/tools.js");
  const registered = new Map<string, any>();
  await registerOpencodeTools(
    {
      tool: {
        transform: async (edit: any) => edit({ add: (d: any) => registered.set(d.name, d) }),
      },
    } as any,
    createOpencodeTools({ directory: baseDir }, "English")
  );
  expect(Object.keys(registered.get("skills").input.properties.idea.properties).sort()).toEqual(
    want
  );
});

describe("the agent fixes a skill through the host tool", () => {
  it("Pi", async () => {
    const { registerPiSkillsTool } = await import("../src/adapters/pi/skills-tool.js");
    const tools: any[] = [];
    registerPiSkillsTool(
      { registerTool: (def: any) => tools.push(def) } as any,
      await import("../src/config.js")
    );
    const skills = tools[0];
    expect(Object.keys(skills.parameters.properties)).toEqual(
      expect.arrayContaining(["content", "summary", "evidence", "limit"])
    );
    await agentPath(async (args) => {
      const out = await skills.execute("call-1", args, undefined, undefined, { cwd: baseDir });
      return JSON.parse(out.content[0].text);
    });
  });

  it("OpenCode", async () => {
    const { SKILLS_TOOL_INPUT_SCHEMA } = await import("../src/core/skills-tool.js");
    const { createOpencodeTools } = await import("../src/v2/tools.js");
    const skills = createOpencodeTools({ directory: baseDir }, "English").skills;
    expect(Object.keys(SKILLS_TOOL_INPUT_SCHEMA.properties)).toEqual(
      expect.arrayContaining(["content", "summary", "evidence", "limit", "confirm"])
    );
    await agentPath(async (args) => JSON.parse(await skills.execute(args, {})));
  });
});

describe("the agent previews delete and archives through the host tool", () => {
  async function archiveAndDeleteCheck(call: Call) {
    const preview = await call({ mode: "delete", skill: "s-web-search" });
    expect(preview).toMatchObject({ success: true, code: "preview" });
    expect(existsSync(skillPath)).toBe(true);

    const archived = await call({ mode: "archive", skill: "s-web-search", confirm: true });
    expect(archived).toMatchObject({ success: true, code: "archived" });
    expect(existsSync(skillPath)).toBe(false);
    expect(
      existsSync(join(baseDir, "skills", "archived", "s-web-search", "SKILL.md.archived"))
    ).toBe(true);
  }

  it("Pi", async () => {
    const { registerPiSkillsTool } = await import("../src/adapters/pi/skills-tool.js");
    const tools: any[] = [];
    registerPiSkillsTool(
      { registerTool: (def: any) => tools.push(def) } as any,
      await import("../src/config.js")
    );
    const skills = tools[0];
    expect(Object.keys(skills.parameters.properties)).toContain("confirm");
    await archiveAndDeleteCheck(async (args) => {
      const out = await skills.execute("call-2", args, undefined, undefined, { cwd: baseDir });
      return JSON.parse(out.content[0].text);
    });
  });

  it("OpenCode V2", async () => {
    const { createOpencodeTools } = await import("../src/v2/tools.js");
    const skills = createOpencodeTools({ directory: baseDir }, "English").skills;
    await archiveAndDeleteCheck(async (args) => JSON.parse(await skills.execute(args, {})));
  });

  it("Claude Code (CLI bridge)", async () => {
    const { homedir } = await import("node:os");
    const { rmSync } = await import("node:fs");
    const cfgFile = join(homedir(), ".config", "omms", "omms.jsonc");
    mkdirSync(join(homedir(), ".config", "omms"), { recursive: true });
    writeFileSync(
      cfgFile,
      JSON.stringify({
        skillLearning: true,
        storagePath: baseDir,
        skillFolders: [join(baseDir, "skills")],
      })
    );
    try {
      const { runSkillsCommand } = await import("../src/cli/skills-command.js");
      await archiveAndDeleteCheck(async (args) => {
        const argv = [String(args.mode)];
        if (args.skill) argv.push("--skill", String(args.skill));
        if (args.confirm === true) argv.push("--yes");
        else if (typeof args.confirm === "string") argv.push("--confirm", args.confirm);
        argv.push("--json", "--directory", baseDir);
        const lines: string[] = [];
        await runSkillsCommand(
          argv,
          (l) => lines.push(l),
          () => {}
        );
        return JSON.parse(lines.join("\n"));
      });
    } finally {
      rmSync(cfgFile, { force: true });
    }
  });

  it("every host exposes workflows and promote-workflow modes with identical schema keys", async () => {
    const { SKILLS_TOOL_MODES, SKILLS_TOOL_INPUT_SCHEMA } =
      await import("../src/core/skills-tool.js");
    expect(SKILLS_TOOL_MODES).toContain("workflows");
    expect(SKILLS_TOOL_MODES).toContain("promote-workflow");
    for (const key of ["workflow", "name", "maxRetries", "useModel", "dryRun"]) {
      expect(Object.keys(SKILLS_TOOL_INPUT_SCHEMA.properties)).toContain(key);
    }

    const { registerPiSkillsTool } = await import("../src/adapters/pi/skills-tool.js");
    const tools: any[] = [];
    registerPiSkillsTool(
      { registerTool: (def: any) => tools.push(def) } as any,
      await import("../src/config.js")
    );
    for (const key of ["workflow", "name", "maxRetries", "useModel", "dryRun"]) {
      expect(Object.keys(tools[0].parameters.properties)).toContain(key);
    }

    const { createOpencodeTools } = await import("../src/v2/tools.js");
    const skills = createOpencodeTools({ directory: baseDir }, "English").skills;
    const listed = JSON.parse(await skills.execute({ mode: "workflows" }, {}));
    expect(listed).toMatchObject({ success: true, code: "ok" });
    expect(listed.data.workflows).toEqual([]);
  });
});

describe("every host's skills tool has restore-all", () => {
  it("lists the mode and tells the agent to preview first", async () => {
    const { SKILLS_TOOL_MODES, SKILLS_TOOL_DESCRIPTION } =
      await import("../src/core/skills-tool.js");
    const claude = await import("../hooks/omms-skills-tool.jsx");
    const agy = await import("../src/adapters/antigravity/mcp-skills-tool.js");
    expect(SKILLS_TOOL_MODES).toContain("restore-all");
    expect(claude.INPUT_SCHEMA.properties.mode.enum).toContain("restore-all");
    expect(agy.SKILLS_TOOL_DEFINITION.inputSchema.properties.mode.enum).toContain("restore-all");
    for (const description of [
      SKILLS_TOOL_DESCRIPTION,
      claude.DESCRIPTION,
      agy.SKILLS_TOOL_DEFINITION.description,
    ]) {
      expect(description).toContain('"restore-all" (confirm)');
    }
    expect(agy.buildSkillsCliInvocation({ mode: "restore-all" }).args).toEqual([
      "skills",
      "restore-all",
      "--json",
    ]);
    expect(agy.buildSkillsCliInvocation({ mode: "restore-all", confirm: true }).args).toEqual([
      "skills",
      "restore-all",
      "--yes",
      "--json",
    ]);
  });
});

// Host parity: Pi, OpenCode V2 and Claude Code list the same modes and arguments.
describe("every host's skills tool has the bulk archive and lock modes", () => {
  const BULK_MODES = ["archive-all", "auto-archive", "lock", "unlock"];
  const BULK_ARGS = ["days", "groups", "method", "query", "skills"];

  it("Pi, OpenCode V2 and Claude Code list the same modes and arguments", async () => {
    const { SKILLS_TOOL_MODES, SKILLS_TOOL_INPUT_SCHEMA, SKILLS_TOOL_DESCRIPTION } =
      await import("../src/core/skills-tool.js");
    for (const mode of BULK_MODES) expect(SKILLS_TOOL_MODES).toContain(mode);
    const coreArgs = Object.keys(SKILLS_TOOL_INPUT_SCHEMA.properties).sort();
    expect(coreArgs).toEqual(expect.arrayContaining(BULK_ARGS));
    expect(SKILLS_TOOL_INPUT_SCHEMA.properties.method.enum).toEqual(["similarity", "name"]);

    const { registerPiSkillsTool } = await import("../src/adapters/pi/skills-tool.js");
    const tools: any[] = [];
    registerPiSkillsTool(
      { registerTool: (def: any) => tools.push(def) } as any,
      await import("../src/config.js")
    );
    const pi = tools[0];
    expect(pi.parameters.properties.mode.anyOf.map((m: any) => m.const)).toEqual([
      ...SKILLS_TOOL_MODES,
    ]);
    expect(Object.keys(pi.parameters.properties).sort()).toEqual(coreArgs);

    const { registerOpencodeTools, createOpencodeTools } = await import("../src/v2/tools.js");
    const registered = new Map<string, any>();
    await registerOpencodeTools(
      {
        tool: {
          transform: async (edit: any) => edit({ add: (d: any) => registered.set(d.name, d) }),
        },
      } as any,
      createOpencodeTools({ directory: baseDir }, "English")
    );
    const opencode = registered.get("skills").input;
    expect(opencode.properties.mode.enum).toEqual([...SKILLS_TOOL_MODES]);
    expect(Object.keys(opencode.properties).sort()).toEqual(coreArgs);

    const claude = await import("../hooks/omms-skills-tool.jsx");
    expect(claude.INPUT_SCHEMA.properties.mode.enum).toEqual([...SKILLS_TOOL_MODES]);
    expect(Object.keys(claude.INPUT_SCHEMA.properties).sort()).toEqual(coreArgs);
    expect(claude.INPUT_SCHEMA.properties.method.enum).toEqual(["similarity", "name"]);

    // The rule the agent reads: preview first, move only with confirm: true.
    for (const description of [SKILLS_TOOL_DESCRIPTION, claude.DESCRIPTION]) {
      for (const mode of BULK_MODES) expect(description).toContain(`"${mode}"`);
      expect(description).toContain("moves only with confirm: true");
      // The schemas take string skills, so the agent sends paths, not the preview's row objects.
      expect(description).toContain("each group's name and its skills' paths as strings");
      // The paths of the skills shown without a group pin the confirmation to the preview.
      expect(description).toContain("in skills, the paths of the skills shown without a group");
      // A removed group's skills go in skills too, or the explicit list leaves them in place.
      expect(description).toContain("the paths of the skills in any group the user removed");
    }
  });
});
