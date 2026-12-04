import { currentConfigProblems } from "../config-problems.js";
import type { NoticeFs } from "../first-run-notice.js";
import { createHookNoticeStore, type HookNoticeConfig } from "./hook-notice-store.js";

const FIRST_RUN_KEY = "antigravity";
const CAPTURE_SETUP_KEY = "antigravity-capture-setup";
const PROFILE_NOTICE_KEY = "antigravity-profile-updated";

const store = createHookNoticeStore({
  firstRunKey: FIRST_RUN_KEY,
  captureSetupKey: CAPTURE_SETUP_KEY,
  profileKeyPrefix: PROFILE_NOTICE_KEY,
  logCode: "antigravity-notice-failed",
});

/** User-only notices returned on `POST /api/antigravity/retrieve` when `notices: true`. */
export type AntigravityNoticeFields = { userNotice?: string; noticeKeys?: string[] };

export const {
  setPendingProfileNotice: setPendingAntigravityProfileNotice,
  confirmShownNotices: confirmAntigravityNoticesShown,
  resetNoticeState: resetAntigravityNoticeState,
} = store;

/**
 * In-session user notices for Antigravity hooks:
 * - `session-start`: first-run, capture-needs-setup, pending profile notice, and config problems.
 * - `pre-invocation`: pending profile notice only.
 * - `subagent-start`: none.
 */
export function antigravityHookNotices(
  event: string,
  config: HookNoticeConfig,
  fs?: NoticeFs
): AntigravityNoticeFields {
  if (event === "subagent-start") return {};
  const base = store.hookNotices(event, config, fs);
  const problems =
    event === "session-start" ? currentConfigProblems().map((problem) => problem.message) : [];
  const lines = [...(base.systemMessage ? [base.systemMessage] : []), ...problems];
  return {
    ...(lines.length > 0 ? { userNotice: lines.join("\n") } : {}),
    ...(base.noticeKeys?.length ? { noticeKeys: base.noticeKeys } : {}),
  };
}
