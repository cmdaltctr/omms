import { existsSync, lstatSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { CaptureToolCall, ImportWindow } from "./host.js";
import { memoriseCallState, memoriseResultState } from "./memorise-turn.js";
import { boundToolInput, readToolPath } from "./tool-input.js";

/**
 * Parsing of Google Antigravity transcripts
 * (`<app data folder>/brain/<conversationId>/.system_generated/logs/`).
 * The format is internal to Antigravity. This view was written against
 * agy 1.5.19 and is pinned by the fixtures in `tests/fixtures/antigravity/`.
 *
 * Live capture and the history import both build their work units here.
 * The functions only read files; they never write to an Antigravity folder.
 */

export const ANTIGRAVITY_FULL_TRANSCRIPT = "transcript_full.jsonl";
export const ANTIGRAVITY_SHORT_TRANSCRIPT = "transcript.jsonl";
export const RESTORED_SESSION_HEADING = "## Restored Session Memory";

export interface AntigravityToolCallStep {
  name?: unknown;
  args?: unknown;
}

export interface AntigravityStep {
  step_index: number;
  type: string;
  source?: string;
  status?: string;
  created_at?: string;
  content?: unknown;
  thinking?: unknown;
  tool_calls?: unknown;
  error?: unknown;
}

/**
 * Step types seen in real transcripts. A line with any other type is skipped
 * and counted, so a new Antigravity version shows up in the import report.
 */
const KNOWN_STEP_TYPES = new Set([
  "USER_INPUT",
  "PLANNER_RESPONSE",
  "GENERIC",
  "SYSTEM_MESSAGE",
  "ERROR_MESSAGE",
  "CHECKPOINT",
]);

export type AntigravityLineResult =
  | { status: "step"; step: AntigravityStep }
  | { status: "unknown-type" }
  | { status: "unreadable" }
  | { status: "blank" };

export interface ParsedAntigravityTranscript {
  steps: AntigravityStep[];
  unreadableLines: number;
  unknownTypes: number;
}

export interface AntigravityConversationWindow extends ImportWindow {
  /** `step_index` of the `USER_INPUT` step that starts the turn. */
  stepIndex: number;
}

/**
 * `transcript.jsonl` stores each tool argument as a JSON-encoded string
 * (`"\"ls -la\""`). Decode each one; keep the raw string when it does not parse.
 */
function decodeArgs(args: unknown): unknown {
  if (!args || typeof args !== "object" || Array.isArray(args)) return args;
  return Object.fromEntries(
    Object.entries(args as Record<string, unknown>).map(([key, value]) => {
      if (typeof value !== "string") return [key, value];
      try {
        return [key, JSON.parse(value) as unknown];
      } catch {
        return [key, value];
      }
    })
  );
}

function decodeToolCalls(step: AntigravityStep): AntigravityStep {
  if (!Array.isArray(step.tool_calls)) return step;
  return {
    ...step,
    tool_calls: step.tool_calls.map((call: unknown) =>
      call && typeof call === "object"
        ? { ...call, args: decodeArgs((call as AntigravityToolCallStep).args) }
        : call
    ),
  };
}

/** Parse one line. A JSON value without a string `type` and a numeric `step_index` is unreadable. */
export function parseAntigravityTranscriptLine(line: string): AntigravityLineResult {
  if (!line.trim()) return { status: "blank" };
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return { status: "unreadable" };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { status: "unreadable" };
  const { type, step_index: stepIndex } = value as { type?: unknown; step_index?: unknown };
  if (typeof type !== "string" || typeof stepIndex !== "number") return { status: "unreadable" };
  if (!KNOWN_STEP_TYPES.has(type)) return { status: "unknown-type" };
  return { status: "step", step: value as AntigravityStep };
}

/** Parse a whole transcript, counting the lines that were skipped. */
export function parseAntigravityTranscript(
  text: string,
  options: { encodedArgs?: boolean } = {}
): ParsedAntigravityTranscript {
  const result: ParsedAntigravityTranscript = { steps: [], unreadableLines: 0, unknownTypes: 0 };
  for (const line of text.split("\n")) {
    const parsed = parseAntigravityTranscriptLine(line);
    if (parsed.status === "step") {
      result.steps.push(options.encodedArgs ? decodeToolCalls(parsed.step) : parsed.step);
    } else if (parsed.status === "unreadable") result.unreadableLines++;
    else if (parsed.status === "unknown-type") result.unknownTypes++;
  }
  return result;
}

/** The transcript in a logs folder: the full file, else the short one, else null (never symlinks). */
export function antigravityTranscriptFile(logsDir: string): string | null {
  for (const name of [ANTIGRAVITY_FULL_TRANSCRIPT, ANTIGRAVITY_SHORT_TRANSCRIPT]) {
    const file = join(logsDir, name);
    if (!existsSync(file)) continue;
    try {
      const stat = lstatSync(file);
      if (!stat.isSymbolicLink() && stat.isFile()) return file;
    } catch {
      continue;
    }
  }
  return null;
}

/** Read one transcript file. The short file has its tool inputs decoded. Throws when unreadable. */
export function readAntigravityTranscript(file: string): ParsedAntigravityTranscript {
  return parseAntigravityTranscript(readFileSync(file, "utf8"), {
    encodedArgs: basename(file) === ANTIGRAVITY_SHORT_TRANSCRIPT,
  });
}

const USER_OPEN = "<USER_REQUEST>";
const USER_CLOSE = "</USER_REQUEST>";

/**
 * Only the text inside the outermost `<USER_REQUEST>...</USER_REQUEST>` block;
 * without the wrapper, the text minus the metadata block.
 */
function userText(content: unknown): string {
  if (typeof content !== "string") return "";
  const openIdx = content.indexOf(USER_OPEN);
  if (openIdx >= 0) {
    const closeIdx = content.lastIndexOf(USER_CLOSE);
    if (closeIdx > openIdx + USER_OPEN.length - 1) {
      return content.slice(openIdx + USER_OPEN.length, closeIdx).trim();
    }
  }
  return content.replace(/<ADDITIONAL_METADATA>[\s\S]*?(<\/ADDITIONAL_METADATA>|$)/g, "").trim();
}

function formatToolInput(args: unknown): string {
  if (args === undefined || args === null) return "";
  if (typeof args !== "object" || Array.isArray(args)) return JSON.stringify(args);
  return Object.entries(args as Record<string, unknown>)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join(", ");
}

function toolCallsOf(step: AntigravityStep): CaptureToolCall[] {
  if (!Array.isArray(step.tool_calls)) return [];
  return step.tool_calls
    .filter((call): call is AntigravityToolCallStep => Boolean(call) && typeof call === "object")
    .map((call) => {
      const name = typeof call.name === "string" ? call.name : "unknown";
      const path = readToolPath(name, call.args);
      // Tool output is a separate GENERIC step that names no call, so the outcome stays unknown.
      const captured: CaptureToolCall = {
        name,
        input: boundToolInput(formatToolInput(call.args)),
        outcome: "unknown",
        ...(path === undefined ? {} : { path }),
      };
      const memorise = memoriseCallState(name, call.args);
      if (memorise) captured.memorise = memorise;
      return captured;
    });
}

interface OpenWindow {
  window: AntigravityConversationWindow;
  /** Calls still waiting for their output step, oldest first. */
  pending: CaptureToolCall[];
}

function startWindow(step: AntigravityStep, conversationId: string): OpenWindow | null {
  const prompt = userText(step.content);
  if (!prompt) return null;
  const timestamp = Date.parse(step.created_at ?? "");
  const id = `${conversationId}:${step.step_index}`;
  return {
    pending: [],
    window: {
      userEntryId: id,
      userPrompt: prompt,
      textResponses: [],
      toolCalls: [],
      sourceEntryIds: [id],
      stepIndex: step.step_index,
      ...(Number.isNaN(timestamp) ? {} : { userTimestamp: timestamp, sourceTimestamp: timestamp }),
    },
  };
}

function addPlannerWork(open: OpenWindow, step: AntigravityStep, conversationId: string): void {
  const { window } = open;
  window.sourceEntryIds!.push(`${conversationId}:${step.step_index}`);
  const text = typeof step.content === "string" ? step.content.trim() : "";
  if (text) window.textResponses.push(text);
  const calls = toolCallsOf(step);
  window.toolCalls.push(...calls);
  open.pending.push(...calls);
}

/**
 * A `GENERIC` step is the output of the oldest call still waiting. Only a
 * memorise call reads it, to learn whether the snapshot was saved; the output
 * itself is never kept.
 */
function settleOutput(open: OpenWindow, step: AntigravityStep): void {
  const call = open.pending.shift();
  if (!call?.memorise) return;
  const content = typeof step.content === "string" ? step.content : "";
  const exit = /Command exited with code (-?\d+)/.exec(content);
  const marker = content.indexOf("Command output:");
  const output = marker >= 0 ? content.slice(marker + "Command output:".length) : content;
  call.memorise = memoriseResultState(exit !== null && exit[1] !== "0", output);
}

/**
 * All capture windows in a transcript, oldest first: one per `USER_INPUT`
 * step that led to reply text or tool work. Only `PLANNER_RESPONSE` steps add
 * to a turn, and only their `content` and `tool_calls`; `thinking`, tool
 * output (`GENERIC`), system and error messages and checkpoints are left out.
 * Entry ids are `<conversationId>:<step_index>`.
 */
export function extractAntigravityWindows(
  steps: AntigravityStep[],
  conversationId: string
): AntigravityConversationWindow[] {
  const result: AntigravityConversationWindow[] = [];
  let open: OpenWindow | null = null;
  const flush = () => {
    if (open && (open.window.textResponses.length > 0 || open.window.toolCalls.length > 0)) {
      result.push(open.window);
    }
    open = null;
  };
  for (const step of steps) {
    if (step.type === "USER_INPUT") {
      flush();
      open = startWindow(step, conversationId);
    } else if (open && step.type === "PLANNER_RESPONSE") {
      addPlannerWork(open, step, conversationId);
    } else if (open && step.type === "GENERIC") {
      settleOutput(open, step);
    }
  }
  flush();
  return result;
}

/**
 * Windows for live capture: every window whose user step comes after
 * `afterStepIndex`. Without a step index only the last window is returned, so
 * a lost cursor never captures a whole conversation again.
 */
export function extractAntigravityWindowsAfter(
  steps: AntigravityStep[],
  conversationId: string,
  afterStepIndex: number | null
): AntigravityConversationWindow[] {
  const windows = extractAntigravityWindows(steps, conversationId);
  if (afterStepIndex === null) return windows.slice(-1);
  return windows.filter((window) => window.stepIndex > afterStepIndex);
}

/** Read one transcript file and return its windows after a step index, with the skip counts. */
export function readAntigravityUnitsAfter(
  file: string,
  conversationId: string,
  afterStepIndex: number | null
): { windows: AntigravityConversationWindow[]; unreadableLines: number; unknownTypes: number } {
  const parsed = readAntigravityTranscript(file);
  return {
    windows: extractAntigravityWindowsAfter(parsed.steps, conversationId, afterStepIndex),
    unreadableLines: parsed.unreadableLines,
    unknownTypes: parsed.unknownTypes,
  };
}

/**
 * Highest `CHECKPOINT` `step_index` in `steps` that is newer than any `SYSTEM_MESSAGE` step
 * containing `RESTORED_SESSION_HEADING`, or `null` when none needs restoring.
 */
export function latestUnrestoredCheckpoint(steps: readonly AntigravityStep[]): number | null {
  let maxCheckpoint: number | null = null;
  let maxRestored: number | null = null;
  for (const step of steps) {
    if (step.type === "CHECKPOINT") {
      if (maxCheckpoint === null || step.step_index > maxCheckpoint) {
        maxCheckpoint = step.step_index;
      }
    } else if (
      step.type === "SYSTEM_MESSAGE" &&
      typeof step.content === "string" &&
      step.content.includes(RESTORED_SESSION_HEADING)
    ) {
      if (maxRestored === null || step.step_index > maxRestored) {
        maxRestored = step.step_index;
      }
    }
  }
  if (maxCheckpoint === null || (maxRestored !== null && maxRestored >= maxCheckpoint)) {
    return null;
  }
  return maxCheckpoint;
}
