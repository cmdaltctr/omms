import { homedir } from "node:os";
import {
  HOOK_INPUT_TIMEOUT_MS,
  HOOK_MAX_INPUT_BYTES,
  confirmNoticesShown,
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

export {
  RETRIEVAL_TAG,
  readHookInput,
  type HookInputStream,
  type HookServerSettings,
} from "../../core/hook-client-base.js";

// Claude Code hook client: read the hook input, find or start the OMMS web
// app, send one request, print the added context, and log one metadata line.
// It loads no store, embedding model, or engine; the web app does that work.
// The host-neutral steps live in `src/core/hook-client-base.ts`.

export const CLAUDE_HOOK_EVENTS = [
  "session-start",
  "user-prompt-submit",
  "subagent-start",
  "stop",
] as const;
export type ClaudeHookEvent = (typeof CLAUDE_HOOK_EVENTS)[number];

/** Claude Code caps added context at 10,000 characters; keep a margin. */
export const CLAUDE_CONTEXT_LIMIT = 9_500;

const BUDGETS: Record<ClaudeHookEvent, { startMs: number; requestMs: number }> = {
  "session-start": { startMs: 15_000, requestMs: 3_000 },
  "user-prompt-submit": { startMs: 5_000, requestMs: 3_000 },
  "subagent-start": { startMs: 5_000, requestMs: 3_000 },
  stop: { startMs: 30_000, requestMs: 5_000 },
};

const HOOK_EVENT_NAMES: Record<ClaudeHookEvent, string> = {
  "session-start": "SessionStart",
  "user-prompt-submit": "UserPromptSubmit",
  "subagent-start": "SubagentStart",
  stop: "Stop",
};

export type ClaudeHookOptions = HookClientOptions;
export type ClaudeHookCode = HookClientCode;
export type ClaudeHookResult = HookClientResult;

/** Cut text to the limit. In a retrieval tag, keep the closing tag. */
export function truncateContext(text: string, limit = CLAUDE_CONTEXT_LIMIT): string {
  return cutToContextLimit(text, limit);
}

type HookInput = Record<string, unknown> & { session_id: string; cwd: string };

function parseInput(text: string, event: ClaudeHookEvent): HookInput | null {
  const input = parseHookObject(text);
  if (!input) return null;
  if (typeof input.session_id !== "string" || typeof input.cwd !== "string") return null;
  if (event === "stop" && typeof input.transcript_path !== "string") return null;
  return input as HookInput;
}

/** The one input field each retrieval event adds to the request, beside the common ones. */
const RETRIEVE_FIELD = {
  "session-start": "source",
  "user-prompt-submit": "prompt",
  "subagent-start": "agent_type",
} as const;

/** The hooks that show user lines. A subagent hook stays silent. */
function showsUserLines(event: ClaudeHookEvent): boolean {
  return event === "session-start" || event === "user-prompt-submit";
}

function requestFor(event: ClaudeHookEvent, input: HookInput): { path: string; body: object } {
  const optional = (key: string) => (input[key] === undefined ? {} : { [key]: input[key] });
  if (event === "stop")
    return {
      path: "/api/claude/capture",
      body: {
        session_id: input.session_id,
        transcript_path: input.transcript_path,
        cwd: input.cwd,
        ...optional("last_assistant_message"),
        ...optional("stop_hook_active"),
      },
    };
  return {
    path: "/api/claude/retrieve",
    body: {
      event,
      session_id: input.session_id,
      cwd: input.cwd,
      ...optional("transcript_path"),
      ...optional(RETRIEVE_FIELD[event]),
      // This hook can show user lines; a request without the flag gets none.
      ...(showsUserLines(event) ? { notices: true } : {}),
    },
  };
}

function productionDefaults(): Required<
  Omit<
    ClaudeHookOptions,
    | "requestTimeoutMs"
    | "inputTimeoutMs"
    | "maxInputBytes"
    | "spawn"
    | "recordedVersion"
    | "resolveRuntime"
    | "cliScript"
    | "ensureDeps"
  >
> {
  return { ...hookClientDefaults(), loadSettings: loadWebSettings };
}

/** Port, bind address, and auth as `om-memory-system web` reads them (global config from home). */
async function loadWebSettings(): Promise<HookServerSettings> {
  const config = await import("../../config.js");
  config.initConfig(homedir());
  return hookServerSettings(config.CONFIG);
}

/** Run one hook event. Never throws; the result says what happened. */
export async function runClaudeHook(
  event: ClaudeHookEvent,
  options: ClaudeHookOptions = {}
): Promise<ClaudeHookResult> {
  const deps = { ...productionDefaults(), ...options };
  const started = deps.now();
  const result: ClaudeHookResult = { code: "ok", spawned: false, inputBytes: 0, outputBytes: 0 };
  try {
    result.code = await runSteps(event, deps, result);
  } catch {
    result.code = "error";
  }
  try {
    await deps.log("Claude Code hook", {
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
  return result;
}

type Deps = ReturnType<typeof productionDefaults> & ClaudeHookOptions;

async function runSteps(
  event: ClaudeHookEvent,
  deps: Deps,
  result: ClaudeHookResult
): Promise<ClaudeHookCode> {
  const raw = await readHookInput(deps.stdin, {
    timeoutMs: deps.inputTimeoutMs ?? HOOK_INPUT_TIMEOUT_MS,
    maxBytes: deps.maxInputBytes ?? HOOK_MAX_INPUT_BYTES,
  });
  result.inputBytes = raw.bytes;
  if (!raw.text?.trim()) return "no-input";
  const input = parseInput(raw.text, event);
  if (!input) return "bad-input";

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
    // Only SessionStart tells the user; prompt, subagent and stop hooks stay quiet.
    if (event === "session-start") {
      const { webStartNotice } = await import("../../services/web-start-notice.js");
      const notice = webStartNotice(answer, Number(new URL(settings.baseUrl).port) || 80);
      if (notice) writeHookLine({ systemMessage: notice.text }, deps.writeStdout, result);
    }
    if (answer === "port-busy" || answer === "start-timeout") return answer;
    return "server-unreachable";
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
  if (event === "stop") return "ok";

  const reply = (await response.json().catch(() => null)) as {
    additionalContext?: unknown;
    systemMessage?: unknown;
    noticeKeys?: unknown;
  } | null;
  if (typeof reply?.additionalContext !== "string") return "bad-response";
  // The user line goes beside the model context, never into it.
  const userLine =
    showsUserLines(event) && typeof reply.systemMessage === "string" ? reply.systemMessage : "";
  if (!reply.additionalContext && !userLine) return "ok";
  writeHookLine(
    {
      ...(userLine ? { systemMessage: userLine } : {}),
      ...(reply.additionalContext
        ? {
            hookSpecificOutput: {
              hookEventName: HOOK_EVENT_NAMES[event],
              additionalContext: truncateContext(reply.additionalContext),
            },
          }
        : {}),
    },
    deps.writeStdout,
    result
  );
  if (userLine) {
    const url = `${settings.baseUrl}/api/claude/notices`;
    await confirmNoticesShown(reply.noticeKeys, url, headers, deps.fetch);
  }
  return "ok";
}
