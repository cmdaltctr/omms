import { describe, expect, it } from "bun:test";
// @ts-expect-error The check is a plain ES module script without types.
import { pluginProblems } from "../scripts/validate-antigravity-plugin.mjs";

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
});
