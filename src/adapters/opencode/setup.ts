import { join } from "node:path";
import { applyEdits, modify } from "jsonc-parser";
import type { HostSetup, HostSetupDeps, SetupFileCheck } from "../../core/host-setup.js";
import {
  detectJsoncFormatting,
  parseJsoncObject,
  writeAtomicPreservingSymlink,
} from "../../services/jsonc-file.js";
import { OPENCODE_INSTALL_ARGS } from "./self-update.js";

// How `setup` and `doctor` see OpenCode. Registration is read from the global
// `opencode.json(c)`; `setup` installs through `opencode plugin add`. The one
// file OMMS writes is an existing `cli.json`, where `opencode plugin update`
// looks for the entry. OMMS never creates or repairs that file.

const PACKAGE = "om-memory-system";

function configFolder(deps: Pick<HostSetupDeps, "env" | "home">): string {
  return join(deps.env.XDG_CONFIG_HOME || join(deps.home, ".config"), "opencode");
}

/** True for `om-memory-system`, `om-memory-system@<version>` and `{ "package": … }`. */
function namesPackage(entry: unknown): boolean {
  const name = typeof entry === "string" ? entry : (entry as { package?: unknown } | null)?.package;
  return typeof name === "string" && (name === PACKAGE || name.startsWith(`${PACKAGE}@`));
}

export type CliJsonMerge =
  { state: "present" } | { state: "broken" } | { state: "add"; text: string };

/** Adds the entry to `cli.json` text, keeping every other key, entry and comment. */
export function mergeCliJson(text: string): CliJsonMerge {
  const root = parseJsoncObject(text);
  if (!root) return { state: "broken" };
  const plugins = root.plugins;
  if (plugins !== undefined && !Array.isArray(plugins)) return { state: "broken" };
  if (plugins?.some(namesPackage)) return { state: "present" };
  const formattingOptions = detectJsoncFormatting(text);
  const edits = plugins
    ? modify(text, ["plugins", -1], PACKAGE, { formattingOptions, isArrayInsertion: true })
    : modify(text, ["plugins"], [PACKAGE], { formattingOptions });
  return { state: "add", text: applyEdits(text, edits) };
}

function cliJsonCheck(deps: HostSetupDeps): SetupFileCheck {
  const path = join(configFolder(deps), "cli.json");
  const text = deps.readFile(path);
  const merge: CliJsonMerge | { state: "missing" } =
    text === null ? { state: "missing" } : mergeCliJson(text);
  const byHand = `add "${PACKAGE}" to the "plugins" list in ${path}`;
  const words = {
    present: { reason: "", fix: "" },
    add: {
      reason: `${path} does not list ${PACKAGE}, so "opencode plugin update" cannot update OMMS.`,
      fix: `Run: npx om-memory-system@latest setup, or ${byHand}.`,
    },
    missing: {
      reason: `${path} does not exist yet, so "opencode plugin update" cannot update OMMS.`,
      fix: "Start OpenCode once, then run: npx om-memory-system@latest setup.",
    },
    broken: {
      reason: `${path} cannot be read as JSON, or its "plugins" value is not a list. OMMS left it unchanged.`,
      fix: `Fix the file by hand, then ${byHand}.`,
    },
  }[merge.state];
  return {
    check: "OpenCode auto-update",
    path,
    state: merge.state,
    ...words,
    apply() {
      if (merge.state !== "add") throw new Error(`cli.json is ${merge.state}; nothing written`);
      // The question and "opencode plugin add" ran since detection: merge the file as it is now.
      const now = deps.readFile(path);
      const fresh = now === null ? { state: "missing" as const } : mergeCliJson(now);
      if (fresh.state === "present") return;
      if (fresh.state !== "add") throw new Error(`cli.json is ${fresh.state}; nothing written`);
      writeAtomicPreservingSymlink(path, fresh.text);
    },
  };
}

export const opencodeSetup: HostSetup = {
  id: "opencode",
  name: "OpenCode",
  homepage: "https://opencode.ai",
  binary: "opencode",
  extraFolders: (home) => [join(home, ".opencode", "bin")],
  minVersion: "2.0.22",
  loginItem: true,
  registered(deps) {
    const folder = configFolder(deps);
    return ["opencode.json", "opencode.jsonc"].some((file) => {
      const text = deps.readFile(join(folder, file));
      const plugins = text === null ? undefined : parseJsoncObject(text)?.plugins;
      return Array.isArray(plugins) && plugins.some(namesPackage);
    });
  },
  installSteps: () => [
    { label: "Add the OMMS plugin to OpenCode", command: "opencode", args: OPENCODE_INSTALL_ARGS },
  ],
  nextStep: (facts) =>
    facts.changed ? "Restart OpenCode, then run: opencode service restart" : "",
  fileChecks: (deps) => [cliJsonCheck(deps)],
};
