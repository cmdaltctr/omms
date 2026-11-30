import { afterEach, describe, expect, it, mock } from "bun:test";
import type { ChatCompletionTool } from "../src/services/ai/tools/tool-schema.js";

const logged: Array<{ message: string; data?: Record<string, unknown> }> = [];
mock.module("../src/services/logger.js", () => ({
  log: (message: string, data?: Record<string, unknown>) => logged.push({ message, data }),
}));

const { OpenAIChatCompletionProvider } =
  await import("../src/services/ai/providers/openai-chat-completion.js");
const { GoogleGeminiProvider } = await import("../src/services/ai/providers/google-gemini.js");
const { OpenAIResponsesProvider } =
  await import("../src/services/ai/providers/openai-responses.js");
const { redactTraceText } = await import("../src/services/capture-diagnostics.js");
const { redactSecrets } = await import("../src/utils/redact-secrets.js");
const { callExternalAPI } = await import("../src/services/user-profile/profile-model-checks.js");

const toolSchema: ChatCompletionTool = {
  type: "function",
  function: {
    name: "save_memories",
    description: "Save memories",
    parameters: { type: "object", properties: {}, required: [] },
  },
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

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  logged.length = 0;
});

describe("Task 1.5 provider logging, Gemini header auth, and secret redaction", () => {
  it("logs only argumentsLength (never raw item.arguments) on OpenAI Responses parse failure", async () => {
    const apiKey = "sk-resp-secret-value-987654";
    const provider = new OpenAIResponsesProvider(
      { model: "gpt-4o-mini", apiUrl: "https://api.example.invalid/v1", apiKey },
      new FakeSessionManager() as never
    );

    const rawArgs = '{"summary": "PRIVATE_ARGUMENT_TEXT';
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          status: "completed",
          output: [
            {
              type: "function_call",
              name: "save_memories",
              call_id: "c1",
              arguments: rawArgs,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as unknown as typeof fetch;

    const result = await provider.executeToolCall("sys", "usr", toolSchema, "s1", 1, 5000);
    expect(result.success).toBe(false);
    const serializedLogs = JSON.stringify(logged);
    expect(serializedLogs).not.toContain("PRIVATE_ARGUMENT_TEXT");
    const parseEntry = logged.find((e) => e.message === "Failed to parse function call arguments");
    expect(parseEntry?.data?.argumentsLength).toBe(rawArgs.length);
  });

  it("sends Gemini API key in x-goog-api-key header (never URL query) and redacts catch errors", async () => {
    const apiKey = "AIzaSySecretKey1234567890abcdef";
    const provider = new GoogleGeminiProvider(
      {
        model: "gemini-2.5-flash",
        apiUrl: "https://generativelanguage.example.invalid/v1beta",
        apiKey,
      },
      new FakeSessionManager() as never
    );

    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedHeaders = Object.fromEntries(new Headers(init?.headers).entries());
      throw new Error(`network failure while connecting with ${apiKey}`);
    }) as unknown as typeof fetch;

    const result = await provider.executeToolCall("sys", "usr", toolSchema, "s1", 1, 5000);
    expect(result.success).toBe(false);
    expect(capturedUrl).not.toContain("?key=");
    expect(capturedUrl).not.toContain(apiKey);
    expect(capturedHeaders["x-goog-api-key"]).toBe(apiKey);
    expect(result.error).not.toContain(apiKey);
    expect(result.error).toContain("[redacted]");
  });

  it("redacts apiKey from OpenAI Chat Completion error body msg and catch errors", async () => {
    const apiKey = "sk-chat-secret-key-abcdef123";
    const provider = new OpenAIChatCompletionProvider(
      { model: "gpt-4o-mini", apiUrl: "https://api.example.invalid/v1", apiKey },
      new FakeSessionManager() as never
    );

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ status: 401, msg: `Invalid key ${apiKey}` }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as unknown as typeof fetch;

    const bodyErr = await provider.executeToolCall("sys", "usr", toolSchema, "s1", 1, 5000);
    expect(bodyErr.success).toBe(false);
    expect(bodyErr.error).not.toContain(apiKey);
    expect(JSON.stringify(logged)).not.toContain(apiKey);

    globalThis.fetch = (async () => {
      throw new Error(`connect error using ${apiKey}`);
    }) as unknown as typeof fetch;

    const catchErr = await provider.executeToolCall("sys", "usr", toolSchema, "s1", 1, 5000);
    expect(catchErr.success).toBe(false);
    expect(catchErr.error).not.toContain(apiKey);
  });

  it("redacts rerankerApiKey in captureDiagnostics and all configured keys in redactSecrets & profile checks", async () => {
    const trace = redactTraceText("rerank failed with rr-secret-key-0001", {
      rerankerApiKey: "rr-secret-key-0001",
    });
    expect(trace).not.toContain("rr-secret-key-0001");
    expect(trace).toContain("[REDACTED]");

    const config = {
      memoryModel: "m",
      memoryApiUrl: "https://api.example.invalid/v1",
      memoryApiKey: "mem-secret-1111",
      embeddingApiKey: "emb-secret-2222",
      rerankerApiKey: "rr-secret-3333",
      webServerApiToken: "tok-secret-4444",
      webServerAuthPassword: "pwd-secret-5555",
    };
    const combined =
      "leaked mem-secret-1111 emb-secret-2222 rr-secret-3333 tok-secret-4444 pwd-secret-5555 https://x/?key=abc12345";
    const redacted = redactSecrets(combined, config);
    expect(redacted).not.toContain("mem-secret-1111");
    expect(redacted).not.toContain("emb-secret-2222");
    expect(redacted).not.toContain("rr-secret-3333");
    expect(redacted).not.toContain("tok-secret-4444");
    expect(redacted).not.toContain("pwd-secret-5555");
    expect(redacted).not.toContain("abc12345");

    globalThis.fetch = (async () =>
      new Response("upstream rejected mem-secret-1111 and emb-secret-2222", {
        status: 401,
      })) as unknown as typeof fetch;

    await expect(callExternalAPI("sys", "usr", config)).rejects.toThrow(
      /External API error: 401 upstream rejected \[redacted\] and \[redacted\]/
    );
  });
});
