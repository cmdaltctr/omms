import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import studyExtension, { parsePersonaMode, readConfig } from "./study-extension.js";

function withTempStudyDir(fn: (dir: string) => Promise<void> | void): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "exp30-study-ext-"));
  const prev = { ...process.env };
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => {
      for (const key of Object.keys(process.env)) {
        if (!(key in prev)) delete process.env[key];
      }
      Object.assign(process.env, prev);
      rmSync(dir, { recursive: true, force: true });
    });
}

function makeFakePi() {
  const handlers: Record<string, Array<(event: any, ctx: any) => Promise<any>>> = {};
  const pi = {
    on(event: string, handler: (e: any, c: any) => Promise<any>) {
      (handlers[event] ??= []).push(handler);
    },
    exec: async () => {
      throw new Error("exec should not be called in inject_only or off mode");
    },
  } as unknown as ExtensionAPI;
  return { pi, handlers };
}

function makeFakeCtx(sessionId = "sess-1"): ExtensionContext {
  return {
    cwd: tmpdir(),
    sessionManager: {
      getSessionId: () => sessionId,
      getBranch: () => [{ type: "message", message: { role: "user", content: "Please always add tests." } }],
    },
    modelRegistry: {
      find: () => {
        throw new Error("modelRegistry.find should not be called in inject_only or off mode");
      },
      complete: async () => {
        throw new Error("modelRegistry.complete should not be called in inject_only or off mode");
      },
    },
  } as unknown as ExtensionContext;
}

describe("Experiment 30 study-extension", () => {
  test("parsePersonaMode handles off, on, and inject_only", () => {
    expect(parsePersonaMode(undefined)).toBe("off");
    expect(parsePersonaMode("off")).toBe("off");
    expect(parsePersonaMode("on")).toBe("on");
    expect(parsePersonaMode("inject_only")).toBe("inject_only");
    expect(parsePersonaMode("unexpected")).toBe("off");
  });

  test("readConfig parses STUDY_PERSONA=inject_only", () => {
    const cfg = readConfig({
      STUDY_DIR: "/tmp/example",
      STUDY_PERSONA: "inject_only",
      STUDY_PERSONA_BUDGET: "400",
    });
    expect(cfg?.personaMode).toBe("inject_only");
    expect(cfg?.budget).toBe(400);
  });

  test("inject_only injects pre-seeded user-preferences.md and skips agent_settled learning", async () => {
    await withTempStudyDir(async (dir) => {
      const seeded = [
        "# User preferences",
        "",
        "## Confirmed",
        "",
        "- [p1] Add a regression test with a docstring explaining what bug it covers. (support: 2 sessions)",
        "- [p2] State the test command you ran, on a line that starts with 'Tested with:'. (support: 2 sessions)",
        "",
        "## Candidates",
        "",
        "## Retired",
        "",
      ].join("\n");
      writeFileSync(join(dir, "user-preferences.md"), seeded, "utf8");

      process.env.STUDY_DIR = dir;
      process.env.STUDY_PERSONA = "inject_only";
      process.env.STUDY_PERSONA_BUDGET = "400";

      const { pi, handlers } = makeFakePi();
      studyExtension(pi);
      const ctx = makeFakeCtx("sess-osys-1");

      const result = await handlers.before_agent_start[0]({ systemPrompt: "Base prompt." }, ctx);
      expect(result?.systemPrompt).toContain("<user-preferences>");
      expect(result?.systemPrompt).toContain("Add a regression test with a docstring");
      expect(result?.systemPrompt).toContain("Tested with:");

      // agent_settled must be a strict no-op in inject_only mode
      await handlers.agent_settled[0]({}, ctx);
      expect(existsSync(join(dir, "persona-usage.jsonl"))).toBe(false);
      expect(existsSync(join(dir, "persona-evidence.jsonl"))).toBe(false);
      expect(existsSync(join(dir, "persona-state.json"))).toBe(false);
      expect(readFileSync(join(dir, "user-preferences.md"), "utf8")).toBe(seeded);

      const log = JSON.parse(readFileSync(join(dir, "injections.jsonl"), "utf8").trim());
      expect(log.personaIds).toEqual(["p1", "p2"]);
      expect(log.personaEstTokens).toBeGreaterThan(0);
      expect(log.ommsChars).toBe(0);
      expect(log.userProfileChars).toBe(0);
    });
  });

  test("off mode logs both ommsChars and userProfileChars for Arm U auditing", async () => {
    await withTempStudyDir(async (dir) => {
      process.env.STUDY_DIR = dir;
      process.env.STUDY_PERSONA = "off";

      const { pi, handlers } = makeFakePi();
      studyExtension(pi);
      const ctx = makeFakeCtx("sess-u-1");

      const promptWithProfile =
        "Base.\n<omms-retrieval>\n<memory_context>\n<user_profile>\n- Prefers regression tests\n</user_profile>\n<project_knowledge>k</project_knowledge>\n</memory_context>\n</omms-retrieval>";
      const result = await handlers.before_agent_start[0]({ systemPrompt: promptWithProfile }, ctx);
      expect(result).toBeUndefined();

      await handlers.agent_settled[0]({}, ctx);
      expect(existsSync(join(dir, "persona-usage.jsonl"))).toBe(false);

      const log = JSON.parse(readFileSync(join(dir, "injections.jsonl"), "utf8").trim());
      expect(log.ommsChars).toBeGreaterThan(0);
      expect(log.userProfileChars).toBe("<user_profile>\n- Prefers regression tests\n</user_profile>".length);
      expect(log.personaIds).toEqual([]);
      expect(log.personaEstTokens).toBe(0);
    });
  });
});
