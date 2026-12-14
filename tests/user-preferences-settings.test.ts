import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  CONFIG,
  getLastGoodGlobalFileConfig,
  initConfig,
  refreshConfigIfChanged,
  validateGlobalConfig,
} from "../src/config.js";
import {
  ConfigValueError,
  buildTolerant,
  currentConfigProblems,
} from "../src/services/config-problems.js";
import { resolveUserPreferencesPaths } from "../src/services/user-preferences/paths.js";
import {
  USER_PREFERENCES_DEFAULTS,
  applyProjectUserPreferences,
  userPreferencesFromFile,
} from "../src/services/user-preferences/settings.js";

describe("user-preferences settings", () => {
  test("defaults to enabled, 2 confirm sessions, 400 token budget and full guard", () => {
    expect(userPreferencesFromFile({})).toEqual({
      userPreferences: true,
      userPreferencesConfirmSessions: 2,
      userPreferencesTokenBudget: 400,
      userPreferencesGuard: "full",
    });
    expect(USER_PREFERENCES_DEFAULTS).toEqual({
      userPreferences: true,
      userPreferencesConfirmSessions: 2,
      userPreferencesTokenBudget: 400,
      userPreferencesGuard: "full",
    });
  });

  test("accepts valid boundary settings", () => {
    expect(
      userPreferencesFromFile({
        userPreferences: false,
        userPreferencesConfirmSessions: 2,
        userPreferencesTokenBudget: 100,
        userPreferencesGuard: "strip",
      })
    ).toEqual({
      userPreferences: false,
      userPreferencesConfirmSessions: 2,
      userPreferencesTokenBudget: 100,
      userPreferencesGuard: "strip",
    });

    expect(
      userPreferencesFromFile({
        userPreferences: true,
        userPreferencesConfirmSessions: 10,
        userPreferencesTokenBudget: 2000,
        userPreferencesGuard: "full",
      })
    ).toEqual({
      userPreferences: true,
      userPreferencesConfirmSessions: 10,
      userPreferencesTokenBudget: 2000,
      userPreferencesGuard: "full",
    });
  });

  test.each([
    ["non-boolean userPreferences", { userPreferences: "yes" }, "userPreferences"],
    ["null userPreferences", { userPreferences: null }, "userPreferences"],
    [
      "confirmSessions below 2",
      { userPreferencesConfirmSessions: 1 },
      "userPreferencesConfirmSessions",
    ],
    [
      "confirmSessions above 10",
      { userPreferencesConfirmSessions: 11 },
      "userPreferencesConfirmSessions",
    ],
    [
      "confirmSessions float",
      { userPreferencesConfirmSessions: 2.5 },
      "userPreferencesConfirmSessions",
    ],
    ["tokenBudget below 100", { userPreferencesTokenBudget: 99 }, "userPreferencesTokenBudget"],
    ["tokenBudget above 2000", { userPreferencesTokenBudget: 2001 }, "userPreferencesTokenBudget"],
    ["tokenBudget string", { userPreferencesTokenBudget: "400" }, "userPreferencesTokenBudget"],
    ["guard off", { userPreferencesGuard: "off" }, "userPreferencesGuard"],
    ["guard unknown", { userPreferencesGuard: "strict" }, "userPreferencesGuard"],
  ])("throws ConfigValueError for %s", (_label, bad, expectedKey) => {
    let caught: unknown;
    try {
      userPreferencesFromFile(bad);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ConfigValueError);
    expect((caught as ConfigValueError).key).toBe(expectedKey);
  });

  test("buildTolerant records ConfigProblem entries and falls back to defaults without leaking values", () => {
    const raw = {
      userPreferences: "secret-bad-switch",
      userPreferencesConfirmSessions: 1,
      userPreferencesTokenBudget: 9999,
      userPreferencesGuard: "off",
    };
    const built = buildTolerant(
      (cfg) => userPreferencesFromFile(cfg),
      raw,
      () => "/tmp/omms.jsonc"
    );
    expect(built.config).toEqual(USER_PREFERENCES_DEFAULTS);
    expect(built.problems.map((p) => p.key)).toEqual([
      "userPreferences",
      "userPreferencesConfirmSessions",
      "userPreferencesTokenBudget",
      "userPreferencesGuard",
    ]);
    for (const problem of built.problems) {
      expect(problem.kind).toBe("value");
      expect(problem.message).not.toContain("secret-bad-switch");
      expect(problem.message).not.toContain("9999");
    }
  });

  test("applyProjectUserPreferences allows a project to turn the feature off, blocks turning it on, and ignores project budget/confirm/guard", () => {
    const logs: Array<{ message: string; data: Record<string, unknown> }> = [];
    const recordLog = (message: string, data: Record<string, unknown>) => {
      logs.push({ message, data });
    };

    // Project turns it off: kept without warning.
    const offOverrides: Record<string, unknown> = { userPreferences: false };
    applyProjectUserPreferences({ userPreferences: false }, offOverrides, "/repo", recordLog);
    expect(offOverrides).toEqual({ userPreferences: false });
    expect(logs).toEqual([]);

    // Project tries to turn it on and set global-only keys: all removed and logged without value text.
    const projectAttempt: Record<string, unknown> = {
      userPreferences: true,
      userPreferencesTokenBudget: 1500,
      userPreferencesConfirmSessions: 5,
      userPreferencesGuard: "strip",
    };
    const overrides = { ...projectAttempt };
    applyProjectUserPreferences(projectAttempt, overrides, "/repo", recordLog);
    expect(overrides).toEqual({});
    expect(logs.map((l) => l.data.key)).toEqual([
      "userPreferences",
      "userPreferencesConfirmSessions",
      "userPreferencesTokenBudget",
      "userPreferencesGuard",
    ]);
    for (const entry of logs) {
      expect(JSON.stringify(entry)).not.toContain("1500");
      expect(JSON.stringify(entry)).not.toContain("strip");
    }
  });
});

describe("user-preferences wired into config.ts", () => {
  const ommsDir = join(homedir(), ".omms");
  const configDir = join(homedir(), ".config", "omms");
  const globalConfigPath = join(configDir, "omms.jsonc");
  const registryPath = join(ommsDir, "spaces.json");
  let projectDir: string | undefined;

  afterEach(() => {
    rmSync(globalConfigPath, { force: true });
    rmSync(registryPath, { force: true });
    rmSync(join(ommsDir, "spaces"), { recursive: true, force: true });
    if (projectDir) {
      rmSync(projectDir, { recursive: true, force: true });
      projectDir = undefined;
    }
    initConfig("/nonexistent-project");
  });

  function writeGlobal(cfg: Record<string, unknown>) {
    mkdirSync(configDir, { recursive: true });
    writeFileSync(globalConfigPath, JSON.stringify(cfg), "utf8");
  }

  function writeProject(cfg: Record<string, unknown>): string {
    projectDir = mkdtempSync(join(tmpdir(), "omms-up-cfg-proj-"));
    mkdirSync(join(projectDir, ".opencode"), { recursive: true });
    writeFileSync(join(projectDir, ".opencode", "omms.jsonc"), JSON.stringify(cfg), "utf8");
    return projectDir;
  }

  test("validateGlobalConfig refuses invalid user-preferences values", () => {
    expect(() => validateGlobalConfig({ userPreferencesConfirmSessions: 1 })).toThrow(
      ConfigValueError
    );
    expect(() => validateGlobalConfig({ userPreferencesTokenBudget: 50 })).toThrow(
      ConfigValueError
    );
    expect(() => validateGlobalConfig({ userPreferencesGuard: "off" })).toThrow(ConfigValueError);
    expect(() => validateGlobalConfig({ userPreferences: "false" })).toThrow(ConfigValueError);

    expect(() =>
      validateGlobalConfig({
        userPreferences: true,
        userPreferencesConfirmSessions: 3,
        userPreferencesTokenBudget: 600,
        userPreferencesGuard: "strip",
      })
    ).not.toThrow();
  });

  test("initConfig records ConfigProblem on invalid global setting and falls back to default", () => {
    writeGlobal({ userPreferencesConfirmSessions: 1 });
    const dir = writeProject({});
    initConfig(dir);

    expect((CONFIG as Record<string, unknown>).userPreferencesConfirmSessions).toBe(2);
    expect(currentConfigProblems().some((p) => p.key === "userPreferencesConfirmSessions")).toBe(
      true
    );
  });

  test("initConfig lets a project turn userPreferences off, blocks turning it on, and ignores project budget", () => {
    writeGlobal({ userPreferences: true, userPreferencesTokenBudget: 500 });
    const offDir = writeProject({ userPreferences: false, userPreferencesTokenBudget: 1200 });
    initConfig(offDir);
    expect((CONFIG as Record<string, unknown>).userPreferences).toBe(false);
    expect((CONFIG as Record<string, unknown>).userPreferencesTokenBudget).toBe(500);

    rmSync(offDir, { recursive: true, force: true });
    writeGlobal({ userPreferences: false });
    const onDir = writeProject({ userPreferences: true });
    initConfig(onDir);
    expect((CONFIG as Record<string, unknown>).userPreferences).toBe(false);
  });

  test("space switch resets paths.ts cache even when a project sets a custom storagePath", () => {
    writeGlobal({});
    const dir = mkdtempSync(join(tmpdir(), "omms-up-custom-store-"));
    projectDir = dir;
    const customProjectStore = join(dir, "custom-store");
    mkdirSync(join(dir, ".opencode"), { recursive: true });
    writeFileSync(
      join(dir, ".opencode", "omms.jsonc"),
      JSON.stringify({ storagePath: customProjectStore }),
      "utf8"
    );

    initConfig(dir);
    expect(CONFIG.storagePath).toBe(customProjectStore);

    const beforeSwitch = resolveUserPreferencesPaths({
      ommsDir,
      globalConfig: getLastGoodGlobalFileConfig(),
    });
    expect(beforeSwitch.spaceId).toBe("default");
    expect(beforeSwitch.folder).not.toBe(customProjectStore);

    // Switch active space to Experiments while project storagePath stays pinned to customProjectStore.
    const expFolder = join(ommsDir, "spaces", "experiments");
    mkdirSync(expFolder, { recursive: true });
    writeFileSync(
      registryPath,
      JSON.stringify({
        version: 1,
        activeSpaceId: "experiments",
        spaces: [
          {
            id: "experiments",
            name: "Experiments",
            createdAt: "2026-12-14T00:00:00.000Z",
            archived: false,
          },
        ],
      }),
      "utf8"
    );

    refreshConfigIfChanged(dir);
    expect(CONFIG.storagePath).toBe(customProjectStore);

    const afterSwitch = resolveUserPreferencesPaths({
      ommsDir,
      globalConfig: getLastGoodGlobalFileConfig(),
    });
    expect(afterSwitch.spaceId).toBe("experiments");
    expect(afterSwitch.folder).toBe(expFolder);
  });
});
