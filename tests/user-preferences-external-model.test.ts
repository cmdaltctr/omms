import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createExternalPreferenceModel } from "../src/services/user-preferences/external-model.js";
import {
  PreferenceModelTimeoutError,
  runPreferenceLearningStep,
} from "../src/services/user-preferences/learning-step.js";
import { userPreferencesPathsForFolder } from "../src/services/user-preferences/paths.js";
import { readUserPreferencesSnapshot } from "../src/services/user-preferences/store.js";

const tempDirs: string[] = [];
const servers: Array<{ stop: (closeActiveConnections?: boolean) => void }> = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("createExternalPreferenceModel (UP-REV-01 & UP-REV-02)", () => {
  test("returns rejected_reply and never sends a save_memories retry prompt across anthropic, openai-responses and google-gemini plain-text replies", async () => {
    const dir = mkdtempSync(join(tmpdir(), "omms-ext-pref-providers-"));
    tempDirs.push(dir);
    const paths = userPreferencesPathsForFolder(dir);

    const requestsByPath: Array<{ pathname: string; body: unknown }> = [];
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const pathname = new URL(req.url).pathname;
        const body = await req.json();
        requestsByPath.push({ pathname, body });
        if (pathname.endsWith("/messages")) {
          return Response.json({
            id: "msg_1",
            type: "message",
            role: "assistant",
            model: "claude-test",
            stop_reason: "end_turn",
            content: [{ type: "text", text: "Plain text without tool_use" }],
          });
        }
        if (pathname.endsWith("/responses")) {
          return Response.json({
            id: "resp_1",
            object: "response",
            model: "gpt-test",
            status: "completed",
            output: [{ type: "message", content: "Plain text without function_call" }],
          });
        }
        if (pathname.includes(":generateContent")) {
          return Response.json({
            candidates: [
              {
                finishReason: "STOP",
                content: {
                  role: "model",
                  parts: [{ text: "Plain text without functionCall" }],
                },
              },
            ],
          });
        }
        return new Response("unexpected endpoint", { status: 404 });
      },
    });
    servers.push(server);

    const apiUrl = `http://127.0.0.1:${server.port}/v1`;
    for (const [idx, memoryProvider] of [
      "anthropic",
      "openai-responses",
      "google-gemini",
    ].entries()) {
      const model = createExternalPreferenceModel({
        memoryProvider,
        memoryModel: "test-model",
        memoryApiUrl: apiUrl,
        memoryApiKey: "test-key",
      });
      const res = await runPreferenceLearningStep({
        host: "claude-code",
        sessionId: "ses-providers",
        projectPath: dir,
        paths,
        config: { userPreferences: true, autoCaptureEnabled: true },
        model,
        resolveChangedFiles: async () => ({ projectPath: dir, changedFiles: [] }),
        messages: [{ id: `u-${idx}`, text: "Please always use British spelling in docs." }],
      });
      expect(res.outcome).toBe("rejected_reply");
      expect(res.code).toBe("invalid_reply");
      expect(res.processedCount).toBe(1);
    }

    // One HTTP request per provider — never a second iteration asking for `save_memories`.
    expect(requestsByPath).toHaveLength(3);
    expect(JSON.stringify(requestsByPath)).not.toContain("save_memories");
    expect(readUserPreferencesSnapshot(paths).state.processed).toEqual([
      "claude-code:ses-providers:u-0",
      "claude-code:ses-providers:u-1",
      "claude-code:ses-providers:u-2",
    ]);
  });

  test("distinguishes malformed HTTP 200 replies (returns empty string) from HTTP 500 and timeout failures (throws)", async () => {
    let mode: "malformed" | "http500" | "slow" = "malformed";
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch() {
        if (mode === "malformed") {
          return Response.json({
            choices: [
              {
                finish_reason: "tool_calls",
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "tc_1",
                      type: "function",
                      function: { name: "record_user_preferences", arguments: "{bad" },
                    },
                  ],
                },
              },
            ],
          });
        }
        if (mode === "http500") {
          return new Response("gateway failure", { status: 500 });
        }
        await new Promise((done) => setTimeout(done, 150));
        return Response.json({ choices: [] });
      },
    });
    servers.push(server);

    const model = createExternalPreferenceModel({
      memoryProvider: "openai-chat",
      memoryModel: "test-model",
      memoryApiUrl: `http://127.0.0.1:${server.port}/v1`,
      memoryApiKey: "test-key",
      autoCaptureIterationTimeout: 35,
    });

    expect(await model.complete("sys", "user")).toBe("");

    mode = "http500";
    await expect(model.complete("sys", "user")).rejects.toThrow(/API error: 500/);

    mode = "slow";
    await expect(model.complete("sys", "user")).rejects.toBeInstanceOf(PreferenceModelTimeoutError);
  });
});
