import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The Antigravity plugin is a manifest in `.antigravity-plugin/`, the root
 * `hooks.json`, the launcher the hooks run, and the two skills in `skills/`.
 * Antigravity reads components only from the plugin root, so the hooks file
 * cannot sit beside the manifest. Every hook runs the launcher, relative to the
 * plugin root, which is the hook's working folder.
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

  it("hooks run the plugin launcher once per event with the agreed timeouts", () => {
    const groups = readJson("hooks.json");
    expect(Object.keys(groups)).toEqual(["omms"]);
    const launch = "node ./bin/omms-launch.mjs --at-least-own-version antigravity-hook";
    expect(groups.omms).toEqual({
      SessionStart: [{ type: "command", command: `${launch} session-start`, timeout: 20 }],
      PreInvocation: [{ type: "command", command: `${launch} pre-invocation`, timeout: 10 }],
      Stop: [{ type: "command", command: `${launch} stop`, timeout: 60 }],
    });
  });

  it("the memory skill tells an Antigravity agent to run the command tool", () => {
    const skill = readFileSync(join(root, "skills/omms-memory/SKILL.md"), "utf8");
    const section = skill.split("## Using OMMS in Antigravity")[1]?.split("\n## ")[0] ?? "";
    expect(section).toContain("run_command");
    expect(section).toContain("om-memory-system memory");
    expect(section).toMatch(/no `memory` tool/i);
    expect(section).toMatch(/workspace folder/i);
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
