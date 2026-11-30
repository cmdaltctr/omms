import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import * as configModule from "../src/config.js";
import { CONFIG, initConfig, refreshConfigIfChanged } from "../src/config.js";
import { saveCaptureAttempt, hasCaptureAttempts } from "../src/services/capture-attempt-store.js";
import {
  buildCaptureAttemptRecord,
  emitCaptureAttempt,
} from "../src/services/capture-diagnostics.js";
import { chatStore } from "../src/services/chat/chat-runtime.js";
import { memoryClient } from "../src/services/client.js";
import { EmbeddingService } from "../src/services/embedding.js";
import { routeSpaces } from "../src/services/space-routes.js";
import { createStoredSpace, spaceFiles } from "../src/services/spaces/registry-store.js";
import {
  registeredStoreResets,
  resetStoreHandles,
  spaceGeneration,
} from "../src/services/spaces/store-handles.js";
import {
  readAntigravityCaptureCursor,
  writeAntigravityCaptureCursor,
} from "../src/services/storage/antigravity-capture-cursors.js";
import {
  countCaptureRetries,
  enqueueCaptureRetry,
} from "../src/services/storage/capture-retry-queue.js";
import {
  readClaudeCaptureCursor,
  writeClaudeCaptureCursor,
} from "../src/services/storage/claude-capture-cursors.js";
import { ensureTursoReady } from "../src/services/turso/ready.js";
import { tursoShardManager } from "../src/services/turso/shard-manager.js";
import { startAutoProfileCleanup } from "../src/services/user-profile/auto-cleanup.js";
import {
  getCategoryCleanupJob,
  startCategoryCleanupJob,
} from "../src/services/user-profile/category-cleanup-job.js";
import { userProfileManager } from "../src/services/user-profile/user-profile-manager.js";
import { userPromptManager } from "../src/services/user-prompt/user-prompt-manager.js";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

describe("space switch isolation and generation guards", () => {
  afterEach(async () => {
    await resetStoreHandles();
    for (const dir of tempDirs.splice(0)) {
      await cleanupTursoTestDirectory(dir);
    }
    const omms = join(homedir(), ".omms");
    rmSync(join(omms, "spaces.json"), { force: true });
    await cleanupTursoTestDirectory(join(omms, "spaces"));
  });

  it("increments spaceGeneration synchronously on resetStoreHandles and resets prepared caches", async () => {
    const spaceA = makeTempDir("omms-iso-a-");
    const spaceB = makeTempDir("omms-iso-b-");
    CONFIG.storagePath = spaceA;

    await saveCaptureAttempt({
      host: "claude-code",
      sourceType: "hook",
      sessionId: "s-a",
      durationMs: 5,
      outcome: "saved",
    });
    await writeClaudeCaptureCursor("s-a", "entry-1", { storagePath: spaceA });
    await writeAntigravityCaptureCursor("conv-a", 3, { storagePath: spaceA });
    await enqueueCaptureRetry(
      {
        host: "pi",
        hostSessionId: "s-a",
        sourceType: "prompt",
        projectDirectory: spaceA,
        userPrompt: "remember A",
        promptId: "turn-1",
        textResponses: ["noted"],
        toolCalls: [],
      },
      { reason: "rate_limit" },
      { storagePath: spaceA, captureRetryRetentionHours: 24 }
    );
    const chatA = await chatStore({ storagePath: spaceA });
    expect(existsSync(join(spaceA, "chats.db"))).toBe(true);
    expect(chatA).toBeDefined();

    const beforeGen = spaceGeneration();
    CONFIG.storagePath = spaceB;
    const resetPromise = resetStoreHandles();
    expect(spaceGeneration()).toBe(beforeGen + 1);
    await resetPromise;

    // Newly prepared stores in space B start completely empty (tables created fresh in space B).
    expect(await hasCaptureAttempts("claude-code")).toBe(false);
    expect(await readClaudeCaptureCursor("s-a", { storagePath: spaceB })).toBeNull();
    expect(await readAntigravityCaptureCursor("conv-a", { storagePath: spaceB })).toBeNull();
    expect(await countCaptureRetries({ storagePath: spaceB })).toEqual({
      opencode: 0,
      pi: 0,
      "claude-code": 0,
      antigravity: 0,
    });
    const chatB = await chatStore({ storagePath: spaceB });
    expect(chatB).not.toBe(chatA);
    expect(existsSync(join(spaceB, "chats.db"))).toBe(true);
    expect(registeredStoreResets()).toContain("memory-client");
  });

  it("aborts in-flight async store initialization when the active space changes mid-flight", async () => {
    const spaceA = makeTempDir("omms-race-a-");
    const spaceB = makeTempDir("omms-race-b-");
    CONFIG.storagePath = spaceA;
    await resetStoreHandles();

    // Start async initializers in space A, then synchronously switch to space B before awaiting.
    const resultsPromise = Promise.allSettled([
      tursoShardManager.getAllShards("user", ""),
      ensureTursoReady(),
      userPromptManager.savePrompt("race", "m1", spaceA, "race prompt"),
      memoryClient.listMemories("container-tag"),
    ]);
    CONFIG.storagePath = spaceB;
    const resetPromise = resetStoreHandles();

    const [shardResult, readyResult, promptResult, clientSettled] = await resultsPromise;
    expect(shardResult.status).toBe("rejected");
    expect(readyResult.status).toBe("rejected");
    expect(promptResult.status).toBe("rejected");
    expect(clientSettled.status).toBe("fulfilled");
    if (clientSettled.status === "fulfilled") {
      expect(clientSettled.value.success).toBe(false);
    }
    await resetPromise;

    // Fresh calls in space B succeed cleanly after the switch completes.
    await expect(tursoShardManager.getAllShards("user", "")).resolves.toEqual([]);
  });

  it("drops category cleanup job state and aborts auto profile cleanup on space switch", async () => {
    const spaceA = makeTempDir("omms-cleanup-a-");
    const spaceB = makeTempDir("omms-cleanup-b-");
    CONFIG.storagePath = spaceA;
    await resetStoreHandles();

    await userProfileManager.createProfile(
      "u1",
      "User One",
      "u1",
      "u1@example.com",
      {
        preferences: [
          {
            category: "style",
            description: "Prefers dark mode",
            confidence: 0.9,
            evidence_count: 2,
          },
          {
            category: "style",
            description: "Uses dark theme",
            confidence: 0.8,
            evidence_count: 1,
          },
        ],
        patterns: [],
        workflows: [],
      },
      2
    );

    let releaseCleanup!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseCleanup = resolve;
    });
    const autoPromise = startAutoProfileCleanup("u1", {
      settings: { memoryProvider: "openai", memoryModel: "gpt-4o-mini" },
      callBatch: async () => {
        await gate;
        return {
          diff: { merged: [], removed: [{ id: "pref_1", reason: "dup" }] },
          mergedItems: {},
        };
      },
    });

    startCategoryCleanupJob(
      "u1",
      { memoryProvider: "openai", memoryModel: "gpt-4o-mini" },
      {
        callModel: async () => ({ merged: [], removed: [] }),
      }
    );
    expect(getCategoryCleanupJob("u1")).not.toBeNull();

    CONFIG.storagePath = spaceB;
    await resetStoreHandles();
    expect(getCategoryCleanupJob("u1")).toBeNull();

    releaseCleanup();
    expect(await autoPromise).toEqual({ status: "conflict" });
    expect(await userProfileManager.getActiveProfile("u1")).toBeNull();
  });

  it("refuses POST /api/spaces/:id/switch with 409 when a background job is running", async () => {
    const projectDir = makeTempDir("omms-route-busy-");
    mkdirSync(projectDir, { recursive: true });
    initConfig(projectDir);
    const files = spaceFiles(join(homedir(), ".omms"));
    const second = await createStoredSpace(files, "Second Space");
    refreshConfigIfChanged(projectDir);

    const blocked = await routeSpaces(
      `/api/spaces/${second.id}/switch`,
      "POST",
      async () => ({}),
      projectDir,
      configModule,
      { hasActiveImportJob: () => true }
    );
    expect(blocked?.status).toBe(409);
    expect((blocked?.body as { code?: string }).code).toBe("busy");

    const allowed = await routeSpaces(
      `/api/spaces/${second.id}/switch`,
      "POST",
      async () => ({}),
      projectDir,
      configModule,
      { hasActiveImportJob: () => false }
    );
    expect(allowed?.status).toBe(200);
  });

  it("ignores stale EmbeddingService warmup results when settings change mid-flight", async () => {
    let url = "http://127.0.0.1:65535/v1/embeddings-a";
    let model = "model-a";
    const service = new EmbeddingService(() => ({
      embeddingApiUrl: url,
      embeddingModel: model,
    }));

    const originalFetch = globalThis.fetch;
    const resolvers: Array<(res: Response) => void> = [];
    globalThis.fetch = (() =>
      new Promise<Response>((resolve) => {
        resolvers.push(resolve);
      })) as unknown as typeof fetch;

    try {
      const warmupA = service.warmup();
      url = "http://127.0.0.1:65535/v1/embeddings-b";
      model = "model-b";
      // Trigger resetIfSettingsChanged() while warmupA is still in flight.
      const warmupB = service.warmup();
      const [probeA, probeB] = resolvers;
      probeA?.(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      await expect(warmupA).rejects.toThrow(/changed/i);
      probeB?.(new Response(JSON.stringify({ error: "fail" }), { status: 500 }));
      await expect(warmupB).rejects.toThrow(/500|health check/i);
      expect(service.isWarmedUp).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("drops stale un-awaited emitCaptureAttempt writes when the active space switches", async () => {
    const spaceA = makeTempDir("omms-attempt-a-");
    const spaceB = makeTempDir("omms-attempt-b-");
    CONFIG.storagePath = spaceA;
    await resetStoreHandles();

    const record = buildCaptureAttemptRecord(
      { host: "pi", sourceType: "live-capture", sessionId: "race-attempt" },
      {},
      "skipped",
      1
    );
    emitCaptureAttempt(record, {}, {});
    CONFIG.storagePath = spaceB;
    await resetStoreHandles();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(await hasCaptureAttempts("pi")).toBe(false);
  });
});
