import { fetchAPI, type ApiResult } from "./api";
import { arabicCount } from "./i18n/arabic-count";
import { getLanguage } from "./i18n";
import type { Lang, TranslationKey } from "./i18n/translations";

export type UserPreferencesApiResult<T = unknown> = ApiResult<T> & { code?: string };
export interface PreferenceFailure {
  code?: string;
  error?: string;
}

export type PreferenceState = "confirmed" | "candidate" | "retired";
export type ManualPreferenceAction = "add" | "edit" | "confirm" | "retire" | "restore";
export type EvidenceKind = "support" | "contradict" | "confirm" | "manual";

export interface UserPreferenceEvidence {
  at: string;
  itemId: string;
  kind: EvidenceKind;
  sessionId: string;
  projectPath: string;
  changedFiles: string[];
  text: string;
  action?: ManualPreferenceAction;
  previousState?: "confirmed" | "candidate";
}

export interface UserPreferenceItem {
  id: string;
  text: string;
  state: PreferenceState;
  support: number;
  restoreState?: "confirmed" | "candidate";
  evidence: UserPreferenceEvidence[];
}

export interface UserPreferencesSettingsSummary {
  userPreferences: boolean;
  userPreferencesConfirmSessions: number;
  userPreferencesTokenBudget: number;
  userPreferencesGuard: "full" | "strip";
}

export interface UserPreferencesPayload {
  path: string;
  spaceId: string;
  exists: boolean;
  settings: UserPreferencesSettingsSummary;
  items: UserPreferenceItem[];
}

export const MAX_PREFERENCE_TEXT_LENGTH = 200;

export const STATE_HUE_KEY: Record<PreferenceState, string> = {
  confirmed: "Confirmed",
  candidate: "Candidate",
  retired: "Retired",
};

export const STATE_LABEL_KEY: Record<PreferenceState, TranslationKey> = {
  confirmed: "up-state-confirmed",
  candidate: "up-state-candidate",
  retired: "up-state-retired",
};

export const KIND_LABEL_KEY: Record<EvidenceKind, TranslationKey> = {
  support: "up-evidence-kind-support",
  confirm: "up-evidence-kind-confirm",
  contradict: "up-evidence-kind-contradict",
  manual: "up-evidence-kind-manual",
};

export const ACTION_LABEL_KEY: Record<ManualPreferenceAction, TranslationKey> = {
  add: "up-action-add",
  edit: "up-action-edit",
  confirm: "up-action-confirm",
  retire: "up-action-retire",
  restore: "up-action-restore",
};

export const PREFERENCE_SECTIONS = [
  ["preferences-confirmed", "confirmed", "up-section-confirmed", "up-empty-confirmed"],
  ["preferences-candidates", "candidate", "up-section-candidates", "up-empty-candidates"],
  ["preferences-retired", "retired", "up-section-retired", "up-empty-retired"],
] as const;

export const PREFERENCE_DIALOG_TITLES: Record<
  "evidence" | "delete" | "add" | "edit",
  TranslationKey
> = {
  evidence: "up-evidence-title",
  delete: "up-dialog-delete-title",
  add: "up-dialog-add-title",
  edit: "up-dialog-edit-title",
};

export function formatEvidenceAction(
  action: ManualPreferenceAction,
  t: (key: TranslationKey) => string
): string {
  return action in ACTION_LABEL_KEY ? t(ACTION_LABEL_KEY[action]) : action;
}

export function formatPreferenceSupport(
  count: number,
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
  language: Lang = getLanguage()
): string {
  const safeCount = Math.max(0, Math.trunc(count));
  if (safeCount === 0) return t("up-support-zero");
  if (language === "ar") {
    const arabic = arabicCount("Support: {count} sessions", safeCount);
    if (arabic !== undefined) return arabic;
  }
  if (safeCount === 1) return t("up-support-one");
  if (safeCount === 2) return t("up-support-two");
  return t("up-support-many", { count: safeCount });
}

/**
 * Validate new or edited preference text before sending: 1 to 200 characters on
 * one line, without line breaks, control characters, U+2028 or U+2029.
 */
export function validatePreferenceDraft(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_PREFERENCE_TEXT_LENGTH) return null;
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x2028 || code === 0x2029) return null;
  }
  return trimmed;
}

export const ERROR_CODE_KEY: Record<string, TranslationKey> = {
  "invalid-text": "up-error-invalid-text",
  "private-content": "up-error-private-content",
  "not-found": "up-error-not-found",
  "invalid-state": "up-error-invalid-state",
  "space-mismatch": "up-error-space-mismatch",
  "lock-timeout": "up-error-lock-timeout",
  "invalid-id": "up-error-request-failed",
  "invalid-action": "up-error-request-failed",
  "invalid-space": "up-error-request-failed",
  "method-not-allowed": "up-error-request-failed",
  error: "up-error-request-failed",
};

export function formatPreferenceError(
  failure: PreferenceFailure,
  t: (key: TranslationKey) => string,
  language: Lang = getLanguage()
): string {
  if (failure.code && failure.code in ERROR_CODE_KEY) {
    return t(ERROR_CODE_KEY[failure.code]!);
  }
  if (language === "en" && failure.error) return failure.error;
  return t("up-error-request-failed");
}

const BASE = "/api/user-preferences";
const JSON_HEADERS = { "Content-Type": "application/json" };
const withSpace = <T extends Record<string, unknown>>(body: T, spaceId?: string) =>
  spaceId !== undefined ? { ...body, spaceId } : body;

export const userPreferencesApi = {
  get: () =>
    fetchAPI<UserPreferencesPayload>(BASE) as Promise<
      UserPreferencesApiResult<UserPreferencesPayload>
    >,
  add: (text: string, spaceId?: string) =>
    fetchAPI<{ item: UserPreferenceItem }>(`${BASE}/items`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify(withSpace({ text }, spaceId)),
    }) as Promise<UserPreferencesApiResult<{ item: UserPreferenceItem }>>,
  edit: (id: string, text: string, spaceId?: string) =>
    fetchAPI<{ item: UserPreferenceItem }>(`${BASE}/items/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify(withSpace({ action: "edit", text }, spaceId)),
    }) as Promise<UserPreferencesApiResult<{ item: UserPreferenceItem }>>,
  confirm: (id: string, spaceId?: string) =>
    fetchAPI<{ item: UserPreferenceItem }>(`${BASE}/items/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify(withSpace({ action: "confirm" }, spaceId)),
    }) as Promise<UserPreferencesApiResult<{ item: UserPreferenceItem }>>,
  retire: (id: string, spaceId?: string) =>
    fetchAPI<{ item: UserPreferenceItem }>(`${BASE}/items/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify(withSpace({ action: "retire" }, spaceId)),
    }) as Promise<UserPreferencesApiResult<{ item: UserPreferenceItem }>>,
  restore: (id: string, spaceId?: string) =>
    fetchAPI<{ item: UserPreferenceItem }>(`${BASE}/items/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify(withSpace({ action: "restore" }, spaceId)),
    }) as Promise<UserPreferencesApiResult<{ item: UserPreferenceItem }>>,
  remove: (id: string, spaceId?: string) =>
    fetchAPI<{ deleted: string }>(
      `${BASE}/items/${encodeURIComponent(id)}`,
      spaceId !== undefined
        ? { method: "DELETE", headers: JSON_HEADERS, body: JSON.stringify({ spaceId }) }
        : { method: "DELETE" }
    ) as Promise<UserPreferencesApiResult<{ deleted: string }>>,
};
