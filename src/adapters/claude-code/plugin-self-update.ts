import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { findProgram } from "../../services/find-program.js";
import { writeMarkerFile } from "../../services/host-self-update.js";
import {
  PLUGIN_SELF_UPDATE_RETRY_MS,
  runPluginSelfUpdate,
  type BasePluginSelfUpdateCode,
} from "../../services/plugin-self-update-base.js";

// Claude Code installs the OMMS plugin from the `stable` branch, but its own
// update pass runs at its own time and can leave a new session on the old
// plugin. At session start OMMS compares the plugin with npm `latest` and, when
// it is older, runs Claude Code's own update commands in the background. The
// new copy loads in the next session or after /reload-plugins.

/** A second session does not start another update for the same release within this time. */
export const SELF_UPDATE_RETRY_MS = PLUGIN_SELF_UPDATE_RETRY_MS;

export type PluginSelfUpdateCode = BasePluginSelfUpdateCode;

export interface PluginSelfUpdateDeps {
  /** False when `OMMS_DISABLE_UPDATE_CHECK` is `1`. */
  enabled: boolean;
  /** `CLAUDE_PLUGIN_ROOT`; undefined outside a Claude plugin. */
  pluginRoot: string | undefined;
  readPluginVersion: (root: string) => string;
  fetch: typeof fetch;
  now: () => number;
  readMarker: () => { version: string; startedAt: number } | null;
  writeMarker: (value: { version: string; startedAt: number }) => void;
  /** Resolved `claude` CLI path, if known. */
  claudeCommand?: string;
  /** Start a process that outlives this hook. */
  spawnDetached: (command: string, args: string[]) => void;
  log: (message: string, data: Record<string, unknown>) => void | Promise<void>;
}

/** Node script that refreshes the marketplace, then updates the plugin. Run detached. */
const UPDATE_SCRIPT = `
const { spawnSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const { homedir } = require("node:os");
const { join } = require("node:path");
const shell = process.platform === "win32";
const fallback = join(homedir(), ".local", "bin", shell ? "claude.exe" : "claude");
const claudeCmd = process.argv[1] || (existsSync(fallback) ? fallback : "claude");
for (const args of [["plugin", "marketplace", "update", "omms"], ["plugin", "update", "omms@omms"]]) {
  const run = spawnSync(claudeCmd, args, { stdio: "ignore", shell, timeout: 120000 });
  if (run.status !== 0) process.exit(1);
}
`;

/** Start a background plugin update when npm has a newer release. Never throws. */
export function startPluginSelfUpdate(deps: PluginSelfUpdateDeps): Promise<PluginSelfUpdateCode> {
  return runPluginSelfUpdate({
    enabled: deps.enabled,
    pluginRoot: deps.pluginRoot,
    logLabel: "Claude plugin self-update",
    loggedCodes: ["started", "spawn-failed"],
    readPluginVersion: deps.readPluginVersion,
    fetch: deps.fetch,
    now: deps.now,
    readMarker: deps.readMarker,
    writeMarker: deps.writeMarker,
    beforeSpawn: () => ({
      command: process.execPath,
      args: deps.claudeCommand ? ["-e", UPDATE_SCRIPT, deps.claudeCommand] : ["-e", UPDATE_SCRIPT],
    }),
    spawnDetached: deps.spawnDetached,
    writeMarkerAfterSpawn: true,
    log: deps.log,
  });
}

/** Resolve the `claude` CLI path, including `~/.local/bin`. */
export function resolveClaudeBinary(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): string {
  return findProgram("claude", [join(homedir(), ".local", "bin")], { env, platform }) ?? "claude";
}

/** Production inputs: the real plugin manifest, npm, and a marker file in ~/.omms. */
export function pluginSelfUpdateDeps(
  log: PluginSelfUpdateDeps["log"],
  env: NodeJS.ProcessEnv = process.env
): PluginSelfUpdateDeps {
  const markerPath = join(homedir(), ".omms", "claude-plugin-update.json");
  return {
    enabled: env.OMMS_DISABLE_UPDATE_CHECK !== "1",
    pluginRoot: env.CLAUDE_PLUGIN_ROOT || undefined,
    claudeCommand: resolveClaudeBinary(env),
    readPluginVersion: (root) => {
      const manifest = JSON.parse(
        readFileSync(join(root, ".claude-plugin", "plugin.json"), "utf8")
      ) as { version?: unknown };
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
    spawnDetached: (command, args) => {
      const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
      child.on("error", () => {});
      child.unref();
    },
    log,
  };
}
