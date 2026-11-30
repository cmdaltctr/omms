import { afterAll, afterEach, describe, expect, it, mock } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

const embeddedInputs: string[] = [];
const embeddingStub = {
  embedWithTimeout: async (text: string) => {
    embeddedInputs.push(text);
    return new Float32Array([0.1, 0.2, 0.3, 0.4]);
  },
  warmup: async () => {},
  isWarmedUp: true,
  initError: null,
};

mock.module("../src/services/embedding.js", () => ({
  embeddingService: embeddingStub,
  EmbeddingService: { getInstance: () => embeddingStub },
  applyEmbeddingTaskPrefix: (_model: string, text: string) => text,
  loadLocalTransformersBackend: async () => null,
}));

mock.module("../src/services/capture-attempt-store.js", () => ({
  saveCaptureAttempt: async () => {},
}));

const { CONFIG } = await import("../src/config.js");
const { resetStoreHandles } = await import("../src/services/spaces/store-handles.js");
const { buildMarkdownContext } = await import("../src/core/capture-context.js");
const { captureConversation } = await import("../src/core/capture.js");
const { memoryClient } = await import("../src/services/client.js");
const { handleAddMemory, handleUpdateMemory } = await import("../src/services/api/memory-write.js");
const { listEveryMemoryShard } = await import("../src/services/storage/memory/shards.js");
const { getMemoryRow } = await import("../src/services/storage/memory/rows.js");

const HASH = "feedbeef12345678";
const TAG = `omms_project_${HASH}`;
const rootPath = CONFIG.storagePath;
const rootDims = CONFIG.embeddingDimensions;
const tempDirs: string[] = [];

async function useFreshStore() {
  const dir = mkdtempSync(join(tmpdir(), "omms-privacy-"));
  tempDirs.push(dir);
  CONFIG.storagePath = dir;
  CONFIG.memorySpace = "default";
  CONFIG.embeddingDimensions = 4;
  await resetStoreHandles();
  memoryClient.reset();
  embeddedInputs.length = 0;
  return dir;
}

afterEach(async () => {
  CONFIG.storagePath = rootPath;
  CONFIG.embeddingDimensions = rootDims;
  await resetStoreHandles();
  memoryClient.reset();
});

afterAll(async () => {
  for (const dir of tempDirs) {
    await cleanupTursoTestDirectory(dir);
  }
});

describe("<private> stripping enforcement", () => {
  it("strips <private> blocks inside buildMarkdownContext", () => {
    const context = buildMarkdownContext(
      "Fix auth <private>TOP_SECRET_KEY</private> now",
      ["Done, used <private>SECOND_SECRET</private>."],
      [{ name: "bash", input: "echo <private>THIRD_SECRET" }],
      "Older <private>FOURTH_SECRET</private> note",
      16384
    );
    expect(context).not.toContain("TOP_SECRET_KEY");
    expect(context).not.toContain("SECOND_SECRET");
    expect(context).not.toContain("THIRD_SECRET");
    expect(context).not.toContain("FOURTH_SECRET");
    expect(context).toContain("[REDACTED]");
  });

  it("skips fully private turns in captureConversation without calling summarize", async () => {
    await useFreshStore();
    let summarizeCalled = false;
    const result = await captureConversation(
      {
        host: "pi",
        hostSessionId: "pi-ses-1",
        sourceType: "live-capture",
        projectDirectory: "/tmp/privacy-proj",
        userPrompt: "  <private>everything is secret</private>  ",
        textResponses: ["Should not reach model"],
        toolCalls: [],
      },
      {
        summarize: async () => {
          summarizeCalled = true;
          return { summary: "should not save", type: "discussion", tags: [] };
        },
      },
      { CONFIG, refreshConfigIfChanged: () => {} }
    );
    expect(result).toEqual({ status: "skipped", reason: "private-content" });
    expect(summarizeCalled).toBe(false);
  });

  it("strips <private> content across capture and OpenCode/import paths before summarize and persistence", async () => {
    await useFreshStore();
    const seen: Array<{ context: string; userPrompt: string }> = [];
    const res = await captureConversation(
      {
        host: "opencode",
        hostSessionId: "oc-ses-1",
        sourceType: "history-import",
        projectDirectory: "/tmp/privacy-proj",
        userPrompt: "Rotate key <private>RAW_USER_TOKEN</private> safely",
        textResponses: ["Rotated using <private>RAW_REPLY_TOKEN</private> successfully"],
        toolCalls: [{ name: "write", input: "token=<private>RAW_TOOL_TOKEN</private>" }],
      },
      {
        summarize: async (input) => {
          seen.push({ context: input.context, userPrompt: input.userPrompt });
          return {
            summary: "Key rotated <private>ECHOED_SECRET</private> cleanly",
            type: "architecture",
            tags: ["security"],
          };
        },
      },
      { CONFIG, refreshConfigIfChanged: () => {} }
    );

    expect(res.status).toBe("captured");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.userPrompt).toBe("Rotate key [REDACTED] safely");
    expect(seen[0]!.context).not.toContain("RAW_USER_TOKEN");
    expect(seen[0]!.context).not.toContain("RAW_REPLY_TOKEN");
    expect(seen[0]!.context).not.toContain("RAW_TOOL_TOKEN");
    expect(embeddedInputs.some((t) => t.includes("ECHOED_SECRET"))).toBe(false);

    if (res.status !== "captured" || !res.memoryId) {
      throw new Error("Expected memory capture to succeed");
    }
    const shards = await listEveryMemoryShard("project");
    let savedContent = "";
    for (const shard of shards) {
      const row = await getMemoryRow(shard, res.memoryId);
      if (row) savedContent = String(row.content);
    }
    expect(savedContent).not.toContain("ECHOED_SECRET");
    expect(savedContent).toContain("[REDACTED]");
  });

  it("refuses fully private content and strips partial private tags in client.addMemory", async () => {
    await useFreshStore();
    const blocked = await memoryClient.addMemory("<private>secret-only</private>", TAG);
    expect(blocked.success).toBe(false);
    expect(embeddedInputs).toHaveLength(0);

    const added = await memoryClient.addMemory(
      "Keep this <private>secret-part</private> note",
      TAG
    );
    expect(added.success).toBe(true);
    expect(embeddedInputs).toEqual(["Keep this [REDACTED] note"]);
    const shards = await listEveryMemoryShard("project");
    const row = await getMemoryRow(shards[0]!, added.id!);
    expect(row?.content).toBe("Keep this [REDACTED] note");
  });

  it("enforces <private> rules in handleAddMemory and handleUpdateMemory", async () => {
    await useFreshStore();
    const deniedAdd = await handleAddMemory({
      content: "<private>only-secret</private>",
      containerTag: TAG,
    });
    expect(deniedAdd.success).toBe(false);
    expect(embeddedInputs).toHaveLength(0);

    const added = await handleAddMemory({
      content: "Initial <private>PIN_1234</private> detail",
      containerTag: TAG,
      tags: ["auth"],
    });
    expect(added.success).toBe(true);
    const id = added.data!.id;
    expect(embeddedInputs.some((t) => t.includes("PIN_1234"))).toBe(false);

    const deniedUpdate = await handleUpdateMemory(id, {
      content: "  <private>secret-edit</private> ",
    });
    expect(deniedUpdate.success).toBe(false);

    const updated = await handleUpdateMemory(id, {
      content: "Updated <private>PIN_9999</private> detail",
    });
    expect(updated.success).toBe(true);
    expect(embeddedInputs.some((t) => t.includes("PIN_9999"))).toBe(false);

    const shards = await listEveryMemoryShard("project");
    const row = await getMemoryRow(shards[0]!, id);
    expect(row?.content).toBe("Updated [REDACTED] detail");
  });
});
