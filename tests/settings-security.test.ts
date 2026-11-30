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

async function runScenario(body: string, globalConfig = "{}") {
  const home = mkdtempSync(join(tmpdir(), "omms-sec-routes-"));
  tempDirs.push(home);
  mkdirSync(join(home, ".config", "omms"), { recursive: true });
  writeFileSync(join(home, ".config", "omms", "omms.jsonc"), globalConfig);
  const scriptPath = join(home, "run.mjs");
  writeFileSync(
    scriptPath,
    `
    const { WebServer } = await import(${src("services/web-server.ts")});
    const { getOrCreateAuthToken } = await import(${src("services/auth-token.ts")});
    const { importConfigApiToken } = await import(${src("services/api-tokens.ts")});
    importConfigApiToken("remote-api-token");
    const token = getOrCreateAuthToken();
    const out = await (async () => { ${body} })();
    console.log("OUT:" + JSON.stringify(out));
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
  if (!match) throw new Error(out + err);
  return JSON.parse(match[1]!);
}

describe("settings endpoints security gates", () => {
  it("blocks remote external-api/test, foreign-origin key theft, web-password key overwrite, imports validate, and remote host-level PATCH", async () => {
    const res = await runScenario(
      `
      const { writeFileSync, mkdirSync, readFileSync } = await import("node:fs");
      const { join } = await import("node:path");
      mkdirSync(join(process.env.HOME, ".config", "omms", "secrets"), { recursive: true });
      const pwFile = join(process.env.HOME, ".config", "omms", "secrets", "web-password.key");
      writeFileSync(pwFile, "original-password");

      const seenAuth = [];
      const fake = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(req) {
        seenAuth.push(req.headers.get("authorization") ?? "");
        return new Response("ok", { status: 401 });
      } });
      const foreignUrl = "http://127.0.0.1:" + fake.port + "/v1";

      const server = new WebServer({ enabled: true, host: "0.0.0.0", port: 4747, apiToken: "remote-api-token" });
      const json = { "content-type": "application/json", authorization: "Bearer remote-api-token" };
      const localJson = { "content-type": "application/json", "x-omms-token": token, authorization: "Bearer remote-api-token" };

      const remoteTest = await server.handleRequest(new Request("http://127.0.0.1:4747/api/settings/external-api/test", {
        method: "POST", headers: json, body: JSON.stringify({ url: foreignUrl })
      }), "203.0.113.5");

      const localForeignUrlTest = await server.handleRequest(new Request("http://127.0.0.1:4747/api/settings/external-api/test", {
        method: "POST", headers: localJson, body: JSON.stringify({ provider: "openai-chat", url: foreignUrl, model: "m" })
      }), "127.0.0.1");

      const localPwOverwrite = await server.handleRequest(new Request("http://127.0.0.1:4747/api/settings/external-api/key", {
        method: "POST", headers: localJson, body: JSON.stringify({ source: "paste", name: "web-password", value: "evil", replace: true, revision: "r" })
      }), "127.0.0.1");

      const remoteKey = await server.handleRequest(new Request("http://127.0.0.1:4747/api/settings/external-api/key", {
        method: "POST", headers: json, body: JSON.stringify({ source: "file", path: "/etc/passwd", revision: "r" })
      }), "203.0.113.5");

      const remoteValidate = await server.handleRequest(new Request("http://127.0.0.1:4747/api/settings/imports/sources/validate", {
        method: "POST", headers: json, body: JSON.stringify({ host: "pi", path: "/etc" })
      }), "203.0.113.5");

      const rev = (await (await server.handleRequest(new Request("http://127.0.0.1:4747/api/settings", { headers: json }), "203.0.113.5")).json()).revision;
      const remotePatch = await server.handleRequest(new Request("http://127.0.0.1:4747/api/settings", {
        method: "PATCH", headers: json, body: JSON.stringify({ edits: { claudeConfigDir: "/tmp/evil" }, revision: rev })
      }), "203.0.113.5");

      fake.stop(true);
      return {
        remoteTest: remoteTest.status,
        localForeignStatus: localForeignUrlTest.status,
        seenAuth,
        localPwOverwrite: localPwOverwrite.status,
        pwAfter: readFileSync(pwFile, "utf8"),
        remoteKey: remoteKey.status,
        remoteValidate: remoteValidate.status,
        remotePatch: remotePatch.status,
      };
      `,
      JSON.stringify({
        memoryProvider: "openai-chat",
        memoryModel: "saved-model",
        memoryApiUrl: "https://saved.example.invalid/v1",
        memoryApiKey: "sk-saved-secret",
      })
    );

    expect(res.remoteTest).toBe(403);
    expect(res.localForeignStatus).toBe(200);
    // Saved key must NOT have been sent to foreignUrl.
    expect(res.seenAuth).toEqual([]);
    expect(res.localPwOverwrite).toBe(400);
    expect(res.pwAfter).toBe("original-password");
    expect(res.remoteKey).toBe(403);
    expect(res.remoteValidate).toBe(403);
    expect(res.remotePatch).toBe(403);
  });
});
