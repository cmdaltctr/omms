import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  pluginProblems,
  validateManifestFallback,
  // @ts-expect-error The check is a plain ES module script without types.
} from "../scripts/validate-antigravity-plugin.mjs";

const finding = (severity: string, file: string) => ({ severity, file, message: "m" });

function createValidPluginFixture(): string {
  const folder = mkdtempSync(join(tmpdir(), "omms-agy-validate-"));
  mkdirSync(join(folder, ".antigravity-plugin"), { recursive: true });
  writeFileSync(
    join(folder, ".antigravity-plugin", "plugin.json"),
    JSON.stringify({ name: "omms", version: "1.0.0", description: "Shared memory" })
  );
  writeFileSync(
    join(folder, "hooks.json"),
    JSON.stringify({
      omms: {
        SessionStart: [
          {
            type: "command",
            command: "node ./bin/omms-launch.mjs antigravity-hook session-start",
          },
        ],
        PreInvocation: [
          {
            type: "command",
            command: "node ./bin/omms-launch.mjs antigravity-hook pre-invocation",
          },
        ],
        PreToolUse: [
          {
            matcher: "invoke_subagent",
            hooks: [
              {
                type: "command",
                command: "node ./bin/omms-launch.mjs antigravity-hook pre-tool-use",
              },
            ],
          },
        ],
        Stop: [
          {
            type: "command",
            command: "node ./bin/omms-launch.mjs antigravity-hook stop",
          },
        ],
      },
    })
  );
  writeFileSync(
    join(folder, "mcp_config.json"),
    JSON.stringify({
      mcpServers: {
        tools: {
          command: "node",
          args: ["${PLUGIN_ROOT}/bin/omms-launch.mjs", "--at-least-own-version", "antigravity-mcp"],
        },
      },
    })
  );
  return folder;
}

describe("Antigravity plugin check", () => {
  it("accepts the two expected multi-tool warnings and notes", () => {
    const report = {
      findings: [
        finding("warning", "AGENTS.md"),
        finding("warning", "hooks/hooks.json"),
        finding("note", ".antigravity-plugin/plugin.json"),
      ],
    };
    expect(pluginProblems(report)).toEqual([]);
  });

  it("fails on any error, also for an expected file", () => {
    const report = { findings: [finding("error", "hooks.json"), finding("error", "AGENTS.md")] };
    expect(pluginProblems(report)).toHaveLength(2);
  });

  it("fails on a warning for any other file", () => {
    const report = { findings: [finding("warning", "skills/omms-memory/SKILL.md")] };
    expect(pluginProblems(report)).toEqual([report.findings[0]]);
  });

  it("treats a report with no findings as valid", () => {
    expect(pluginProblems({})).toEqual([]);
  });

  it("validates the real repository manifest structurally when agy is absent", () => {
    expect(validateManifestFallback(join(import.meta.dir, ".."))).toEqual([]);
  });

  it("accepts a complete valid plugin fixture in fallback mode", () => {
    const folder = createValidPluginFixture();
    try {
      expect(validateManifestFallback(folder)).toEqual([]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("rejects missing manifest fields or invalid hook definitions in fallback mode", () => {
    const folder = createValidPluginFixture();
    try {
      writeFileSync(
        join(folder, ".antigravity-plugin", "plugin.json"),
        JSON.stringify({ name: "omms", version: "1.0.0", description: "  " })
      );
      writeFileSync(
        join(folder, "hooks.json"),
        JSON.stringify({
          omms: {
            SessionStart: [{ type: "command", command: "echo nope" }],
            PreInvocation: [
              {
                type: "command",
                command: "node ./bin/omms-launch.mjs antigravity-hook pre-invocation",
              },
            ],
          },
        })
      );
      const problems = validateManifestFallback(folder);
      expect(
        problems.some((p: { file: string }) => p.file === ".antigravity-plugin/plugin.json")
      ).toBe(true);
      expect(problems.some((p: { file: string }) => p.file === "hooks.json")).toBe(true);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("rejects invalid PreToolUse definitions (missing, flat, empty matcher, bad handler)", () => {
    const cases: unknown[] = [
      undefined,
      [],
      [{ type: "command", command: "node ./bin/omms-launch.mjs antigravity-hook pre-tool-use" }],
      [
        {
          matcher: "   ",
          hooks: [{ type: "command", command: "node ./bin/omms-launch.mjs antigravity-hook" }],
        },
      ],
      [{ matcher: "invoke_subagent", hooks: [] }],
      [{ matcher: "invoke_subagent", hooks: [{ type: "command", command: "echo nope" }] }],
      [
        {
          matcher: "invoke_subagent",
          hooks: [{ type: "prompt", command: "antigravity-hook pre-tool-use" }],
        },
      ],
    ];

    for (const preToolUse of cases) {
      const folder = createValidPluginFixture();
      try {
        const hooks = JSON.parse(
          JSON.stringify({
            omms: {
              SessionStart: [{ type: "command", command: "node a antigravity-hook session-start" }],
              PreInvocation: [
                { type: "command", command: "node a antigravity-hook pre-invocation" },
              ],
              Stop: [{ type: "command", command: "node a antigravity-hook stop" }],
            },
          })
        );
        if (preToolUse !== undefined) {
          hooks.omms.PreToolUse = preToolUse;
        }
        writeFileSync(join(folder, "hooks.json"), JSON.stringify(hooks));
        const problems = validateManifestFallback(folder);
        expect(problems.some((p: { file: string }) => p.file === "hooks.json")).toBe(true);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    }
  });

  it("rejects missing or invalid mcp_config.json definitions", () => {
    const folderMissing = createValidPluginFixture();
    try {
      rmSync(join(folderMissing, "mcp_config.json"));
      const problems = validateManifestFallback(folderMissing);
      expect(problems.some((p: { file: string }) => p.file === "mcp_config.json")).toBe(true);
    } finally {
      rmSync(folderMissing, { recursive: true, force: true });
    }

    const badConfigs: unknown[] = [
      [],
      {},
      { mcpServers: [] },
      { mcpServers: {} },
      { mcpServers: { tools: "nope" } },
      { mcpServers: { tools: { command: "bun", args: ["antigravity-mcp"] } } },
      { mcpServers: { tools: { command: "node", args: "antigravity-mcp" } } },
      { mcpServers: { tools: { command: "node", args: ["other-command"] } } },
    ];

    for (const badConfig of badConfigs) {
      const folder = createValidPluginFixture();
      try {
        writeFileSync(join(folder, "mcp_config.json"), JSON.stringify(badConfig));
        const problems = validateManifestFallback(folder);
        expect(problems.some((p: { file: string }) => p.file === "mcp_config.json")).toBe(true);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    }
  });
});
