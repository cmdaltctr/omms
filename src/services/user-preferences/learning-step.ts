/**
 * Shared preference-learning step called after each settled turn on all four
 * hosts (D5).
 *
 * Drops processed message ids, strips `<private>` text, injected context blocks
 * and quoted material, skips trivial or fully private messages, calls the host
 * or external `ModelPort`, validates strictly, guards contradictions against
 * live items only, applies lifecycle changes and writes under `store.ts`'s lock.
 * Never throws and logs codes, counts and item ids only.
 */

import { isStructuredSummaryPromptMessage } from "../../core/internal-prompt.js";
import type { ModelPort } from "../../core/profile-analysis.js";
import { isTrivialPrompt } from "../../core/trivial-prompt.js";
import {
  filterReplyForGuardMode,
  stripQuotedIssueText,
} from "../../core/user-preferences/guard.js";
import { applyLearning, type LearningChanges } from "../../core/user-preferences/lifecycle.js";
import {
  buildLearningPrompt,
  isPreferenceLearningPrompt,
  parseLearningReply,
  stripInjectedContextBlocks,
} from "../../core/user-preferences/prompt.js";
import type { MemoryHost } from "../../shared/hosts.js";
import { log } from "../logger.js";
import { isFullyPrivate, stripPrivateContent } from "../privacy.js";
import { resolveSessionChangedFiles, type ResolvedSessionChangedFiles } from "./changed-files.js";
import {
  resolveUserPreferencesPaths,
  type ResolveUserPreferencesPathsOptions,
  type UserPreferencesPaths,
} from "./paths.js";
import { effectiveUserPreferencesSettings, type UserPreferencesSettings } from "./settings.js";
import {
  UserPreferencesLockError,
  appendProcessedKeys,
  processedMessageKey,
  readUserPreferencesSnapshot,
  updateUserPreferencesStore,
} from "./store.js";

const DEFAULT_MODEL_TIMEOUT_MS = 30000;
const LEARNING_SYSTEM_PROMPT =
  "You extract standing developer preferences for a coding assistant and reply with JSON only.";

export interface UserPreferenceMessage {
  id: string;
  text: string;
}

export interface PreferenceLearningConfig extends Partial<UserPreferencesSettings> {
  autoCaptureEnabled?: boolean;
  autoCaptureIterationTimeout?: number;
}

export type PreferenceModelInput =
  ModelPort | null | (() => ModelPort | null | Promise<ModelPort | null>);

export interface RunPreferenceLearningStepInput {
  host: MemoryHost;
  sessionId: string;
  /** Session working directory or project path used for git baseline/delta resolution. */
  projectPath: string;
  messages: readonly UserPreferenceMessage[];
  model: PreferenceModelInput;
  config: PreferenceLearningConfig;
  paths?: UserPreferencesPaths;
  pathsOptions?: ResolveUserPreferencesPathsOptions;
  resolveChangedFiles?: () => Promise<ResolvedSessionChangedFiles>;
  now?: () => string;
  timeoutMs?: number;
}

export type PreferenceLearningOutcome =
  | "disabled"
  | "no_messages"
  | "already_processed"
  | "skipped"
  | "no_changes"
  | "updated"
  | "rejected_reply"
  | "failed";

export interface PreferenceLearningResult {
  outcome: PreferenceLearningOutcome;
  code?: string;
  processedCount: number;
  changes?: LearningChanges;
}

export class PreferenceModelTimeoutError extends Error {
  constructor() {
    super("preference_model_timeout");
    this.name = "PreferenceModelTimeoutError";
  }
}

function cleanMessageForLearning(rawText: string): string | null {
  if (isStructuredSummaryPromptMessage(rawText) || isPreferenceLearningPrompt(rawText)) {
    return null;
  }
  if (isFullyPrivate(rawText)) {
    return null;
  }
  const withoutPrivate = stripPrivateContent(rawText);
  const withoutInjected = stripInjectedContextBlocks(withoutPrivate);
  if (!withoutInjected || isFullyPrivate(withoutInjected)) {
    return null;
  }
  const unquoted = stripQuotedIssueText(withoutInjected);
  const visibleProse = unquoted.split("[REDACTED]").join("").trim();
  if (!visibleProse || isTrivialPrompt(visibleProse)) {
    return null;
  }
  return unquoted;
}

async function completeWithTimeout(
  model: ModelPort,
  systemPrompt: string,
  userPrompt: string,
  timeoutMs: number
): Promise<string> {
  const call = model.complete(systemPrompt, userPrompt);
  if (model.limitsOwnCalls) return await call;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      call,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new PreferenceModelTimeoutError()), timeoutMs);
        timer?.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Run one preference-learning step for a settled turn. Never throws.
 */
export async function runPreferenceLearningStep(
  input: RunPreferenceLearningStepInput
): Promise<PreferenceLearningResult> {
  try {
    const settings = effectiveUserPreferencesSettings(input.config);
    const autoCapture = input.config.autoCaptureEnabled ?? true;
    if (!settings.userPreferences || !autoCapture) {
      return { outcome: "disabled", processedCount: 0 };
    }
    if (input.messages.length === 0) {
      return { outcome: "no_messages", processedCount: 0 };
    }

    const paths = input.paths ?? resolveUserPreferencesPaths(input.pathsOptions);
    const initialSnapshot = readUserPreferencesSnapshot(paths);
    const alreadyProcessed = new Set(initialSnapshot.state.processed);

    const seenIds = new Set<string>();
    const unprocessed: Array<{ id: string; key: string; text: string }> = [];
    for (const msg of input.messages) {
      if (!msg.id || seenIds.has(msg.id)) continue;
      seenIds.add(msg.id);
      const key = processedMessageKey(input.host, input.sessionId, msg.id);
      if (!alreadyProcessed.has(key)) {
        unprocessed.push({ id: msg.id, key, text: msg.text });
      }
    }

    if (unprocessed.length === 0) {
      return { outcome: "already_processed", processedCount: 0 };
    }

    const unprocessedKeys = unprocessed.map((m) => m.key);
    const eligibleTexts: string[] = [];
    for (const msg of unprocessed) {
      const cleaned = cleanMessageForLearning(msg.text);
      if (cleaned !== null) {
        eligibleTexts.push(cleaned);
      }
    }

    if (eligibleTexts.length === 0) {
      await updateUserPreferencesStore(paths, ({ state }) => ({
        state: {
          ...state,
          processed: appendProcessedKeys(state.processed, unprocessedKeys),
        },
        result: null,
      }));
      log("user-preferences: learning skipped", {
        host: input.host,
        code: "no_eligible_messages",
        processed: unprocessedKeys.length,
      });
      return {
        outcome: "skipped",
        code: "no_eligible_messages",
        processedCount: unprocessedKeys.length,
      };
    }

    const model = typeof input.model === "function" ? await input.model() : input.model;
    if (!model) {
      log(
        "user-preferences: learning skipped",
        {
          host: input.host,
          code: "no_model",
          messageCount: eligibleTexts.length,
        },
        "warn"
      );
      return { outcome: "skipped", code: "no_model", processedCount: 0 };
    }

    const initialLiveItems = initialSnapshot.file.items.filter(
      (item) => item.state !== "retired" && !isFullyPrivate(item.text)
    );
    const promptText = buildLearningPrompt(initialLiveItems, eligibleTexts);
    const timeoutMs =
      input.timeoutMs ?? input.config.autoCaptureIterationTimeout ?? DEFAULT_MODEL_TIMEOUT_MS;

    let rawReply: string;
    try {
      rawReply = await completeWithTimeout(model, LEARNING_SYSTEM_PROMPT, promptText, timeoutMs);
    } catch (error) {
      const code = error instanceof PreferenceModelTimeoutError ? "model_timeout" : "model_error";
      log(
        "user-preferences: model call failed",
        {
          host: input.host,
          code,
          provider: model.provider,
          modelId: model.modelId,
          messageCount: eligibleTexts.length,
        },
        "warn"
      );
      return { outcome: "failed", code, processedCount: 0 };
    }

    const { projectPath, changedFiles } = input.resolveChangedFiles
      ? await input.resolveChangedFiles()
      : await resolveSessionChangedFiles({
          paths,
          host: input.host,
          sessionId: input.sessionId,
          cwd: input.projectPath,
          config: {
            userPreferences: settings.userPreferences,
            autoCaptureEnabled: autoCapture,
          },
        });

    type StoreApplyOutcome =
      { kind: "rejected" } | { kind: "applied"; anyChange: boolean; changes: LearningChanges };

    const outcome = await updateUserPreferencesStore<StoreApplyOutcome>(paths, (current) => {
      const nextState = {
        ...current.state,
        processed: appendProcessedKeys(current.state.processed, unprocessedKeys),
      };
      const liveItems = current.file.items.filter(
        (item) => item.state !== "retired" && !isFullyPrivate(item.text)
      );
      const knownIds = new Set([
        ...initialLiveItems.map((item) => item.id),
        ...liveItems.map((item) => item.id),
      ]);
      const parsed = parseLearningReply(rawReply, knownIds);
      if (parsed === null) {
        return {
          state: nextState,
          result: { kind: "rejected" as const },
        };
      }

      const guarded = filterReplyForGuardMode(
        settings.userPreferencesGuard,
        parsed,
        eligibleTexts,
        liveItems
      );
      if (guarded.length === 0) {
        return {
          state: nextState,
          result: {
            kind: "applied" as const,
            anyChange: false,
            changes: {
              added: [],
              supported: [],
              confirmed: [],
              retired: [],
              skipped: 0,
            } satisfies LearningChanges,
          },
        };
      }

      const applied = applyLearning(
        current.file,
        current.evidence,
        guarded,
        {
          sessionId: input.sessionId,
          projectPath,
          changedFiles,
          at: input.now ? input.now() : new Date().toISOString(),
        },
        { confirmAfter: settings.userPreferencesConfirmSessions }
      );
      const anyChange =
        applied.changes.added.length > 0 ||
        applied.changes.supported.length > 0 ||
        applied.changes.confirmed.length > 0 ||
        applied.changes.retired.length > 0;

      return {
        ...(anyChange
          ? {
              file: applied.file,
              appendEvidence: applied.newEvidence,
            }
          : {}),
        state: nextState,
        result: {
          kind: "applied" as const,
          anyChange,
          changes: applied.changes,
        },
      };
    });

    if (outcome.kind === "rejected") {
      log(
        "user-preferences: model reply rejected",
        {
          host: input.host,
          code: "invalid_reply",
          processed: unprocessedKeys.length,
        },
        "warn"
      );
      return {
        outcome: "rejected_reply",
        code: "invalid_reply",
        processedCount: unprocessedKeys.length,
      };
    }

    const { changes, anyChange } = outcome;
    const code = anyChange ? "updated" : "no_changes";
    log("user-preferences: learning applied", {
      host: input.host,
      code,
      processed: unprocessedKeys.length,
      addedCount: changes.added.length,
      supportedCount: changes.supported.length,
      confirmedCount: changes.confirmed.length,
      retiredCount: changes.retired.length,
      skippedCount: changes.skipped,
      addedIds: changes.added,
      supportedIds: changes.supported,
      confirmedIds: changes.confirmed,
      retiredIds: changes.retired,
    });
    return {
      outcome: anyChange ? "updated" : "no_changes",
      code,
      processedCount: unprocessedKeys.length,
      changes,
    };
  } catch (error) {
    if (error instanceof UserPreferencesLockError) {
      return { outcome: "failed", code: "lock_timeout", processedCount: 0 };
    }
    log(
      "user-preferences: learning failed",
      {
        host: input.host,
        code: "unexpected_error",
      },
      "error"
    );
    return { outcome: "failed", code: "unexpected_error", processedCount: 0 };
  }
}
