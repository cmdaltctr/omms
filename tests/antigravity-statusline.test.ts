import { afterEach, describe, expect, it } from "bun:test";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CACHE_FAILURE_TTL_MS,
  CACHE_SUCCESS_TTL_MS,
  formatStatusline,
  runAntigravityStatusline,
  runAntigravityStatuslineCommand,
  type AntigravityStatuslineDeps,
  type StatuslineUpdateCache,
} from "../src/adapters/antigravity/statusline.js";
import { ommsStatusLabel } from "../src/services/status-glyphs.js";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeDeps(overrides: Partial<AntigravityStatuslineDeps> = {}) {
  const writes: string[] = [];
  const urls: string[] = [];
  let cached: StatuslineUpdateCache | null = null;
  let cacheWrites = 0;

  const deps: AntigravityStatuslineDeps = {
    env: {},
    now: () => 1_700_000_000_000,
    loadInputs: async () => ({
      enabled: true,
      healthUrl: "http://127.0.0.1:4747/api/health",
      version: "7.8.0",
    }),
    fetch: (async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith("/api/health")) {
        return jsonResponse({ success: true, status: "ok", claudeCapture: "ready" });
      }
      return jsonResponse({ version: "7.8.0" });
    }) as typeof fetch,
    readCache: () => cached,
    writeCache: (value) => {
      cached = value;
      cacheWrites += 1;
    },
    writeStdout: (text) => writes.push(text),
    ...overrides,
  };

  return {
    deps,
    writes,
    urls,
    getCached: () => cached,
    setCached: (value: StatuslineUpdateCache | null) => {
      cached = value;
    },
    getCacheWrites: () => cacheWrites,
  };
}

describe("formatStatusline", () => {
  it("uses shared status labels with ANSI colours and omits ANSI when NO_COLOR is set", () => {
    expect(formatStatusline("connected", null, false)).toBe(
      `\x1b[32m${ommsStatusLabel("connected")}\x1b[0m`
    );
    expect(formatStatusline("capture off", null, false)).toBe(
      `\x1b[33m${ommsStatusLabel("capture off")}\x1b[0m`
    );
    expect(formatStatusline("web app off", null, false)).toBe(
      `\x1b[31m${ommsStatusLabel("web app off")}\x1b[0m`
    );
    expect(formatStatusline("connected", "7.9.0", false)).toBe(
      `\x1b[32m${ommsStatusLabel("connected")}\x1b[0m\x1b[2m · 7.9.0 available\x1b[0m`
    );
    expect(formatStatusline("connected", "7.9.0", true)).toBe(
      `${ommsStatusLabel("connected")} · 7.9.0 available`
    );
    expect(formatStatusline("web app off", null, true)).toBe(ommsStatusLabel("web app off"));
  });
});

describe("runAntigravityStatusline", () => {
  it("prints green omms: ✔ when /api/health reports ready capture", async () => {
    const h = makeDeps({ env: { OMMS_DISABLE_UPDATE_CHECK: "1" } });
    const result = await runAntigravityStatusline(h.deps);
    expect(result.state).toBe("connected");
    expect(result.update).toBeNull();
    expect(h.writes.join("")).toBe(`\x1b[32m${ommsStatusLabel("connected")}\x1b[0m\n`);
  });

  it("prints yellow omms: ✔ capture off when /api/health reports needs-setup", async () => {
    const h = makeDeps({
      env: { OMMS_DISABLE_UPDATE_CHECK: "1" },
      fetch: (async () =>
        jsonResponse({
          success: true,
          status: "ok",
          claudeCapture: "needs-setup",
        })) as typeof fetch,
    });
    const result = await runAntigravityStatusline(h.deps);
    expect(result.state).toBe("capture off");
    expect(h.writes.join("")).toBe(`\x1b[33m${ommsStatusLabel("capture off")}\x1b[0m\n`);
  });

  it("treats HTTP 401 and older health payloads without claudeCapture as connected", async () => {
    const auth = makeDeps({
      env: { OMMS_DISABLE_UPDATE_CHECK: "1", NO_COLOR: "1" },
      fetch: (async () => new Response("Unauthorized", { status: 401 })) as typeof fetch,
    });
    expect((await runAntigravityStatusline(auth.deps)).state).toBe("connected");
    expect(auth.writes.join("")).toBe("omms: ✔\n");

    const older = makeDeps({
      env: { OMMS_DISABLE_UPDATE_CHECK: "1", NO_COLOR: "1" },
      fetch: (async () => jsonResponse({ success: true, status: "ok" })) as typeof fetch,
    });
    expect((await runAntigravityStatusline(older.deps)).state).toBe("connected");
    expect(older.writes.join("")).toBe("omms: ✔\n");
  });

  it("prints red omms: ✘ web app off when unreachable, non-OMMS, or webServerEnabled is false", async () => {
    const down = makeDeps({
      env: { OMMS_DISABLE_UPDATE_CHECK: "1" },
      fetch: (async () => {
        throw new Error("ECONNREFUSED");
      }) as typeof fetch,
    });
    expect((await runAntigravityStatusline(down.deps)).state).toBe("web app off");
    expect(down.writes.join("")).toBe(`\x1b[31m${ommsStatusLabel("web app off")}\x1b[0m\n`);

    const otherApp = makeDeps({
      env: { OMMS_DISABLE_UPDATE_CHECK: "1", NO_COLOR: "1" },
      fetch: (async () => jsonResponse({ ok: true })) as typeof fetch,
    });
    expect((await runAntigravityStatusline(otherApp.deps)).state).toBe("web app off");
    expect(otherApp.writes.join("")).toBe("omms: ✘ web app off\n");

    const disabled = makeDeps({
      env: { OMMS_DISABLE_UPDATE_CHECK: "1", NO_COLOR: "1" },
      loadInputs: async () => ({
        enabled: false,
        healthUrl: "http://127.0.0.1:4747/api/health",
        version: "7.8.0",
      }),
    });
    expect((await runAntigravityStatusline(disabled.deps)).state).toBe("web app off");
    expect(disabled.urls).toEqual([]);
  });

  it("omits ANSI escapes when NO_COLOR is set", async () => {
    const h = makeDeps({
      env: { NO_COLOR: "1" },
      readCache: () => ({ latest: "7.9.0", checkedAt: 1_700_000_000_000 - 1_000 }),
    });
    await runAntigravityStatusline(h.deps);
    const out = h.writes.join("");
    expect(out).toBe("omms: ✔ · 7.9.0 available\n");
    expect(out).not.toContain("\x1b[");
  });

  it("uses fresh cached update version without hitting npm", async () => {
    const now = 1_700_000_000_000;
    const h = makeDeps({
      now: () => now,
      readCache: () => ({ latest: "7.9.0", checkedAt: now - CACHE_SUCCESS_TTL_MS + 60_000 }),
    });
    const result = await runAntigravityStatusline(h.deps);
    expect(result.update).toBe("7.9.0");
    expect(h.urls).toEqual(["http://127.0.0.1:4747/api/health"]);
    expect(h.getCacheWrites()).toBe(0);
    expect(h.writes.join("")).toContain(" · 7.9.0 available");
  });

  it("refreshes npm on stale cache and writes updated cache", async () => {
    const now = 1_700_000_000_000;
    const h = makeDeps({
      now: () => now,
      fetch: (async (input: RequestInfo | URL) => {
        const url = String(input);
        h.urls.push(url);
        if (url.endsWith("/api/health")) {
          return jsonResponse({ success: true, status: "ok", claudeCapture: "ready" });
        }
        return jsonResponse({ version: "7.10.0" });
      }) as typeof fetch,
    });
    h.setCached({ latest: "7.8.0", checkedAt: now - CACHE_SUCCESS_TTL_MS - 1 });
    const result = await runAntigravityStatusline(h.deps);
    expect(result.update).toBe("7.10.0");
    expect(h.urls.some((u) => u.includes("registry.npmjs.org"))).toBe(true);
    expect(h.getCached()).toEqual({ latest: "7.10.0", checkedAt: now });
  });

  it("caches offline npm failure for 10 minutes so repeated calls do not stall", async () => {
    let clock = 1_700_000_000_000;
    const h = makeDeps({
      now: () => clock,
      fetch: (async (input: RequestInfo | URL) => {
        const url = String(input);
        h.urls.push(url);
        if (url.endsWith("/api/health")) {
          return jsonResponse({ success: true, status: "ok", claudeCapture: "ready" });
        }
        throw new Error("offline");
      }) as typeof fetch,
    });
    const first = await runAntigravityStatusline(h.deps);
    expect(first.state).toBe("connected");
    expect(first.update).toBeNull();
    expect(h.getCached()).toEqual({ latest: null, checkedAt: clock });
    expect(h.urls.filter((u) => u.includes("registry.npmjs.org"))).toHaveLength(1);

    clock += CACHE_FAILURE_TTL_MS - 1_000;
    await runAntigravityStatusline(h.deps);
    expect(h.urls.filter((u) => u.includes("registry.npmjs.org"))).toHaveLength(1);

    clock += 2_000;
    await runAntigravityStatusline(h.deps);
    expect(h.urls.filter((u) => u.includes("registry.npmjs.org"))).toHaveLength(2);
  });

  it("skips npm and ignores cache when OMMS_DISABLE_UPDATE_CHECK is 1", async () => {
    const h = makeDeps({
      env: { OMMS_DISABLE_UPDATE_CHECK: "1", NO_COLOR: "1" },
      readCache: () => ({ latest: "9.0.0", checkedAt: 1_700_000_000_000 }),
    });
    const result = await runAntigravityStatusline(h.deps);
    expect(result.update).toBeNull();
    expect(h.urls).toEqual(["http://127.0.0.1:4747/api/health"]);
    expect(h.writes.join("")).toBe("omms: ✔\n");
  });
});

describe("runAntigravityStatuslineCommand", () => {
  it("redirects console.log notices to stderr, prints only the status line, and exits 0", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => stderr.push(args.map(String).join(" "));
    try {
      const code = await runAntigravityStatuslineCommand({
        env: { OMMS_DISABLE_UPDATE_CHECK: "1", NO_COLOR: "1" },
        loadInputs: async () => {
          console.log("Created config template at ~/.config/omms/omms.jsonc");
          return {
            enabled: true,
            healthUrl: "http://127.0.0.1:4747/api/health",
            version: "7.8.0",
          };
        },
        fetch: (async () =>
          jsonResponse({ success: true, status: "ok", claudeCapture: "ready" })) as typeof fetch,
        readCache: () => null,
        writeCache: () => {},
        writeStdout: (text) => stdout.push(text),
      });
      expect(code).toBe(0);
      expect(stdout.join("")).toBe("omms: ✔\n");
      expect(stderr.join("\n")).toContain("Created config template");
    } finally {
      console.error = origError;
    }
  });

  it("prints web app off and still returns 0 when loading config throws", async () => {
    const stdout: string[] = [];
    const code = await runAntigravityStatuslineCommand({
      env: { OMMS_DISABLE_UPDATE_CHECK: "1", NO_COLOR: "1" },
      loadInputs: async () => {
        throw new Error("corrupt config");
      },
      readCache: () => null,
      writeCache: () => {},
      writeStdout: (text) => stdout.push(text),
    });
    expect(code).toBe(0);
    expect(stdout.join("")).toBe("omms: ✘ web app off\n");
  });

  it("writes the cache file on disk inside the scratch home directory", async () => {
    const root = mkdtempSync(join(tmpdir(), "omms-agy-statusline-cache-"));
    roots.push(root);
    const cacheFile = join(root, ".omms", "antigravity-statusline-update.json");
    const stdout: string[] = [];
    const code = await runAntigravityStatuslineCommand({
      env: { NO_COLOR: "1" },
      cachePath: cacheFile,
      now: () => 1_700_000_000_000,
      loadInputs: async () => ({
        enabled: true,
        healthUrl: "http://127.0.0.1:4747/api/health",
        version: "7.8.0",
      }),
      fetch: (async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/api/health")) {
          return jsonResponse({ success: true, status: "ok", claudeCapture: "ready" });
        }
        return jsonResponse({ version: "7.9.0" });
      }) as typeof fetch,
      writeStdout: (text) => stdout.push(text),
    });
    expect(code).toBe(0);
    expect(stdout.join("")).toBe("omms: ✔ · 7.9.0 available\n");
    expect(JSON.parse(readFileSync(cacheFile, "utf8"))).toEqual({
      latest: "7.9.0",
      checkedAt: 1_700_000_000_000,
    });
  });
});

describe("dist CLI antigravity-statusline integration", () => {
  const cliPath = fileURLToPath(new URL("../dist/cli/index.js", import.meta.url));

  function runBuiltCli(
    home: string,
    extraEnv: Record<string, string> = {}
  ): Promise<{ status: number | null; stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn("node", [cliPath, "antigravity-statusline"], {
        env: {
          ...process.env,
          HOME: home,
          USERPROFILE: home,
          XDG_CONFIG_HOME: join(home, ".config"),
          OMMS_DISABLE_UPDATE_CHECK: "1",
          OMMS_DISABLE_RUNTIME_RECORD: "1",
          OMMS_NO_HANDOFF: "1",
          ...extraEnv,
        },
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer | string) => {
        stdout += chunk.toString();
      });
      child.stderr.on("data", (chunk: Buffer | string) => {
        stderr += chunk.toString();
      });
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, stdout, stderr }));
      child.stdin.end('{"agent_state":"idle"}\n');
    });
  }

  it("prints connected and capture off against a local test HTTP server and web app off on a closed port", async () => {
    const home = mkdtempSync(join(tmpdir(), "omms-agy-statusline-cli-"));
    roots.push(home);
    let capture: "ready" | "needs-setup" = "ready";
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (req) => {
        if (new URL(req.url).pathname === "/api/health") {
          return jsonResponse({ success: true, status: "ok", claudeCapture: capture });
        }
        return new Response("Not found", { status: 404 });
      },
    });
    const port = server.port!;
    try {
      const cfgDir = join(home, ".config", "omms");
      mkdirSync(cfgDir, { recursive: true });
      writeFileSync(
        join(cfgDir, "omms.jsonc"),
        JSON.stringify({ webServerHost: "127.0.0.1", webServerPort: port })
      );

      const ready = await runBuiltCli(home, { NO_COLOR: "1" });
      expect(ready.status).toBe(0);
      expect(ready.stdout).toBe("omms: ✔\n");

      capture = "needs-setup";
      const captureOff = await runBuiltCli(home, { NO_COLOR: "" });
      expect(captureOff.status).toBe(0);
      expect(captureOff.stdout).toBe("\x1b[33momms: ✔ capture off\x1b[0m\n");
    } finally {
      server.stop(true);
    }

    const stopped = await runBuiltCli(home, { NO_COLOR: "1" });
    expect(stopped.status).toBe(0);
    expect(stopped.stdout).toBe("omms: ✘ web app off\n");
  });
});
