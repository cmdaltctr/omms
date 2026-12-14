import type { ModelPort } from "../../core/profile-analysis.js";
import type { MemoryHost } from "../../shared/hosts.js";
import { ensureSessionBaseline, recordSessionBaseline } from "../user-preferences/changed-files.js";
import { createExternalPreferenceModel } from "../user-preferences/external-model.js";
import {
  readPreferenceInjection,
  resolveContextPreferenceInjection,
  type PreferenceInjectionResult,
} from "../user-preferences/injection.js";
import {
  runPreferenceLearningStep,
  type PreferenceModelInput,
  type UserPreferenceMessage,
} from "../user-preferences/learning-step.js";
import {
  resolveUserPreferencesPaths,
  type UserPreferencesPaths,
} from "../user-preferences/paths.js";
import { effectiveUserPreferencesSettings } from "../user-preferences/settings.js";
import { getHookRuntime, type HookConfig } from "./hook-runtime.js";

export { createExternalPreferenceModel };

/**
 * Shared user-preferences helpers for context-based hook hosts (D5, D7, D9).
 * Accepts `MemoryHost` everywhere without host-name comparisons or `CONFIG` imports.
 */

export function resolveHookPreferencesPaths(
  config?: Pick<HookConfig, "storagePath" | "skillStoragePath">
): UserPreferencesPaths {
  try {
    const runtime = getHookRuntime();
    const globalFile = runtime.configModule.getLastGoodGlobalFileConfig?.();
    if (globalFile) {
      return resolveUserPreferencesPaths({ globalConfig: globalFile });
    }
    const current = config ?? runtime.getConfig();
    const storagePath = current.skillStoragePath ?? current.storagePath;
    return resolveUserPreferencesPaths(
      typeof storagePath === "string" && storagePath ? { globalConfig: { storagePath } } : {}
    );
  } catch {
    const storagePath = config?.skillStoragePath ?? config?.storagePath;
    return resolveUserPreferencesPaths(
      typeof storagePath === "string" && storagePath ? { globalConfig: { storagePath } } : {}
    );
  }
}

export function isHookPreferenceLearningEnabled(config: HookConfig): boolean {
  return (
    effectiveUserPreferencesSettings(config).userPreferences &&
    Boolean(config.autoCaptureEnabled ?? true)
  );
}

/** Record a fresh changed-file baseline at session start when learning is enabled. Never throws. */
export async function recordHookSessionBaseline(
  host: MemoryHost,
  sessionId: string,
  cwd: string,
  config: HookConfig
): Promise<void> {
  if (!isHookPreferenceLearningEnabled(config)) return;
  try {
    await recordSessionBaseline({
      paths: resolveHookPreferencesPaths(config),
      host,
      sessionId,
      cwd,
      config: {
        userPreferences: true,
        autoCaptureEnabled: true,
      },
    });
  } catch {
    // Baseline failures must never break hook responses.
  }
}

/** Lazily record a changed-file baseline before Turn 1 if missing and learning is enabled. */
export async function ensureHookSessionBaseline(
  host: MemoryHost,
  sessionId: string,
  cwd: string,
  config: HookConfig
): Promise<void> {
  if (!isHookPreferenceLearningEnabled(config)) return;
  try {
    await ensureSessionBaseline({
      paths: resolveHookPreferencesPaths(config),
      host,
      sessionId,
      cwd,
      config: {
        userPreferences: true,
        autoCaptureEnabled: true,
      },
    });
  } catch {
    // Baseline failures must never break hook responses.
  }
}

export interface ResolveHookPreferenceBlockInput {
  host: MemoryHost;
  sessionId: string;
  config: HookConfig;
  compacted?: boolean;
  force?: boolean;
  cleared?: boolean;
  commit?: boolean;
}

/**
 * Resolve `<user-preferences>` injection for a main context-based hook session,
 * updating the bounded per-session fingerprint map unless `commit` is `false`.
 */
export function resolveHookPreferenceBlock(
  input: ResolveHookPreferenceBlockInput
): PreferenceInjectionResult | null {
  return resolveContextPreferenceInjection({
    host: input.host,
    sessionId: input.sessionId,
    config: input.config,
    paths: resolveHookPreferencesPaths(input.config),
    compacted: input.compacted,
    force: input.force,
    cleared: input.cleared,
    commit: input.commit,
  });
}

/**
 * Read the current `<user-preferences>` block for a subagent start without
 * reading or updating the parent session's fingerprint map.
 */
export function readHookSubagentPreferenceBlock(
  config: HookConfig
): PreferenceInjectionResult | null {
  if (!config.subagentMemory) return null;
  return readPreferenceInjection({
    config: { ...config, subagentMemory: true },
    isSubagent: true,
    paths: resolveHookPreferencesPaths(config),
  });
}

/** Combine non-empty context blocks in order, keeping `<user-preferences>` first. */
export function joinContextBlocks(...blocks: Array<string | null | undefined>): string {
  return blocks.filter((block): block is string => Boolean(block)).join("\n");
}

export interface LearnHookPreferencesInput {
  host: MemoryHost;
  sessionId: string;
  projectPath: string;
  messages: readonly UserPreferenceMessage[];
  config: HookConfig;
  liveReady: boolean;
  preferenceModel?: () => ModelPort | null | Promise<ModelPort | null>;
}

/** Run one shared preference-learning step for a hook capture turn. Never throws. */
export async function learnHookPreferences(input: LearnHookPreferencesInput): Promise<void> {
  if (!isHookPreferenceLearningEnabled(input.config)) return;
  const model: PreferenceModelInput = input.preferenceModel
    ? input.preferenceModel
    : input.liveReady
      ? () => createExternalPreferenceModel(input.config)
      : null;

  await runPreferenceLearningStep({
    host: input.host,
    sessionId: input.sessionId,
    projectPath: input.projectPath,
    messages: input.messages,
    model,
    config: input.config,
    paths: resolveHookPreferencesPaths(input.config),
  });
}
