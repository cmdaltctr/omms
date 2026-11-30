import type { CaptureSummaryProvider } from "../../core/host.js";
import type { ModelPort } from "../../core/profile-analysis.js";
import type { handleFinishedTurn } from "../../core/turn-outputs.js";
import type * as ConfigModule from "../../config.js";
import type { skillTurnRecorder } from "../skill-learning/settings-for.js";

export type HookConfig = typeof ConfigModule.CONFIG;
export type HookConfigModule = typeof ConfigModule &
  NonNullable<Parameters<typeof handleFinishedTurn>[2]["configModule"]> &
  Parameters<typeof skillTurnRecorder>[1];

export interface HookRuntime {
  getConfig: () => HookConfig;
  refreshConfigIfChanged: (directory: string) => boolean | void;
  configModule: HookConfigModule;
  selectExternalModels: () => Promise<{ capture: CaptureSummaryProvider; profile: ModelPort }>;
}

let activeHookRuntime: HookRuntime | null = null;

/** Register runtime dependencies supplied by the web server (or test harness). */
export function registerHookRuntime(runtime: HookRuntime | null): void {
  activeHookRuntime = runtime;
}

/** Read registered runtime dependencies for live HTTP hooks. */
export function getHookRuntime(): HookRuntime {
  if (!activeHookRuntime) {
    throw new Error("OMMS hook runtime is not registered");
  }
  return activeHookRuntime;
}

/** Shallow-clone per-request retrieval/capture config fields before async hook work. */
export function snapshotHookConfig(config: HookConfig): HookConfig {
  return {
    ...config,
    chatMessage: { ...config.chatMessage },
    compaction: { ...config.compaction },
  };
}
