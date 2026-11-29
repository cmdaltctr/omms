import { basename, isAbsolute, sep } from "node:path";
import { CONFIG, refreshConfigIfChanged } from "../config.js";
import { formatMemoriesForCompaction } from "../core/retrieval.js";
import { DEFAULT_RETRIEVAL_MAX_TOKENS, tokensToByteCeiling } from "../core/context-budget.js";
import { resolveClaudeCodeLiveModel } from "../services/ai/live-model-choice.js";
import {
  readClaudeCaptureCursor,
  writeClaudeCaptureCursor,
} from "../services/storage/claude-capture-cursors.js";
import { memoryClient } from "../services/client.js";
import { log } from "../services/logger.js";
import { getTags } from "../services/tags.js";
import { parseClaudeTranscript } from "./claude-conversation.js";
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
import { defaultClaudeProjectsRoot } from "./claude-reader.js";
import { createHookCaptureQueue, type HookCaptureDeps } from "./hook-capture-queue.js";
import {
  HookRequestError,
  errorCode,
  objectBody,
  optionalString,
  realPathOrResolved,
  sessionAndCwd,
} from "./hook-request.js";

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
function checkedTranscriptPath(transcriptPath: string, sessionId: string): string {
  const fileName = `${sessionId}.jsonl`;
  const real = realPathOrResolved(transcriptPath);
  if (basename(transcriptPath) !== fileName || basename(real) !== fileName) {
    throw new HookRequestError("transcript_path must be named <session_id>.jsonl");
  }
  const root = realPathOrResolved(defaultClaudeProjectsRoot(CONFIG.claudeConfigDir));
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
  refreshConfigIfChanged(cwd);
  return {
    sessionId,
    cwd,
    transcriptPath: checkedTranscriptPath(transcriptPath, sessionId),
    lastAssistantMessage: optionalString(input, "last_assistant_message"),
    stopHookActive: input.stop_hook_active === true,
  };
}

// --- Retrieval ---

let backfillRequested = false;

/** The first session start in this process starts the Claude Code backfill, once. */
function maybeStartBackfill(deps: ClaudeHookDeps): void {
  if (backfillRequested || !deps.startBackfill) return;
  if (!CONFIG.autoBackfill || process.env.OMMS_DISABLE_AUTO_BACKFILL === "1") return;
  backfillRequested = true;
  void deps
    .startBackfill()
    .catch((error: unknown) =>
      log("Claude Code backfill start failed", { code: errorCode(error) }, "error")
    );
}

/** The checked transcript path of the request, or undefined when it has none or fails the check. */
function requestTranscript(request: RetrieveRequest): string | undefined {
  if (!request.transcriptPath) return undefined;
  try {
    return checkedTranscriptPath(request.transcriptPath, request.sessionId);
  } catch {
    return undefined;
  }
}

/** The text to add for one request, already wrapped in the retrieval tag. Empty means nothing. */
async function retrievalText(request: RetrieveRequest, budgetBytes: number): Promise<string> {
  const limits = sectionLimits(budgetBytes);
  if (request.event === "user-prompt-submit") {
    return promptContext(
      {
        prompt: request.prompt ?? "",
        cwd: request.cwd,
        sessionId: request.sessionId,
        transcriptPath: requestTranscript(request),
      },
      limits
    );
  }
  if (request.event === "subagent-start") {
    return subagentContext(
      {
        cwd: request.cwd,
        sessionId: request.sessionId,
        transcriptPath: requestTranscript(request),
        agentType: request.agentType,
      },
      budgetBytes
    );
  }

  // A fresh or cleared session adds nothing; the opening section waits for the first prompt.
  if (request.source !== "compact" && request.source !== "resume") return "";
  // A compacted or resumed session already has history, so it never gets an opening section.
  markSessionSeen(request.sessionId);
  if (!CONFIG.compaction.enabled) return "";
  const tags = getTags(request.cwd);
  const result = await memoryClient.searchMemoriesBySessionID(
    request.sessionId,
    tags.project.tag,
    CONFIG.compaction.memoryLimit
  );
  const own = result.success
    ? result.results.filter((memory: any) => memory.metadata?.host === HOST)
    : [];
  return own.length > 0
    ? wrapSection(formatMemoriesForCompaction(own, sectionBudget(limits)), limits)
    : "";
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
  refreshConfigIfChanged(request.cwd);
  // Captured after the refresh, before the async retrieval: one allowance
  // for this hook request even if the config file changes mid-flight.
  // The default guards partial CONFIG stubs in tests.
  const budgetBytes = tokensToByteCeiling(
    CONFIG.retrievalMaxTokens ?? DEFAULT_RETRIEVAL_MAX_TOKENS
  );
  if (request.event === "session-start") maybeStartBackfill(deps);
  // Only a hook that can show user lines gets them. Its confirmation records them as shown.
  const extra = request.notices ? hookNotices(request.event, CONFIG) : {};
  try {
    const additionalContext = await retrievalText(request, budgetBytes);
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
export const handleClaudeNoticesShown = (body: unknown) => confirmShownNotices(body, CONFIG);

// --- Capture ---

const captureQueue = createHookCaptureQueue({
  host: HOST,
  label: "Claude Code",
  parseRequest: parseCaptureRequest,
  parseTranscript: parseClaudeTranscript,
  liveModel: () => resolveClaudeCodeLiveModel(CONFIG),
  readCursor: (sessionId) => readClaudeCaptureCursor(sessionId, CONFIG),
  writeCursor: (sessionId, cursor) => writeClaudeCaptureCursor(sessionId, cursor, CONFIG),
  windowsAfter: (entries, cursor, request) =>
    claudeWindowsToCapture(entries, cursor, request.lastAssistantMessage),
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
