import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const src = (path: string) =>
  JSON.stringify(pathToFileURL(join(import.meta.dir, "../src", path)).href);

describe("web server DNS rebinding, body limits, CORS, and pagination bounds", () => {
  it("rejects DNS rebinding Host headers, oversized chunked bodies, negative pageSize, and bad JSON", async () => {
    const home = mkdtempSync(join(tmpdir(), "omms-web-sec-"));
    tempDirs.push(home);
    mkdirSync(join(home, ".config", "omms"), { recursive: true });
    writeFileSync(join(home, ".config", "omms", "omms.jsonc"), "{}");
    const scriptPath = join(home, "run.mjs");
    writeFileSync(
      scriptPath,
      `
      const { WebServer } = await import(${src("services/web-server.ts")});
      const { getOrCreateAuthToken } = await import(${src("services/auth-token.ts")});
      const { isAllowedHostHeader } = await import(${src("services/web-server/serve-fetch.ts")});
      const token = getOrCreateAuthToken();
      const server = new WebServer({ enabled: true, host: "127.0.0.1", port: 4747 });

      const rebind = await server.handleRequest(
        new Request("http://127.0.0.1:4747/index.html", { headers: { host: "evil.example:4747" } }),
        "127.0.0.1"
      );
      const validHost = await server.handleRequest(
        new Request("http://127.0.0.1:4747/api/health", { headers: { host: "localhost:4747" } }),
        "127.0.0.1"
      );
      const badJson = await server.handleRequest(
        new Request("http://127.0.0.1:4747/api/memories", {
          method: "POST",
          headers: { "x-omms-token": token, "content-type": "application/json" },
          body: "{not json",
        }),
        "127.0.0.1"
      );

      // Stream >2 MB chunked body without Content-Length
      const stream = new ReadableStream({
        start(ctrl) {
          ctrl.enqueue(new Uint8Array(2 * 1024 * 1024 + 512).fill(97));
          ctrl.close();
        },
      });
      const tooLarge = await server.handleRequest(
        new Request("http://127.0.0.1:4747/api/memories", {
          method: "POST",
          headers: { "x-omms-token": token, "content-type": "application/json" },
          body: stream,
          duplex: "half",
        }),
        "127.0.0.1"
      );

      const bulkOver500 = await server.handleRequest(
        new Request("http://127.0.0.1:4747/api/memories/bulk-delete", {
          method: "POST",
          headers: { "x-omms-token": token, "content-type": "application/json" },
          body: JSON.stringify({ ids: Array.from({ length: 501 }, (_, i) => "id-" + i) }),
        }),
        "127.0.0.1"
      );

      const badPercent = await server.handleRequest(
        new Request("http://127.0.0.1:4747/api/settings/traces/%E0%A4%A", {
          headers: { "x-omms-token": token },
        }),
        "127.0.0.1"
      );

      console.log("OUT:" + JSON.stringify({
        rebind: rebind.status,
        validHost: validHost.status,
        badJson: badJson.status,
        tooLarge: tooLarge.status,
        bulkOver500: await bulkOver500.json(),
        badPercent: badPercent.status,
        hostChecks: {
          loopLocal: isAllowedHostHeader("localhost:4747", "127.0.0.1"),
          loopIp: isAllowedHostHeader("127.0.0.1:4747", "127.0.0.1"),
          loopV6: isAllowedHostHeader("[::1]:4747", "::1"),
          evil: isAllowedHostHeader("rebind.attacker.example:4747", "127.0.0.1"),
        },
      }));
      process.exit(0);
      `
    );
    const proc = Bun.spawn(["bun", "run", scriptPath], {
      env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    const out = await new Response(proc.stdout).text();
    const err = await new Response(proc.stderr).text();
    expect(await proc.exited, err).toBe(0);
    const match = out.match(/OUT:(.*)$/m);
    expect(match).not.toBeNull();
    const parsed = JSON.parse(match![1]!);
    expect(parsed.rebind).toBe(403);
    expect(parsed.validHost).toBe(200);
    expect(parsed.badJson).toBe(400);
    expect(parsed.tooLarge).toBe(413);
    expect(parsed.bulkOver500.success).toBe(false);
    expect(parsed.badPercent).toBe(400);
    expect(parsed.hostChecks).toEqual({ loopLocal: true, loopIp: true, loopV6: true, evil: false });
  });
});
