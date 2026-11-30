import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { findProgram } from "../../services/find-program.js";
import { writeMarkerFile } from "../../services/host-self-update.js";
import {
  PLUGIN_SELF_UPDATE_RETRY_MS,
  runPluginSelfUpdate,
  type BasePluginSelfUpdateCode,
} from "../../services/plugin-self-update-base.js";

// `agy` updates Marketplace plugins only. A plugin installed from GitHub is a git
// clone that nothing updates. At session start OMMS compares the plugin with npm
// `latest` and, when it is older, reinstalls it from the `stable` branch in the
// background. The new copy loads in the next conversation.

/** A second session does not start another update for the same release within this time. */
export const SELF_UPDATE_RETRY_MS = PLUGIN_SELF_UPDATE_RETRY_MS;

/** The release channel: the `stable` branch moves only after a release is approved on npm. */
export const STABLE_INSTALL_URL = "https://github.com/cmdaltctr/omms/tree/stable";

const MANIFEST = join(".antigravity-plugin", "plugin.json");

export type PluginSelfUpdateCode = BasePluginSelfUpdateCode | "no-agy";

export interface PluginSelfUpdateDeps {
  /** False when `OMMS_DISABLE_UPDATE_CHECK` is `1`. */
  enabled: boolean;
  /** The plugin root folder; undefined outside an Antigravity plugin. */
  pluginRoot: string | undefined;
  readPluginVersion: (root: string) => string;
  fetch: typeof fetch;
  now: () => number;
  readMarker: () => { version: string; startedAt: number } | null;
  writeMarker: (value: { version: string; startedAt: number }) => void;
  /** The full path of `agy` on `PATH`, or null. */
  findAgy: () => string | null;
  /** Start a process that outlives this hook. */
  spawnDetached: (command: string, args: string[]) => void;
  log: (message: string, data: Record<string, unknown>) => void | Promise<void>;
}

const LOGGED: readonly PluginSelfUpdateCode[] = ["started", "spawn-failed", "no-agy"];

/** Start a background plugin reinstall when npm has a newer release. Never throws. */
export function startPluginSelfUpdate(deps: PluginSelfUpdateDeps): Promise<PluginSelfUpdateCode> {
  return runPluginSelfUpdate<"no-agy">({
    enabled: deps.enabled,
    pluginRoot: deps.pluginRoot,
    logLabel: "Antigravity plugin self-update",
    loggedCodes: LOGGED,
    readPluginVersion: deps.readPluginVersion,
    fetch: deps.fetch,
    now: deps.now,
    readMarker: deps.readMarker,
    writeMarker: deps.writeMarker,
    beforeSpawn: () => {
      const agy = deps.findAgy();
      return agy
        ? { command: agy, args: ["plugin", "install", STABLE_INSTALL_URL] }
        : { errorCode: "no-agy" };
    },
    spawnDetached: deps.spawnDetached,
    writeMarkerAfterSpawn: true,
    log: deps.log,
  });
}

/**
 * The plugin root. Antigravity exports `PLUGIN_ROOT` to plugin hook commands and runs
 * them from the plugin folder. The working folder counts only when it holds the manifest.
 */
export function resolvePluginRoot(
  env: NodeJS.ProcessEnv,
  cwd: string,
  exists: (path: string) => boolean = existsSync
): string | undefined {
  if (env.PLUGIN_ROOT) return env.PLUGIN_ROOT;
  return exists(join(cwd, MANIFEST)) ? cwd : undefined;
}

/** Production inputs: the real plugin manifest, npm, and a marker file in ~/.omms. */
export function pluginSelfUpdateDeps(
  log: PluginSelfUpdateDeps["log"],
  env: NodeJS.ProcessEnv = process.env
): PluginSelfUpdateDeps {
  const markerPath = join(homedir(), ".omms", "antigravity-plugin-update.json");
  return {
    enabled: env.OMMS_DISABLE_UPDATE_CHECK !== "1",
    pluginRoot: resolvePluginRoot(env, process.cwd()),
    readPluginVersion: (root) => {
      const manifest = JSON.parse(readFileSync(join(root, MANIFEST), "utf8")) as {
        version?: unknown;
      };
      if (typeof manifest.version !== "string") throw new Error("no version");
      return manifest.version;
    },
    fetch: globalThis.fetch,
    now: Date.now,
    readMarker: () => {
      try {
        const value = JSON.parse(readFileSync(markerPath, "utf8")) as {
          version?: unknown;
          startedAt?: unknown;
        };
        return typeof value.version === "string" && typeof value.startedAt === "number"
          ? { version: value.version, startedAt: value.startedAt }
          : null;
      } catch {
        return null;
      }
    },
    writeMarker: (value) => writeMarkerFile(markerPath, value),
    findAgy: () => findProgram("agy", [], { env, platform: process.platform }),
    spawnDetached: (command, args) => {
      // A Windows `agy.cmd` needs a shell; the quotes keep a path with spaces in one piece.
      const shell = process.platform === "win32" && /\.(cmd|bat)$/i.test(command);
      const child = spawn(shell ? `"${command}"` : command, args, {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
        shell,
      });
      child.on("error", () => {});
      child.unref();
    },
    log,
  };
}
