import { join, posix, win32 } from "node:path";
import { applyEdits, modify } from "jsonc-parser";
import { externalApiNextStep } from "../../core/external-api-next-step.js";
import type {
  HostSetup,
  HostSetupDeps,
  RegistrationProblem,
  SetupFileCheck,
} from "../../core/host-setup.js";
import {
  detectJsoncFormatting,
  parseJsoncObject,
  writeAtomicPreservingSymlink,
} from "../../services/jsonc-file.js";

// How `setup` and `doctor` see Antigravity. Registration comes from Antigravity's own
// `agy plugin list --json`; `setup` installs through `agy plugin install`. The one file
// OMMS may edit is an existing `~/.gemini/antigravity-cli/settings.json` to add an
// unset `statusLine` entry. OMMS never overwrites a custom `statusLine` and never
// creates or repairs `settings.json`.

const LIST_ARGS = ["plugin", "list", "--json"];
const INSTALL_ARGS = ["plugin", "install", "https://github.com/cmdaltctr/omms/tree/stable"];
const LIST_TEXT = `agy ${LIST_ARGS.join(" ")}`;
const INSTALL_TEXT = `agy ${INSTALL_ARGS.join(" ")}`;
const STATUSLINE_SUBCOMMAND = "antigravity-statusline";

/** Shell command `agy` runs for the OMMS status line, using the fixed OMMS launcher. */
export function antigravityStatusLineCommand(
  home: string,
  platform: NodeJS.Platform = process.platform
): string {
  const pathApi = platform === "win32" ? win32 : posix;
  const target = pathApi.join(home, ".omms", "bin", "omms-launch.mjs");
  const quoted =
    platform === "win32"
      ? `"${target.replaceAll('"', '""')}"`
      : `'${target.replaceAll("'", "'\\''")}'`;
  return `node ${quoted} ${STATUSLINE_SUBCOMMAND}`;
}

export type AntigravitySettingsMerge =
  { state: "present" } | { state: "custom" } | { state: "broken" } | { state: "add"; text: string };

/**
 * Adds `statusLine` with `stack_with_default: true` to `settings.json` when unset,
 * keeping every other key, comment and the formatting. Leaves existing OMMS or custom
 * `statusLine` blocks unchanged.
 */
export function mergeAntigravitySettings(text: string, command: string): AntigravitySettingsMerge {
  const root = parseJsoncObject(text);
  if (!root) return { state: "broken" };
  const statusLine = root.statusLine;
  if (statusLine === undefined) {
    const formattingOptions = detectJsoncFormatting(text);
    const edits = modify(
      text,
      ["statusLine"],
      { type: "command", command, stack_with_default: true },
      { formattingOptions }
    );
    return { state: "add", text: applyEdits(text, edits) };
  }
  if (!statusLine || typeof statusLine !== "object" || Array.isArray(statusLine)) {
    return { state: "broken" };
  }
  const existing = (statusLine as { command?: unknown }).command;
  if (typeof existing === "string" && /\bantigravity-statusline\b/.test(existing)) {
    return { state: "present" };
  }
  return { state: "custom" };
}

function settingsJsonCheck(deps: HostSetupDeps): SetupFileCheck {
  const path = join(deps.home, ".gemini", "antigravity-cli", "settings.json");
  const command = antigravityStatusLineCommand(deps.home, deps.platform);
  const text = deps.readFile(path);
  const merge: AntigravitySettingsMerge | { state: "missing" } =
    text === null ? { state: "missing" } : mergeAntigravitySettings(text, command);
  const words = {
    present: { reason: "", fix: "" },
    add: {
      reason: `${path} has no OMMS status line entry.`,
      fix: `Run: npx om-memory-system@latest setup, or add a "statusLine" block running: ${command}`,
    },
    custom: {
      reason: `${path} already has a custom statusLine command. OMMS left it unchanged.`,
      fix: `To include OMMS in your status line script, run: ${command}`,
    },
    missing: {
      reason: `${path} does not exist yet, so the Antigravity CLI status line is not set up.`,
      fix: "Start Antigravity CLI (agy) once, then run: npx om-memory-system@latest setup.",
    },
    broken: {
      reason: `${path} cannot be read as JSON, or its "statusLine" value is not an object. OMMS left it unchanged.`,
      fix: `Fix the file by hand, then add a "statusLine" block running: ${command}`,
    },
  }[merge.state];
  return {
    check: "Antigravity status line",
    path,
    state: merge.state,
    ...(merge.state === "add" ? { planLine: `Will add the OMMS status line to ${path}` } : {}),
    ...words,
    apply() {
      if (merge.state !== "add") {
        throw new Error(`settings.json is ${merge.state}; nothing written`);
      }
      // Re-read before writing so changes made since detection are preserved.
      const now = deps.readFile(path);
      const fresh =
        now === null ? { state: "missing" as const } : mergeAntigravitySettings(now, command);
      if (fresh.state === "present") return;
      if (fresh.state !== "add") {
        throw new Error(`settings.json is ${fresh.state}; nothing written`);
      }
      writeAtomicPreservingSymlink(path, fresh.text);
    },
  };
}

type PluginState =
  | { kind: "installed" }
  | { kind: "absent" }
  /** An `omms` entry without the Antigravity manifest, such as a Claude Code plugin import. */
  | { kind: "other-source"; source: string }
  | { kind: "unreadable"; detail: string };

/** Reads `agy plugin list --json`. Never throws. */
function pluginState(deps: HostSetupDeps): PluginState {
  const result = deps.run("agy", LIST_ARGS);
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout).trim().split("\n")[0];
    return { kind: "unreadable", detail: detail || `it exited with code ${result.status}` };
  }
  let plugins: unknown;
  try {
    plugins = JSON.parse(result.stdout);
  } catch {
    return { kind: "unreadable", detail: "its reply is not JSON" };
  }
  if (!Array.isArray(plugins)) return { kind: "unreadable", detail: "its reply is not a list" };
  const omms = plugins.filter(
    (entry): entry is { source?: unknown; path?: unknown } =>
      typeof entry === "object" && entry !== null && (entry as { name?: unknown }).name === "omms"
  );
  // Antigravity can import this repository as a Claude Code plugin, whose hooks run the
  // Claude Code hook command. An install over such an import keeps its old `source`
  // label, so the manifest in the plugin folder decides, not the label.
  const hasManifest = (path: unknown) =>
    typeof path === "string" &&
    deps.readFile(join(path, ".antigravity-plugin", "plugin.json")) !== null;
  if (omms.some((entry) => hasManifest(entry.path))) return { kind: "installed" };
  if (omms.length > 0) return { kind: "other-source", source: String(omms[0]!.source) };
  return { kind: "absent" };
}

export const antigravitySetup: HostSetup = {
  id: "antigravity",
  name: "Antigravity",
  homepage: "https://antigravity.google",
  binary: "agy",
  extraFolders: () => [],
  // 1.3.2 added the `.antigravity-plugin/` manifest folder the OMMS plugin uses.
  minVersion: "1.3.2",
  // The hook client never installs the web app login item, as with Claude Code.
  loginItem: false,
  registered: (deps) => pluginState(deps).kind === "installed",
  registrationProblem(deps): RegistrationProblem | null {
    const state = pluginState(deps);
    if (state.kind === "other-source") {
      return {
        reason: `Antigravity lists an "omms" plugin from source "${state.source}" without the OMMS Antigravity manifest, so its hooks are not the Antigravity hooks.`,
        fix: `Reinstall it with: ${INSTALL_TEXT}`,
      };
    }
    if (state.kind === "unreadable") {
      return {
        reason: `"${LIST_TEXT}" did not give a plugin list: ${state.detail}`,
        fix: `Check that "${LIST_TEXT}" runs, then run: npx om-memory-system@latest setup`,
      };
    }
    return null;
  },
  installSteps: () => [
    { label: "Install the OMMS plugin in Antigravity", command: "agy", args: INSTALL_ARGS },
  ],
  nextStep: (facts) => externalApiNextStep(facts, "Start a new Antigravity conversation."),
  fileChecks: (deps) => [settingsJsonCheck(deps)],
};
