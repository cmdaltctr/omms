/**
 * Web API routes for reading and updating `user-preferences.md` (D11).
 *
 * Routed through `web-route-modules.ts`, so `routeRequest` applies the same
 * CORS, Basic Auth and API token access checks as `/api/user-profile/item`.
 * Every write goes through `updateUserPreferencesStore` and logs codes and
 * item identifiers only, never preference text.
 */

import {
  nextFreeNumber,
  type PreferenceItem,
  type PreferenceState,
} from "../core/user-preferences/format.js";
import type { EvidenceEvent, ManualPreferenceAction } from "../core/user-preferences/lifecycle.js";
import { validateNewPreferenceText } from "../core/user-preferences/prompt.js";
import type { RouteResult } from "./chat/chat-routes.js";
import { log } from "./logger.js";
import { isFullyPrivate, stripPrivateContent } from "./privacy.js";
import {
  resolveUserPreferencesPaths,
  type UserPreferencesPaths,
} from "./user-preferences/paths.js";
import {
  effectiveUserPreferencesSettings,
  type UserPreferencesSettings,
} from "./user-preferences/settings.js";
import {
  UserPreferencesLockError,
  readUserPreferencesSnapshot,
  updateUserPreferencesStore,
} from "./user-preferences/store.js";
import { JsonBodyError } from "./web-server/route-policy.js";

type Body = Record<string, unknown>;

export type UserPreferencesRouteConfig = Pick<
  typeof import("../config.js"),
  "CONFIG" | "refreshConfigIfChanged" | "getLastGoodGlobalFileConfig"
>;

export interface UserPreferencesRouteOptions {
  paths?: UserPreferencesPaths;
  now?: () => string;
}

export interface UserPreferenceApiItem extends PreferenceItem {
  restoreState?: "confirmed" | "candidate";
  evidence: EvidenceEvent[];
}

export interface UserPreferencesGetPayload {
  path: string;
  spaceId: string;
  exists: boolean;
  settings: UserPreferencesSettings;
  items: UserPreferenceApiItem[];
}

const ok = (data: unknown): RouteResult => ({ status: 200, body: { success: true, data } });
const fail = (status: number, code: string, error: string): RouteResult => ({
  status,
  body: { success: false, code, error },
});

const PATCH_ACTIONS: readonly ManualPreferenceAction[] = ["edit", "confirm", "retire", "restore"];
const INVALID_TEXT_MESSAGE =
  "Preference text must be 1 to 200 characters on a single line without control characters.";
const FULLY_PRIVATE_MESSAGE = "Preference text is entirely private.";
const SPACE_MISMATCH_MESSAGE =
  "Active memory space changed. Reload user preferences and try again.";

function checkExpectedSpace(body: Body, paths: UserPreferencesPaths): RouteResult | null {
  if (body.spaceId === undefined) return null;
  if (typeof body.spaceId !== "string" || body.spaceId.trim().length === 0) {
    return fail(400, "invalid-space", "Invalid memory space identifier.");
  }
  if (body.spaceId !== paths.spaceId) {
    return fail(409, "space-mismatch", SPACE_MISMATCH_MESSAGE);
  }
  return null;
}

function validateSubmittedText(
  rawInput: unknown
): { ok: true; text: string } | { ok: false; response: RouteResult } {
  const raw = typeof rawInput === "string" ? rawInput : "";
  if (raw.trim().length === 0) {
    return { ok: false, response: fail(400, "invalid-text", INVALID_TEXT_MESSAGE) };
  }
  if (isFullyPrivate(raw)) {
    return { ok: false, response: fail(400, "private-content", FULLY_PRIVATE_MESSAGE) };
  }
  const validated = validateNewPreferenceText(stripPrivateContent(raw));
  if (!validated) {
    return { ok: false, response: fail(400, "invalid-text", INVALID_TEXT_MESSAGE) };
  }
  return { ok: true, text: validated };
}

function decodeItemId(raw: string): string | null {
  try {
    const decoded = decodeURIComponent(raw).trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

function resolvePaths(
  cwd: string,
  configModule: UserPreferencesRouteConfig,
  options: UserPreferencesRouteOptions
): UserPreferencesPaths {
  configModule.refreshConfigIfChanged(cwd);
  if (options.paths) return options.paths;
  return resolveUserPreferencesPaths({
    globalConfig: configModule.getLastGoodGlobalFileConfig(),
  });
}

/**
 * Determine which state a retired item returns to when restored:
 * `previousState` on the last retirement event (`contradict` or manual `retire`),
 * falling back to earlier confirm events only when `previousState` is absent.
 */
export function resolveRestoreState(
  itemId: string,
  evidence: readonly EvidenceEvent[]
): "confirmed" | "candidate" {
  let lastRetirement: EvidenceEvent | undefined;
  for (const event of evidence) {
    if (event.itemId !== itemId) continue;
    if (event.kind === "contradict" || (event.kind === "manual" && event.action === "retire")) {
      lastRetirement = event;
    }
  }
  if (
    lastRetirement?.previousState === "confirmed" ||
    lastRetirement?.previousState === "candidate"
  ) {
    return lastRetirement.previousState;
  }
  const wasConfirmed = evidence.some(
    (event) =>
      event.itemId === itemId &&
      (event.kind === "confirm" ||
        (event.kind === "manual" && (event.action === "confirm" || event.action === "add")))
  );
  return wasConfirmed ? "confirmed" : "candidate";
}

function toApiItem(
  item: PreferenceItem,
  evidence: readonly EvidenceEvent[]
): UserPreferenceApiItem {
  const itemEvidence = evidence.filter((event) => event.itemId === item.id);
  return {
    id: item.id,
    text: item.text,
    state: item.state,
    support: item.support,
    ...(item.state === "retired"
      ? { restoreState: resolveRestoreState(item.id, itemEvidence) }
      : {}),
    evidence: itemEvidence,
  };
}

function buildPayload(
  paths: UserPreferencesPaths,
  configModule: UserPreferencesRouteConfig
): UserPreferencesGetPayload {
  const snapshot = readUserPreferencesSnapshot(paths);
  const fileIds = new Set(snapshot.file.items.map((item) => item.id));
  const liveEvidence = snapshot.evidence.filter((event) => fileIds.has(event.itemId));
  return {
    path: paths.preferencesPath,
    spaceId: paths.spaceId,
    exists: snapshot.hasPreferencesFile,
    settings: effectiveUserPreferencesSettings(configModule.CONFIG),
    items: snapshot.file.items.map((item) => toApiItem(item, liveEvidence)),
  };
}

function manualEvent(
  at: string,
  itemId: string,
  action: ManualPreferenceAction,
  text: string,
  previousState?: "confirmed" | "candidate"
): EvidenceEvent {
  return {
    at,
    itemId,
    kind: "manual",
    action,
    ...(previousState ? { previousState } : {}),
    sessionId: "",
    projectPath: "",
    changedFiles: [],
    text,
  };
}

export async function routeUserPreferences(
  path: string,
  method: string,
  readBody: () => Promise<Body>,
  cwd: string,
  configModule: UserPreferencesRouteConfig,
  options: UserPreferencesRouteOptions = {}
): Promise<RouteResult | undefined> {
  if (path !== "/api/user-preferences" && !path.startsWith("/api/user-preferences/")) {
    return undefined;
  }

  const now = options.now ?? (() => new Date().toISOString());

  try {
    const paths = resolvePaths(cwd, configModule, options);

    if (path === "/api/user-preferences") {
      if (method !== "GET") return fail(405, "method-not-allowed", "Method not allowed.");
      return ok(buildPayload(paths, configModule));
    }

    if (path === "/api/user-preferences/items") {
      if (method !== "POST") return fail(405, "method-not-allowed", "Method not allowed.");
      const body = await readBody();
      const spaceErr = checkExpectedSpace(body, paths);
      if (spaceErr) return spaceErr;
      const submitted = validateSubmittedText(body.text);
      if (!submitted.ok) {
        return submitted.response;
      }
      const validated = submitted.text;
      return await updateUserPreferencesStore(paths, (snapshot) => {
        const liveSpaceErr = checkExpectedSpace(body, resolvePaths(cwd, configModule, options));
        if (liveSpaceErr) return { result: liveSpaceErr };
        const next = nextFreeNumber([
          ...snapshot.file.items.map((entry) => entry.id),
          ...snapshot.evidence.map((event) => event.itemId),
        ]);
        const item: PreferenceItem = {
          id: `p${next}`,
          text: validated,
          state: "confirmed",
          support: 0,
        };
        const event = manualEvent(now(), item.id, "add", validated);
        return {
          file: { items: [...snapshot.file.items, item] },
          appendEvidence: [event],
          result: ok({ item: toApiItem(item, [...snapshot.evidence, event]) }),
        };
      });
    }

    const itemMatch = /^\/api\/user-preferences\/items\/([^/]+)$/.exec(path);
    if (!itemMatch) {
      return fail(404, "not-found", "Unknown user preferences route.");
    }

    const id = decodeItemId(itemMatch[1]!);
    if (!id) {
      return fail(400, "invalid-id", "Invalid preference item identifier.");
    }

    if (method === "PATCH") {
      const body = await readBody();
      const spaceErr = checkExpectedSpace(body, paths);
      if (spaceErr) return spaceErr;
      const action = body.action as ManualPreferenceAction | undefined;
      if (!action || !PATCH_ACTIONS.includes(action)) {
        return fail(400, "invalid-action", "Action must be edit, confirm, retire or restore.");
      }
      const submittedEdit = action === "edit" ? validateSubmittedText(body.text) : null;
      if (submittedEdit && !submittedEdit.ok) {
        return submittedEdit.response;
      }
      const validatedEdit = submittedEdit?.ok ? submittedEdit.text : null;

      return await updateUserPreferencesStore(paths, (snapshot) => {
        const liveSpaceErr = checkExpectedSpace(body, resolvePaths(cwd, configModule, options));
        if (liveSpaceErr) return { result: liveSpaceErr };
        const items = snapshot.file.items.map((entry) => ({ ...entry }));
        const item = items.find((entry) => entry.id === id);
        if (!item) {
          return { result: fail(404, "not-found", "Preference item not found.") };
        }

        let event: EvidenceEvent;
        if (action === "edit") {
          item.text = validatedEdit!;
          event = manualEvent(now(), id, "edit", item.text);
        } else if (action === "confirm") {
          if (item.state !== "candidate") {
            return {
              result: fail(400, "invalid-state", "Only candidate preferences can be confirmed."),
            };
          }
          item.state = "confirmed";
          event = manualEvent(now(), id, "confirm", item.text);
        } else if (action === "retire") {
          if (item.state === "retired") {
            return {
              result: fail(400, "invalid-state", "Preference item is already retired."),
            };
          }
          const previousState = item.state;
          item.state = "retired";
          event = manualEvent(now(), id, "retire", item.text, previousState);
        } else {
          if (item.state !== "retired") {
            return {
              result: fail(400, "invalid-state", "Only retired preferences can be restored."),
            };
          }
          item.state = resolveRestoreState(id, snapshot.evidence);
          event = manualEvent(now(), id, "restore", item.text);
        }

        return {
          file: { items },
          appendEvidence: [event],
          result: ok({ item: toApiItem(item, [...snapshot.evidence, event]) }),
        };
      });
    }

    if (method === "DELETE") {
      const body = await readBody();
      const spaceErr = checkExpectedSpace(body, paths);
      if (spaceErr) return spaceErr;
      return await updateUserPreferencesStore(paths, (snapshot) => {
        const liveSpaceErr = checkExpectedSpace(body, resolvePaths(cwd, configModule, options));
        if (liveSpaceErr) return { result: liveSpaceErr };
        const exists = snapshot.file.items.some((entry) => entry.id === id);
        if (!exists) {
          return { result: fail(404, "not-found", "Preference item not found.") };
        }
        const items = snapshot.file.items.filter((entry) => entry.id !== id);
        const hadEvidence = snapshot.evidence.some((event) => event.itemId === id);
        return {
          file: { items },
          ...(hadEvidence
            ? { replaceEvidence: snapshot.evidence.filter((event) => event.itemId !== id) }
            : {}),
          result: ok({ deleted: id }),
        };
      });
    }

    return fail(405, "method-not-allowed", "Method not allowed.");
  } catch (error) {
    if (error instanceof JsonBodyError) throw error;
    if (error instanceof UserPreferencesLockError) {
      return fail(503, "lock-timeout", error.message);
    }
    log(
      "user-preferences route: error",
      { method, code: error instanceof Error ? error.name : "unknown" },
      "error"
    );
    return fail(500, "error", "User preferences request failed.");
  }
}

export type { PreferenceState };
