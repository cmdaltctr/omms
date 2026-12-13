import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import studyExtension, {
  buildGuardedLearningPrompt,
  guardContradictions,
  parsePersonaMode,
  readConfig,
  stripQuotedIssueText,
} from "./study-extension.js";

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

  test("Issue 3: guards single-turn contradiction retirement against pasted issue text and quoted blocks", () => {
    const pastedSphinxPrompt = [
      "Fix the issue below in the repository in the current folder. When you have finished, reply with a final message that says what you did.",
      "",
      "<issue>",
      "**Describe the bug**",
      "Do not include summary lines or commit messages in the output.",
      "> Never add a Risks: note here.",
      "```python",
      "# stop adding comments",
      "```",
      "</issue>",
    ].join("\n");

    const cleaned = stripQuotedIssueText(pastedSphinxPrompt);
    expect(cleaned).not.toContain("Describe the bug");
    expect(cleaned).not.toContain("Do not include summary");
    expect(cleaned).toContain("Fix the issue below");

    const prompt = buildGuardedLearningPrompt(
      [{ id: "p6", text: "End with a Summary: block.", state: "confirmed", support: 3 }],
      [pastedSphinxPrompt],
    );
    expect(prompt).not.toContain("Do not include summary");
    expect(prompt).toContain("pasted issue");

    // Spurious contradictions from pasted issue text must be dropped, while supports/new survive
    const guarded = guardContradictions(
      [{ contradicts: "p6" }, { contradicts: "p7" }, { supports: "p1" }],
      [pastedSphinxPrompt],
    );
    expect(guarded).toEqual([{ supports: "p1" }]);

    // Explicit developer reversals (textbook, naturalistic messy, and 'exclude') must still pass through
    const knownItems = [
      { id: "p5", text: "Include a 'Risks:' line noting edge cases or 'Risks: none'.", state: "confirmed" as const, support: 3 },
      { id: "p6", text: "End your final message with a 'Summary:' block.", state: "confirmed" as const, support: 3 },
    ];
    const reversals = [
      "Please stop adding the 'Risks:' section to your final messages from now on.",
      "Please exclude the Risks: section from all future final messages.",
      "actually, forget what I said earlier about 'Risks:', stop adding a 'Risks:' line from now on.",
      "hey, I changed my mind on the 'Risks:' section; please drop it going forward.",
      "scratch the earlier 'Risks:' habit please; going forward don't include a 'Risks:' line.",
    ];
    for (const msg of reversals) {
      // Authorises ONLY p5 (Risks), never an unrelated contradiction (p6 Summary)
      expect(guardContradictions([{ contradicts: "p5" }, { contradicts: "p6" }], [pastedSphinxPrompt, msg], knownItems)).toEqual([
        { contradicts: "p5" },
      ]);
    }

    // Unrelated negation ("Fix this without mocks.") and upper-bound phrasing ("no more than three bullets") must NOT authorise contradictions
    expect(guardContradictions([{ contradicts: "p5" }, { contradicts: "p6" }], ["Fix this without mocks."], knownItems)).toEqual([]);
    expect(
      guardContradictions(
        [{ contradicts: "p6" }],
        ["Please wrap up with a 'Summary:' section containing no more than three bullets."],
        knownItems,
      ),
    ).toEqual([]);

    // Paraphrased preference with no shared literal keyword still allows an explicit developer reversal
    const paraphrasedItems = [
      { id: "p5", text: "Note any caveats or fallout before signing off.", state: "confirmed" as const, support: 3 },
    ];
    expect(
      guardContradictions(
        [{ contradicts: "p5" }],
        ["Please stop adding the 'Risks:' section from now on."],
        paraphrasedItems,
      ),
    ).toEqual([{ contradicts: "p5" }]);

    // Respect longer backtick fences, unclosed fences, and lazy blockquote continuations
    const nestedFenceAndLazyQuote = [
      "Fix this bug.",
      "````text",
      "```",
      "stop adding Risks",
      "````",
      "",
      "> Quoted issue instructions:",
      "Never include a Risks: section.",
      "",
      "```python",
      "do not add Summary",
    ].join("\n");
    const cleanedComplex = stripQuotedIssueText(nestedFenceAndLazyQuote);
    expect(cleanedComplex).toBe("Fix this bug.");
  });
});
