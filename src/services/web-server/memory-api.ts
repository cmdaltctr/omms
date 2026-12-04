import {
  handleListTags,
  handleListKeywords,
  handleListMemories,
  handleAddMemory,
  handleDeleteMemory,
  handleBulkDelete,
  handleUpdateMemory,
  handleSearch,
  handleStats,
  handlePinMemory,
  handleUnpinMemory,
  handleRunCleanup,
  handleRunDeduplication,
  handleDetectMigration,
  handleRunMigration,
  handleDetectTagMigration,
  handleRunTagMigrationBatch,
  handleGetTagMigrationProgress,
  handleDeletePrompt,
  handleBulkDeletePrompts,
  handleGetUserProfile,
  handleGetProfileChangelog,
  handleGetProfileSnapshot,
  handleRefreshProfile,
} from "../api-handlers.js";
import type { RouteHost } from "./route-host.js";
import { clampInt, readCappedJsonObject } from "./route-policy.js";
import { jsonResponse } from "./static-files.js";

/** Claude Code hook requests; they reach this point only with a valid API token. */
async function claudeHookResponse(web: RouteHost, req: Request, path: string): Promise<Response> {
  const api = await web.importer.claudeHook();
  const body: unknown = await readCappedJsonObject(req, undefined, { allowEmptyObject: true });
  try {
    if (path === "/api/claude/capture") {
      return jsonResponse(api.handleClaudeCapture(body), 202);
    }
    if (path === "/api/claude/notices") return jsonResponse(api.handleClaudeNoticesShown(body));
    const cwd = web.config.directory ?? process.cwd();
    return jsonResponse(
      await api.handleClaudeRetrieve(body, {
        startBackfill: async () => (await web.backfillControls()).startAuto("claude-code", cwd),
      })
    );
  } catch (error) {
    if (error instanceof api.ClaudeHookRequestError) {
      return jsonResponse({ error: error.message }, error.status);
    }
    throw error;
  }
}

/** Antigravity hook and notice requests; they reach this point only with a valid API token. */
async function antigravityHookResponse(
  web: RouteHost,
  req: Request,
  path: string
): Promise<Response> {
  const api = await web.importer.antigravityHook();
  try {
    if (path === "/api/antigravity/notices") return jsonResponse(api.antigravityNotices());
    if (path === "/api/antigravity/notices/dismiss") {
      return jsonResponse(api.dismissAntigravityNotice());
    }
    const body: unknown = await readCappedJsonObject(req, undefined, { allowEmptyObject: true });
    if (path === "/api/antigravity/notices/confirm") {
      return jsonResponse(api.handleAntigravityNoticesShown(body));
    }
    if (path === "/api/antigravity/capture") {
      return jsonResponse(api.handleAntigravityCapture(body), 202);
    }
    const cwd = web.config.directory ?? process.cwd();
    return jsonResponse(
      await api.handleAntigravityRetrieve(body, {
        startBackfill: async () => (await web.backfillControls()).startAuto("antigravity", cwd),
      })
    );
  } catch (error) {
    if (error instanceof api.AntigravityHookRequestError) {
      return jsonResponse({ error: error.message }, error.status);
    }
    throw error;
  }
}

/** The memory, prompt and profile routes, and the Claude Code and Antigravity hooks; null for any other path. */
export async function routeMemoryApi(
  web: RouteHost,
  req: Request,
  url: URL
): Promise<Response | null> {
  const path = url.pathname;
  const method = req.method;

  if (path === "/api/tags" && method === "GET") {
    const result = await handleListTags();
    return jsonResponse(result);
  }

  if (path === "/api/keywords" && method === "GET") {
    const result = await handleListKeywords(url.searchParams.get("tag") || undefined);
    return jsonResponse(result);
  }

  if (path === "/api/memories" && method === "GET") {
    const tag = url.searchParams.get("tag") || undefined;
    const page = clampInt(url.searchParams.get("page"), 1, 1, 100_000);
    const pageSize = clampInt(url.searchParams.get("pageSize"), 20, 1, 200);
    const includePrompts = url.searchParams.get("includePrompts") !== "false";
    const keyword = url.searchParams.get("keyword") || undefined;
    const result = await handleListMemories(tag, page, pageSize, includePrompts, keyword);
    return jsonResponse(result);
  }

  if (path === "/api/memories" && method === "POST") {
    const body = (await readCappedJsonObject(req)) as Parameters<typeof handleAddMemory>[0];
    const result = await handleAddMemory(body);
    return jsonResponse(result);
  }

  // Exactly one ID segment: a longer path, such as DELETE on the pin route, must not act on an ID.
  const memoryId = /^\/api\/memories\/([^/]+)$/.exec(path)?.[1];
  if (memoryId && method === "DELETE") {
    if (memoryId === "bulk-delete") {
      return jsonResponse({ success: false, error: "Invalid ID" });
    }
    const cascade = url.searchParams.get("cascade") === "true";
    const result = await handleDeleteMemory(memoryId, cascade);
    return jsonResponse(result);
  }

  if (memoryId && method === "PUT") {
    const body = await readCappedJsonObject(req);
    const result = await handleUpdateMemory(memoryId, body);
    return jsonResponse(result);
  }

  if (path === "/api/memories/bulk-delete" && method === "POST") {
    const body = await readCappedJsonObject(req);
    const cascade = body.cascade !== false;
    const result = await handleBulkDelete((body.ids as string[]) || [], cascade);
    return jsonResponse(result);
  }

  if (path === "/api/search" && method === "GET") {
    const query = url.searchParams.get("q");
    const tag = url.searchParams.get("tag") || undefined;
    const page = clampInt(url.searchParams.get("page"), 1, 1, 100_000);
    const pageSize = clampInt(url.searchParams.get("pageSize"), 20, 1, 200);

    if (!query) {
      return jsonResponse({ success: false, error: "query parameter required" });
    }

    const result = await handleSearch(query, tag, page, pageSize);
    return jsonResponse(result);
  }

  if (/^\/api\/claude\/(retrieve|capture|notices)$/.test(path) && method === "POST") {
    return claudeHookResponse(web, req, path);
  }

  if (
    (/^\/api\/antigravity\/(retrieve|capture|notices\/dismiss|notices\/confirm)$/.test(path) &&
      method === "POST") ||
    (path === "/api/antigravity/notices" && method === "GET")
  ) {
    return antigravityHookResponse(web, req, path);
  }

  if (path === "/api/stats" && method === "GET") {
    const result = await handleStats();
    return jsonResponse(result);
  }

  if (path.match(/^\/api\/memories\/[^/]+\/pin$/) && method === "POST") {
    const id = path.split("/")[3];
    if (!id) {
      return jsonResponse({ success: false, error: "Invalid ID" });
    }
    const result = await handlePinMemory(id);
    return jsonResponse(result);
  }

  if (path.match(/^\/api\/memories\/[^/]+\/unpin$/) && method === "POST") {
    const id = path.split("/")[3];
    if (!id) {
      return jsonResponse({ success: false, error: "Invalid ID" });
    }
    const result = await handleUnpinMemory(id);
    return jsonResponse(result);
  }

  if (path === "/api/cleanup" && method === "POST") {
    const result = await handleRunCleanup(await web.loadConfig());
    return jsonResponse(result);
  }

  if (path === "/api/deduplicate" && method === "POST") {
    const result = await handleRunDeduplication(await web.loadConfig());
    return jsonResponse(result);
  }

  if (path === "/api/migration/detect" && method === "GET") {
    const result = await handleDetectMigration();
    return jsonResponse(result);
  }

  if (path === "/api/migration/tags/detect" && method === "GET") {
    const result = await handleDetectTagMigration();
    return jsonResponse(result);
  }

  if (path === "/api/migration/tags/run-batch" && method === "POST") {
    const body = await readCappedJsonObject(req, undefined, { allowEmptyObject: true });
    const batchSize = typeof body.batchSize === "number" ? clampInt(body.batchSize, 5, 1, 100) : 5;
    const result = await handleRunTagMigrationBatch(await web.loadConfig(), batchSize);
    return jsonResponse(result);
  }

  if (path === "/api/migration/tags/progress" && method === "GET") {
    const result = await handleGetTagMigrationProgress();
    return jsonResponse(result);
  }

  if (path === "/api/migration/run" && method === "POST") {
    const body = await readCappedJsonObject(req);
    const strategy = body.strategy || "fresh-start";
    if (strategy !== "fresh-start" && strategy !== "re-embed") {
      return jsonResponse({ success: false, error: "Invalid strategy" });
    }
    const result = await handleRunMigration(strategy);
    return jsonResponse(result);
  }

  const promptId = /^\/api\/prompts\/([^/]+)$/.exec(path)?.[1];
  if (promptId && method === "DELETE") {
    if (promptId === "bulk-delete") {
      return jsonResponse({ success: false, error: "Invalid ID" });
    }
    const cascade = url.searchParams.get("cascade") === "true";
    const result = await handleDeletePrompt(promptId, cascade);
    return jsonResponse(result);
  }

  if (path === "/api/prompts/bulk-delete" && method === "POST") {
    const body = await readCappedJsonObject(req);
    const cascade = body.cascade !== false;
    const result = await handleBulkDeletePrompts((body.ids as string[]) || [], cascade);
    return jsonResponse(result);
  }

  if (path === "/api/user-profile" && method === "GET") {
    const userId = url.searchParams.get("userId") || undefined;
    const result = await handleGetUserProfile(await web.loadConfig(), userId);
    return jsonResponse(result);
  }

  if (path === "/api/user-profile/changelog" && method === "GET") {
    const profileId = url.searchParams.get("profileId");
    const limit = clampInt(url.searchParams.get("limit"), 5, 1, 500);
    if (!profileId) {
      return jsonResponse({ success: false, error: "profileId parameter required" });
    }
    const result = await handleGetProfileChangelog(profileId, limit);
    return jsonResponse(result);
  }

  if (path === "/api/user-profile/snapshot" && method === "GET") {
    const changelogId = url.searchParams.get("chlogId");
    if (!changelogId) {
      return jsonResponse({ success: false, error: "changelogId parameter required" });
    }
    const result = await handleGetProfileSnapshot(changelogId);
    return jsonResponse(result);
  }

  if (path === "/api/user-profile/refresh" && method === "POST") {
    const body = await readCappedJsonObject(req, undefined, { allowEmptyObject: true });
    const userId = typeof body.userId === "string" && body.userId ? body.userId : undefined;
    const result = await handleRefreshProfile(await web.loadConfig(), userId);
    return jsonResponse(result);
  }
  return null;
}
