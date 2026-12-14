import { createHash } from "node:crypto";
import { basename, isAbsolute } from "node:path";
import {
  ANTIGRAVITY_SHORT_TRANSCRIPT,
  latestUnrestoredCheckpoint,
  parseAntigravityTranscript,
  type AntigravityStep,
} from "../../core/antigravity-conversation.js";
import { DEFAULT_RETRIEVAL_MAX_TOKENS, tokensToByteCeiling } from "../../core/context-budget.js";
import { formatRecallMarkdown, type RecallMarkdownSection } from "../../core/recall-summary.js";
import {
  buildRetrievalSection,
  formatMemoriesForCompaction,
  retrievalWrapperBytes,
  searchablePrompt,
} from "../../core/retrieval.js";
import { defaultAntigravityRoot } from "../../utils/antigravity-paths.js";
import { utf8ByteLength } from "../../utils/context-limit.js";
import { readFileTail } from "../../utils/jsonl-head.js";
import { startCaptureRetryDrain } from "../capture-retry-drain.js";
import { claudeCaptureState } from "../claude-capture-state.js";
import { memoryClient } from "../client.js";
import { log } from "../logger.js";
import { isFullyPrivate, stripPrivateContent } from "../privacy.js";
import { getTags } from "../tags.js";
import { antigravityHookNotices, resetAntigravityNoticeState } from "./antigravity-hook-notices.js";
import { checkedTranscriptPath } from "./antigravity-transcript-path.js";
import {
  promptContextParts,
  sectionBudget,
  sectionLimits,
  wrapSection,
  type PromptContextParts,
} from "./claude-hook-context.js";
import { captureSetupLine } from "./hook-notice-store.js";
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
import { resetContextPreferenceFingerprints } from "../user-preferences/injection.js";
import { effectiveUserPreferencesSettings } from "../user-preferences/settings.js";
import {
  ensureHookSessionBaseline,
  joinContextBlocks,
  readHookSubagentPreferenceBlock,
  recordHookSessionBaseline,
  resolveHookPreferenceBlock,
} from "./hook-user-preferences.js";

// The web app's retrieval side of the Antigravity hooks:
// - `SessionStart`: starts backfill and retry drain, and returns pending user notices when asked.
// - `PreInvocation`: restores session memories after a `CHECKPOINT` compaction, injects prompt
//   (and first-turn opening) retrieval sections, returns compact `userMarkdown` when
//   `visibleRecall` is on, and delivers pending profile notices when `notices: true`.
// - `SubagentStart`: returns a rows-off retrieval section for the subagent prompt, with no
//   opening section, `userMarkdown`, or notices.
// Logs carry conversation ids, sizes and codes; never text.

const HOST = "antigravity";

/** The newest conversations whose state is kept. Older ones are forgotten. */
const MAX_CONVERSATIONS = 500;

export interface AntigravityRetrieveDeps {
  /** Starts the Antigravity backfill after the start-up delay; the web app passes its controls. */
  startBackfill?: () => Promise<unknown>;
  /** The folder that holds the Antigravity app data folders. Default: `~/.gemini`. */
  geminiRoot?: string;
}

export interface AntigravityRetrieveResponse {
  systemMessage?: string;
  userMarkdown?: string;
  userNotice?: string;
  noticeKeys?: string[];
}

const RETRIEVE_EVENTS = ["session-start", "pre-invocation", "subagent-start"] as const;

interface RetrieveRequest {
  event: (typeof RETRIEVE_EVENTS)[number];
  sessionId: string;
  cwd: string;
  prompt: string | undefined;
  /** The transcript path the hook sent. Not yet checked. */
  transcriptPath: string | undefined;
  /** True when the hook can render `userNotice` via `metadata.user_markdown` and confirm keys. */
  notices: boolean;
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
    notices: input.notices === true,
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
/** Conversations that already got the legacy "capture needs the external API" line. */
const setupLineShown = new Map<string, true>();
/** Highest `CHECKPOINT` `step_index` already restored per conversation. */
const lastRestoredCheckpoint = new Map<string, number>();
/** Highest `CHECKPOINT` `step_index` already tracked for `<user-preferences>` resends. */
const lastPreferenceCheckpoint = new Map<string, number>();

const digestOf = (text: string): string => createHash("sha256").update(text).digest("hex");

function highestCheckpoint(steps: readonly AntigravityStep[]): number | null {
  let max: number | null = null;
  for (const step of steps) {
    if (step.type === "CHECKPOINT" && (max === null || step.step_index > max)) {
      max = step.step_index;
    }
  }
  return max;
}

/** Forget every conversation and any pending notices. For tests. */
export function resetAntigravityRetrieveState(): void {
  lastAnswered.clear();
  setupLineShown.clear();
  lastRestoredCheckpoint.clear();
  lastPreferenceCheckpoint.clear();
  resetContextPreferenceFingerprints();
  resetAntigravityNoticeState();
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
 * for a conversation this process has not seen or when compaction restore is on.
 * `null` when the hook sent no path or one that fails the capture route's path rule.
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

/** Restore the session's own `antigravity` memories when a newer `CHECKPOINT` is present. */
async function restoreSessionSection(
  request: RetrieveRequest,
  checkpoint: number | null,
  budgetBytes: number,
  config: ConfigType
): Promise<string | null> {
  if (!config.compaction.enabled || checkpoint === null) return null;
  if (checkpoint <= (lastRestoredCheckpoint.get(request.sessionId) ?? -1)) return null;
  const limits = sectionLimits(budgetBytes, config);
  try {
    const result = await memoryClient.searchMemoriesBySessionID(
      request.sessionId,
      getTags(request.cwd).project.tag,
      config.compaction.memoryLimit
    );
    if (!result.success) return null;
    remember(lastRestoredCheckpoint, request.sessionId, checkpoint);
    const own = result.results.filter((memory: any) => memory.metadata?.host === HOST);
    if (own.length === 0) return null;
    const formatted = formatMemoriesForCompaction(own, sectionBudget(limits));
    return formatted ? wrapSection(formatted, limits) : null;
  } catch (error) {
    log(
      "Antigravity compaction restore failed",
      { event: request.event, sessionID: request.sessionId, code: errorCode(error) },
      "error"
    );
    return null;
  }
}

/** The prompt and opening retrieval parts for a new prompt, or null parts on failure. */
async function promptParts(
  request: RetrieveRequest,
  prompt: string,
  firstTurn: boolean,
  budgetBytes: number,
  config: ConfigType
): Promise<PromptContextParts> {
  try {
    return await promptContextParts(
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
    return { promptSection: null, openingSection: null, openingQuery: null };
  }
}

function buildUserMarkdown(
  prompt: string,
  restoredSection: string | null,
  promptSection: string | null,
  openingSection: string | null,
  openingQuery: string | null
): string | null {
  const sections: RecallMarkdownSection[] = [];
  if (restoredSection) sections.push({ section: restoredSection, mode: "restore", query: null });
  if (promptSection) {
    sections.push({
      section: promptSection,
      mode: "search",
      query: searchablePrompt(prompt) ?? prompt,
    });
  }
  if (openingSection) {
    sections.push({ section: openingSection, mode: "opening", query: openingQuery });
  }
  return sections.length > 0 ? formatRecallMarkdown(sections) : null;
}

async function handleSubagentStart(
  request: RetrieveRequest,
  config: ConfigType
): Promise<AntigravityRetrieveResponse> {
  if (!config.subagentMemory) return {};
  const rawPrompt = request.prompt ?? "";
  if (!rawPrompt.trim()) return {};
  const preferences = readHookSubagentPreferenceBlock(config);
  let memorySection = "";
  if (config.chatMessage.enabled) {
    const cleanPrompt = stripPrivateContent(rawPrompt).trim();
    if (cleanPrompt && !isFullyPrivate(rawPrompt)) {
      const budgetBytes = tokensToByteCeiling(
        config.retrievalMaxTokens ?? DEFAULT_RETRIEVAL_MAX_TOKENS
      );
      const limits = { budgetBytes, rowsOff: true };
      try {
        const section = await buildRetrievalSection(
          cleanPrompt,
          request.cwd,
          request.sessionId,
          config.chatMessage.excludeCurrentSession,
          sectionBudget(limits),
          config
        );
        if (section) memorySection = wrapSection(section, limits);
      } catch (error) {
        log(
          "Antigravity retrieval failed",
          { event: request.event, sessionID: request.sessionId, code: errorCode(error) },
          "error"
        );
      }
    }
  }
  const systemMessage = joinContextBlocks(preferences?.text, memorySection);
  return systemMessage ? { systemMessage } : {};
}

async function handlePreInvocation(
  request: RetrieveRequest,
  deps: AntigravityRetrieveDeps,
  config: ConfigType
): Promise<AntigravityRetrieveResponse> {
  const prompt = request.prompt ?? "";
  if (!prompt.trim()) return {};
  const digest = digestOf(prompt);
  const samePrompt = lastAnswered.get(request.sessionId) === digest;
  const preferencesOn = effectiveUserPreferencesSettings(config).userPreferences;
  if (samePrompt && !config.compaction.enabled && !preferencesOn) return {};

  // Read the transcript when the conversation is unseen, compaction restore is enabled, or user
  // preferences are enabled so a CHECKPOINT on a later turn or mid-turn is always detected.
  const known = lastAnswered.has(request.sessionId);
  const loaded =
    !known || config.compaction.enabled || preferencesOn ? await savedSteps(request, deps) : null;
  const checkpoint = latestUnrestoredCheckpoint(loaded?.steps ?? []);
  const pendingRestore =
    config.compaction.enabled &&
    checkpoint !== null &&
    checkpoint > (lastRestoredCheckpoint.get(request.sessionId) ?? -1);

  const prefCheckpoint = highestCheckpoint(loaded?.steps ?? []);
  const newPrefCheckpoint =
    prefCheckpoint !== null &&
    prefCheckpoint > (lastPreferenceCheckpoint.get(request.sessionId) ?? -1);
  const duePreference = preferencesOn
    ? resolveHookPreferenceBlock({
        host: HOST,
        sessionId: request.sessionId,
        config,
        compacted: newPrefCheckpoint,
        commit: false,
      })
    : null;
  const pendingPrefCheckpoint = Boolean(newPrefCheckpoint && duePreference);
  if (samePrompt && !pendingRestore && !pendingPrefCheckpoint) return {};

  await ensureHookSessionBaseline(HOST, request.sessionId, request.cwd, config);
  const firstTurn = !known && checkpoint === null && prefCheckpoint === null && isFirstTurn(loaded);
  remember(lastAnswered, request.sessionId, digest);

  const budgetBytes = tokensToByteCeiling(
    config.retrievalMaxTokens ?? DEFAULT_RETRIEVAL_MAX_TOKENS
  );
  const restoredSection = await restoreSessionSection(request, checkpoint, budgetBytes, config);
  if (samePrompt && !restoredSection && !pendingPrefCheckpoint) return {};

  const preferenceBlock = preferencesOn
    ? resolveHookPreferenceBlock({
        host: HOST,
        sessionId: request.sessionId,
        config,
        compacted: newPrefCheckpoint,
      })
    : null;
  if (prefCheckpoint !== null) {
    remember(lastPreferenceCheckpoint, request.sessionId, prefCheckpoint);
  }

  const runPromptSearch = !samePrompt || Boolean(restoredSection);
  const remainingBytes = Math.max(
    0,
    budgetBytes - (restoredSection ? utf8ByteLength(restoredSection) + 1 : 0)
  );
  const { promptSection, openingSection, openingQuery } =
    runPromptSearch && remainingBytes > retrievalWrapperBytes()
      ? await promptParts(request, prompt, firstTurn, remainingBytes, config)
      : { promptSection: null, openingSection: null, openingQuery: null };

  const legacyLine = request.notices
    ? ""
    : setupLine(request.sessionId, () => !known && holdsSetupLine(loaded), config);
  const notice = request.notices ? antigravityHookNotices("pre-invocation", config) : {};
  const systemMessage = joinContextBlocks(
    preferenceBlock?.text,
    legacyLine,
    restoredSection,
    promptSection,
    openingSection
  );
  const userMarkdown =
    config.visibleRecall !== false
      ? buildUserMarkdown(prompt, restoredSection, promptSection, openingSection, openingQuery)
      : null;

  return {
    ...(systemMessage ? { systemMessage } : {}),
    ...(userMarkdown ? { userMarkdown } : {}),
    ...(notice.userNotice ? { userNotice: notice.userNotice } : {}),
    ...(notice.noticeKeys?.length ? { noticeKeys: notice.noticeKeys } : {}),
  };
}

/**
 * `POST /api/antigravity/retrieve`: handles `session-start`, `pre-invocation`, and
 * `subagent-start` retrieval requests.
 */
export async function handleAntigravityRetrieve(
  body: unknown,
  deps: AntigravityRetrieveDeps = {}
): Promise<AntigravityRetrieveResponse> {
  const request = parseRetrieveRequest(body);
  const runtime = getHookRuntime();
  runtime.refreshConfigIfChanged(request.cwd);
  const config = snapshotHookConfig(runtime.getConfig());
  if (request.event === "session-start") {
    maybeStartBackfill(deps, config);
    startCaptureRetryDrain(HOST);
    await recordHookSessionBaseline(HOST, request.sessionId, request.cwd, config);
    if (!request.notices) return {};
    const { userNotice, noticeKeys } = antigravityHookNotices("session-start", config);
    return {
      ...(userNotice ? { userNotice } : {}),
      ...(noticeKeys?.length ? { noticeKeys } : {}),
    };
  }
  if (request.event === "subagent-start") {
    return handleSubagentStart(request, config);
  }
  return handlePreInvocation(request, deps, config);
}
