import type { CaptureWorkUnit } from "../core/capture.js";
import { stripRetrievalSections } from "../core/retrieval.js";
import { handleFinishedTurn } from "../core/turn-outputs.js";
import { isFullyPrivate, stripPrivateContent } from "../services/privacy.js";
import type { SkillTurnRecorder } from "../services/skill-learning/settings-for.js";
import type { MemoryHost } from "../shared/hosts.js";
import type { ImportWindow } from "./importer.js";

// The work units every host's Stop hook builds from one conversation window: the
// cleaned unit memory capture reads, and the raw unit skill learning records.
// Each host passes its own id and its own window type.

/** A cleaned work unit, or null for a prompt with nothing left to capture. */
export function cleanWorkUnit(
  host: MemoryHost,
  sessionId: string,
  window: ImportWindow,
  directory: string
): CaptureWorkUnit | null {
  const prompt = stripRetrievalSections(window.userPrompt);
  if (!prompt || isFullyPrivate(prompt)) return null;
  return {
    host,
    hostSessionId: sessionId,
    sourceType: "live-capture",
    projectDirectory: directory,
    userPrompt: stripPrivateContent(prompt),
    promptId: window.userEntryId,
    textResponses: window.textResponses.map(stripPrivateContent),
    toolCalls: window.toolCalls.map((call) => ({
      name: call.name,
      input: stripPrivateContent(call.input),
      ...(call.memorise ? { memorise: call.memorise } : {}),
    })),
    sourceEntryIds: window.sourceEntryIds,
    ...(window.sourceTimestamp !== undefined ? { sourceTimestamp: window.sourceTimestamp } : {}),
  };
}

/**
 * The unit skill learning records: OMMS's injected memories removed, nothing
 * else. Private text and secrets are the skill output's job, by its setting,
 * and the tool calls keep their outcome, error and path.
 */
export function rawSkillUnit(
  host: MemoryHost,
  sessionId: string,
  window: ImportWindow,
  directory: string
): CaptureWorkUnit {
  return {
    host,
    hostSessionId: sessionId,
    sourceType: "live-capture",
    projectDirectory: directory,
    userPrompt: stripRetrievalSections(window.userPrompt),
    promptId: window.userEntryId,
    textResponses: window.textResponses,
    toolCalls: window.toolCalls,
    sourceEntryIds: window.sourceEntryIds,
    ...(window.sourceTimestamp !== undefined ? { sourceTimestamp: window.sourceTimestamp } : {}),
  };
}

/** Records windows that memory capture does not run for. Never moves the capture cursor. */
export async function recordWindowsAsSkillTurns(
  host: MemoryHost,
  windows: ImportWindow[],
  sessionId: string,
  directory: string,
  recorder: SkillTurnRecorder | undefined
): Promise<void> {
  if (!recorder) return;
  for (const window of windows) {
    await handleFinishedTurn(
      rawSkillUnit(host, sessionId, window, directory),
      { memories: false, skills: true },
      { recordSkillTurn: recorder }
    );
  }
}
