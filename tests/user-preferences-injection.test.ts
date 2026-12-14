import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG, getLastGoodGlobalFileConfig, initConfig } from "../src/config.js";
import { resetStoreHandles } from "../src/services/spaces/store-handles.js";
import {
  MAX_SESSION_FINGERPRINTS,
  SessionPreferenceFingerprintMap,
  readPreferenceInjection,
  resetContextPreferenceFingerprints,
  resolveContextPreferenceInjection,
} from "../src/services/user-preferences/injection.js";
import {
  userPreferencesPathsForFolder,
  type UserPreferencesPaths,
} from "../src/services/user-preferences/paths.js";
import { updateUserPreferencesStore } from "../src/services/user-preferences/store.js";

describe("user-preferences injection service", () => {
  let root: string;
  let spaceDir: string;
  let paths: UserPreferencesPaths;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "omms-up-injection-"));
    spaceDir = join(root, "space");
    mkdirSync(spaceDir, { recursive: true });
    paths = userPreferencesPathsForFolder(spaceDir);
    resetContextPreferenceFingerprints();
    await resetStoreHandles();
  });

  afterEach(async () => {
    resetContextPreferenceFingerprints();
    await resetStoreHandles();
    rmSync(root, { recursive: true, force: true });
  });

  async function seedItems(
    items: Array<{
      id: string;
      text: string;
      state: "confirmed" | "candidate" | "retired";
      support: number;
    }>
  ) {
    await updateUserPreferencesStore(paths, () => ({
      file: { items },
      result: null,
    }));
  }

  test("returns { text, ids, fingerprint } for confirmed items under the token budget", async () => {
    await seedItems([
      { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
      { id: "p2", text: "Candidate rule ignored.", state: "candidate", support: 1 },
      { id: "p3", text: "Add a regression test with every fix.", state: "confirmed", support: 3 },
      { id: "p4", text: "Retired rule ignored.", state: "retired", support: 2 },
    ]);

    const res = readPreferenceInjection({
      paths,
      config: { userPreferences: true, userPreferencesTokenBudget: 400 },
    });
    expect(res).not.toBeNull();
    expect(res?.ids).toEqual(["p1", "p3"]);
    expect(res?.text).toContain("<user-preferences>");
    expect(res?.text).toContain("- Use British spelling in docs.");
    expect(res?.text).toContain("- Add a regression test with every fix.");
    expect(res?.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  test("returns null when missing, when no item is confirmed, when off globally, or for a subagent with subagentMemory off", async () => {
    // Missing file
    expect(
      readPreferenceInjection({
        paths,
        config: { userPreferences: true, userPreferencesTokenBudget: 400 },
      })
    ).toBeNull();

    // Candidates and retired only
    await seedItems([
      { id: "p1", text: "Only candidate.", state: "candidate", support: 1 },
      { id: "p2", text: "Only retired.", state: "retired", support: 2 },
    ]);
    expect(
      readPreferenceInjection({
        paths,
        config: { userPreferences: true, userPreferencesTokenBudget: 400 },
      })
    ).toBeNull();

    // Confirmed item present, but userPreferences is false
    await seedItems([{ id: "p1", text: "Confirmed rule.", state: "confirmed", support: 2 }]);
    expect(
      readPreferenceInjection({
        paths,
        config: { userPreferences: false, userPreferencesTokenBudget: 400 },
      })
    ).toBeNull();

    // Subagent gating
    expect(
      readPreferenceInjection({
        paths,
        isSubagent: true,
        config: { userPreferences: true, userPreferencesTokenBudget: 400, subagentMemory: false },
      })
    ).toBeNull();
    expect(
      readPreferenceInjection({
        paths,
        isSubagent: true,
        config: { userPreferences: true, userPreferencesTokenBudget: 400, subagentMemory: true },
      })?.ids
    ).toEqual(["p1"]);
  });

  test("returns nothing when a project config turns userPreferences off, while reading the active space folder", async () => {
    const ommsDir = join(homedir(), ".omms");
    const configDir = join(homedir(), ".config", "omms");
    const globalConfigPath = join(configDir, "omms.jsonc");
    const globalStore = join(root, "global-space");
    const projectDir = join(root, "project-off");
    mkdirSync(configDir, { recursive: true });
    mkdirSync(globalStore, { recursive: true });
    mkdirSync(join(projectDir, ".opencode"), { recursive: true });

    try {
      writeFileSync(
        globalConfigPath,
        JSON.stringify({ storagePath: globalStore, userPreferences: true }),
        "utf8"
      );
      await updateUserPreferencesStore(userPreferencesPathsForFolder(globalStore), () => ({
        file: {
          items: [{ id: "p1", text: "Standing global rule.", state: "confirmed", support: 2 }],
        },
        result: null,
      }));

      // Project without override gets the active space's block.
      initConfig(projectDir);
      const enabledResult = readPreferenceInjection({
        config: CONFIG,
        pathsOptions: { ommsDir, globalConfig: getLastGoodGlobalFileConfig() },
      });
      expect(enabledResult?.ids).toEqual(["p1"]);

      // Project sets userPreferences: false -> returns null.
      writeFileSync(
        join(projectDir, ".opencode", "omms.jsonc"),
        JSON.stringify({ userPreferences: false }),
        "utf8"
      );
      initConfig(projectDir);
      const disabledResult = readPreferenceInjection({
        config: CONFIG,
        pathsOptions: { ommsDir, globalConfig: getLastGoodGlobalFileConfig() },
      });
      expect(disabledResult).toBeNull();
    } finally {
      rmSync(globalConfigPath, { force: true });
      initConfig("/nonexistent-project");
    }
  });

  test("context-host fingerprint map: unknown session counts as changed, unchanged is suppressed, change or compacted forces resend", async () => {
    await seedItems([
      { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
    ]);

    const baseOpts = {
      paths,
      host: "claude-code" as const,
      sessionId: "cc-sess-1",
      config: { userPreferences: true, userPreferencesTokenBudget: 400 },
    };

    // First call: unknown session counts as changed -> returns block.
    const first = resolveContextPreferenceInjection(baseOpts);
    expect(first?.ids).toEqual(["p1"]);

    // Second call with unchanged set: suppressed -> returns null.
    const second = resolveContextPreferenceInjection(baseOpts);
    expect(second).toBeNull();

    // Compacted flag forces a resend even when fingerprint has not changed.
    const afterCompact = resolveContextPreferenceInjection({ ...baseOpts, compacted: true });
    expect(afterCompact?.ids).toEqual(["p1"]);

    // Next normal prompt after compaction does not repeat again.
    expect(resolveContextPreferenceInjection(baseOpts)).toBeNull();

    // Mid-session confirmation changes fingerprint -> resent once!
    await seedItems([
      { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
      { id: "p2", text: "Add regression tests.", state: "confirmed", support: 2 },
    ]);
    const afterChange = resolveContextPreferenceInjection(baseOpts);
    expect(afterChange?.ids).toEqual(["p1", "p2"]);
    expect(resolveContextPreferenceInjection(baseOpts)).toBeNull();

    // Simulated web app restart clears in-memory map -> next prompt counts as unknown and resends once.
    resetContextPreferenceFingerprints();
    const afterRestart = resolveContextPreferenceInjection(baseOpts);
    expect(afterRestart?.ids).toEqual(["p1", "p2"]);
    expect(resolveContextPreferenceInjection(baseOpts)).toBeNull();
  });

  test("context-host fingerprint map drops the oldest session past 500 sessions", async () => {
    expect(MAX_SESSION_FINGERPRINTS).toBe(500);
    await seedItems([
      { id: "p1", text: "Use British spelling in docs.", state: "confirmed", support: 2 },
    ]);

    for (let i = 0; i < MAX_SESSION_FINGERPRINTS; i++) {
      const sent = resolveContextPreferenceInjection({
        paths,
        host: "antigravity",
        sessionId: `ag-${i}`,
        config: { userPreferences: true, userPreferencesTokenBudget: 400 },
      });
      expect(sent?.ids).toEqual(["p1"]);
    }

    // ag-0 and ag-499 are both currently remembered (unchanged -> null).
    expect(
      resolveContextPreferenceInjection({
        paths,
        host: "antigravity",
        sessionId: "ag-0",
        config: { userPreferences: true, userPreferencesTokenBudget: 400 },
      })
    ).toBeNull();

    // Adding session 500 evicts the oldest session (ag-0).
    const overflow = resolveContextPreferenceInjection({
      paths,
      host: "antigravity",
      sessionId: `ag-${MAX_SESSION_FINGERPRINTS}`,
      config: { userPreferences: true, userPreferencesTokenBudget: 400 },
    });
    expect(overflow?.ids).toEqual(["p1"]);

    // ag-1 is still remembered (null), while evicted ag-0 now counts as unknown and resends!
    expect(
      resolveContextPreferenceInjection({
        paths,
        host: "antigravity",
        sessionId: "ag-1",
        config: { userPreferences: true, userPreferencesTokenBudget: 400 },
      })
    ).toBeNull();
    expect(
      resolveContextPreferenceInjection({
        paths,
        host: "antigravity",
        sessionId: "ag-0",
        config: { userPreferences: true, userPreferencesTokenBudget: 400 },
      })?.ids
    ).toEqual(["p1"]);

    // Direct bounded tracker class test at small capacity.
    const small = new SessionPreferenceFingerprintMap(2);
    small.record("s1", "fp1");
    small.record("s2", "fp1");
    expect(small.hasSame("s1", "fp1")).toBe(true);
    small.record("s3", "fp1");
    expect(small.hasSame("s1", "fp1")).toBe(false);
    expect(small.hasSame("s2", "fp1")).toBe(true);
    expect(small.hasSame("s3", "fp1")).toBe(true);
  });

  test("strips <private> text from hand-edited confirmed rules and omits fully private confirmed rules", async () => {
    await seedItems([
      {
        id: "p1",
        text: "<private>Never mention internal codename Orion</private>",
        state: "confirmed",
        support: 2,
      },
      {
        id: "p2",
        text: "Use British spelling <private>for client Orion</private> in docs.",
        state: "confirmed",
        support: 2,
      },
    ]);

    const res = readPreferenceInjection({
      paths,
      config: { userPreferences: true, userPreferencesTokenBudget: 400 },
    });
    expect(res).not.toBeNull();
    expect(res?.ids).toEqual(["p2"]);
    expect(res?.text).not.toContain("Orion");
    expect(res?.text).toContain("- Use British spelling [REDACTED] in docs.");

    await seedItems([
      {
        id: "p1",
        text: "<private>Completely private confirmed rule</private>",
        state: "confirmed",
        support: 2,
      },
    ]);
    expect(
      readPreferenceInjection({
        paths,
        config: { userPreferences: true, userPreferencesTokenBudget: 400 },
      })
    ).toBeNull();
  });

  test("emits a one-time revocation when the final confirmed rule is retired, and uses explicit replacement wording on mid-session updates", async () => {
    const baseOpts = {
      paths,
      host: "claude-code" as const,
      sessionId: "cc-revoke-1",
      config: { userPreferences: true, userPreferencesTokenBudget: 400 },
    };

    // Session that never had confirmed rules emits nothing when empty.
    expect(resolveContextPreferenceInjection(baseOpts)).toBeNull();

    // Turn 1: one confirmed rule sent.
    await seedItems([
      { id: "p1", text: "Always print verbose test output.", state: "confirmed", support: 2 },
    ]);
    const initial = resolveContextPreferenceInjection(baseOpts);
    expect(initial?.ids).toEqual(["p1"]);
    expect(initial?.text).toContain(
      "The user stated these standing preferences in earlier sessions."
    );

    // Mid-session update (p1 edited or p2 added): states explicit replacement semantics.
    await seedItems([
      { id: "p1", text: "Keep test output concise.", state: "confirmed", support: 2 },
    ]);
    const updated = resolveContextPreferenceInjection(baseOpts);
    expect(updated?.ids).toEqual(["p1"]);
    expect(updated?.text).toMatch(/replace/i);
    expect(updated?.text).toContain("- Keep test output concise.");
    expect(resolveContextPreferenceInjection(baseOpts)).toBeNull();

    // Final confirmed rule is retired: commit: false previews revocation without consuming it,
    // then commit: true emits the one-time revocation block, and the following turn emits null.
    await seedItems([
      { id: "p1", text: "Keep test output concise.", state: "retired", support: 2 },
    ]);
    const previewRevoke = resolveContextPreferenceInjection({ ...baseOpts, commit: false });
    expect(previewRevoke).not.toBeNull();
    expect(previewRevoke?.ids).toEqual([]);
    expect(previewRevoke?.text).toContain("<user-preferences>");
    expect(previewRevoke?.text).toMatch(/retired/i);

    const committedRevoke = resolveContextPreferenceInjection(baseOpts);
    expect(committedRevoke).toEqual(previewRevoke);
    expect(resolveContextPreferenceInjection(baseOpts)).toBeNull();
  });

  test("uses replacement wording when a tracked session resumes after a rule edit, and ordinary intro when unchanged", async () => {
    const baseOpts = {
      paths,
      host: "claude-code" as const,
      sessionId: "cc-resume-edit",
      config: { userPreferences: true, userPreferencesTokenBudget: 400 },
    };

    await seedItems([
      { id: "p1", text: "Always show verbose test output.", state: "confirmed", support: 2 },
    ]);
    const startup = resolveContextPreferenceInjection({
      ...baseOpts,
      force: true,
      cleared: true,
    });
    expect(startup?.text).toContain(
      "The user stated these standing preferences in earlier sessions."
    );

    // Resume with unchanged preferences: forced resend uses ordinary intro.
    const unchangedResume = resolveContextPreferenceInjection({
      ...baseOpts,
      force: true,
      cleared: false,
    });
    expect(unchangedResume?.text).toContain(
      "The user stated these standing preferences in earlier sessions."
    );

    // Edit rule while session is paused, then resume (`force: true, cleared: false`):
    // previous block is still in transcript, so replacement wording must be used.
    await seedItems([
      { id: "p1", text: "Show only failed tests.", state: "confirmed", support: 2 },
    ]);
    const editedResume = resolveContextPreferenceInjection({
      ...baseOpts,
      force: true,
      cleared: false,
    });
    expect(editedResume?.ids).toEqual(["p1"]);
    expect(editedResume?.text).toContain(
      "These updated standing preferences replace any earlier <user-preferences> block."
    );
    expect(editedResume?.text).toContain("- Show only failed tests.");

    // Next normal prompt does not resend because the new fingerprint was recorded.
    expect(resolveContextPreferenceInjection(baseOpts)).toBeNull();
  });

  test("clears remembered fingerprints on space switch so an identical rule block in the new space is not suppressed", async () => {
    const spaceBDir = join(root, "space-b");
    mkdirSync(spaceBDir, { recursive: true });
    const pathsB = userPreferencesPathsForFolder(spaceBDir, "space-b");
    const sameRule = [
      { id: "p1", text: "Use British spelling in docs.", state: "confirmed" as const, support: 2 },
    ];

    await seedItems(sameRule);
    await updateUserPreferencesStore(pathsB, () => ({
      file: { items: sameRule },
      result: null,
    }));

    const firstSpace = resolveContextPreferenceInjection({
      paths,
      host: "claude-code",
      sessionId: "cc-space-switch",
      config: { userPreferences: true, userPreferencesTokenBudget: 400 },
    });
    expect(firstSpace?.ids).toEqual(["p1"]);

    // Even before resetStoreHandles (different space folder), and after resetStoreHandles (same or new space),
    // the identical block in Space B is sent rather than suppressed by Space A's fingerprint.
    const secondSpaceBeforeReset = resolveContextPreferenceInjection({
      paths: pathsB,
      host: "claude-code",
      sessionId: "cc-space-switch",
      config: { userPreferences: true, userPreferencesTokenBudget: 400 },
    });
    expect(secondSpaceBeforeReset?.ids).toEqual(["p1"]);

    await resetStoreHandles();
    const afterStoreReset = resolveContextPreferenceInjection({
      paths: pathsB,
      host: "claude-code",
      sessionId: "cc-space-switch",
      config: { userPreferences: true, userPreferencesTokenBudget: 400 },
    });
    expect(afterStoreReset?.ids).toEqual(["p1"]);
  });
});
