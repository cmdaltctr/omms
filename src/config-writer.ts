import { createHash, randomUUID } from "node:crypto";
import { promises as fs, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { applyEdits, modify, parse, type ParseError } from "jsonc-parser";
import {
  getGlobalConfigSourcePath,
  getGlobalConfigWritePath,
  validateGlobalConfig,
} from "./config.js";
import { CONFIG_TEMPLATE } from "./config-template.js";
import { isValidClaudeConfigDir } from "./services/claude-folder.js";
import { ConfigValueError, describeJsoncError } from "./services/config-problems.js";
import { PAGE_KEYS as keys } from "./services/settings-editable-keys.js";
import {
  USER_PREFERENCES_DEFAULTS,
  userPreferencesFromFile,
} from "./services/user-preferences/settings.js";
import { missingSkillFolder } from "./services/skill-learning/skill-config.js";
import { KEYWORD_MODES } from "./utils/keyword-boost.js";
import { getMemoryLimitRule } from "./utils/memory-limits.js";
import { OPENING_CONTEXT_QUERY_MAX_LENGTH } from "./services/injection-options-config.js";
import { RERANKER_TIMEOUT_MAX_MS, RERANKER_TIMEOUT_MIN_MS } from "./services/request-timeouts.js";
import {
  checkMemorisationSettingsEdits,
  storedMemorisationSettings,
} from "./core/memorisation-settings.js";
import {
  isProfileLearningKey,
  isValidProfileLearningEdit,
  PROFILE_LEARNING_ACCEPTED,
  PROFILE_LEARNING_KEYS,
} from "./core/profile-learning/settings.js";

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

export { EMBEDDING_KEYS, PASSWORD_KEYS } from "./services/settings-editable-keys.js";

export const MEMORY_PROVIDERS = [
  "openai-chat",
  "openai-responses",
  "anthropic",
  "minimax",
  "orcarouter",
  "google-gemini",
];

/** The page may point `memoryApiKey` at a source, never store the key itself. */
export function isSecretReference(value: unknown): value is string {
  return (
    typeof value === "string" && /^(env:\/\/[A-Za-z_][A-Za-z0-9_]*|file:\/\/.+)$/.test(value.trim())
  );
}

/** Reranker and external API keys that a null edit removes, the same wire form as a limit reset. */
const OPTIONAL_KEYS = [
  "rerankerApiUrl",
  "rerankerModel",
  "rerankerApiKey",
  "rerankerMinScore",
  "memoryApiUrl",
  "memoryModel",
];
const URL_PATTERN = /^https?:\/\/\S+$/;
/** Other keys whose `null` edit removes them, so they follow the default again. */
const RESETTABLE_KEYS = [
  "keywordMode",
  "skillFolders",
  "openingContextQuery",
  "openingContext",
  "subagentMemory",
  "compaction.enabled",
  ...PROFILE_LEARNING_KEYS,
];
const QUERY_RULE = `openingContextQuery must be text of ${OPENING_CONTEXT_QUERY_MAX_LENGTH} characters or fewer`;

function userPreferencesAccepted(key: string, value: unknown): string | null {
  try {
    userPreferencesFromFile({ [key]: value === undefined ? null : value });
    return null;
  } catch (error) {
    return error instanceof ConfigValueError ? error.accepted : "a valid value";
  }
}

function isValidEdit(key: string, value: unknown): boolean {
  if (Object.hasOwn(USER_PREFERENCES_DEFAULTS, key)) {
    return userPreferencesAccepted(key, value) === null;
  }
  // Written only by the OpenRouter routing and Reasoning level routes; `undefined` removes the key.
  if (key === "memoryExtraParams" || key === "memoryExtraParams.provider") {
    return (
      value === undefined || (typeof value === "object" && value !== null && !Array.isArray(value))
    );
  }
  // The Reasoning level route: an object (`reasoning`, `thinking`) or text (`reasoning_effort`).
  if (key === "memoryExtraParams.reasoning" || key === "memoryExtraParams.thinking") {
    return (
      value === undefined || (typeof value === "object" && value !== null && !Array.isArray(value))
    );
  }
  if (key === "memoryExtraParams.reasoning_effort") {
    return value === undefined || typeof value === "string";
  }
  // `undefined` removes the key from the file. `null` is the wire form of
  // "reset to default", accepted for the memory limits and the optional reranker keys.
  const memoryLimit = getMemoryLimitRule(key);
  if (memoryLimit && value === null) return true;
  if (OPTIONAL_KEYS.includes(key) && value === null) return true;
  if (key === "memoryApiUrl") return typeof value === "string" && URL_PATTERN.test(value);
  if (key === "memory.defaultScope") return value === "project" || value === "all-projects";
  // skillFolders: null removes the key, so the default skill folders apply again.
  if (key === "skillFolders" && value === null) return true;
  // keywordMode: null removes the key, so the mode follows the default again.
  if (key === "keywordMode") return value === null || KEYWORD_MODES.includes(value as never);
  // The six profile learning settings: one accepted value, or null to remove the key.
  if (isProfileLearningKey(key)) return isValidProfileLearningEdit(key, value);
  if (key === "memorisationSizeUnit") return value === "characters" || value === "tokens";
  if (key === "memorisationRerank") return typeof value === "boolean";
  // The repeat, size and preset rules run in checkMemorisationSettingsEdits.
  if (key === "memorisationRepeat" || key === "memorisationMaxSize") return true;
  if (["memorisationShortSize", "memorisationMediumSize", "memorisationLongSize"].includes(key)) {
    return true;
  }
  // The opening context query: null removes it; an empty query means no opening search.
  if (key === "openingContextQuery") {
    return (
      value === null ||
      (typeof value === "string" && value.trim().length <= OPENING_CONTEXT_QUERY_MAX_LENGTH)
    );
  }
  // The five opt-in reranker keys (openspec retrieval-threshold-and-reranker).
  if (key === "rerankerEnabled") return typeof value === "boolean";
  if (key === "rerankerApiUrl") {
    return value === undefined || (typeof value === "string" && /^https?:\/\/\S+$/.test(value));
  }
  if (key === "rerankerModel") {
    return value === undefined || (typeof value === "string" && value.trim().length > 0);
  }
  if (key === "rerankerApiKey") {
    return value === undefined || isSecretReference(value);
  }
  if (key === "rerankerTimeoutMs") {
    return (
      typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= RERANKER_TIMEOUT_MIN_MS &&
      value <= RERANKER_TIMEOUT_MAX_MS
    );
  }
  if (key === "rerankerMinScore") {
    return value === undefined || (typeof value === "number" && Number.isFinite(value));
  }
  if (key === "embeddingApiUrl") {
    return value === undefined || (typeof value === "string" && /^https?:\/\/\S+$/.test(value));
  }
  if (key === "embeddingApiKey" || key === "webServerAuthPassword") {
    return value === undefined || isSecretReference(value);
  }
  if (key === "webServerAuthUsername") {
    return value === undefined || (typeof value === "string" && value.trim().length > 0);
  }
  if (key === "embeddingDimensions") {
    return Number.isInteger(value) && (value as number) > 0 && (value as number) <= 65536;
  }
  if (
    key === "captureTrace" ||
    key === "autoBackfill" ||
    key === "webServerAutoStart" ||
    key === "userProfileAutoCleanupEnabled" ||
    key === "skillLearning" ||
    key === "skillLearningRedact" ||
    key === "openingContext" ||
    key === "subagentMemory" ||
    key === "compaction.enabled" ||
    key === "autoCaptureEnabled" ||
    key === "chatMessage.enabled" ||
    key === "visibleRecall" ||
    key === "injectProfile" ||
    key === "autoDeleteOldMemories" ||
    key === "smartResolveAiFallback"
  ) {
    // The three memory injection switches take null too: it removes the key (reset to default).
    return typeof value === "boolean" || (value === null && RESETTABLE_KEYS.includes(key));
  }
  // Path rules are checked by the startup validation below; existence just after this check.
  if (key === "skillFolders") {
    return Array.isArray(value) && value.every((entry) => typeof entry === "string");
  }
  // Each automatic cleanup is paid for, so the page refuses an interval that would run one
  // after almost every learning pass. A hand edit of the file has no floor.
  if (key === "userProfileAutoCleanupInterval") {
    return Number.isSafeInteger(value) && (value as number) >= 50 && (value as number) <= 100000;
  }
  if (key.endsWith("RetentionDays")) return Number.isSafeInteger(value) && (value as number) >= 1;
  if (key === "captureRetryRetentionHours") {
    return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 720;
  }
  if (key === "memoryApiKey") return isSecretReference(value);
  if (key === "memoryProvider") return MEMORY_PROVIDERS.includes(value as string);
  // "auto", or an ISO 639 code (en, id, zh, fil).
  if (key === "autoCaptureLanguage")
    return typeof value === "string" && /^(auto|[a-z]{2,3})$/.test(value);
  // Entries are checked by the startup validation below.
  if (key === "importPathMaps" || key === "importIgnoredDirectories") return Array.isArray(value);
  // The memory limits share one validation rule set (similarityThreshold and
  // compaction.memoryLimit included; null means reset, handled above).
  if (memoryLimit) return memoryLimit.isValid(value);
  // An empty value clears the field.
  if (key === "claudeConfigDir") return isValidClaudeConfigDir(value);
  return typeof value === "string" && value.trim().length > 0;
}

export class ConfigConflictError extends Error {
  readonly status = 409;
  constructor() {
    super("Config changed. Reload settings and save again.");
  }
}

function digest(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

async function snapshot(path: string): Promise<{ content: string; revision: string }> {
  const content = await fs.readFile(path, "utf8");
  const stat = await fs.stat(path);
  return { content, revision: `${stat.mtimeMs}:${stat.size}:${digest(content)}` };
}
export function readGlobalConfigRevision(): string {
  const source = getGlobalConfigSourcePath();
  if (!source) return digest(CONFIG_TEMPLATE);
  // Synchronous read keeps the revision tied to the file shown by GET /settings.
  const content = readFileSync(source, "utf8");
  const stat = statSync(source);
  return `${stat.mtimeMs}:${stat.size}:${digest(content)}`;
}

let queue: Promise<void> = Promise.resolve();
let pending = 0;
let lastBaseRevision: string | undefined;
let lastWrittenRevision: string | undefined;

type WriteOptions = {
  /** A route that owns a separate set of keys passes it; the general save may not touch them. */
  only?: Set<string>;
  /**
   * Builds the edits from the config as read inside the save queue, against the
   * checked revision, so a read-modify-write cannot lose another save. Returning
   * no edits writes nothing. `edits` is then ignored.
   */
  derive?: (current: Record<string, unknown>) => Record<string, unknown>;
};

/** Refuse an edit to a key the caller may not write, or a value the key does not accept. */
function checkEdits(edits: Record<string, unknown>, options: WriteOptions): void {
  for (const [key, value] of Object.entries(edits)) {
    const allowed = options.only ? options.only.has(key) : keys.has(key);
    if (!allowed) throw new Error(`Setting ${key} cannot be edited here`);
    if (!isValidEdit(key, value)) {
      // Never echo the value: a rejected memoryApiKey may be a literal key.
      const memoryRule = getMemoryLimitRule(key);
      const rerankerAccepted: Record<string, string> = {
        rerankerEnabled: "boolean",
        rerankerApiUrl: "an http:// or https:// URL",
        memoryApiUrl: "an http:// or https:// URL",
        "memory.defaultScope": "project or all-projects",
        autoCleanupRetentionDays: "whole numbers of 1 or more",
        rerankerModel: "a non-empty string",
        rerankerTimeoutMs: `integers from ${RERANKER_TIMEOUT_MIN_MS} to ${RERANKER_TIMEOUT_MAX_MS}`,
        rerankerMinScore: "a finite number",
        keywordMode: KEYWORD_MODES.join(" or "),
        ...(isProfileLearningKey(key) ? { [key]: PROFILE_LEARNING_ACCEPTED[key] } : {}),
        ...(Object.hasOwn(USER_PREFERENCES_DEFAULTS, key)
          ? { [key]: userPreferencesAccepted(key, value) ?? "" }
          : {}),
      };
      throw new Error(
        ["memoryApiKey", "embeddingApiKey", "webServerAuthPassword", "rerankerApiKey"].includes(key)
          ? `${key} must be an env:// or file:// reference`
          : key === "openingContextQuery"
            ? QUERY_RULE
            : memoryRule
              ? `Invalid ${key} setting: accepted ${memoryRule.accepted}`
              : rerankerAccepted[key]
                ? `Invalid ${key} setting: accepted ${rerankerAccepted[key]}`
                : `Invalid ${key} setting`
      );
    }
    const missing =
      key === "skillFolders" && value !== null
        ? missingSkillFolder(value as string[], isFolder)
        : null;
    if (missing !== null) throw new Error(`Skill folder not found: ${missing}`);
  }
}

/** Write only page-editable keys; reject edits based on a stale config revision. */
export async function writeGlobalConfigKeys(
  edits: Record<string, unknown>,
  expectedRevision: string,
  options: WriteOptions = {}
): Promise<{ revision: string; migratedLegacy: boolean }> {
  if (!options.derive) {
    if (!edits || !Object.keys(edits).length) throw new Error("No settings to save");
    checkEdits(edits, options);
  }
  const wasQueued = pending > 0;
  pending++;
  const save = queue.then(async () => {
    const source = getGlobalConfigSourcePath();
    const target = getGlobalConfigWritePath();
    const original = source
      ? await snapshot(source)
      : { content: CONFIG_TEMPLATE, revision: digest(CONFIG_TEMPLATE) };
    if (
      original.revision !== expectedRevision &&
      !(
        wasQueued &&
        lastBaseRevision === expectedRevision &&
        lastWrittenRevision === original.revision
      )
    ) {
      throw new ConfigConflictError();
    }
    let content = original.content;
    const errors: ParseError[] = [];
    const current: unknown = parse(content, errors, { allowTrailingComma: true });
    if (errors.length || !current || typeof current !== "object" || Array.isArray(current)) {
      // Never overwrite a file this save could not read; name the place, never the text.
      const { line, column } = describeJsoncError(source ?? target, content, false);
      const where = line ? ` on line ${line}, column ${column}` : "";
      throw new Error(
        `Settings not saved: the config file has an error${where}. Fix the file, then save again.`
      );
    }
    const applied = options.derive ? options.derive(current as Record<string, unknown>) : edits;
    if (options.derive) {
      if (!Object.keys(applied).length) {
        return { revision: original.revision, migratedLegacy: false };
      }
      checkEdits(applied, options);
    }
    checkMemorisationSettingsEdits(
      applied,
      storedMemorisationSettings(current as Record<string, unknown>)
    );
    for (const [key, value] of Object.entries(applied)) {
      // A nested identifier maps to its JSONC leaf path, so compaction.enabled
      // writes the leaf, never a literal dotted key.
      const jsoncPath = (getMemoryLimitRule(key)?.path ?? key.split(".")) as string[];
      // null is the wire form of "reset to default": remove the key so the
      // value follows the default again (undefined removes in jsonc modify).
      const jsoncValue =
        value === null &&
        (getMemoryLimitRule(key) || OPTIONAL_KEYS.includes(key) || RESETTABLE_KEYS.includes(key))
          ? undefined
          : value;
      content = applyEdits(
        content,
        modify(content, jsoncPath, jsoncValue, {
          formattingOptions: { insertSpaces: true, tabSize: 2, eol: "\n" },
        })
      );
    }
    const parsed: unknown = parse(content, errors, { allowTrailingComma: true });
    if (errors.length) throw new Error("Config contains invalid JSONC");
    validateGlobalConfig(parsed, Object.keys(applied));
    if (source && (await snapshot(source)).revision !== original.revision) {
      throw new ConfigConflictError();
    }
    await fs.mkdir(dirname(target), { recursive: true });
    const temp = join(dirname(target), `.omms-${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temp, content, { mode: source ? (await fs.stat(source)).mode : 0o600 });
      await fs.rename(temp, target);
    } finally {
      await fs.rm(temp, { force: true });
    }
    const revision = (await snapshot(target)).revision;
    lastBaseRevision = expectedRevision;
    lastWrittenRevision = revision;
    return { revision, migratedLegacy: Boolean(source && source !== target) };
  });
  queue = save.then(
    () => {},
    () => {}
  );
  try {
    return await save;
  } finally {
    pending--;
  }
}
