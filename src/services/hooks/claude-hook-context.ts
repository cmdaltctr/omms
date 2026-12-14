import { readFile, stat } from "node:fs/promises";
import type { ContextBudgetOptions } from "../../core/context-budget.js";
import { buildFirstPromptSections, openingQueryFor } from "../../core/opening-context.js";
import {
  RETRIEVAL_SECTION_TAG,
  buildRetrievalSection,
  retrievalWrapperBytes,
  wrapRetrievalSection,
} from "../../core/retrieval.js";
import { currentConfigProblems } from "../config-problems.js";
import { isFullyPrivate, stripPrivateContent } from "../privacy.js";
import { utf8ByteLength } from "../../utils/context-limit.js";
import {
  parseClaudeTranscript,
  type ClaudeTranscriptEntry,
} from "../../core/claude-conversation.js";
import { readFileTail } from "../../utils/jsonl-head.js";
import { log } from "../logger.js";
import { errorCode } from "./hook-request.js";
import { getHookRuntime, type HookConfig as ConfigType } from "./hook-runtime.js";
import { joinContextBlocks, readHookSubagentPreferenceBlock } from "./hook-user-preferences.js";

// What the Claude Code hooks add beyond a plain retrieval section (change
// align-recall-host-parity): the rows-off marker, the opening section for the
// first prompt of a session, and the task memories for a subagent. The hook
// reaches the recall rows only through the injected text, so the markers are
// HTML comments on the line after a section's opening tag. They hold no memory
// text. Logs here carry sizes and codes, never text.

/** Tells the recall rows to draw nothing for this section. 21 bytes, newline included. */
export const ROWS_OFF_MARKER = "<!--omms:rows-off-->\n";

/** Between the prompt's section and the opening section. */
const SECTION_SEPARATOR = "\n";
const OPENING_QUERY_MAX = 300;
/** Sessions this process remembers, so the transcript check runs once per session. */
const SEEN_SESSIONS_MAX = 500;
/** A transcript this large already holds earlier prompts, or is too big to scan. */
const FIRST_PROMPT_SCAN_MAX_BYTES = 1024 * 1024;
const SUBAGENT_TAIL_BYTES = 1024 * 1024;

/**
 * Add the user lines of a SessionStart reply as `systemMessage`, one line per config
 * problem, only when the hook asked with `notices: true`. The hook shows them to the user,
 * never to the model. A compaction is the same session, so it repeats nothing.
 * The lines follow any user lines the reply already carries, joined with a newline.
 */
export function withNotices<R extends { systemMessage?: string }>(
  body: unknown,
  reply: R
): R & { systemMessage?: string } {
  const input = body as Record<string, unknown>;
  if (input.event !== "session-start" || input.notices !== true) return reply;
  if (input.source === "compact") return reply;
  const lines = currentConfigProblems().map((problem) => problem.message);
  if (lines.length === 0) return reply;
  const systemMessage = [...(reply.systemMessage ? [reply.systemMessage] : []), ...lines];
  return { ...reply, systemMessage: systemMessage.join("\n") };
}

/** The byte budget of one request and whether recall rows are off for it. */
export interface SectionLimits {
  budgetBytes: number;
  rowsOff: boolean;
}

/** Read `visibleRecall` once per request, after the config refresh. */
export function sectionLimits(
  budgetBytes: number,
  config: Pick<ConfigType, "visibleRecall"> = getHookRuntime().getConfig()
): SectionLimits {
  return { budgetBytes, rowsOff: config.visibleRecall === false };
}

/** The budget for one packed section: the retrieval tag, and the rows-off marker when set, are reserved. */
export function sectionBudget(limits: SectionLimits): ContextBudgetOptions {
  const marker = limits.rowsOff ? utf8ByteLength(ROWS_OFF_MARKER) : 0;
  return { maxBytes: limits.budgetBytes, wrapperBytes: retrievalWrapperBytes() + marker };
}

/** Put a marker line right after the opening tag of a wrapped section. */
export function insertMarker(wrapped: string, marker: string): string {
  const head = `<${RETRIEVAL_SECTION_TAG}>\n`;
  return wrapped.startsWith(head) ? head + marker + wrapped.slice(head.length) : wrapped;
}

/** Wrap a packed section, with the rows-off marker when rows are off. */
export function wrapSection(section: string, limits: SectionLimits): string {
  const wrapped = wrapRetrievalSection(section);
  return limits.rowsOff ? insertMarker(wrapped, ROWS_OFF_MARKER) : wrapped;
}

/**
 * The opening marker. The query goes on one line, with `"`, `<` and `>`
 * removed, `--` folded to `-` and 300 characters at most, so it cannot end the
 * comment early.
 */
export function openingMarker(query: string): string {
  const line = query
    .replace(/["<>]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, OPENING_QUERY_MAX)
    // Do not leave half of a surrogate pair at the cut.
    .replace(/[\uD800-\uDBFF]$/, "");
  return `<!--omms:opening query="${line}"-->\n`;
}

// --- First prompt of a session ---

const seenSessions = new Set<string>();

/** Remember a session, so a later prompt in this process is never first. Oldest ids drop out. */
export function markSessionSeen(sessionId: string): void {
  seenSessions.delete(sessionId);
  seenSessions.add(sessionId);
  if (seenSessions.size > SEEN_SESSIONS_MAX) {
    seenSessions.delete(seenSessions.values().next().value as string);
  }
}

// User entries that Claude Code writes itself (command output, shell mode,
// background task notices) are not prompts.
const NOT_PROMPT_PREFIXES = [
  "<local-command-",
  "<command-name>",
  "<command-message>",
  "<bash-",
  "<task-notification>",
];

function contentBlocks(entry: ClaudeTranscriptEntry) {
  const content = entry.message?.content;
  return Array.isArray(content)
    ? content.filter((block) => block && typeof block === "object")
    : [];
}

/** The text of a prompt the user typed, or null for any other transcript entry. */
function userPromptText(entry: ClaudeTranscriptEntry): string | null {
  if (entry.type !== "user" || entry.isMeta === true || entry.isSidechain === true) return null;
  const content = entry.message?.content;
  let text: string;
  if (typeof content === "string") text = content;
  else {
    const blocks = contentBlocks(entry);
    if (blocks.some((block) => block.type === "tool_result")) return null;
    text = blocks.map((block) => (block.type === "text" ? (block.text ?? "") : "")).join("\n");
  }
  text = text.trim();
  return text && !NOT_PROMPT_PREFIXES.some((prefix) => text.startsWith(prefix)) ? text : null;
}

/**
 * True when the transcript holds no user prompt before `prompt`. The host may
 * or may not have written the current prompt yet, so a last prompt with the same
 * text is not counted. A missing file is a session with no history. Any other
 * problem counts as not first, so the opening section is skipped.
 */
async function hasNoEarlierPrompt(transcriptPath: string, prompt: string): Promise<boolean> {
  let text: string;
  try {
    if ((await stat(transcriptPath)).size > FIRST_PROMPT_SCAN_MAX_BYTES) return false;
    text = await readFile(transcriptPath, "utf8");
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === "ENOENT";
  }
  const earlier = parseClaudeTranscript(text)
    .entries.map(userPromptText)
    .filter((entry): entry is string => entry !== null);
  if (earlier.at(-1) === prompt.trim()) earlier.pop();
  return earlier.length === 0;
}

/**
 * The first prompt of a session, as far as this process can tell: the session
 * is new to this process and its transcript holds no earlier prompt. Marks the
 * session seen. A missing or invalid transcript path counts as not first.
 */
async function isFirstPrompt(
  sessionId: string,
  transcriptPath: string | undefined,
  prompt: string
): Promise<boolean> {
  if (seenSessions.has(sessionId)) return false;
  const first = transcriptPath ? await hasNoEarlierPrompt(transcriptPath, prompt) : false;
  markSessionSeen(sessionId);
  return first;
}

export interface PromptContextInput {
  prompt: string;
  cwd: string;
  sessionId: string;
  /** The checked transcript path, or undefined when the request had none or it failed the check. */
  transcriptPath: string | undefined;
  /** Another host's answer to "is this the conversation's first prompt?". Default: the Claude Code rule. */
  isFirstPrompt?: () => Promise<boolean>;
}

export interface PromptContextParts {
  promptSection: string | null;
  openingSection: string | null;
  openingQuery: string | null;
}

/**
 * The added context parts for a prompt: its retrieval section, and on the first
 * prompt of a session, with `openingContext` on, the opening section and query.
 */
export async function promptContextParts(
  input: PromptContextInput,
  limits: SectionLimits,
  config: ConfigType = getHookRuntime().getConfig()
): Promise<PromptContextParts> {
  const prompt = stripPrivateContent(input.prompt).trim();
  if (!config.chatMessage.enabled || !prompt || isFullyPrivate(input.prompt)) {
    return { promptSection: null, openingSection: null, openingQuery: null };
  }
  const budget = sectionBudget(limits);

  const openingQuery = openingQueryFor(config);
  const first =
    openingQuery !== null &&
    (await (
      input.isFirstPrompt ??
      (() => isFirstPrompt(input.sessionId, input.transcriptPath, input.prompt))
    )());
  if (!first) {
    const section = await buildRetrievalSection(
      prompt,
      input.cwd,
      input.sessionId,
      config.chatMessage.excludeCurrentSession,
      budget,
      config
    );
    return {
      promptSection: section ? wrapSection(section, limits) : null,
      openingSection: null,
      openingQuery: null,
    };
  }

  const marker = limits.rowsOff ? ROWS_OFF_MARKER : openingMarker(openingQuery);
  const { promptSection, openingSection } = await buildFirstPromptSections({
    prompt,
    openingQuery,
    directory: input.cwd,
    sessionId: input.sessionId,
    excludeCurrentSession: config.chatMessage.excludeCurrentSession,
    budget,
    config,
    // The rows-off marker is already in `wrapperBytes`; the opening marker and the
    // line between the two sections are extra.
    openingReserveBytes: (limits.rowsOff ? 0 : utf8ByteLength(marker)) + SECTION_SEPARATOR.length,
  });
  const wrappedOpening = openingSection ? insertMarker(openingSection, marker) : null;
  return {
    promptSection: promptSection
      ? limits.rowsOff
        ? insertMarker(promptSection, ROWS_OFF_MARKER)
        : promptSection
      : null,
    openingSection: wrappedOpening,
    openingQuery: wrappedOpening ? openingQuery : null,
  };
}

/**
 * The added context for a prompt: its retrieval section, and on the first
 * prompt of a session, with `openingContext` on, the opening section after it.
 * Empty string when there is nothing to add.
 */
export async function promptContext(
  input: PromptContextInput,
  limits: SectionLimits,
  config: ConfigType = getHookRuntime().getConfig()
): Promise<string> {
  const { promptSection, openingSection } = await promptContextParts(input, limits, config);
  return [promptSection, openingSection].filter(Boolean).join(SECTION_SEPARATOR);
}

// --- Subagents ---

/**
 * A background subagent's call gets this receipt as its tool result at launch, before the agent
 * runs. It is not an answer: the call is still the one whose agent is starting.
 */
const LAUNCH_RECEIPT_PREFIX = "Async agent launched";

function isLaunchReceipt(content: unknown): boolean {
  const text = Array.isArray(content)
    ? content.map((part) => (part as { text?: unknown })?.text ?? "").join("")
    : content;
  return typeof text === "string" && text.startsWith(LAUNCH_RECEIPT_PREFIX);
}

/** Calls that already fed a subagent, per parent session. Bounded, in memory only. */
const claimedCalls = new Map<string, Set<string>>();
const CLAIMED_SESSIONS_MAX = 500;
const CLAIMED_CALLS_MAX = 200;

function claimCall(sessionId: string, callId: string): void {
  const used = claimedCalls.get(sessionId) ?? new Set<string>();
  claimedCalls.delete(sessionId);
  used.add(callId);
  if (used.size > CLAIMED_CALLS_MAX) used.delete(used.values().next().value as string);
  claimedCalls.set(sessionId, used);
  if (claimedCalls.size > CLAIMED_SESSIONS_MAX) {
    claimedCalls.delete(claimedCalls.keys().next().value as string);
  }
}

/**
 * The task prompt of the oldest `Agent` or `Task` call of `agentType` that has no result yet and
 * has not fed a subagent already.
 * A background launch receipt does not count as a result.
 */
async function subagentTaskPrompt(
  transcriptPath: string,
  agentType: string,
  sessionId: string
): Promise<string | null> {
  const { text } = await readFileTail(transcriptPath, SUBAGENT_TAIL_BYTES);
  const answered = new Set<string>();
  const calls: { id: string; type: string; prompt: string }[] = [];
  for (const entry of parseClaudeTranscript(text).entries) {
    if (entry.isSidechain === true) continue;
    for (const block of contentBlocks(entry)) {
      if (block.type === "tool_result" && block.tool_use_id && !isLaunchReceipt(block.content)) {
        answered.add(block.tool_use_id);
      }
      if (block.type !== "tool_use" || !block.id) continue;
      if (block.name !== "Agent" && block.name !== "Task") continue;
      const input = (block.input ?? {}) as { prompt?: unknown; subagent_type?: unknown };
      if (typeof input.prompt !== "string") continue;
      const type = typeof input.subagent_type === "string" && input.subagent_type;
      calls.push({ id: block.id, type: type || "general-purpose", prompt: input.prompt });
    }
  }
  // Oldest first: parallel subagents start in the order of their calls. A call that already
  // fed a subagent is not used again, so a background call (open until its agent ends) or a
  // second start with no new call gets nothing.
  const used = claimedCalls.get(sessionId);
  const call = calls.find(
    (candidate) =>
      candidate.type === agentType && !answered.has(candidate.id) && !used?.has(candidate.id)
  );
  if (!call) return null;
  claimCall(sessionId, call.id);
  return call.prompt;
}

export interface SubagentContextInput {
  cwd: string;
  sessionId: string;
  transcriptPath: string | undefined;
  agentType: string | undefined;
}

/**
 * The added context for a starting subagent: `<user-preferences>` first when on,
 * then the retrieval section for its task prompt read from the parent transcript.
 * Every subagent memory section carries the rows-off marker.
 */
export async function subagentContext(
  input: SubagentContextInput,
  budgetBytes: number,
  config: ConfigType = getHookRuntime().getConfig()
): Promise<string> {
  if (!config.subagentMemory) return "";
  if (!input.transcriptPath || !input.agentType) return "";
  const task = await subagentTaskPrompt(
    input.transcriptPath,
    input.agentType,
    input.sessionId
  ).catch(() => null);
  if (!task) return "";

  const preferences = readHookSubagentPreferenceBlock(config);
  let memorySection = "";
  if (config.chatMessage.enabled) {
    const prompt = stripPrivateContent(task).trim();
    if (prompt && !isFullyPrivate(task)) {
      const limits = { budgetBytes, rowsOff: true };
      try {
        const section = await buildRetrievalSection(
          prompt,
          input.cwd,
          input.sessionId,
          config.chatMessage.excludeCurrentSession,
          sectionBudget(limits),
          config
        );
        if (section) memorySection = wrapSection(section, limits);
      } catch (error) {
        log(
          "Claude Code retrieval failed",
          { event: "subagent-start", sessionID: input.sessionId, code: errorCode(error) },
          "error"
        );
      }
    }
  }
  return joinContextBlocks(preferences?.text, memorySection);
}
