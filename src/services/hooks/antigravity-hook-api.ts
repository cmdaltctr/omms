import { basename, isAbsolute } from "node:path";
import { liveModelStatuses } from "../ai/live-model-choice.js";
import { log } from "../logger.js";
import {
  claimNotice,
  firstRunNoticeLines,
  nodeNoticeFs,
  noticeClaimed,
} from "../first-run-notice.js";
import {
  readAntigravityCaptureCursor,
  writeAntigravityCaptureCursor,
} from "../storage/antigravity-capture-cursors.js";
import { recordAntigravityWorkspace } from "../storage/antigravity-workspaces.js";
import {
  ANTIGRAVITY_SHORT_TRANSCRIPT,
  extractAntigravityWindows,
  extractAntigravityWindowsAfter,
  parseAntigravityTranscript,
  type AntigravityConversationWindow,
  type AntigravityStep,
} from "../../core/antigravity-conversation.js";
import { defaultAntigravityRoot } from "../../utils/antigravity-paths.js";
import { learnAntigravityProfile } from "./antigravity-profile-learning.js";
import { checkedTranscriptPath } from "./antigravity-transcript-path.js";
import { confirmAntigravityNoticesShown } from "./antigravity-hook-notices.js";
import {
  createHookCaptureQueue,
  type HookCaptureDeps,
  type HookCaptureRequest,
} from "./hook-capture-queue.js";
import { HookRequestError, errorCode, objectBody, sessionAndCwd } from "./hook-request.js";
import { getHookRuntime } from "./hook-runtime.js";
import { cleanWorkUnit, rawSkillUnit, recordWindowsAsSkillTurns } from "./hook-turn-units.js";

export {
  handleAntigravityRetrieve,
  resetAntigravityRetrieveState,
  type AntigravityRetrieveDeps,
} from "./antigravity-hook-retrieve.js";

// The web app's side of the Antigravity hooks (design decisions 1 to 4): a one-worker
// capture queue for `Stop`, the transcript path rule, and the first-run notice
// routes. Retrieval is in `antigravity-hook-retrieve.ts`. Logs carry conversation
// ids, counts, sizes, and codes; never text.

const HOST = "antigravity";

export interface AntigravityHookDeps extends HookCaptureDeps {
  /** The folder that holds the Antigravity app data folders. Default: `~/.gemini`. */
  geminiRoot?: string;
}

// The web app's route checks `instanceof` on this name.
export { HookRequestError as AntigravityHookRequestError };

function parseCaptureRequest(body: unknown, deps: AntigravityHookDeps): HookCaptureRequest {
  const input = objectBody(body);
  const transcriptPath = input.transcript_path;
  if (typeof transcriptPath !== "string" || !isAbsolute(transcriptPath)) {
    throw new HookRequestError("transcript_path must be an absolute path");
  }
  const { sessionId, cwd } = sessionAndCwd(input);
  return {
    sessionId,
    cwd,
    transcriptPath: checkedTranscriptPath(
      transcriptPath,
      sessionId,
      deps.geminiRoot ?? defaultAntigravityRoot()
    ),
  };
}

// --- Capture ---

const captureQueue = createHookCaptureQueue<
  HookCaptureRequest,
  AntigravityStep,
  AntigravityConversationWindow,
  AntigravityHookDeps
>({
  host: HOST,
  label: "Antigravity",
  parseRequest: parseCaptureRequest,
  parseTranscript: (text, request) => {
    const parsed = parseAntigravityTranscript(text, {
      encodedArgs: basename(request.transcriptPath) === ANTIGRAVITY_SHORT_TRANSCRIPT,
    });
    return {
      entries: parsed.steps,
      unreadableLines: parsed.unreadableLines,
      unknownTypes: parsed.unknownTypes,
    };
  },
  liveModel: () => liveModelStatuses(getHookRuntime().getConfig()).antigravity,
  readCursor: async (conversationId) => {
    const step = await readAntigravityCaptureCursor(conversationId, getHookRuntime().getConfig());
    return step === null ? null : String(step);
  },
  writeCursor: (conversationId, cursor) =>
    writeAntigravityCaptureCursor(conversationId, Number(cursor), getHookRuntime().getConfig()),
  windowsAfter: (steps, cursor, request) =>
    extractAntigravityWindowsAfter(
      steps,
      request.sessionId,
      cursor === null ? null : Number(cursor)
    ),
  preferenceMessages: (steps, request) =>
    extractAntigravityWindows(steps, request.sessionId).map((window) => ({
      id: window.userEntryId,
      text: window.userPrompt,
    })),
  cursorOf: (window) => String(window.stepIndex),
  // The workspace the hook reported is the project; the transcript names no folder.
  sessionDirectory: (_steps, fallback) => fallback,
  workUnitOf: (conversationId, window, directory) =>
    cleanWorkUnit(HOST, conversationId, window, directory),
  skillUnitOf: (conversationId, window, directory) =>
    rawSkillUnit(HOST, conversationId, window, directory),
  recordSkillTurns: (windows, conversationId, directory, recorder) =>
    recordWindowsAsSkillTurns(HOST, windows, conversationId, directory, recorder),
  learnProfile: learnAntigravityProfile,
  // The history import reads the folder of each conversation from here (design decision 5).
  beforeCapture: async (request) => {
    try {
      await recordAntigravityWorkspace(request.sessionId, request.cwd);
    } catch (error) {
      log(
        "Antigravity workspace record failed",
        { sessionID: request.sessionId, code: errorCode(error) },
        "error"
      );
    }
  },
});

/**
 * `POST /api/antigravity/capture`: check the request, queue the turn on the
 * one-worker queue, and answer at once. Throws `AntigravityHookRequestError` for a
 * request that cannot be used.
 */
export function handleAntigravityCapture(
  body: unknown,
  deps: AntigravityHookDeps = {}
): { queued: true } {
  return captureQueue.handleCapture(body, deps);
}

/** Resolves when every queued capture has finished. */
export function whenAntigravityCaptureIdle(): Promise<void> {
  return captureQueue.whenIdle();
}

/**
 * Register the Antigravity retry drain in this web app and start one retry pass.
 * The drain uses the external API.
 */
export function startAntigravityWorker(): void {
  captureQueue.startWorker();
}

// --- First-run notice ---

const FIRST_RUN_KEY = "antigravity";

type NoticeConfig = Parameters<typeof firstRunNoticeLines>[0] & {
  storagePath: string;
  skillStoragePath?: string;
};

const noticeFolder = (config: NoticeConfig): string =>
  config.skillStoragePath ?? config.storagePath;

/**
 * `GET /api/antigravity/notices`: the first-run notice lines while the user has
 * not dismissed them, else null. Antigravity hooks cannot show text to the user,
 * so the Antigravity page in the web app shows it.
 */
export function antigravityNotices(config: NoticeConfig = getHookRuntime().getConfig()): {
  firstRun: string[] | null;
} {
  const lines = firstRunNoticeLines(config, { loginItem: false });
  if (lines.length === 0 || noticeClaimed(FIRST_RUN_KEY, noticeFolder(config), nodeNoticeFs)) {
    return { firstRun: null };
  }
  return { firstRun: lines };
}

/** `POST /api/antigravity/notices/dismiss`: the user dismissed the notice, so record it. */
export function dismissAntigravityNotice(config: NoticeConfig = getHookRuntime().getConfig()): {
  ok: true;
} {
  claimNotice(FIRST_RUN_KEY, noticeFolder(config), nodeNoticeFs);
  return { ok: true };
}

/** `POST /api/antigravity/notices/confirm`: the hook has shown these user notices, so record them. */
export function handleAntigravityNoticesShown(body: unknown): { ok: true } {
  return confirmAntigravityNoticesShown(body, getHookRuntime().getConfig());
}
