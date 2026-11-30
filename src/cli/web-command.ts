import { homedir } from "node:os";
import type { WebAutostartOptions } from "../services/web-autostart.js";
import {
  negotiateOwner,
  POLL_LIMIT,
  POLL_MS,
  readWebVersion,
  type Handover,
  type HandoverContext,
} from "../services/web-handover.js";

/** Test seams for the handover in `web install`. */
export interface WebHandoverDeps {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** The version this command runs as. */
  version?: string;
}

/** Print which version serves the port after `web install`. */
async function announceHandover(ctx: HandoverContext, handover: Handover): Promise<void> {
  const { url, port, version } = ctx;
  if (handover.kind === "stuck") {
    console.log(
      `OMMS ${handover.owner} holds port ${port} and cannot hand it over. Stop the web app (Ctrl+C in its terminal, or quit the session that runs it), then run om-memory-system web install again.`
    );
  } else if (handover.kind === "newer") {
    console.log(
      `OMMS ${handover.owner} already serves port ${port}. It is newer than this command (${version}). Update the global command: om-memory-system web update`
    );
  } else if (handover.kind === "same") {
    console.log(`OMMS web app: ${url} (version ${handover.owner})`);
  } else if (handover.kind === "none") {
    console.log(`OMMS web app: ${url}`);
  } else {
    let serving: string | null = null;
    for (let i = 0; i < POLL_LIMIT && !serving; i++) {
      serving = await readWebVersion(ctx.fetchFn, url, ctx.headers);
      if (!serving) await ctx.sleep(POLL_MS);
    }
    if (!serving) console.log(`OMMS web app: ${url}`);
    else if (serving === version) console.log(`OMMS web app: ${url} (version ${serving})`);
    else
      console.log(
        `OMMS web app: ${url} (version ${serving}). This is not the version of this command (${version}).`
      );
  }
}

/** Run the standalone web app or manage its per-user login item. */
export async function runWebCommand(
  args: string[],
  options: WebAutostartOptions = {},
  online?: () => Promise<boolean>,
  handover: WebHandoverDeps = {},
  update: Partial<import("./web-update-command.js").WebUpdateCommandDeps> = {}
): Promise<number> {
  const home = options.home ?? homedir();
  const config = await import("../config.js");
  config.initConfig(home);
  const { installWebAutostart, removeWebAutostart, webAutostartStatus } =
    await import("../services/web-autostart.js");
  const [action, ...rest] = args;
  if (
    rest.length ||
    (action && !["install", "uninstall", "status", "update", "--login-item"].includes(action))
  ) {
    console.error("Usage: om-memory-system web [install|uninstall|status|update]");
    return 1;
  }
  if ((action === "install" || action === "update") && !config.CONFIG.webServerEnabled) {
    console.error("OMMS web server is disabled (webServerEnabled is false)");
    return 1;
  }
  const { webServerUrl } = await import("../services/web-api-auth.js");
  const url = webServerUrl(config.CONFIG.webServerHost, config.CONFIG.webServerPort);
  if (action === "update") {
    const { productionWebUpdateDeps, runWebUpdate } = await import("./web-update-command.js");
    return runWebUpdate({
      ...(await productionWebUpdateDeps({ url, home, autostart: options })),
      ...update,
    });
  }
  if (action === "install" || action === "uninstall") {
    const { readGlobalConfigRevision, writeGlobalConfigKeys } = await import("../config-writer.js");
    await writeGlobalConfigKeys(
      { webServerAutoStart: action === "install" },
      readGlobalConfigRevision()
    );
    config.initConfig(home);
    let context: HandoverContext | undefined;
    let outcome: Handover = { kind: "none" };
    if (action === "install") {
      const [{ getOrCreateAuthToken, AUTH_HEADER }, { basicAuthHeaders }, { packageVersion }] =
        await Promise.all([
          import("../services/auth-token.js"),
          import("../services/web-auth.js"),
          import("../services/package-version.js"),
        ]);
      context = {
        fetchFn: handover.fetch ?? fetch,
        sleep: handover.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
        url,
        port: config.CONFIG.webServerPort,
        // The web app runs on this machine, so the local token file is enough (plus Basic Auth if enabled).
        headers: {
          ...basicAuthHeaders(config.CONFIG),
          [AUTH_HEADER]: getOrCreateAuthToken(),
        },
        version: handover.version ?? packageVersion(),
      };
      outcome = await negotiateOwner(context);
    }
    const result =
      action === "install"
        ? installWebAutostart({ ...options, start: true })
        : removeWebAutostart({ ...options, start: true });
    console.log(`OMMS login item: ${result.state}`);
    if (context && result.state === "installed") await announceHandover(context, outcome);
    return action === "install" && result.state !== "installed" ? 1 : 0;
  }
  if (action === "status") {
    const status = webAutostartStatus(options);
    const check =
      online ??
      (async () => {
        const { WebServer } = await import("../services/web-server.js");
        return new WebServer({
          port: config.CONFIG.webServerPort,
          host: config.CONFIG.webServerHost,
          enabled: true,
        }).checkServerAvailable();
      });
    console.log(
      JSON.stringify(
        { setting: config.CONFIG.webServerAutoStart, item: status, url, online: await check() },
        null,
        2
      )
    );
    return 0;
  }
  if (!config.CONFIG.webServerEnabled) {
    console.error("OMMS web server is disabled (webServerEnabled is false)");
    return 1;
  }
  const { WebAuth } = await import("../services/web-auth.js");
  const { startWebServer } = await import("../services/web-server.js");
  const server = await startWebServer({
    directory: home,
    port: config.CONFIG.webServerPort,
    host: config.CONFIG.webServerHost,
    enabled: true,
    // Imported into the token table once at start; not read for authorisation.
    apiToken: config.CONFIG.webServerApiToken,
    auth: new WebAuth({
      password: config.CONFIG.webServerAuthPassword,
      username: config.CONFIG.webServerAuthUsername,
    }),
  });
  console.log(`OMMS web app: ${server.getUrl()}`);
  // The Node HTTP adapter unrefs its socket for plugin use. Keep the CLI alive.
  let keeper = setInterval(() => {}, 60_000);
  const stop = () => {
    clearInterval(keeper);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    void server.stop();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  // The page's Stop and Restart buttons reach the same process through this callback.
  const { createPowerAction } = await import("./web-power.js");
  // A restart whose copy failed serves again from this process.
  // Safe to call twice: it replaces the keeper and the signal handlers instead of adding more.
  const resumeServer = async () => {
    clearInterval(keeper);
    keeper = setInterval(() => {}, 60_000);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    await server.start();
  };
  const powerAction = createPowerAction({
    stopServer: async () => {
      clearInterval(keeper);
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      await server.stop();
    },
    resumeServer,
    baseUrl: server.getUrl(),
    loginItem: action === "--login-item",
    autostart: options,
  });
  server.setOnPowerAction(powerAction);
  // The update button installs the npm release and restarts onto it through the launcher.
  const { startWebUpdate } = await import("../services/web-update-runtime.js");
  const { launcherPath } = await import("../services/runtime-record.js");
  const { ommsDir } = await import("../services/runtime-handoff.js");
  const { existsSync } = await import("node:fs");
  // Every restart onto the new copy runs the launcher, the login item's included.
  const canRestart = () => existsSync(launcherPath(ommsDir()));
  server.setWebUpdate(
    startWebUpdate(
      () => powerAction("update"),
      canRestart,
      () => server.powerActionRunning
    )
  );
  // A newer caller asked this web app to give up the port. If the caller's copy
  // never takes it, restart onto the newest copy instead of leaving it empty.
  const { leaveAfterStepAside } = await import("./web-step-aside.js");
  const { log } = await import("../services/logger.js");
  server.setOnStepAside(async () => {
    clearInterval(keeper);
    await server.stop();
    await leaveAfterStepAside({
      ownerAnswers: () => server.checkServerAvailable(),
      restartNewest: () => powerAction("update"),
      resume: resumeServer,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      now: () => Date.now(),
      exit: (code) => process.exit(code),
      log,
    });
  });
  return 0;
}
