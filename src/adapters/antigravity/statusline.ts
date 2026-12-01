import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { updateSuffix } from "../../services/host-self-update.js";
import { ommsStatusLabel } from "../../services/status-glyphs.js";
import { availableUpdate, latestNpmVersion } from "../../services/update-check.js";
import { webServerUrl } from "../../services/web-api-auth.js";

// Antigravity CLI status-line command: probe the local OMMS web app health
// route within a short timeout, read a disk-cached npm update check, print one
// ANSI-coloured line using the shared footer glyphs, and always exit 0. Never
// auto-starts the web app and never waits on stdin.

export const HEALTH_TIMEOUT_MS = 1_000;
export const UPDATE_TIMEOUT_MS = 1_500;
export const CACHE_SUCCESS_TTL_MS = 6 * 60 * 60 * 1_000;
export const CACHE_FAILURE_TTL_MS = 10 * 60 * 1_000;

export type StatuslineState = "connected" | "capture off" | "web app off";

export interface StatuslineInputs {
  enabled: boolean;
  healthUrl: string;
  version: string;
}

export interface StatuslineUpdateCache {
  latest: string | null;
  checkedAt: number;
}

export interface AntigravityStatuslineDeps {
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  fetch?: typeof fetch;
  loadInputs?: () => Promise<StatuslineInputs>;
  cachePath?: string;
  readCache?: () => StatuslineUpdateCache | null;
  writeCache?: (value: StatuslineUpdateCache) => void;
  writeStdout?: (text: string) => void;
  healthTimeoutMs?: number;
  updateTimeoutMs?: number;
}

export interface AntigravityStatuslineResult {
  state: StatuslineState;
  update: string | null;
  line: string;
}

const ANSI_COLOURS: Record<StatuslineState, string> = {
  connected: "\x1b[32m",
  "capture off": "\x1b[33m",
  "web app off": "\x1b[31m",
};
const ANSI_DIM = "\x1b[2m";
const ANSI_RESET = "\x1b[0m";

/** Format one status line using the shared glyph table, omitting ANSI when `noColor` is true. */
export function formatStatusline(
  state: StatuslineState,
  update: string | null,
  noColor: boolean
): string {
  const label = ommsStatusLabel(state);
  const suffix = update ? updateSuffix(update, "available") : "";
  if (noColor) return `${label}${suffix}`;
  const main = `${ANSI_COLOURS[state]}${label}${ANSI_RESET}`;
  return suffix ? `${main}${ANSI_DIM}${suffix}${ANSI_RESET}` : main;
}

function defaultCachePath(): string {
  return join(homedir(), ".omms", "antigravity-statusline-update.json");
}

function readCacheFile(path: string): StatuslineUpdateCache | null {
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as {
      latest?: unknown;
      checkedAt?: unknown;
    };
    const latest =
      typeof raw.latest === "string" ? raw.latest : raw.latest === null ? null : undefined;
    if (latest === undefined || typeof raw.checkedAt !== "number") return null;
    return { latest, checkedAt: raw.checkedAt };
  } catch {
    return null;
  }
}

function writeCacheFile(path: string, value: StatuslineUpdateCache): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(value)}\n`, { mode: 0o600 });
    renameSync(temp, path);
  } catch (error) {
    try {
      unlinkSync(temp);
    } catch {
      /* Ignore cleanup failure. */
    }
    throw error;
  }
}

async function loadProductionInputs(): Promise<StatuslineInputs> {
  const home = homedir();
  const [config, { packageVersion }] = await Promise.all([
    import("../../config.js"),
    import("../../services/package-version.js"),
  ]);
  config.initConfig(home);
  const { CONFIG } = config;
  return {
    enabled: CONFIG.webServerEnabled,
    healthUrl: `${webServerUrl(CONFIG.webServerHost, CONFIG.webServerPort)}/api/health`,
    version: packageVersion(),
  };
}

async function probeHealth(
  healthUrl: string,
  fetchFn: typeof fetch,
  timeoutMs: number
): Promise<StatuslineState> {
  try {
    const response = await fetchFn(healthUrl, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 401) return "connected";
    if (!response.ok) return "web app off";
    const body = (await response.json().catch(() => null)) as {
      success?: unknown;
      claudeCapture?: unknown;
    } | null;
    if (body?.success !== true) return "web app off";
    return body.claudeCapture === "needs-setup" ? "capture off" : "connected";
  } catch {
    return "web app off";
  }
}

async function resolveUpdate(options: {
  enabled: boolean;
  version: string;
  now: number;
  fetchFn: typeof fetch;
  timeoutMs: number;
  readCache: () => StatuslineUpdateCache | null;
  writeCache: (value: StatuslineUpdateCache) => void;
}): Promise<string | null> {
  if (!options.enabled) return null;
  const cached = options.readCache();
  if (cached) {
    const ttl = cached.latest === null ? CACHE_FAILURE_TTL_MS : CACHE_SUCCESS_TTL_MS;
    if (options.now - cached.checkedAt < ttl) {
      return availableUpdate(options.version, cached.latest);
    }
  }
  const latest = await latestNpmVersion(options.fetchFn, options.timeoutMs);
  try {
    options.writeCache({ latest, checkedAt: options.now });
  } catch {
    /* A read-only cache folder must never break the status line. */
  }
  return availableUpdate(options.version, latest);
}

/** Run the Antigravity status-line check and write one formatted line. Never throws. */
export async function runAntigravityStatusline(
  deps: AntigravityStatuslineDeps = {}
): Promise<AntigravityStatuslineResult> {
  const env = deps.env ?? process.env;
  const noColor = Boolean(env.NO_COLOR);
  const writeStdout = deps.writeStdout ?? ((text: string) => process.stdout.write(text));
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const now = (deps.now ?? Date.now)();
  const cachePath = deps.cachePath ?? defaultCachePath();
  const readCache = deps.readCache ?? (() => readCacheFile(cachePath));
  const writeCache = deps.writeCache ?? ((value) => writeCacheFile(cachePath, value));

  let state: StatuslineState = "web app off";
  let update: string | null = null;
  try {
    const inputs = await (deps.loadInputs ?? loadProductionInputs)();
    [state, update] = await Promise.all([
      inputs.enabled
        ? probeHealth(inputs.healthUrl, fetchFn, deps.healthTimeoutMs ?? HEALTH_TIMEOUT_MS)
        : Promise.resolve<StatuslineState>("web app off"),
      resolveUpdate({
        enabled: env.OMMS_DISABLE_UPDATE_CHECK !== "1",
        version: inputs.version,
        now,
        fetchFn,
        timeoutMs: deps.updateTimeoutMs ?? UPDATE_TIMEOUT_MS,
        readCache,
        writeCache,
      }),
    ]);
  } catch {
    /* Keep the default "web app off" state and no update suffix. */
  }

  const line = formatStatusline(state, update, noColor);
  try {
    writeStdout(`${line}\n`);
  } catch {
    /* A broken stdout cannot be reported anywhere. */
  }
  return { state, update, line };
}

/**
 * `om-memory-system antigravity-statusline`. Redirects stray logs and template
 * notices to stderr so stdout holds only the status line, and always returns 0.
 */
export async function runAntigravityStatuslineCommand(
  deps: AntigravityStatuslineDeps = {}
): Promise<number> {
  const origConsoleLog = console.log;
  const origStdoutWrite = process.stdout.write.bind(process.stdout);
  const writeStdout = deps.writeStdout ?? ((text: string) => origStdoutWrite(text));
  console.log = console.error;
  if (!deps.writeStdout) {
    (process.stdout as { write: typeof process.stdout.write }).write = ((...args: unknown[]) =>
      (process.stderr.write as (...a: unknown[]) => boolean)(
        ...args
      )) as typeof process.stdout.write;
  }
  try {
    await runAntigravityStatusline({ ...deps, writeStdout });
  } catch {
    /* Always exit 0 so Antigravity never disables the status line. */
  } finally {
    console.log = origConsoleLog;
    if (!deps.writeStdout) {
      (process.stdout as { write: typeof process.stdout.write }).write = origStdoutWrite;
    }
  }
  return 0;
}
