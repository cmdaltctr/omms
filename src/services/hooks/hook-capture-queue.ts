import { readFile } from "node:fs/promises";
import type { CaptureResult, CaptureWorkUnit } from "../../core/capture.js";
import { classifyCaptureFailure, quickRetryDelayMs } from "../../core/capture-retry-policy.js";
import type { CaptureSummaryProvider } from "../../core/host.js";
import type { ModelPort } from "../../core/profile-analysis.js";
import { handleFinishedTurn } from "../../core/turn-outputs.js";
import type { AutoCaptureProviderStatus } from "../ai/live-model-choice.js";
import {
  captureFailureOf,
  drainCaptureRetries,
  queueFailedCapture,
  registerCaptureRetryDrain,
  startCaptureRetryDrain,
} from "../capture-retry-drain.js";
import { memoryClient } from "../client.js";
import { log } from "../logger.js";
import { skillTurnRecorder, type SkillTurnRecorder } from "../skill-learning/settings-for.js";
import type { UserPreferenceMessage } from "../user-preferences/learning-step.js";
import type { MemoryHost } from "../../shared/hosts.js";
import { errorCode } from "./hook-request.js";
import { getHookRuntime, type HookConfig, type HookConfigModule } from "./hook-runtime.js";
import { isHookPreferenceLearningEnabled, learnHookPreferences } from "./hook-user-preferences.js";

// The one-worker capture queue behind every host's hook capture route. The
// host passes its request parser (with its transcript path rule), its
// transcript reader, its cursor store and its work units. Logs carry session
// ids, counts, sizes, and codes; never text.

/** The fields every host's capture request carries. */
export interface HookCaptureRequest {
  sessionId: string;
  cwd: string;
  /** The checked, resolved transcript path. */
  transcriptPath: string;
}

export interface HookCaptureDeps {
  /** The capture model. Defaults to the external API. */
  captureProvider?: () => CaptureSummaryProvider;
  /** The profile learning model. Defaults to the external API. */
  profileModel?: () => ModelPort;
  /** The preference learning model. Defaults to the external API when configured, or null. */
  preferenceModel?: () => ModelPort | null | Promise<ModelPort | null>;
  sleep?: (ms: number) => Promise<void>;
}

/** What one host gives the queue. */
export interface HookCaptureSource<
  Request extends HookCaptureRequest,
  Entry,
  Window,
  Deps extends HookCaptureDeps = HookCaptureDeps,
> {
  host: MemoryHost;
  /** The host's name at the start of each log message, such as "Claude Code". */
  label: string;
  /** Checks the request body, including the transcript path rule. Throws `HookRequestError`. */
  parseRequest(body: unknown, deps: Deps): Request;
  /** The host's transcript reader. The counts go into the unreadable log record. */
  parseTranscript(
    text: string,
    request: Request
  ): {
    entries: Entry[];
    unreadableLines: number;
    unknownTypes: number;
  };
  /** The live-model status of the host's capture model. */
  liveModel(): AutoCaptureProviderStatus;
  readCursor(sessionId: string): Promise<string | null>;
  writeCursor(sessionId: string, cursor: string): Promise<void>;
  /** The turns after the cursor. */
  windowsAfter(entries: Entry[], cursor: string | null, request: Request): Window[];
  /** All settled user messages in the transcript in order, ignoring the capture cursor. */
  preferenceMessages?(entries: Entry[], request: Request): readonly UserPreferenceMessage[];
  /** The cursor value that marks this turn handled. */
  cursorOf(window: Window): string;
  /** The project folder the session's turns are filed under. */
  sessionDirectory(entries: Entry[], fallback: string): string;
  /** A cleaned work unit, or null for a prompt with nothing left to capture. */
  workUnitOf(sessionId: string, window: Window, directory: string): CaptureWorkUnit | null;
  /** The unit skill learning records. */
  skillUnitOf(sessionId: string, window: Window, directory: string): CaptureWorkUnit;
  /** Records turns that memory capture does not run for. */
  recordSkillTurns(
    windows: Window[],
    sessionId: string,
    directory: string,
    recorder: SkillTurnRecorder | undefined
  ): Promise<void>;
  learnProfile(
    directory: string,
    resolveModel: () => ModelPort | Promise<ModelPort>
  ): Promise<void>;
  /** Log data for a capture with no new turn, or null to log nothing. */
  idleLog?(request: Request): Record<string, unknown> | null;
  /** Extra fields for the finished log record. */
  finishedLog?(request: Request): Record<string, unknown>;
  /** Runs in the queue before each capture, even when capture is off. Must not throw. */
  beforeCapture?(request: Request): Promise<void>;
}

export interface HookCaptureQueue<Deps extends HookCaptureDeps = HookCaptureDeps> {
  /** Checks the request, queues the turn, and answers at once. Throws `HookRequestError`. */
  handleCapture(body: unknown, deps?: Deps): { queued: true };
  /** Resolves when every queued capture has finished. */
  whenIdle(): Promise<void>;
  /**
   * Registers the host's retry drain in this web app and starts one retry pass.
   * The drain uses the external API.
   */
  startWorker(): void;
}

async function externalModels(): Promise<{ capture: CaptureSummaryProvider; profile: ModelPort }> {
  return getHookRuntime().selectExternalModels();
}

/** Try the turn up to `autoCaptureMaxRetries` times, as the other hosts do. */
async function captureWithQuickRetries(
  unit: CaptureWorkUnit,
  provider: CaptureSummaryProvider,
  sleep: (ms: number) => Promise<void>,
  recordSkillTurn: (() => Promise<unknown>) | undefined,
  config: HookConfig,
  configModule: HookConfigModule
): Promise<CaptureResult> {
  const maxRetries = Math.max(1, config.autoCaptureMaxRetries ?? 3);
  for (let attempt = 1; ; attempt++) {
    try {
      const skills = recordSkillTurn !== undefined;
      return await handleFinishedTurn(
        unit,
        { memories: true, skills },
        { provider, recordSkillTurn, configModule }
      );
    } catch (error) {
      if (attempt >= maxRetries) throw error;
      await sleep(quickRetryDelayMs(attempt));
    }
  }
}

/** Maximum distinct `(host, sessionId)` captures waiting in memory before oldest pending turns drop. */
export const MAX_PENDING_CAPTURES = 64;

/** One queue per host. Its state lives for the web app process. */
export function createHookCaptureQueue<
  Request extends HookCaptureRequest,
  Entry,
  Window,
  Deps extends HookCaptureDeps = HookCaptureDeps,
>(source: HookCaptureSource<Request, Entry, Window, Deps>): HookCaptureQueue<Deps> {
  const { host, label } = source;
  type QueuedItem = { key: string; request: Request; deps: HookCaptureDeps };
  const pending: QueuedItem[] = [];
  let drainPromise: Promise<void> | null = null;
  let captureOffReported = false;

  /** Log once per process that capture is off and which settings are missing. */
  function reportCaptureOff(issues: string[]): void {
    if (captureOffReported) return;
    captureOffReported = true;
    log(`${label} capture is off`, { issues });
  }

  function skipped(request: Request, code: string, data: Record<string, unknown> = {}): void {
    log(`${label} capture skipped`, { sessionID: request.sessionId, code, ...data }, "warn");
  }

  async function readTranscript(request: Request): Promise<Entry[] | null> {
    let text: string;
    try {
      text = await readFile(request.transcriptPath, "utf8");
    } catch (error) {
      const code = errorCode(error);
      skipped(request, code === "ENOENT" ? "transcript-missing" : "transcript-unreadable", {
        error: code,
      });
      return null;
    }
    const parsed = source.parseTranscript(text, request);
    if (parsed.entries.length === 0) {
      skipped(request, "transcript-unreadable", {
        bytes: Buffer.byteLength(text),
        unreadableLines: parsed.unreadableLines,
        unknownTypes: parsed.unknownTypes,
      });
      return null;
    }
    return parsed.entries;
  }

  /** Memory capture is on and ready. Logs why when it is not, as before. */
  function memoryCaptureOn(request: Request, config: HookConfig): boolean {
    if (!config.autoCaptureEnabled) return false;
    const live = source.liveModel();
    if (!live.ready) reportCaptureOff(live.issues);
    else if (memoryClient.getEmbeddingInitError?.()) skipped(request, "not-ready");
    else return true;
    return false;
  }

  async function recordPrompt(
    request: Request,
    directory: string,
    unit: CaptureWorkUnit,
    memoryId: string | null
  ): Promise<void> {
    try {
      const { userPromptManager } = await import("../user-prompt/user-prompt-manager.js");
      const id = await userPromptManager.savePrompt(
        request.sessionId,
        unit.promptId!,
        directory,
        unit.userPrompt
      );
      await userPromptManager.markAsCaptured(id);
      if (memoryId) await userPromptManager.linkMemoryToPrompt(id, memoryId);
    } catch (error) {
      log(
        `${label} prompt record failed`,
        {
          sessionID: request.sessionId,
          code: errorCode(error),
        },
        "error"
      );
    }
  }

  async function captureTurn(request: Request, deps: HookCaptureDeps): Promise<void> {
    const started = Date.now();
    const runtime = getHookRuntime();
    runtime.refreshConfigIfChanged(request.cwd);
    const config = runtime.getConfig();
    const memories = memoryCaptureOn(request, config);
    const preferencesOn =
      Boolean(source.preferenceMessages) && isHookPreferenceLearningEnabled(config);
    // Skill learning and preference learning still read the transcript when memory capture is off.
    if (!memories && !config.skillLearning && !preferencesOn) return;
    const entries = await readTranscript(request);
    if (!entries) return;
    const directory = source.sessionDirectory(entries, request.cwd);
    const runPreferences = async (): Promise<void> => {
      if (!preferencesOn || !source.preferenceMessages) return;
      await learnHookPreferences({
        host,
        sessionId: request.sessionId,
        projectPath: directory,
        messages: source.preferenceMessages(entries, request),
        config,
        liveReady: source.liveModel().ready,
        preferenceModel: deps.preferenceModel,
      });
    };
    const cursor = await source.readCursor(request.sessionId);
    const windows = source.windowsAfter(entries, cursor, request);
    if (windows.length === 0) {
      const idle = source.idleLog?.(request);
      if (idle) log(`${label} capture idle`, { sessionID: request.sessionId, ...idle });
      await runPreferences();
      return;
    }
    const recorder = skillTurnRecorder(directory, runtime.configModule);
    const recordOnly = (only: Window[]) =>
      source.recordSkillTurns(only, request.sessionId, directory, recorder);
    if (!memories) {
      await recordOnly(windows);
      await runPreferences();
      return;
    }
    let provider: CaptureSummaryProvider;
    try {
      provider = deps.captureProvider?.() ?? (await externalModels()).capture;
    } catch (error) {
      skipped(request, "model-unavailable", { error: errorCode(error) });
      await recordOnly(windows);
      await runPreferences();
      return;
    }

    const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
    const counts = { captured: 0, skipped: 0, failed: 0, private: 0, queued: 0 };
    let blocked: unknown = null;
    for (const window of windows) {
      const unit = source.workUnitOf(request.sessionId, window, directory);
      if (!unit) {
        counts.private++;
        await recordOnly([window]);
      } else if (blocked) {
        // The model is out of reach: queue the rest of the turns without calling it.
        await recordOnly([window]);
        if (await queueFailedCapture(unit, blocked, config)) counts.queued++;
      } else {
        try {
          // Memory capture reads the cleaned unit; skill learning records the raw one.
          const record =
            recorder && (() => recorder(source.skillUnitOf(request.sessionId, window, directory)));
          const result = await captureWithQuickRetries(
            unit,
            provider,
            sleep,
            record,
            config,
            runtime.configModule
          );
          counts[result.status]++;
          await recordPrompt(
            request,
            directory,
            unit,
            result.status === "captured" ? result.memoryId : null
          );
        } catch (error) {
          counts.failed++;
          if (await queueFailedCapture(unit, error, config)) counts.queued++;
          if (classifyCaptureFailure(captureFailureOf(error)) === "retryable") blocked = error;
        }
      }
      await source.writeCursor(request.sessionId, source.cursorOf(window));
    }

    log(`${label} capture finished`, {
      sessionID: request.sessionId,
      windows: windows.length,
      ...counts,
      ...source.finishedLog?.(request),
      elapsedMs: Date.now() - started,
    });
    if (counts.captured > 0) {
      // The model answers again, so earlier failed turns may go through now.
      startCaptureRetryDrain(host);
    }
    if (counts.captured + counts.skipped > 0) {
      await source.learnProfile(
        directory,
        async () => deps.profileModel?.() ?? (await externalModels()).profile
      );
    }
    await runPreferences();
  }

  function startDrain(): Promise<void> {
    drainPromise ??= (async () => {
      try {
        while (pending.length > 0) {
          const next = pending.shift()!;
          try {
            await source.beforeCapture?.(next.request);
            await captureTurn(next.request, next.deps);
          } catch (error: unknown) {
            log(
              `${label} capture failed`,
              { sessionID: next.request.sessionId, code: errorCode(error) },
              "error"
            );
          }
        }
      } finally {
        drainPromise = null;
      }
    })();
    return drainPromise;
  }

  return {
    handleCapture(body, deps = {} as Deps) {
      const request = source.parseRequest(body, deps);
      const key = `${host}:${request.sessionId}`;
      const existing = pending.findIndex((item) => item.key === key);
      if (existing !== -1) {
        // Same session still queued: keep the latest request rather than duplicating turns.
        pending[existing] = { key, request, deps };
      } else {
        if (pending.length >= MAX_PENDING_CAPTURES) {
          const dropped = pending.shift()!;
          log(
            `${label} capture queue full; dropped oldest turn`,
            { sessionID: dropped.request.sessionId, maxPending: MAX_PENDING_CAPTURES },
            "warn"
          );
        }
        pending.push({ key, request, deps });
      }
      startDrain();
      return { queued: true };
    },
    whenIdle: () => drainPromise ?? Promise.resolve(),
    startWorker() {
      registerCaptureRetryDrain(host, async () => {
        const runtime = getHookRuntime();
        let provider: CaptureSummaryProvider | null = null;
        if (source.liveModel().ready) {
          provider = await externalModels()
            .then((models) => models.capture)
            .catch(() => null);
        }
        return drainCaptureRetries({
          host,
          // Never called while isReady is false.
          provider: provider ?? {
            summarize: () => Promise.reject(new Error(`${label} capture model unavailable`)),
          },
          config: runtime.getConfig(),
          configModule: runtime.configModule,
          isReady: () => provider !== null && !memoryClient.getEmbeddingInitError?.(),
        });
      });
      if (source.liveModel().ready && getHookRuntime().getConfig().autoCaptureEnabled) {
        startCaptureRetryDrain(host);
      }
    },
  };
}
