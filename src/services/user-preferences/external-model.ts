import type { ModelPort } from "../../core/profile-analysis.js";
import type { MemoryProviderRuntimeConfig } from "../ai/provider-config.js";
import type { BaseAIProvider, ProviderConfig } from "../ai/providers/base-provider.js";
import type {
  AIMessage,
  AIProviderType,
  AISession,
  SessionCreateParams,
  SessionUpdateParams,
} from "../ai/session/session-types.js";
import type { AISessionManager } from "../storage/ai-sessions.js";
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
 * Ephemeral in-memory session store for one-shot preference calls so prompts and
 * replies are never written to `ai-sessions.db` on disk.
 */
function createEphemeralSessionManager(): AISessionManager {
  const sessions = new Map<string, AISession>();
  const messages = new Map<string, AIMessage[]>();
  const keyOf = (sessionId: string, provider: AIProviderType) => `${provider}:${sessionId}`;

  const stub = {
    async getSession(sessionId: string, provider: AIProviderType): Promise<AISession | null> {
      return sessions.get(keyOf(sessionId, provider)) ?? null;
    },
    async createSession(params: SessionCreateParams): Promise<AISession> {
      const now = Date.now();
      const session: AISession = {
        id: `ephemeral_${crypto.randomUUID()}`,
        provider: params.provider,
        sessionId: params.sessionId,
        conversationId: params.conversationId,
        metadata: params.metadata,
        createdAt: now,
        updatedAt: now,
        expiresAt: now + 60_000,
      };
      sessions.set(keyOf(params.sessionId, params.provider), session);
      messages.set(session.id, []);
      return session;
    },
    async updateSession(
      sessionId: string,
      provider: AIProviderType,
      updates: SessionUpdateParams
    ): Promise<void> {
      const existing = sessions.get(keyOf(sessionId, provider));
      if (!existing) return;
      if (updates.conversationId !== undefined) existing.conversationId = updates.conversationId;
      if (updates.metadata !== undefined) existing.metadata = updates.metadata;
      existing.updatedAt = Date.now();
    },
    async cleanupExpiredSessions(): Promise<number> {
      return 0;
    },
    async deleteSession(sessionId: string, provider: AIProviderType): Promise<void> {
      const existing = sessions.get(keyOf(sessionId, provider));
      if (existing) messages.delete(existing.id);
      sessions.delete(keyOf(sessionId, provider));
    },
    async addMessage(message: Omit<AIMessage, "id" | "createdAt">): Promise<void> {
      const list = messages.get(message.aiSessionId) ?? [];
      list.push({ ...message, id: list.length + 1, createdAt: Date.now() });
      messages.set(message.aiSessionId, list);
    },
    async getMessages(aiSessionId: string): Promise<AIMessage[]> {
      return [...(messages.get(aiSessionId) ?? [])];
    },
    async getLastSequence(aiSessionId: string): Promise<number> {
      const list = messages.get(aiSessionId) ?? [];
      return list.length === 0 ? -1 : Math.max(...list.map((m) => m.sequence));
    },
    async clearMessages(aiSessionId: string): Promise<void> {
      messages.set(aiSessionId, []);
    },
  };

  return stub as unknown as AISessionManager;
}

async function createEphemeralProvider(
  providerType: string,
  config: ProviderConfig
): Promise<BaseAIProvider> {
  const sessionManager = createEphemeralSessionManager();
  switch (providerType) {
    case "openai-chat": {
      const { OpenAIChatCompletionProvider } =
        await import("../ai/providers/openai-chat-completion.js");
      return new OpenAIChatCompletionProvider(config, sessionManager);
    }
    case "openai-responses": {
      const { OpenAIResponsesProvider } = await import("../ai/providers/openai-responses.js");
      return new OpenAIResponsesProvider(config, sessionManager);
    }
    case "anthropic": {
      const { AnthropicMessagesProvider } = await import("../ai/providers/anthropic-messages.js");
      return new AnthropicMessagesProvider(config, sessionManager);
    }
    case "minimax": {
      const { MiniMaxProvider } = await import("../ai/providers/minimax.js");
      return new MiniMaxProvider(config, sessionManager);
    }
    case "google-gemini": {
      const { GoogleGeminiProvider } = await import("../ai/providers/google-gemini.js");
      return new GoogleGeminiProvider(config, sessionManager);
    }
    case "orcarouter": {
      const { OrcaRouterProvider } = await import("../ai/providers/orcarouter.js");
      return new OrcaRouterProvider(config, sessionManager);
    }
    default:
      throw new Error(`Unknown provider type: ${providerType}`);
  }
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
      const { buildMemoryProviderConfig } = await import("../ai/provider-config.js");
      // Single iteration prevents providers with capture-specific second-turn retry
      // prompts (`save_memories`) from sending a follow-up for a non-existent tool.
      const provider = await createEphemeralProvider(
        providerName,
        buildMemoryProviderConfig(
          { ...config, memoryProvider: providerName },
          {
            maxIterations: 1,
            iterationTimeout: timeoutMs,
          }
        )
      );
      const sessionId = `user_prefs_${crypto.randomUUID()}`;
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
          // Do not propagate upstream HTTP error bodies, which may echo prompt text.
          throw new Error(
            result.httpStatus !== undefined
              ? `External preference model HTTP ${result.httpStatus}`
              : "External preference model call failed"
          );
        }
        // Non-JSON or non-tool HTTP 200 replies count as rejected model replies so
        // `runPreferenceLearningStep` marks the turn's messages processed.
        return "";
      }
      return serialiseToolPreferenceData(result.data);
    },
  };
}
