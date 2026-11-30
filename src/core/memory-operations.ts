import { memoryClient, type MemoryScope } from "../services/client.js";
import { runMemorise, runRecall } from "./memorisation-operations.js";
import { noteLengthFor } from "./memorisation.js";
import { memorisationSettingsFrom } from "./memorisation-settings.js";
import { linkedSettingsFrom } from "../services/linked-search.js";
import { getLanguageName } from "../services/language-detector.js";
import { stripPrivateContent, isFullyPrivate } from "../services/privacy.js";
import { getTags } from "../services/tags.js";
import type { SpaceConfigModule } from "./space-tool.js";
import type { MemoryHost, MemoryType } from "../types/index.js";

export type MemoryOperationMode =
  | "add"
  | "memorise"
  | "memorize"
  | "recall"
  | "search"
  | "profile"
  | "list"
  | "forget"
  | "help"
  | "migrate"
  | "list-shards"
  | "export"
  | "import"
  | "space";

export interface MemoryOperationArgs {
  mode?: MemoryOperationMode;
  content?: string;
  query?: string;
  tags?: string;
  type?: MemoryType;
  memoryId?: string;
  limit?: number;
  scope?: MemoryScope;
  /** `memorise` mode: session snapshot fields, used instead of `content`. */
  topic?: string;
  done?: string;
  doing?: string;
  next?: string;
  fromPath?: string;
  fromHash?: string;
  outputPath?: string;
  inputPath?: string;
  dryRun?: boolean;
  allowLinkedSource?: boolean;
  /** `space` mode: list, status, create, archive, unarchive, use, preview, copy, link or unlink. */
  spaceAction?: string;
  /** `space` mode: the space name or id; the transfer source or the link target. */
  spaceName?: string;
  /** `space` mode: the transfer target (preview, copy). */
  spaceTo?: string;
  /** `space` mode: inclusive ISO 8601 lower bound on the creation time (preview, copy). */
  spaceSince?: string;
  /** `space` mode: inclusive ISO 8601 upper bound on the creation time (preview, copy). */
  spaceUntil?: string;
  /** `space` mode: only memories with this project tag (preview, copy). */
  spaceProject?: string;
  /** `space` mode: the space that owns a link (link, unlink); the active space when omitted. */
  spaceIn?: string;
}

/**
 * The live config module (approach B): `CONFIG` is replaced on every refresh and space switch,
 * so each operation reads `config.CONFIG` after its refresh and never keeps it. Callers pass
 * `import * as configModule from "../config.js"`.
 */
export type MemoryConfigModule = SpaceConfigModule &
  Pick<typeof import("../config.js"), "isConfigured">;

export interface MemoryOperationContext {
  config: MemoryConfigModule;
  directory: string;
  tags?: ReturnType<typeof getTags>;
  host?: MemoryHost;
  hostSessionId?: string;
}

function formatSearchResults(query: string, results: any, limit?: number) {
  const memoryResults = results.results || [];
  return {
    success: true,
    query,
    count: memoryResults.length,
    results: memoryResults.slice(0, limit || 10).map((result: any) => ({
      id: result.id,
      content: result.memory || result.chunk,
      type: result.type,
      similarity: Math.round(result.similarity * 100),
      // A linked result carries its space so the caller can tell it is read-only.
      ...(result.spaceName ? { space: result.spaceName } : {}),
    })),
  };
}

export async function executeMemoryOperation(
  args: MemoryOperationArgs,
  context: MemoryOperationContext
): Promise<Record<string, unknown>> {
  // The next operation sees a changed config file: manual tool and CLI calls
  // happen outside the hosts' injection and capture boundaries.
  context.config.refreshConfigIfChanged(context.directory);
  if (!context.config.isConfigured()) {
    return {
      success: false,
      error: "Memory system not configured properly.",
    };
  }

  // Snapshot fields without a mode are a memorise call that lost its mode. Help
  // text would read as success, so the model would never learn nothing was saved.
  if (!args.mode && [args.topic, args.done, args.doing, args.next].some((v) => v !== undefined)) {
    return { success: false, error: "mode is required: use memorise for snapshot fields" };
  }

  const mode = args.mode || "help";
  if (mode === "space") {
    const { runSpaceMode } = await import("./space-tool.js");
    return runSpaceMode(context.config, args, context.directory);
  }
  const needsEmbedding = !["help", "list-shards", "migrate", "export"].includes(mode);

  if (needsEmbedding) {
    const embeddingInitError = memoryClient.getEmbeddingInitError?.();
    if (embeddingInitError) {
      return { success: false, error: embeddingInitError };
    }
  }

  try {
    if (needsEmbedding) {
      await memoryClient.warmup();
    } else if (mode !== "help") {
      await memoryClient.ensureStorageReady();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      error: `Memory system failed to initialize: ${message}`,
    };
  }

  const tags = context.tags ?? getTags(context.directory);
  const langName = getLanguageName(context.config.CONFIG.autoCaptureLanguage || "en");

  try {
    switch (mode) {
      case "help":
        return {
          success: true,
          message: "Memory System Usage Guide",
          memorisation: noteLengthFor(memorisationSettingsFrom(context.config.CONFIG)),
          commands: [
            {
              command: "add",
              description: `Store new memory (MATCH USER LANGUAGE: ${langName})`,
              args: ["content", "type?", "tags?"],
            },
            {
              command: "memorise",
              description: `Save an exact memorisation with a short ms- ID: give content, or a session snapshot with topic, done, doing and next. Never reads session history (MATCH USER LANGUAGE: ${langName})`,
              args: ["content?", "topic?", "done?", "doing?", "next?", "tags?"],
            },
            {
              command: "recall",
              description:
                "Fetch memorisations only: pass an ms- ID for the exact text, or text for ranked matches with a confidence score. Pass tags (the labels) to keep only memorisations that carry all of them (comma = AND); write a|b for either label (bar = OR), such as server|reactjs,api; tags with no query lists the newest ones",
              args: ["query?", "tags?", "limit?"],
            },
            {
              command: "search",
              description: `Search memories via keywords (MATCH USER LANGUAGE: ${langName})`,
              args: ["query"],
            },
            {
              command: "profile",
              description:
                "View user profile or save an explicit preference (provide content to write)",
              args: ["content?"],
            },
            { command: "list", description: "List recent memories", args: ["limit?"] },
            {
              command: "space",
              description:
                "Manage memory spaces: list, status, create, archive, unarchive, use, preview, copy, link, unlink. Moving, deleting, exporting and importing are not offered here",
              args: [
                "spaceAction?",
                "spaceName?",
                "spaceTo?",
                "spaceSince?",
                "spaceUntil?",
                "spaceProject?",
                "spaceIn?",
              ],
            },
            { command: "forget", description: "Remove memory", args: ["memoryId"] },
            {
              command: "list-shards",
              description: "List project memory shards and orphaned path associations",
              args: [],
            },
            {
              command: "migrate",
              description:
                "Reassociate orphaned project shards after a directory move (target must be empty)",
              args: ["fromPath?", "fromHash?", "dryRun?", "allowLinkedSource?"],
            },
            {
              command: "export",
              description: "Export current project memories to a portable JSON file",
              args: ["outputPath"],
            },
            {
              command: "import",
              description:
                "Import memories from a portable JSON file (re-embeds; aborts on duplicate ids)",
              args: ["inputPath", "dryRun?"],
            },
          ],
          tagGuidance: "Use technical keywords for search. Tags rank highest.",
        };

      case "add": {
        if (!args.content) return { success: false, error: "content required" };
        if (args.type === "memorisation") {
          return {
            success: false,
            error: 'type "memorisation" is reserved. Use memorise mode to save a memorisation.',
          };
        }
        const sanitizedContent = stripPrivateContent(args.content);
        if (isFullyPrivate(args.content)) {
          return { success: false, error: "Private content blocked" };
        }

        const tagInfo = tags.project;
        const parsedTags = args.tags
          ? args.tags.split(",").map((tag) => tag.trim().toLowerCase())
          : undefined;
        const result = await memoryClient.addMemory(sanitizedContent, tagInfo.tag, {
          type: args.type,
          tags: parsedTags,
          host: context.host,
          hostSessionId: context.hostSessionId,
          displayName: tagInfo.displayName,
          userName: tagInfo.userName,
          userEmail: tagInfo.userEmail,
          projectPath: tagInfo.projectPath,
          projectName: tagInfo.projectName,
          gitRepoUrl: tagInfo.gitRepoUrl,
        });

        return {
          success: result.success,
          message: result.success ? "Memory added" : result.error,
          id: result.success ? result.id : undefined,
          tags: parsedTags,
        };
      }

      case "memorise":
      case "memorize":
        return await runMemorise(
          args,
          context,
          tags,
          memorisationSettingsFrom(context.config.CONFIG),
          linkedSettingsFrom(context.config.CONFIG)
        );

      case "recall":
        return await runRecall(
          args,
          linkedSettingsFrom(context.config.CONFIG),
          context.config.CONFIG.memorisationRerank,
          context.config.CONFIG
        );

      case "search": {
        if (!args.query) return { success: false, error: "query required" };
        const result = await memoryClient.searchMemories(
          args.query,
          tags.project.tag,
          args.scope ?? context.config.CONFIG.memory.defaultScope,
          { includeLinked: true, config: context.config.CONFIG }
        );
        if (!result.success) return { success: false, error: result.error };
        return formatSearchResults(args.query, result, args.limit);
      }

      case "profile": {
        if (args.query) {
          return {
            success: false,
            error:
              "query is not valid for profile mode. Use content to write a preference or omit all args to read.",
          };
        }

        const { userProfileManager } =
          await import("../services/user-profile/user-profile-manager.js");
        const { saveMergedProfile } = await import("../services/user-profile/merge-and-save.js");
        const userId = tags.user.userEmail || "unknown";

        if (args.content !== undefined) {
          const trimmed = args.content.trim();
          if (!trimmed) return { success: false, error: "content must not be blank" };

          if (!tags.user.userEmail) {
            return {
              success: false,
              error:
                "Cannot save profile preference because no user email could be resolved. Configure userEmailOverride or git user.email.",
            };
          }

          const sanitizedContent = stripPrivateContent(trimmed);
          const hasNonPrivateContent =
            sanitizedContent.replace(/\[REDACTED\]/g, "").trim().length > 0;

          if (isFullyPrivate(trimmed) || !hasNonPrivateContent) {
            return { success: false, error: "Private content blocked" };
          }

          const newPreference = {
            category: "explicit",
            description: sanitizedContent,
            confidence: 1.0,
            frequency: 1,
            evidence: ["manual-write"],
            lastSeen: Date.now(),
          };

          const existingProfile = await userProfileManager.getActiveProfile(userId);
          if (existingProfile) {
            const existingData = JSON.parse(existingProfile.profileData);
            const raw = { preferences: [newPreference] };
            const mergedData = await userProfileManager.mergeProfileData(
              existingData,
              raw,
              undefined,
              existingProfile.id
            );
            const saved = await saveMergedProfile(
              userProfileManager,
              existingProfile,
              { raw, merged: mergedData },
              0,
              `Explicit preference added: ${sanitizedContent.slice(0, 80)}`
            );
            if (!saved) {
              return {
                success: false,
                error: "The profile changed while saving. Try again.",
              };
            }
            return { success: true, message: "Preference saved to profile" };
          }

          await userProfileManager.createProfile(
            userId,
            tags.user.displayName || userId,
            tags.user.userName || userId,
            tags.user.userEmail || userId,
            { preferences: [newPreference], patterns: [], workflows: [] },
            0
          );
          return { success: true, message: "Profile created with preference" };
        }

        const profile = await userProfileManager.getActiveProfile(userId);
        if (!profile) return { success: true, profile: null };
        const profileData = JSON.parse(profile.profileData);
        return {
          success: true,
          profile: {
            ...profileData,
            version: profile.version,
            lastAnalyzed: profile.lastAnalyzedAt,
          },
        };
      }

      case "list": {
        const result = await memoryClient.listMemories(
          tags.project.tag,
          args.limit || 20,
          args.scope ?? context.config.CONFIG.memory.defaultScope,
          { includeLinked: true, linked: linkedSettingsFrom(context.config.CONFIG) }
        );
        if (!result.success) return { success: false, error: result.error };
        return {
          success: true,
          count: result.memories?.length,
          memories: result.memories?.map((memory: any) => ({
            id: memory.id,
            content: memory.summary,
            type: memory.type,
            createdAt: memory.createdAt,
          })),
        };
      }

      case "forget": {
        if (!args.memoryId) return { success: false, error: "memoryId required" };
        const result = await memoryClient.deleteMemory(
          args.memoryId,
          linkedSettingsFrom(context.config.CONFIG)
        );
        if (!result.success) {
          return { success: false, error: result.error ?? "Failed to remove memory" };
        }
        return { success: true, message: "Memory removed" };
      }

      case "list-shards":
        return { ...(await memoryClient.listShards(context.directory)) };

      case "migrate": {
        if (!args.fromPath && !args.fromHash) {
          return {
            success: false,
            error:
              "fromPath or fromHash required. Run memory list-shards to discover orphaned shards.",
          };
        }
        return {
          ...(await memoryClient.migrateProjectPath({
            currentDirectory: context.directory,
            fromPath: args.fromPath,
            fromHash: args.fromHash,
            dryRun: args.dryRun,
            allowLinkedSource: args.allowLinkedSource,
          })),
        };
      }

      case "export": {
        if (!args.outputPath) return { success: false, error: "outputPath required" };
        return { ...(await memoryClient.exportMemories(context.directory, args.outputPath)) };
      }

      case "import": {
        if (!args.inputPath) return { success: false, error: "inputPath required" };
        return {
          ...(await memoryClient.importMemories(context.directory, args.inputPath, args.dryRun)),
        };
      }
    }
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
