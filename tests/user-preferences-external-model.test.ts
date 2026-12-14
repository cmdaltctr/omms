import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { initConfig } from "../src/config.js";
import { resetStoreHandles } from "../src/services/spaces/store-handles.js";
import { createExternalPreferenceModel } from "../src/services/user-preferences/external-model.js";

describe("createExternalPreferenceModel", () => {
  let root: string;
  let storeDir: string;
  let globalConfigPath: string;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "omms-up-ext-model-"));
    storeDir = join(root, "space");
    mkdirSync(storeDir, { recursive: true });
    const configDir = join(homedir(), ".config", "omms");
    mkdirSync(configDir, { recursive: true });
    globalConfigPath = join(configDir, "omms.jsonc");
    writeFileSync(globalConfigPath, JSON.stringify({ storagePath: storeDir }), "utf8");
    initConfig("/nonexistent-project");
    await resetStoreHandles();
  });

  afterEach(async () => {
    rmSync(globalConfigPath, { force: true });
    initConfig("/nonexistent-project");
    await resetStoreHandles();
    rmSync(root, { recursive: true, force: true });
  });

  test("never opens or writes ai-sessions.db on disk during or after a preference model call", async () => {
    let dbExistedDuringFlight = false;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch() {
        dbExistedDuringFlight = existsSync(join(storeDir, "ai-sessions.db"));
        return Response.json({
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "call_pref_1",
                    type: "function",
                    function: {
                      name: "record_user_preferences",
                      arguments: JSON.stringify({
                        items: [{ new: "Use British spelling in documentation." }],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        });
      },
    });

    try {
      const model = createExternalPreferenceModel({
        memoryProvider: "openai-chat",
        memoryModel: "gpt-test",
        memoryApiUrl: `http://127.0.0.1:${server.port}/v1`,
        memoryApiKey: "test-key",
      });
      const reply = await model.complete(
        "Extract preferences.",
        "Always use British spelling in documentation."
      );

      expect(JSON.parse(reply)).toEqual({
        items: [{ new: "Use British spelling in documentation." }],
      });
      expect(dbExistedDuringFlight).toBe(false);
      expect(existsSync(join(storeDir, "ai-sessions.db"))).toBe(false);
    } finally {
      server.stop(true);
    }
  });

  test("does not propagate upstream HTTP error bodies that echo prompt text", async () => {
    const echoedPromptSecret = "ECHOED_PROMPT_SECRET_PHRASE_4242";
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch() {
        return new Response(
          JSON.stringify({
            error: { message: `Invalid prompt payload: ${echoedPromptSecret}` },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      },
    });

    try {
      const model = createExternalPreferenceModel({
        memoryProvider: "openai-chat",
        memoryModel: "gpt-test",
        memoryApiUrl: `http://127.0.0.1:${server.port}/v1`,
        memoryApiKey: "test-key",
      });

      let caught: Error | null = null;
      try {
        await model.complete("Extract preferences.", `Prompt holding ${echoedPromptSecret}`);
      } catch (error) {
        caught = error as Error;
      }

      expect(caught).not.toBeNull();
      expect(caught?.message).toContain("400");
      expect(caught?.message).not.toContain(echoedPromptSecret);
      expect(existsSync(join(storeDir, "ai-sessions.db"))).toBe(false);
    } finally {
      server.stop(true);
    }
  });
});
