/**
 * User preferences settings parser and off-only project policy (D10).
 *
 * Pure module without a `CONFIG` import, following `skill-config.ts`.
 * Throws `ConfigValueError` so `buildTolerant` records a `ConfigProblem` and
 * `validateGlobalConfig` refuses invalid saves.
 */

import type { UserPreferencesGuardMode } from "../../core/user-preferences/guard.js";
import { ConfigValueError } from "../config-problems.js";

export interface UserPreferencesFileConfig {
  userPreferences?: unknown;
  userPreferencesConfirmSessions?: unknown;
  userPreferencesTokenBudget?: unknown;
  userPreferencesGuard?: unknown;
}

export interface UserPreferencesSettings {
  /** Learn and inject standing user preferences. On by default; a project can only turn it off. */
  userPreferences: boolean;
  /** Independent sessions required before a candidate becomes confirmed (2 to 10). Global only. */
  userPreferencesConfirmSessions: number;
  /** Maximum approximate token budget (`ceil(chars / 4)`) for `<user-preferences>` (100 to 2000). Global only. */
  userPreferencesTokenBudget: number;
  /** Contradiction guard mode: `full` or `strip`. Global only. */
  userPreferencesGuard: UserPreferencesGuardMode;
}

export const USER_PREFERENCES_CONFIRM_MIN = 2;
export const USER_PREFERENCES_CONFIRM_MAX = 10;
export const USER_PREFERENCES_BUDGET_MIN = 100;
export const USER_PREFERENCES_BUDGET_MAX = 2000;
export const USER_PREFERENCES_GUARD_VALUES = ["full", "strip"] as const;

export const USER_PREFERENCES_DEFAULTS: Readonly<UserPreferencesSettings> = {
  userPreferences: true,
  userPreferencesConfirmSessions: 2,
  userPreferencesTokenBudget: 400,
  userPreferencesGuard: "full",
};

const GLOBAL_ONLY_KEYS = [
  "userPreferencesConfirmSessions",
  "userPreferencesTokenBudget",
  "userPreferencesGuard",
] as const;

type FileConfigWithKeys = UserPreferencesFileConfig & object;

function parseSwitch(container: FileConfigWithKeys): boolean {
  if (!Object.hasOwn(container, "userPreferences") || container.userPreferences === undefined) {
    return USER_PREFERENCES_DEFAULTS.userPreferences;
  }
  if (typeof container.userPreferences !== "boolean") {
    throw new ConfigValueError("userPreferences", "true, false");
  }
  return container.userPreferences;
}

function parseBoundedInteger(
  container: FileConfigWithKeys,
  key: "userPreferencesConfirmSessions" | "userPreferencesTokenBudget",
  min: number,
  max: number,
  fallback: number
): number {
  if (!Object.hasOwn(container, key) || container[key] === undefined) {
    return fallback;
  }
  const value = container[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new ConfigValueError(key, `whole numbers from ${min} to ${max}`);
  }
  return value;
}

function parseGuard(container: FileConfigWithKeys): UserPreferencesGuardMode {
  if (
    !Object.hasOwn(container, "userPreferencesGuard") ||
    container.userPreferencesGuard === undefined
  ) {
    return USER_PREFERENCES_DEFAULTS.userPreferencesGuard;
  }
  const value = container.userPreferencesGuard;
  if (value !== "full" && value !== "strip") {
    throw new ConfigValueError("userPreferencesGuard", USER_PREFERENCES_GUARD_VALUES.join(", "));
  }
  return value;
}

/** Parse and validate the four user-preferences settings from a file config. */
export function userPreferencesFromFile(fileConfig: FileConfigWithKeys): UserPreferencesSettings {
  return {
    userPreferences: parseSwitch(fileConfig),
    userPreferencesConfirmSessions: parseBoundedInteger(
      fileConfig,
      "userPreferencesConfirmSessions",
      USER_PREFERENCES_CONFIRM_MIN,
      USER_PREFERENCES_CONFIRM_MAX,
      USER_PREFERENCES_DEFAULTS.userPreferencesConfirmSessions
    ),
    userPreferencesTokenBudget: parseBoundedInteger(
      fileConfig,
      "userPreferencesTokenBudget",
      USER_PREFERENCES_BUDGET_MIN,
      USER_PREFERENCES_BUDGET_MAX,
      USER_PREFERENCES_DEFAULTS.userPreferencesTokenBudget
    ),
    userPreferencesGuard: parseGuard(fileConfig),
  };
}

/** Fill defaults safely when callers receive a partial `CONFIG` stub in tests. */
export function effectiveUserPreferencesSettings(
  config: Partial<UserPreferencesSettings>
): UserPreferencesSettings {
  return {
    userPreferences: config.userPreferences ?? USER_PREFERENCES_DEFAULTS.userPreferences,
    userPreferencesConfirmSessions:
      config.userPreferencesConfirmSessions ??
      USER_PREFERENCES_DEFAULTS.userPreferencesConfirmSessions,
    userPreferencesTokenBudget:
      config.userPreferencesTokenBudget ?? USER_PREFERENCES_DEFAULTS.userPreferencesTokenBudget,
    userPreferencesGuard:
      config.userPreferencesGuard ?? USER_PREFERENCES_DEFAULTS.userPreferencesGuard,
  };
}

/**
 * Apply off-only project policy: a project config may only set `userPreferences`
 * to `false`. Turning it on or setting any of the three global-only keys is
 * dropped and logged by key name without config value text.
 */
export function applyProjectUserPreferences(
  project: FileConfigWithKeys,
  overrides: FileConfigWithKeys,
  directory: string,
  log: (message: string, data: { key: string; directory: string }) => void
): void {
  if (project.userPreferences !== false) {
    delete overrides.userPreferences;
    if (project.userPreferences === true) {
      log("Project config cannot turn on userPreferences; the value was ignored", {
        key: "userPreferences",
        directory,
      });
    } else if (Object.hasOwn(project, "userPreferences") && project.userPreferences !== undefined) {
      log(
        "Project config cannot set userPreferences to a value other than false; the value was ignored",
        {
          key: "userPreferences",
          directory,
        }
      );
    }
  }
  for (const key of GLOBAL_ONLY_KEYS) {
    if (Object.hasOwn(project, key)) {
      delete overrides[key];
      log("Project config cannot set global-only setting; the value was ignored", {
        key,
        directory,
      });
    }
  }
}
