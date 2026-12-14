import { homedir } from "node:os";
import {
  HOOK_INPUT_TIMEOUT_MS,
  HOOK_MAX_INPUT_BYTES,
  RETRIEVAL_TAG,
  confirmNoticesShown,
  cutToContextLimit,
  ensureHookServer,
  hookClientDefaults,
  hookRequestHeaders,
  loadHookServerSettings,
  parseHookObject,
  postHookRequest,
  readHookInput,
  settleWithin,
  writeHookLine,
  type HookClientCode,
  type HookClientOptions,
  type HookClientResult,
  type HookServerSettings,
} from "../../core/hook-client-base.js";
import { USER_PREFERENCES_TAG } from "../../core/user-preferences/block.js";

// Antigravity hook client: read the hook input, find or start the OMMS web app,
// send one request, print one JSON object, and log one metadata line. It prints
// `{}` on failures and empty replies, so a hook never blocks the agent. It
// loads no store, embedding model, or engine; the web app does that work.
// The host-neutral steps live in `src/core/hook-client-base.ts`.

export const ANTIGRAVITY_HOOK_EVENTS = [
  "session-start",
  "pre-invocation",
  "pre-tool-use",
  "stop",
] as const;
export type AntigravityHookEvent = (typeof ANTIGRAVITY_HOOK_EVENTS)[number];

/** Antigravity documents no cap on a system message; keep the Claude Code limit. */
export const ANTIGRAVITY_CONTEXT_LIMIT = 9_500;

// `PreInvocation` and `PreToolUse` have 10 second hook timeouts (`hooks.json`):
// start budget and request budget together stay well under them.
const BUDGETS: Record<AntigravityHookEvent, { startMs: number; requestMs: number }> = {
  "session-start": { startMs: 12_000, requestMs: 3_000 },
  "pre-invocation": { startMs: 3_000, requestMs: 3_000 },
  "pre-tool-use": { startMs: 3_000, requestMs: 3_000 },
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function extractSubagentPrompt(raw: Record<string, unknown>): string | null {
  if (!isPlainObject(raw.toolCall)) return null;
  if (raw.toolCall.name !== "invoke_subagent") return null;
  if (!isPlainObject(raw.toolCall.args)) return null;
  const prompt = raw.toolCall.args.Prompt;
  if (typeof prompt !== "string" || !prompt.trim()) return null;
  return prompt;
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

function requestFor(
  event: AntigravityHookEvent,
  input: HookInput,
  subagentPrompt: string | null
): { path: string; body: object } {
  const common = { session_id: input.conversationId, cwd: input.workspace };
  if (event === "stop") {
    return {
      path: "/api/antigravity/capture",
      body: { ...common, transcript_path: input.raw.transcriptPath },
    };
  }
  if (event === "pre-tool-use") {
    return {
      path: "/api/antigravity/retrieve",
      body: { event: "subagent-start", ...common, prompt: subagentPrompt },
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
      notices: true,
      ...(event === "pre-invocation" && typeof prompt === "string" && prompt ? { prompt } : {}),
      ...(event === "pre-invocation" && typeof transcriptPath === "string" && transcriptPath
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
function loadWebSettings(): Promise<HookServerSettings> {
  return loadHookServerSettings(homedir(), () => import("../../config.js"));
}

/**
 * Run one hook event. Never throws, and always writes exactly one JSON object:
 * `injectSteps` for `session-start`/`pre-invocation` when notices or memories
 * apply, `overwrite` for `pre-tool-use` when subagent memories match, or `{}`.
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

type Deps = ReturnType<typeof productionDefaults> & AntigravityHookOptions;

interface RetrieveReply {
  systemMessage?: unknown;
  userMarkdown?: unknown;
  userNotice?: unknown;
  noticeKeys?: unknown;
}

interface InjectStep {
  systemMessage: {
    systemMessage: string;
    metadata?: { user_markdown: string };
  };
}

function buildInjectSteps(
  event: "session-start" | "pre-invocation",
  reply: RetrieveReply
): { steps: InjectStep[]; hasUserNotice: boolean } {
  const steps: InjectStep[] = [];
  const hasUserNotice = typeof reply.userNotice === "string" && reply.userNotice.length > 0;
  if (hasUserNotice) {
    steps.push({
      systemMessage: {
        systemMessage: "",
        metadata: { user_markdown: reply.userNotice as string },
      },
    });
  }
  if (
    event === "pre-invocation" &&
    typeof reply.systemMessage === "string" &&
    reply.systemMessage
  ) {
    steps.push({
      systemMessage: {
        systemMessage: cutToContextLimit(reply.systemMessage, ANTIGRAVITY_CONTEXT_LIMIT),
        ...(typeof reply.userMarkdown === "string" && reply.userMarkdown
          ? { metadata: { user_markdown: reply.userMarkdown } }
          : {}),
      },
    });
  }
  return { steps, hasUserNotice };
}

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

  let subagentPrompt: string | null = null;
  if (event === "pre-tool-use") {
    subagentPrompt = extractSubagentPrompt(input.raw);
    if (
      !subagentPrompt ||
      subagentPrompt.includes(`<${RETRIEVAL_TAG}>`) ||
      subagentPrompt.includes(`<${USER_PREFERENCES_TAG}>`)
    ) {
      return "ok";
    }
  }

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
  const { path, body } = requestFor(event, input, subagentPrompt);
  const response = await postHookRequest(
    deps.fetch,
    `${settings.baseUrl}${path}`,
    headers,
    body,
    deps.requestTimeoutMs ?? budget.requestMs
  );
  if (typeof response === "string") return response;
  if (!response.ok) return `http-${response.status}`;
  if (event === "stop") return "ok";

  const reply: unknown = await response.json().catch(() => null);
  if (!isPlainObject(reply)) return "bad-response";

  if (event === "pre-tool-use") {
    if (typeof reply.systemMessage === "string" && reply.systemMessage && subagentPrompt) {
      const section = cutToContextLimit(reply.systemMessage, ANTIGRAVITY_CONTEXT_LIMIT);
      writeHookLine(
        { overwrite: { Prompt: `${section}\n\n${subagentPrompt}` } },
        deps.writeStdout,
        result
      );
    }
    return "ok";
  }

  const typedReply = reply as RetrieveReply;
  const { steps, hasUserNotice } = buildInjectSteps(event, typedReply);
  if (steps.length > 0) {
    writeHookLine({ injectSteps: steps }, deps.writeStdout, result);
  }
  if (hasUserNotice) {
    await confirmNoticesShown(
      typedReply.noticeKeys,
      `${settings.baseUrl}/api/antigravity/notices/confirm`,
      headers,
      deps.fetch
    );
  }
  return "ok";
}
