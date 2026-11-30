import { basename, dirname, join } from "node:path";
import {
  ANTIGRAVITY_FULL_TRANSCRIPT,
  ANTIGRAVITY_SHORT_TRANSCRIPT,
} from "../../core/antigravity-conversation.js";
import { ANTIGRAVITY_APP_FOLDERS } from "../../utils/antigravity-paths.js";
import { HookRequestError, realPathOrResolved } from "./hook-request.js";

// The one rule for a transcript path a hook sends to the web app. The capture route
// and the retrieval route both use it, so neither reads a file outside Antigravity's data.

const TRANSCRIPT_FILES = [ANTIGRAVITY_FULL_TRANSCRIPT, ANTIGRAVITY_SHORT_TRANSCRIPT];
/** A conversation id is a UUID. Anything with a separator or dot never names a folder. */
const CONVERSATION_ID = /^[A-Za-z0-9_-]+$/;

/**
 * Antigravity writes `<app folder>/brain/<conversationId>/.system_generated/logs/` with
 * one of the two transcript files. Accept only that shape, with symlinks resolved, so
 * a route cannot read any other file. Returns the resolved path, which a route then reads.
 */
export function checkedTranscriptPath(
  transcriptPath: string,
  conversationId: string,
  geminiRoot: string
): string {
  const real = realPathOrResolved(transcriptPath);
  const root = realPathOrResolved(geminiRoot);
  const insideBrain =
    CONVERSATION_ID.test(conversationId) &&
    TRANSCRIPT_FILES.includes(basename(real)) &&
    ANTIGRAVITY_APP_FOLDERS.some(
      (app) =>
        dirname(real) === join(root, app, "brain", conversationId, ".system_generated", "logs")
    );
  if (!insideBrain) {
    throw new HookRequestError(
      "transcript_path must be an Antigravity transcript of the same conversation"
    );
  }
  return real;
}
