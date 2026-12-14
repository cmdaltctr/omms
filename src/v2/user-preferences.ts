import type { Context } from "@opencode/plugin/promise/plugin";
import { opencodeSessionModelFor } from "../adapters/opencode/opencode-host.js";
import { loadOpencodeProvider } from "../adapters/opencode/opencode-provider-loader.js";
import { createOpencodePreferenceModel } from "../adapters/opencode/profile-model.js";
import type { OpencodeNotice } from "../adapters/opencode/toast.js";
import { isInternalPrompt } from "../adapters/opencode/user-prompt.js";
import * as configModule from "../config.js";
import type { ModelPort } from "../core/profile-analysis.js";
import {
  isExternalModelReady,
  resolveOpencodeHostModel,
} from "../services/ai/live-model-choice.js";
import { log } from "../services/logger.js";
import {
  ensureSessionBaseline,
  recordSessionBaseline,
} from "../services/user-preferences/changed-files.js";
import { readPreferenceInjection } from "../services/user-preferences/injection.js";
import {
  runPreferenceLearningStep,
  type PreferenceLearningConfig,
  type PreferenceLearningResult,
  type UserPreferenceMessage,
} from "../services/user-preferences/learning-step.js";
import {
  resolveUserPreferencesPaths,
  type ResolveUserPreferencesPathsOptions,
} from "../services/user-preferences/paths.js";
import { effectiveUserPreferencesSettings } from "../services/user-preferences/settings.js";

export function opencodePreferencesPathsOptions(): ResolveUserPreferencesPathsOptions {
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

/**
 * Extract ordered real user messages from `ctx.session.context`, skipping
 * `synthetic`, `system`, non-user entries and OMMS internal prompts.
 */
export function extractOpencodeUserMessages(messages: readonly unknown[]): UserPreferenceMessage[] {
  const extracted: UserPreferenceMessage[] = [];
  for (const raw of messages) {
    if (!raw || typeof raw !== "object") continue;
    const msg = raw as {
      id?: unknown;
      type?: unknown;
      text?: unknown;
      content?: unknown;
    };
    if (msg.type !== "user" || typeof msg.id !== "string" || !msg.id) continue;

    let text = "";
    if (typeof msg.text === "string") {
      text = msg.text;
    } else if (Array.isArray(msg.content)) {
      text = msg.content
        .filter(
          (part): part is { type: string; text: string } =>
            Boolean(part) &&
            typeof part === "object" &&
            (part as { type?: unknown }).type === "text" &&
            typeof (part as { text?: unknown }).text === "string"
        )
        .map((part) => part.text)
        .join("\n");
    }

    if (!text.trim() || isInternalPrompt(text)) continue;
    extracted.push({ id: msg.id, text });
  }
  return extracted;
}

/** Record a changed-file baseline on `session.created` when preference learning is on. */
export async function recordOpencodePreferenceBaseline(
  sessionID: string,
  directory: string
): Promise<void> {
  configModule.refreshConfigIfChanged(directory);
  if (!isLearningEnabled(configModule.CONFIG)) return;
  try {
    const paths = resolveUserPreferencesPaths(opencodePreferencesPathsOptions());
    await recordSessionBaseline({
      paths,
      host: "opencode",
      sessionId: sessionID,
      cwd: directory,
      config: { userPreferences: true, autoCaptureEnabled: true },
    });
  } catch (error) {
    log(
      "OpenCode preference baseline failed",
      { code: error instanceof Error ? error.name : "unknown" },
      "warn"
    );
  }
}

/** Lazily record a changed-file baseline before Turn 1 when missing and learning is on. */
export async function ensureOpencodePreferenceBaseline(
  sessionID: string,
  directory: string
): Promise<void> {
  if (!isLearningEnabled(configModule.CONFIG)) return;
  try {
    const paths = resolveUserPreferencesPaths(opencodePreferencesPathsOptions());
    await ensureSessionBaseline({
      paths,
      host: "opencode",
      sessionId: sessionID,
      cwd: directory,
      config: { userPreferences: true, autoCaptureEnabled: true },
    });
  } catch (error) {
    log(
      "OpenCode lazy preference baseline failed",
      { code: error instanceof Error ? error.name : "unknown" },
      "warn"
    );
  }
}

type OpencodeSessionReader = Pick<Context["session"], "context"> &
  Partial<Pick<Context["session"], "get">>;

async function readSettledOpencodeSessionModel(
  session: OpencodeSessionReader,
  sessionID: string
): Promise<{ providerID: string; modelID: string } | null> {
  const recorded = opencodeSessionModelFor(sessionID);
  if (recorded) return recorded;
  if (typeof session.get !== "function") return null;
  try {
    const info = (await session.get({ sessionID } as never)) as
      | {
          model?: { providerID?: unknown; id?: unknown; modelID?: unknown };
          data?: { model?: { providerID?: unknown; id?: unknown; modelID?: unknown } };
        }
      | undefined;
    const rawModel = info?.model ?? info?.data?.model;
    const providerID = typeof rawModel?.providerID === "string" ? rawModel.providerID.trim() : "";
    const modelID =
      typeof rawModel?.id === "string"
        ? rawModel.id.trim()
        : typeof rawModel?.modelID === "string"
          ? rawModel.modelID.trim()
          : "";
    return providerID && modelID ? { providerID, modelID } : null;
  } catch {
    return null;
  }
}

async function resolveOpencodePreferenceModel(
  session: OpencodeSessionReader,
  sessionID: string,
  notify?: (notice: OpencodeNotice) => void
): Promise<ModelPort | null> {
  const hostModel = resolveOpencodeHostModel(configModule.CONFIG);
  const externalReady = isExternalModelReady(configModule.CONFIG);
  if (!hostModel && !externalReady) {
    return null;
  }
  if (!hostModel) {
    return createOpencodePreferenceModel(notify);
  }
  const targetModel =
    hostModel.modelID === "inherit"
      ? await readSettledOpencodeSessionModel(session, sessionID)
      : hostModel;
  if (!targetModel) {
    return externalReady ? createOpencodePreferenceModel(notify, null) : null;
  }
  if (!externalReady) {
    const provider = await loadOpencodeProvider();
    if (!provider.getOpencodeHost()) {
      return null;
    }
  }
  return createOpencodePreferenceModel(notify, targetModel);
}

export interface LearnOpencodePreferencesInput {
  session: OpencodeSessionReader;
  sessionID: string;
  directory: string;
  notify?: (notice: OpencodeNotice) => void;
}

/** Run the shared preference-learning step for an idle OpenCode V2 session. Never throws. */
export async function learnOpencodePreferences(
  input: LearnOpencodePreferencesInput
): Promise<PreferenceLearningResult> {
  configModule.refreshConfigIfChanged(input.directory);
  const configSnapshot: PreferenceLearningConfig = {
    ...configModule.CONFIG,
    autoCaptureEnabled: Boolean(configModule.CONFIG.autoCaptureEnabled),
  };
  if (!isLearningEnabled(configSnapshot)) {
    return { outcome: "disabled", processedCount: 0 };
  }

  let rawMessages: readonly unknown[];
  try {
    const loaded = await input.session.context({ sessionID: input.sessionID } as never);
    rawMessages = Array.isArray(loaded) ? loaded : [];
  } catch (error) {
    log(
      "OpenCode preference session context read failed",
      { code: error instanceof Error ? error.name : "unknown" },
      "warn"
    );
    return { outcome: "failed", code: "context_read_failed", processedCount: 0 };
  }

  return runPreferenceLearningStep({
    host: "opencode",
    sessionId: input.sessionID,
    projectPath: input.directory,
    messages: extractOpencodeUserMessages(rawMessages),
    model: () => resolveOpencodePreferenceModel(input.session, input.sessionID, input.notify),
    config: configSnapshot,
    pathsOptions: opencodePreferencesPathsOptions(),
  });
}

/** Read the `<user-preferences>` block for OpenCode V2's `context` hook. */
export function readOpencodePreferenceInjection(
  directory: string,
  isSubagent: boolean
): string | null {
  configModule.refreshConfigIfChanged(directory);
  const result = readPreferenceInjection({
    config: {
      userPreferences: configModule.CONFIG.userPreferences,
      userPreferencesTokenBudget: configModule.CONFIG.userPreferencesTokenBudget,
      subagentMemory: configModule.CONFIG.subagentMemory !== false,
    },
    isSubagent,
    pathsOptions: opencodePreferencesPathsOptions(),
  });
  return result?.text ?? null;
}
