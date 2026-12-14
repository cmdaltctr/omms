import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyLearning } from "../src/core/user-preferences/lifecycle.js";
import {
  userPreferencesPathsForFolder,
  type UserPreferencesPaths,
} from "../src/services/user-preferences/paths.js";
import {
  MAX_PROCESSED_MESSAGE_KEYS,
  MAX_SESSION_BASELINES,
  UserPreferencesLockError,
  appendProcessedKeys,
  getSessionBaseline,
  processedMessageKey,
  readUserPreferencesSnapshot,
  updateUserPreferencesStore,
  upsertSessionBaseline,
} from "../src/services/user-preferences/store.js";

describe("user-preferences store", () => {
  let dir: string;
  let paths: UserPreferencesPaths;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "omms-user-pref-store-"));
    paths = userPreferencesPathsForFolder(dir);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("reading an empty folder returns empty data and creates no files", () => {
    const snap = readUserPreferencesSnapshot(paths);
    expect(snap.file.items).toEqual([]);
    expect(snap.evidence).toEqual([]);
    expect(snap.state).toEqual({ processed: [], baselines: [] });
    expect(readdirSync(dir)).toEqual([]);
  });

  test("a hand edit between an unlocked read and a locked write survives", async () => {
    await updateUserPreferencesStore(paths, ({ file, evidence }) => {
      const applied = applyLearning(
        file,
        evidence,
        [{ new: "Add a regression test." }],
        {
          sessionId: "s1",
          projectPath: "/repo-a",
          changedFiles: ["a.ts"],
          at: "2026-12-14T01:00:00Z",
        },
        { confirmAfter: 2 }
      );
      return { file: applied.file, appendEvidence: applied.newEvidence, result: null };
    });

    // Simulate reading before an async model call.
    const beforeCall = readUserPreferencesSnapshot(paths);
    expect(beforeCall.file.items.map((i) => i.id)).toEqual(["p1"]);

    // User hand-edits user-preferences.md while the model call is in flight:
    // promotes p1 to Confirmed and adds a hand-written line without an id.
    writeFileSync(
      paths.preferencesPath,
      [
        "# User preferences",
        "",
        "## Confirmed",
        "- [p1] Add a regression test. (support: 1 session)",
        "- Use British spelling in documentation.",
        "",
        "## Candidates",
        "",
        "## Retired",
        "",
      ].join("\n"),
      "utf8"
    );

    // Now the learning step writes inside the lock: store.ts re-reads the hand-edited file first.
    await updateUserPreferencesStore(paths, ({ file, evidence }) => {
      const applied = applyLearning(
        file,
        evidence,
        [{ new: "Keep commit subjects under 72 characters." }],
        {
          sessionId: "s2",
          projectPath: "/repo-b",
          changedFiles: ["b.ts"],
          at: "2026-12-14T01:05:00Z",
        },
        { confirmAfter: 2 }
      );
      return { file: applied.file, appendEvidence: applied.newEvidence, result: null };
    });

    const after = readUserPreferencesSnapshot(paths);
    expect(after.file.items).toEqual([
      { id: "p1", text: "Add a regression test.", state: "confirmed", support: 1 },
      { id: "p2", text: "Use British spelling in documentation.", state: "confirmed", support: 0 },
      {
        id: "p3",
        text: "Keep commit subjects under 72 characters.",
        state: "candidate",
        support: 1,
      },
    ]);
    expect(after.evidence).toHaveLength(2);
    expect(existsSync(paths.lockPath)).toBe(false);
  });

  test("two concurrent writers from separate processes both land without losing updates", async () => {
    const writers = Array.from({ length: 6 }, (_, i) => ({
      sessionId: `proc-sess-${i}`,
      rule: `Standing rule number ${i} from process ${i}.`,
      msgKey: processedMessageKey("pi", `proc-sess-${i}`, `m-${i}`),
    }));

    const storeModule = join(import.meta.dir, "../src/services/user-preferences/store.ts");
    const pathsModule = join(import.meta.dir, "../src/services/user-preferences/paths.ts");
    const lifecycleModule = join(import.meta.dir, "../src/core/user-preferences/lifecycle.ts");

    const script = [
      `import { userPreferencesPathsForFolder } from ${JSON.stringify(pathsModule)};`,
      `import { appendProcessedKeys, updateUserPreferencesStore } from ${JSON.stringify(storeModule)};`,
      `import { applyLearning } from ${JSON.stringify(lifecycleModule)};`,
      `const [folder, sessionId, rule, msgKey] = process.argv.slice(1);`,
      `const paths = userPreferencesPathsForFolder(folder);`,
      `await updateUserPreferencesStore(paths, ({ file, evidence, state }) => {`,
      `  const out = applyLearning(file, evidence, [{ new: rule }], { sessionId, projectPath: "/repo", changedFiles: [sessionId + ".ts"], at: new Date().toISOString() }, { confirmAfter: 2 });`,
      `  return {`,
      `    file: out.file,`,
      `    appendEvidence: out.newEvidence,`,
      `    state: { ...state, processed: appendProcessedKeys(state.processed, [msgKey]) },`,
      `    result: null,`,
      `  };`,
      `});`,
    ].join("");

    const children = writers.map((w) =>
      Bun.spawn([process.execPath, "-e", script, dir, w.sessionId, w.rule, w.msgKey], {
        stdout: "pipe",
        stderr: "pipe",
      })
    );
    const outcomes = await Promise.all(
      children.map(async (child) => {
        const [err, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);
        return code === 0 ? "ok" : `exit ${code}: ${err.trim().slice(0, 400)}`;
      })
    );
    expect(outcomes).toEqual(writers.map(() => "ok"));

    const snap = readUserPreferencesSnapshot(paths);
    expect(snap.file.items.map((i) => i.text).sort()).toEqual(writers.map((w) => w.rule).sort());
    expect(snap.evidence).toHaveLength(writers.length);
    expect([...snap.state.processed].sort()).toEqual(writers.map((w) => w.msgKey).sort());
    expect(existsSync(paths.lockPath)).toBe(false);
    // No transient .tmp files remain.
    expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  test("reclaims a stale lock left by a dead process", async () => {
    mkdirSync(dirname(paths.lockPath), { recursive: true });
    writeFileSync(paths.lockPath, JSON.stringify({ pid: 2 ** 22 + 12345, at: Date.now() }), "utf8");

    await updateUserPreferencesStore(paths, ({ state }) => ({
      state: { ...state, processed: ["pi:s1:m1"] },
      result: "ok",
    }));

    expect(existsSync(paths.lockPath)).toBe(false);
    expect(readUserPreferencesSnapshot(paths).state.processed).toEqual(["pi:s1:m1"]);
  });

  test("times out when a live process holds the lock and changes nothing", async () => {
    mkdirSync(dirname(paths.lockPath), { recursive: true });
    writeFileSync(paths.lockPath, JSON.stringify({ pid: process.pid, at: Date.now() }), "utf8");

    try {
      await expect(
        updateUserPreferencesStore(
          paths,
          ({ state }) => ({
            state: { ...state, processed: ["pi:s1:m1"] },
            result: null,
          }),
          { lockTimeoutMs: 60 }
        )
      ).rejects.toBeInstanceOf(UserPreferencesLockError);

      expect(existsSync(paths.statePath)).toBe(false);
    } finally {
      rmSync(paths.lockPath, { force: true });
    }
  });

  test("bounds processed message keys to 5,000 and session baselines to 200 (oldest dropped first)", async () => {
    const keys = Array.from({ length: MAX_PROCESSED_MESSAGE_KEYS + 5 }, (_, i) => `pi:s:${i}`);
    await updateUserPreferencesStore(paths, ({ state }) => {
      let baselines = state.baselines;
      for (let i = 0; i < MAX_SESSION_BASELINES + 3; i++) {
        baselines = upsertSessionBaseline(baselines, `sess-${i}`, {
          repoRoot: `/repo-${i}`,
          head: null,
          dirtyFiles: {},
          recordedAt: `2026-12-14T00:00:00Z`,
        });
      }
      return {
        state: {
          processed: appendProcessedKeys(state.processed, keys),
          baselines,
        },
        result: null,
      };
    });

    const snap = readUserPreferencesSnapshot(paths);
    expect(snap.state.processed).toHaveLength(MAX_PROCESSED_MESSAGE_KEYS);
    expect(snap.state.processed[0]).toBe("pi:s:5");
    expect(snap.state.processed.at(-1)).toBe(`pi:s:${MAX_PROCESSED_MESSAGE_KEYS + 4}`);

    expect(snap.state.baselines).toHaveLength(MAX_SESSION_BASELINES);
    expect(getSessionBaseline(snap.state, "sess-0")).toBeUndefined();
    expect(getSessionBaseline(snap.state, "sess-2")).toBeUndefined();
    expect(getSessionBaseline(snap.state, "sess-3")?.repoRoot).toBe("/repo-3");
    expect(getSessionBaseline(snap.state, `sess-${MAX_SESSION_BASELINES + 2}`)?.repoRoot).toBe(
      `/repo-${MAX_SESSION_BASELINES + 2}`
    );

    // Ensure raw JSON on disk is valid and carries the bounded arrays.
    const onDisk = JSON.parse(readFileSync(paths.statePath, "utf8")) as {
      processed: string[];
      baselines: unknown[];
    };
    expect(onDisk.processed).toHaveLength(MAX_PROCESSED_MESSAGE_KEYS);
    expect(onDisk.baselines).toHaveLength(MAX_SESSION_BASELINES);
  });

  test("redacts <private> text in hand-edited rules before snapshots, model prompts or persisted evidence", async () => {
    const { runPreferenceLearningStep } =
      await import("../src/services/user-preferences/learning-step.js");
    const { routeUserPreferences } = await import("../src/services/user-preferences-routes.js");

    writeFileSync(
      paths.preferencesPath,
      [
        "# User preferences",
        "",
        "## Confirmed",
        "",
        "- [p2] <private>Entirely secret rule Apollo</private> (support: 2 sessions)",
        "",
        "## Candidates",
        "",
        "- [p1] Use British spelling <private>for secret client Pegasus</private> in docs (support: 1 session)",
        "",
      ].join("\n"),
      "utf8"
    );

    const initialSnap = readUserPreferencesSnapshot(paths);
    expect(JSON.stringify(initialSnap)).not.toContain("Pegasus");
    expect(JSON.stringify(initialSnap)).not.toContain("Apollo");
    expect(initialSnap.file.items).toEqual([
      { id: "p2", text: "[REDACTED]", state: "confirmed", support: 2 },
      {
        id: "p1",
        text: "Use British spelling [REDACTED] in docs",
        state: "candidate",
        support: 1,
      },
    ]);

    const seenModelPrompts: string[] = [];
    const step = await runPreferenceLearningStep({
      host: "pi",
      sessionId: "sess-redact",
      projectPath: "/repo-redact",
      messages: [{ id: "m-1", text: "Please always use British spelling in documentation." }],
      model: {
        provider: "fake",
        modelId: "fake-1",
        async complete(_sys, prompt) {
          seenModelPrompts.push(prompt);
          return JSON.stringify({ items: [{ supports: "p1" }] });
        },
      },
      config: {
        userPreferences: true,
        autoCaptureEnabled: true,
        userPreferencesConfirmSessions: 2,
      },
      paths,
      resolveChangedFiles: async () => ({ projectPath: "/repo-redact", changedFiles: ["a.md"] }),
    });
    expect(step.outcome).toBe("updated");
    expect(seenModelPrompts).toHaveLength(1);
    expect(seenModelPrompts[0]).not.toContain("Pegasus");
    expect(seenModelPrompts[0]).not.toContain("Apollo");
    expect(seenModelPrompts[0]).not.toContain("p2:");
    expect(seenModelPrompts[0]).toContain("- p1: Use British spelling [REDACTED] in docs");

    expect(readFileSync(paths.evidencePath, "utf8")).not.toContain("Pegasus");
    expect(readFileSync(paths.evidencePath, "utf8")).not.toContain("Apollo");
    expect(readFileSync(paths.preferencesPath, "utf8")).not.toContain("Pegasus");

    // Re-introduce a hand-edited private span and run a web PATCH state change (`confirm`).
    writeFileSync(
      paths.preferencesPath,
      [
        "# User preferences",
        "",
        "## Candidates",
        "",
        "- [p3] Run focused tests <private>on secret cluster Vega</private> first (support: 1 session)",
        "",
      ].join("\n"),
      "utf8"
    );
    const patchRes = await routeUserPreferences(
      "/api/user-preferences/items/p3",
      "PATCH",
      async () => ({ action: "confirm" }),
      "/repo-redact",
      {
        CONFIG: {
          userPreferences: true,
          userPreferencesConfirmSessions: 2,
          userPreferencesTokenBudget: 400,
          userPreferencesGuard: "full",
        } as never,
        refreshConfigIfChanged: () => {},
        getLastGoodGlobalFileConfig: () => ({}),
      },
      { paths }
    );
    expect(patchRes?.status).toBe(200);
    expect(JSON.stringify(patchRes?.body)).not.toContain("Vega");
    expect(readFileSync(paths.evidencePath, "utf8")).not.toContain("Vega");
    expect(readFileSync(paths.preferencesPath, "utf8")).not.toContain("Vega");
  });
});
