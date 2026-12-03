import { afterEach, describe, expect, it } from "bun:test";
import { createServer } from "node:net";
import { packageVersion } from "../src/services/package-version.js";
import { WebServer } from "../src/services/web-server.js";

// Pins two port-ownership paths that other tests reach only through child
// processes: a busy port makes the web server a waiter, and a standalone
// waiter retires when the owner runs a newer version.

const originalFetch = globalThis.fetch;
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  globalThis.fetch = originalFetch;
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as { port: number };
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

type Internals = { healthCheckInterval: NodeJS.Timeout | null; waiterTick(): Promise<void> };

describe("port ownership", () => {
  it("waits for the port instead of failing when another process holds it", async () => {
    const port = await freePort();
    const holder = Bun.serve({ port, hostname: "127.0.0.1", fetch: () => new Response("busy") });
    cleanups.push(() => holder.stop(true));
    const server = new WebServer({ enabled: true, host: "127.0.0.1", port });
    cleanups.push(() => server.stop());

    await server.start();

    expect(server.isServerOwner()).toBe(false);
    expect(server.isRunning()).toBe(false);
    expect((server as unknown as Internals).healthCheckInterval).not.toBeNull();
    await server.stop();
    expect((server as unknown as Internals).healthCheckInterval).toBeNull();
  });
});

describe("takeover failure count", () => {
  it("clears the count when the owner answers the first health check", async () => {
    const server = new WebServer({ enabled: true, host: "127.0.0.1", port: 4747 });
    cleanups.push(() => server.stop());
    const internals = server as unknown as Internals & {
      takeoverFailures: number;
      attemptTakeover(): Promise<void>;
      _start(): Promise<void>;
    };
    // Two takeovers failed while the owner was slow, then the owner answered again.
    internals.takeoverFailures = 2;
    server.checkServerAvailable = async () => true;
    await internals.waiterTick.call(server);

    // A later, unrelated failed takeover must count from zero, not move to the next port.
    server.checkServerAvailable = async () => false;
    internals._start = async () => {
      throw new Error("EADDRINUSE");
    };
    await internals.attemptTakeover.call(server);
    expect(server.getUrl()).toBe("http://127.0.0.1:4747");
    expect(internals.takeoverFailures).toBe(1);
  });
});

describe("waiter retirement", () => {
  function waiter(ownerVersion: string) {
    const asked: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      asked.push(new URL(String(input)).pathname);
      return Response.json({ version: ownerVersion });
    }) as unknown as typeof fetch;
    const server = new WebServer({
      enabled: true,
      host: "127.0.0.1",
      port: 4747,
      readRetireMarker: () => null,
    });
    server.checkServerAvailable = async () => true;
    let retired = 0;
    server.setOnStepAside(() => {
      retired += 1;
    });
    const tick = (server as unknown as Internals).waiterTick.bind(server);
    return { tick, asked, retired: () => retired };
  }

  it("retires a standalone waiter when the owner is newer", async () => {
    const { tick, asked, retired } = waiter("999.0.0");
    await tick();
    expect(asked).toEqual(["/api/web/status"]);
    expect(retired()).toBe(1);
  });

  it("keeps a standalone waiter when the owner runs the same version", async () => {
    const { tick, retired } = waiter(packageVersion());
    await tick();
    expect(retired()).toBe(0);
  });
});

describe("waiter retirement behind Basic Auth", () => {
  it("reads a newer owner's version with its own Basic Auth credentials", async () => {
    const { WebAuth } = await import("../src/services/web-auth.js");
    const ownerAuth = new WebAuth({ password: "shared-pass", username: "me" });
    // The owner answers the status route only when Basic Auth passes, as the router does.
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(String(input), init);
      const path = new URL(req.url).pathname;
      const check = ownerAuth.check(req, path);
      if (!check.ok) return check.response!;
      return Response.json({ version: "999.0.0" });
    }) as unknown as typeof fetch;
    const server = new WebServer({
      enabled: true,
      host: "127.0.0.1",
      port: 4747,
      auth: new WebAuth({ password: "shared-pass", username: "me" }),
      readRetireMarker: () => null,
    });
    server.checkServerAvailable = async () => true;
    let retired = 0;
    server.setOnStepAside(() => {
      retired += 1;
    });
    await (server as unknown as Internals).waiterTick.call(server);
    expect(retired).toBe(1);
  });
});

describe("takeover after stop", () => {
  it("does not bind the port when stop() runs during the jitter wait", async () => {
    const port = await freePort();
    const server = new WebServer({ enabled: true, host: "127.0.0.1", port });
    cleanups.push(() => server.stop());
    server.checkServerAvailable = async () => false;
    const takeover = (
      server as unknown as { attemptTakeover(): Promise<void> }
    ).attemptTakeover.call(server);
    await server.stop();
    await takeover;
    expect(server.isServerOwner()).toBe(false);
    expect(server.isRunning()).toBe(false);
  });
});

describe("last fallback port", () => {
  it("tries a third bind on the last port before it gives up", async () => {
    const port = await freePort();
    const holder = Bun.serve({ port, hostname: "127.0.0.1", fetch: () => new Response("busy") });
    const originalRandom = Math.random;
    Math.random = () => 0;
    cleanups.push(() => {
      Math.random = originalRandom;
      holder.stop(true);
    });
    const server = new WebServer({ enabled: true, host: "127.0.0.1", port });
    cleanups.push(() => server.stop());
    let exhausted = 0;
    server.setOnPortsExhaustedCallback(() => {
      exhausted += 1;
    });
    server.checkServerAvailable = async () => false;
    // Collapse the candidate range so this port is the last one.
    (server as unknown as { maxFallbackPort: number }).maxFallbackPort = port;
    const attempt = (
      server as unknown as { attemptTakeover(): Promise<void> }
    ).attemptTakeover.bind(server);
    await attempt();
    await attempt();
    expect(server.isServerOwner()).toBe(false);
    // The dead socket clears before the third attempt, so its bind succeeds.
    holder.stop(true);
    await attempt();
    expect(exhausted).toBe(0);
    expect(server.isServerOwner()).toBe(true);
  });
});

describe("fast handoff takeover", () => {
  it("takes over quickly without waiting 5 seconds when configured for handoff", async () => {
    const port = await freePort();
    const holder = Bun.serve({ port, hostname: "127.0.0.1", fetch: () => new Response("busy") });
    cleanups.push(() => holder.stop(true));
    const server = new WebServer({
      enabled: true,
      host: "127.0.0.1",
      port,
      fastTakeoverMs: 5_000,
    });
    cleanups.push(() => server.stop());

    await server.start();
    expect(server.isServerOwner()).toBe(false);

    const releasedAt = Date.now();
    holder.stop(true);
    const deadline = Date.now() + 1_500;
    while (!server.isServerOwner() && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(server.isServerOwner()).toBe(true);
    expect(Date.now() - releasedAt).toBeLessThan(1_500);
  });

  it("drops back to the 5-second cadence after the fast handoff window expires", async () => {
    const server = new WebServer({
      enabled: true,
      host: "127.0.0.1",
      port: 4747,
      fastTakeoverMs: 1_000,
    });
    cleanups.push(() => server.stop());
    const internals = server as unknown as Internals & {
      fastTakeoverUntil: number;
      healthCheckIntervalMs: number;
      startHealthCheckLoop(): void;
    };
    internals.startHealthCheckLoop.call(server);
    expect(internals.healthCheckIntervalMs).toBe(200);

    // Expire the fast window while the owner still answers.
    internals.fastTakeoverUntil = Date.now() - 1;
    server.checkServerAvailable = async () => true;
    await internals.waiterTick.call(server);
    expect(internals.healthCheckIntervalMs).toBe(5_000);
  });

  it("removes a start lock held by the launcher parent PID when taking ownership", async () => {
    if (process.ppid <= 1) return;
    const { existsSync } = await import("node:fs");
    const { nodeLockFs, startLockPath } = await import("../src/services/web-ensure.js");
    const lockFile = startLockPath();
    nodeLockFs.replace(lockFile, JSON.stringify({ pid: process.ppid, at: Date.now() }));
    cleanups.push(() => nodeLockFs.remove(lockFile));

    const port = await freePort();
    const server = new WebServer({ enabled: true, host: "127.0.0.1", port });
    cleanups.push(() => server.stop());
    await server.start();
    expect(server.isServerOwner()).toBe(true);

    const deadline = Date.now() + 1_500;
    while (existsSync(lockFile) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(existsSync(lockFile)).toBe(false);
  });
});
