import { AUTH_HEADER } from "../services/auth-token.js";
import type { EnsureDeps, EnsureResult } from "../services/web-ensure.js";

// The host-neutral parts of a hook client: read the hook input, find or start
// the OMMS web app, send one request, and print one JSON line. Each host's hook
// client adds its events, input fields and routes. Loads no store, embedding
// model, or engine; the web app does that work.

/**
 * Copy of `RETRIEVAL_SECTION_TAG` in `src/core/retrieval.ts`. That module loads
 * the store, so the hook keeps its own copy; a test checks the two match.
 */
export const RETRIEVAL_TAG = "omms-retrieval";

export const HOOK_INPUT_TIMEOUT_MS = 2_000;
export const HOOK_MAX_INPUT_BYTES = 1024 * 1024;
/** The request that records shown user lines. The JSON line is already written. */
const CONFIRM_TIMEOUT_MS = 2_000;

export interface HookServerSettings {
  enabled: boolean;
  baseUrl: string;
  basicAuth?: { username: string; password: string };
}

/** The web server settings `om-memory-system web` reads. Callers pass `CONFIG`. */
export interface HookServerConfig {
  webServerEnabled: boolean;
  webServerHost: string;
  webServerPort: number;
  webServerAuthPassword?: string;
  webServerAuthUsername?: string;
}

/** A readable byte stream such as `process.stdin`. */
export interface HookInputStream {
  on(event: "data", listener: (chunk: Buffer | string) => void): unknown;
  on(event: "end" | "error", listener: (arg?: unknown) => void): unknown;
  removeAllListeners(): unknown;
  pause(): unknown;
  destroy?(): unknown;
}

export interface HookClientOptions {
  stdin?: HookInputStream;
  writeStdout?: (text: string) => void;
  fetch?: typeof fetch;
  spawn?: EnsureDeps["spawn"];
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string, data: Record<string, unknown>) => void | Promise<void>;
  readToken?: () => Promise<string>;
  /** The version of the newest recorded OMMS copy, or null. Tests inject it. */
  recordedVersion?: () => string | null;
  resolveRuntime?: () => Promise<string | null>;
  loadSettings?: () => Promise<HookServerSettings>;
  /** The `om-memory-system` script that `web` is run from. */
  cliScript?: string;
  /** Overrides for the shared start rule, such as the start lock. */
  ensureDeps?: Partial<EnsureDeps>;
  inputTimeoutMs?: number;
  maxInputBytes?: number;
  /** Overrides the event's request budget. */
  requestTimeoutMs?: number;
}

export type HookClientCode =
  | "ok"
  | "bad-event"
  | "no-input"
  | "bad-input"
  | "server-disabled"
  | "port-busy"
  | "server-unreachable"
  | "start-timeout"
  | "timeout"
  | "network-error"
  | "bad-response"
  | "error"
  | `http-${number}`;

export interface HookClientResult {
  code: HookClientCode;
  spawned: boolean;
  inputBytes: number;
  outputBytes: number;
}

/** Production defaults for every option except the host's own settings loader. */
export function hookClientDefaults(): Required<
  Pick<HookClientOptions, "stdin" | "writeStdout" | "fetch" | "now" | "sleep" | "log" | "readToken">
> {
  return {
    stdin: process.stdin,
    writeStdout: (text) => process.stdout.write(text),
    fetch: globalThis.fetch,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    // The shared logger only uses the file system; load it lazily anyway.
    log: async (message, data) => (await import("../services/logger.js")).log(message, data),
    readToken: async () => (await import("../services/auth-token.js")).getOrCreateAuthToken(),
  };
}

type HookDeps = ReturnType<typeof hookClientDefaults> & HookClientOptions;

/** Read stdin up to a time and size limit. Late, oversized, or broken input is no input. */
export function readHookInput(
  stream: HookInputStream,
  limits: { timeoutMs: number; maxBytes: number }
): Promise<{ text: string | null; bytes: number }> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let settled = false;
    const finish = (complete: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stream.removeAllListeners();
      stream.pause();
      // Let the process exit even though the writer has not closed stdin.
      if (!complete) stream.destroy?.();
      const text = complete && bytes <= limits.maxBytes ? Buffer.concat(chunks).toString() : null;
      resolve({ text, bytes });
    };
    const timer = setTimeout(() => finish(false), limits.timeoutMs);
    stream.on("data", (chunk: Buffer | string) => {
      const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      bytes += buffer.length;
      if (bytes > limits.maxBytes) return finish(false);
      chunks.push(buffer);
    });
    stream.on("end", () => finish(true));
    stream.on("error", () => finish(false));
  });
}

/** The parsed JSON object of the hook input, or null for anything else. */
export function parseHookObject(text: string): Record<string, unknown> | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Cut text to the limit. In a retrieval tag, keep the closing tag. */
export function cutToContextLimit(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const close = `</${RETRIEVAL_TAG}>`;
  const suffix = text.trimEnd().endsWith(close) ? `\n${close}` : "";
  let head = text.slice(0, limit - suffix.length);
  // Do not leave half of a surrogate pair at the cut.
  if (/[\uD800-\uDBFF]$/.test(head)) head = head.slice(0, -1);
  return head + suffix;
}

/** Port, bind address, and auth as `om-memory-system web` reads them from the given config. */
export async function hookServerSettings(config: HookServerConfig): Promise<HookServerSettings> {
  const { webServerUrl } = await import("../services/web-api-auth.js");
  const settings: HookServerSettings = {
    enabled: config.webServerEnabled,
    baseUrl: webServerUrl(config.webServerHost, config.webServerPort),
  };
  const password = (config.webServerAuthPassword ?? "").trim();
  if (password) {
    const { WebAuth } = await import("../services/web-auth.js");
    const { username } = new WebAuth({
      password,
      username: config.webServerAuthUsername,
    }).getConfig();
    settings.basicAuth = { username, password };
  }
  return settings;
}

/** The JSON request headers: the local token and, when set, Basic Auth. */
export function hookRequestHeaders(
  settings: HookServerSettings,
  token: string
): Record<string, string> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    [AUTH_HEADER]: token,
  };
  if (settings.basicAuth) {
    const { username, password } = settings.basicAuth;
    headers.authorization = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
  }
  return headers;
}

/** POST one JSON body within the time limit. A failure is a code, never a throw. */
export async function postHookRequest(
  fetchFn: typeof fetch,
  url: string,
  headers: Record<string, string>,
  body: object,
  timeoutMs: number
): Promise<Response | "timeout" | "network-error"> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    return controller.signal.aborted ? "timeout" : "network-error";
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tells the web app which user lines this hook has written, so it records them as
 * shown. A lost reply leaves them unrecorded and they show again. Never throws.
 */
export async function confirmNoticesShown(
  keys: unknown,
  url: string,
  headers: Record<string, string>,
  fetchFn: typeof fetch
): Promise<void> {
  if (!Array.isArray(keys) || keys.length === 0) return;
  try {
    await fetchFn(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ keys }),
      signal: AbortSignal.timeout(CONFIRM_TIMEOUT_MS),
    });
  } catch {
    // The lines show again at the next hook that shows user lines.
  }
}

/** The hook's one JSON result on standard output. Logs and warnings go elsewhere. */
export function writeHookLine(
  value: object,
  writeStdout: (text: string) => void,
  result: { outputBytes: number }
): void {
  const output = `${JSON.stringify(value)}\n`;
  writeStdout(output);
  result.outputBytes = Buffer.byteLength(output);
}

/**
 * The newest recorded copy's version with the local token and, when the web app has
 * a browser password, Basic Auth. Undefined when no copy is recorded.
 */
async function replaceOlderFor(
  settings: HookServerSettings,
  deps: HookDeps
): Promise<{ version: string; headers: Record<string, string> } | undefined> {
  try {
    const handoff = await import("../services/runtime-handoff.js");
    const version = deps.recordedVersion ? deps.recordedVersion() : handoff.newestRecordedVersion();
    if (!version) return undefined;
    return {
      version,
      headers: await handoff.replaceHeaders(await deps.readToken(), {
        webServerAuthPassword: settings.basicAuth?.password,
        webServerAuthUsername: settings.basicAuth?.username,
      }),
    };
  } catch {
    // Without a target, any running web app is used.
    return undefined;
  }
}

/**
 * Use a running web app, or start one through the shared rule and wait for it within
 * the budget. `replaceOlder` lets a newer recorded copy replace an older running one.
 */
export async function ensureHookServer(
  settings: HookServerSettings,
  budgetMs: number,
  replaceOlder: boolean,
  deps: HookDeps,
  result: { spawned: boolean }
): Promise<EnsureResult> {
  const { ensureWebApp } = await import("../services/web-ensure.js");
  const answer = await ensureWebApp({
    settings: { enabled: settings.enabled, baseUrl: settings.baseUrl },
    budgetMs,
    wait: true,
    ...(replaceOlder ? { replaceOlder: await replaceOlderFor(settings, deps) } : {}),
    deps: {
      fetch: deps.fetch,
      now: deps.now,
      sleep: deps.sleep,
      ...(deps.spawn ? { spawn: deps.spawn } : {}),
      ...(deps.resolveRuntime ? { resolveRuntime: deps.resolveRuntime } : {}),
      ...(deps.cliScript ? { cliScript: deps.cliScript } : {}),
      ...deps.ensureDeps,
    },
  });
  result.spawned = answer === "started";
  return answer;
}

/** Resolves when `work` finishes or `ms` pass, whichever is first; never keeps the event loop alive. */
export async function settleWithin(work: Promise<void>, ms: number): Promise<void> {
  if (ms <= 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
  await Promise.race([work, limit]);
  if (timer !== undefined) clearTimeout(timer);
}

/** Initialise global config from home and return hook server settings. */
export async function loadHookServerSettings(
  homeDir: string,
  loadConfig: () => Promise<{ initConfig: (dir: string) => void; CONFIG: HookServerConfig }>
): Promise<HookServerSettings> {
  const config = await loadConfig();
  config.initConfig(homeDir);
  return hookServerSettings(config.CONFIG);
}
