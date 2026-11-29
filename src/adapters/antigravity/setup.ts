import { join } from "node:path";
import { externalApiNextStep } from "../../core/external-api-next-step.js";
import type { HostSetup, HostSetupDeps, RegistrationProblem } from "../../core/host-setup.js";

// How `setup` and `doctor` see Antigravity. Registration comes from Antigravity's own
// `agy plugin list --json`; `setup` installs through `agy plugin install` and never
// writes an Antigravity file itself.

const LIST_ARGS = ["plugin", "list", "--json"];
const INSTALL_ARGS = ["plugin", "install", "https://github.com/cmdaltctr/omms/tree/stable"];
const LIST_TEXT = `agy ${LIST_ARGS.join(" ")}`;
const INSTALL_TEXT = `agy ${INSTALL_ARGS.join(" ")}`;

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
};
