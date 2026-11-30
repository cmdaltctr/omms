import type { CaptureWorkUnit } from "../../core/capture.js";
import type { SkillTurnRecorder } from "../skill-learning/settings-for.js";
import {
  extractClaudeWindowsAfter,
  type ClaudeConversationWindow,
  type ClaudeTranscriptEntry,
} from "../../core/claude-conversation.js";
import { cleanWorkUnit, rawSkillUnit, recordWindowsAsSkillTurns } from "./hook-turn-units.js";

// Work units for the Claude Code Stop hook (`claude-hook-api.ts`): the cleaned
// unit memory capture reads, and the raw unit skill learning records.

const HOST = "claude-code";

/**
 * The windows after the cursor. The transcript file can lag the hook, so the
 * hook's final text is added as a last assistant reply when the transcript
 * does not already end with it. It carries no entry id, so `sourceEntryIds`
 * stay the reader's ids.
 */
export function claudeWindowsToCapture(
  entries: ClaudeTranscriptEntry[],
  cursor: string | null,
  finalText: string | undefined
): ClaudeConversationWindow[] {
  const tail = finalText?.trim();
  if (!tail) return extractClaudeWindowsAfter(entries, cursor);
  const hookReply: ClaudeTranscriptEntry = {
    type: "assistant",
    message: { role: "assistant", content: [{ type: "text", text: tail }] },
  };
  const windows = extractClaudeWindowsAfter([...entries, hookReply], cursor);
  const last = windows.at(-1);
  const replies = last?.textResponses ?? [];
  if (replies.length > 1 && replies[replies.length - 2]!.trim().endsWith(tail)) replies.pop();
  return windows;
}

/**
 * The project a session belongs to: the first prompt's directory, the same rule
 * the history import uses. Live capture must file a turn under the project the
 * import would choose, or the import cannot see that the turn is already saved.
 */
export function sessionDirectory(entries: ClaudeTranscriptEntry[], fallback: string): string {
  const first = entries.find((entry) => entry.type === "user" && entry.isSidechain !== true);
  return typeof first?.cwd === "string" && first.cwd ? first.cwd : fallback;
}

/** A cleaned work unit, or null for a prompt with nothing left to capture. */
export function workUnitOf(
  sessionId: string,
  window: ClaudeConversationWindow,
  directory: string
): CaptureWorkUnit | null {
  return cleanWorkUnit(HOST, sessionId, window, directory);
}

/** The unit skill learning records: OMMS's injected memories removed, nothing else. */
export function skillUnitOf(
  sessionId: string,
  window: ClaudeConversationWindow,
  directory: string
): CaptureWorkUnit {
  return rawSkillUnit(HOST, sessionId, window, directory);
}

/** Records windows that memory capture does not run for. Never moves the capture cursor. */
export function recordClaudeSkillTurns(
  windows: ClaudeConversationWindow[],
  sessionId: string,
  directory: string,
  recorder: SkillTurnRecorder | undefined
): Promise<void> {
  return recordWindowsAsSkillTurns(HOST, windows, sessionId, directory, recorder);
}
