import {
  BaseAIProvider,
  type ToolCallResult,
  applySafeExtraParams,
  isTransportError,
  redactApiKey,
} from "./base-provider.js";
import { AISessionManager } from "../../storage/ai-sessions.js";
import { ToolSchemaConverter, type ChatCompletionTool } from "../tools/tool-schema.js";
import { log } from "../../logger.js";
import { parseRetryAfter } from "../../../core/capture-retry-policy.js";
import type { CaptureTokenUsage } from "../../../core/host.js";
import { addCaptureUsage, usageFromOpenAIResponses } from "../capture-usage.js";

interface ResponsesAPIOutput {
  id: string;
  object: string;
  model: string;
  output: Array<{
    type: string;
    id?: string;
    call_id?: string;
    name?: string;
    arguments?: string;
    content?: any;
  }>;
  conversation?: string;
  status?: string;
  incomplete_details?: { reason?: string } | null;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    input_tokens_details?: { cached_tokens?: number };
  };
}

export class OpenAIResponsesProvider extends BaseAIProvider {
  private aiSessionManager: AISessionManager;

  constructor(config: any, aiSessionManager: AISessionManager) {
    super(config);
    this.aiSessionManager = aiSessionManager;
  }

  getProviderName(): string {
    return "openai-responses";
  }

  supportsSession(): boolean {
    return true;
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
    let session = await this.aiSessionManager.getSession(sessionId, "openai-responses");

    if (!session) {
      session = await this.aiSessionManager.createSession({
        provider: "openai-responses",
        sessionId,
      });
    }

    let conversationId = session.conversationId;
    let currentPrompt = userPrompt;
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
        const tool = ToolSchemaConverter.toResponsesAPI(toolSchema);

        const requestBody: any = {
          model: this.config.model,
          input: currentPrompt,
          tools: [tool],
        };

        if (conversationId) {
          requestBody.conversation = conversationId;
        } else {
          requestBody.instructions = systemPrompt;
        }

        if (this.config.extraParams) {
          applySafeExtraParams(requestBody, this.config.extraParams);
        }

        const response = await fetch(`${this.config.apiUrl}/responses`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            // A keyless server on this machine gets no Authorization header.
            ...(this.config.apiKey ? { Authorization: `Bearer ${this.config.apiKey}` } : {}),
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });

        clearTimeout(timeout);

        if (!response.ok) {
          const rawError = await response.text().catch(() => response.statusText);
          const errorText = redactApiKey(rawError, this.config.apiKey);
          log(
            "OpenAI Responses API error",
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

        const data = (await response.json()) as ResponsesAPIOutput;
        stopReason =
          data.status === "incomplete"
            ? (data.incomplete_details?.reason ?? "incomplete")
            : data.status;
        usage = addCaptureUsage(usage, usageFromOpenAIResponses(data?.usage));

        conversationId = data.conversation || conversationId;

        if (iterations === 1) {
          const userSeq = (await this.aiSessionManager.getLastSequence(session.id)) + 1;
          await this.aiSessionManager.addMessage({
            aiSessionId: session.id,
            sequence: userSeq,
            role: "user",
            content: userPrompt,
          });
        }

        const toolCall = this.extractToolCall(data, toolSchema.function.name);

        if (toolCall) {
          await this.aiSessionManager.updateSession(sessionId, "openai-responses", {
            conversationId,
          });

          return finish({
            success: true,
            data: this.validateResponse(toolCall),
          });
        }

        currentPrompt = this.buildRetryPrompt(data);
      } catch (error) {
        clearTimeout(timeout);
        if (error instanceof Error && error.name === "AbortError") {
          return finish({
            success: false,
            transportError: true,
            error: `API request timeout (${this.config.iterationTimeout}ms)`,
          });
        }
        return finish({
          success: false,
          error: redactApiKey(String(error), this.config.apiKey),
          transportError: isTransportError(error),
        });
      }
    }

    return finish({
      success: false,
      error: `Max iterations (${this.config.maxIterations}) reached without tool call`,
    });
  }

  private extractToolCall(data: ResponsesAPIOutput, expectedToolName: string): any | null {
    if (!data.output || !Array.isArray(data.output)) {
      return null;
    }

    for (const item of data.output) {
      if (item.type === "function_call" && item.name === expectedToolName) {
        if (item.arguments) {
          try {
            const parsed = JSON.parse(item.arguments);
            return parsed;
          } catch (error) {
            log(
              "Failed to parse function call arguments",
              {
                error: redactApiKey(String(error), this.config.apiKey),
                toolName: item.name,
                argumentsLength: item.arguments.length,
              },
              "error"
            );
            return null;
          }
        } else {
          log("Function call found but no arguments", {
            toolName: item.name,
            callId: item.call_id,
          });
        }
      }
    }

    return null;
  }

  private buildRetryPrompt(data: ResponsesAPIOutput): string {
    let assistantResponse = "";

    if (data.output && Array.isArray(data.output)) {
      for (const item of data.output) {
        if (item.type === "message" && item.content) {
          assistantResponse =
            typeof item.content === "string" ? item.content : JSON.stringify(item.content);
          break;
        }
      }
    }

    return `Previous response: ${assistantResponse}\n\nPlease use the save_memories tool to extract and save the memories from the conversation as instructed.`;
  }

  private validateResponse(data: any): any {
    if (!data || typeof data !== "object") {
      throw new Error("Response is not an object");
    }

    if (Array.isArray(data)) {
      throw new Error("Response cannot be an array");
    }

    const keys = Object.keys(data);
    if (keys.length === 0) {
      throw new Error("Response object is empty");
    }

    for (const key of keys) {
      if (data[key] === undefined || data[key] === null) {
        throw new Error(`Response field '${key}' is null or undefined`);
      }
    }

    return data;
  }
}
