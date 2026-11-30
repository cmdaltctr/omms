import { settleWithin } from "../../core/hook-client-base.js";
import {
  CLAUDE_HOOK_EVENTS,
  runClaudeHook,
  type ClaudeHookEvent,
  type ClaudeHookOptions,
} from "./hook-client.js";
import { buildClaudeStatus, loadClaudeStatusInputs, type ClaudeStatusOptions } from "./status.js";

function isHookEvent(value: string | undefined): value is ClaudeHookEvent {
  return (CLAUDE_HOOK_EVENTS as readonly string[]).includes(value ?? "");
}

/** `claude-hook status`: one JSON line for the status line mod. Prints nothing on failure. */
async function printStatus(io: ClaudeHookOptions & ClaudeStatusOptions): Promise<void> {
  const inputs = await (io.statusInputs ?? loadClaudeStatusInputs)();
  const status = await buildClaudeStatus({ ...inputs, fetch: io.fetch ?? globalThis.fetch });
  (io.writeStdout ?? ((text: string) => process.stdout.write(text)))(`${JSON.stringify(status)}\n`);
}

// SessionStart has a 20 s hook timeout (`hooks/hooks.json`), with 18 s for web startup/request.
const SELF_UPDATE_MAX_MS = 2_000;

/** Update the Claude plugin in the background when npm has a newer release. Never throws. */
async function selfUpdate(io: ClaudeHookOptions): Promise<void> {
  try {
    const { startPluginSelfUpdate, pluginSelfUpdateDeps } = await import("./plugin-self-update.js");
    const log =
      io.log ??
      (async (message: string, data: Record<string, unknown>) =>
        (await import("../../services/logger.js")).log(message, data));
    await startPluginSelfUpdate(pluginSelfUpdateDeps(log));
  } catch {
    /* The memory hook already ran; a failed update check changes nothing. */
  }
}

/**
 * `om-memory-system claude-hook <event>`. Always returns 0: a hook must never
 * block or break a Claude Code session, whatever goes wrong.
 */
export async function runClaudeHookCommand(
  argv: string[],
  io: ClaudeHookOptions &
    ClaudeStatusOptions & { skipSelfUpdate?: boolean; selfUpdateMaxMs?: number } = {}
): Promise<number> {
  const origConsoleLog = console.log;
  const origStdoutWrite = process.stdout.write.bind(process.stdout);
  const writeStdout = io.writeStdout ?? ((text: string) => origStdoutWrite(text));
  console.log = console.error;
  if (!io.writeStdout) {
    (process.stdout as { write: typeof process.stdout.write }).write = ((...args: unknown[]) =>
      (process.stderr.write as (...a: unknown[]) => boolean)(
        ...args
      )) as typeof process.stdout.write;
  }
  const safeIo = { ...io, writeStdout };
  try {
    const [event] = argv;
    if (event === "status") {
      await printStatus(safeIo);
      return 0;
    }
    if (isHookEvent(event)) {
      const started = Date.now();
      const update =
        event === "session-start" && !safeIo.skipSelfUpdate
          ? selfUpdate(safeIo).then(
              () => undefined,
              () => undefined
            )
          : null;
      await runClaudeHook(event, safeIo);
      if (update) {
        const left = (io.selfUpdateMaxMs ?? SELF_UPDATE_MAX_MS) - (Date.now() - started);
        await settleWithin(update, left);
      }
      return 0;
    }
    // Only a known name reaches the log; argv is not trusted text.
    const log =
      safeIo.log ??
      (async (message: string, data: Record<string, unknown>) =>
        (await import("../../services/logger.js")).log(message, data));
    await log("Claude Code hook", { event: "unknown", code: "bad-event" });
  } catch {
    /* Exit 0 on every failure. */
  } finally {
    console.log = origConsoleLog;
    if (!io.writeStdout) {
      (process.stdout as { write: typeof process.stdout.write }).write = origStdoutWrite;
    }
  }
  return 0;
}
