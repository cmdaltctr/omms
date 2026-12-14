import { isStructuredSummaryPromptMessage } from "../../core/internal-prompt.js";
import { stripRetrievalSections } from "../../core/retrieval.js";
import { userPromptManager } from "../../services/user-prompt/user-prompt-manager.js";
import { isFullyPrivate, stripPrivateContent } from "../../services/privacy.js";

export { isStructuredSummaryPromptMessage };

/** True when a prompt is omms's own internal traffic and must not be recorded or searched. */
export function isInternalPrompt(userMessage: string): boolean {
  return isStructuredSummaryPromptMessage(userMessage);
}

/**
 * Record a real user prompt so idle auto-capture can pair it with the session's
 * response. The V2 `context` hook records each admitted prompt.
 * Returns false when the prompt is empty or internal and was not recorded.
 */
export async function recordUserPrompt(
  sessionID: string,
  messageID: string,
  directory: string,
  userMessage: string
): Promise<boolean> {
  if (!userMessage.trim() || isInternalPrompt(userMessage)) return false;
  const stripped = stripRetrievalSections(userMessage);
  // Profile learning quotes saved prompts as evidence, so <private> text must
  // never reach the store (the Claude Code hook strips it the same way).
  if (!stripped || isFullyPrivate(stripped)) return false;
  const prompt = stripPrivateContent(stripped).trim();
  if (!prompt) return false;
  await userPromptManager.savePrompt(sessionID, messageID, directory, prompt);
  return true;
}
