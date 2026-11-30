import { resolve } from "node:path";
import type { ToolCallResult } from "../services/ai/providers/base-provider.js";
import { buildMemoryProviderConfig } from "../services/ai/provider-config.js";
import { callTool, type ChatRuntimeConfig } from "../services/chat/chat-runtime.js";
import { log } from "../services/logger.js";
import { isDirectory, projectRoot, type KnownProjectMeta } from "./map-suggestion-rules.js";
import type { MapSuggestion } from "./map-suggestions.js";

export const MAX_AI_UNRESOLVED = 200;
const MAX_KNOWN_IN_PROMPT = 150;
const MAX_REASON_CHARS = 160;
const AI_RESOLVE_TIMEOUT_MS = 20_000;

export type AiSmartResolveConfig = ChatRuntimeConfig & {
  smartResolveAiFallback?: boolean;
};

export interface AiSmartResolveResult {
  suggestions: Record<string, MapSuggestion>;
  skipped?: "disabled" | "unconfigured";
  error?: string;
}

export const SMART_RESOLVE_TOOL = {
  type: "function",
  function: {
    name: "propose_directory_maps",
    description:
      "Match missing project directories to existing known project directories, or mark non-project folders to ignore.",
    parameters: {
      type: "object",
      properties: {
        results: {
          type: "array",
          items: {
            type: "object",
            properties: {
              directory: { type: "string", description: "Exact missing directory path from input" },
              action: { type: "string", enum: ["map", "ignore", "unknown"] },
              target: {
                type: "string",
                description:
                  "Exact existing project path from the known projects list when action is map",
              },
              reason: {
                type: "string",
                description: "Short plain-English reason (under 140 characters)",
              },
            },
            required: ["directory", "action"],
          },
        },
      },
      required: ["results"],
    },
  },
} as const;

const SYSTEM_PROMPT = [
  "You match missing project folder paths to existing project directories on the user's machine.",
  "Use only the missing directory paths and known project paths and git remotes provided.",
  "Choose action='map' only when a missing folder clearly corresponds to one existing known project (for example a renamed repository, moved folder, or deleted worktree of that project).",
  "Choose action='ignore' only when the missing folder is clearly scratch, cache, build output, dependency, or non-project data.",
  "Otherwise choose action='unknown'. Never invent a target path that is not in the known projects list.",
  "Keep each reason short and factual.",
].join("\n");

function isModelReady(config: AiSmartResolveConfig): boolean {
  try {
    buildMemoryProviderConfig(config, { keylessForLocalUrl: true });
    return true;
  } catch {
    return false;
  }
}

function cleanReason(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (!trimmed) return undefined;
  return trimmed.length > MAX_REASON_CHARS ? `${trimmed.slice(0, MAX_REASON_CHARS - 1)}…` : trimmed;
}

/** Strip embedded `user:pass@` credentials from remote URLs before sending to a model. */
function withoutUrlCredentials(remote: string): string {
  return remote.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, "$1");
}

/** Build the metadata-only user prompt: paths and git remotes only, never conversation content. */
export function buildAiResolvePrompt(
  unresolved: readonly string[],
  knownProjects: readonly KnownProjectMeta[]
): string {
  const projects = knownProjects
    .slice(0, MAX_KNOWN_IN_PROMPT)
    .map((item) =>
      item.remote ? `${item.path} (remote: ${withoutUrlCredentials(item.remote)})` : item.path
    );
  return [
    "Missing directories:",
    ...unresolved.map((dir) => `- ${dir}`),
    "",
    "Existing known projects:",
    ...(projects.length ? projects.map((entry) => `- ${entry}`) : ["- (none)"]),
  ].join("\n");
}

function defaultResolveExistingTarget(target: string): string | null {
  const resolved = resolve(target);
  return isDirectory(resolved) ? projectRoot(resolved) : null;
}

export interface AiSmartResolveDeps {
  runTool?: (
    system: string,
    user: string,
    tool: typeof SMART_RESOLVE_TOOL
  ) => Promise<ToolCallResult>;
  resolveExistingTarget?: (target: string) => string | null;
}

/**
 * Run on-demand AI fallback for directories that local rules could not resolve.
 * Always validates every proposed map target against disk and forces `guess`
 * confidence with `source: "ai"` so proposals start unticked in review.
 */
export async function suggestMapTargetsWithAi(
  unresolved: readonly string[],
  knownProjects: readonly KnownProjectMeta[],
  config: AiSmartResolveConfig,
  deps: AiSmartResolveDeps = {}
): Promise<AiSmartResolveResult> {
  if (!config.smartResolveAiFallback) {
    return { suggestions: {}, skipped: "disabled" };
  }
  const uniqueUnresolved = [...new Set(unresolved.filter((dir) => dir.trim().length > 0))].slice(
    0,
    MAX_AI_UNRESOLVED
  );
  if (!uniqueUnresolved.length) return { suggestions: {} };
  if (!isModelReady(config)) {
    return { suggestions: {}, skipped: "unconfigured" };
  }

  const runTool =
    deps.runTool ??
    ((system, user, tool) => callTool(config, system, user, tool, AI_RESOLVE_TIMEOUT_MS));
  const resolveTarget = deps.resolveExistingTarget ?? defaultResolveExistingTarget;
  const userPrompt = buildAiResolvePrompt(uniqueUnresolved, knownProjects);

  let result: ToolCallResult;
  try {
    result = await runTool(SYSTEM_PROMPT, userPrompt, SMART_RESOLVE_TOOL);
  } catch {
    log("Smart resolve AI fallback failed", {
      unresolvedCount: uniqueUnresolved.length,
      knownCount: knownProjects.length,
      code: "model_error",
    });
    return {
      suggestions: {},
      error:
        "AI fallback could not reach the configured memory model. Local rules and manual choices are still available.",
    };
  }

  if (!result.success) {
    const code = result.transportError
      ? "model_unreachable"
      : result.httpStatus
        ? `model_http_${result.httpStatus}`
        : "model_failed";
    log("Smart resolve AI fallback unsuccessful", {
      unresolvedCount: uniqueUnresolved.length,
      knownCount: knownProjects.length,
      code,
    });
    return {
      suggestions: {},
      error:
        "AI fallback did not return suggestions. Local rules and manual choices are still available.",
    };
  }

  const allowed = new Set(uniqueUnresolved);
  const rawResults = Array.isArray((result.data as { results?: unknown } | undefined)?.results)
    ? ((result.data as { results: unknown[] }).results as Record<string, unknown>[])
    : [];
  const suggestions: Record<string, MapSuggestion> = {};
  for (const entry of rawResults) {
    if (!entry || typeof entry !== "object") continue;
    const directory = typeof entry.directory === "string" ? entry.directory : "";
    if (!allowed.has(directory)) continue;
    const action = entry.action;
    const reason = cleanReason(entry.reason);
    if (action === "map" && typeof entry.target === "string" && entry.target.trim()) {
      const target = resolveTarget(entry.target.trim());
      if (!target || resolve(target) === resolve(directory)) continue;
      suggestions[directory] = {
        kind: "map",
        target,
        confidence: "guess",
        source: "ai",
        ...(reason ? { reason } : {}),
      };
    } else if (action === "ignore") {
      suggestions[directory] = {
        kind: "ignore",
        reason: "ai",
        source: "ai",
        ...(reason ? { detail: reason } : {}),
      };
    }
  }

  log("Smart resolve AI fallback completed", {
    unresolvedCount: uniqueUnresolved.length,
    knownCount: knownProjects.length,
    proposedCount: Object.keys(suggestions).length,
  });
  return { suggestions };
}
