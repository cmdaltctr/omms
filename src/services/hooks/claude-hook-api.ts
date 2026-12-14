import { basename, isAbsolute, sep } from "node:path";
import { formatMemoriesForCompaction } from "../../core/retrieval.js";
import { DEFAULT_RETRIEVAL_MAX_TOKENS, tokensToByteCeiling } from "../../core/context-budget.js";
import { resolveClaudeCodeLiveModel } from "../ai/live-model-choice.js";
import {
  readClaudeCaptureCursor,
  writeClaudeCaptureCursor,
} from "../storage/claude-capture-cursors.js";
import { memoryClient } from "../client.js";
import { log } from "../logger.js";
import { getTags } from "../tags.js";
import {
  extractClaudeConversationWindows,
  parseClaudeTranscript,
} from "../../core/claude-conversation.js";
import { claudeProjectsRoot } from "../claude-folder.js";
import {
  markSessionSeen,
  promptContext,
  sectionBudget,
  sectionLimits,
  subagentContext,
  withNotices,
  wrapSection,
} from "./claude-hook-context.js";
import { confirmShownNotices, hookNotices } from "./claude-hook-notices.js";
import { learnClaudeProfile } from "./claude-profile-learning.js";
import {
  claudeWindowsToCapture,
  recordClaudeSkillTurns,
  sessionDirectory,
  skillUnitOf,
  workUnitOf,
} from "./claude-turn-units.js";
import { createHookCaptureQueue, type HookCaptureDeps } from "./hook-capture-queue.js";
import {
  HookRequestError,
  errorCode,
  objectBody,
  optionalString,
  realPathOrResolved,
  sessionAndCwd,
} from "./hook-request.js";
import {
  getHookRuntime,
  snapshotHookConfig,
  type HookConfig as ConfigType,
} from "./hook-runtime.js";
import {
  ensureHookSessionBaseline,
  joinContextBlocks,
  recordHookSessionBaseline,
  resolveHookPreferenceBlock,
} from "./hook-user-preferences.js";

// The web app's side of the Claude Code hooks (design decisions 4, 6, 7):
// retrieval for SessionStart, UserPromptSubmit and SubagentStart, a one-worker capture queue
// for Stop, profile learning, and the once-per-process backfill start. Logs
// carry event names, session ids, counts, sizes, and codes; never text.

const HOST = "claude-code";

export interface ClaudeHookDeps extends HookCaptureDeps {
  /** Starts the Claude Code backfill after the start-up delay; the web app passes its controls. */
  startBackfill?: () => Promise<unknown>;
}

// The web app's route checks `instanceof` on this name.
export { HookRequestError as ClaudeHookRequestError };

const RETRIEVE_EVENTS = ["session-start", "user-prompt-submit", "subagent-start"] as const;

interface RetrieveRequest {
  event: (typeof RETRIEVE_EVENTS)[number];
  sessionId: string;
  cwd: string;
  source?: string;
  prompt?: string;
  transcriptPath?: string;
  agentType?: string;
  /** The hook can show user lines (`systemMessage`). */
  notices: boolean;
}

interface CaptureRequest {
  sessionId: string;
  cwd: string;
  transcriptPath: string;
  lastAssistantMessage?: string;
  stopHookActive: boolean;
}

function parseRetrieveRequest(body: unknown): RetrieveRequest {
  const input = objectBody(body);
  const event = RETRIEVE_EVENTS.find((name) => name === input.event);
  if (!event) {
    throw new HookRequestError(`event must be one of ${RETRIEVE_EVENTS.join(", ")}`);
  }
  return {
    event,
    ...sessionAndCwd(input),
    source: optionalString(input, "source"),
    prompt: optionalString(input, "prompt"),
    transcriptPath: optionalString(input, "transcript_path"),
    agentType: optionalString(input, "agent_type"),
    notices: input.notices === true,
  };
}

/**
 * Claude Code writes `<projects root>/<folder>/<session_id>.jsonl`. Accept only
 * that shape, so the route cannot be used to read other `.jsonl` files. Returns
 * the resolved path, which the capture then reads.
 */
function checkedTranscriptPath(
  transcriptPath: string,
  sessionId: string,
  config: ConfigType
): string {
  const fileName = `${sessionId}.jsonl`;
  const real = realPathOrResolved(transcriptPath);
  if (basename(transcriptPath) !== fileName || basename(real) !== fileName) {
    throw new HookRequestError("transcript_path must be named <session_id>.jsonl");
  }
  const root = realPathOrResolved(claudeProjectsRoot(config.claudeConfigDir));
  if (!real.startsWith(root + sep)) {
    throw new HookRequestError("transcript_path must be under the Claude projects folder");
  }
  return real;
}

function parseCaptureRequest(body: unknown): CaptureRequest {
  const input = objectBody(body);
  const transcriptPath = input.transcript_path;
  if (
    typeof transcriptPath !== "string" ||
    !isAbsolute(transcriptPath) ||
    !transcriptPath.endsWith(".jsonl")
  ) {
    throw new HookRequestError("transcript_path must be an absolute .jsonl path");
  }
  const { sessionId, cwd } = sessionAndCwd(input);
  // The path check uses `claudeConfigDir`, which the Settings page may just have changed.
  const runtime = getHookRuntime();
  runtime.refreshConfigIfChanged(cwd);
  return {
    sessionId,
    cwd,
    transcriptPath: checkedTranscriptPath(transcriptPath, sessionId, runtime.getConfig()),
    lastAssistantMessage: optionalString(input, "last_assistant_message"),
    stopHookActive: input.stop_hook_active === true,
  };
}

// --- Retrieval ---

let backfillRequested = false;

/** The first session start in this process starts the Claude Code backfill, once. */
function maybeStartBackfill(deps: ClaudeHookDeps, config: ConfigType): void {
  if (backfillRequested || !deps.startBackfill) return;
  if (!config.autoBackfill || process.env.OMMS_DISABLE_AUTO_BACKFILL === "1") return;
  backfillRequested = true;
  void deps
    .startBackfill()
    .catch((error: unknown) =>
      log("Claude Code backfill start failed", { code: errorCode(error) }, "error")
    );
}

/** The checked transcript path of the request, or undefined when it has none or fails the check. */
function requestTranscript(request: RetrieveRequest, config: ConfigType): string | undefined {
  if (!request.transcriptPath) return undefined;
  try {
    return checkedTranscriptPath(request.transcriptPath, request.sessionId, config);
  } catch {
    return undefined;
  }
}

/** The memory section(s) to add for one request, already wrapped in the retrieval tag. */
async function memoryRetrievalText(
  request: RetrieveRequest,
  budgetBytes: number,
  config: ConfigType
): Promise<string> {
  const limits = sectionLimits(budgetBytes, config);
  if (request.event === "user-prompt-submit") {
    return promptContext(
      {
        prompt: request.prompt ?? "",
        cwd: request.cwd,
        sessionId: request.sessionId,
        transcriptPath: requestTranscript(request, config),
      },
      limits,
      config
    );
  }
  if (request.event === "subagent-start") {
    return subagentContext(
      {
        cwd: request.cwd,
        sessionId: request.sessionId,
        transcriptPath: requestTranscript(request, config),
        agentType: request.agentType,
      },
      budgetBytes,
      config
    );
  }

  // A fresh or cleared session adds no memories; the opening section waits for the first prompt.
  if (request.source !== "compact" && request.source !== "resume") return "";
  // A compacted or resumed session already has history, so it never gets an opening section.
  markSessionSeen(request.sessionId);
  if (!config.compaction.enabled) return "";
  const tags = getTags(request.cwd);
  const result = await memoryClient.searchMemoriesBySessionID(
    request.sessionId,
    tags.project.tag,
    config.compaction.memoryLimit
  );
  const own = result.success
    ? result.results.filter((memory: any) => memory.metadata?.host === HOST)
    : [];
  return own.length > 0
    ? wrapSection(formatMemoriesForCompaction(own, sectionBudget(limits)), limits)
    : "";
}

/** The text to add for one request, with `<user-preferences>` first when due. Empty means nothing. */
async function retrievalText(
  request: RetrieveRequest,
  budgetBytes: number,
  config: ConfigType
): Promise<string> {
  let memoryText = "";
  try {
    memoryText = await memoryRetrievalText(request, budgetBytes, config);
  } catch (error) {
    log(
      "Claude Code retrieval failed",
      { event: request.event, sessionID: request.sessionId, code: errorCode(error) },
      "error"
    );
  }
  if (request.event === "subagent-start") {
    return memoryText;
  }
  const preferences = resolveHookPreferenceBlock({
    host: HOST,
    sessionId: request.sessionId,
    config,
    compacted: request.event === "session-start" && request.source === "compact",
    force: request.event === "session-start",
    cleared:
      request.event === "session-start" &&
      (request.source === "clear" || request.source === "startup"),
  });
  return joinContextBlocks(preferences?.text, memoryText);
}

/**
 * `POST /api/claude/retrieve`: the retrieval section for a prompt (and the
 * opening section on a session's first prompt, when on), the memories for a
 * starting subagent's task, or the session's own memories after compaction or
 * resume. A fresh or cleared session adds nothing. Every text is wrapped in the
 * retrieval tag; an empty string means nothing to add.
 */
export async function handleClaudeRetrieve(
  body: unknown,
  deps: ClaudeHookDeps = {}
): Promise<{ additionalContext: string; systemMessage?: string; noticeKeys?: string[] }> {
  const request = parseRetrieveRequest(body);
  const runtime = getHookRuntime();
  runtime.refreshConfigIfChanged(request.cwd);
  const config = snapshotHookConfig(runtime.getConfig());
  // Captured after the refresh, before the async retrieval: one allowance
  // for this hook request even if the config file changes mid-flight.
  // The default guards partial CONFIG stubs in tests.
  const budgetBytes = tokensToByteCeiling(
    config.retrievalMaxTokens ?? DEFAULT_RETRIEVAL_MAX_TOKENS
  );
  if (request.event === "session-start") {
    maybeStartBackfill(deps, config);
    if (request.source === "compact" || request.source === "resume") {
      await ensureHookSessionBaseline(HOST, request.sessionId, request.cwd, config);
    } else {
      await recordHookSessionBaseline(HOST, request.sessionId, request.cwd, config);
    }
  } else if (request.event === "user-prompt-submit") {
    await ensureHookSessionBaseline(HOST, request.sessionId, request.cwd, config);
  }
  // Only a hook that can show user lines gets them. Its confirmation records them as shown.
  const extra = request.notices ? hookNotices(request.event, config) : {};
  try {
    const additionalContext = await retrievalText(request, budgetBytes, config);
    return withNotices(body, { additionalContext, ...extra });
  } catch (error) {
    log(
      "Claude Code retrieval failed",
      { event: request.event, sessionID: request.sessionId, code: errorCode(error) },
      "error"
    );
    return withNotices(body, { additionalContext: "", ...extra });
  }
}

/** `POST /api/claude/notices`: the hook has shown these user lines, so record them. */
export const handleClaudeNoticesShown = (body: unknown) =>
  confirmShownNotices(body, getHookRuntime().getConfig());

// --- Capture ---

const captureQueue = createHookCaptureQueue({
  host: HOST,
  label: "Claude Code",
  parseRequest: parseCaptureRequest,
  parseTranscript: parseClaudeTranscript,
  liveModel: () => resolveClaudeCodeLiveModel(getHookRuntime().getConfig()),
  readCursor: (sessionId) => readClaudeCaptureCursor(sessionId, getHookRuntime().getConfig()),
  writeCursor: (sessionId, cursor) =>
    writeClaudeCaptureCursor(sessionId, cursor, getHookRuntime().getConfig()),
  windowsAfter: (entries, cursor, request) =>
    claudeWindowsToCapture(entries, cursor, request.lastAssistantMessage),
  preferenceMessages: (entries, request) => {
    const tail = request.lastAssistantMessage?.trim();
    const fullEntries = tail
      ? [
          ...entries,
          {
            type: "assistant",
            message: { role: "assistant", content: [{ type: "text", text: tail }] },
          },
        ]
      : entries;
    return extractClaudeConversationWindows(fullEntries).map((window) => ({
      id: window.userEntryId,
      text: window.userPrompt,
    }));
  },
  cursorOf: (window) => window.userEntryId,
  sessionDirectory,
  workUnitOf,
  skillUnitOf,
  recordSkillTurns: recordClaudeSkillTurns,
  learnProfile: learnClaudeProfile,
  // A repeated Stop is the case the flag exists for, so record it even with nothing to capture.
  idleLog: (request) => (request.stopHookActive ? { stopHookActive: true } : null),
  finishedLog: (request) => ({ stopHookActive: request.stopHookActive }),
});

/**
 * `POST /api/claude/capture`: check the request, queue the turn on the
 * one-worker queue, and answer at once. Throws `ClaudeHookRequestError` for a
 * request that cannot be used.
 */
export function handleClaudeCapture(body: unknown, deps: ClaudeHookDeps = {}): { queued: true } {
  return captureQueue.handleCapture(body, deps);
}

/** Resolves when every queued capture has finished. */
export function whenClaudeCaptureIdle(): Promise<void> {
  return captureQueue.whenIdle();
}

// --- Web app start ---

/**
 * Register the Claude Code retry drain in this web app and start one retry
 * pass. The drain uses the external API. When capture is off, the first
 * capture request logs the missing settings, so a web app that never serves
 * Claude Code does not log them.
 */
export function startClaudeCodeWorker(): void {
  captureQueue.startWorker();
}
