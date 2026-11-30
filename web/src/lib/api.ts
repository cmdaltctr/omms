import type { ApiResult } from "$shared/api";
import type { AiCleanupJob } from "$lib/components/explorer/ai-cleanup-job-state";
import type { AutoCleanupRecord } from "$lib/components/explorer/auto-cleanup-undo-state";

export type { ApiResult };

declare global {
  interface Window {
    __OMMS_TOKEN__?: string;
  }
}

export async function fetchAPI<T = unknown>(
  endpoint: string,
  options: RequestInit & { timeout?: number } = {}
): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const timeoutMs = options.timeout || 60000;
  const {
    timeout: _timeout,
    headers: extraHeaders,
    signal: callerSignal,
    ...fetchOptions
  } = options;
  let onCallerAbort: (() => void) | undefined;
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      onCallerAbort = () => controller.abort(callerSignal.reason);
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(endpoint, {
      ...fetchOptions,
      headers: {
        ...(extraHeaders as Record<string, string>),
        "x-omms-token": window.__OMMS_TOKEN__ || "",
      },
      signal: controller.signal,
    });
    let parsed: unknown = null;
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }
    if (!response.ok) {
      if (parsed && typeof parsed === "object") {
        const record = parsed as Record<string, unknown>;
        return {
          ...(record as ApiResult<T>),
          success: false,
          error:
            typeof record.error === "string" ? record.error : `Request failed (${response.status})`,
        };
      }
      return { success: false, error: `Request failed (${response.status})` };
    }
    if (!parsed || typeof parsed !== "object") {
      return { success: false, error: "Invalid server response" };
    }
    return parsed as ApiResult<T>;
  } catch (error) {
    console.error("API Error:", error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timeoutId);
    if (callerSignal && onCallerAbort) {
      callerSignal.removeEventListener("abort", onCallerAbort);
    }
  }
}

const AI_CLEANUP = "/api/user-profile/ai-cleanup";
const JSON_HEADERS = { "Content-Type": "application/json" };

/** The AI cleanup job runs on the server; these calls start, read, stop and apply it. */
export const aiCleanupApi = {
  start: (includeIds: string[], profileVersion?: number) =>
    fetchAPI<AiCleanupJob>(AI_CLEANUP, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ includeIds, profileVersion }),
    }),
  status: () => fetchAPI<AiCleanupJob | null>(AI_CLEANUP),
  stop: () => fetchAPI<null>(AI_CLEANUP, { method: "DELETE" }),
  /** The position ids of the memories AI Cleanup already checked, for one profile version. */
  checked: () => fetchAPI<{ profileVersion: number; ids: string[] }>(`${AI_CLEANUP}/checked`),
  apply: (acceptedMerged: string[][], acceptedRemoved: string[]) =>
    fetchAPI<{ applied: number; skipped: number }>(`${AI_CLEANUP}/apply`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ acceptedMerged, acceptedRemoved }),
    }),
};

const AUTO_CLEANUP = "/api/user-profile/auto-cleanup";

/** The newest automatic cleanup that can be undone, and its undo. */
export const autoCleanupApi = {
  status: () => fetchAPI<AutoCleanupRecord | null>(AUTO_CLEANUP),
  undo: () =>
    fetchAPI<{ restored: number; notFound: number }>(`${AUTO_CLEANUP}/undo`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({}),
    }),
};
