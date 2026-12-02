import {
  applySafeExtraParams,
  BaseAIProvider,
  describeValidationError,
  isTransportError,
  type ToolCallResult,
  redactApiKey,
} from "./base-provider.js";
import { AISessionManager } from "../../storage/ai-sessions.js";
import { ToolSchemaConverter, type ChatCompletionTool } from "../tools/tool-schema.js";
import type { AIProviderType } from "../session/session-types.js";
import { log } from "../../logger.js";
import { UserProfileValidator } from "../validators/user-profile-validator.js";
import { parseRetryAfter } from "../../../core/capture-retry-policy.js";
import type { CaptureTokenUsage } from "../../../core/host.js";
import { addCaptureUsage, usageFromAnthropic } from "../capture-usage.js";

interface AnthropicMessage {
  role: "user" | "assistant";
  content: string | Array<{ type: string; text?: string; [key: string]: any }>;
}

interface AnthropicResponse {
  id: string;
  type: string;
  role: string;
  content: Array<{
    type: string;
    text?: string;
    id?: string;
    name?: string;
    input?: any;
  }>;
  model: string;
  stop_reason: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
  };
}

/**
 * Base implementation for providers that speak the Anthropic Messages API
 * (Anthropic itself plus Anthropic-compatible gateways such as MiniMax).
 *
 * Subclasses override the session provider tag and the resolved endpoint URL so
 * the session store and request routing reflect the upstream provider while the
 * message/tool-call handling stays shared.
 */
export class AnthropicMessagesProvider extends BaseAIProvider {
  private aiSessionManager: AISessionManager;

  constructor(config: any, aiSessionManager: AISessionManager) {
    super(config);
    this.aiSessionManager = aiSessionManager;
  }

  getProviderName(): string {
    return "anthropic";
  }

  supportsSession(): boolean {
    return true;
  }

  /**
   * Provider tag stored on AI sessions so a subclass (e.g. MiniMax) records its
   * own tag instead of the literal "anthropic" value.
   */
  protected sessionProviderTag(): AIProviderType {
    return "anthropic";
  }

  /**
   * Resolve the Messages endpoint URL. The default appends `/messages` to the
   * configured base URL, matching Anthropic's `https://api.anthropic.com/v1`
   * base. Subclasses with a different path layout override this.
   */
  protected resolveEndpoint(): string {
    return `${this.config.apiUrl}/messages`;
  }

  protected apiErrorLogLabel(): string {
    return "Anthropic Messages API error";
  }

  protected toolValidationErrorLogLabel(): string {
    return "Anthropic tool response validation failed";
  }

  protected timeoutLabel(): string {
    return "Anthropic API request timeout";
  }

  async executeToolCall(
    systemPrompt: string,
    userPrompt: string,
    toolSchema: ChatCompletionTool,
    sessionId: string
  ): Promise<ToolCallResult> {
    // Last stop reason the provider reported, so capture diagnostics can see length limits.
    let stopReason: string | undefined;
    let usage: CaptureTokenUsage | undefined;
    const providerTag = this.sessionProviderTag();
    let session = await this.aiSessionManager.getSession(sessionId, providerTag);

    if (!session) {
      session = await this.aiSessionManager.createSession({
        provider: providerTag,
        sessionId,
        metadata: { systemPrompt },
      });
    }

    const storedMessages = await this.aiSessionManager.getMessages(session.id);
    const messages: AnthropicMessage[] = [];

    for (const msg of storedMessages) {
      if (msg.role === "system") continue;

      const anthropicMsg: AnthropicMessage = {
        role: msg.role as "user" | "assistant",
        content: msg.contentBlocks || msg.content,
      };

      messages.push(anthropicMsg);
    }

    const userSequence = (await this.aiSessionManager.getLastSequence(session.id)) + 1;
    await this.aiSessionManager.addMessage({
      aiSessionId: session.id,
      sequence: userSequence,
      role: "user",
      content: userPrompt,
    });

    messages.push({ role: "user", content: userPrompt });

    let iterations = 0;
    const maxIterations = this.config.maxIterations ?? 5;
    const iterationTimeout = this.config.iterationTimeout ?? 30000;
    const finish = (result: ToolCallResult): ToolCallResult => ({
      ...result,
      stopReason,
      iterations,
      ...(usage ? { usage } : {}),
    });

    while (iterations < maxIterations) {
      iterations++;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), iterationTimeout);

      try {
        const tool = ToolSchemaConverter.toAnthropic(toolSchema);

        const requestBody: Record<string, unknown> = {
          model: this.config.model,
          max_tokens: this.config.maxTokens ?? 4096,
          system: systemPrompt,
          messages,
          tools: [tool],
        };

        if (this.config.extraParams) {
          applySafeExtraParams(requestBody, this.config.extraParams);
        }

        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          "anthropic-version": "2023-06-01",
        };

        if (this.config.apiKey) {
          headers["x-api-key"] = this.config.apiKey;
        }

        const response = await fetch(this.resolveEndpoint(), {
          method: "POST",
          headers,
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });

        clearTimeout(timeout);

        if (!response.ok) {
          const rawError = await response.text().catch(() => response.statusText);
          const errorText = redactApiKey(rawError, this.config.apiKey);
          log(
            this.apiErrorLogLabel(),
            {
              provider: this.getProviderName(),
              model: this.config.model,
              status: response.status,
              error: errorText,
              iteration: iterations,
            },
            "error"
          );
          return finish({
            success: false,
            error: `API error: ${response.status} - ${errorText}`,
            httpStatus: response.status,
            retryAfterMs: parseRetryAfter(response.headers?.get?.("retry-after")),
          });
        }

        const data = (await response.json()) as AnthropicResponse;
        stopReason = data.stop_reason;
        usage = addCaptureUsage(usage, usageFromAnthropic(data?.usage));

        const assistantSequence = (await this.aiSessionManager.getLastSequence(session.id)) + 1;
        await this.aiSessionManager.addMessage({
          aiSessionId: session.id,
          sequence: assistantSequence,
          role: "assistant",
          content: JSON.stringify(data.content),
          contentBlocks: data.content,
        });

        messages.push({
          role: "assistant",
          content: data.content,
        });

        const toolUse = this.extractToolUse(data, toolSchema.function.name);

        if (toolUse) {
          try {
            const result = UserProfileValidator.validate(toolUse);
            if (!result.valid) {
              throw new Error(result.errors.join(", "));
            }
            return finish({
              success: true,
              data: result.data,
            });
          } catch (validationError) {
            log(
              this.toolValidationErrorLogLabel(),
              {
                error: describeValidationError(validationError),
                errorType:
                  validationError instanceof Error
                    ? validationError.constructor.name
                    : typeof validationError,
                toolName: toolSchema.function.name,
                iteration: iterations,
                // Log only the size: the tool input is the model's reply.
                inputChars: JSON.stringify(toolUse)?.length ?? 0,
              },
              "error"
            );
            return finish({
              success: false,
              error: `Validation failed: ${describeValidationError(validationError)}`,
            });
          }
        }

        if (data.stop_reason === "end_turn") {
          const retrySequence = (await this.aiSessionManager.getLastSequence(session.id)) + 1;
          const retryPrompt =
            "Please use the save_memories tool to extract and save the memories from the conversation as instructed.";

          await this.aiSessionManager.addMessage({
            aiSessionId: session.id,
            sequence: retrySequence,
            role: "user",
            content: retryPrompt,
          });

          messages.push({ role: "user", content: retryPrompt });
        } else {
          break;
        }
      } catch (error) {
        clearTimeout(timeout);
        if (error instanceof Error && error.name === "AbortError") {
          return finish({
            success: false,
            transportError: true,
            error: `${this.timeoutLabel()} (${this.config.iterationTimeout}ms)`,
          });
        }
        return finish({
          success: false,
          error: String(error),
          transportError: isTransportError(error),
        });
      }
    }

    return finish({
      success: false,
      error: `Max iterations (${maxIterations}) reached without tool use`,
    });
  }

  private extractToolUse(data: AnthropicResponse, expectedToolName: string): any | null {
    if (!data.content || !Array.isArray(data.content)) {
      return null;
    }

    for (const block of data.content) {
      if (block.type === "tool_use" && block.name === expectedToolName && block.input) {
        return block.input;
      }
    }

    return null;
  }
}
