import { homedir } from "node:os";
import {
  HOOK_INPUT_TIMEOUT_MS,
  HOOK_MAX_INPUT_BYTES,
  cutToContextLimit,
  ensureHookServer,
  hookClientDefaults,
  hookRequestHeaders,
  hookServerSettings,
  parseHookObject,
  postHookRequest,
  readHookInput,
  writeHookLine,
  type HookClientCode,
  type HookClientOptions,
  type HookClientResult,
  type HookServerSettings,
} from "../../core/hook-client-base.js";

// Antigravity hook client: read the hook input, find or start the OMMS web app,
// send one request, print one JSON object, and log one metadata line. It prints
// `{}` for every event and every failure, so a hook never blocks the agent. It
// loads no store, embedding model, or engine; the web app does that work.
// The host-neutral steps live in `src/core/hook-client-base.ts`.

export const ANTIGRAVITY_HOOK_EVENTS = ["session-start", "pre-invocation", "stop"] as const;
export type AntigravityHookEvent = (typeof ANTIGRAVITY_HOOK_EVENTS)[number];

/** Antigravity documents no cap on a system message; keep the Claude Code limit. */
export const ANTIGRAVITY_CONTEXT_LIMIT = 9_500;

// `PreInvocation` has a 10 second hook timeout (`hooks.json`): start budget and
// request budget together stay well under it.
const BUDGETS: Record<AntigravityHookEvent, { startMs: number; requestMs: number }> = {
  "session-start": { startMs: 12_000, requestMs: 3_000 },
  "pre-invocation": { startMs: 3_000, requestMs: 3_000 },
  stop: { startMs: 30_000, requestMs: 5_000 },
};

/** The longest a hook waits for the plugin update check, counted from the hook start. */
export const SELF_UPDATE_MAX_MS = 6_000;

export type AntigravityHookOptions = HookClientOptions & {
  /** Starts the plugin update. Runs at `session-start` only; the hook never needs its result. */
  selfUpdate?: () => Promise<unknown> | unknown;
  /** Overrides {@link SELF_UPDATE_MAX_MS}. */
  selfUpdateMaxMs?: number;
};
export type AntigravityHookCode = HookClientCode;
export type AntigravityHookResult = HookClientResult;

interface HookInput {
  conversationId: string;
  /** The first workspace path, else `cwd`. */
  workspace: string;
  raw: Record<string, unknown>;
}

function firstWorkspace(input: Record<string, unknown>): string | null {
  const paths = input.workspacePaths;
  const first = Array.isArray(paths) ? paths[0] : undefined;
  if (typeof first === "string" && first) return first;
  return typeof input.cwd === "string" && input.cwd ? input.cwd : null;
}

function parseInput(text: string, event: AntigravityHookEvent): HookInput | null {
  const raw = parseHookObject(text);
  if (!raw) return null;
  const { conversationId } = raw;
  if (typeof conversationId !== "string" || !conversationId.trim()) return null;
  const workspace = firstWorkspace(raw);
  if (!workspace) return null;
  if (event === "stop" && typeof raw.transcriptPath !== "string") return null;
  return { conversationId, workspace, raw };
}

function requestFor(event: AntigravityHookEvent, input: HookInput): { path: string; body: object } {
  const common = { session_id: input.conversationId, cwd: input.workspace };
  if (event === "stop") {
    return {
      path: "/api/antigravity/capture",
      body: { ...common, transcript_path: input.raw.transcriptPath },
    };
  }
  const prompt = input.raw.lastUserInput;
  const transcriptPath = input.raw.transcriptPath;
  // The web app reads the transcript, after its path check, to tell a first turn from a
  // later one after it restarted.
  return {
    path: "/api/antigravity/retrieve",
    body: {
      event,
      ...common,
      ...(event === "pre-invocation" && typeof prompt === "string" ? { prompt } : {}),
      ...(event === "pre-invocation" && typeof transcriptPath === "string"
        ? { transcript_path: transcriptPath }
        : {}),
    },
  };
}

function productionDefaults(): Required<
  Omit<
    AntigravityHookOptions,
    | "requestTimeoutMs"
    | "inputTimeoutMs"
    | "maxInputBytes"
    | "spawn"
    | "recordedVersion"
    | "resolveRuntime"
    | "cliScript"
    | "ensureDeps"
    | "selfUpdate"
    | "selfUpdateMaxMs"
  >
> {
  return { ...hookClientDefaults(), loadSettings: loadWebSettings };
}

/** Port, bind address, and auth as `om-memory-system web` reads them (global config home). */
async function loadWebSettings(): Promise<HookServerSettings> {
  const config = await import("../../config.js");
  config.initConfig(homedir());
  return hookServerSettings(config.CONFIG);
}

/**
 * Run one hook event. Never throws, and always writes exactly one JSON object:
 * the memory answer for `pre-invocation`, `{}` for everything else.
 */
export async function runAntigravityHook(
  event: AntigravityHookEvent,
  options: AntigravityHookOptions = {}
): Promise<AntigravityHookResult> {
  const deps = { ...productionDefaults(), ...options };
  const started = deps.now();
  const result: AntigravityHookResult = {
    code: "ok",
    spawned: false,
    inputBytes: 0,
    outputBytes: 0,
  };
  // The update check runs beside the memory work, so it adds no time of its own.
  const update = event === "session-start" ? startSelfUpdate(deps.selfUpdate) : null;
  try {
    result.code = await runSteps(event, deps, result);
  } catch {
    result.code = "error";
  }
  if (result.outputBytes === 0) {
    try {
      writeHookLine({}, deps.writeStdout, result);
    } catch {
      /* A broken stdout cannot be reported anywhere. */
    }
  }
  try {
    await deps.log("Antigravity hook", {
      event,
      code: result.code,
      elapsedMs: deps.now() - started,
      spawned: result.spawned,
      inputBytes: result.inputBytes,
      outputBytes: result.outputBytes,
    });
  } catch {
    /* A failed log line must not break the hook. */
  }
  // The answer is already printed. Wait only for the rest of the update budget.
  if (update) {
    const left = (deps.selfUpdateMaxMs ?? SELF_UPDATE_MAX_MS) - (deps.now() - started);
    await settleWithin(update, left);
  }
  return result;
}

/** Start the update check. Never throws and never rejects. */
function startSelfUpdate(selfUpdate: AntigravityHookOptions["selfUpdate"]): Promise<void> | null {
  if (!selfUpdate) return null;
  return (async () => selfUpdate())().then(
    () => undefined,
    () => undefined
  );
}

/** Resolves when `work` ends or `ms` pass, whichever is first. The timer never keeps the process alive. */
async function settleWithin(work: Promise<void>, ms: number): Promise<void> {
  if (ms <= 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
  await Promise.race([work, limit]);
  clearTimeout(timer);
}

type Deps = ReturnType<typeof productionDefaults> & AntigravityHookOptions;

async function runSteps(
  event: AntigravityHookEvent,
  deps: Deps,
  result: AntigravityHookResult
): Promise<AntigravityHookCode> {
  const raw = await readHookInput(deps.stdin, {
    timeoutMs: deps.inputTimeoutMs ?? HOOK_INPUT_TIMEOUT_MS,
    maxBytes: deps.maxInputBytes ?? HOOK_MAX_INPUT_BYTES,
  });
  result.inputBytes = raw.bytes;
  if (!raw.text?.trim()) return "no-input";
  const input = parseInput(raw.text, event);
  if (!input) return "bad-input";
  // Background work still runs: the turn is not finished, so nothing is captured yet.
  if (event === "stop" && input.raw.fullyIdle !== true) return "ok";

  const settings = await deps.loadSettings();
  if (!settings.enabled) return "server-disabled";
  const budget = BUDGETS[event];
  // Only a new session replaces an older web app. A prompt or stop uses any running one.
  const answer = await ensureHookServer(
    settings,
    budget.startMs,
    event === "session-start",
    deps,
    result
  );
  if (answer !== "running" && answer !== "started") {
    return answer === "port-busy" || answer === "start-timeout" ? answer : "server-unreachable";
  }

  const headers = hookRequestHeaders(settings, await deps.readToken());
  const { path, body } = requestFor(event, input);
  const response = await postHookRequest(
    deps.fetch,
    `${settings.baseUrl}${path}`,
    headers,
    body,
    deps.requestTimeoutMs ?? budget.requestMs
  );
  if (typeof response === "string") return response;
  if (!response.ok) return `http-${response.status}`;
  if (event !== "pre-invocation") return "ok";
  const reply: unknown = await response.json().catch(() => null);
  if (!reply || typeof reply !== "object") return "bad-response";
  const message = (reply as { systemMessage?: unknown }).systemMessage;
  if (typeof message !== "string" || !message) return "ok";
  writeHookLine(
    {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: cutToContextLimit(message, ANTIGRAVITY_CONTEXT_LIMIT),
          },
        },
      ],
    },
    deps.writeStdout,
    result
  );
  return "ok";
}
