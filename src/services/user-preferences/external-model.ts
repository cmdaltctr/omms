import type { ModelPort } from "../../core/profile-analysis.js";
import type { MemoryProviderRuntimeConfig } from "../ai/provider-config.js";
import { PreferenceModelTimeoutError } from "./learning-step.js";

/**
 * Shared external-API `ModelPort` for user-preference learning across all four
 * hosts (UP-REV-01, UP-REV-02). Accepts config as an argument and imports no
 * `CONFIG` or host SDK.
 */

const DEFAULT_PREFERENCE_MODEL_TIMEOUT_MS = 30_000;

export interface ExternalPreferenceModelConfig extends MemoryProviderRuntimeConfig {
  memoryProvider?: string;
}

export const PREFERENCE_LEARNING_TOOL = {
  type: "function" as const,
  function: {
    name: "record_user_preferences",
    description:
      "Record standing developer preference updates extracted from the developer messages",
    parameters: {
      type: "object" as const,
      properties: {
        items: {
          type: "array",
          description:
            "At most 20 updates; each object must set exactly one of supports, contradicts, or new",
          items: {
            type: "object",
            properties: {
              supports: {
                type: "string",
                description: "Id of a known live item supported by the messages",
              },
              contradicts: {
                type: "string",
                description: "Id of a known live item explicitly contradicted",
              },
              new: {
                type: "string",
                description: "One short imperative preference sentence (1 to 200 characters)",
              },
            },
          },
        },
      },
      required: ["items"],
    },
  },
};

function serialiseToolPreferenceData(data: unknown): string {
  if (typeof data === "string") return data;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const raw = data as Record<string, unknown>;
    if (Array.isArray(raw.items)) {
      const items = raw.items.map((entry) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
        return Object.fromEntries(
          Object.entries(entry as Record<string, unknown>).filter(
            ([, value]) => value !== null && value !== undefined
          )
        );
      });
      return JSON.stringify({ ...raw, items });
    }
  }
  return JSON.stringify(data);
}

/**
 * True when a failed `executeToolCall` reflects a transport, HTTP, upstream
 * gateway or provider-config error that should leave messages unprocessed for
 * retry, rather than a completed HTTP 200 reply where the model produced plain
 * text or invalid tool-call JSON.
 */
function isRetryableProviderFailure(result: {
  transportError?: boolean;
  httpStatus?: number;
  error?: string;
}): boolean {
  if (result.transportError || result.httpStatus !== undefined) return true;
  const err = result.error ?? "";
  return (
    err.startsWith("API error:") ||
    err.startsWith("SyntaxError:") ||
    err.includes("OrcaRouter requires a namespaced memoryModel") ||
    err.includes("MiniMax provider requires a configured memoryApiUrl")
  );
}

/** Build an external-API `ModelPort` calling `record_user_preferences` in a single attempt. */
export function createExternalPreferenceModel(config: ExternalPreferenceModelConfig): ModelPort {
  const providerName = config.memoryProvider ?? "openai-chat";
  const timeoutMs = config.autoCaptureIterationTimeout ?? DEFAULT_PREFERENCE_MODEL_TIMEOUT_MS;
  return {
    provider: providerName,
    modelId: config.memoryModel ?? "",
    limitsOwnCalls: true,
    async complete(systemPrompt: string, userPrompt: string): Promise<string> {
      const [{ AIProviderFactory }, { buildMemoryProviderConfig }, { aiSessionManager }] =
        await Promise.all([
          import("../ai/ai-provider-factory.js"),
          import("../ai/provider-config.js"),
          import("../storage/ai-sessions.js"),
        ]);
      // Single iteration prevents providers with capture-specific second-turn retry
      // prompts (`save_memories`) from sending a follow-up for a non-existent tool.
      const provider = AIProviderFactory.createProvider(
        providerName as Parameters<typeof AIProviderFactory.createProvider>[0],
        buildMemoryProviderConfig(
          { ...config, memoryProvider: providerName },
          {
            maxIterations: 1,
            iterationTimeout: timeoutMs,
          }
        )
      );
      const sessionId = `user_prefs_${crypto.randomUUID()}`;
      try {
        const result = await provider.executeToolCall(
          [systemPrompt, "Call the record_user_preferences tool with your JSON items result."]
            .filter(Boolean)
            .join("\n\n"),
          userPrompt,
          PREFERENCE_LEARNING_TOOL,
          sessionId
        );
        if (!result.success || !result.data) {
          if (isRetryableProviderFailure(result)) {
            if (result.transportError && /timeout/i.test(result.error ?? "")) {
              throw new PreferenceModelTimeoutError();
            }
            throw new Error(result.error ?? "External preference model call failed");
          }
          // Non-JSON or non-tool HTTP 200 replies count as rejected model replies so
          // `runPreferenceLearningStep` marks the turn's messages processed.
          return "";
        }
        return serialiseToolPreferenceData(result.data);
      } finally {
        await aiSessionManager
          .deleteSession(sessionId, providerName as never)
          .catch(() => undefined);
      }
    },
  };
}
