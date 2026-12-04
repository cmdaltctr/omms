import {
  captureSetupLine,
  createHookNoticeStore,
  type HookNoticeConfig,
  type HookNoticeFields,
} from "./hook-notice-store.js";

// The user lines a Claude Code `SessionStart` or `UserPromptSubmit` answer carries in
// `systemMessage` (design decisions 11 and 12). The hook shows them to the user; they never go
// into the model context. Callers pass the config.

/** The first-run record key of the capture setup line. Cleared when capture is ready. */
export const CAPTURE_SETUP_KEY = "claude-code-capture-setup";
/** The first-run record key of the Claude Code first-run notice. */
const FIRST_RUN_KEY = "claude-code";
/**
 * The key prefix of the pending profile line. It lives in memory only, so a restart drops it.
 * Each line carries its own number after the prefix, so the confirmation of an older line
 * cannot clear a newer one.
 */
export const PROFILE_NOTICE_KEY = "claude-code-profile-updated";

const store = createHookNoticeStore({
  firstRunKey: FIRST_RUN_KEY,
  captureSetupKey: CAPTURE_SETUP_KEY,
  profileKeyPrefix: PROFILE_NOTICE_KEY,
  logCode: "claude-notice-failed",
});

/** The user lines for the hook, and the record keys it confirms once it has shown them. */
export type ClaudeNoticeFields = HookNoticeFields;

export type ClaudeNoticeConfig = HookNoticeConfig;

export { captureSetupLine };

export const { setPendingProfileNotice, hookNotices, sessionStartNotices, confirmShownNotices } =
  store;
