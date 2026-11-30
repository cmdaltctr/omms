import { embeddingService } from "../embedding.js";
import { extractScopeFromContainerTag } from "../memory-scope.js";
import { isFullyPrivate, stripPrivateContent } from "../privacy.js";
import { log } from "../logger.js";
import type { MemoryType } from "../../types/index.js";
import { userPromptManager } from "../user-prompt/user-prompt-manager.js";
import { replaceMemoryRow } from "../memory-replace.js";
import {
  memorisationIdsAmong,
  MEMORISATION_EDIT_REFUSAL,
  MEMORISATION_TYPE_REFUSAL,
  webUpdateRefusal,
} from "../web-memory-rows.js";
import {
  deleteMemoryRow,
  formatTagsForEmbedding,
  getMemoryRow,
  insertMemoryRow,
  pinMemoryRow,
  unpinMemoryRow,
} from "../storage/memory/rows.js";
import {
  decrementShardCount,
  ensureMemoryStoreReady,
  getWriteMemoryShard,
  incrementShardCount,
  withMemoryScopeWriteLock,
} from "../storage/memory/shards.js";
import type { MemoryRecord, MemoryRow } from "../storage/memory/types.js";
import {
  extractScopeFromTag,
  getAllMemoryShards,
  safeJSONParse,
  type ApiResponse,
} from "./shared.js";

export async function handleAddMemory(data: {
  content: string;
  containerTag: string;
  type?: MemoryType;
  tags?: string[];
  displayName?: string;
  userName?: string;
  userEmail?: string;
  projectPath?: string;
  projectName?: string;
  gitRepoUrl?: string;
}): Promise<ApiResponse<{ id: string }>> {
  try {
    if (!data.content || !data.containerTag) {
      return { success: false, error: "content and containerTag are required" };
    }
    if (isFullyPrivate(data.content)) {
      return { success: false, error: "Memory content is entirely private" };
    }
    if (data.type === "memorisation") return { success: false, error: MEMORISATION_TYPE_REFUSAL };
    const cleanContent = stripPrivateContent(data.content);
    await ensureMemoryStoreReady();
    await embeddingService.warmup();
    const tags = (data.tags || []).map((t) => t.trim().toLowerCase());
    const embeddingInput =
      tags.length > 0 ? `${cleanContent}\nTags: ${tags.join(", ")}` : cleanContent;

    const vector = await embeddingService.embedWithTimeout(embeddingInput, { task: "document" });
    let tagsVector: Float32Array | undefined = undefined;
    if (tags.length > 0) {
      tagsVector = await embeddingService.embedWithTimeout(formatTagsForEmbedding(tags), {
        task: "document",
      });
    }

    const { scope, hash } = extractScopeFromTag(data.containerTag);

    // Await, so a failed insert reaches the catch below and returns a failed response.
    return await withMemoryScopeWriteLock(scope, hash, async () => {
      const shard = await getWriteMemoryShard(scope, hash);

      const id = `mem_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
      const now = Date.now();

      const record = {
        id,
        content: cleanContent,
        vector,
        tagsVector,
        containerTag: data.containerTag,
        tags: tags.length > 0 ? tags.join(",") : undefined,
        type: data.type,
        createdAt: now,
        updatedAt: now,
        displayName: data.displayName,
        userName: data.userName,
        userEmail: data.userEmail,
        projectPath: data.projectPath,
        projectName: data.projectName,
        gitRepoUrl: data.gitRepoUrl,
        metadata: JSON.stringify({ source: "api" }),
      };
      await insertMemoryRow(shard, record);
      await incrementShardCount(shard.id);
      return { success: true as const, data: { id } };
    });
  } catch (error) {
    log("handleAddMemory: error", { error: String(error) }, "error");
    return { success: false, error: String(error) };
  }
}

export async function handleDeleteMemory(
  id: string,
  cascade: boolean = false
): Promise<ApiResponse<{ deletedPrompt: boolean }>> {
  try {
    if (!id) return { success: false, error: "id is required" };
    if ((await memorisationIdsAmong([id])).length > 0) {
      return { success: false, error: MEMORISATION_EDIT_REFUSAL };
    }
    const shards = await getAllMemoryShards();
    for (const shard of shards) {
      const memory = await getMemoryRow(shard, id);
      if (memory) {
        const removed = await withMemoryScopeWriteLock(shard.scope, shard.scopeHash, async () => {
          const deleted = await deleteMemoryRow(shard, id);
          if (deleted) await decrementShardCount(shard.id);
          return deleted;
        });
        if (!removed) continue;
        let deletedPrompt = false;
        if (cascade) {
          // Older memories store the prompt row ID in metadata.promptId. Newer
          // ones store the host message ID, so also follow the prompt's link.
          const linkedPromptId = safeJSONParse(memory.metadata)?.promptId;
          if (linkedPromptId) await userPromptManager.deletePrompt(linkedPromptId);
          const linkedCount = await userPromptManager.deletePromptsLinkedToMemory(id);
          deletedPrompt = !!linkedPromptId || linkedCount > 0;
        }
        return { success: true, data: { deletedPrompt } };
      }
    }
    return { success: false, error: "Memory not found" };
  } catch (error) {
    log("handleDeleteMemory: error", { error: String(error) }, "error");
    return { success: false, error: String(error) };
  }
}

export async function handleBulkDelete(
  ids: string[],
  cascade: boolean = false
): Promise<ApiResponse<{ deleted: number }>> {
  try {
    if (!Array.isArray(ids) || ids.length === 0)
      return { success: false, error: "ids array is required" };
    if (ids.length > 500)
      return { success: false, error: "At most 500 ids may be deleted at once" };
    if ((await memorisationIdsAmong(ids)).length > 0) {
      return { success: false, error: MEMORISATION_EDIT_REFUSAL };
    }
    let deleted = 0;
    for (const id of ids) {
      const result = await handleDeleteMemory(id, cascade);
      if (result.success) deleted++;
    }
    return { success: true, data: { deleted } };
  } catch (error) {
    log("handleBulkDelete: error", { error: String(error) }, "error");
    return { success: false, error: String(error) };
  }
}

type MemoryUpdate = { content?: string; type?: MemoryType; tags?: string[] };

/** A web edit embeds again at most this many times when other writers keep changing the row. */
const UPDATE_ATTEMPTS = 3;
const STALE = Symbol("stale");

async function findMemoryRow(id: string): Promise<MemoryRow | null> {
  for (const shard of await getAllMemoryShards()) {
    const row = await getMemoryRow(shard, id);
    if (row) return row;
  }
  return null;
}

/** The request's fields over the stored row, with embeddings for the resulting text. */
async function updatedRecord(
  row: MemoryRow,
  data: MemoryUpdate,
  embed: (input: string) => Promise<Float32Array>
): Promise<MemoryRecord> {
  const content = stripPrivateContent(data.content || String(row.content));
  const storedTags = row.tags ? String(row.tags) : "";
  const tags = data.tags || (storedTags ? storedTags.split(",").map((t: string) => t.trim()) : []);
  const text = (value: unknown) => (value ? String(value) : undefined);
  return {
    id: String(row.id),
    content,
    vector: await embed(content),
    tagsVector: tags.length > 0 ? await embed(formatTagsForEmbedding(tags)) : undefined,
    containerTag: String(row.container_tag),
    tags: tags.length > 0 ? tags.join(",") : undefined,
    type: data.type || text(row.type),
    createdAt: Number(row.created_at),
    updatedAt: Date.now(),
    metadata: text(row.metadata),
    displayName: text(row.display_name),
    userName: text(row.user_name),
    userEmail: text(row.user_email),
    projectPath: text(row.project_path),
    projectName: text(row.project_name),
    gitRepoUrl: text(row.git_repo_url),
  };
}

export async function handleUpdateMemory(
  id: string,
  data: MemoryUpdate
): Promise<ApiResponse<void>> {
  try {
    if (!id) return { success: false, error: "id is required" };
    if (data.content !== undefined && isFullyPrivate(data.content)) {
      return { success: false, error: "Memory content is entirely private" };
    }
    const refusal = await webUpdateRefusal(id, data);
    if (refusal) return { success: false, error: refusal };
    await embeddingService.warmup();

    // STEP 1: Embed before the lock, so a slow model call never holds it (TDR 081).
    const embedded = new Map<string, Promise<Float32Array>>();
    const embed = (input: string) => {
      if (!embedded.has(input)) {
        embedded.set(input, embeddingService.embedWithTimeout(input, { task: "document" }));
      }
      return embedded.get(input)!;
    };
    // Under the lock only text embedded in step 1 is used; other text is a stale read.
    const embeddedOnly = (input: string) => embedded.get(input) ?? Promise.reject(STALE);

    let row = await findMemoryRow(id);
    for (let attempt = 1; row && attempt <= UPDATE_ATTEMPTS; attempt++) {
      const { containerTag } = await updatedRecord(row, data, embed);
      // STEP 2: Under the scope write lock, read the row again and merge onto it, so a field
      // this edit did not send keeps a value another edit wrote meanwhile. When that edit
      // changed text this one must embed, release the lock and embed it in step 1 again.
      const { scope, hash } = extractScopeFromContainerTag(containerTag);
      const outcome = await withMemoryScopeWriteLock(scope, hash, async () => {
        const current = await findMemoryRow(id);
        if (!current) return null;
        const record = await updatedRecord(current, data, embeddedOnly).catch((error) => {
          if (error === STALE) return null;
          throw error;
        });
        if (!record) return current;
        return (await replaceMemoryRow(record)) ? "saved" : null;
      });
      if (outcome === "saved") return { success: true };
      row = outcome;
    }
    if (row) return { success: false, error: "Memory changed during the edit; try again" };
    return { success: false, error: "Memory not found" };
  } catch (error) {
    log("handleUpdateMemory: error", { error: String(error) }, "error");
    return { success: false, error: String(error) };
  }
}

export async function handlePinMemory(id: string): Promise<ApiResponse<void>> {
  try {
    if (!id) return { success: false, error: "id is required" };
    const shards = await getAllMemoryShards();
    for (const shard of shards) {
      const memory = await getMemoryRow(shard, id);
      if (memory) {
        await pinMemoryRow(shard, id);
        return { success: true };
      }
    }
    return { success: false, error: "Memory not found" };
  } catch (error) {
    log("handlePinMemory: error", { error: String(error) }, "error");
    return { success: false, error: String(error) };
  }
}

export async function handleUnpinMemory(id: string): Promise<ApiResponse<void>> {
  try {
    if (!id) return { success: false, error: "id is required" };
    const shards = await getAllMemoryShards();
    for (const shard of shards) {
      const memory = await getMemoryRow(shard, id);
      if (memory) {
        await unpinMemoryRow(shard, id);
        return { success: true };
      }
    }
    return { success: false, error: "Memory not found" };
  } catch (error) {
    log("handleUnpinMemory: error", { error: String(error) }, "error");
    return { success: false, error: String(error) };
  }
}
