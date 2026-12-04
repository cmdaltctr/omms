import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The Antigravity plugin is a manifest in `.antigravity-plugin/`, the root
 * `hooks.json`, the root `mcp_config.json`, the launcher they run, and the two
 * skills in `skills/`. Antigravity reads components only from the plugin root,
 * so the hooks and MCP configs sit at the root beside `skills/`. Every hook
 * and MCP entry runs the launcher, relative to the plugin root.
 */

const root = join(import.meta.dir, "..");
const readJson = (path: string): any => JSON.parse(readFileSync(join(root, path), "utf8"));

describe("Antigravity plugin assets", () => {
  it("manifest names the plugin, matches the package version, and has no MCP servers", () => {
    const manifest = readJson(".antigravity-plugin/plugin.json");
    const pkg = readJson("package.json");

    expect(manifest.name).toBe("omms");
    expect(manifest.version).toBe(pkg.version);
    expect(manifest.license).toBe(pkg.license);
    expect(manifest.repository).toBe("https://github.com/cmdaltctr/omms");
    expect(typeof manifest.displayName).toBe("string");
    expect(typeof manifest.description).toBe("string");
    // Antigravity finds skills in the default skills/ folder.
    expect(manifest).not.toHaveProperty("skills");
    expect(manifest).not.toHaveProperty("mcpServers");
  });

  it("mcp_config.json defines the tools stdio MCP server through the plugin launcher", () => {
    const mcpConfig = readJson("mcp_config.json");
    expect(mcpConfig).toEqual({
      mcpServers: {
        tools: {
          command: "node",
          args: ["${PLUGIN_ROOT}/bin/omms-launch.mjs", "--at-least-own-version", "antigravity-mcp"],
        },
      },
    });
  });

  it("hooks run the plugin launcher once per event with the agreed timeouts", () => {
    const groups = readJson("hooks.json");
    expect(Object.keys(groups)).toEqual(["omms"]);
    const launch = "node ./bin/omms-launch.mjs --at-least-own-version antigravity-hook";
    expect(groups.omms).toEqual({
      SessionStart: [{ type: "command", command: `${launch} session-start`, timeout: 20 }],
      PreInvocation: [{ type: "command", command: `${launch} pre-invocation`, timeout: 10 }],
      PreToolUse: [
        {
          matcher: "invoke_subagent",
          hooks: [{ type: "command", command: `${launch} pre-tool-use`, timeout: 10 }],
        },
      ],
      Stop: [{ type: "command", command: `${launch} stop`, timeout: 60 }],
    });
  });

  it("the memory skill names the memory tool for Antigravity and keeps command fallback", () => {
    const skill = readFileSync(join(root, "skills/omms-memory/SKILL.md"), "utf8");
    const howTo = skill.match(/## How to call OMMS\n([\s\S]*?)(?=\n## |$)/)?.[1] ?? "";
    expect(howTo).toMatch(/Pi,\s+OpenCode,?\s+and\s+Antigravity\s+call\s+it\s+`memory`/);
    expect(howTo).toContain("`mcp__omms__memory`");
    expect(howTo).toContain("om-memory-system memory");
  });

  it("the memory skill has a Using OMMS in Antigravity section covering MCP tools, fallback, recall, and notices", () => {
    const skill = readFileSync(join(root, "skills/omms-memory/SKILL.md"), "utf8");
    expect(skill.match(/^## Using OMMS in Antigravity$/gm)).toHaveLength(1);
    const section = skill.match(/## Using OMMS in Antigravity\n([\s\S]*?)(?=\n## |$)/)?.[1] ?? "";

    expect(section).toContain("`memory`");
    expect(section).toContain("`directory`");
    for (const mode of ["import", "export", "migrate", "list-shards"]) {
      expect(section).toContain(`\`${mode}\``);
    }
    expect(section).toContain("run_command");
    expect(section).toContain("om-memory-system memory");
    expect(section).toMatch(/no `memory` tool/i);
    expect(section).toMatch(/workspace folder/i);
    expect(section).toMatch(/inline.*recall/i);
    expect(section).toContain("`forget`");
    expect(section).toMatch(/\bID\b|\bid\b/);
    expect(section).toMatch(/capture runs/i);
    expect(section).toMatch(/external API/i);
  });

  it("the remember skill names Antigravity under Save with memorise and keeps invocation names", () => {
    const skill = readFileSync(join(root, "skills/omms-remember/SKILL.md"), "utf8");
    const saveSection = skill.match(/## Save with memorise\n([\s\S]*?)(?=\n## |$)/)?.[1] ?? "";
    expect(saveSection).toContain("Pi");
    expect(saveSection).toContain("OpenCode");
    expect(saveSection).toContain("Antigravity");
    expect(saveSection).toContain("`memory`");
    expect(saveSection).toContain("`mcp__omms__memory`");
    expect(skill).toContain("om-memory-system memory memorise");
    expect(skill).toMatch(/only when no `memory` tool is listed/i);

    const invocations = skill.match(/## Invocation names\n([\s\S]*?)(?=\n## |$)/)?.[1] ?? "";
    expect(invocations).toContain("/omms:omms-remember");
    expect(invocations).toContain("/skill:omms-remember");
    expect(invocations).toContain("/omms-remember");
  });

  it("release-please sets the manifest version", () => {
    const config = readJson("release-please-config.json");
    expect(config.packages["."]["extra-files"]).toContainEqual({
      type: "json",
      path: ".antigravity-plugin/plugin.json",
      jsonpath: "$.version",
    });
  });
});
