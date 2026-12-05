import { afterEach, describe, expect, it } from "bun:test";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runCli } from "../src/cli/index.js";
import { parseMemoryCommandArgs } from "../src/cli/memory-command.js";
import { parseOperationArgs } from "../src/cli/skills-command.js";
import {
  MEMORY_MODES,
  MEMORY_TOOL_DEFINITION,
  buildMemoryCliInvocation,
} from "../src/adapters/antigravity/mcp-memory-tool.js";
import {
  SKILLS_MODES,
  SKILLS_TOOL_DEFINITION,
  buildSkillsCliInvocation,
} from "../src/adapters/antigravity/mcp-skills-tool.js";
import { MCP_TOOL_DEFINITIONS, formatToolOutcome } from "../src/adapters/antigravity/mcp-tools.js";
import { removeScratchDir } from "../scripts/remove-scratch-dir.mjs";
import {
  defaultRunCliProcess,
  runAntigravityMcpCommand,
} from "../src/adapters/antigravity/mcp-server.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) removeScratchDir(dir);
});

interface SpawnCall {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdin?: string;
  timeoutMs: number;
}

function createMcpHarness(options?: {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  cliScript?: string;
  rootsWaitMs?: number;
  packageVersion?: string;
  handler?: (
    call: SpawnCall
  ) => Promise<{ exitCode: number | null; stdout: string; stderr: string }>;
}) {
  const stdin = new PassThrough();
  const lines: Record<string, unknown>[] = [];
  let buffer = "";
  const spawns: SpawnCall[] = [];
  const waiters: Array<() => void> = [];

  const done = runAntigravityMcpCommand({
    stdin,
    writeStdout: (text: string) => {
      buffer += text;
      let idx = buffer.indexOf("\n");
      while (idx !== -1) {
        const raw = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (raw) {
          lines.push(JSON.parse(raw) as Record<string, unknown>);
          for (const notify of waiters.splice(0)) notify();
        }
        idx = buffer.indexOf("\n");
      }
    },
    cwd: () => options?.cwd ?? "/workspace/default",
    env: options?.env ?? {},
    cliScript: options?.cliScript ?? "/fake/dist/cli/index.js",
    rootsWaitMs: options?.rootsWaitMs ?? 200,
    packageVersion: options?.packageVersion ?? "9.9.9",
    runCliProcess: async (call) => {
      spawns.push(call);
      if (options?.handler) return options.handler(call);
      return { exitCode: 0, stdout: '{"success":true}\n', stderr: "" };
    },
  });

  function send(msg: unknown): void {
    stdin.write(`${JSON.stringify(msg)}\n`);
  }

  function sendRaw(raw: string | Uint8Array): void {
    stdin.write(raw);
  }

  async function waitForCount(count: number): Promise<void> {
    const deadline = Date.now() + 2_000;
    while (lines.length < count) {
      if (Date.now() > deadline) {
        throw new Error(`Timed out waiting for ${count} JSON-RPC lines (got ${lines.length})`);
      }
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
        setTimeout(resolve, 10);
      });
    }
  }

  async function close(): Promise<number> {
    stdin.end();
    return done;
  }

  return { lines, spawns, send, sendRaw, waitForCount, close };
}

describe("MCP tool definitions", () => {
  it("exposes memory and skills schemas with directory option and run_command wording", () => {
    expect(MEMORY_MODES).toEqual([
      "search",
      "add",
      "memorise",
      "memorize",
      "recall",
      "list",
      "profile",
      "forget",
      "space",
      "help",
    ]);
    expect(SKILLS_MODES).toEqual([
      "list",
      "ideas",
      "draft",
      "evidence",
      "propose",
      "proposals",
      "show",
      "apply",
      "reject",
      "undo",
      "archived",
      "archive",
      "archive-all",
      "auto-archive",
      "lock",
      "unlock",
      "restore",
      "restore-all",
      "delete",
      "workflows",
      "promote-workflow",
      "help",
    ]);
    expect(MCP_TOOL_DEFINITIONS).toEqual([MEMORY_TOOL_DEFINITION, SKILLS_TOOL_DEFINITION]);
    expect(MEMORY_TOOL_DEFINITION.name).toBe("memory");
    expect(MEMORY_TOOL_DEFINITION.description).toContain("run_command");
    expect(MEMORY_TOOL_DEFINITION.description).not.toContain("Bash");
    expect(MEMORY_TOOL_DEFINITION.inputSchema.properties.directory).toEqual({
      type: "string",
      description: "Project workspace directory. Defaults to the active workspace root.",
    });
    expect(SKILLS_TOOL_DEFINITION.name).toBe("skills");
    expect(SKILLS_TOOL_DEFINITION.description).toContain("run_command");
    expect(SKILLS_TOOL_DEFINITION.description).not.toContain("Bash");
    expect(SKILLS_TOOL_DEFINITION.inputSchema.properties.directory).toEqual({
      type: "string",
      description: "Project workspace directory. Defaults to the active workspace root.",
    });
  });
});

describe("buildMemoryCliInvocation", () => {
  it("defaults to search and builds search, recall, add, memorise, forget, list, profile, and help args", () => {
    expect(
      buildMemoryCliInvocation({ query: "auth flow", limit: 5, scope: "all-projects" })
    ).toEqual({
      args: ["memory", "search", "--query", "auth flow", "--limit", "5", "--scope", "all-projects"],
      timeoutMs: 60_000,
    });
    expect(buildMemoryCliInvocation({ mode: "recall", tags: "plan,auth", limit: 3 })).toEqual({
      args: ["memory", "recall", "--tags", "plan,auth", "--limit", "3"],
      timeoutMs: 60_000,
    });
    expect(
      buildMemoryCliInvocation({ mode: "add", content: "Use WAL", type: "decision", tags: "db" })
    ).toEqual({
      args: ["memory", "add", "--content", "Use WAL", "--type", "decision", "--tags", "db"],
      timeoutMs: 60_000,
    });
    expect(
      buildMemoryCliInvocation(
        {
          mode: "memorise",
          topic: "mcp",
          done: "tools",
          doing: "server",
          next: "tests",
          tags: "ag",
        },
        "conv-9"
      )
    ).toEqual({
      args: [
        "memory",
        "memorise",
        "--topic",
        "mcp",
        "--done",
        "tools",
        "--doing",
        "server",
        "--next",
        "tests",
        "--tags",
        "ag",
        "--session-id",
        "conv-9",
      ],
      timeoutMs: 60_000,
    });
    expect(buildMemoryCliInvocation({ mode: "forget", id: "mem_1" })).toEqual({
      args: ["memory", "forget", "--id", "mem_1"],
      timeoutMs: 60_000,
    });
    expect(
      buildMemoryCliInvocation({ mode: "profile", content: "Prefer concise replies" })
    ).toEqual({
      args: ["memory", "profile", "--content", "Prefer concise replies"],
      timeoutMs: 60_000,
    });
    expect(buildMemoryCliInvocation({ mode: "list", limit: 0, scope: "invalid" })).toEqual({
      args: ["memory", "list"],
      timeoutMs: 60_000,
    });
    expect(buildMemoryCliInvocation({ mode: "help" })).toEqual({
      args: ["memory", "help"],
      timeoutMs: 60_000,
    });
  });

  it("rewrites space transfer flags to the top-level space command", () => {
    expect(buildMemoryCliInvocation({ mode: "space", action: "status", name: "work" })).toEqual({
      args: ["memory", "space", "--action", "status", "--name", "work"],
      timeoutMs: 60_000,
    });
    expect(
      buildMemoryCliInvocation({
        mode: "space",
        action: "copy",
        name: "work",
        to: "archive",
        since: "2026-01-01",
        until: "2026-02-01",
        project: "omms",
      })
    ).toEqual({
      args: [
        "space",
        "copy",
        "work",
        "--to",
        "archive",
        "--since",
        "2026-01-01",
        "--until",
        "2026-02-01",
        "--project",
        "omms",
      ],
      timeoutMs: 60_000,
    });
    expect(buildMemoryCliInvocation({ mode: "space", in: "main", name: "shared" })).toEqual({
      args: ["space", "list", "shared", "--in", "main"],
      timeoutMs: 60_000,
    });
  });

  it("refuses forbidden or unknown modes and missing required fields", () => {
    for (const bad of ["import", "export", "migrate", "list-shards", "bogus"]) {
      expect(buildMemoryCliInvocation({ mode: bad })).toEqual({
        error: `Unknown mode "${bad}". Use one of: ${MEMORY_MODES.join(", ")}.`,
      });
    }
    expect(buildMemoryCliInvocation({ mode: "search" })).toEqual({
      error: "search needs a query.",
    });
    expect(buildMemoryCliInvocation({ mode: "recall" })).toEqual({
      error: "recall needs a query or tags.",
    });
    expect(buildMemoryCliInvocation({ mode: "add" })).toEqual({
      error: "add needs content.",
    });
    expect(buildMemoryCliInvocation({ mode: "forget" })).toEqual({
      error: "forget needs an id.",
    });
  });
});

describe("buildSkillsCliInvocation", () => {
  it("defaults to help and builds apply, propose, auto-archive, and promote-workflow args with expected timeouts", () => {
    expect(buildSkillsCliInvocation({})).toEqual({
      args: ["skills", "help", "--json"],
      timeoutMs: 60_000,
      stdin: undefined,
    });
    expect(buildSkillsCliInvocation({ mode: "apply", id: "prop_1" })).toEqual({
      args: ["skills", "apply", "--id", "prop_1", "--applied-by", "agent", "--json"],
      timeoutMs: 60_000,
      stdin: undefined,
    });
    expect(
      buildSkillsCliInvocation({
        mode: "propose",
        idea: {
          name: "triage",
          description: "Triage issues",
          reason: "Repeated",
          evidenceTurnIds: [1, 2],
        },
        folder: ".agents/skills",
        content: "---\nname: triage\n---\nBody\n",
        summary: "Initial draft",
        evidence: ["T10", 20],
      })
    ).toEqual({
      args: [
        "skills",
        "propose",
        "--idea-name",
        "triage",
        "--idea-description",
        "Triage issues",
        "--idea-reason",
        "Repeated",
        "--idea-evidence",
        "1,2",
        "--folder",
        ".agents/skills",
        "--summary",
        "Initial draft",
        "--evidence",
        "10,20",
        "--content-file",
        "-",
        "--json",
      ],
      timeoutMs: 60_000,
      stdin: "---\nname: triage\n---\nBody\n",
    });
    expect(buildSkillsCliInvocation({ mode: "ideas" }).timeoutMs).toBe(180_000);
    expect(buildSkillsCliInvocation({ mode: "draft", skill: "foo" }).timeoutMs).toBe(180_000);
    expect(
      buildSkillsCliInvocation({ mode: "promote-workflow", workflow: "wf1", useModel: false })
        .timeoutMs
    ).toBe(60_000);
    expect(
      buildSkillsCliInvocation({ mode: "promote-workflow", workflow: "wf1", useModel: true })
        .timeoutMs
    ).toBe(180_000);
    expect(buildSkillsCliInvocation({ mode: "auto-archive", method: "name" }).timeoutMs).toBe(
      60_000
    );
    expect(buildSkillsCliInvocation({ mode: "auto-archive", method: "similarity" }).timeoutMs).toBe(
      180_000
    );
  });

  it("refuses forbidden or unknown modes and invalid arguments", () => {
    for (const bad of ["record-past", "delete-turns", "bogus"]) {
      expect(buildSkillsCliInvocation({ mode: bad })).toEqual({
        error: `Unknown mode "${bad}". Use one of: ${SKILLS_MODES.join(", ")}.`,
      });
    }
    expect(buildSkillsCliInvocation({ mode: "propose", skill: "s" })).toEqual({
      error: "propose needs content.",
    });
    expect(buildSkillsCliInvocation({ mode: "propose", content: "body" })).toEqual({
      error: "propose needs a skill or an idea.",
    });
    expect(buildSkillsCliInvocation({ mode: "auto-archive", confirm: true })).toEqual({
      error: "auto-archive with confirm needs the groups from the preview.",
    });
    expect(buildSkillsCliInvocation({ mode: "evidence" })).toEqual({
      error: "evidence needs a skill.",
    });
    expect(buildSkillsCliInvocation({ mode: "apply" })).toEqual({
      error: "apply needs an id.",
    });
    expect(buildSkillsCliInvocation({ mode: "archive" })).toEqual({
      error: "archive needs a skill.",
    });
    expect(buildSkillsCliInvocation({ mode: "lock" })).toEqual({
      error: "lock needs a skill.",
    });
    expect(buildSkillsCliInvocation({ mode: "delete" })).toEqual({
      error: "delete needs a skill or an id.",
    });
    expect(buildSkillsCliInvocation({ mode: "promote-workflow" })).toEqual({
      error: "promote-workflow needs a workflow.",
    });
  });

  it("covers evidence, archive, auto-archive confirm, lock, delete, workflows, and promote-workflow flags", () => {
    expect(buildSkillsCliInvocation({ mode: "evidence", skill: "s1", limit: 5 }).args).toEqual([
      "skills",
      "evidence",
      "--skill",
      "s1",
      "--limit",
      "5",
      "--json",
    ]);
    expect(buildSkillsCliInvocation({ mode: "archive", skill: "s1", confirm: true }).args).toEqual([
      "skills",
      "archive",
      "--skill",
      "s1",
      "--yes",
      "--json",
    ]);
    expect(
      buildSkillsCliInvocation({
        mode: "auto-archive",
        method: "name",
        folder: ".agents/skills",
        query: "old",
        days: 14,
        groups: [{ name: "grp", skills: ["/a"] }],
        skills: ["/b"],
        confirm: true,
      }).args
    ).toEqual([
      "skills",
      "auto-archive",
      "--by",
      "name",
      "--folder",
      ".agents/skills",
      "--query",
      "old",
      "--days",
      "14",
      "--groups",
      '[{"name":"grp","skills":["/a"]}]',
      "--skills",
      '["/b"]',
      "--yes",
      "--json",
    ]);
    expect(buildSkillsCliInvocation({ mode: "delete", skill: "s1", confirm: "s1" }).args).toEqual([
      "skills",
      "delete",
      "--skill",
      "s1",
      "--confirm",
      "s1",
      "--json",
    ]);
    expect(
      buildSkillsCliInvocation({
        mode: "workflows",
        includeIneligible: true,
        minFrequency: 3,
      }).args
    ).toEqual(["skills", "workflows", "--include-ineligible", "--min-frequency", "3", "--json"]);
    expect(
      buildSkillsCliInvocation({
        mode: "promote-workflow",
        workflow: "wf1",
        folder: ".agents/skills",
        name: "my-loop",
        maxRetries: 4,
        useModel: true,
        includeUnvalidated: true,
        dryRun: true,
      }).args
    ).toEqual([
      "skills",
      "promote-workflow",
      "--workflow",
      "wf1",
      "--folder",
      ".agents/skills",
      "--name",
      "my-loop",
      "--max-retries",
      "4",
      "--use-model",
      "--include-unvalidated",
      "--dry-run",
      "--json",
    ]);
  });
});

describe("formatToolOutcome", () => {
  it("returns raw stdout on success and caps failure reasons at 500 chars", () => {
    expect(
      formatToolOutcome("memory", { exitCode: 0, stdout: ' {"success":true} \n', stderr: "" })
    ).toEqual({ text: '{"success":true}', isError: false });

    const longReason = "x".repeat(600);
    const memFail = formatToolOutcome("memory", {
      exitCode: 1,
      stdout: JSON.stringify({ success: false, error: longReason }),
      stderr: "ignored",
    });
    expect(memFail.isError).toBe(true);
    expect(memFail.text).toBe(`memory failed: ${"x".repeat(500)}`);

    const skillsFail = formatToolOutcome("skills", {
      exitCode: 0,
      stdout: JSON.stringify({ success: false, text: "Proposal not found", error: "other" }),
      stderr: "",
    });
    expect(skillsFail).toEqual({
      text: "skills failed: Proposal not found",
      isError: true,
    });

    expect(formatToolOutcome("memory", { exitCode: 2, stdout: "", stderr: "" })).toEqual({
      text: "memory failed: exit code 2",
      isError: true,
    });
    expect(formatToolOutcome("memory", { exitCode: 0, stdout: "   ", stderr: "" })).toEqual({
      text: "memory failed: exit code 0",
      isError: true,
    });
    expect(
      formatToolOutcome("skills", {
        exitCode: 1,
        stdout: JSON.stringify({ success: false, error: "bad args" }),
        stderr: "",
      })
    ).toEqual({ text: "skills failed: bad args", isError: true });
  });
});

describe("runAntigravityMcpCommand", () => {
  it("handles initialize, ping, tools/list, malformed JSON, and unknown methods", async () => {
    const h = createMcpHarness({ packageVersion: "7.8.9" });
    h.sendRaw("{not json\n");
    h.send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05" },
    });
    h.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    h.send({ jsonrpc: "2.0", id: 2, method: "ping" });
    h.send({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    h.send({ jsonrpc: "2.0", id: 4, method: "unknown/method" });
    h.send({ jsonrpc: "2.0", method: "notifications/unknown" });

    await h.waitForCount(5);
    expect(await h.close()).toBe(0);

    expect(h.lines[0]).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
    expect(h.lines[1]).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "omms-tools", version: "7.8.9" },
      },
    });
    expect(h.lines[2]).toEqual({ jsonrpc: "2.0", id: 2, result: {} });
    expect(h.lines[3]).toEqual({
      jsonrpc: "2.0",
      id: 3,
      result: { tools: MCP_TOOL_DEFINITIONS },
    });
    expect(h.lines[4]).toMatchObject({
      jsonrpc: "2.0",
      id: 4,
      error: { code: -32601 },
    });
  });

  it("resolves workspace via MCP roots/list, refreshes on list_changed, and lets explicit directory override", async () => {
    const h = createMcpHarness({ cwd: "/fallback/cwd" });
    h.send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { capabilities: { roots: { listChanged: true } } },
    });
    await h.waitForCount(1);
    expect((h.lines[0]!.result as { protocolVersion: string }).protocolVersion).toBe("2025-03-26");

    h.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    await h.waitForCount(2);
    const rootsReq = h.lines[1]!;
    expect(rootsReq.method).toBe("roots/list");
    expect(rootsReq.id).toBeDefined();

    const appDir = resolve("/workspace/app");
    const appTwoDir = resolve("/workspace/app-two");

    // Call tools/call while roots/list is in-flight, then respond to roots/list.
    h.send({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "memory", arguments: { mode: "search", query: "db" } },
    });
    h.send({
      jsonrpc: "2.0",
      id: rootsReq.id,
      result: { roots: [{ uri: pathToFileURL(appDir).href, name: "app" }] },
    });
    await h.waitForCount(3);
    expect(h.spawns[0]!.args).toEqual([
      "/fake/dist/cli/index.js",
      "memory",
      "search",
      "--query",
      "db",
      "--directory",
      appDir,
    ]);

    // Refresh via notifications/roots/list_changed.
    h.send({ jsonrpc: "2.0", method: "notifications/roots/list_changed" });
    await h.waitForCount(4);
    const rootsReq2 = h.lines[3]!;
    expect(rootsReq2.method).toBe("roots/list");
    h.send({
      jsonrpc: "2.0",
      id: rootsReq2.id,
      result: { roots: [{ uri: pathToFileURL(appTwoDir).href }] },
    });

    h.send({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "memory", arguments: { mode: "list" } },
    });
    await h.waitForCount(5);
    expect(h.spawns[1]!.args.slice(-2)).toEqual(["--directory", appTwoDir]);

    // Explicit directory overrides MCP root.
    h.send({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "skills", arguments: { mode: "list", directory: "/workspace/override" } },
    });
    await h.waitForCount(6);
    expect(h.spawns[2]!.args).toEqual([
      "/fake/dist/cli/index.js",
      "skills",
      "list",
      "--json",
      "--directory",
      "/workspace/override",
    ]);

    expect(await h.close()).toBe(0);
  });

  it("does not hang tools/call when client ignores roots/list and falls back to cwd", async () => {
    const h = createMcpHarness({ cwd: "/fallback/cwd", rootsWaitMs: 40 });
    h.send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { capabilities: { roots: {} } },
    });
    h.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    h.send({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "memory", arguments: { mode: "help" } },
    });
    await h.waitForCount(3);
    expect(await h.close()).toBe(0);
    expect(h.spawns[0]!.args.slice(-2)).toEqual(["--directory", "/fallback/cwd"]);
  });

  it("refuses forbidden modes without spawning, rejects unknown tools with -32602, and sets Antigravity env + sessionId", async () => {
    const h = createMcpHarness({ env: { PATH: "/usr/bin" } });
    h.send({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "bogus", arguments: {} },
    });
    h.send({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "memory", arguments: { mode: "import" } },
    });
    h.send({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "skills", arguments: { mode: "delete-turns" } },
    });
    h.send({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "memory", arguments: { mode: "memorise", content: "snap" } },
    });
    await h.waitForCount(4);
    expect(await h.close()).toBe(0);

    expect(h.lines[0]).toMatchObject({ jsonrpc: "2.0", id: 1, error: { code: -32602 } });
    expect(h.lines[1]).toEqual({
      jsonrpc: "2.0",
      id: 2,
      result: {
        content: [
          { type: "text", text: `Unknown mode "import". Use one of: ${MEMORY_MODES.join(", ")}.` },
        ],
        isError: true,
      },
    });
    expect(h.lines[2]).toEqual({
      jsonrpc: "2.0",
      id: 3,
      result: {
        content: [
          {
            type: "text",
            text: `Unknown mode "delete-turns". Use one of: ${SKILLS_MODES.join(", ")}.`,
          },
        ],
        isError: true,
      },
    });
    expect(h.spawns).toHaveLength(1);
    expect(h.spawns[0]!.env.ANTIGRAVITY_CONVERSATION_ID).toBe("antigravity-mcp");
    expect(h.spawns[0]!.args).not.toContain("--session-id");

    // When ANTIGRAVITY_CONVERSATION_ID is present, memorise forwards it as --session-id.
    const h2 = createMcpHarness({ env: { ANTIGRAVITY_CONVERSATION_ID: "ag-conv-42" } });
    h2.send({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "memory", arguments: { mode: "memorise", content: "snap" } },
    });
    await h2.waitForCount(1);
    expect(await h2.close()).toBe(0);
    expect(h2.spawns[0]!.env.ANTIGRAVITY_CONVERSATION_ID).toBe("ag-conv-42");
    expect(h2.spawns[0]!.args).toContain("--session-id");
    expect(h2.spawns[0]!.args).toContain("ag-conv-42");
  });

  it("spawns a real child process via default runCliProcess, pipes stdin, and surfaces non-zero exit", async () => {
    const dir = mkdtempSync(join(tmpdir(), "omms-mcp-child-"));
    tempDirs.push(dir);
    const script = join(dir, "fake-cli.mjs");
    writeFileSync(
      script,
      [
        'let input = "";',
        'process.stdin.setEncoding("utf8");',
        'process.stdin.on("data", (c) => { input += c; });',
        'process.stdin.on("end", () => {',
        "  const argv = process.argv.slice(2);",
        '  if (argv.includes("propose")) {',
        '    process.stdout.write(JSON.stringify({ success: true, stdin: input, envId: process.env.ANTIGRAVITY_CONVERSATION_ID, argv }) + "\\n");',
        "    return;",
        "  }",
        '  process.stderr.write("boom");',
        "  process.exit(3);",
        "});",
      ].join("\n")
    );

    const stdin = new PassThrough();
    const out: Record<string, unknown>[] = [];
    let buf = "";
    const done = runAntigravityMcpCommand({
      stdin,
      cliScript: script,
      cwd: () => dir,
      env: { PATH: process.env.PATH },
      writeStdout: (chunk) => {
        buf += chunk;
        let idx = buf.indexOf("\n");
        while (idx !== -1) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (line) out.push(JSON.parse(line) as Record<string, unknown>);
          idx = buf.indexOf("\n");
        }
      },
    });

    stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "skills",
          arguments: { mode: "propose", skill: "foo", content: "SKILL BODY" },
        },
      })}\n`
    );
    stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "memory", arguments: { mode: "help" } },
      })}\n`
    );
    stdin.end();
    expect(await done).toBe(0);

    expect(out).toHaveLength(2);
    const r1 = out.find((m) => m.id === 1)!.result as {
      content: Array<{ text: string }>;
      isError?: boolean;
    };
    expect(r1.isError).toBeUndefined();
    const payload = JSON.parse(r1.content[0]!.text) as {
      success: boolean;
      stdin: string;
      envId: string;
      argv: string[];
    };
    expect(payload.stdin).toBe("SKILL BODY");
    expect(payload.envId).toBe("antigravity-mcp");
    expect(payload.argv.slice(-2)).toEqual(["--directory", dir]);

    const r2 = out.find((m) => m.id === 2)!.result as {
      content: Array<{ text: string }>;
      isError?: boolean;
    };
    expect(r2.isError).toBe(true);
    expect(r2.content[0]!.text).toBe("memory failed: boom");
  });

  it("dispatches antigravity-mcp from CLI and documents it in --help", async () => {
    const logged: string[] = [];
    const origLog = console.log;
    console.log = (...args: unknown[]) => logged.push(args.join(" "));
    try {
      expect(await runCli(["--help"])).toBe(0);
    } finally {
      console.log = origLog;
    }
    expect(logged.join("\n")).toContain("antigravity-mcp");

    const cliEntry = fileURLToPath(new URL("../src/cli/index.ts", import.meta.url));
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>(
      (resolve, reject) => {
        const child = spawn(process.execPath, [cliEntry, "antigravity-mcp"], {
          env: process.env,
          stdio: ["pipe", "pipe", "pipe"],
        });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (c: Buffer | string) => (stdout += c.toString()));
        child.stderr.on("data", (c: Buffer | string) => (stderr += c.toString()));
        child.on("error", reject);
        child.on("close", (code) => resolve({ code, stdout, stderr }));
        child.stdin.write(
          `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })}\n`
        );
        child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" })}\n`);
        child.stdin.end();
      }
    );
    expect(result.code).toBe(0);
    const messages = result.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { id: number; result?: Record<string, unknown> });
    expect(messages).toHaveLength(2);
    expect(messages[0]!.id).toBe(1);
    expect(messages[0]!.result).toMatchObject({
      capabilities: { tools: {} },
      serverInfo: { name: "omms-tools" },
    });
    expect(messages[1]).toEqual({ jsonrpc: "2.0", id: 2, result: {} });
  });

  it("passes leading -- values with --flag=value so CLI parsers accept them", () => {
    const search = buildMemoryCliInvocation({ mode: "search", query: "--frozen-lockfile" });
    expect("error" in search).toBe(false);
    if (!("error" in search)) {
      const parsed = parseMemoryCommandArgs(search.args.slice(1));
      expect(parsed.args.query).toBe("--frozen-lockfile");
    }

    const add = buildMemoryCliInvocation({ mode: "add", content: "---\nsection" });
    expect("error" in add).toBe(false);
    if (!("error" in add)) {
      const parsed = parseMemoryCommandArgs(add.args.slice(1));
      expect(parsed.args.content).toBe("---\nsection");
    }

    const propose = buildSkillsCliInvocation({
      mode: "propose",
      skill: "demo",
      content: "body",
      summary: "--flag",
    });
    expect("error" in propose).toBe(false);
    if (!("error" in propose)) {
      expect(propose.args).toContain("--summary=--flag");
      const withoutContentFile = propose.args
        .slice(2)
        .filter(
          (arg, index, list) => arg !== "--content-file" && list[index - 1] !== "--content-file"
        );
      const parsed = parseOperationArgs(withoutContentFile, "propose");
      expect(parsed.args.summary).toBe("--flag");
    }

    const archiveAll = buildSkillsCliInvocation({ mode: "archive-all", query: "--flag" });
    expect("error" in archiveAll).toBe(false);
    if (!("error" in archiveAll)) {
      const parsed = parseOperationArgs(archiveAll.args.slice(2), "archive-all");
      expect(parsed.args.query).toBe("--flag");
    }
  });

  it("preserves exact leading indentation and trailing newlines for memorise content", () => {
    const exact = "    print(1)\n";
    const memorise = buildMemoryCliInvocation({ mode: "memorise", content: exact });
    expect("error" in memorise).toBe(false);
    if (!("error" in memorise)) {
      const parsed = parseMemoryCommandArgs(memorise.args.slice(1));
      expect(parsed.args.content).toBe(exact);
    }

    const dashed = "  --not-a-flag\n";
    const memorize = buildMemoryCliInvocation({ mode: "memorize", content: dashed });
    expect("error" in memorize).toBe(false);
    if (!("error" in memorize)) {
      const parsed = parseMemoryCommandArgs(memorize.args.slice(1));
      expect(parsed.args.content).toBe(dashed);
    }

    const blank = buildMemoryCliInvocation({ mode: "memorise", content: "   \n  " });
    expect("error" in blank).toBe(false);
    if (!("error" in blank)) {
      expect(blank.args).not.toContain("--content");
    }
  });

  it("decodes UTF-8 multi-byte characters split across stdin and child stdout chunks", async () => {
    const h = createMcpHarness();
    h.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    await h.waitForCount(1);

    const requestBytes = Buffer.from(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "memory", arguments: { mode: "memorise", content: "café" } },
      })}\n`,
      "utf8"
    );
    const splitAt = requestBytes.indexOf(0xc3) + 1;
    expect(splitAt).toBeGreaterThan(0);
    h.sendRaw(requestBytes.subarray(0, splitAt));
    h.sendRaw(requestBytes.subarray(splitAt));
    await h.waitForCount(2);
    expect(h.spawns[0]!.args).toContain("café");
    expect(h.spawns[0]!.args.join(" ")).not.toContain("\uFFFD");
    await h.close();

    const dir = mkdtempSync(join(tmpdir(), "omms-mcp-utf8-"));
    tempDirs.push(dir);
    const cliScript = join(dir, "fake-cli.mjs");
    writeFileSync(
      cliScript,
      [
        'process.stdout.write(Buffer.from(\'{"success":true,"text":"caf\'));',
        "process.stdout.write(Buffer.from([0xc3]));",
        "setTimeout(() => { process.stdout.write(Buffer.from([0xa9])); process.stdout.write(Buffer.from('\"}\\n')); }, 15);",
      ].join("\n")
    );

    const stdin = new PassThrough();
    const responses: Record<string, unknown>[] = [];
    let buf = "";
    const waiters: Array<() => void> = [];
    const done = runAntigravityMcpCommand({
      stdin,
      cliScript,
      cwd: () => dir,
      env: {},
      packageVersion: "9.9.9",
      writeStdout: (chunk) => {
        buf += chunk;
        let idx = buf.indexOf("\n");
        while (idx !== -1) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (line) {
            responses.push(JSON.parse(line) as Record<string, unknown>);
            for (const notify of waiters.splice(0)) notify();
          }
          idx = buf.indexOf("\n");
        }
      },
    });
    const waitResponses = async (count: number) => {
      const deadline = Date.now() + 2_000;
      while (responses.length < count) {
        if (Date.now() > deadline) throw new Error(`Timed out waiting for ${count} responses`);
        await new Promise<void>((r) => {
          waiters.push(r);
          setTimeout(r, 10);
        });
      }
    };
    stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })}\n`);
    await waitResponses(1);
    stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "memory", arguments: { mode: "search", query: "coffee" } },
      })}\n`
    );
    await waitResponses(2);
    const result = responses[1]!.result as { content: Array<{ text: string }> };
    expect(result.content[0]!.text).toContain("café");
    expect(result.content[0]!.text).not.toContain("\uFFFD");
    stdin.end();
    await done;
  });

  it("ignores stale roots/list responses that arrive after a newer request resolves", async () => {
    const appOld = resolve("/workspace/app-old");
    const appNew = resolve("/workspace/app-new");
    const h = createMcpHarness({ cwd: "/fallback/cwd" });
    h.send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { capabilities: { roots: { listChanged: true } } },
    });
    await h.waitForCount(1);

    h.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    await h.waitForCount(2);
    const rootsReq1 = h.lines[1]!;

    h.send({ jsonrpc: "2.0", method: "notifications/roots/list_changed" });
    await h.waitForCount(3);
    const rootsReq2 = h.lines[2]!;

    // Newer response arrives first, older response arrives last.
    h.send({
      jsonrpc: "2.0",
      id: rootsReq2.id,
      result: { roots: [{ uri: pathToFileURL(appNew).href }] },
    });
    h.send({
      jsonrpc: "2.0",
      id: rootsReq1.id,
      result: { roots: [{ uri: pathToFileURL(appOld).href }] },
    });

    h.send({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "memory", arguments: { mode: "list" } },
    });
    await h.waitForCount(4);
    expect(h.spawns[0]!.args.slice(-2)).toEqual(["--directory", appNew]);
    await h.close();
  });

  it("preserves explicit spawn error message instead of overwriting with empty stderr", async () => {
    const dir = mkdtempSync(join(tmpdir(), "omms-mcp-spawn-err-"));
    tempDirs.push(dir);
    const missingDir = join(dir, "missing-workspace");
    const stdin = new PassThrough();
    const responses: Record<string, unknown>[] = [];
    let buf = "";
    const waiters: Array<() => void> = [];
    const done = runAntigravityMcpCommand({
      stdin,
      cliScript: "/fake/dist/cli/index.js",
      cwd: () => dir,
      env: {},
      packageVersion: "9.9.9",
      writeStdout: (chunk) => {
        buf += chunk;
        let idx = buf.indexOf("\n");
        while (idx !== -1) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (line) {
            responses.push(JSON.parse(line) as Record<string, unknown>);
            for (const notify of waiters.splice(0)) notify();
          }
          idx = buf.indexOf("\n");
        }
      },
    });
    const waitResponses = async (count: number) => {
      const deadline = Date.now() + 2_000;
      while (responses.length < count) {
        if (Date.now() > deadline) throw new Error(`Timed out waiting for ${count} responses`);
        await new Promise<void>((r) => {
          waiters.push(r);
          setTimeout(r, 10);
        });
      }
    };
    stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })}\n`);
    await waitResponses(1);
    stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "memory",
          arguments: { mode: "search", query: "x", directory: missingDir },
        },
      })}\n`
    );
    await waitResponses(2);
    const result = responses[1]!.result as { isError?: boolean; content: Array<{ text: string }> };
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("ENOENT");
    expect(result.content[0]!.text).not.toContain("exit code null");
    stdin.end();
    await done;

    const timedOut = await defaultRunCliProcess({
      command: process.execPath,
      args: ["-e", "setTimeout(() => {}, 5000)"],
      cwd: tmpdir(),
      env: process.env,
      timeoutMs: 30,
    });
    expect(timedOut.exitCode).toBeNull();
    expect(timedOut.stderr).toBe("timed out after 30ms");
  });
});
