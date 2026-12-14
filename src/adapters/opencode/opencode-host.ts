import type { Context } from "@opencode/plugin/promise/plugin";

/** The parts of the OpenCode V2 plugin context that OMMS reads outside `setup`. */
export type OpencodeHost = Pick<Context, "session" | "generate" | "model">;

/** One OpenCode model, as the Settings page and backfill list it. */
export type OpencodeModelInfo = {
  readonly providerID: string;
  readonly id: string;
  readonly name: string;
};

let current: OpencodeHost | undefined;

/** Set once in the V2 plugin's `setup`; holds no store handle, so a space switch keeps it. */
export function setOpencodeHost(host: OpencodeHost | undefined): void {
  current = host;
}

export function getOpencodeHost(): OpencodeHost | undefined {
  return current;
}

const MAX_SESSION_MODELS = 256;
let sessionModel: { providerID: string; modelID: string } | undefined;
const sessionModels = new Map<string, { providerID: string; modelID: string }>();

/**
 * Remember the model of a model request this plugin saw, both per session and as the
 * process-wide fallback (`latestOpencodeSessionModel`) for calls without a session id.
 * Pass `undefined` to forget all remembered models (or for one `sessionID` if supplied).
 */
export function rememberOpencodeSessionModel(
  model: { readonly providerID: string; readonly id: string } | undefined,
  sessionID?: string
): void {
  if (!model) {
    sessionModel = undefined;
    if (sessionID) {
      sessionModels.delete(sessionID);
    } else {
      sessionModels.clear();
    }
    return;
  }
  const entry =
    model.providerID && model.id ? { providerID: model.providerID, modelID: model.id } : undefined;
  sessionModel = entry;
  if (sessionID && entry) {
    sessionModels.delete(sessionID);
    sessionModels.set(sessionID, entry);
    while (sessionModels.size > MAX_SESSION_MODELS) {
      const oldest = sessionModels.keys().next().value;
      if (oldest === undefined) break;
      sessionModels.delete(oldest);
    }
  }
}

export function forgetOpencodeSessionModel(sessionID: string): void {
  sessionModels.delete(sessionID);
}

export function opencodeSessionModelFor(
  sessionID: string
): { providerID: string; modelID: string } | undefined {
  return sessionModels.get(sessionID);
}

export function latestOpencodeSessionModel(): { providerID: string; modelID: string } | undefined {
  return sessionModel;
}

/** The models OpenCode lists, each with a display name. */
export async function listOpencodeModels(
  host: Pick<OpencodeHost, "model">
): Promise<OpencodeModelInfo[]> {
  const result = await host.model.list();
  return result.data.map((model) => ({
    providerID: model.providerID,
    id: model.id,
    name: model.name || model.id,
  }));
}
