import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const webServerUrl = pathToFileURL(join(import.meta.dir, "../src/services/web-server.ts")).href;
const authTokenUrl = pathToFileURL(join(import.meta.dir, "../src/services/auth-token.ts")).href;
const apiTokensUrl = pathToFileURL(join(import.meta.dir, "../src/services/api-tokens.ts")).href;

async function routeScenario(body: string, env: Record<string, string> = {}): Promise<any> {
  const home = mkdtempSync(join(tmpdir(), "omms-reranker-route-"));
  tempDirs.push(home);
  const project = join(home, "project");
  mkdirSync(join(project, ".opencode"), { recursive: true });
  mkdirSync(join(home, ".config", "omms"), { recursive: true });
  writeFileSync(join(home, ".config", "omms", "omms.jsonc"), "{}");
  const script = `
    const { WebServer } = await import(${JSON.stringify(webServerUrl)});
    const { getOrCreateAuthToken } = await import(${JSON.stringify(authTokenUrl)});
    const token = getOrCreateAuthToken();
    (await import(${JSON.stringify(apiTokensUrl)})).importConfigApiToken("network-test-token");
    const server = new WebServer({ enabled: true, host: "127.0.0.1", port: 4747, directory: ${JSON.stringify(project)} });
    const send = (path, method = "GET", body, headers = {}) => server.handleRequest(
      new Request("http://127.0.0.1:4747" + path, { method,
        headers: { "x-omms-token": token, ...(method === "POST" && body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }),
      "127.0.0.1"
    );
    const output = await (async () => { ${body} })();
    console.log("RESULT:" + JSON.stringify(output));
  `;
  const scriptPath = join(home, "scenario.mjs");
  writeFileSync(scriptPath, script);
  const proc = Bun.spawn(["bun", "run", scriptPath], {
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      OMMS_LOG_FILE: join(home, "omms.log"),
      ...env,
    },
  });
  const text = await new Response(proc.stdout).text();
  const error = await new Response(proc.stderr).text();
  expect(await proc.exited, error).toBe(0);
  const match = text.match(/RESULT:(.*)$/m);
  if (!match) throw new Error(text);
  return JSON.parse(match[1]);
}

const VALID_DRAFT = {
  rerankerApiUrl: "http://127.0.0.1:3008/v1",
  rerankerModel: "Qwen3-Reranker-0.6B",
};

/** A fetch stub inside the scenario that records the request and replies canned data. */
const STUB_FETCH = `
  const fetchCalls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    const mode = process.env.OMMS_TEST_FETCH_MODE ?? "ok";
    if (mode === "down") throw new TypeError("connect ECONNREFUSED 127.0.0.1:3008");
    if (mode === "short") return Response.json({ results: [{ index: 0, relevance_score: 0.9 }] });
    if (mode === "slow")
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 1500);
        init?.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    // The relevant sample (index 0) ranks first unless the mode reverses it.
    const first = mode === "reversed" ? 1 : 0;
    return Response.json({ results: [
      { index: first, relevance_score: 0.9 },
      { index: 1 - first, relevance_score: 0.2 },
    ] });
  };
`;

describe("reranker test route", () => {
  it("sends two fixed sample documents and reports success", async () => {
    const result = await routeScenario(`
      ${STUB_FETCH}
      const response = await send("/api/settings/reranker/test", "POST", ${JSON.stringify(VALID_DRAFT)});
      globalThis.fetch = realFetch;
      return { status: response.status, body: await response.json(), fetchCalls };
    `);
    expect(result.status).toBe(200);
    expect(result.body.success).toBe(true);
    expect(result.fetchCalls).toHaveLength(1);
    expect(result.fetchCalls[0].url).toBe("http://127.0.0.1:3008/v1/rerank");
    const requestBody = result.fetchCalls[0].body;
    expect(requestBody.model).toBe("Qwen3-Reranker-0.6B");
    expect(requestBody.documents).toHaveLength(2);
    expect(requestBody.top_n).toBe(2);
    expect(typeof requestBody.query).toBe("string");
    // The reply never carries memory text: success and metadata only.
    expect(JSON.stringify(result.body)).not.toContain("documents");
  });

  it("reports reranker_wrong_order when the relevant sample does not rank first", async () => {
    const result = await routeScenario(
      `
      ${STUB_FETCH}
      const response = await send("/api/settings/reranker/test", "POST", ${JSON.stringify(VALID_DRAFT)});
      globalThis.fetch = realFetch;
      return { status: response.status, body: await response.json() };
    `,
      { OMMS_TEST_FETCH_MODE: "reversed" }
    );
    expect(result.status).toBe(200);
    expect(result.body.success).toBe(false);
    expect(result.body.code).toBe("reranker_wrong_order");
  });

  it("reports a failure code when the server is down or the reply is short", async () => {
    for (const mode of ["down", "short"]) {
      const result = await routeScenario(
        `
        ${STUB_FETCH}
        const response = await send("/api/settings/reranker/test", "POST", ${JSON.stringify(VALID_DRAFT)});
        globalThis.fetch = realFetch;
        return { status: response.status, body: await response.json() };
      `,
        { OMMS_TEST_FETCH_MODE: mode }
      );
      expect(result.status).toBe(200);
      expect(result.body.success).toBe(false);
      expect(result.body.code).toBe(
        mode === "down" ? "reranker_unreachable" : "reranker_invalid_reply"
      );
    }
  });

  it("uses the drafted timeout: a slow server falls back within it", async () => {
    const result = await routeScenario(
      `
      ${STUB_FETCH}
      const response = await send("/api/settings/reranker/test", "POST",
        { ...${JSON.stringify(VALID_DRAFT)}, rerankerTimeoutMs: 500 });
      globalThis.fetch = realFetch;
      return { status: response.status, body: await response.json() };
    `,
      { OMMS_TEST_FETCH_MODE: "slow" }
    );
    expect(result.status).toBe(200);
    expect(result.body.success).toBe(false);
    expect(result.body.code).toBe("reranker_timeout");
  });

  it("refuses invalid drafts without echoing the value", async () => {
    const result = await routeScenario(`
      const json = { "content-type": "application/json" };
      const rows = [];
      const invalid = [
        [{ rerankerApiUrl: "ftp://x", rerankerModel: "m" }, "rerankerApiUrl"],
        [{ rerankerApiUrl: "http://127.0.0.1:3008/v1", rerankerModel: " " }, "rerankerModel"],
        [{ ...${JSON.stringify(VALID_DRAFT)}, rerankerApiKey: "sk-literal" }, "rerankerApiKey"],
        [{ ...${JSON.stringify(VALID_DRAFT)}, rerankerTimeoutMs: 499 }, "rerankerTimeoutMs"],
        [{ rerankerApiUrl: "SECRET-BAD-URL", rerankerModel: "m" }, "rerankerApiUrl"],
      ];
      for (const [draft, key] of invalid) {
        const response = await send("/api/settings/reranker/test", "POST", draft, json);
        rows.push({ key, status: response.status, error: (await response.json()).error });
      }
      return { rows };
    `);
    for (const row of result.rows) {
      expect(row.status, row.key).toBe(400);
      expect(row.error).toContain(row.key);
    }
    expect(
      result.rows.find((row: { error?: string }) => row.error?.includes("SECRET-BAD"))
    ).toBeUndefined();
  });

  it("uses a pasted key for this request only and never returns or logs it", async () => {
    const pasted = "sk-pasted-SECRET-123";
    for (const mode of ["ok", "down"]) {
      const result = await routeScenario(
        `
        ${STUB_FETCH}
        const recorded = [];
        const stubbed = globalThis.fetch;
        globalThis.fetch = async (url, init) => {
          recorded.push(init?.headers?.Authorization ?? null);
          if (process.env.OMMS_TEST_FETCH_MODE === "down")
            throw new TypeError("connect failed for key ${pasted}");
          return stubbed(url, init);
        };
        const response = await send("/api/settings/reranker/test", "POST",
          { ...${JSON.stringify(VALID_DRAFT)}, rerankerApiKeyValue: "  ${pasted}  " });
        globalThis.fetch = realFetch;
        const { existsSync, readFileSync } = await import("node:fs");
        const logFile = process.env.OMMS_LOG_FILE;
        const logText = existsSync(logFile) ? readFileSync(logFile, "utf8") : "";
        const configText = readFileSync(process.env.HOME + "/.config/omms/omms.jsonc", "utf8");
        return { status: response.status, body: await response.text(), recorded, logText, configText };
      `,
        { OMMS_TEST_FETCH_MODE: mode }
      );
      expect(result.status, mode).toBe(200);
      expect(result.recorded, mode).toEqual([`Bearer ${pasted}`]);
      expect(JSON.parse(result.body).success, mode).toBe(mode === "ok");
      expect(result.body, mode).not.toContain(pasted);
      expect(result.logText, mode).not.toContain(pasted);
      expect(result.configText, mode).toBe("{}");
    }
  });

  it("refuses a pasted key that is not a string without echoing it", async () => {
    const result = await routeScenario(`
      const response = await send("/api/settings/reranker/test", "POST",
        { ...${JSON.stringify(VALID_DRAFT)}, rerankerApiKeyValue: { value: "SECRET-OBJECT" } });
      return { status: response.status, body: await response.text() };
    `);
    expect(result.status).toBe(400);
    expect(result.body).toContain("rerankerApiKeyValue");
    expect(result.body).not.toContain("SECRET-OBJECT");
  });

  it("refuses a pasted key on a network host without Basic Auth, as the External API test does", async () => {
    const result = await routeScenario(`
      ${STUB_FETCH}
      const network = new WebServer({ enabled: true, host: "0.0.0.0", port: 4747, apiToken: "network-test-token" });
      const post = (body) => network.handleRequest(new Request("http://127.0.0.1:4747/api/settings/reranker/test", {
        method: "POST", headers: { "content-type": "application/json", "x-omms-token": token, authorization: "Bearer network-test-token" },
        body: JSON.stringify(body) }), "127.0.0.1");
      const pasted = await post({ ...${JSON.stringify(VALID_DRAFT)}, rerankerApiKeyValue: "sk-network-SECRET" });
      const plain = await post(${JSON.stringify(VALID_DRAFT)});
      globalThis.fetch = realFetch;
      return { pasted: pasted.status, pastedBody: await pasted.text(), plain: plain.status, calls: fetchCalls.length };
    `);
    expect(result.pasted).toBe(403);
    expect(result.pastedBody).not.toContain("sk-network-SECRET");
    expect(result.plain).toBe(200);
    // The refused request never reached the reranker server.
    expect(result.calls).toBe(1);
  });

  it("keeps the embedding route's origin, method, and token guards", async () => {
    const result = await routeScenario(`
      const json = { "content-type": "application/json" };
      const get = await send("/api/settings/reranker/test", "GET", undefined, json);
      const foreign = await send("/api/settings/reranker/test", "POST", ${JSON.stringify(VALID_DRAFT)},
        { origin: "https://example.com", "content-type": "application/json" });
      const form = await send("/api/settings/reranker/test", "PATCH", ${JSON.stringify(VALID_DRAFT)},
        { "content-type": "text/plain" });
      const network = new WebServer({ enabled: true, host: "0.0.0.0", port: 4747, apiToken: "network-test-token" });
      const noToken = await network.handleRequest(new Request("http://127.0.0.1:4747/api/settings/reranker/test", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(${JSON.stringify(VALID_DRAFT)}) }));
      return { get: get.status, foreign: foreign.status, form: form.status, noToken: noToken.status };
    `);
    expect(result.get).toBe(404);
    expect(result.foreign).toBe(403);
    // The shared JSON media guard answers before the route (415, not 404).
    expect(result.form).toBe(415);
    expect(result.noToken).toBe(401);
  });
});

const cutoffUrl = pathToFileURL(join(import.meta.dir, "../src/services/reranker-cutoff.ts")).href;

describe("reranker suggest-cutoff route", () => {
  it("runs the fixed calibration set and returns the suggested cutoff without modifying config", async () => {
    const result = await routeScenario(`
      const { readFileSync } = await import("node:fs");
      const { RERANKER_CALIBRATION_QUERIES } = await import(${JSON.stringify(cutoffUrl)});
      const fetchCalls = [];
      const realFetch = globalThis.fetch;
      let callIndex = 0;
      globalThis.fetch = async (url, init) => {
        const body = JSON.parse(String(init?.body));
        fetchCalls.push({ url: String(url), body });
        const matchScore = callIndex === 0 ? 0.62 : 0.85;
        const nearMissScore = callIndex === 1 ? 0.18 : 0.1;
        callIndex++;
        return Response.json({
          results: body.documents.map((_, index) => ({
            index,
            relevance_score: index === 0 ? matchScore : index === 1 ? nearMissScore : 0.05,
          })),
        });
      };
      const response = await send("/api/settings/reranker/suggest-cutoff", "POST", ${JSON.stringify(VALID_DRAFT)});
      globalThis.fetch = realFetch;
      const configText = readFileSync(process.env.HOME + "/.config/omms/omms.jsonc", "utf8");
      return {
        status: response.status,
        body: await response.json(),
        fetchCalls,
        expectedQueries: RERANKER_CALIBRATION_QUERIES.map((q) => ({
          query: q.query,
          documents: [q.match.memory, q.nearMiss.memory, ...q.unrelated.map((d) => d.memory)],
        })),
        configText,
      };
    `);
    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      success: true,
      lowestMatch: 0.62,
      highestNonMatch: 0.18,
      suggested: 0.4,
    });
    expect(result.fetchCalls).toHaveLength(result.expectedQueries.length);
    for (let i = 0; i < result.expectedQueries.length; i++) {
      expect(result.fetchCalls[i].url).toBe("http://127.0.0.1:3008/v1/rerank");
      expect(result.fetchCalls[i].body.query).toBe(result.expectedQueries[i].query);
      expect(result.fetchCalls[i].body.documents).toEqual(result.expectedQueries[i].documents);
    }
    expect(result.configText).toBe("{}");
  });

  it("returns suggested: null when the calibration scores overlap", async () => {
    const result = await routeScenario(`
      const realFetch = globalThis.fetch;
      let callIndex = 0;
      globalThis.fetch = async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        const matchScore = callIndex === 0 ? 0.3 : 0.7;
        const nearMissScore = callIndex === 1 ? 0.41 : 0.2;
        callIndex++;
        return Response.json({
          results: body.documents.map((_, index) => ({
            index,
            relevance_score: index === 0 ? matchScore : index === 1 ? nearMissScore : 0.1,
          })),
        });
      };
      const response = await send("/api/settings/reranker/suggest-cutoff", "POST", ${JSON.stringify(VALID_DRAFT)});
      globalThis.fetch = realFetch;
      return { status: response.status, body: await response.json() };
    `);
    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      success: true,
      lowestMatch: 0.3,
      highestNonMatch: 0.41,
      suggested: null,
    });
  });

  it("reports failure codes on server down or invalid reply without modifying config", async () => {
    for (const mode of ["down", "short"]) {
      const result = await routeScenario(
        `
        ${STUB_FETCH}
        const { readFileSync } = await import("node:fs");
        const response = await send("/api/settings/reranker/suggest-cutoff", "POST", ${JSON.stringify(VALID_DRAFT)});
        globalThis.fetch = realFetch;
        const configText = readFileSync(process.env.HOME + "/.config/omms/omms.jsonc", "utf8");
        return { status: response.status, body: await response.json(), configText };
      `,
        { OMMS_TEST_FETCH_MODE: mode }
      );
      expect(result.status).toBe(200);
      expect(result.body.success).toBe(false);
      expect(result.body.code).toBe(
        mode === "down" ? "reranker_unreachable" : "reranker_invalid_reply"
      );
      expect(typeof result.body.elapsedMs).toBe("number");
      expect(result.configText).toBe("{}");
    }
  });

  it("keeps the same guards and draft validation as the test route", async () => {
    const result = await routeScenario(`
      ${STUB_FETCH}
      const json = { "content-type": "application/json" };
      const get = await send("/api/settings/reranker/suggest-cutoff", "GET", undefined, json);
      const foreign = await send("/api/settings/reranker/suggest-cutoff", "POST", ${JSON.stringify(VALID_DRAFT)},
        { origin: "https://example.com", "content-type": "application/json" });
      const badDraft = await send("/api/settings/reranker/suggest-cutoff", "POST",
        { rerankerApiUrl: "SECRET-BAD-URL", rerankerModel: "m" }, json);
      const network = new WebServer({ enabled: true, host: "0.0.0.0", port: 4747, apiToken: "network-test-token" });
      const noToken = await network.handleRequest(new Request("http://127.0.0.1:4747/api/settings/reranker/suggest-cutoff", {
        method: "POST", headers: json, body: JSON.stringify(${JSON.stringify(VALID_DRAFT)}) }));
      const pastedOnNetwork = await network.handleRequest(new Request("http://127.0.0.1:4747/api/settings/reranker/suggest-cutoff", {
        method: "POST",
        headers: { ...json, "x-omms-token": token, authorization: "Bearer network-test-token" },
        body: JSON.stringify({ ...${JSON.stringify(VALID_DRAFT)}, rerankerApiKeyValue: "sk-network-SECRET" })
      }), "127.0.0.1");
      globalThis.fetch = realFetch;
      return {
        get: get.status,
        foreign: foreign.status,
        badStatus: badDraft.status,
        badBody: await badDraft.text(),
        noToken: noToken.status,
        pastedStatus: pastedOnNetwork.status,
        pastedBody: await pastedOnNetwork.text(),
        calls: fetchCalls.length,
      };
    `);
    expect(result.get).toBe(404);
    expect(result.foreign).toBe(403);
    expect(result.badStatus).toBe(400);
    expect(result.badBody).toContain("rerankerApiUrl");
    expect(result.badBody).not.toContain("SECRET-BAD-URL");
    expect(result.noToken).toBe(401);
    expect(result.pastedStatus).toBe(403);
    expect(result.pastedBody).not.toContain("sk-network-SECRET");
    expect(result.calls).toBe(0);
  });

  it("rejects oversized request bodies on suggest-cutoff with HTTP 413", async () => {
    const result = await routeScenario(`
      ${STUB_FETCH}
      const huge = JSON.stringify({
        rerankerApiUrl: "http://127.0.0.1:3008/v1",
        rerankerModel: "m",
        extra: "x".repeat(2 * 1024 * 1024 + 1024),
      });
      const response = await server.handleRequest(
        new Request("http://127.0.0.1:4747/api/settings/reranker/suggest-cutoff", {
          method: "POST",
          headers: { "x-omms-token": token, "content-type": "application/json" },
          body: huge,
        }),
        "127.0.0.1"
      );
      globalThis.fetch = realFetch;
      return { status: response.status, calls: fetchCalls.length };
    `);
    expect(result.status).toBe(413);
    expect(result.calls).toBe(0);
  });
});
