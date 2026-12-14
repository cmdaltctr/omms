import type { Context } from "@opencode/plugin/promise/plugin";
import { log } from "../services/logger.js";

type Bound = <V>(map: Map<string, V>, key: string, value: V) => void;

export interface SessionParents {
  /**
   * Whether the session has a parent, which makes it a subagent session. One lookup per session;
   * the promise is cached so concurrent callers share it. A failed lookup counts as a root session.
   */
  isSubagent(sessionID: string): Promise<boolean>;
  /**
   * Same cached parent lookup, failing closed (`true`) when the session record cannot be read so
   * `subagentMemory: false` gates cannot be bypassed by lookup errors.
   */
  isSubagentOrUnknown(sessionID: string): Promise<boolean>;
  forget(sessionID: string): void;
  clear(): void;
}

/** The cached parent lookup shared by the recall reporter and the adapter's subagent gate. */
export function createSessionParents(ctx: Context, bound: Bound): SessionParents {
  const lookups = new Map<string, Promise<boolean | null>>();
  const resolveParent = (sessionID: string): Promise<boolean | null> => {
    const known = lookups.get(sessionID);
    if (known) return known;
    const lookup: Promise<boolean | null> = Promise.resolve().then(async () => {
      try {
        const info = await ctx.session.get({ sessionID });
        if (!info || typeof info !== "object") {
          if (lookups.get(sessionID) === lookup) lookups.delete(sessionID);
          return null;
        }
        return Boolean(info.parentID);
      } catch (error) {
        if (lookups.get(sessionID) === lookup) lookups.delete(sessionID);
        log("v2 session: parent lookup failed", { sessionID, error: String(error) }, "error");
        return null;
      }
    });
    bound(lookups, sessionID, lookup);
    return lookup;
  };
  return {
    isSubagent: async (sessionID) => (await resolveParent(sessionID)) === true,
    isSubagentOrUnknown: async (sessionID) => (await resolveParent(sessionID)) !== false,
    forget: (sessionID) => void lookups.delete(sessionID),
    clear: () => lookups.clear(),
  };
}
