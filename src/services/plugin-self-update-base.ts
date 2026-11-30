import { availableUpdate, latestNpmVersion } from "./update-check.js";

/** Shared retry cooldown for Claude Code and Antigravity plugin self-updates. */
export const PLUGIN_SELF_UPDATE_RETRY_MS = 30 * 60 * 1000;

export type BasePluginSelfUpdateCode =
  | "started"
  | "current"
  | "recent"
  | "disabled"
  | "no-plugin"
  | "unreadable-plugin"
  | "unreachable"
  | "spawn-failed";

export interface PluginSelfUpdateRunnerDeps<ExtraCode extends string = never> {
  enabled: boolean;
  pluginRoot: string | undefined;
  logLabel: string;
  loggedCodes?: readonly (BasePluginSelfUpdateCode | ExtraCode)[];
  readPluginVersion: (root: string) => string;
  fetch: typeof fetch;
  now: () => number;
  readMarker: () => { version: string; startedAt: number } | null;
  writeMarker: (value: { version: string; startedAt: number }) => void;
  /** Optional host-specific prerequisite check before spawning (e.g. missing `agy` binary). */
  beforeSpawn?: () => { command: string; args: string[] } | { errorCode: ExtraCode };
  spawnDetached: (command: string, args: string[]) => void;
  /** Write marker after spawn (or before for adapters that preserve marker on spawn failure). */
  writeMarkerAfterSpawn?: boolean;
  log: (message: string, data: Record<string, unknown>) => void | Promise<void>;
}

/** Evaluate update eligibility, run detached update command, write marker safely, and log outcomes. */
export async function runPluginSelfUpdate<ExtraCode extends string = never>(
  deps: PluginSelfUpdateRunnerDeps<ExtraCode>
): Promise<BasePluginSelfUpdateCode | ExtraCode> {
  const outcome = await decideUpdate(deps);
  const logged = deps.loggedCodes ?? (["started", "spawn-failed"] as const);
  if (logged.includes(outcome.code)) {
    await deps.log(deps.logLabel, {
      code: outcome.code,
      plugin: outcome.plugin,
      latest: outcome.latest,
    });
  }
  return outcome.code;
}

async function decideUpdate<ExtraCode extends string>(
  deps: PluginSelfUpdateRunnerDeps<ExtraCode>
): Promise<{
  code: BasePluginSelfUpdateCode | ExtraCode;
  plugin?: string;
  latest?: string;
}> {
  if (!deps.enabled) return { code: "disabled" };
  if (!deps.pluginRoot) return { code: "no-plugin" };
  let plugin: string;
  try {
    plugin = deps.readPluginVersion(deps.pluginRoot);
  } catch {
    return { code: "unreadable-plugin" };
  }
  const latest = await latestNpmVersion(deps.fetch);
  if (latest === null) return { code: "unreachable" };
  const newer = availableUpdate(plugin, latest);
  if (!newer) return { code: "current" };

  const marker = deps.readMarker();
  const now = deps.now();
  if (marker?.version === newer && now - marker.startedAt <= PLUGIN_SELF_UPDATE_RETRY_MS) {
    return { code: "recent" };
  }
  const spec = deps.beforeSpawn?.();
  if (!spec) {
    return { code: "spawn-failed", plugin, latest: newer };
  }
  if ("errorCode" in spec) {
    return { code: spec.errorCode, plugin, latest: newer };
  }
  if (!deps.writeMarkerAfterSpawn) {
    try {
      deps.writeMarker({ version: newer, startedAt: now });
    } catch {
      // Never fail update hook if marker directory/file is read-only.
    }
  }
  try {
    deps.spawnDetached(spec.command, spec.args);
  } catch {
    return { code: "spawn-failed", plugin, latest: newer };
  }
  if (deps.writeMarkerAfterSpawn) {
    try {
      deps.writeMarker({ version: newer, startedAt: now });
    } catch {
      // Never fail update hook if marker directory/file is read-only.
    }
  }
  return { code: "started", plugin, latest: newer };
}
