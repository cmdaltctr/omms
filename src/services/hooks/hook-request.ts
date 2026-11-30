import { realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

// Checks shared by every host's hook routes in the web app.

/** A hook request the handler cannot use. `status` is the HTTP status. */
export class HookRequestError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "HookRequestError";
  }
}

export function objectBody(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HookRequestError("A JSON object is required");
  }
  return body as Record<string, unknown>;
}

export function sessionAndCwd(body: Record<string, unknown>): { sessionId: string; cwd: string } {
  const { session_id: sessionId, cwd } = body;
  if (typeof sessionId !== "string" || !sessionId.trim()) {
    throw new HookRequestError("session_id is required");
  }
  if (typeof cwd !== "string" || !isAbsolute(cwd)) {
    throw new HookRequestError("cwd must be an absolute path");
  }
  return { sessionId, cwd };
}

export function optionalString(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new HookRequestError(`${key} must be a string`);
  return value;
}

/**
 * Resolves symlinks and returns the letter case on disk. Node's plain
 * `realpathSync` keeps the case it is given, which fails the root check on a
 * case-insensitive file system. A path that does not exist yet resolves
 * through its nearest existing parent.
 */
export function realPathOrResolved(path: string): string {
  const absolute = resolve(path);
  try {
    return realpathSync.native(absolute);
  } catch {
    const parent = dirname(absolute);
    if (parent === absolute) return absolute;
    return join(realPathOrResolved(parent), basename(absolute));
  }
}

/** The error's code for a log line, never its message. */
export function errorCode(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") {
    return error.code;
  }
  return error instanceof Error ? error.name : "unknown";
}
