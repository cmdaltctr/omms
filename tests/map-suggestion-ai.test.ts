import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildAiResolvePrompt,
  suggestMapTargetsWithAi,
  type AiSmartResolveConfig,
} from "../src/importer/map-suggestion-ai.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makeConfig(overrides: Partial<AiSmartResolveConfig> = {}): AiSmartResolveConfig {
  return {
    storagePath: "/tmp/storage",
    memoryProvider: "openai-chat",
    memoryModel: "gpt-4o-mini",
    memoryApiUrl: "https://api.example.com/v1",
    memoryApiKey: "test-key",
    smartResolveAiFallback: true,
    ...overrides,
  };
}

describe("AI-assisted Smart resolve fallback", () => {
  it("skips without calling the model when disabled", async () => {
    let called = false;
    const outcome = await suggestMapTargetsWithAi(
      ["/code/old-repo"],
      [{ path: "/code/new-repo", remote: null }],
      makeConfig({ smartResolveAiFallback: false }),
      {
        runTool: async () => {
          called = true;
          return { success: true, data: { results: [] } };
        },
      }
    );
    expect(called).toBe(false);
    expect(outcome).toEqual({ suggestions: {}, skipped: "disabled" });
  });

  it("skips cleanly when the external memory model is not configured", async () => {
    let called = false;
    const outcome = await suggestMapTargetsWithAi(
      ["/code/old-repo"],
      [],
      makeConfig({ memoryModel: "", memoryApiUrl: "", memoryApiKey: "" }),
      {
        runTool: async () => {
          called = true;
          return { success: true, data: { results: [] } };
        },
      }
    );
    expect(called).toBe(false);
    expect(outcome).toEqual({ suggestions: {}, skipped: "unconfigured" });
  });

  it("accepts OrcaRouter defaults when an API key is set and strips URL credentials from remotes", async () => {
    let seenPrompt = "";
    const ready = await suggestMapTargetsWithAi(
      ["/code/old-repo"],
      [{ path: "/code/new-repo", remote: "https://alice:secret-pat@github.com/org/new-repo.git" }],
      makeConfig({
        memoryProvider: "orcarouter",
        memoryModel: "",
        memoryApiUrl: "",
        memoryApiKey: "orca-real-key",
      }),
      {
        runTool: async (_system, user) => {
          seenPrompt = user;
          return { success: true, data: { results: [] } };
        },
      }
    );
    expect(ready.skipped).toBeUndefined();
    expect(seenPrompt).toContain("https://github.com/org/new-repo.git");
    expect(seenPrompt).not.toContain("secret-pat");
    expect(seenPrompt).not.toContain("alice:");

    const missingKey = await suggestMapTargetsWithAi(
      ["/code/old-repo"],
      [],
      makeConfig({
        memoryProvider: "orcarouter",
        memoryModel: "",
        memoryApiUrl: "",
        memoryApiKey: "",
      }),
      {
        runTool: async () => ({ success: true, data: { results: [] } }),
      }
    );
    expect(missingKey).toEqual({ suggestions: {}, skipped: "unconfigured" });
  });

  it("sends only missing paths and known project paths and git remotes", async () => {
    const base = mkdtempSync(join(tmpdir(), "omms-ai-resolve-"));
    dirs.push(base);
    const existing = join(base, "omrs");
    mkdirSync(join(existing, ".git"), { recursive: true });
    let seenUserPrompt = "";
    const outcome = await suggestMapTargetsWithAi(
      ["/code/rag-mcp-exp1", "/code/scratch-throwaway"],
      [{ path: existing, remote: "https://github.com/org/omrs.git" }],
      makeConfig(),
      {
        runTool: async (_system, user) => {
          seenUserPrompt = user;
          return {
            success: true,
            data: {
              results: [
                {
                  directory: "/code/rag-mcp-exp1",
                  action: "map",
                  target: existing,
                  reason: "Renamed RAG repository",
                },
                {
                  directory: "/code/scratch-throwaway",
                  action: "ignore",
                  reason: "Throwaway scratch folder",
                },
              ],
            },
          };
        },
      }
    );
    expect(seenUserPrompt).toContain("/code/rag-mcp-exp1");
    expect(seenUserPrompt).toContain(`${existing} (remote: https://github.com/org/omrs.git)`);
    expect(buildAiResolvePrompt(["/a"], [{ path: "/b", remote: null }])).not.toContain(
      "transcript"
    );
    expect(outcome).toEqual({
      suggestions: {
        "/code/rag-mcp-exp1": {
          kind: "map",
          target: existing,
          confidence: "guess",
          source: "ai",
          reason: "Renamed RAG repository",
        },
        "/code/scratch-throwaway": {
          kind: "ignore",
          reason: "ai",
          source: "ai",
          detail: "Throwaway scratch folder",
        },
      },
    });
  });

  it("discards AI map targets that do not exist on disk and unknown directories", async () => {
    const base = mkdtempSync(join(tmpdir(), "omms-ai-missing-"));
    dirs.push(base);
    const missingTarget = join(base, "does-not-exist");
    const outcome = await suggestMapTargetsWithAi(
      ["/code/orphan-a"],
      [{ path: missingTarget, remote: null }],
      makeConfig(),
      {
        runTool: async () => ({
          success: true,
          data: {
            results: [
              {
                directory: "/code/orphan-a",
                action: "map",
                target: missingTarget,
                reason: "Guess",
              },
              { directory: "/code/not-requested", action: "ignore", reason: "Injected" },
            ],
          },
        }),
      }
    );
    expect(outcome).toEqual({ suggestions: {} });
  });

  it("falls back safely when the model call throws or fails", async () => {
    const thrown = await suggestMapTargetsWithAi(["/code/orphan-a"], [], makeConfig(), {
      runTool: async () => {
        throw new Error("secret sk-live-123 failed");
      },
    });
    expect(thrown.suggestions).toEqual({});
    expect(thrown.error).toBeTruthy();
    expect(thrown.error).not.toContain("sk-live-123");

    const failed = await suggestMapTargetsWithAi(["/code/orphan-a"], [], makeConfig(), {
      runTool: async () => ({ success: false, httpStatus: 500 }),
    });
    expect(failed.suggestions).toEqual({});
    expect(failed.error).toBeTruthy();
  });
});
