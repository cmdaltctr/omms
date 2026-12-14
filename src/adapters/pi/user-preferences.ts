import type { ModelPort } from "../../core/profile-analysis.js";
import type { PiSessionEntry } from "../../importer/pi-conversation.js";
import { log } from "../../services/logger.js";
import {
  ensureSessionBaseline,
  recordSessionBaseline,
} from "../../services/user-preferences/changed-files.js";
import {
  readPreferenceInjection,
  type PreferenceInjectionConfig,
} from "../../services/user-preferences/injection.js";
import {
  runPreferenceLearningStep,
  type PreferenceLearningConfig,
  type PreferenceLearningResult,
  type UserPreferenceMessage,
} from "../../services/user-preferences/learning-step.js";
import {
  resolveUserPreferencesPaths,
  type ResolveUserPreferencesPathsOptions,
} from "../../services/user-preferences/paths.js";
import { effectiveUserPreferencesSettings } from "../../services/user-preferences/settings.js";

export interface PiPreferencesConfigModule {
  CONFIG: PreferenceLearningConfig & PreferenceInjectionConfig;
  refreshConfigIfChanged: (directory: string) => void;
  getLastGoodGlobalFileConfig?: () => { storagePath?: string };
}

export function piPreferencesPathsOptions(
  configModule: Pick<PiPreferencesConfigModule, "getLastGoodGlobalFileConfig">
): ResolveUserPreferencesPathsOptions {
  const globalConfig =
    typeof configModule.getLastGoodGlobalFileConfig === "function"
      ? configModule.getLastGoodGlobalFileConfig()
      : {};
  return { globalConfig };
}

function isLearningEnabled(config: PreferenceLearningConfig): boolean {
  return (
    effectiveUserPreferencesSettings(config).userPreferences && Boolean(config.autoCaptureEnabled)
  );
}

/** Ordered user messages from the active Pi session branch. */
export function extractPiUserMessages(entries: readonly PiSessionEntry[]): UserPreferenceMessage[] {
  const messages: UserPreferenceMessage[] = [];
  for (const entry of entries) {
    if (entry.type !== "message" || entry.message?.role !== "user" || !entry.id) continue;
    const content = entry.message.content;
    let text = "";
    if (typeof content === "string") {
      text = content;
    } else if (Array.isArray(content)) {
      text = content
        .filter((block) => block.type === "text" && typeof block.text === "string")
        .map((block) => block.text)
        .join("\n");
    }
    if (text.trim()) {
      messages.push({ id: entry.id, text });
    }
  }
  return messages;
}

/** Record a changed-file baseline on `session_start` when preference learning is on. */
export async function recordPiPreferenceBaseline(
  sessionId: string,
  directory: string,
  configModule: PiPreferencesConfigModule
): Promise<void> {
  if (!isLearningEnabled(configModule.CONFIG)) return;
  try {
    const paths = resolveUserPreferencesPaths(piPreferencesPathsOptions(configModule));
    await recordSessionBaseline({
      paths,
      host: "pi",
      sessionId,
      cwd: directory,
      config: { userPreferences: true, autoCaptureEnabled: true },
    });
  } catch (error) {
    log(
      "Pi preference baseline failed",
      { code: error instanceof Error ? error.name : "unknown" },
      "warn"
    );
  }
}

/** Lazily record a changed-file baseline before Turn 1 when missing and learning is on. */
export async function ensurePiPreferenceBaseline(
  sessionId: string,
  directory: string,
  configModule: PiPreferencesConfigModule
): Promise<void> {
  if (!isLearningEnabled(configModule.CONFIG)) return;
  try {
    const paths = resolveUserPreferencesPaths(piPreferencesPathsOptions(configModule));
    await ensureSessionBaseline({
      paths,
      host: "pi",
      sessionId,
      cwd: directory,
      config: { userPreferences: true, autoCaptureEnabled: true },
    });
  } catch (error) {
    log(
      "Pi lazy preference baseline failed",
      { code: error instanceof Error ? error.name : "unknown" },
      "warn"
    );
  }
}

export interface LearnPiPreferencesInput {
  sessionId: string;
  directory: string;
  entries: readonly PiSessionEntry[];
  model: () => ModelPort | null;
  configModule: PiPreferencesConfigModule;
}

/** Run the shared preference-learning step for a settled Pi turn. Never throws. */
export async function learnPiPreferences(
  input: LearnPiPreferencesInput
): Promise<PreferenceLearningResult> {
  input.configModule.refreshConfigIfChanged(input.directory);
  const configSnapshot: PreferenceLearningConfig = {
    ...input.configModule.CONFIG,
    autoCaptureEnabled: Boolean(input.configModule.CONFIG.autoCaptureEnabled),
  };
  if (!isLearningEnabled(configSnapshot)) {
    return { outcome: "disabled", processedCount: 0 };
  }
  return runPreferenceLearningStep({
    host: "pi",
    sessionId: input.sessionId,
    projectPath: input.directory,
    messages: extractPiUserMessages(input.entries),
    model: input.model,
    config: configSnapshot,
    pathsOptions: piPreferencesPathsOptions(input.configModule),
  });
}

/** Read the `<user-preferences>` block for Pi's `before_agent_start` hook. */
export function readPiPreferenceInjection(
  configModule: Pick<PiPreferencesConfigModule, "CONFIG" | "getLastGoodGlobalFileConfig">,
  isSubagent: boolean
): string | null {
  const result = readPreferenceInjection({
    config: {
      userPreferences: configModule.CONFIG.userPreferences,
      userPreferencesTokenBudget: configModule.CONFIG.userPreferencesTokenBudget,
      subagentMemory: configModule.CONFIG.subagentMemory !== false,
    },
    isSubagent,
    pathsOptions: piPreferencesPathsOptions(configModule),
  });
  return result?.text ?? null;
}

/** Combine Pi's base system prompt with `<user-preferences>` first and any retrieval sections after. */
export function combinePiSystemPrompt(
  baseSystemPrompt: string,
  preferencesBlock: string | null,
  retrievalExtra: string | null
): { systemPrompt: string } | undefined {
  if (!preferencesBlock && !retrievalExtra) return undefined;
  const withPreferences = preferencesBlock
    ? `${baseSystemPrompt}\n\n${preferencesBlock}`
    : baseSystemPrompt;
  return { systemPrompt: retrievalExtra ? withPreferences + retrievalExtra : withPreferences };
}
