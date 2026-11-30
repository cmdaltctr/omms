import { compareVersions } from "../services/version-compare.js";
import type { GuardedResult } from "../services/global-install.js";

// `om-memory-system web update`: bring the global install to npm `latest`, then
// replace every standalone web app with one fresh web app on the newest copy.
// No process is killed: each web app stops itself after a request.

/** How long the command waits for the fresh web app to answer. */
export const FRESH_WAIT_MS = 15_000;
const POLL_MS = 250;
const REQUEST_TIMEOUT_MS = 2_000;

export interface WebUpdateCommandDeps {
  url: string;
  /** The local token header; the web app runs on this machine. */
  headers: Record<string, string>;
  /** The version this command runs as, the newest copy after the hand-off. */
  version: string;
  fetchFn: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  /** npm `latest`, or null when the registry does not answer. */
  latest: () => Promise<string | null>;
  /** The global install's version from its `package.json`, or null. */
  globalVersion: () => string | null;
  /** The install under the install lock, checked and repaired once. */
  install: (target: string) => Promise<GuardedResult>;
  loginItemInstalled: () => boolean;
  /** Restart the login item through the service manager. False when it cannot. */
  restartLoginItem: () => boolean;
  /** Start a detached web app through the launcher. False when there is nothing to start. */
  startDetached: () => boolean;
  /** Take the start lock. False when another caller holds a fresh one. */
  takeStartLock: () => boolean;
  /** Remove the start lock, only when this process holds it. */
  removeStartLock: () => void;
  writeRetireMarker: (before: number) => void;
  print: (line: string) => void;
  log: (message: string, data: Record<string, unknown>) => void;
}

interface Owner {
  instance: string;
  version: string | null;
}

/** The web app on the port, or null when none answers. */
async function readOwner(deps: WebUpdateCommandDeps): Promise<Owner | null> {
  let instance: string;
  try {
    // Health skips basic auth, so the command finds a web app with basic auth on.
    const health = await deps.fetchFn(`${deps.url}/api/health`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const body = (await health.json()) as { instance?: unknown };
    if (!health.ok || typeof body.instance !== "string") return null;
    instance = body.instance;
  } catch {
    return null;
  }
  try {
    const response = await deps.fetchFn(`${deps.url}/api/web/status`, {
      headers: deps.headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const body = (await response.json()) as { version?: unknown };
    return {
      instance,
      version: response.ok && typeof body.version === "string" ? body.version : null,
    };
  } catch {
    return { instance, version: null };
  }
}

/** Ask the web app on the port to step aside for a replace. True when it agrees. */
async function stepAside(deps: WebUpdateCommandDeps): Promise<boolean> {
  try {
    const reply = await deps.fetchFn(`${deps.url}/api/web/step-aside`, {
      method: "POST",
      headers: { ...deps.headers, "content-type": "application/json" },
      body: JSON.stringify({ version: deps.version, replace: true }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return reply.status === 202;
  } catch {
    return false;
  }
}

/** Run `web update`. Returns the exit code. */
export async function runWebUpdate(deps: WebUpdateCommandDeps): Promise<number> {
  const began = deps.now();
  const record: Record<string, unknown> = { ownVersion: deps.version };
  const finish = (exitCode: number, outcome: string, code: string | null = null) => {
    deps.log("Web app update command", {
      ...record,
      outcome,
      code,
      durationMs: deps.now() - began,
    });
    return exitCode;
  };

  // 1. The global install.
  const latest = await deps.latest();
  const before = deps.globalVersion();
  Object.assign(record, { latest, globalBefore: before });
  if (latest === null) {
    record.npm = "unreachable";
    deps.print("Could not check npm for a release. Replacing the web app anyway.");
  } else if (before === null || (compareVersions(before, latest) ?? 0) <= 0) {
    // On `latest` the guarded install only checks the copy, and runs npm to repair it.
    const current = before === latest;
    record.npm = "ran";
    deps.print(
      current
        ? `Checking the global install (${latest}).`
        : `Installing om-memory-system@${latest} globally (was ${before ?? "not installed"})`
    );
    const { code, missing, npm } = await deps.install(latest);
    const after = deps.globalVersion();
    Object.assign(record, { globalAfter: after }, npm ? { npm } : {}, missing ? { missing } : {});
    const failure = code ?? (after === latest ? null : "version-mismatch");
    if (failure === "install-busy") {
      deps.print(
        "Another OMMS update is installing om-memory-system (install-busy). Wait a few minutes, then run om-memory-system web update again."
      );
      return finish(1, "install-failed", failure);
    }
    if (failure) {
      const detail = missing ? `${failure}, missing ${missing}` : failure;
      deps.print(
        `Global install failed (${detail}). The web app keeps running. Run om-memory-system web update again later.`
      );
      return finish(1, "install-failed", failure);
    }
    deps.print(
      current && npm === "skipped"
        ? `Global install is up to date (${latest}).`
        : `Global install: ${latest}`
    );
  } else {
    // A global install newer than npm `latest` stays as it is.
    record.npm = "skipped";
    deps.print(`Global install is up to date (${before}).`);
  }

  // 2. Replace every standalone web app. Hosts wait while no web app serves.
  // A fresh lock of another caller is left alone, and so is that caller's start.
  if (!deps.takeStartLock()) {
    deps.print(
      "Another start is running (a host start or another web update). Wait a few seconds, then run om-memory-system web update again."
    );
    return finish(1, "lock-held", "lock-held");
  }
  try {
    deps.writeRetireMarker(deps.now());
    const owner = await readOwner(deps);
    record.oldOwner = owner?.version ?? null;
    // A web app before `replace` existed ignores the flag and steps aside only for a newer caller.
    if (owner && !(await stepAside(deps))) {
      const name = owner.version ? `OMMS ${owner.version}` : "Another web app";
      deps.print(
        `${name} holds ${deps.url} and cannot hand it over. Stop that web app (Stop in its power menu, Ctrl+C in its terminal, or quit the session that runs it), then run om-memory-system web update again.`
      );
      return finish(1, "stuck", "stuck");
    }

    // 3. Start one fresh web app on the newest copy.
    const viaLoginItem = deps.loginItemInstalled() && deps.restartLoginItem();
    record.start = viaLoginItem ? "login-item" : "launcher";
    if (!viaLoginItem && !deps.startDetached()) {
      deps.print("No OMMS copy to start. Run om-memory-system web to start the web app.");
      return finish(1, "no-copy", "no-copy");
    }

    // 4. Wait for a web app that is not the old one.
    const askedAside = new Set(owner ? [owner.instance] : []);
    const deadline = deps.now() + FRESH_WAIT_MS;
    while (deps.now() < deadline) {
      const current = await readOwner(deps);
      // A web app that hides its version cannot be told from an old waiter, so keep waiting.
      if (current?.version && !askedAside.has(current.instance)) {
        if ((compareVersions(current.version, deps.version) ?? 0) >= 0) {
          record.served = current.version;
          deps.print(`OMMS web app: ${deps.url} (version ${current.version})`);
          return finish(0, "replaced");
        }
        // An older web app that waited for the port took it before the fresh one.
        askedAside.add(current.instance);
        await stepAside(deps);
      }
      await deps.sleep(POLL_MS);
    }
    deps.print(
      `No web app answered on ${deps.url} within ${FRESH_WAIT_MS / 1000} seconds. Run om-memory-system web status.`
    );
    return finish(1, "no-answer", "no-answer");
  } finally {
    deps.removeStartLock();
  }
}

/** The real network, npm, login item, and launcher. */
export async function productionWebUpdateDeps(options: {
  url: string;
  home: string;
  autostart: import("../services/web-autostart.js").WebAutostartOptions;
}): Promise<WebUpdateCommandDeps> {
  const [
    { spawn },
    { existsSync },
    { join },
    configModule,
    { AUTH_HEADER, getOrCreateAuthToken },
    { basicAuthHeaders },
    { packageVersion },
    { latestNpmVersion },
    { globalCommandVersion },
    { runGlobalInstall },
    { globalInstallProblem, nodeInstallDeps, nodeInstallLock },
    { guardedInstall },
    { restartWebAutostart, webAutostartStatus },
    { launcherPath, recordedCopy },
    { ommsDir },
    { nodeLockFs, processAlive, removeStartLockFor, startLockPath, takeStartLock },
    { writeRetireMarker },
    { log },
  ] = await Promise.all([
    import("node:child_process"),
    import("node:fs"),
    import("node:path"),
    import("../config.js"),
    import("../services/auth-token.js"),
    import("../services/web-auth.js"),
    import("../services/package-version.js"),
    import("../services/update-check.js"),
    import("../services/global-version.js"),
    import("../services/web-update.js"),
    import("../services/web-update-runtime.js"),
    import("../services/global-install.js"),
    import("../services/web-autostart.js"),
    import("../services/runtime-record.js"),
    import("../services/runtime-handoff.js"),
    import("../services/web-ensure.js"),
    import("../services/web-retire.js"),
    import("../services/logger.js"),
  ]);
  const dir = ommsDir(options.home);
  const lockPath = startLockPath(options.home);
  return {
    url: options.url,
    headers: {
      ...basicAuthHeaders(configModule.CONFIG),
      [AUTH_HEADER]: getOrCreateAuthToken(),
    },
    version: packageVersion(),
    fetchFn: fetch,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    latest: () => latestNpmVersion(fetch),
    // npm installs beside this Node.js, so read that install, not the first command on PATH.
    globalVersion: () => globalCommandVersion({ find: () => null }).version,
    install: (target) =>
      guardedInstall(
        {
          lock: nodeInstallLock(options.home),
          globalVersion: () => globalCommandVersion({ find: () => null }).version,
          installProblem: globalInstallProblem,
          install: (version, started) => runGlobalInstall(nodeInstallDeps(), version, started),
        },
        target
      ),
    loginItemInstalled: () => webAutostartStatus(options.autostart).state === "installed",
    restartLoginItem: () => restartWebAutostart(options.autostart),
    startDetached: () => {
      // The launcher picks the newest copy, the global install beside this Node.js included.
      const launcher = launcherPath(dir);
      const copy = recordedCopy(dir);
      const script = existsSync(launcher)
        ? launcher
        : copy
          ? join(copy.root, "dist", "cli", "index.js")
          : null;
      if (!script) return false;
      try {
        spawn(process.execPath, [script, "web"], {
          detached: true,
          stdio: "ignore",
          cwd: options.home,
          windowsHide: true,
        }).unref();
        return true;
      } catch {
        return false;
      }
    },
    takeStartLock: () =>
      takeStartLock({
        lockPath,
        lockFs: nodeLockFs,
        pid: process.pid,
        now: () => Date.now(),
        pidAlive: processAlive,
      }),
    removeStartLock: () => removeStartLockFor(process.pid, lockPath),
    writeRetireMarker: (before) => writeRetireMarker(before, { home: options.home }),
    print: (line) => console.log(line),
    log,
  };
}
