import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { redactSecrets } from "../utils/redact-secrets.js";
import { log } from "./logger.js";
import { packageVersion } from "./package-version.js";
import { assertWebServerNetworkAuth } from "./web-api-auth.js";
import type { WebServerConfig } from "./web-server/port-ownership.js";
import type { RouteHost } from "./web-server/route-host.js";
import { routeRequest } from "./web-server/routes.js";
import { serveFetch } from "./web-server/serve-fetch.js";
import { serveStaticFile } from "./web-server/static-files.js";
import { WebControl } from "./web-server/web-control.js";

// Web server startup. The other parts live in ./web-server/: the portable HTTP
// listener (serve-fetch), port ownership, the /api/web/* controls with step-aside
// (web-control), the routes, and the web UI files (static-files).

export { attachNodeDisconnectHandlers } from "./web-server/serve-fetch.js";
export { nextFallbackPort } from "./web-server/port-ownership.js";

/**
 * The importer modules. This is the one services file that may load the
 * importer, so the route modules reach it through the route host.
 */
/** The config module, loaded when a route needs it, as each route did before. */
const loadConfig = () => import("../config.js");

let hookRuntimeReady: Promise<void> | null = null;
function ensureHookRuntime(): Promise<void> {
  if (!hookRuntimeReady) {
    hookRuntimeReady = Promise.all([loadConfig(), import("./hooks/hook-runtime.js")]).then(
      ([configModule, { registerHookRuntime }]) => {
        registerHookRuntime({
          getConfig: () => configModule.CONFIG,
          refreshConfigIfChanged: configModule.refreshConfigIfChanged,
          configModule,
          selectExternalModels: () =>
            importer.modelSelection().then((module) => module.selectImportModel({})),
        });
      }
    );
  }
  return hookRuntimeReady;
}

const importer = {
  api: () => import("../importer/web-import-api.js"),
  jobs: () => import("../importer/web-import-jobs.js"),
  health: () => import("../importer/settings-health.js"),
  models: () => import("../importer/settings-models.js"),
  modelSelection: () => import("../importer/model-selection.js"),
  claudeHook: async () => {
    await ensureHookRuntime();
    return import("./hooks/claude-hook-api.js");
  },
  antigravityHook: async () => {
    await ensureHookRuntime();
    return import("./hooks/antigravity-hook-api.js");
  },
};
export type ImporterModules = typeof importer;

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export class WebServer extends WebControl {
  private stopMaintenance?: () => void;
  private settingsImportJobs?: InstanceType<
    Awaited<ReturnType<ImporterModules["jobs"]>>["SettingsImportJobs"]
  >;
  private backfillControlsInstance?: InstanceType<
    Awaited<ReturnType<ImporterModules["api"]>>["BackfillControls"]
  >;
  private readonly routeHost: RouteHost;

  private async backfillControls() {
    const { BackfillControls } = await importer.api();
    return (this.backfillControlsInstance ??= new BackfillControls());
  }

  private importJobs = async () => {
    const { SettingsImportJobs } = await importer.jobs();
    return (this.settingsImportJobs ??= new SettingsImportJobs());
  };

  constructor(config: WebServerConfig) {
    super(config);
    this.routeHost = {
      config,
      importer,
      loadConfig,
      serveStaticFile: (filename, contentType, embedToken) =>
        this.serveStaticFile(filename, contentType, embedToken),
      backfillControls: () => this.backfillControls(),
      importJobs: this.importJobs,
      webControl: async (req, path, method, remoteAddress) =>
        this.webControlRoute(req, path, method, remoteAddress, await loadConfig()),
    };
  }

  async start(): Promise<void> {
    if (this.startPromise) {
      return this.startPromise;
    }

    this.startPromise = this._start();
    return this.startPromise;
  }

  protected async _start(): Promise<void> {
    if (!this.config.enabled) {
      return;
    }
    const logStartupWarning = (step: string) => (error: unknown) => {
      log(
        `Web server startup step failed: ${step}`,
        { error: redactSecrets(String(error)) },
        "warn"
      );
    };
    // Remove OpenCode snapshot copies left by processes that quit mid-import.
    void importer
      .api()
      .then(({ sweepOrphanSnapshots }) => sweepOrphanSnapshots())
      .catch(logStartupWarning("sweep-orphan-snapshots"));
    // Restore records of the automatic cleanup expire after 30 days, even if nothing reads them.
    void import("./storage/profiles/auto-cleanups.js")
      .then(({ pruneAutoCleanupRecords }) => pruneAutoCleanupRecords())
      .catch(logStartupWarning("prune-auto-cleanups"));

    const tokens = await import("./api-tokens.js");
    try {
      // `webServerApiToken` is imported into the token table once, then no longer read.
      if (tokens.importConfigApiToken(this.config.apiToken)) {
        log("Imported webServerApiToken into the API token table");
      }
    } catch (error) {
      log(
        "Importing webServerApiToken failed",
        {
          code: error instanceof Error ? error.name : "unknown",
        },
        "error"
      );
    }
    assertWebServerNetworkAuth(
      this.config.host,
      tokens.hasUnexpiredApiToken(),
      this.config.auth?.isEnabled() ?? false
    );

    try {
      const cfg = await loadConfig().catch(() => null);
      this.server = await serveFetch({
        port: this.config.port,
        hostname: this.config.host,
        fetch: this.handleRequest.bind(this),
        redactError: (text) => redactSecrets(text, cfg?.CONFIG),
      });
      this.isOwner = true;
      this.fastTakeoverUntil = 0;
      // A restart is named in the start lock until it owns the port. When started
      // through `omms-launch.mjs`, the lock names the launcher (our parent PID).
      void import("./web-ensure.js")
        .then(({ removeStartLockFor }) => {
          removeStartLockFor(process.pid);
          if (process.ppid > 1) removeStartLockFor(process.ppid);
        })
        .catch((error) =>
          log("Failed to release web start lock", { error: redactSecrets(String(error)) }, "warn")
        );
      // This process serves the Claude Code hooks, so it also retries their failed captures.
      void importer
        .claudeHook()
        .then(({ startClaudeCodeWorker }) => startClaudeCodeWorker())
        .catch((error) =>
          log("Failed to start Claude Code worker", { error: redactSecrets(String(error)) }, "warn")
        );
      // The same for the Antigravity hooks.
      void importer
        .antigravityHook()
        .then(({ startAntigravityWorker }) => startAntigravityWorker())
        .catch((error) =>
          log("Failed to start Antigravity worker", { error: redactSecrets(String(error)) }, "warn")
        );
      void Promise.all([import("./web-jobs.js"), loadConfig()])
        .then(([jobs, config]) => jobs.startWebJobs(() => config.CONFIG))
        .catch((error) =>
          log(
            "Failed to start web background jobs",
            { error: redactSecrets(String(error)) },
            "warn"
          )
        );
      // Daily housekeeping, and deletion only when autoDeleteOldMemories is on (ADR-051).
      void Promise.all([import("./cleanup-service.js"), loadConfig()])
        .then(
          ([m, config]) =>
            (this.stopMaintenance = m.startDailyMaintenanceTimer(() => config.CONFIG))
        )
        .catch((error) =>
          log("Failed to start maintenance timer", { error: redactSecrets(String(error)) }, "warn")
        );
    } catch (error) {
      const errorMsg = String(error);

      if (
        errorMsg.includes("EADDRINUSE") ||
        errorMsg.includes("address already in use") ||
        /Failed to start server.*Is port \d+ in use/.test(errorMsg)
      ) {
        this.isOwner = false;
        this.server = null;
        this.startHealthCheckLoop();
      } else {
        this.isOwner = false;
        this.server = null;
        log("Web server failed to start", { error: errorMsg }, "error");
        throw error;
      }
    }
  }

  async stop(): Promise<void> {
    this.stopHealthCheckLoop();
    for (const timer of [this.stepAsideTimer, this.holdOffTimer]) if (timer) clearTimeout(timer);
    this.stepAsideTimer = null;
    this.holdOffTimer = null;
    this.stopWebUpdate();
    this.stopMaintenance?.();
    this.stopMaintenance = undefined;
    // A restart whose copy failed calls start() again on this server.
    this.startPromise = null;

    if (!this.isOwner || !this.server) {
      return;
    }

    this.server.stop();
    this.server = null;
    this.isOwner = false;
    const [
      { stopWebJobs },
      { registerCaptureRetryDrain },
      { opencodeSnapshots, stopStandaloneOpencodeReads },
    ] = await Promise.all([
      import("./web-jobs.js"),
      import("./capture-retry-drain.js"),
      importer.api(),
    ]);
    await stopWebJobs();
    registerCaptureRetryDrain("claude-code", null);
    registerCaptureRetryDrain("antigravity", null);
    await opencodeSnapshots.closeAll();
    await stopStandaloneOpencodeReads();
  }

  // --- HTTP request handling ---

  private async handleRequest(req: Request, remoteAddress?: string): Promise<Response> {
    return routeRequest(this.routeHost, req, remoteAddress);
  }

  private serveStaticFile(filename: string, contentType: string, embedToken?: boolean): Response {
    return serveStaticFile(__dirname, filename, contentType, embedToken);
  }
}

export async function startWebServer(config: WebServerConfig): Promise<WebServer> {
  // Fix the version now. A later `npm i -g` must not change what this process reports.
  packageVersion();
  const server = new WebServer(config);
  await server.start();
  return server;
}
