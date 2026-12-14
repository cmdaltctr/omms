import { Type } from "typebox";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import * as configModule from "../../config.js";
import {
  CONFIG,
  initConfigWithLegacyMigration,
  isConfigured,
  refreshConfigIfChanged,
} from "../../config.js";
import { pruneTraces } from "../../services/capture-diagnostics.js";
import { currentConfigProblems } from "../../services/config-problems.js";
import { executeMemoryOperation } from "../../core/memory-operations.js";
import { memoryToolDescription } from "../../core/memory-tool-text.js";
import { isTrivialPrompt } from "../../core/trivial-prompt.js";
import { getLanguageName } from "../../services/language-detector.js";
import { log } from "../../services/logger.js";
import { memoryClient } from "../../services/client.js";
import { capturePiSettledWorkUnit, createPiCaptureState } from "./capture.js";
import type { PiSessionEntry } from "../../importer/pi-conversation.js";
import { createPiLiveModels } from "./live-model.js";
import { registerPiHistoryImportCommand } from "./import-command.js";
import { registerPiSkillsTool } from "./skills-tool.js";
import { piNotifier } from "./notice.js";
import { learnPiProfile, registerPiProfileModel, unregisterPiProfileModel } from "./profile.js";
import {
  combinePiSystemPrompt,
  ensurePiPreferenceBaseline,
  learnPiPreferences,
  readPiPreferenceInjection,
  recordPiPreferenceBaseline,
} from "./user-preferences.js";
import { lastSettledPiPrompt, recordPiPrompt } from "./user-prompt.js";
import { createPiRecallRows } from "./recall-rows.js";
import { createPiSessionContext, isPiChild } from "./session-context.js";
import { createPiSelfUpdate } from "./self-update.js";
import { createPiStartNotices } from "./start-notices.js";
import { DEFAULT_RETRIEVAL_MAX_TOKENS, tokensToByteCeiling } from "../../core/context-budget.js";
import { ommsStatusLabel, type StatusGlyphState } from "../../services/status-glyphs.js";
import {
  reconcileAutostartIfConfigured,
  resetPluginWarmupState,
  scheduleRuntimeRegistration,
  warmupMemoryClientOnce,
} from "../../services/host-startup.js";

const GLOBAL_PI_BACKFILL_KEY = Symbol.for("omms.pi.backfill.scheduled");
const OMMS_STATUS_KEY = "omms";
type PiBackfillTask = { controller: AbortController; promise: Promise<void> };

const MEMORY_TOOL_MODES = [
  "add",
  "memorise",
  "memorize",
  "recall",
  "search",
  "profile",
  "list",
  "forget",
  "help",
  "migrate",
  "list-shards",
  "export",
  "import",
  "space",
] as const;

const errorCode = (error: unknown) => (error instanceof Error ? error.name : "unknown");

function toSessionEntries(branch: unknown): PiSessionEntry[] {
  return Array.isArray(branch) ? (branch as PiSessionEntry[]) : [];
}

/**
 * Pi extension entry point for the shared omms engine.
 *
 * Lifecycle mapping:
 * - `session_start`        -> load shared config for ctx.cwd, warm storage
 * - `before_agent_start`   -> prompt-aware semantic retrieval, injected as a
 *                             delimited system-prompt section (never a fake
 *                             user message)
 * - `agent_settled`        -> automatic capture of the settled work unit
 * - `session_shutdown`     -> idempotent session-scoped cleanup
 * - `memory` tool          -> shared add/search/profile/list/forget/help and
 *                             portability operations
 * - `skills` tool          -> shared skill-learning operations (skills-tool.ts)
 * - `/omms-recall`        -> fold or unfold the recall rows (recall-rows.ts)
 *
 * Pi types are imported type-only: the compiled extension carries no Pi
 * runtime dependency and uses the host Pi runtime provided at load time.
 */
export default function ommsPiExtension(pi: ExtensionAPI): void {
  let captureState = createPiCaptureState();
  // Latest session context, refreshed on session_start and consumed by the
  // import command (command contexts do not expose the model registry).
  let latestCtx: ExtensionContext | null = null;
  let backfillSessionId: string | null = null;
  let statusVersion = 0;
  // The glyph on screen, so a new update suffix can redraw the label. Null once cleared.
  let shownStatus: StatusGlyphState | null = null;
  const selfUpdate = createPiSelfUpdate();
  const startNotices = createPiStartNotices();
  const recallRows = createPiRecallRows();
  const sessionContext = createPiSessionContext(recallRows);

  // Every label carries the update suffix, so it stays when the glyph changes.
  const drawStatus = (ctx: ExtensionContext, status: StatusGlyphState): void => {
    shownStatus = status;
    if (ctx.hasUI) ctx.ui.setStatus(OMMS_STATUS_KEY, ommsStatusLabel(status) + selfUpdate.suffix());
  };

  const startStatus = (ctx: ExtensionContext, status: StatusGlyphState): number => {
    const version = ++statusVersion;
    drawStatus(ctx, status);
    return version;
  };

  const finishStatus = (
    ctx: ExtensionContext,
    version: number,
    status: "connected" | "error"
  ): void => {
    if (version !== statusVersion || !ctx.hasUI) return;
    drawStatus(ctx, status);
  };

  const clearStatus = (ctx: ExtensionContext): void => {
    statusVersion++;
    shownStatus = null;
    if (ctx.hasUI) ctx.ui.setStatus(OMMS_STATUS_KEY, undefined);
  };

  let registeredToolLanguage = getLanguageName(CONFIG.autoCaptureLanguage || "en");
  const registerMemoryTool = (languageName: string): void => {
    pi.registerTool({
      name: "memory",
      label: "Memory",
      description: memoryToolDescription(languageName),
      parameters: Type.Object({
        mode: Type.Optional(Type.Union(MEMORY_TOOL_MODES.map((mode) => Type.Literal(mode)))),
        content: Type.Optional(Type.String()),
        query: Type.Optional(Type.String()),
        tags: Type.Optional(Type.String()),
        type: Type.Optional(Type.String()),
        topic: Type.Optional(Type.String()),
        done: Type.Optional(Type.String()),
        doing: Type.Optional(Type.String()),
        next: Type.Optional(Type.String()),
        memoryId: Type.Optional(Type.String()),
        limit: Type.Optional(Type.Number()),
        scope: Type.Optional(Type.Union([Type.Literal("project"), Type.Literal("all-projects")])),
        fromPath: Type.Optional(Type.String()),
        fromHash: Type.Optional(Type.String()),
        outputPath: Type.Optional(Type.String()),
        inputPath: Type.Optional(Type.String()),
        dryRun: Type.Optional(Type.Boolean()),
        allowLinkedSource: Type.Optional(Type.Boolean()),
        spaceAction: Type.Optional(Type.String()),
        spaceName: Type.Optional(Type.String()),
        spaceTo: Type.Optional(Type.String()),
        spaceSince: Type.Optional(Type.String()),
        spaceUntil: Type.Optional(Type.String()),
        spaceProject: Type.Optional(Type.String()),
        spaceIn: Type.Optional(Type.String()),
      }),
      async execute(_toolCallId, args, _signal, _onUpdate, ctx) {
        const result = await executeMemoryOperation(args as any, {
          config: configModule,
          directory: ctx.cwd,
          host: "pi",
          hostSessionId: ctx.sessionManager.getSessionId(),
        });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result) }],
          details: {},
        };
      },
    });
  };

  pi.on("session_start", async (event, ctx) => {
    const status = startStatus(ctx, "warming");
    // The update check does not delay the session and cannot stop memory work.
    void selfUpdate.start(
      { hasUI: ctx.hasUI, notify: (message, level) => ctx.ui.notify(message, level) },
      () => {
        if (shownStatus) drawStatus(ctx, shownStatus);
      }
    );
    try {
      latestCtx = ctx;
      initConfigWithLegacyMigration(ctx.cwd);
      registerPiProfileModel(() => latestCtx);
      const configuredLanguage = getLanguageName(CONFIG.autoCaptureLanguage || "en");
      if (configuredLanguage !== registeredToolLanguage) {
        registeredToolLanguage = configuredLanguage;
        registerMemoryTool(configuredLanguage);
      }
      startNotices.firstRun(ctx, CONFIG);
      // A broken file or a rejected value uses the defaults; tell the user once per session.
      for (const problem of currentConfigProblems()) {
        if (ctx.hasUI) ctx.ui.notify(`OMMS settings: ${problem.message}`, "warning");
      }
      // Runs even with tracing off, so turning it off does not leave old traces behind.
      pruneTraces(CONFIG);
      captureState = createPiCaptureState();
      // Record this copy first: the login item and the other hosts run the newest recorded copy.
      scheduleRuntimeRegistration("Pi");
      reconcileAutostartIfConfigured("Pi", CONFIG);
      if (process.env.OMMS_DISABLE_WEB_AUTOSTART !== "1") {
        // Start the shared web app if none runs. The session does not wait for it.
        void Promise.all([
          import("../../services/web-ensure.js"),
          import("../../services/web-api-auth.js"),
          import("../../services/runtime-handoff.js"),
        ])
          .then(async ([{ ensureWebApp }, { webServerUrl }, { hostReplaceOlder }]) => {
            // A web app older than the newest recorded copy steps aside for it.
            const replaceOlder = await hostReplaceOlder(CONFIG).catch(() => undefined);
            return ensureWebApp({
              settings: {
                enabled: CONFIG.webServerEnabled,
                baseUrl: webServerUrl(CONFIG.webServerHost, CONFIG.webServerPort),
              },
              budgetMs: 0,
              wait: false,
              ...(replaceOlder ? { replaceOlder } : {}),
            });
          })
          .then((result) => startNotices.webStart(ctx, result, CONFIG.webServerPort))
          .catch((error: unknown) =>
            log(
              "Pi web app start failed",
              {
                code: error instanceof Error ? error.name : "unknown",
              },
              "error"
            )
          );
      }

      // Retry turns whose capture failed earlier, with this session's capture model.
      void import("../../services/capture-retry-drain.js")
        .then(({ drainCaptureRetries, registerCaptureRetryDrain, startCaptureRetryDrain }) => {
          registerCaptureRetryDrain("pi", () => {
            // A retention change in the config file applies from this pass on.
            refreshConfigIfChanged(ctx.cwd);
            return drainCaptureRetries({
              host: "pi",
              provider: createPiLiveModels(ctx, piNotifier(ctx)).capture,
              config: { ...CONFIG },
              configModule,
              isReady: () => isConfigured() && !memoryClient.getEmbeddingInitError?.(),
            });
          });
          if (isConfigured() && CONFIG.autoCaptureEnabled) startCaptureRetryDrain("pi");
        })
        .catch(() => {});

      // Run now on a Settings page served by this process can use Pi's signed-in models.
      void Promise.all([
        import("../../importer/backfill-controls.js"),
        import("./backfill-models.js"),
      ])
        .then(([{ registerHostBackfillModels }, { resolvePiBackfillModels }]) =>
          registerHostBackfillModels("pi", () => resolvePiBackfillModels(ctx))
        )
        .catch(() => {});

      const globalScope = globalThis as any;
      const sessionId = ctx.sessionManager.getSessionId();
      if (isConfigured()) {
        await recordPiPreferenceBaseline(sessionId, ctx.cwd, configModule);
      }
      if (
        isConfigured() &&
        CONFIG.autoBackfill &&
        process.env.OMMS_DISABLE_AUTO_BACKFILL !== "1" &&
        !globalScope[GLOBAL_PI_BACKFILL_KEY] &&
        backfillSessionId !== sessionId
      ) {
        backfillSessionId = sessionId;
        const controller = new AbortController();
        const task: PiBackfillTask = { controller, promise: Promise.resolve() };
        globalScope[GLOBAL_PI_BACKFILL_KEY] = task;
        task.promise = (async () => {
          const { scheduleAutoBackfill } = await import("../../importer/auto-backfill.js");
          await scheduleAutoBackfill({
            host: "pi",
            cwd: ctx.cwd,
            signal: controller.signal,
            resolveModels: async () => {
              const { resolvePiBackfillModels } = await import("./backfill-models.js");
              return resolvePiBackfillModels(ctx);
            },
            notify: (message) => {
              if (!controller.signal.aborted && ctx.hasUI) ctx.ui.notify(message, "info");
            },
          });
        })()
          .catch((error: unknown) =>
            log(
              "Pi backfill failed",
              {
                error: error instanceof Error ? error.message : String(error),
              },
              "error"
            )
          )
          .finally(() => {
            if (globalScope[GLOBAL_PI_BACKFILL_KEY] === task) {
              delete globalScope[GLOBAL_PI_BACKFILL_KEY];
            }
          });
      }
      warmupMemoryClientOnce(isConfigured(), "Pi plugin memory warmup failed", (ok) => {
        finishStatus(ctx, status, ok ? "connected" : "error");
      });
      if (event.reason === "resume") {
        sessionContext.markSeen(sessionId);
        await sessionContext.loadRestore(ctx);
      }
    } catch (error) {
      log("Pi session_start error", { error: String(error) }, "error");
      finishStatus(ctx, status, "error");
    }
  });

  pi.on("before_agent_start", async (event, ctx) => {
    // Refresh first so the enabled check reads the current file, then capture
    // this retrieval's allowance before the async search starts: a later
    // config edit must not change an operation already in progress.
    refreshConfigIfChanged(ctx.cwd);
    // The default guards partial CONFIG stubs in tests.
    const budgetBytes = tokensToByteCeiling(
      CONFIG.retrievalMaxTokens ?? DEFAULT_RETRIEVAL_MAX_TOKENS
    );
    if (!isConfigured()) return;
    await ensurePiPreferenceBaseline(ctx.sessionManager.getSessionId(), ctx.cwd, configModule);
    const preferencesBlock = readPiPreferenceInjection(configModule, isPiChild());
    if (!CONFIG.chatMessage.enabled && !CONFIG.compaction?.enabled) {
      return combinePiSystemPrompt(event.systemPrompt, preferencesBlock, null);
    }

    const status = startStatus(ctx, "recalling");
    try {
      const extra = await sessionContext.recall(ctx, event.prompt, budgetBytes);
      finishStatus(ctx, status, "connected");
      return combinePiSystemPrompt(event.systemPrompt, preferencesBlock, extra);
    } catch (error) {
      log("Pi before_agent_start retrieval error", { error: String(error) }, "error");
      finishStatus(ctx, status, "error");
      return combinePiSystemPrompt(event.systemPrompt, preferencesBlock, null);
    }
  });

  // OMMS adds memories after compaction; it never replaces Pi's own summary (no
  // session_before_compact handler).
  pi.on("session_compact", async (_event, ctx) => {
    sessionContext.markSeen(ctx.sessionManager.getSessionId());
    await sessionContext.loadRestore(ctx);
  });

  pi.on("agent_settled", async (_event, ctx) => {
    if (!isConfigured()) return;

    const status = startStatus(ctx, "capturing");
    try {
      const entries = toSessionEntries(ctx.sessionManager.getBranch());
      const liveModels = createPiLiveModels(ctx, piNotifier(ctx));
      const provider = liveModels.capture;

      const captureResult = await capturePiSettledWorkUnit({
        sessionId: ctx.sessionManager.getSessionId(),
        directory: ctx.cwd,
        entries,
        provider,
        state: captureState,
        prompt: {
          providerId: (ctx.model as any)?.provider ?? null,
          modelId: (ctx.model as any)?.id ?? null,
        },
        notify: piNotifier(ctx),
      });
      // Housekeeping always; deletion by age only when the user turned it on (ADR-051).
      // Not awaited: a slow or failed run never holds up or breaks the session.
      const cleanupConfig = { ...CONFIG };
      void import("../../services/cleanup-service.js")
        .then(({ cleanupService }) =>
          cleanupService.runDailyMaintenance(
            cleanupConfig.autoDeleteOldMemories === true,
            cleanupConfig
          )
        )
        .catch((error: unknown) =>
          log("Pi daily maintenance failed", { code: errorCode(error) }, "error")
        );

      // Pi records each settled prompt in the shared store; the shared pass learns from it.
      const settled = lastSettledPiPrompt(entries);
      if (settled && CONFIG.autoCaptureEnabled) {
        await recordPiPrompt(
          ctx.sessionManager.getSessionId(),
          settled.entryId,
          ctx.cwd,
          settled.text
        ).catch((error: unknown) =>
          log("Pi prompt record failed", { code: errorCode(error) }, "error")
        );
        if (
          !isTrivialPrompt(settled.text) &&
          CONFIG.userProfileAnalysisInterval > 0 &&
          !memoryClient.getEmbeddingInitError?.()
        ) {
          await learnPiProfile({
            directory: ctx.cwd,
            model: liveModels.profile,
            notify: piNotifier(ctx),
          });
        }
      }
      await learnPiPreferences({
        sessionId: ctx.sessionManager.getSessionId(),
        directory: ctx.cwd,
        entries,
        model: liveModels.preferences,
        configModule,
      });

      finishStatus(ctx, status, captureResult.status === "failed" ? "error" : "connected");
    } catch (error) {
      log("Pi agent_settled error", { error: String(error) }, "error");
      finishStatus(ctx, status, "error");
    }
  });

  pi.on("session_shutdown", async (_event, ctx) => {
    selfUpdate.stop();
    unregisterPiProfileModel();
    void import("../../services/capture-retry-drain.js")
      .then(({ registerCaptureRetryDrain }) => registerCaptureRetryDrain("pi", null))
      .catch(() => {});
    clearStatus(ctx);
    recallRows.reset(ctx);
    sessionContext.reset();
    latestCtx = null;
    captureState = createPiCaptureState();
    resetPluginWarmupState();
    const task = (globalThis as any)[GLOBAL_PI_BACKFILL_KEY] as PiBackfillTask | undefined;
    task?.controller.abort();
    if (task) await task.promise;
    backfillSessionId = null;
    try {
      await memoryClient.close();
    } catch {
      // Idempotent cleanup: closing an already-closed client must never fail
      // the shutdown flow across quit, reload, new, resume, and fork.
    }
  });

  registerMemoryTool(registeredToolLanguage);

  pi.registerCommand("omms-recall", {
    description: "Unfold or fold the OMMS recall rows",
    handler: async (_args, ctx) => {
      refreshConfigIfChanged(ctx.cwd);
      await recallRows.toggleAll(ctx, CONFIG.visibleRecall !== false);
    },
  });

  registerPiSkillsTool(pi, configModule);
  registerPiHistoryImportCommand(pi, () => latestCtx);
}
