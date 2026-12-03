# TDR-099: Login-item self-restart SIGTERM and fast handoff takeover

**Date:** 2026-12-03
**Status:** Accepted
**Deciders:** Aizat Hawari
**Tags:** web-app, update, launchd, handoff, port-ownership

## Context

During the 7.11.0 auto-update, the OMMS web app at `http://127.0.0.1:4747` appeared unreachable when refreshed, and `omms.log` showed two recurring faults across releases:

1. Every login-item auto-update from 5.10.1 through 7.9.0 logged `ERROR OMMS login item restart failed: {"code":"Error"}` within 8 to 26 ms and spawned a duplicate detached web app.
2. When a non-login-item standalone web app auto-updated (`7.9.0` to `7.11.0`), port `4747` went unreachable for about 6 seconds (`15:38:41.5` to `15:38:47.3` UTC), landing refreshes on Chrome's connection-refused page so `web-status.ts` could not auto-reload.

### Root Cause Analysis

1. **Self-restart `SIGTERM` misclassified as failure.** When the running login item called `execFileSync("launchctl", ["kickstart", "-k", "gui/<uid>/io.github.cmdaltctr.omms.web"])` in `src/services/web-autostart.ts`, `launchd` accepted the restart and immediately sent `SIGTERM` to the job's process tree, killing `launchctl` in ~17 ms before `SIGTERM` reached the Node process (~67 ms later). `execFileSync` threw `{ status: null, signal: "SIGTERM" }`. `restartWebAutostart()` logged `{"code":"Error"}` (hiding `status` and `signal`) and returned `false`, so `createPowerAction` fell through to `handOff()` and spawned a second, unmanaged detached copy that raced `launchd`'s restarted login item for port `4747`.
2. **Slow takeover during detached handoff.** `createPowerAction` (`src/cli/web-power.ts`) spawns the replacement with `OMMS_WEB_INSTANCE` before stopping the old server, then sleeps `SPAWN_CHECK_MS` (`1,000 ms`). During that second, the replacement tries to bind port `4747`, hits `EADDRINUSE`, and enters `PortOwnership.startHealthCheckLoop()` (`src/services/web-server/port-ownership.ts`), which waits `5,000 ms` before its first tick plus `500` to `1,500 ms` of random thundering-herd jitter. Once the old process stops serving, port `4747` sits dead for ~6 seconds.
3. **Stale start lock on launcher restarts.** `handOff()` writes the PID of `omms-launch.mjs` into `~/.omms/web-start.lock`, while `WebServer._start()` (`src/services/web-server.ts`) only called `removeStartLockFor(process.pid)` (the child Node PID), leaving the lock on disk until its 20-second expiry.

## Decision

1. **`src/services/web-autostart.ts` and `src/cli/web-power.ts`:** Add `selfRestart?: boolean` to `WebAutostartOptions` and pass `selfRestart: true` when `createPowerAction` restarts its own login item. Treat `status === null | undefined` with `signal === "SIGTERM" | "SIGKILL"` and no errno `code` (so `ETIMEDOUT` still fails) as success when `selfRestart` is `true`, because the supervisor is tearing down this process tree to start the fresh instance. On genuine failures, log `status` and `signal` alongside `code` so errors are diagnosable.
2. **`src/services/web-server/web-control.ts` and `src/services/web-server/port-ownership.ts`:** Export `IS_HANDOFF_INSTANCE` (true when `OMMS_WEB_INSTANCE` holds a UUID at start) and enable a 15-second `fastTakeoverMs` window on `PortOwnership`. During that window the replacement polls every `200 ms`, skips thundering-herd jitter, and stays on the configured port without advancing to a fallback port. Once it binds the port or the 15-second window expires, it reverts to the standard 5-second interval and normal jitter.
3. **`src/services/web-server.ts`:** Also call `removeStartLockFor(process.ppid)` (when `process.ppid > 1`) on binding the port so restarts through `omms-launch.mjs` clear their start lock immediately.

## Consequences

### Positive

- Login-item auto-updates and page restarts no longer spawn duplicate unmanaged processes or log false `OMMS login item restart failed` errors.
- Detached `handOff()` restarts and updates drop port downtime from ~6 seconds to ~200 ms while preserving the spawn-before-stop safety invariant (`web-power-control` spec).
- Genuine `launchctl` or `systemctl` failures now record their numeric exit `status` or `signal`.
- Launcher restarts clean up `~/.omms/web-start.lock` as soon as the new server binds the port.

### Negative

- A handoff replacement whose old owner never releases the port polls `/api/health` locally every `200 ms` for up to 15 seconds before dropping back to `5,000 ms`.

### Neutral

- Outside callers (`om-memory-system web update`) do not set `selfRestart`, so an unexpected `SIGTERM` on their `launchctl` or `systemctl` call still counts as a failure.

## Alternatives Considered

| Option                                                    | Rejected Because                                                                                          |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Stop the old server before spawning the copy in `handOff` | Violates `web-power-control` spec: a broken copy would leave port `4747` empty instead of keeping service |
| Spawn a detached shell wrapper to call `launchctl`        | Adds an extra process and still cannot report real synchronous failures like exit `113` (not loaded)      |
| Shorten the global `PortOwnership` poll interval to 200ms | Increases idle polling across all long-lived waiters; fast polling is only needed during handoff          |

## How to Recognise / Handle This Again

1. After an auto-update, `omms.log` shows `ERROR OMMS login item restart failed` followed within 1 second by a new server and a later `Web server waiter retired`, or a ~6-second gap between `Web app update: installed` and `Web server takeover successful`.
2. Check `launchctl print gui/$(id -u)/io.github.cmdaltctr.omms.web` to confirm whether `launchd` owns the running web app, and check `status`/`signal` on any `OMMS login item restart failed` log line.
3. Run `om-memory-system web update` to put the running web app back under the login item.

## Revisit Triggers

Revisit if macOS or systemd changes how `kickstart -k` / `systemctl restart` signals child processes inside a managed service, or if `HANDOFF_WAIT_MS` changes from 15 seconds.

## References

- `src/services/web-autostart.ts`
- `src/cli/web-power.ts`
- `src/services/web-server/web-control.ts`
- `src/services/web-server/port-ownership.ts`
- `src/services/web-server.ts`
- `tests/web-autostart.test.ts`
- `tests/web-server-ownership.test.ts`
- [TDR-036](./036-restart-waits-for-its-own-copy.md)
- [TDR-072](./072-web-app-handover-left-the-port-empty.md)
