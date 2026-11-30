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

  it("rejects missing manifest fields or invalid hook definitions in fallback mode", () => {
    const folder = mkdtempSync(join(tmpdir(), "omms-agy-validate-"));
    try {
      mkdirSync(join(folder, ".antigravity-plugin"), { recursive: true });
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
});
