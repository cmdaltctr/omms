import { posix, win32 } from "node:path";
import { guardedInstall, type InstallLock } from "./global-install.js";
import type { LogLevel } from "./logger.js";
import { availableUpdate, latestNpmVersion } from "./update-check.js";
import { compareVersions } from "./version-compare.js";

// The web app's npm release check. It reads npm `latest` at start, every 10
// minutes, and when an open page reads the status and the last check is over a
// minute old. It keeps the result in memory for `GET /api/web/status`. It imports
// no host adapter and no config, so tests pass every input.

export const UPDATE_CHECK_INTERVAL_MS = 10 * 60 * 1000;
/** An open page triggers a new check once the last one is this old. */
export const STATUS_RECHECK_AFTER_MS = 60 * 1000;
/** An install that takes longer is stopped, and the web app keeps serving. */
export const INSTALL_TIMEOUT_MS = 5 * 60 * 1000;
/** An automatic start waits this long after a failed automatic install. */
export const AUTO_RETRY_AFTER_MS = 30 * 60 * 1000;
/** Only a plain release reaches the npm arguments; the value comes from the registry. */
const PLAIN_VERSION = /^\d+\.\d+\.\d+$/;
/** Enough of npm's error stream to find a code; the rest is dropped. */
const ERROR_TAIL_BYTES = 64 * 1024;

export type UpdateState = "idle" | "installing" | "restarting" | "failed";

/** The `update` field of `GET /api/web/status`. */
export interface UpdateStatus {
  /** The newer release on npm, or null. */
  available: string | null;
  state: UpdateState;
  /** The failure code while `state` is `failed`. */
  code: string | null;
  /** True when this web app can install the release itself. */
  canInstall: boolean;
}

export interface WebUpdateDeps {
  /** The running version. */
  version: string;
  /** False when `OMMS_DISABLE_UPDATE_CHECK` is `1`. */
  enabled: boolean;
  fetch: typeof fetch;
  setInterval: (callback: () => void, ms: number) => { unref?: () => void };
  log: (message: string, data: Record<string, unknown>, level?: LogLevel) => void;
  /** The runtime of this web app; npm must sit beside it. */
  execPath: string;
  /** This process's PATH; npm gets the folder of `execPath` in front of it. */
  pathEnv: string | undefined;
  platform: NodeJS.Platform;
  exists: (path: string) => boolean;
  spawn: (
    command: string,
    args: string[],
    options: { shell: boolean; path?: string }
  ) => InstallChild;
  /** The version of the global install (also read before npm runs), or null. */
  globalVersion: () => string | null;
  /** The lock that lets one `npm install -g` run at a time on this machine. */
  installLock: InstallLock;
  /** The install check of the global install: a missing part, or null when complete. */
  installProblem: () => string | null;
  /** False when no restart could serve the new copy, such as a missing launcher. Checked before npm runs. */
  canRestart: () => boolean;
  /** True while a Stop or Restart runs; the automatic start stays quiet then. */
  autoBlocked?: () => boolean;
  /** Stop npm and its children. On Windows the shell wrapper alone would leave npm running. */
  killTree: (child: InstallChild) => Promise<void>;
  /** Restart onto the newest copy. Returns a failure code when this web app keeps serving. */
  restart: () => Promise<string | undefined>;
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  now: () => number;
}

/** The parts of a child process the install runner uses. */
export interface InstallChild {
  pid?: number;
  stderr: { on(event: "data", listener: (chunk: Buffer | string) => void): unknown } | null;
  on(event: "error", listener: () => void): unknown;
  on(event: "exit", listener: (code: number | null) => void): unknown;
  kill(signal?: NodeJS.Signals): boolean;
}

export type InstallRequest = "accepted" | "no-update" | "cannot-install";

/** A failure code from npm's error stream. The text itself never leaves this function. */
export function npmFailureCode(errorText: string): string {
  if (/\b(EACCES|EPERM)\b/.test(errorText)) return "permission";
  if (/\b(ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN)\b/.test(errorText)) return "network";
  return "npm-exit";
}

export class WebUpdate {
  private available: string | null = null;
  private state: UpdateState = "idle";
  private code: string | null = null;
  private started = false;
  private lastCheck = -Infinity;
  private checking: Promise<void> | null = null;
  private autoRetryAt = -Infinity;
  private autoAttempt = false;
  private pollTimer: { unref?: () => void } | undefined;

  constructor(private readonly deps: WebUpdateDeps) {}

  /** Check now, then every 10 minutes. A second call does nothing. */
  start(): void {
    if (this.started || !this.deps.enabled) return;
    this.started = true;
    void this.check();
    this.pollTimer = this.deps.setInterval(() => void this.check(), UPDATE_CHECK_INTERVAL_MS);
    this.pollTimer.unref?.();
  }

  /** Stop polling for updates. */
  stop(): void {
    if (this.pollTimer !== undefined) {
      clearInterval(this.pollTimer as ReturnType<typeof setInterval>);
      this.deps.clearTimeout(this.pollTimer);
      this.pollTimer = undefined;
    }
    this.started = false;
  }

  /** Read npm `latest`. A failed read keeps the last result. Calls during a read share it. */
  check(): Promise<void> {
    if (!this.deps.enabled) return Promise.resolve();
    this.checking ??= this.read().finally(() => (this.checking = null));
    return this.checking;
  }

  private async read(): Promise<void> {
    this.lastCheck = this.deps.now();
    const latest = await latestNpmVersion(this.deps.fetch);
    if (latest === null) {
      this.deps.log("Web app update check failed", { code: "unreachable" }, "error");
      return;
    }
    this.available = availableUpdate(this.installedVersion(), latest);
    this.maybeAutoInstall();
  }

  /**
   * The older of the running copy and the global install. A web app can run from a
   * host's cache copy that is already current while the global install stays behind.
   */
  private installedVersion(): string {
    const global = this.deps.globalVersion();
    return global !== null && compareVersions(global, this.deps.version) === -1
      ? global
      : this.deps.version;
  }

  /** Start the install the Update button starts, once a check found a release. */
  private maybeAutoInstall(): void {
    if (this.state === "installing" || this.state === "restarting") return;
    if (!this.available) return;
    if (this.deps.now() < this.autoRetryAt) return;
    // A check can finish while a Stop or Restart runs; the manual route has the same gate.
    if (this.deps.autoBlocked?.()) return;
    if (!this.canInstall()) return;
    if (this.requestInstall() !== "accepted") return;
    this.autoAttempt = true;
    this.deps.log("Web app auto-update started", { from: this.deps.version, to: this.available });
  }

  status(): UpdateStatus {
    // An open page polls the status, so a release shows within about a minute.
    if (this.deps.now() - this.lastCheck > STATUS_RECHECK_AFTER_MS) void this.check();
    return {
      available: this.available,
      state: this.state,
      code: this.code,
      canInstall: this.canInstall(),
    };
  }

  private canInstall(): boolean {
    return this.deps.exists(npmBesideRuntime(this.deps)) && this.deps.canRestart();
  }

  /** Start the install and the restart. A request while one runs joins it. */
  requestInstall(): InstallRequest {
    if (this.state === "installing" || this.state === "restarting") return "accepted";
    if (!this.available) return "no-update";
    if (!this.canInstall()) return "cannot-install";
    this.autoAttempt = false;
    this.state = "installing";
    this.code = null;
    void this.install(this.available);
    return "accepted";
  }

  private async install(target: string): Promise<void> {
    const began = this.deps.now();
    // `npm` and `missing` are absent unless set; `missing` is a dependency name, never a path.
    const record = (
      outcome: string,
      code: string | null,
      extra: { exitCode?: number | null; npm?: string; missing?: string } = {}
    ) =>
      this.deps.log("Web app update", {
        outcome,
        code,
        from: this.deps.version,
        to: target,
        ...extra,
        durationMs: this.deps.now() - began,
      });
    const fail = (code: string, extra: { exitCode?: number | null; missing?: string } = {}) => {
      this.state = "failed";
      this.code = code;
      // Only an automatic start waits before trying again; the button always works.
      if (this.autoAttempt) this.autoRetryAt = this.deps.now() + AUTO_RETRY_AFTER_MS;
      record("failed", code, extra);
    };
    const result = await guardedInstall(
      {
        lock: this.deps.installLock,
        globalVersion: this.deps.globalVersion,
        installProblem: this.deps.installProblem,
        install: (version, started) => runGlobalInstall(this.deps, version, started),
      },
      target
    );
    const { code, exitCode, npm, missing } = result;
    if (code === "install-busy" && this.autoAttempt) {
      // Another install runs; the next check in 10 minutes tries again.
      this.state = "idle";
      return record("busy", code);
    }
    if (code) return fail(code, { exitCode, missing });
    this.state = "restarting";
    record("installed", null, { exitCode, npm, missing });
    const restartCode = await this.deps.restart();
    // The restart exits this process on success, so a return means it kept serving.
    if (restartCode) fail(restartCode);
    else this.state = "idle";
  }
}

/** The parts of the update deps that run npm. */
export type InstallDeps = Pick<
  WebUpdateDeps,
  "execPath" | "pathEnv" | "platform" | "spawn" | "killTree" | "setTimeout" | "clearTimeout"
>;

/** A failure code, or null when npm exited with code 0. */
export interface InstallResult {
  code: string | null;
  exitCode?: number | null;
}

/** The npm that installs into the prefix the launcher reads. */
export function npmBesideRuntime(deps: Pick<WebUpdateDeps, "execPath" | "platform">): string {
  // Path rules follow the target platform, not the machine that runs this code.
  const path = deps.platform === "win32" ? win32 : posix;
  const name = deps.platform === "win32" ? "npm.cmd" : "npm";
  return path.join(path.dirname(deps.execPath), name);
}

/**
 * The PATH for npm. npm starts with `#!/usr/bin/env node`, and a login item's PATH
 * (`/usr/bin:/bin:/usr/sbin:/sbin` on macOS) has no node, so npm would exit with 127.
 * Windows needs nothing: `npm.cmd` runs the node.exe beside itself.
 */
export function npmSearchPath(
  deps: Pick<WebUpdateDeps, "execPath" | "pathEnv" | "platform">
): string | undefined {
  if (deps.platform === "win32") return undefined;
  const bin = posix.dirname(deps.execPath);
  return deps.pathEnv ? `${bin}${posix.delimiter}${deps.pathEnv}` : bin;
}

/**
 * Run `npm install -g om-memory-system@<target>` and stop it after 5 minutes.
 * The web app's update button and `web update` share it.
 */
export function runGlobalInstall(
  deps: InstallDeps,
  target: string,
  started?: (npmPid: number) => void
): Promise<InstallResult> {
  if (!PLAIN_VERSION.test(target)) return Promise.resolve({ code: "bad-version" });
  return new Promise((resolve) => {
    let child: InstallChild;
    try {
      // Windows runs `npm.cmd` only through a shell, which splits an unquoted path at a
      // space (`C:\\Program Files`). The arguments are fixed and the version is checked.
      const windows = deps.platform === "win32";
      const command = windows ? `"${npmBesideRuntime(deps)}"` : npmBesideRuntime(deps);
      child = deps.spawn(command, ["install", "-g", `om-memory-system@${target}`], {
        shell: windows,
        path: npmSearchPath(deps),
      });
    } catch {
      resolve({ code: "spawn-error" });
      return;
    }
    // The install lock names npm, so a caller that exits mid-install leaves no lock that looks dead.
    if (child.pid) started?.(child.pid);
    let errorText = "";
    let done = false;
    const finish = (result: InstallResult) => {
      if (done) return;
      done = true;
      deps.clearTimeout(timer);
      resolve(result);
    };
    let timedOut = false;
    const timer = deps.setTimeout(() => {
      timedOut = true;
      // Keep the update running until npm has stopped, so nothing else touches the install.
      void deps
        .killTree(child)
        .catch(() => undefined)
        .then(() => finish({ code: "timeout" }));
    }, INSTALL_TIMEOUT_MS);
    child.stderr?.on("data", (chunk) => {
      errorText = (errorText + String(chunk)).slice(-ERROR_TAIL_BYTES);
    });
    child.on("error", () => finish({ code: "spawn-error" }));
    child.on("exit", (exitCode) => {
      // After a timeout the tree is still stopping; the timeout path reports it.
      if (timedOut) return;
      finish({ code: exitCode === 0 ? null : npmFailureCode(errorText), exitCode });
    });
  });
}
