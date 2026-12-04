import { resolveClaudeCodeLiveModel } from "../ai/live-model-choice.js";
import { claudeCaptureState, type ClaudeCaptureConfig } from "../claude-capture-state.js";
import {
  claimNotice,
  clearNotice,
  firstRunNoticeLines,
  nodeNoticeFs,
  noticeClaimed,
  type FirstRunNoticeConfig,
  type NoticeFs,
} from "../first-run-notice.js";
import { webServerUrl } from "../web-api-auth.js";
import { missingSettingsText } from "../../shared/setting-words.js";

// Shared per-host store for in-session user notices (first-run, capture setup, and
// profile updates). Notices are only marked shown when the hook confirms stdout write.
// Callers pass config and host-specific keys; this module names no host IDs.

export interface HookNoticeStoreOptions {
  firstRunKey: string;
  captureSetupKey: string;
  profileKeyPrefix: string;
  logCode: string;
}

/** The user lines for the hook, and the record keys it confirms once it has shown them. */
export type HookNoticeFields = { systemMessage?: string; noticeKeys?: string[] };

export type HookNoticeConfig = ClaudeCaptureConfig &
  FirstRunNoticeConfig & {
    storagePath: string;
    skillStoragePath?: string;
    webServerHost: string;
    webServerPort: number;
  };

/** One line: capture is off, what is missing in plain words, and the Settings link. */
export function captureSetupLine(config: HookNoticeConfig): string {
  const missing = missingSettingsText(resolveClaudeCodeLiveModel(config).issues);
  const host = config.webServerHost === "0.0.0.0" ? "127.0.0.1" : config.webServerHost;
  const link = `${webServerUrl(host, config.webServerPort)}/settings#settings-section-external-api`;
  return `OMMS memory capture is off until you set the external API (missing: ${missing}). Set it on the Settings page: ${link}`;
}

export function createHookNoticeStore(options: HookNoticeStoreOptions) {
  let pendingProfileLine: string | null = null;
  let profileLineNumber = 0;

  const profileNoticeKey = (): string => `${options.profileKeyPrefix}#${profileLineNumber}`;

  function setPendingProfileNotice(notice: { title: string; message: string }): void {
    pendingProfileLine = `OMMS: ${notice.title}. ${notice.message}`;
    profileLineNumber++;
  }

  function pendingLines(config: HookNoticeConfig, fs: NoticeFs): HookNoticeFields {
    const folder = config.skillStoragePath ?? config.storagePath;
    const lines: string[] = [];
    const keys: string[] = [];
    const firstRun = firstRunNoticeLines(config, { loginItem: false });
    if (firstRun.length > 0 && !noticeClaimed(options.firstRunKey, folder, fs)) {
      lines.push(...firstRun);
      keys.push(options.firstRunKey);
    }
    const state = claudeCaptureState(config);
    // A ready capture forgets the line, so a later loss of the setup shows it once again.
    if (state === "ready") clearNotice(options.captureSetupKey, folder, fs);
    else if (state === "needs-setup" && !noticeClaimed(options.captureSetupKey, folder, fs)) {
      lines.push(captureSetupLine(config));
      keys.push(options.captureSetupKey);
    }
    return lines.length > 0 ? { systemMessage: lines.join("\n"), noticeKeys: keys } : {};
  }

  function sessionStartNotices(
    config: HookNoticeConfig,
    fs: NoticeFs = nodeNoticeFs
  ): HookNoticeFields {
    try {
      return pendingLines(config, fs);
    } catch {
      fs.log?.(options.logCode);
      return {};
    }
  }

  function hookNotices(
    event: string,
    config: HookNoticeConfig,
    fs: NoticeFs = nodeNoticeFs
  ): HookNoticeFields {
    if (event === "subagent-start") return {};
    const start = event === "session-start" ? sessionStartNotices(config, fs) : {};
    if (pendingProfileLine === null) return start;
    return {
      systemMessage: [start.systemMessage, pendingProfileLine].filter(Boolean).join("\n"),
      noticeKeys: [...(start.noticeKeys ?? []), profileNoticeKey()],
    };
  }

  function confirmShownNotices(
    body: unknown,
    config: Pick<HookNoticeConfig, "storagePath" | "skillStoragePath">,
    fs: NoticeFs = nodeNoticeFs
  ): { ok: true } {
    const keys = (body as { keys?: unknown } | null)?.keys;
    const folder = config.skillStoragePath ?? config.storagePath;
    for (const key of [options.firstRunKey, options.captureSetupKey]) {
      if (Array.isArray(keys) && keys.includes(key)) claimNotice(key, folder, fs);
    }
    if (Array.isArray(keys) && keys.includes(profileNoticeKey())) pendingProfileLine = null;
    return { ok: true };
  }

  function resetNoticeState(): void {
    pendingProfileLine = null;
    profileLineNumber = 0;
  }

  return {
    setPendingProfileNotice,
    hookNotices,
    sessionStartNotices,
    confirmShownNotices,
    resetNoticeState,
  };
}
