import { memoryClient } from "./client.js";
import { log } from "./logger.js";

const GLOBAL_PLUGIN_WARMUP_KEY = Symbol.for("omms.plugin.warmedup");

/** Register the running plugin version for runtime handover across hosts. */
export function scheduleRuntimeRegistration(hostLabel: string): void {
  void import("./runtime-handoff.js")
    .then(({ registerOwnCopy }) => registerOwnCopy())
    .catch((error: unknown) =>
      log(
        `${hostLabel} runtime record failed`,
        { code: error instanceof Error ? error.name : "unknown" },
        "error"
      )
    );
}

/** Reconcile the login-item web server setting when `webServerAutoStart` is configured. */
export function reconcileAutostartIfConfigured(
  hostLabel: string,
  config: { webServerAutoStart?: boolean; webServerHost?: string; webServerPort?: number }
): void {
  if (config.webServerAutoStart === undefined || process.env.OMMS_DISABLE_WEB_AUTOSTART === "1") {
    return;
  }
  void import("./web-autostart.js")
    .then(({ reconcileWebAutostart }) => reconcileWebAutostart(config as never))
    .catch((error: unknown) =>
      log(
        `${hostLabel} login item reconciliation failed`,
        { code: error instanceof Error ? error.name : "unknown" },
        "error"
      )
    );
}

/** Reset global plugin warm-up flag on session shutdown so the next session re-warms cleanly. */
export function resetPluginWarmupState(): void {
  (globalThis as Record<PropertyKey, unknown>)[GLOBAL_PLUGIN_WARMUP_KEY] = false;
}

/** Warm up storage and embeddings at most once per process when configured. */
export function warmupMemoryClientOnce(
  configured: boolean,
  failureMessage: string,
  onDone?: (ok: boolean) => void
): void {
  if ((globalThis as Record<PropertyKey, unknown>)[GLOBAL_PLUGIN_WARMUP_KEY] || !configured) {
    onDone?.(true);
    return;
  }
  void (async () => {
    try {
      await memoryClient.warmup();
      (globalThis as Record<PropertyKey, unknown>)[GLOBAL_PLUGIN_WARMUP_KEY] = true;
      onDone?.(true);
    } catch (error) {
      log(failureMessage, { error: String(error) }, "error");
      onDone?.(false);
    }
  })();
}
