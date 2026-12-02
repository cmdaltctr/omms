import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { CONFIG } from "../src/config.js";
import type { CaptureAttemptDiagnostics, CaptureTokenUsage } from "../src/core/host.js";
import { selectImportModel } from "../src/importer/model-selection.js";
import { AIProviderFactory } from "../src/services/ai/ai-provider-factory.js";
import { AnthropicMessagesProvider } from "../src/services/ai/providers/anthropic-messages.js";
import type { BaseAIProvider, ToolCallResult } from "../src/services/ai/providers/base-provider.js";
import { GoogleGeminiProvider } from "../src/services/ai/providers/google-gemini.js";
import { MiniMaxProvider } from "../src/services/ai/providers/minimax.js";
import { OpenAIChatCompletionProvider } from "../src/services/ai/providers/openai-chat-completion.js";
import { OpenAIResponsesProvider } from "../src/services/ai/providers/openai-responses.js";
import { OrcaRouterProvider } from "../src/services/ai/providers/orcarouter.js";
import type { ChatCompletionTool } from "../src/services/ai/tools/tool-schema.js";

const toolSchema: ChatCompletionTool = {
  type: "function",
  function: {
    name: "save_memories",
    description: "Save memories",
    parameters: { type: "object", properties: {}, required: [] },
  },
};

const validPayload = {
  summary: "Captured technical memory",
  type: "feature",
  tags: ["usage"],
};

class FakeSessionManager {
  private readonly messages: any[] = [];
  getSession(): any {
    return null;
  }
  createSession(): any {
    return { id: "session-1" };
  }
  getMessages(): any[] {
    return this.messages;
  }
  getLastSequence(): number {
    return this.messages.length - 1;
  }
  addMessage(message: any): void {
    this.messages.push(message);
  }
  updateSession(): void {}
}

function makeProviderConfig(overrides: Record<string, unknown> = {}) {
  return {
    model: "test/model",
    apiUrl: "https://example.invalid/v1",
    apiKey: "test-key",
    maxIterations: 3,
    iterationTimeout: 5000,
    ...overrides,
  };
}

function replySequence(bodies: unknown[]) {
  let index = 0;
  globalThis.fetch = (async () => {
    const body = bodies[index++] ?? bodies[bodies.length - 1];
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => body,
      text: async () => JSON.stringify(body),
    } as Response;
  }) as unknown as typeof fetch;
}

function failHttp(status = 503) {
  globalThis.fetch = (async () =>
    new Response("unavailable", {
      status,
      statusText: "Service Unavailable",
    })) as unknown as typeof fetch;
}

interface ProviderCase {
  name: string;
  create: () => BaseAIProvider;
  singleReply: unknown;
  expectedSingle: CaptureTokenUsage;
  retryReply: unknown;
  expectedSummed: CaptureTokenUsage;
  noUsageReply: unknown;
}

const providerCases: ProviderCase[] = [
  {
    name: "OpenAIChatCompletionProvider",
    create: () =>
      new OpenAIChatCompletionProvider(makeProviderConfig(), new FakeSessionManager() as any),
    singleReply: {
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            content: null,
            tool_calls: [
              {
                id: "call-1",
                type: "function",
                function: { name: "save_memories", arguments: JSON.stringify(validPayload) },
              },
            ],
          },
        },
      ],
      usage: {
        prompt_tokens: 1200,
        completion_tokens: 180,
        prompt_tokens_details: { cached_tokens: 300 },
      },
    },
    expectedSingle: {
      inputTokens: 1200,
      outputTokens: 180,
      cacheReadTokens: 300,
      cacheWriteTokens: null,
    },
    retryReply: {
      choices: [{ finish_reason: "stop", message: { content: "Let me check again" } }],
      usage: {
        prompt_tokens: 400,
        completion_tokens: 40,
        prompt_tokens_details: { cached_tokens: 100 },
      },
    },
    expectedSummed: {
      inputTokens: 1600,
      outputTokens: 220,
      cacheReadTokens: 400,
      cacheWriteTokens: null,
    },
    noUsageReply: {
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            content: null,
            tool_calls: [
              {
                id: "call-1",
                type: "function",
                function: { name: "save_memories", arguments: JSON.stringify(validPayload) },
              },
            ],
          },
        },
      ],
    },
  },
  {
    name: "OrcaRouterProvider",
    create: () =>
      new OrcaRouterProvider(
        makeProviderConfig({ model: "openai/gpt-5.5" }),
        new FakeSessionManager() as any
      ),
    singleReply: {
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            content: null,
            tool_calls: [
              {
                id: "call-1",
                type: "function",
                function: { name: "save_memories", arguments: JSON.stringify(validPayload) },
              },
            ],
          },
        },
      ],
      usage: {
        prompt_tokens: 850,
        completion_tokens: 90,
        prompt_tokens_details: { cached_tokens: 250 },
      },
    },
    expectedSingle: {
      inputTokens: 850,
      outputTokens: 90,
      cacheReadTokens: 250,
      cacheWriteTokens: null,
    },
    retryReply: {
      choices: [{ finish_reason: "stop", message: { content: "Retry please" } }],
      usage: {
        prompt_tokens: 150,
        completion_tokens: 10,
      },
    },
    expectedSummed: {
      inputTokens: 1000,
      outputTokens: 100,
      cacheReadTokens: 250,
      cacheWriteTokens: null,
    },
    noUsageReply: {
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            content: null,
            tool_calls: [
              {
                id: "call-1",
                type: "function",
                function: { name: "save_memories", arguments: JSON.stringify(validPayload) },
              },
            ],
          },
        },
      ],
    },
  },
  {
    name: "OpenAIResponsesProvider",
    create: () =>
      new OpenAIResponsesProvider(makeProviderConfig(), new FakeSessionManager() as any),
    singleReply: {
      id: "resp-1",
      object: "response",
      model: "m",
      status: "completed",
      output: [
        {
          type: "function_call",
          name: "save_memories",
          arguments: JSON.stringify(validPayload),
        },
      ],
      usage: {
        input_tokens: 1000,
        output_tokens: 150,
        input_tokens_details: { cached_tokens: 500 },
      },
    },
    expectedSingle: {
      inputTokens: 1000,
      outputTokens: 150,
      cacheReadTokens: 500,
      cacheWriteTokens: null,
    },
    retryReply: {
      id: "resp-0",
      object: "response",
      model: "m",
      status: "completed",
      output: [{ type: "message", content: "Checking" }],
      usage: {
        input_tokens: 300,
        output_tokens: 25,
        input_tokens_details: { cached_tokens: 100 },
      },
    },
    expectedSummed: {
      inputTokens: 1300,
      outputTokens: 175,
      cacheReadTokens: 600,
      cacheWriteTokens: null,
    },
    noUsageReply: {
      id: "resp-1",
      object: "response",
      model: "m",
      status: "completed",
      output: [
        {
          type: "function_call",
          name: "save_memories",
          arguments: JSON.stringify(validPayload),
        },
      ],
    },
  },
  {
    name: "AnthropicMessagesProvider",
    create: () =>
      new AnthropicMessagesProvider(makeProviderConfig(), new FakeSessionManager() as any),
    singleReply: {
      id: "msg-1",
      type: "message",
      role: "assistant",
      model: "m",
      stop_reason: "tool_use",
      content: [
        {
          type: "tool_use",
          id: "tool-1",
          name: "save_memories",
          input: validPayload,
        },
      ],
      usage: {
        input_tokens: 1100,
        output_tokens: 140,
        cache_read_input_tokens: 350,
        cache_creation_input_tokens: 120,
      },
    },
    expectedSingle: {
      inputTokens: 1100,
      outputTokens: 140,
      cacheReadTokens: 350,
      cacheWriteTokens: 120,
    },
    retryReply: {
      id: "msg-0",
      type: "message",
      role: "assistant",
      model: "m",
      stop_reason: "end_turn",
      content: [{ type: "text", text: "Let me try again" }],
      usage: {
        input_tokens: 200,
        output_tokens: 30,
        cache_read_input_tokens: 50,
        cache_creation_input_tokens: 80,
      },
    },
    expectedSummed: {
      inputTokens: 1300,
      outputTokens: 170,
      cacheReadTokens: 400,
      cacheWriteTokens: 200,
    },
    noUsageReply: {
      id: "msg-1",
      type: "message",
      role: "assistant",
      model: "m",
      stop_reason: "tool_use",
      content: [
        {
          type: "tool_use",
          id: "tool-1",
          name: "save_memories",
          input: validPayload,
        },
      ],
    },
  },
  {
    name: "MiniMaxProvider",
    create: () =>
      new MiniMaxProvider(
        makeProviderConfig({ apiUrl: "https://api.minimax.io" }),
        new FakeSessionManager() as any
      ),
    singleReply: {
      id: "mm-1",
      type: "message",
      role: "assistant",
      model: "MiniMax-M3",
      stop_reason: "tool_use",
      content: [
        {
          type: "tool_use",
          id: "tool-1",
          name: "save_memories",
          input: validPayload,
        },
      ],
      usage: {
        input_tokens: 600,
        output_tokens: 75,
        cache_read_input_tokens: 100,
        cache_creation_input_tokens: 40,
      },
    },
    expectedSingle: {
      inputTokens: 600,
      outputTokens: 75,
      cacheReadTokens: 100,
      cacheWriteTokens: 40,
    },
    retryReply: {
      id: "mm-0",
      type: "message",
      role: "assistant",
      model: "MiniMax-M3",
      stop_reason: "end_turn",
      content: [{ type: "text", text: "Retrying" }],
      usage: {
        input_tokens: 100,
        output_tokens: 25,
      },
    },
    expectedSummed: {
      inputTokens: 700,
      outputTokens: 100,
      cacheReadTokens: 100,
      cacheWriteTokens: 40,
    },
    noUsageReply: {
      id: "mm-1",
      type: "message",
      role: "assistant",
      model: "MiniMax-M3",
      stop_reason: "tool_use",
      content: [
        {
          type: "tool_use",
          id: "tool-1",
          name: "save_memories",
          input: validPayload,
        },
      ],
    },
  },
  {
    name: "GoogleGeminiProvider",
    create: () => new GoogleGeminiProvider(makeProviderConfig(), new FakeSessionManager() as any),
    singleReply: {
      candidates: [
        {
          finishReason: "STOP",
          content: {
            role: "model",
            parts: [{ functionCall: { name: "save_memories", args: validPayload } }],
          },
        },
      ],
      usageMetadata: {
        promptTokenCount: 1400,
        candidatesTokenCount: 160,
        cachedContentTokenCount: 450,
      },
    },
    expectedSingle: {
      inputTokens: 1400,
      outputTokens: 160,
      cacheReadTokens: 450,
      cacheWriteTokens: null,
    },
    retryReply: {
      candidates: [
        {
          finishReason: "STOP",
          content: {
            role: "model",
            parts: [{ text: "No tool call yet" }],
          },
        },
      ],
      usageMetadata: {
        promptTokenCount: 300,
        candidatesTokenCount: 20,
        cachedContentTokenCount: 50,
      },
    },
    expectedSummed: {
      inputTokens: 1700,
      outputTokens: 180,
      cacheReadTokens: 500,
      cacheWriteTokens: null,
    },
    noUsageReply: {
      candidates: [
        {
          finishReason: "STOP",
          content: {
            role: "model",
            parts: [{ functionCall: { name: "save_memories", args: validPayload } }],
          },
        },
      ],
    },
  },
];

describe("external API providers report capture token usage", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  for (const testCase of providerCases) {
    describe(testCase.name, () => {
      it("reports usage from a single-call reply", async () => {
        replySequence([testCase.singleReply]);
        const result = await testCase.create().executeToolCall("sys", "user", toolSchema, "sid");
        expect(result.success).toBe(true);
        expect(result.iterations).toBe(1);
        expect(result.usage).toEqual(testCase.expectedSingle);
      });

      it("sums usage across multi-iteration tool-call loops", async () => {
        replySequence([testCase.retryReply, testCase.singleReply]);
        const result = await testCase.create().executeToolCall("sys", "user", toolSchema, "sid");
        expect(result.success).toBe(true);
        expect(result.iterations).toBe(2);
        expect(result.usage).toEqual(testCase.expectedSummed);
      });

      it("leaves usage undefined when the response reports no usage", async () => {
        replySequence([testCase.noUsageReply]);
        const result = await testCase.create().executeToolCall("sys", "user", toolSchema, "sid");
        expect(result.success).toBe(true);
        expect(result.usage).toBeUndefined();
      });

      it("leaves usage undefined on an HTTP error response", async () => {
        failHttp(503);
        const result = await testCase.create().executeToolCall("sys", "user", toolSchema, "sid");
        expect(result.success).toBe(false);
        expect(result.httpStatus).toBe(503);
        expect(result.usage).toBeUndefined();
      });
    });
  }
});

describe("selectImportModel records capture token usage into diagnostics", () => {
  let spy: ReturnType<typeof spyOn> | undefined;

  afterEach(() => {
    spy?.mockRestore();
    spy = undefined;
  });

  function withImportConfig(fn: () => Promise<void>): Promise<void> {
    const previous = {
      memoryProvider: CONFIG.memoryProvider,
      memoryModel: CONFIG.memoryModel,
      memoryApiUrl: CONFIG.memoryApiUrl,
      memoryApiKey: CONFIG.memoryApiKey,
      autoCaptureLanguage: CONFIG.autoCaptureLanguage,
    };
    Object.assign(CONFIG, {
      memoryProvider: "openai-chat",
      memoryModel: "glm-5.3",
      memoryApiUrl: "https://example.invalid/v1",
      memoryApiKey: "test-key",
      autoCaptureLanguage: "en",
    });
    return fn().finally(() => {
      Object.assign(CONFIG, previous);
    });
  }

  it("copies result.usage onto diagnostics on success", async () => {
    const usage: CaptureTokenUsage = {
      inputTokens: 1200,
      outputTokens: 180,
      cacheReadTokens: 300,
      cacheWriteTokens: null,
    };
    spy = spyOn(AIProviderFactory, "createProvider").mockImplementation(
      () =>
        ({
          executeToolCall: async (): Promise<ToolCallResult> => ({
            success: true,
            data: validPayload,
            usage,
          }),
        }) as unknown as BaseAIProvider
    );

    await withImportConfig(async () => {
      const diagnostics: CaptureAttemptDiagnostics = {
        usage: { inputTokens: 999, outputTokens: 1, cacheReadTokens: null, cacheWriteTokens: null },
      };
      const summary = await selectImportModel({}).capture.summarize({
        context: "ctx",
        sessionId: "s",
        projectDirectory: "/p",
        userPrompt: "hi",
        diagnostics,
      });
      expect(summary?.summary).toBe("Captured technical memory");
      expect(diagnostics.usage).toEqual(usage);
    });
  });

  it("copies result.usage on failure and resets stale usage when absent or thrown", async () => {
    const partialUsage: CaptureTokenUsage = {
      inputTokens: 50,
      outputTokens: 0,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    };
    let nextBehaviour: () => Promise<ToolCallResult> = async () => ({
      success: false,
      error: "API error: 503",
      httpStatus: 503,
      usage: partialUsage,
    });
    spy = spyOn(AIProviderFactory, "createProvider").mockImplementation(
      () =>
        ({
          executeToolCall: () => nextBehaviour(),
        }) as unknown as BaseAIProvider
    );

    await withImportConfig(async () => {
      const diagnostics: CaptureAttemptDiagnostics = {};
      await expect(
        selectImportModel({}).capture.summarize({
          context: "ctx",
          sessionId: "s",
          projectDirectory: "/p",
          userPrompt: "hi",
          diagnostics,
        })
      ).rejects.toThrow("History capture model call failed");
      expect(diagnostics.usage).toEqual(partialUsage);

      nextBehaviour = async () => ({
        success: false,
        error: "API error: 500",
        httpStatus: 500,
      });
      const stale: CaptureAttemptDiagnostics = {
        usage: {
          inputTokens: 777,
          outputTokens: 88,
          cacheReadTokens: null,
          cacheWriteTokens: null,
        },
      };
      await expect(
        selectImportModel({}).capture.summarize({
          context: "ctx",
          sessionId: "s",
          projectDirectory: "/p",
          userPrompt: "hi",
          diagnostics: stale,
        })
      ).rejects.toThrow("History capture model call failed");
      expect(stale.usage).toBeUndefined();

      nextBehaviour = async () => {
        throw new Error("transport exploded");
      };
      const thrown: CaptureAttemptDiagnostics = {
        usage: {
          inputTokens: 777,
          outputTokens: 88,
          cacheReadTokens: null,
          cacheWriteTokens: null,
        },
      };
      await expect(
        selectImportModel({}).capture.summarize({
          context: "ctx",
          sessionId: "s",
          projectDirectory: "/p",
          userPrompt: "hi",
          diagnostics: thrown,
        })
      ).rejects.toThrow("transport exploded");
      expect(thrown.usage).toBeUndefined();
    });
  });
});
