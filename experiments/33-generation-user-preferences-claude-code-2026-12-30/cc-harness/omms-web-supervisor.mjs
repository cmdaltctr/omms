#!/usr/bin/env node
/**
 * Per-sequence scratch OMMS web server supervisor for Experiment 33 Arm R_cc.
 *
 * Hosts shipped `om-memory-system@7.16.1` (`WebServer` + `startClaudeCodeWorker`)
 * strictly from the installed tarball path (`--pkg-dir`), never from worktree `dist/`.
 * Exposes a tiny loopback control endpoint on `--drain-port`:
 *   GET  /health   -> { ok: true, webPort, drainPort, webUrl }
 *   POST /drain    -> awaits `whenClaudeCaptureIdle()` and returns { ok: true, drainedAt }
 *   POST /shutdown -> stops the web server and exits cleanly.
 */
import http from "node:http";
import { realpathSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    const val = argv[i + 1];
    if (val === undefined || val.startsWith("--")) {
      throw new Error(`Missing value for ${key}`);
    }
    out[key.slice(2)] = val;
    i += 1;
  }
  return out;
}

function assertNotWorktreeDist(pkgDir, repoRoot) {
  if (!repoRoot) return;
  const worktreeDist = resolve(repoRoot, "dist");
  const resolvedPkg = realpathSync(pkgDir);
  if (resolvedPkg === worktreeDist || resolvedPkg.startsWith(worktreeDist + sep)) {
    throw new Error(`Refusing to load worktree dist path: ${resolvedPkg}`);
  }
}

async function waitForWebHealth(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1500) });
      if (resp.ok) return true;
    } catch {
      // Server still binding.
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const pkgDir = resolve(args["pkg-dir"] || "");
  const homeDir = resolve(args.home || process.env.HOME || "");
  const webPort = Number(args["web-port"]);
  const drainPort = Number(args["drain-port"]);
  const repoRoot = args["repo-root"] ? resolve(args["repo-root"]) : "";

  if (!pkgDir || !homeDir || !Number.isInteger(webPort) || !Number.isInteger(drainPort)) {
    throw new Error(
      "Usage: omms-web-supervisor.mjs --pkg-dir <dir> --home <dir> --web-port <n> --drain-port <n> [--repo-root <dir>]"
    );
  }
  assertNotWorktreeDist(pkgDir, repoRoot);

  const distUrl = (relPath) => pathToFileURL(join(pkgDir, "dist", relPath)).href;
  const configMod = await import(distUrl("config.js"));
  configMod.initConfig(homeDir);

  const { registerHookRuntime } = await import(distUrl("services/hooks/hook-runtime.js"));
  const modelSelection = await import(distUrl("importer/model-selection.js"));
  registerHookRuntime({
    getConfig: () => configMod.CONFIG,
    refreshConfigIfChanged: configMod.refreshConfigIfChanged,
    configModule: configMod,
    selectExternalModels: () => Promise.resolve(modelSelection.selectImportModel({})),
  });

  const { WebAuth } = await import(distUrl("services/web-auth.js"));
  const { startWebServer } = await import(distUrl("services/web-server.js"));
  const { startClaudeCodeWorker, whenClaudeCaptureIdle } = await import(
    distUrl("services/hooks/claude-hook-api.js")
  );

  const server = await startWebServer({
    directory: homeDir,
    port: webPort,
    host: "127.0.0.1",
    enabled: true,
    apiToken: configMod.CONFIG.webServerApiToken,
    auth: new WebAuth({
      password: configMod.CONFIG.webServerAuthPassword,
      username: configMod.CONFIG.webServerAuthUsername,
    }),
  });
  startClaudeCodeWorker();

  const webUrl = server.getUrl();
  const healthy = await waitForWebHealth(webUrl);
  if (!healthy) {
    await server.stop();
    throw new Error(`OMMS web server did not become healthy at ${webUrl}/api/health`);
  }

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await whenClaudeCaptureIdle();
    } catch {
      // Best-effort drain on exit.
    }
    try {
      await server.stop();
    } catch {
      // Best-effort server stop.
    }
    controlServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };

  const controlServer = http.createServer(async (req, res) => {
    const sendJson = (code, payload) => {
      const body = JSON.stringify(payload);
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body),
      });
      res.end(body);
    };

    try {
      if (req.method === "GET" && req.url === "/health") {
        sendJson(200, { ok: true, webPort, drainPort, webUrl });
        return;
      }
      if (req.method === "POST" && req.url === "/drain") {
        await whenClaudeCaptureIdle();
        sendJson(200, { ok: true, drainedAt: new Date().toISOString() });
        return;
      }
      if (req.method === "POST" && req.url === "/shutdown") {
        sendJson(200, { ok: true, stopping: true });
        void shutdown();
        return;
      }
      sendJson(404, { ok: false, error: "not_found" });
    } catch (err) {
      sendJson(500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  await new Promise((resolveListen, rejectListen) => {
    controlServer.once("error", rejectListen);
    controlServer.listen(drainPort, "127.0.0.1", () => resolveListen());
  });

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
  const keeper = setInterval(() => {}, 60_000);
  controlServer.once("close", () => clearInterval(keeper));

  process.stdout.write(
    `${JSON.stringify({ ready: true, webPort, drainPort, webUrl })}\n`
  );
}

main().catch((err) => {
  process.stderr.write(`omms-web-supervisor error: ${err instanceof Error ? err.stack || err.message : String(err)}\n`);
  process.exit(1);
});
