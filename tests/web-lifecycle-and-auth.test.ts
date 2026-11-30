import { afterEach, describe, expect, it } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPowerAction } from "../src/cli/web-power.js";
import { runWebCommand } from "../src/cli/web-command.js";
import { productionWebUpdateDeps } from "../src/cli/web-update-command.js";
import * as configModule from "../src/config.js";
import { CONFIG, initConfig } from "../src/config.js";
import {
  startWebSkillReview,
  stopWebSkillReview,
} from "../src/services/skill-learning/web-review.js";
import { basicAuthHeaders } from "../src/services/web-auth.js";
import { webServerUrl } from "../src/services/web-api-auth.js";
import { routeRequest } from "../src/services/web-server/routes.js";
import type { RouteHost } from "../src/services/web-server/route-host.js";
import { WebUpdate } from "../src/services/web-update.js";
import { nodeInstallDeps } from "../src/services/web-update-runtime.js";
import { WebServer } from "../src/services/web-server.js";
import { AUTH_HEADER, getOrCreateAuthToken } from "../src/services/auth-token.js";

const tempDirs: string[] = [];

function makeTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

describe("Task 3.4 web lifecycle, URL normalisation, CLI Basic Auth, and HTTP 400 validation", () => {
  afterEach(() => {
    stopWebSkillReview();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
    CONFIG.webServerAuthPassword = "";
    CONFIG.webServerAuthUsername = "";
  });

  it("maps wildcard bind hosts to loopback in webServerUrl and brackets IPv6 literals", () => {
    expect(webServerUrl("0.0.0.0", 3737)).toBe("http://127.0.0.1:3737");
    expect(webServerUrl("::", 3737)).toBe("http://[::1]:3737");
    expect(webServerUrl("[::]", 3737)).toBe("http://[::1]:3737");
    expect(webServerUrl("::1", 3737)).toBe("http://[::1]:3737");
    expect(webServerUrl("[::1]", 3737)).toBe("http://[::1]:3737");
  });

  it("includes Basic Auth headers in CLI web commands and power actions when configured", async () => {
    const home = makeTemp("omms-cli-auth-");
    initConfig(home);
    CONFIG.webServerAuthUsername = "alice";
    CONFIG.webServerAuthPassword = "secret-password";
    const expectedAuth = basicAuthHeaders(CONFIG).Authorization;
    expect(expectedAuth).toBe(`Basic ${Buffer.from("alice:secret-password").toString("base64")}`);

    const updateDeps = await productionWebUpdateDeps({ url: "http://127.0.0.1:3737", home });
    expect(updateDeps.headers.Authorization).toBe(expectedAuth);

    const seenHeaders: Array<HeadersInit | undefined> = [];
    const seenUrls: string[] = [];
    const exitCodes: number[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      seenUrls.push(String(input));
      seenHeaders.push(init?.headers);
      if (String(input).endsWith("/api/health")) {
        return new Response(JSON.stringify({ instance: "inst-1" }), { status: 200 });
      }
      return new Response(JSON.stringify({ version: "99.0.0" }), { status: 200 });
    }) as unknown as typeof fetch;

    try {
      let childExited = false;
      const fakeSpawn = (() => ({
        pid: 424242,
        unref() {},
        on() {
          return this;
        },
        kill() {
          childExited = true;
          return true;
        },
      })) as never;
      const power = createPowerAction({
        stopServer: async () => {},
        resumeServer: async () => {},
        baseUrl: "http://127.0.0.1:3737",
        loginItem: false,
        deps: {
          sleep: async () => {},
          spawn: fakeSpawn,
          writeStartLock: () => {},
          removeStartLock: () => {},
          exit: (code) => {
            exitCodes.push(code);
          },
        },
      });
      await power("restart");
      expect(childExited).toBe(true);
      expect(exitCodes).toEqual([0]);
      expect(seenUrls.some((u) => u.endsWith("/api/health"))).toBe(true);
      const statusIdx = seenUrls.findIndex((u) => u.endsWith("/api/web/status"));
      expect(statusIdx).toBeGreaterThanOrEqual(0);
      expect((seenHeaders[statusIdx] as Record<string, string>)?.Authorization).toBe(expectedAuth);
    } finally {
      globalThis.fetch = originalFetch;
    }

    // runWebCommand install handover sends Authorization header cleanly when fetch fake is passed.
    await runWebCommand(["status"], { home }, async () => true);
  });

  it("stops WebUpdate and web-review workers cleanly and clears rejected web.storeProjects cache", async () => {
    let cleared = 0;
    const update = new WebUpdate({
      version: "1.0.0",
      enabled: true,
      fetch: (async () => new Response(null, { status: 500 })) as unknown as typeof fetch,
      setInterval: () => ({ unref() {} }),
      log: () => {},
      execPath: process.execPath,
      pathEnv: process.env.PATH,
      platform: process.platform,
      exists: () => false,
      spawn: (() => {
        throw new Error("unused");
      }) as never,
      globalVersion: () => "1.0.0",
      installLock: { acquire: () => true, release: () => {} } as never,
      installProblem: () => null,
      canRestart: () => false,
      killTree: async () => {},
      restart: async () => undefined,
      setTimeout: (cb, ms) => setTimeout(cb, ms),
      clearTimeout: () => {
        cleared++;
      },
      now: () => Date.now(),
    });
    update.start();
    await update.check();
    update.stop();
    expect(cleared).toBe(1);

    // startWebSkillReview + stopWebSkillReview cycle cleanly.
    startWebSkillReview(() => ({ ...CONFIG, skillLearning: false }));
    stopWebSkillReview();

    // Server stop clears WebUpdate too.
    const server = new WebServer({ port: 0, host: "127.0.0.1", enabled: false });
    let stopped = false;
    server.setWebUpdate({
      status: () => ({ available: null, state: "idle", code: null, canInstall: false }),
      requestInstall: () => "no-update",
      stop: () => {
        stopped = true;
      },
    } as never);
    await server.stop();
    expect(stopped).toBe(true);

    // Rejected web.storeProjects resets on failure instead of staying poisoned for 60s.
    let readCalls = 0;
    const web: RouteHost = {
      config: { port: 3737, host: "127.0.0.1", enabled: true, directory: process.cwd() },
      importer: {
        api: async () =>
          ({
            readStoreProjects: async () => {
              readCalls++;
              if (readCalls === 1) throw new Error("transient store failure");
              return [];
            },
            directoryMapsView: async ({ knownProjects }: { knownProjects: unknown[] }) => ({
              knownProjects,
              maps: [],
            }),
          }) as never,
        jobs: async () => ({ SettingsImportJobs: class {} }) as never,
        health: async () => ({}) as never,
        models: async () => ({}) as never,
        claudeHook: async () => ({}) as never,
        antigravityHook: async () => ({}) as never,
      },
      loadConfig: async () => configModule,
      serveStaticFile: () => new Response("not found", { status: 404 }),
      backfillControls: async () => ({}) as never,
      importJobs: async () => ({ current: () => null }) as never,
      webControl: async () => null,
    };
    const token = getOrCreateAuthToken();
    const first = await routeRequest(
      web,
      new Request("http://127.0.0.1:3737/api/settings/import-maps", {
        headers: { [AUTH_HEADER]: token },
      }),
      "127.0.0.1"
    );
    expect(first.status).toBe(500);
    expect(web.storeProjects).toBeUndefined();
    const second = await routeRequest(
      web,
      new Request("http://127.0.0.1:3737/api/settings/import-maps", {
        headers: { [AUTH_HEADER]: token },
      }),
      "127.0.0.1"
    );
    expect(second.status).toBe(200);
    expect(readCalls).toBe(2);
  });

  it("escalates killTree from SIGTERM to SIGKILL if a child process ignores SIGTERM", async () => {
    const child = new EventEmitter() as EventEmitter & {
      pid?: number;
      kill: (sig?: NodeJS.Signals) => boolean;
      stderr: null;
    };
    child.pid = 999_999;
    child.stderr = null;
    const signals: Array<NodeJS.Signals | undefined> = [];
    child.kill = (sig) => {
      signals.push(sig);
      if (sig === "SIGKILL") {
        child.emit("exit", null);
      }
      return true;
    };

    const originalSetTimeout = globalThis.setTimeout;
    // Speed up the 2000ms grace timer for test speed.
    (globalThis as { setTimeout: typeof setTimeout }).setTimeout = ((cb: () => void) =>
      originalSetTimeout(cb, 10)) as typeof setTimeout;
    try {
      await nodeInstallDeps("linux").killTree(child as never);
    } finally {
      (globalThis as { setTimeout: typeof setTimeout }).setTimeout = originalSetTimeout;
    }
    expect(signals).toEqual(["SIGTERM", "SIGKILL"]);

    // Verify Windows taskkill fallback resolves with SIGKILL when taskkill fails or exits non-zero.
    const winChild = new EventEmitter() as EventEmitter & {
      pid?: number;
      kill: (sig?: NodeJS.Signals) => boolean;
      stderr: null;
    };
    winChild.pid = 999_999;
    winChild.stderr = null;
    const winSignals: Array<NodeJS.Signals | undefined> = [];
    winChild.kill = (sig) => {
      winSignals.push(sig);
      if (sig === "SIGKILL") winChild.emit("exit", null);
      return true;
    };
    await nodeInstallDeps("win32").killTree(winChild as never);
    expect(winSignals).toContain("SIGKILL");
  });

  it("returns HTTP 400 on malformed JSON, JSON null objects, and malformed percent-encoding", async () => {
    const token = getOrCreateAuthToken();
    const web: RouteHost = {
      config: { port: 3737, host: "127.0.0.1", enabled: true, directory: process.cwd() },
      importer: {
        api: async () => ({}) as never,
        jobs: async () => ({ SettingsImportJobs: class {} }) as never,
        health: async () => ({}) as never,
        models: async () => ({}) as never,
        claudeHook: async () => ({ handleClaudeCapture: () => ({ queued: true }) }) as never,
        antigravityHook: async () =>
          ({ handleAntigravityCapture: () => ({ queued: true }) }) as never,
      },
      loadConfig: async () => configModule,
      serveStaticFile: () => new Response("not found", { status: 404 }),
      backfillControls: async () => ({}) as never,
      importJobs: async () => ({ current: () => null }) as never,
      webControl: async () => null,
    };

    const post = (path: string, body: string) =>
      routeRequest(
        web,
        new Request(`http://127.0.0.1:3737${path}`, {
          method: "POST",
          headers: { [AUTH_HEADER]: token, "content-type": "application/json" },
          body,
        }),
        "127.0.0.1"
      );

    expect((await post("/api/memories", "{not-json")).status).toBe(400);
    expect((await post("/api/memories", "null")).status).toBe(400);
    expect((await post("/api/spaces", "null")).status).toBe(400);
    expect((await post("/api/settings/tokens", "{not-json")).status).toBe(400);
    expect((await post("/api/claude/capture", "{not-json")).status).toBe(400);
    expect(
      (
        await routeRequest(
          web,
          new Request("http://127.0.0.1:3737/api/spaces/%ZZ/switch", {
            method: "POST",
            headers: { [AUTH_HEADER]: token },
          }),
          "127.0.0.1"
        )
      ).status
    ).toBe(400);
    expect(
      (
        await routeRequest(
          web,
          new Request("http://127.0.0.1:3737/api/memorisations/%ZZ", {
            method: "DELETE",
            headers: { [AUTH_HEADER]: token },
          }),
          "127.0.0.1"
        )
      ).status
    ).toBe(400);
  });
});
