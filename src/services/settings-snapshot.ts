import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse, type ParseError } from "jsonc-parser";
import { hasUnexpiredApiToken } from "./api-tokens.js";
import { resolveClaudeFolder } from "./claude-folder.js";
import {
  currentConfigProblems,
  describeJsoncError,
  type ConfigProblem,
} from "./config-problems.js";
import { readGlobalConfigRevision } from "../config-writer.js";
import { REASONING_KEYS } from "../shared/model-reasoning.js";
import { resolveSecretValue } from "./secret-resolver.js";
import { injectionOptionsFromFile } from "./injection-options-config.js";
import { getMemoryLimitRule, MEMORY_LIMIT_SETTINGS } from "../utils/memory-limits.js";
import { isExternalModelReady, liveModelStatuses } from "./ai/live-model-choice.js";
import {
  USER_PREFERENCES_DEFAULTS,
  userPreferencesFromFile,
  type UserPreferencesSettings,
} from "./user-preferences/settings.js";

/**
 * The config module as the snapshot reads it. The caller passes the live module and the
 * snapshot reads `CONFIG` from it on each call, because a reload replaces that object.
 */
export type SnapshotConfigModule = Pick<
  typeof import("../config.js"),
  "CONFIG" | "getGlobalConfigSourcePath" | "getLastGoodGlobalFileConfig"
>;

const editable = [
  "opencodeProvider",
  "opencodeModel",
  "piProvider",
  "piModel",
  "captureTrace",
  "captureTraceRetentionDays",
  "captureAttemptRetentionDays",
  "captureRetryRetentionHours",
  "autoBackfill",
  "opencodeBackfillModel",
  "piBackfillModel",
  "webServerAutoStart",
  "userProfileAutoCleanupEnabled",
  "userProfileAutoCleanupInterval",
  "memoryProvider",
  "memoryApiUrl",
  "memoryModel",
  "importPathMaps",
  "importIgnoredDirectories",
  "smartResolveAiFallback",
  "claudeConfigDir",
  "autoCaptureLanguage",
  "rerankerEnabled",
  "rerankerApiUrl",
  "rerankerModel",
  "rerankerTimeoutMs",
  "rerankerMinScore",
  "keywordMode",
  "skillLearning",
  "skillLearningRedact",
  "skillFolders",
  "openingContext",
  "openingContextQuery",
  "subagentMemory",
  "compaction.enabled",
  "memorisationRepeat",
  "memorisationMaxSize",
  "memorisationSizeUnit",
  "memorisationRerank",
  "memorisationShortSize",
  "memorisationMediumSize",
  "memorisationLongSize",
  "userProfileWithoutEmail",
  "userProfileDecayBeforeMerge",
  "userProfilePromptDetail",
  "userProfileValidationEnabled",
  "showUserProfileToasts",
  "userProfileDuringCatchUp",
  "autoCaptureEnabled",
  "chatMessage.enabled",
  "visibleRecall",
  "injectProfile",
  "memory.defaultScope",
  "autoDeleteOldMemories",
  "autoCleanupRetentionDays",
  "userPreferences",
  "userPreferencesConfirmSessions",
  "userPreferencesTokenBudget",
  "userPreferencesGuard",
  ...MEMORY_LIMIT_SETTINGS,
] as const;

/**
 * The memory injection settings (change align-recall-host-parity). They are
 * global-only on the page, so each shows the global file's value read with the
 * runtime rules, never the runtime value, which can hold a project's.
 */
const injectionKeys = ["openingContext", "openingContextQuery", "subagentMemory"] as const;

const userPreferencesKeys = [
  "userPreferences",
  "userPreferencesConfirmSessions",
  "userPreferencesTokenBudget",
  "userPreferencesGuard",
] as const satisfies readonly (keyof UserPreferencesSettings)[];

function tolerantUserPreferencesFromFile(fileConfig: Record<string, unknown>): {
  values: UserPreferencesSettings;
  validInGlobal: Set<keyof UserPreferencesSettings>;
} {
  const values: Record<string, unknown> = { ...USER_PREFERENCES_DEFAULTS };
  const validInGlobal = new Set<keyof UserPreferencesSettings>();
  for (const key of userPreferencesKeys) {
    if (!Object.hasOwn(fileConfig, key) || fileConfig[key] === undefined) continue;
    try {
      values[key] = userPreferencesFromFile({ [key]: fileConfig[key] })[key];
      validInGlobal.add(key);
    } catch {
      values[key] = USER_PREFERENCES_DEFAULTS[key];
    }
  }
  return { values: values as unknown as UserPreferencesSettings, validInGlobal };
}

/** Defaults of the nested keys, as `DEFAULTS` in src/config.ts sets them. */
const NESTED_DEFAULTS: Record<string, unknown> = {
  "compaction.enabled": true,
  "chatMessage.enabled": true,
  "memory.defaultScope": "project",
};

/** Keys a project config cannot override, so the page always shows the global value. */
const globalOnly = [
  "captureRetryRetentionHours",
  "autoBackfill",
  "opencodeBackfillModel",
  "piBackfillModel",
  "webServerAutoStart",
  "userProfileAutoCleanupEnabled",
  "userProfileAutoCleanupInterval",
  "memoryProvider",
  "memoryApiUrl",
  "importPathMaps",
  "importIgnoredDirectories",
  "smartResolveAiFallback",
  "claudeConfigDir",
  "rerankerEnabled",
  "rerankerApiUrl",
  "rerankerModel",
  "rerankerApiKey",
  "rerankerTimeoutMs",
  "rerankerMinScore",
  "skillLearningRedact",
  "skillFolders",
  "memorisationRepeat",
  "memorisationMaxSize",
  "memorisationSizeUnit",
  "memorisationRerank",
  "memorisationShortSize",
  "memorisationMediumSize",
  "memorisationLongSize",
  "userProfileWithoutEmail",
  "userProfileDecayBeforeMerge",
  "userProfilePromptDetail",
  "userProfileValidationEnabled",
  "showUserProfileToasts",
  "userProfileDuringCatchUp",
  "autoDeleteOldMemories",
  "userPreferencesConfirmSessions",
  "userPreferencesTokenBudget",
  "userPreferencesGuard",
];

/** A file that cannot be read gives no values and one problem with its line, never its text. */
function readSettingsFile(
  path: string | undefined,
  found: ConfigProblem[]
): Record<string, unknown> {
  if (!path) return {};
  let content: string | undefined;
  try {
    content = readFileSync(path, "utf8");
    const errors: ParseError[] = [];
    const result: unknown = parse(content, errors, { allowTrailingComma: true });
    if (!errors.length && result && typeof result === "object" && !Array.isArray(result)) {
      return result as Record<string, unknown>;
    }
  } catch {
    // Unreadable: reported below like a syntax error.
  }
  found.push(describeJsoncError(path, content, false));
  return {};
}

function projectFile(directory: string): string | undefined {
  return ["omms.jsonc", "omms.json", "opencode-mem.jsonc", "opencode-mem.json"]
    .map((name) => join(directory, ".opencode", name))
    .find((path) => existsSync(path));
}

/**
 * Snapshot entry for a nested setting (compaction.enabled).
 * The runtime merge is shallow, so a project object replaces the global one:
 * a missing leaf means the default even when the global file sets a value, and
 * the source must not be inferred from dotted-key presence alone.
 */
function nestedSetting(
  path: readonly string[],
  defaultValue: unknown,
  global: Record<string, unknown>,
  project: Record<string, unknown>
) {
  const parent = path[0]!;
  const leaf = path[1]!;
  const container = (source: Record<string, unknown>): Record<string, unknown> | undefined => {
    const raw = source[parent];
    return raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : undefined;
  };
  const projectHasParent = Object.hasOwn(project, parent);
  const effective = projectHasParent ? container(project) : container(global);
  const globalContainer = container(global);
  const hasValue = effective !== undefined && Object.hasOwn(effective, leaf);
  const hasGlobal = globalContainer !== undefined && Object.hasOwn(globalContainer, leaf);
  return {
    value: hasValue ? effective![leaf] : defaultValue,
    source: hasValue ? (projectHasParent ? "project" : "global") : "default",
    globalValue: hasGlobal ? globalContainer![leaf] : defaultValue,
    default: defaultValue,
    // Whether the leaf exists in the global file: the Reset action needs it.
    hasGlobal,
  };
}

const plainObject = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

export function getSettingsSnapshot(directory: string, config: SnapshotConfigModule) {
  const { CONFIG } = config;
  const fileProblems: ConfigProblem[] = [];
  const read = readSettingsFile(config.getGlobalConfigSourcePath(), fileProblems);
  // The writer refuses to save over a global file it cannot read.
  const readOnly = fileProblems.length > 0;
  // While the file is broken the page shows the last good file, which this process still uses,
  // so no row claims a default the host does not use.
  const global = readOnly
    ? (config.getLastGoodGlobalFileConfig() as Record<string, unknown>)
    : read;
  const project = readSettingsFile(projectFile(directory), fileProblems);
  // Files were just read here; the last load's value problems still apply.
  const problems = [
    ...fileProblems,
    ...currentConfigProblems().filter((problem) => problem.kind !== "parse"),
  ];
  // Dotted identifiers (compaction.enabled) are resolved by the nested rule
  // above, so the runtime lookup only handles flat keys.
  const runtime = CONFIG as unknown as Record<string, unknown>;
  const injection = injectionOptionsFromFile(global);
  const injectionDefaults = injectionOptionsFromFile({});
  const userPrefsGlobal = tolerantUserPreferencesFromFile(global);
  const settings = Object.fromEntries(
    editable.map((key) => {
      const limitRule = getMemoryLimitRule(key);
      if (limitRule && limitRule.path.length > 1) {
        return [key, nestedSetting(limitRule.path, limitRule.default, global, project)];
      }
      if (key in NESTED_DEFAULTS) {
        const nested = nestedSetting(key.split("."), NESTED_DEFAULTS[key], global, project);
        return [key, nested];
      }
      const injectionKey = injectionKeys.find((name) => name === key);
      if (injectionKey) {
        const hasGlobal = Object.hasOwn(global, key);
        return [
          key,
          {
            value: injection[injectionKey],
            source: hasGlobal ? "global" : "default",
            globalValue: injection[injectionKey],
            default: injectionDefaults[injectionKey],
            hasGlobal,
          },
        ];
      }
      const userPrefKey = userPreferencesKeys.find((name) => name === key);
      if (userPrefKey) {
        const projectTurnsOff =
          userPrefKey === "userPreferences" &&
          Object.hasOwn(project, "userPreferences") &&
          project.userPreferences === false;
        const globalVal = userPrefsGlobal.values[userPrefKey];
        const hasGlobal = Object.hasOwn(global, userPrefKey);
        return [
          key,
          {
            value: projectTurnsOff ? false : globalVal,
            source: projectTurnsOff
              ? "project"
              : userPrefsGlobal.validInGlobal.has(userPrefKey)
                ? "global"
                : "default",
            globalValue: globalVal,
            default: USER_PREFERENCES_DEFAULTS[userPrefKey],
            hasGlobal,
          },
        ];
      }
      const projectOverrides =
        Object.hasOwn(project, key) &&
        // A project may turn these off, never on.
        (key === "captureTrace" || key === "skillLearning" || key === "visibleRecall"
          ? project[key] === false
          : !key.endsWith("RetentionDays") && !globalOnly.includes(key));
      const source = projectOverrides
        ? "project"
        : Object.hasOwn(global, key)
          ? "global"
          : "default";
      const value = projectOverrides ? project[key] : (global[key] ?? runtime[key]);
      // The six memory limits also carry their documented default for the UI;
      // similarityThreshold's default follows the active embedder. hasGlobal
      // tells the Reset action whether the key exists in the global file.
      const ruleDefault = limitRule?.defaultFor?.(CONFIG.embeddingModel) ?? limitRule?.default;
      return [
        key,
        limitRule
          ? {
              value,
              source,
              globalValue: global[key] ?? ruleDefault,
              default: ruleDefault,
              hasGlobal: Object.hasOwn(global, key),
            }
          : { value, source, globalValue: global[key] ?? runtime[key] },
      ];
    })
  );
  const secrets = Object.fromEntries(
    [
      "memoryApiKey",
      "embeddingApiKey",
      "webServerApiToken",
      "webServerAuthPassword",
      "rerankerApiKey",
    ].map((key) => {
      const raw = global[key];
      const source =
        typeof raw === "string"
          ? raw.startsWith("env://")
            ? "env"
            : raw.startsWith("file://")
              ? "file"
              : "literal"
          : null;
      return [
        key,
        {
          set: typeof raw === "string" && raw.length > 0,
          source,
          // The variable name or file path, never a literal value.
          reference: memoryKeyStatus(raw, CONFIG.memoryApiKey).reference,
          // These keys resolve when the web app uses them, so check here; the value is not returned.
          ...(key === "rerankerApiKey" || key === "embeddingApiKey"
            ? { resolvesInWebApp: keyResolves(raw) }
            : {}),
        },
      ];
    })
  );
  const claudeSetting = global.claudeConfigDir ?? CONFIG.claudeConfigDir;
  const claude = resolveClaudeFolder(typeof claudeSetting === "string" ? claudeSetting : "");
  const claudeRoot = join(claude.folder, "projects");
  return {
    revision: readGlobalConfigRevision(),
    problems,
    readOnly,
    // "last-good": the values come from the last file OMMS could read, not the broken one.
    valuesFrom: readOnly ? "last-good" : "file",
    settings,
    secrets,
    fallback: { model: CONFIG.memoryModel ?? null, configured: isExternalModelReady(CONFIG) },
    externalKey: memoryKeyStatus(global.memoryApiKey, CONFIG.memoryApiKey),
    // The OpenRouter routing card reads the saved `provider` object of memoryExtraParams.
    openrouterProvider: plainObject(plainObject(global.memoryExtraParams)?.provider),
    // The Reasoning level control reads only the reasoning members of memoryExtraParams.
    memoryReasoning: Object.fromEntries(
      REASONING_KEYS.flatMap((key) => {
        const value = plainObject(global.memoryExtraParams)?.[key];
        return value === undefined ? [] : [[key, value]];
      })
    ),
    // Claude Code capture uses the external API only; its `issues` name each missing setting.
    effective: liveModelStatuses(CONFIG),
    // The folder Claude Code capture and import read; the check never reads transcripts.
    claudeFolder: { root: claudeRoot, source: claude.source, exists: existsSync(claudeRoot) },
    // What the Keys and access card needs to mark each credential; no secret values.
    access: {
      host: CONFIG.webServerHost,
      authEnabled: Boolean(CONFIG.webServerAuthPassword),
      authUsername: CONFIG.webServerAuthUsername ?? null,
      tokenAvailable: hasUnexpiredApiToken(),
      embeddingApiUrl: CONFIG.embeddingApiUrl ?? null,
      // The config key is imported once, then no longer read.
      configTokenIgnored:
        typeof global.webServerApiToken === "string" && global.webServerApiToken !== "",
    },
  };
}

/**
 * Where `memoryApiKey` comes from and whether it resolves in this web
 * server's own process. The key value itself is never returned.
 */
export function memoryKeyStatus(raw: unknown, resolved: unknown) {
  const source =
    typeof raw !== "string" || !raw
      ? null
      : raw.startsWith("env://")
        ? "env"
        : raw.startsWith("file://")
          ? "file"
          : "literal";
  return {
    source,
    reference:
      source === "env"
        ? (raw as string).slice("env://".length)
        : source === "file"
          ? (raw as string).slice("file://".length)
          : null,
    resolvesInWebApp: Boolean(resolved),
    warning:
      source === "env"
        ? "A login web app does not see variables set only in a shell profile; a key file works everywhere."
        : null,
  };
}

/** True when a key setting resolves to a value in this web server's own process. */
export function keyResolves(raw: unknown): boolean {
  if (typeof raw !== "string" || !raw) return false;
  try {
    return Boolean(resolveSecretValue(raw));
  } catch {
    return false;
  }
}
