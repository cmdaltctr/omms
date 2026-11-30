import { createHash } from "node:crypto";
import { basename, isAbsolute } from "node:path";
import { DEFAULT_RETRIEVAL_MAX_TOKENS, tokensToByteCeiling } from "../../core/context-budget.js";
import { startCaptureRetryDrain } from "../capture-retry-drain.js";
import { claudeCaptureState } from "../claude-capture-state.js";
import { log } from "../logger.js";
import {
  ANTIGRAVITY_SHORT_TRANSCRIPT,
  parseAntigravityTranscript,
  type AntigravityStep,
} from "../../core/antigravity-conversation.js";
import { defaultAntigravityRoot } from "../../utils/antigravity-paths.js";
import { checkedTranscriptPath } from "./antigravity-transcript-path.js";
import { captureSetupLine } from "./claude-hook-notices.js";
import { promptContext, sectionLimits } from "./claude-hook-context.js";
import {
  HookRequestError,
  errorCode,
  objectBody,
  optionalString,
  sessionAndCwd,
} from "./hook-request.js";
import {
  getHookRuntime,
  snapshotHookConfig,
  type HookConfig as ConfigType,
} from "./hook-runtime.js";
import { readFileTail } from "../../utils/jsonl-head.js";

// The web app's retrieval side of the Antigravity hooks (design decisions 2 and 8).
// `PreInvocation` fires before every model call, so a search runs only when the
// prompt differs from the last one answered for the conversation. `SessionStart`
// adds no memories: it starts the backfill and a retry pass. A conversation this
// process has not seen (after a web app restart) is judged from its transcript
// when the hook sent a valid path. Logs carry conversation ids, sizes and codes;
// never text.

const HOST = "antigravity";

/** The newest conversations whose state is kept. Older ones are forgotten. */
const MAX_CONVERSATIONS = 500;

export interface AntigravityRetrieveDeps {
  /** Starts the Antigravity backfill after the start-up delay; the web app passes its controls. */
  startBackfill?: () => Promise<unknown>;
  /** The folder that holds the Antigravity app data folders. Default: `~/.gemini`. */
  geminiRoot?: string;
}

const RETRIEVE_EVENTS = ["session-start", "pre-invocation"] as const;

interface RetrieveRequest {
  event: (typeof RETRIEVE_EVENTS)[number];
  sessionId: string;
  cwd: string;
  prompt: string | undefined;
  /** The transcript path the hook sent. Not yet checked. */
  transcriptPath: string | undefined;
}

function parseRetrieveRequest(body: unknown): RetrieveRequest {
  const input = objectBody(body);
  const event = RETRIEVE_EVENTS.find((name) => name === input.event);
  if (!event) throw new HookRequestError(`event must be one of ${RETRIEVE_EVENTS.join(", ")}`);
  const { transcript_path: transcriptPath } = input;
  return {
    event,
    ...sessionAndCwd(input),
    prompt: optionalString(input, "prompt"),
    transcriptPath: typeof transcriptPath === "string" ? transcriptPath : undefined,
  };
}

/** Keeps the newest `MAX_CONVERSATIONS` entries; setting an id again makes it the newest. */
function remember<V>(map: Map<string, V>, id: string, value: V): void {
  map.delete(id);
  map.set(id, value);
  if (map.size > MAX_CONVERSATIONS) map.delete(map.keys().next().value as string);
}

/**
 * The last prompt answered for each conversation, as a digest so a long prompt
 * costs no memory. A conversation that is not here is new to this process.
 */
const lastAnswered = new Map<string, string>();
/** Conversations that already got the "capture needs the external API" line. */
const setupLineShown = new Map<string, true>();

const digestOf = (text: string): string => createHash("sha256").update(text).digest("hex");

/** Forget every conversation. For tests. */
export function resetAntigravityRetrieveState(): void {
  lastAnswered.clear();
  setupLineShown.clear();
}

let backfillRequested = false;

/** The first session start in this process starts the Antigravity backfill, once. */
function maybeStartBackfill(deps: AntigravityRetrieveDeps, config: ConfigType): void {
  if (backfillRequested || !deps.startBackfill) return;
  if (!config.autoBackfill || process.env.OMMS_DISABLE_AUTO_BACKFILL === "1") return;
  backfillRequested = true;
  void deps
    .startBackfill()
    .catch((error: unknown) =>
      log("Antigravity backfill start failed", { code: errorCode(error) }, "error")
    );
}

/** How the injected setup line starts. A transcript that holds this text already showed the line. */
const SETUP_LINE_LEAD = "OMMS asks you to tell the user this once, in your own words:";

const ANTIGRAVITY_TAIL_BYTES = 1024 * 1024;

interface SavedSteps {
  steps: AntigravityStep[];
  truncated: boolean;
}

/**
 * The trailing steps of the conversation's transcript (up to 1 MB async tail),
 * for a conversation this process has not seen. `null` when the hook sent no path
 * or one that fails the capture route's path rule.
 */
async function savedSteps(
  request: RetrieveRequest,
  deps: AntigravityRetrieveDeps
): Promise<SavedSteps | null> {
  if (!request.transcriptPath || !isAbsolute(request.transcriptPath)) return null;
  let file: string;
  try {
    file = checkedTranscriptPath(
      request.transcriptPath,
      request.sessionId,
      deps.geminiRoot ?? defaultAntigravityRoot()
    );
  } catch {
    return null;
  }
  try {
    const tail = await readFileTail(file, ANTIGRAVITY_TAIL_BYTES);
    const parsed = parseAntigravityTranscript(tail.text, {
      encodedArgs: basename(file) === ANTIGRAVITY_SHORT_TRANSCRIPT,
    });
    return { steps: parsed.steps, truncated: tail.truncated };
  } catch {
    return { steps: [], truncated: false };
  }
}

/**
 * The prompt being answered is the transcript's only user turn. A transcript
 * truncated above 1 MB already holds earlier turns.
 */
function isFirstTurn(saved: SavedSteps | null): boolean {
  if (!saved) return true;
  if (saved.truncated) return false;
  return saved.steps.filter((step) => step.type === "USER_INPUT").length <= 1;
}

const holdsSetupLine = (saved: SavedSteps | null): boolean =>
  !!saved?.steps.some(
    (step) =>
      step.type === "SYSTEM_MESSAGE" &&
      typeof step.content === "string" &&
      step.content.includes(SETUP_LINE_LEAD)
  );

/**
 * One line that asks the agent to pass on the capture setup problem, once per
 * conversation. Empty when capture is ready, off on purpose, or already told.
 * `shownBefore` tells whether an earlier web app process already showed it.
 */
function setupLine(conversationId: string, shownBefore: () => boolean, config: ConfigType): string {
  if (setupLineShown.has(conversationId)) return "";
  if (claudeCaptureState(config) !== "needs-setup") return "";
  remember(setupLineShown, conversationId, true);
  if (shownBefore()) return "";
  return `${SETUP_LINE_LEAD} ${captureSetupLine(config)}`;
}

/** The retrieval text for a new prompt, or empty text when it has nothing to add. */
async function promptText(
  request: RetrieveRequest,
  prompt: string,
  firstTurn: boolean,
  config: ConfigType
): Promise<string> {
  const budgetBytes = tokensToByteCeiling(
    config.retrievalMaxTokens ?? DEFAULT_RETRIEVAL_MAX_TOKENS
  );
  try {
    return await promptContext(
      {
        prompt,
        cwd: request.cwd,
        sessionId: request.sessionId,
        transcriptPath: undefined,
        isFirstPrompt: async () => firstTurn,
      },
      sectionLimits(budgetBytes, config),
      config
    );
  } catch (error) {
    log(
      "Antigravity retrieval failed",
      { event: request.event, sessionID: request.sessionId, code: errorCode(error) },
      "error"
    );
    return "";
  }
}

/**
 * `POST /api/antigravity/retrieve`. `session-start` answers `{}` and starts the
 * backfill and a retry pass. `pre-invocation` answers `{ systemMessage }` with the
 * prompt's retrieval section (and the opening section on the conversation's
 * first prompt, when on) the first time it sees a prompt, and `{}` after that.
 */
export async function handleAntigravityRetrieve(
  body: unknown,
  deps: AntigravityRetrieveDeps = {}
): Promise<{ systemMessage?: string }> {
  const request = parseRetrieveRequest(body);
  const runtime = getHookRuntime();
  runtime.refreshConfigIfChanged(request.cwd);
  const config = snapshotHookConfig(runtime.getConfig());
  if (request.event === "session-start") {
    maybeStartBackfill(deps, config);
    startCaptureRetryDrain(HOST);
    return {};
  }
  const prompt = request.prompt ?? "";
  if (!prompt.trim()) return {};
  const digest = digestOf(prompt);
  if (lastAnswered.get(request.sessionId) === digest) return {};
  // A conversation the process has not seen is read asynchronously (bounded 1 MB tail), once.
  const known = lastAnswered.has(request.sessionId);
  const loaded = known ? null : await savedSteps(request, deps);
  const firstTurn = known ? false : isFirstTurn(loaded);
  remember(lastAnswered, request.sessionId, digest);
  // The setup line comes first, so a cut at the context limit keeps the closing tag.
  const line = setupLine(request.sessionId, () => !known && holdsSetupLine(loaded), config);
  const text = [line, await promptText(request, prompt, firstTurn, config)]
    .filter(Boolean)
    .join("\n");
  return text ? { systemMessage: text } : {};
}
