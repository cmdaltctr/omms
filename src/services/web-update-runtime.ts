import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileInstallLock, installLockPath, type InstallLock } from "./global-install.js";
import { globalCommandVersion } from "./global-version.js";
import { installProblem } from "./install-check.js";
import { log } from "./logger.js";
import { packageVersion } from "./package-version.js";
import { nodeLockFs, processAlive } from "./web-ensure.js";
import { WebUpdate, type InstallChild, type InstallDeps } from "./web-update.js";

/** The npm check and installer of a standalone web app, with the real process, npm, and clock. */
export function startWebUpdate(
  restart: () => Promise<string | undefined>,
  canRestart: () => boolean,
  autoBlocked?: () => boolean
): WebUpdate {
  const update = new WebUpdate({
    version: packageVersion(),
    enabled: process.env.OMMS_DISABLE_UPDATE_CHECK !== "1",
    fetch,
    setInterval: (callback, ms) => setInterval(callback, ms),
    log,
    ...nodeInstallDeps(),
    exists: existsSync,
    // npm installs beside this Node.js, so read that install, not the first command on PATH.
    globalVersion: () => globalCommandVersion({ find: () => null }).version,
    installLock: nodeInstallLock(),
    installProblem: globalInstallProblem,
    restart,
    canRestart,
    autoBlocked,
    now: () => Date.now(),
  });
  update.start();
  return update;
}

/** The real install lock at `~/.omms/global-install.lock`, shared by the update button and `web update`. */
export function nodeInstallLock(home?: string): InstallLock {
  return fileInstallLock({
    lockPath: installLockPath(home),
    lockFs: nodeLockFs,
    pid: process.pid,
    now: () => Date.now(),
    pidAlive: processAlive,
  });
}

/** The install check of the global install beside this Node.js. */
export function globalInstallProblem(): string | null {
  const folder = globalCommandVersion({ find: () => null }).path;
  return folder ? installProblem(folder) : "package.json";
}

/** The real npm process, shared by the update button and `web update`. */
const KILL_GRACE_MS = 2_000;

export function nodeInstallDeps(platform: NodeJS.Platform = process.platform): InstallDeps {
  return {
    execPath: process.execPath,
    pathEnv: process.env.PATH,
    platform,
    spawn: (command, args, options) =>
      spawn(command, args, {
        shell: options.shell,
        env: options.path === undefined ? undefined : { ...process.env, PATH: options.path },
        stdio: ["ignore", "ignore", "pipe"],
        windowsHide: true,
      }) as InstallChild,
    // Resolves once npm has stopped. `taskkill /T` also stops npm under the cmd.exe
    // wrapper that `shell: true` starts; falls back to SIGKILL if SIGTERM is ignored.
    killTree: (child) =>
      new Promise<void>((resolve) => {
        let settled = false;
        let killTimer: ReturnType<typeof setTimeout> | undefined;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (killTimer !== undefined) clearTimeout(killTimer);
          resolve();
        };
        const forceKill = () => {
          try {
            child.kill("SIGKILL");
          } catch {
            // Child may already be gone.
          }
        };
        child.on("exit", finish);
        child.on("error", finish);
        if (platform === "win32" && child.pid) {
          const killer = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
            stdio: "ignore",
            windowsHide: true,
          });
          killer.on("error", forceKill);
          killer.on("exit", (code) => {
            if (code !== 0) forceKill();
          });
          killTimer = setTimeout(forceKill, KILL_GRACE_MS);
          killTimer.unref?.();
        } else {
          child.kill("SIGTERM");
          killTimer = setTimeout(forceKill, KILL_GRACE_MS);
          killTimer.unref?.();
        }
      }),
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
}
