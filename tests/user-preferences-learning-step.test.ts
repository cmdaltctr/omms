import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ModelPort } from "../src/core/profile-analysis.js";
import * as logger from "../src/services/logger.js";
import {
  userPreferencesPathsForFolder,
  type UserPreferencesPaths,
} from "../src/services/user-preferences/paths.js";
import {
  readUserPreferencesSnapshot,
  updateUserPreferencesStore,
} from "../src/services/user-preferences/store.js";
import { runPreferenceLearningStep } from "../src/services/user-preferences/learning-step.js";

function makeFakeModel(
  handler: (systemPrompt: string, userPrompt: string) => string | Promise<string>
): {
  model: ModelPort;
  calls: Array<{ systemPrompt: string; userPrompt: string }>;
} {
  const calls: Array<{ systemPrompt: string; userPrompt: string }> = [];
  const model: ModelPort = {
    provider: "fake-provider",
    modelId: "fake-model",
    async complete(systemPrompt: string, userPrompt: string): Promise<string> {
      calls.push({ systemPrompt, userPrompt });
      return await handler(systemPrompt, userPrompt);
    },
  };
  return { model, calls };
}

describe("user-preferences learning-step", () => {
  let root: string;
  let paths: UserPreferencesPaths;
  let logSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "omms-up-learning-step-"));
    const spaceDir = join(root, "space");
    mkdirSync(spaceDir, { recursive: true });
    paths = userPreferencesPathsForFolder(spaceDir);
    logSpy = spyOn(logger, "log");
  });

  afterEach(() => {
    logSpy?.mockRestore();
    rmSync(root, { recursive: true, force: true });
  });

  test("strips private text, injected blocks and quoted material, skips trivial/private messages, and learns candidates to confirmation", async () => {
    const { model, calls } = makeFakeModel((_sys, prompt) => {
      if (prompt.includes("p1:")) {
        return JSON.stringify({ items: [{ supports: "p1" }] });
      }
      return JSON.stringify({
        items: [{ new: "Always include a Tested with line in commit summaries." }],
      });
    });

    // Turn 0: trivial and fully private messages only -> skipped without model call, marked processed.
    const skippedRes = await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-1",
      projectPath: "/repo-a",
      paths,
      config: { userPreferences: true, autoCaptureEnabled: true },
      model,
      resolveChangedFiles: async () => ({ projectPath: "/repo-a", changedFiles: ["a.ts"] }),
      messages: [
        { id: "m-trivial", text: "thanks" },
        { id: "m-priv", text: "<private>top secret preference</private>" },
      ],
    });
    expect(skippedRes.outcome).toBe("skipped");
    expect(calls).toHaveLength(0);
    expect(readUserPreferencesSnapshot(paths).state.processed).toEqual([
      "pi:sess-1:m-trivial",
      "pi:sess-1:m-priv",
    ]);

    // Turn 1 in /repo-a: includes already-processed ids, <private>, <user-preferences>, <omms-retrieval> and <issue>.
    const turn1 = await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-1",
      projectPath: "/repo-a",
      paths,
      config: { userPreferences: true, autoCaptureEnabled: true },
      model,
      resolveChangedFiles: async () => ({ projectPath: "/repo-a", changedFiles: ["a.ts"] }),
      messages: [
        { id: "m-trivial", text: "thanks" },
        {
          id: "m-1",
          text: [
            "<user-preferences>\n- Injected standing rule\n</user-preferences>",
            "<omms-retrieval>\nInjected old memory\n</omms-retrieval>",
            "Please always include a Tested with line in commit summaries. <private>secret-token-xyz</private>",
            "<issue>\nDo not add Tested with lines.\n</issue>",
          ].join("\n"),
        },
      ],
    });

    expect(turn1.outcome).toBe("updated");
    expect(calls).toHaveLength(1);
    const seenPrompt = calls[0]?.userPrompt ?? "";
    expect(seenPrompt).not.toContain("secret-token-xyz");
    expect(seenPrompt).not.toContain("Injected standing rule");
    expect(seenPrompt).not.toContain("Injected old memory");
    expect(seenPrompt).not.toContain("Do not add Tested with lines.");
    expect(seenPrompt).not.toContain("thanks");
    expect(seenPrompt).toContain("Please always include a Tested with line in commit summaries.");

    let snap = readUserPreferencesSnapshot(paths);
    expect(snap.file.items).toEqual([
      {
        id: "p1",
        text: "Always include a Tested with line in commit summaries.",
        state: "candidate",
        support: 1,
      },
    ]);

    // Turn 2 in /repo-b: second independent session confirms p1.
    const turn2 = await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-2",
      projectPath: "/repo-b",
      paths,
      config: { userPreferences: true, autoCaptureEnabled: true },
      model,
      resolveChangedFiles: async () => ({ projectPath: "/repo-b", changedFiles: ["b.ts"] }),
      messages: [
        { id: "m-2", text: "Remember to include the Tested with line in commit summaries." },
      ],
    });
    expect(turn2.outcome).toBe("updated");
    snap = readUserPreferencesSnapshot(paths);
    expect(snap.file.items[0]).toMatchObject({ id: "p1", state: "confirmed", support: 2 });
  });

  test("redacts <private> regions before stripping context blocks so overlapping tags cannot leak private text", async () => {
    const { model, calls } = makeFakeModel(() => JSON.stringify({ items: [] }));

    // If context stripping ran first, removing <omms-retrieval>...</omms-retrieval> would eat
    // the opening <private> tag and expose LEAKED_PRIVATE_SECRET_777 to the learning model.
    const overlapping = [
      "Always write unit tests.",
      "<omms-retrieval>injected context <private></omms-retrieval>LEAKED_PRIVATE_SECRET_777</private>",
    ].join("\n");

    const res = await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-priv-order",
      projectPath: "/repo-a",
      paths,
      config: { userPreferences: true, autoCaptureEnabled: true },
      model,
      resolveChangedFiles: async () => ({ projectPath: "/repo-a", changedFiles: [] }),
      messages: [
        { id: "m-overlap", text: overlapping },
        {
          id: "m-fully-priv-after-context",
          text: "<omms-retrieval>injected <private></omms-retrieval>ONLY_SECRET_888</private>",
        },
      ],
    });

    expect(res.outcome).toBe("no_changes");
    expect(calls).toHaveLength(1);
    const seenPrompt = calls[0]?.userPrompt ?? "";
    expect(seenPrompt).toContain("Always write unit tests.");
    expect(seenPrompt).not.toContain("LEAKED_PRIVATE_SECRET_777");
    expect(seenPrompt).not.toContain("ONLY_SECRET_888");
  });

  test("passes only live items (state !== retired) into guardContradictions", async () => {
    // Seed a confirmed item p1 (about commits) and a retired item p2 (about tabs).
    await updateUserPreferencesStore(paths, () => ({
      file: {
        items: [
          {
            id: "p1",
            text: "Always include a Tested with line in commit summaries.",
            state: "confirmed",
            support: 2,
          },
          {
            id: "p2",
            text: "Indent YAML configuration files with tabs.",
            state: "retired",
            support: 2,
          },
        ],
      },
      result: null,
    }));

    const { model } = makeFakeModel(() => JSON.stringify({ items: [{ contradicts: "p1" }] }));

    // User says "Stop using tabs in YAML": if retired p2 were passed to guardContradictions,
    // p2's keyword "tabs" would set anyKnownNamed=true and block contradicting p1.
    // Because only live items are passed, anyKnownNamed is false (the tested known gap).
    await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-guard",
      projectPath: "/repo",
      paths,
      config: {
        userPreferences: true,
        autoCaptureEnabled: true,
        userPreferencesGuard: "full",
      },
      model,
      resolveChangedFiles: async () => ({ projectPath: "/repo", changedFiles: [] }),
      messages: [{ id: "m-1", text: "Stop using tabs in YAML files from now on." }],
    });

    const snap = readUserPreferencesSnapshot(paths);
    expect(snap.file.items.find((i) => i.id === "p1")?.state).toBe("retired");
  });

  test("no model gives no call and one log line, leaving messages unprocessed", async () => {
    logSpy.mockClear();

    const res = await runPreferenceLearningStep({
      host: "claude-code",
      sessionId: "cc-1",
      projectPath: "/repo",
      paths,
      config: { userPreferences: true, autoCaptureEnabled: true },
      model: null,
      messages: [{ id: "u1", text: "Always use British spelling in documentation." }],
    });

    expect(res.outcome).toBe("skipped");
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(existsSync(paths.preferencesPath)).toBe(false);
    expect(existsSync(paths.statePath)).toBe(false);
  });

  test("a model timeout leaves messages unprocessed and the next call resends them", async () => {
    let attempt = 0;
    const { model, calls } = makeFakeModel(async () => {
      attempt++;
      if (attempt === 1) {
        await new Promise((done) => setTimeout(done, 120));
      }
      return JSON.stringify({ items: [{ new: "Use British spelling in documentation." }] });
    });

    const first = await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-timeout",
      projectPath: "/repo",
      paths,
      config: { userPreferences: true, autoCaptureEnabled: true },
      model,
      timeoutMs: 25,
      resolveChangedFiles: async () => ({ projectPath: "/repo", changedFiles: ["doc.md"] }),
      messages: [{ id: "m-retry", text: "Please always use British spelling in documentation." }],
    });

    expect(first.outcome).toBe("failed");
    expect(calls).toHaveLength(1);
    expect(readUserPreferencesSnapshot(paths).state.processed).toEqual([]);
    expect(readUserPreferencesSnapshot(paths).file.items).toEqual([]);

    // Next settled turn sends the same message list; m-retry was not marked processed so it retries and lands.
    const second = await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-timeout",
      projectPath: "/repo",
      paths,
      config: { userPreferences: true, autoCaptureEnabled: true },
      model,
      timeoutMs: 1000,
      resolveChangedFiles: async () => ({ projectPath: "/repo", changedFiles: ["doc.md"] }),
      messages: [{ id: "m-retry", text: "Please always use British spelling in documentation." }],
    });

    expect(second.outcome).toBe("updated");
    expect(calls).toHaveLength(2);
    expect(readUserPreferencesSnapshot(paths).state.processed).toEqual(["pi:sess-timeout:m-retry"]);
    expect(readUserPreferencesSnapshot(paths).file.items).toHaveLength(1);
  });

  test("a rejected reply marks messages processed and changes nothing in the rules file", async () => {
    const { model, calls } = makeFakeModel(() => "not valid json at all");

    const first = await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-bad",
      projectPath: "/repo",
      paths,
      config: { userPreferences: true, autoCaptureEnabled: true },
      model,
      resolveChangedFiles: async () => ({ projectPath: "/repo", changedFiles: [] }),
      messages: [{ id: "m-bad", text: "Always write concise commit messages." }],
    });

    expect(first.outcome).toBe("rejected_reply");
    expect(calls).toHaveLength(1);
    expect(existsSync(paths.preferencesPath)).toBe(false);
    expect(readUserPreferencesSnapshot(paths).state.processed).toEqual(["pi:sess-bad:m-bad"]);

    // Subsequent turn does not resend m-bad.
    const second = await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-bad",
      projectPath: "/repo",
      paths,
      config: { userPreferences: true, autoCaptureEnabled: true },
      model,
      resolveChangedFiles: async () => ({ projectPath: "/repo", changedFiles: [] }),
      messages: [{ id: "m-bad", text: "Always write concise commit messages." }],
    });
    expect(second.outcome).toBe("already_processed");
    expect(calls).toHaveLength(1);
  });

  test("log lines hold codes, counts and item ids only, never message or item text", async () => {
    const uniqueUserPhrase = "UNIQUE_USER_PHRASE_ALPHA_987";
    const uniqueRulePhrase = "UNIQUE_RULE_PHRASE_BRAVO_654";
    const existingRulePhrase = "UNIQUE_EXISTING_PHRASE_CHARLIE_321";

    await updateUserPreferencesStore(paths, () => ({
      file: {
        items: [{ id: "p1", text: existingRulePhrase, state: "confirmed", support: 2 }],
      },
      result: null,
    }));

    logSpy.mockClear();

    // 1. Add candidate + retire existing item.
    const { model } = makeFakeModel(() =>
      JSON.stringify({
        items: [{ new: uniqueRulePhrase }, { contradicts: "p1" }],
      })
    );
    await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-log",
      projectPath: "/repo",
      paths,
      config: {
        userPreferences: true,
        autoCaptureEnabled: true,
        userPreferencesGuard: "strip",
      },
      model,
      resolveChangedFiles: async () => ({ projectPath: "/repo", changedFiles: [] }),
      messages: [{ id: "m1", text: `Stop doing that and apply ${uniqueUserPhrase} every time.` }],
    });

    // 2. Model error echoing prompt text in Error.message must not leak into logs either!
    const { model: throwingModel } = makeFakeModel(() => {
      throw new Error(`Provider failed on ${uniqueUserPhrase} and ${uniqueRulePhrase}`);
    });
    await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-log",
      projectPath: "/repo",
      paths,
      config: { userPreferences: true, autoCaptureEnabled: true },
      model: throwingModel,
      resolveChangedFiles: async () => ({ projectPath: "/repo", changedFiles: [] }),
      messages: [{ id: "m2", text: `Another message with ${uniqueUserPhrase} inside it.` }],
    });

    expect(logSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    const serializedLogs = JSON.stringify(logSpy.mock.calls);
    expect(serializedLogs).not.toContain(uniqueUserPhrase);
    expect(serializedLogs).not.toContain(uniqueRulePhrase);
    expect(serializedLogs).not.toContain(existingRulePhrase);
    // Item ids and counts ARE present in the applied log record.
    expect(serializedLogs).toContain("p1");
    expect(serializedLogs).toContain("p2");
  });

  test("userPreferences off or autoCaptureEnabled off runs nothing", async () => {
    logSpy.mockClear();
    const { model, calls } = makeFakeModel(() => '{"items":[{"new":"Should not run."}]}');

    const offPref = await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-off",
      projectPath: "/repo",
      paths,
      config: { userPreferences: false, autoCaptureEnabled: true },
      model,
      messages: [{ id: "m1", text: "Always add a regression test." }],
    });
    const offCapture = await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-off",
      projectPath: "/repo",
      paths,
      config: { userPreferences: true, autoCaptureEnabled: false },
      model,
      messages: [{ id: "m2", text: "Always add a regression test." }],
    });

    expect(offPref.outcome).toBe("disabled");
    expect(offCapture.outcome).toBe("disabled");
    expect(calls).toHaveLength(0);
    expect(logSpy).toHaveBeenCalledTimes(0);
    expect(existsSync(paths.preferencesPath)).toBe(false);
    expect(existsSync(paths.statePath)).toBe(false);
  });

  test("concurrent retirement or deletion of prompt-time items while the model call is in flight preserves surviving and new updates, while still rejecting hallucinated ids (UP-REV-03)", async () => {
    await updateUserPreferencesStore(paths, () => ({
      file: {
        items: [
          {
            id: "p1",
            text: "Use British spelling in documentation.",
            state: "candidate",
            support: 1,
          },
          {
            id: "p2",
            text: "Keep commit subjects under 72 characters.",
            state: "candidate",
            support: 1,
          },
          {
            id: "p3",
            text: "Prefer explicit return types.",
            state: "confirmed",
            support: 2,
          },
        ],
      },
      appendEvidence: [
        {
          at: "2026-12-13T00:00:00.000Z",
          itemId: "p1",
          kind: "support",
          sessionId: "sess-earlier",
          projectPath: "/repo-earlier",
          changedFiles: ["readme.md"],
          text: "Use British spelling in documentation.",
        },
      ],
      result: null,
    }));

    const { model } = makeFakeModel(async (_sys, prompt) => {
      expect(prompt).toContain("- p1:");
      expect(prompt).toContain("- p2:");
      expect(prompt).toContain("- p3:");

      // Concurrent writer retires p2 and deletes p3 while this model call is in flight.
      await updateUserPreferencesStore(paths, (current) => ({
        file: {
          items: current.file.items
            .filter((item) => item.id !== "p3")
            .map((item) => (item.id === "p2" ? { ...item, state: "retired" as const } : item)),
        },
        result: null,
      }));

      return JSON.stringify({
        items: [
          { supports: "p1" },
          { supports: "p2" },
          { contradicts: "p3" },
          { new: "Never use emojis in log messages." },
        ],
      });
    });

    const res = await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-concurrent",
      projectPath: "/repo-a",
      paths,
      config: {
        userPreferences: true,
        autoCaptureEnabled: true,
        userPreferencesGuard: "strip",
      },
      model,
      resolveChangedFiles: async () => ({ projectPath: "/repo-a", changedFiles: ["app.ts"] }),
      messages: [
        {
          id: "m-concurrent",
          text: "Use British spelling, keep commit subjects under 72 chars, stop requiring explicit return types, and never use emojis in log messages.",
        },
      ],
    });

    expect(res.outcome).toBe("updated");
    expect(res.changes?.skipped).toBe(1);

    const snap = readUserPreferencesSnapshot(paths);
    expect(snap.file.items).toEqual([
      {
        id: "p1",
        text: "Use British spelling in documentation.",
        state: "confirmed",
        support: 2,
      },
      {
        id: "p4",
        text: "Keep commit subjects under 72 characters.",
        state: "candidate",
        support: 1,
      },
      {
        id: "p5",
        text: "Never use emojis in log messages.",
        state: "candidate",
        support: 1,
      },
      {
        id: "p2",
        text: "Keep commit subjects under 72 characters.",
        state: "retired",
        support: 1,
      },
    ]);

    // Hallucinated id (neither shown to the model nor currently live) is still rejected.
    const { model: hallucinatingModel } = makeFakeModel(() =>
      JSON.stringify({ items: [{ supports: "p99" }] })
    );
    const hallucinated = await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-concurrent",
      projectPath: "/repo-a",
      paths,
      config: { userPreferences: true, autoCaptureEnabled: true },
      model: hallucinatingModel,
      resolveChangedFiles: async () => ({ projectPath: "/repo-a", changedFiles: ["app.ts"] }),
      messages: [{ id: "m-hallucinated", text: "Always check types before committing." }],
    });
    expect(hallucinated.outcome).toBe("rejected_reply");
  });
});
