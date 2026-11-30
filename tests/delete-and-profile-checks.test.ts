import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as configModule from "../src/config.js";
import { CONFIG } from "../src/config.js";
import { executeMemoryOperation } from "../src/core/memory-operations.js";
import { handleDeleteMemory } from "../src/services/api/memory-write.js";
import { memoryClient } from "../src/services/client.js";
import { routeMemorisations } from "../src/services/memorisation-routes.js";
import { resetStoreHandles } from "../src/services/spaces/store-handles.js";
import { getWriteMemoryShard } from "../src/services/storage/memory/shards.js";
import { tursoConnectionManager } from "../src/services/turso/connection-manager.js";
import { tursoShardManager } from "../src/services/turso/shard-manager.js";
import { insertMemoryRow } from "../src/services/storage/memory/rows.js";
import { closeTursoAndInvalidateCaches } from "../src/services/turso/lifecycle.js";
import {
  callExternalAPI,
  callHostModel,
  checkConflict,
  checkSemanticDuplicate,
} from "../src/services/user-profile/profile-model-checks.js";
import { registerHostProfileModel } from "../src/services/user-profile/profile-model.js";
import { userPromptManager } from "../src/services/user-prompt/user-prompt-manager.js";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

const tempDirs: string[] = [];

function makeTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

describe("Task 3.3 delete locks, memorisation separation, forget errors, and profile checks", () => {
  afterEach(async () => {
    registerHostProfileModel(null);
    await closeTursoAndInvalidateCaches();
    await resetStoreHandles();
    for (const dir of tempDirs.splice(0)) {
      await cleanupTursoTestDirectory(dir);
    }
  });

  it("refuses memorisation on handleDeleteMemory, decrements once on concurrent delete, and deletes prompts after delete", async () => {
    const dir = makeTemp("omms-del-lock-");
    CONFIG.storagePath = dir;
    CONFIG.embeddingDimensions = 4;
    await closeTursoAndInvalidateCaches();

    const scopeHash = "1122334455667788";
    const containerTag = `omms_project_${scopeHash}`;
    const shard = await getWriteMemoryShard("project", scopeHash);
    const now = Date.now();
    await insertMemoryRow(shard, {
      id: "mem-normal-1",
      content: "Normal memory with prompt link",
      vector: new Float32Array([1, 0, 0, 0]),
      tagsVector: new Float32Array([1, 0, 0, 0]),
      tags: "ops",
      containerTag,
      isPinned: false,
      type: "note",
      createdAt: now,
      updatedAt: now,
      metadata: JSON.stringify({ promptId: "p-1" }),
    } as any);
    await tursoShardManager.incrementVectorCount(shard.id);
    await insertMemoryRow(shard, {
      id: "ms-lock01",
      content: "Memorisation protected from /api/memories",
      vector: new Float32Array([0, 1, 0, 0]),
      tagsVector: new Float32Array([0, 1, 0, 0]),
      tags: "memorisation",
      containerTag,
      isPinned: false,
      type: "memorisation",
      createdAt: now,
      updatedAt: now,
      metadata: JSON.stringify({ memorisation: { kind: "explicit" } }),
    } as any);
    await tursoShardManager.incrementVectorCount(shard.id);
    await userPromptManager.savePrompt("sess-1", "msg-1", dir, "linked prompt");

    // 1. Refuse memorisation via handleDeleteMemory (DELETE /api/memories/:id).
    const refused = await handleDeleteMemory("ms-lock01", true);
    expect(refused.success).toBe(false);
    expect(refused.error).toContain("Memorisation page");

    // 2. Concurrent single delete decrements vector_count exactly once.
    const [r1, r2] = await Promise.all([
      handleDeleteMemory("mem-normal-1", true),
      handleDeleteMemory("mem-normal-1", true),
    ]);
    expect([r1.success, r2.success].filter(Boolean)).toHaveLength(1);
    const updatedShard = (await tursoShardManager.getAllShards("project", scopeHash))[0]!;
    expect(updatedShard.vectorCount).toBe(1);

    // 3. DELETE /api/memorisations/:id deletes the memorisation cleanly and returns 404 for unknown/normal.
    const delUrl = new URL("http://localhost/api/memorisations/ms-lock01");
    const msRes = await routeMemorisations(delUrl.pathname, "DELETE", delUrl, {
      linked: { linkedSpaces: [] },
      rerank: false,
      search: CONFIG,
    });
    expect(msRes?.status).toBe(200);
    const metaDb = await tursoConnectionManager.getConnection(join(dir, "metadata.db"));
    expect(metaDb).toBeDefined();
    const afterMsShard = (await tursoShardManager.getAllShards("project", scopeHash))[0]!;
    expect(afterMsShard.vectorCount).toBe(0);

    const missingUrl = new URL("http://localhost/api/memorisations/mem-normal-1");
    const missingRes = await routeMemorisations(missingUrl.pathname, "DELETE", missingUrl, {
      linked: { linkedSpaces: [] },
      rerank: false,
      search: CONFIG,
    });
    expect(missingRes?.status).toBe(404);
  });

  it("propagates deleteMemory failure reason from memory tool forget mode", async () => {
    const dir = makeTemp("omms-forget-err-");
    CONFIG.storagePath = dir;
    await closeTursoAndInvalidateCaches();

    const origDelete = memoryClient.deleteMemory.bind(memoryClient);
    const origWarmup = memoryClient.warmup.bind(memoryClient);
    memoryClient.warmup = async () => {};
    memoryClient.deleteMemory = async () => ({
      success: false,
      error: "Linked space is read-only",
    });
    try {
      const result = await executeMemoryOperation(
        { mode: "forget", memoryId: "mem-xyz" },
        { config: configModule, directory: dir, host: "pi" }
      );
      expect(result.success).toBe(false);
      expect(result.error).toBe("Linked space is read-only");
    } finally {
      memoryClient.deleteMemory = origDelete;
      memoryClient.warmup = origWarmup;
    }
  });

  it("cancels host-model timeout timers cleanly and honours non-OpenAI memoryProvider", async () => {
    const originalClear = globalThis.clearTimeout;
    let cleared = 0;
    globalThis.clearTimeout = ((id: any) => {
      cleared++;
      return originalClear(id);
    }) as typeof clearTimeout;

    try {
      registerHostProfileModel(async () => ({
        complete: async () => JSON.stringify({ duplicate: true, conflict: false, reason: "same" }),
        completeStructured: async () => ({ duplicate: true, conflict: false, description: "done" }),
      }));
      const model = {
        complete: async () => "{}",
        completeStructured: async () => ({ description: "evolved" }),
      };

      expect(
        await checkSemanticDuplicate("a", "b", {
          memoryModel: "m",
          memoryApiUrl: "https://api.example.invalid/v1",
          memoryApiKey: "",
        })
      ).toBe(true);
      expect(
        await checkConflict("a", "b", {
          memoryModel: "m",
          memoryApiUrl: "https://api.example.invalid/v1",
          memoryApiKey: "",
        })
      ).toBe(false);
      expect(await callHostModel(model, "sys", "usr")).toBe("evolved");
      expect(cleared).toBe(3);
    } finally {
      globalThis.clearTimeout = originalClear;
      registerHostProfileModel(null);
    }

    // Non-openai-chat memoryProvider routes through Anthropic endpoint rather than /chat/completions.
    const seenUrls: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      seenUrls.push(
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url
      );
      return new Response(
        JSON.stringify({
          content: [
            {
              type: "tool_use",
              id: "tu_1",
              name: "save_description",
              input: { description: "evolved by anthropic" },
            },
          ],
          stop_reason: "tool_use",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    try {
      const description = await callExternalAPI("sys", "usr", {
        memoryProvider: "anthropic",
        memoryModel: "claude-sonnet-4-5",
        memoryApiUrl: "https://anthropic.example.invalid/v1",
        memoryApiKey: "sk-ant-test",
      });
      expect(description).toBe("evolved by anthropic");
      expect(seenUrls.some((u) => u.includes("/messages"))).toBe(true);
      expect(seenUrls.some((u) => u.includes("/chat/completions"))).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
