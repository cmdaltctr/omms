import {
  ANTIGRAVITY_HOOK_EVENTS,
  runAntigravityHook,
  type AntigravityHookEvent,
  type AntigravityHookOptions,
} from "./hook-client.js";

export type AntigravityHookCommandOptions = AntigravityHookOptions & {
  /** Tests set this so no run starts the real plugin update. */
  skipSelfUpdate?: boolean;
};

type Log = (message: string, data: Record<string, unknown>) => void | Promise<void>;

async function defaultLog(message: string, data: Record<string, unknown>): Promise<void> {
  (await import("../../services/logger.js")).log(message, data);
}

/** Reinstall the plugin in the background when npm has a newer release. Loaded on demand. */
function productionSelfUpdate(log: Log): () => Promise<void> {
  return async () => {
    const { startPluginSelfUpdate, pluginSelfUpdateDeps } = await import("./plugin-self-update.js");
    await startPluginSelfUpdate(pluginSelfUpdateDeps(log));
  };
}

function isHookEvent(value: string | undefined): value is AntigravityHookEvent {
  return (ANTIGRAVITY_HOOK_EVENTS as readonly string[]).includes(value ?? "");
}

/**
 * `om-memory-system antigravity-hook <event>`. Always returns 0 and always prints
 * one JSON object: the hook must never block or break an Antigravity turn,
 * whatever goes wrong.
 */
export async function runAntigravityHookCommand(
  argv: string[],
  io: AntigravityHookCommandOptions = {}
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
  try {
    const [event] = argv;
    if (isHookEvent(event)) {
      const { skipSelfUpdate, ...options } = io;
      const selfUpdate =
        options.selfUpdate ??
        (skipSelfUpdate ? undefined : productionSelfUpdate(options.log ?? defaultLog));
      await runAntigravityHook(event, { ...options, writeStdout, selfUpdate });
      return 0;
    }
    writeStdout("{}\n");
    // Only a known name reaches the log; argv is not trusted text.
    const log = io.log ?? defaultLog;
    await log("Antigravity hook", { event: "unknown", code: "bad-event" });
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
