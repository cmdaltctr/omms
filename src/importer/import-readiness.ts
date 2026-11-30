import { existsSync } from "node:fs";
import { CONFIG } from "../config.js";
import { HOST_INFO, HOSTS, hostLabel } from "../shared/hosts.js";
import type { ImportHost } from "./import-args.js";
import { HOST_IMPORTERS } from "./host-importers.js";
import { defaultClaudeSourcePath, defaultImportSourcePath } from "./import-sources.js";

/**
 * What a real web import could use right now, checked inside the web app
 * process that runs it. `env://` and `file://` keys were resolved when the
 * config loaded, so a variable set only in the user's shell shows as missing.
 * "Ready" means configured, not tested: the Health section runs test calls.
 */

export type ExternalApiState =
  "ready" | "missing-model" | "missing-url" | "missing-key" | "unsupported-provider";

export interface ImportReadiness {
  external: { state: ExternalApiState; provider: string; model: string | null };
  opencode: {
    available: boolean;
    models: Array<{ provider: string; model: string; name: string }>;
  };
  piReader: { available: boolean; reason?: string };
  /**
   * The Claude Code reader ships with OMMS, so it is always available. Its
   * imports have no session model and always use the external API.
   */
  claudeCode: {
    available: true;
    defaultRoot: string;
    defaultRootFound: boolean;
    modelChoices: ["external"];
  };
  /** Whether each host's default history source exists on this machine. */
  defaultSourceFound: Record<ImportHost, boolean>;
  /**
   * Whether profile learning can name the profile: `userEmailOverride`, else the
   * git `user.email` of the folder the import runs in. Without one the profile
   * step fails.
   */
  profileIdentity?: boolean;
}

export interface ReadinessDeps {
  supportedProviders?: () => Promise<string[]>;
  listOpencodeModels?: () => Promise<{
    available: boolean;
    models?: Array<{ provider: string; model: string; name: string }>;
  }>;
  loadPiSdk?: () => Promise<unknown>;
  claudeRoot?: () => string;
  sourceExists?: (path: string) => boolean;
  /** The folder imports run in, where the git email is read. Default: this process's folder. */
  directory?: string;
  /** The email that names the profile, as profile import resolves it. */
  userEmail?: () => string | undefined;
}

const EXTERNAL_REASONS: Record<Exclude<ExternalApiState, "ready">, string> = {
  "missing-model":
    "The external API has no model chosen yet. Choose one in the External API settings.",
  "missing-url": "The external API has no web address yet. Add it in the External API settings.",
  "missing-key":
    "OMMS cannot find your external API key. Check the key in the External API settings.",
  "unsupported-provider":
    "This external API provider cannot run imports. Choose another provider in the External API settings.",
};

/** Mirrors the checks in `selectImportModel`, without building a provider. */
export async function externalApiState(
  supportedProviders: () => Promise<string[]> = async () =>
    (
      await import("../services/ai/ai-provider-factory.js")
    ).AIProviderFactory.getSupportedProviders()
): Promise<ExternalApiState> {
  const provider = CONFIG.memoryProvider;
  if (!(await supportedProviders()).includes(provider)) return "unsupported-provider";
  if (provider !== "orcarouter") {
    if (!CONFIG.memoryModel) return "missing-model";
    if (!CONFIG.memoryApiUrl) return "missing-url";
  }
  if (!CONFIG.memoryApiKey) return "missing-key";
  return "ready";
}

export async function importReadiness(deps: ReadinessDeps = {}): Promise<ImportReadiness> {
  const [state, opencode, piReader] = await Promise.all([
    externalApiState(deps.supportedProviders),
    (
      deps.listOpencodeModels ??
      // Imports run OpenCode models, so they need a session, not the standalone list.
      (async () =>
        (await import("./settings-models.js")).listOpencodeSettingsModels(undefined, null))
    )(),
    (deps.loadPiSdk ?? (async () => (await import("./pi-sdk.js")).loadPiSdk()))().then(
      () => ({ available: true }),
      () => ({
        available: false,
        reason:
          "The Pi SDK (@earendil-works/pi-coding-agent) was not found. Install Pi on this computer.",
      })
    ),
  ]);
  const exists = deps.sourceExists ?? existsSync;
  // The same rule profile import uses (`getTags(directory).user`), so the check matches the run.
  let userEmail = deps.userEmail;
  if (!userEmail) {
    const { getUserTagInfo } = await import("../services/tags.js");
    userEmail = () => getUserTagInfo(deps.directory ?? process.cwd()).userEmail;
  }
  const claudeCode = claudeReadiness(
    deps.claudeRoot?.() ?? defaultClaudeSourcePath(CONFIG.claudeConfigDir),
    exists
  );
  const defaultSourceFound = Object.fromEntries(
    HOSTS.map((host) => [host, exists(defaultImportSourcePath(host, CONFIG.claudeConfigDir))])
  ) as Record<ImportHost, boolean>;
  // Honour the `claudeRoot` test seam without duplicating a host-keyed object literal.
  if (deps.claudeRoot) defaultSourceFound["claude-code"] = claudeCode.defaultRootFound;
  return {
    external: { state, provider: CONFIG.memoryProvider, model: CONFIG.memoryModel ?? null },
    opencode: { available: opencode.available, models: opencode.models ?? [] },
    piReader,
    claudeCode,
    defaultSourceFound,
    profileIdentity: Boolean(userEmail()),
  };
}

function claudeReadiness(
  defaultRoot: string,
  exists: (path: string) => boolean
): ImportReadiness["claudeCode"] {
  return {
    available: true,
    defaultRoot,
    defaultRootFound: exists(defaultRoot),
    modelChoices: ["external"],
  };
}

/** Why a job cannot start, or `null` when it can. */
export function importBlockedReason(
  readiness: ImportReadiness,
  request: { host: ImportHost; needsModel: boolean; modelChoice?: string }
): string | null {
  const blocked = HOST_IMPORTERS[request.host].readerBlocked(readiness);
  if (blocked !== null) return blocked;
  if (!request.needsModel) return null;
  if (!HOST_INFO[request.host].sessionModel) {
    // A host with no session model (Claude Code) has no host models to offer.
    if (request.modelChoice !== undefined && request.modelChoice !== "external") {
      return `${hostLabel(request.host)} imports use the external API`;
    }
    const state = readiness.external.state;
    return state === "ready" ? null : EXTERNAL_REASONS[state];
  }
  if (!request.modelChoice) return "Choose an import model";
  if (request.modelChoice === "external") {
    const state = readiness.external.state;
    return state === "ready" ? null : EXTERNAL_REASONS[state];
  }
  const connected = readiness.opencode.models.some(
    (model) => `${model.provider}/${model.model}` === request.modelChoice
  );
  if (connected) return null;
  // The web app has no OpenCode session, so no host model is ever connected here.
  return readiness.opencode.available
    ? "The chosen OpenCode model is not connected"
    : "The chosen OpenCode model is not connected here. An import with an OpenCode signed-in model runs from the terminal or with /memory-import-opencode-history in OpenCode. Choose the external API for a web import.";
}
