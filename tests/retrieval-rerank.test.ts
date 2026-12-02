import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SearchResult } from "../src/services/turso/types.js";
import { rerankedSearch, type SearchAcrossShards } from "../src/services/retrieval-rerank.js";
import { RERANKER_POOL_SIZE } from "../src/services/request-timeouts.js";

const SETTINGS = {
  apiUrl: "http://127.0.0.1:3008/v1",
  model: "Qwen3-Reranker-0.6B",
  timeoutMs: 2000,
};

function candidate(id: string, similarity: number): SearchResult {
  return { id, memory: `memory of ${id}`, similarity };
}

/** A shard-search spy returning canned candidates in score order. */
function searchSpy(candidates: SearchResult[]) {
  const calls: Array<{ limit: number; threshold: number; query?: string }> = [];
  const search: SearchAcrossShards = async (_shards, _vector, _tag, limit, threshold, query) => {
    calls.push({ limit, threshold, query });
    return { results: candidates, warnings: [] };
  };
  return { search, calls };
}

function fakeFetchWithScores(
  scores: number[],
  fetchCalls: Array<{ url: string; body: any }> = []
): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    fetchCalls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return Response.json({
      results: scores.map((score, index) => ({ index, relevance_score: score })),
    });
  }) as typeof fetch;
}

describe("rerankedSearch", () => {
  it("reads the shard search once with no threshold and the pool limit", async () => {
    const { search, calls } = searchSpy([candidate("mem_a", 0.9)]);
    await rerankedSearch(
      {
        shards: [],
        queryVector: new Float32Array([1]),
        containerTag: "omms_project_0123456789abcdef",
        queryText: "the query",
        maxMemories: 10,
        similarityThreshold: 0.5,
      },
      SETTINGS,
      { search, fetchImpl: fakeFetchWithScores([0.5]) }
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.limit).toBe(Math.max(10, RERANKER_POOL_SIZE));
    expect(calls[0]!.threshold).toBe(0);
    expect(calls[0]!.query).toBe("the query");
  });

  it("lifts a candidate below the similarity threshold when the reranker ranks it first", async () => {
    const low = candidate("mem_low", 0.42);
    const high = candidate("mem_high", 0.75);
    const { search } = searchSpy([high, low]);
    const result = await rerankedSearch(
      {
        shards: [],
        queryVector: new Float32Array([1]),
        containerTag: "omms_project_0123456789abcdef",
        queryText: "the query",
        maxMemories: 10,
        similarityThreshold: 0.5,
      },
      SETTINGS,
      { search, fetchImpl: fakeFetchWithScores([0.2, 0.9]) }
    );
    expect(result.reranked).toBe(true);
    // The 0.42 memory is returned first even though it sits below 0.5.
    expect(result.results.map((r) => r.id)).toEqual(["mem_low", "mem_high"]);
  });

  it("drops reranked candidates below the threshold when thresholdAfterRerank is set", async () => {
    const low = candidate("mem_low", 0.42);
    const mid = candidate("mem_mid", 0.6);
    const high = candidate("mem_high", 0.75);
    const { search } = searchSpy([high, mid, low]);
    const result = await rerankedSearch(
      {
        shards: [],
        queryVector: new Float32Array([1]),
        containerTag: "omms_project_0123456789abcdef",
        queryText: "the query",
        maxMemories: 1,
        similarityThreshold: 0.5,
        thresholdAfterRerank: true,
      },
      SETTINGS,
      // The reranker puts the 0.42 memory first, then 0.6, then 0.75.
      { search, fetchImpl: fakeFetchWithScores([0.1, 0.5, 0.9]) }
    );
    expect(result.reranked).toBe(true);
    // The 0.42 memory is dropped before the limit, so the one place goes to 0.6.
    expect(result.results.map((r) => r.id)).toEqual(["mem_mid"]);
  });

  it("keeps only maxMemories reranked results", async () => {
    const candidates = Array.from({ length: 50 }, (_, i) =>
      candidate(`mem_${String(i).padStart(2, "0")}`, 0.9 - i * 0.01)
    );
    const { search } = searchSpy(candidates);
    // Reverse scores: the worst similarity becomes the best rerank result.
    const scores = candidates.map((_, i) => i / 100);
    const result = await rerankedSearch(
      {
        shards: [],
        queryVector: new Float32Array([1]),
        containerTag: "omms_project_0123456789abcdef",
        queryText: "the query",
        maxMemories: 6,
        similarityThreshold: 0.5,
      },
      SETTINGS,
      { search, fetchImpl: fakeFetchWithScores(scores) }
    );
    expect(result.results).toHaveLength(6);
    expect(result.results.map((r) => r.id)).toEqual([
      "mem_49",
      "mem_48",
      "mem_47",
      "mem_46",
      "mem_45",
      "mem_44",
    ]);
  });

  it("returns the threshold result when the reranker fails, with a metadata-only log record", async () => {
    const low = candidate("mem_low", 0.42);
    const high = candidate("mem_high", 0.75);
    const { search } = searchSpy([high, low]);
    const logs: Array<[string, Record<string, unknown>]> = [];
    const failingFetch = (async () => {
      throw new TypeError("connect ECONNREFUSED");
    }) as typeof fetch;
    const result = await rerankedSearch(
      {
        shards: [],
        queryVector: new Float32Array([1]),
        containerTag: "omms_project_0123456789abcdef",
        queryText: "secret query text",
        maxMemories: 10,
        similarityThreshold: 0.5,
      },
      SETTINGS,
      { search, fetchImpl: failingFetch, log: (message, meta) => logs.push([message, meta]) }
    );
    expect(result.reranked).toBe(false);
    // The 0.42 memory is cut by the threshold, exactly as with the reranker off.
    expect(result.results.map((r) => r.id)).toEqual(["mem_high"]);
    expect(logs).toHaveLength(1);
    const [message, meta] = logs[0]!;
    expect(String(meta.code)).toMatch(/^reranker_/);
    expect(typeof meta.elapsedMs).toBe("number");
    expect(meta.candidates).toBe(2);
    // Metadata only: no query and no memory text anywhere in the record.
    expect(JSON.stringify([message, meta])).not.toContain("secret query text");
    expect(JSON.stringify([message, meta])).not.toContain("memory of mem_high");
  });

  it("skips the reranker call when the shard search finds no candidates", async () => {
    const { search } = searchSpy([]);
    const fetchCalls: Array<{ url: string; body: any }> = [];
    const result = await rerankedSearch(
      {
        shards: [],
        queryVector: new Float32Array(1),
        containerTag: "tag",
        queryText: "q",
        maxMemories: 3,
        similarityThreshold: 0.5,
      },
      SETTINGS,
      { search, fetchImpl: fakeFetchWithScores([], fetchCalls) }
    );
    expect(fetchCalls).toHaveLength(0);
    expect(result).toEqual({ results: [], warnings: [], reranked: false });
  });

  it("keeps shard warnings on both paths", async () => {
    const warned: SearchResult[] = [candidate("mem_a", 0.8)];
    const search: SearchAcrossShards = async () => ({
      results: warned,
      warnings: ["partial shard failure"],
    });
    for (const fetchImpl of [
      fakeFetchWithScores([0.5]),
      (async () => {
        throw new TypeError("down");
      }) as typeof fetch,
    ]) {
      const result = await rerankedSearch(
        {
          shards: [],
          queryVector: new Float32Array([1]),
          containerTag: "tag",
          queryText: "q",
          maxMemories: 10,
          similarityThreshold: 0.5,
        },
        SETTINGS,
        { search, fetchImpl }
      );
      expect(result.warnings).toEqual(["partial shard failure"]);
    }
  });

  it("drops candidates below minScore before maxMemories, keeping exact matches and logging counts only", async () => {
    const candidates = Array.from({ length: 15 }, (_, i) =>
      candidate(`mem_${String(i).padStart(2, "0")}`, 0.8 - i * 0.01)
    );
    // 3 pass (>= 0.3): index 2 (0.9), index 7 (0.45), index 14 (0.3 exact).
    // 12 fail (< 0.3): including 0.299 and negative scores.
    const scores = candidates.map((_, i) =>
      i === 2 ? 0.9 : i === 7 ? 0.45 : i === 14 ? 0.3 : i % 2 === 0 ? 0.299 : -0.4
    );
    const { search } = searchSpy(candidates);
    const logs: Array<[string, Record<string, unknown>]> = [];
    const result = await rerankedSearch(
      {
        shards: [],
        queryVector: new Float32Array([1]),
        containerTag: "omms_project_0123456789abcdef",
        queryText: "sensitive prompt query",
        maxMemories: 2,
        similarityThreshold: 0.5,
      },
      { ...SETTINGS, minScore: 0.3 },
      {
        search,
        fetchImpl: fakeFetchWithScores(scores),
        log: (message, meta) => logs.push([message, meta]),
      }
    );
    expect(result.reranked).toBe(true);
    expect(result.results.map((r) => r.id)).toEqual(["mem_02", "mem_07"]);
    expect(logs).toHaveLength(1);
    const [message, meta] = logs[0]!;
    expect(meta).toEqual({ scored: 15, kept: 3, cutoff: 0.3 });
    expect(JSON.stringify([message, meta])).not.toContain("sensitive prompt query");
    expect(JSON.stringify([message, meta])).not.toContain("memory of mem_");
    expect(JSON.stringify([message, meta])).not.toContain("0.299");
    expect(JSON.stringify([message, meta])).not.toContain("0.45");

    // Exact cutoff 0.3 passes when maxMemories allows all 3.
    const allThree = await rerankedSearch(
      {
        shards: [],
        queryVector: new Float32Array([1]),
        containerTag: "tag",
        queryText: "q",
        maxMemories: 10,
        similarityThreshold: 0.5,
      },
      { ...SETTINGS, minScore: 0.3 },
      { search, fetchImpl: fakeFetchWithScores(scores) }
    );
    expect(allThree.results.map((r) => r.id)).toEqual(["mem_02", "mem_07", "mem_14"]);
  });

  it("drops negative scores when minScore is 0, and drops all candidates cleanly when none pass", async () => {
    const candidates = [
      candidate("mem_pos", 0.8),
      candidate("mem_zero", 0.7),
      candidate("mem_neg", 0.9),
    ];
    const { search } = searchSpy(candidates);
    const zeroLogs: Array<[string, Record<string, unknown>]> = [];
    const zeroResult = await rerankedSearch(
      {
        shards: [],
        queryVector: new Float32Array([1]),
        containerTag: "tag",
        queryText: "q",
        maxMemories: 10,
        similarityThreshold: 0.5,
      },
      { ...SETTINGS, minScore: 0 },
      {
        search,
        fetchImpl: fakeFetchWithScores([0.5, 0, -0.01]),
        log: (message, meta) => zeroLogs.push([message, meta]),
      }
    );
    expect(zeroResult.reranked).toBe(true);
    expect(zeroResult.results.map((r) => r.id)).toEqual(["mem_pos", "mem_zero"]);
    expect(zeroLogs[0]?.[1]).toEqual({ scored: 3, kept: 2, cutoff: 0 });

    const noneResult = await rerankedSearch(
      {
        shards: [],
        queryVector: new Float32Array([1]),
        containerTag: "tag",
        queryText: "q",
        maxMemories: 10,
        similarityThreshold: 0.5,
      },
      { ...SETTINGS, minScore: 0.8 },
      { search, fetchImpl: fakeFetchWithScores([0.5, 0.2, 0.1]) }
    );
    expect(noneResult).toEqual({ results: [], warnings: [], reranked: true });
  });

  it("writes no cutoff log when 0 candidates are dropped or when minScore is unset", async () => {
    const candidates = [candidate("mem_a", 0.8), candidate("mem_b", 0.6)];
    const { search } = searchSpy(candidates);
    const allPassLogs: Array<[string, Record<string, unknown>]> = [];
    const allPass = await rerankedSearch(
      {
        shards: [],
        queryVector: new Float32Array([1]),
        containerTag: "tag",
        queryText: "q",
        maxMemories: 10,
        similarityThreshold: 0.5,
      },
      { ...SETTINGS, minScore: 0.3 },
      {
        search,
        fetchImpl: fakeFetchWithScores([0.9, 0.3]),
        log: (message, meta) => allPassLogs.push([message, meta]),
      }
    );
    expect(allPass.results.map((r) => r.id)).toEqual(["mem_a", "mem_b"]);
    expect(allPassLogs).toEqual([]);

    const unsetLogs: Array<[string, Record<string, unknown>]> = [];
    const unset = await rerankedSearch(
      {
        shards: [],
        queryVector: new Float32Array([1]),
        containerTag: "tag",
        queryText: "q",
        maxMemories: 10,
        similarityThreshold: 0.5,
      },
      SETTINGS,
      {
        search,
        fetchImpl: fakeFetchWithScores([-5, -10]),
        log: (message, meta) => unsetLogs.push([message, meta]),
      }
    );
    expect(unset.results.map((r) => r.id)).toEqual(["mem_a", "mem_b"]);
    expect(unsetLogs).toEqual([]);
  });

  it("never compares minScore against similarity on reranker fallback", async () => {
    const low = candidate("mem_low", 0.42);
    const high = candidate("mem_high", 0.75);
    const { search } = searchSpy([high, low]);
    const failingFetch = (async () => {
      throw new TypeError("connect ECONNREFUSED");
    }) as typeof fetch;
    const result = await rerankedSearch(
      {
        shards: [],
        queryVector: new Float32Array([1]),
        containerTag: "tag",
        queryText: "q",
        maxMemories: 10,
        similarityThreshold: 0.5,
      },
      // Cosine similarity 0.75 is below minScore 0.9, yet fallback still keeps it.
      { ...SETTINGS, minScore: 0.9 },
      { search, fetchImpl: failingFetch }
    );
    expect(result.reranked).toBe(false);
    expect(result.results.map((r) => r.id)).toEqual(["mem_high"]);
  });
});

/**
 * Client wiring runs in a child process: config, the embedding service, the
 * shard manager, and the shard search are mocked, so the real
 * memoryClient.searchMemories exercises the reranker decision with a fake
 * global fetch.
 */
const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const configUrl = new URL("../src/config.js", import.meta.url).href;
const clientUrl = new URL("../src/services/client.js", import.meta.url).href;
const embeddingUrl = new URL("../src/services/embedding.js", import.meta.url).href;
const shardManagerUrl = new URL("../src/services/turso/shard-manager.js", import.meta.url).href;
const vectorSearchUrl = new URL("../src/services/turso/vector-search.js", import.meta.url).href;
const readyUrl = new URL("../src/services/turso/ready.js", import.meta.url).href;
const connectionUrl = new URL("../src/services/turso/connection-manager.js", import.meta.url).href;
const loggerUrl = new URL("../src/services/logger.js", import.meta.url).href;
const tagsUrl = new URL("../src/services/tags.js", import.meta.url).href;
const contextUrl = new URL("../src/services/context.js", import.meta.url).href;

function runClientScenario(
  code: string,
  options: { configExtra?: Record<string, unknown>; fetchReply?: unknown } = {}
): any {
  const dir = mkdtempSync(join(tmpdir(), "omms-rerank-client-"));
  tempDirs.push(dir);
  const scriptPath = join(dir, "scenario.mjs");
  const script = `
import { mock } from "bun:test";

const searchCalls = [];
const fetchCalls = [];
const logs = [];
let candidates = [];

mock.module(${JSON.stringify(configUrl)}, () => ({
  CONFIG: {
    maxMemories: 10,
    similarityThreshold: 0.5,
    chatMessage: { excludeCurrentSession: true },
    ...JSON.parse(process.env.OMMS_TEST_CONFIG_EXTRA ?? "{}"),
  },
  getActiveSpace: () => ({ id: "default", customStoragePath: false }),
}));
mock.module(${JSON.stringify(loggerUrl)}, () => ({
  log: (message, meta) => logs.push({ message, ...meta }),
}));
mock.module(${JSON.stringify(embeddingUrl)}, () => ({
  embeddingService: { embedWithTimeout: async () => new Float32Array([0.1]) },
}));
mock.module(${JSON.stringify(readyUrl)}, () => ({
  ensureTursoReady: async () => {},
}));
mock.module(${JSON.stringify(shardManagerUrl)}, () => ({
  tursoShardManager: { getAllShards: async () => [{ id: 1, dbPath: "/tmp/none.db" }] },
}));
mock.module(${JSON.stringify(connectionUrl)}, () => ({
  tursoConnectionManager: { getConnection: async () => { throw new Error("unused"); } },
}));
mock.module(${JSON.stringify(vectorSearchUrl)}, () => ({
  tursoVectorSearch: {
    searchAcrossShards: async (shards, queryVector, containerTag, limit, threshold, query) => {
      searchCalls.push({ limit, threshold, query, containerTag });
      // Same cut as the real implementation: threshold first, then the limit.
      const results = candidates
        .filter((result) => result.similarity >= threshold)
        .slice(0, limit);
      return { results, warnings: [] };
    },
  },
}));

const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  fetchCalls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
  const reply = JSON.parse(process.env.OMMS_TEST_FETCH_REPLY ?? "{}");
  return Response.json(reply);
};

const { memoryClient } = await import(${JSON.stringify(clientUrl)});
// The stubbed CONFIG; each search takes it as its config argument.
const { CONFIG: STUB_CONFIG } = await import(${JSON.stringify(configUrl)});
let captured;
${code}
globalThis.fetch = originalFetch;
console.log(JSON.stringify({ captured, searchCalls, fetchCalls, logs }));
`;
  writeFileSync(scriptPath, script);
  const proc = Bun.spawnSync(["bun", scriptPath], {
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      OMMS_TEST_CONFIG_EXTRA: JSON.stringify(options.configExtra ?? {}),
      OMMS_TEST_FETCH_REPLY: JSON.stringify(options.fetchReply ?? {}),
    },
  });
  const stdout = new TextDecoder().decode(proc.stdout).trim();
  if (proc.exitCode !== 0) {
    throw new Error(new TextDecoder().decode(proc.stderr));
  }
  return JSON.parse(stdout.split("\n").pop()!);
}

const memoryOperationsUrl = new URL("../src/core/memory-operations.js", import.meta.url).href;
const retrievalUrl = new URL("../src/core/retrieval.js", import.meta.url).href;

/**
 * Full-chain host-path scenario: the real memoryClient runs over mocked
 * embedding/shard/search layers with a fake global fetch, so a call through
 * buildRetrievalSection (Pi, OpenCode V2, Claude Code) or the manual memory
 * search exercises the real reranker decision.
 */
function runHostScenario(
  code: string,
  options: { configExtra?: Record<string, unknown> } = {}
): any {
  const dir = mkdtempSync(join(tmpdir(), "omms-rerank-host-"));
  tempDirs.push(dir);
  const scriptPath = join(dir, "scenario.mjs");
  const script = `
import { mock } from "bun:test";

const searchCalls = [];
const fetchCalls = [];
const formatted = [];
let candidates = [];

mock.module(${JSON.stringify(configUrl)}, () => ({
  CONFIG: {
    maxMemories: 10,
    similarityThreshold: 0.5,
    chatMessage: { excludeCurrentSession: true },
    memory: { defaultScope: "project" },
    autoCaptureLanguage: "en",
    ...JSON.parse(process.env.OMMS_TEST_CONFIG_EXTRA ?? "{}"),
  },
  isConfigured: () => true,
  refreshConfigIfChanged: () => {},
  getActiveSpace: () => ({ id: "default", customStoragePath: false }),
}));
mock.module(${JSON.stringify(loggerUrl)}, () => ({ log: () => {} }));
mock.module(${JSON.stringify(embeddingUrl)}, () => ({
  embeddingService: {
    embedWithTimeout: async () => new Float32Array([0.1]),
    warmup: async () => {},
    isWarmedUp: true,
    initError: null,
  },
}));
mock.module(${JSON.stringify(readyUrl)}, () => ({ ensureTursoReady: async () => {} }));
mock.module(${JSON.stringify(shardManagerUrl)}, () => ({
  tursoShardManager: { getAllShards: async () => [{ id: 1, dbPath: "/tmp/none.db" }] },
}));
mock.module(${JSON.stringify(connectionUrl)}, () => ({
  tursoConnectionManager: { getConnection: async () => { throw new Error("unused"); } },
}));
mock.module(${JSON.stringify(vectorSearchUrl)}, () => ({
  tursoVectorSearch: {
    searchAcrossShards: async (shards, queryVector, containerTag, limit, threshold, query) => {
      searchCalls.push({ limit, threshold, query, containerTag });
      const results = candidates
        .filter((result) => result.similarity >= threshold)
        .slice(0, limit);
      return { results, warnings: [] };
    },
  },
}));
mock.module(${JSON.stringify(tagsUrl)}, () => ({
  getTags: () => ({
    project: { tag: "omms_project_0123456789abcdef" },
    user: { userEmail: "user@example.com" },
  }),
}));
mock.module(${JSON.stringify(contextUrl)}, () => ({
  formatContextForPrompt: async (userId, memories) => {
    formatted.push(memories.results.map((r) => r.id));
    return memories.results.map((r) => r.memory).join("|");
  },
}));

const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  fetchCalls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
  const reply = JSON.parse(process.env.OMMS_TEST_FETCH_REPLY ?? "{}");
  return Response.json(reply);
};

const { memoryClient } = await import(${JSON.stringify(clientUrl)});
let captured;
${code}
globalThis.fetch = originalFetch;
console.log(JSON.stringify({ captured, searchCalls, fetchCalls, formatted }));
`;
  writeFileSync(scriptPath, script);
  const proc = Bun.spawnSync(["bun", scriptPath], {
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      OMMS_TEST_CONFIG_EXTRA: JSON.stringify(options.configExtra ?? {}),
      OMMS_TEST_FETCH_REPLY: JSON.stringify(
        options.fetchReply ?? {
          results: [
            { index: 1, relevance_score: 0.9 },
            { index: 0, relevance_score: 0.2 },
          ],
        }
      ),
    },
  });
  const stdout = new TextDecoder().decode(proc.stdout).trim();
  if (proc.exitCode !== 0) {
    throw new Error(new TextDecoder().decode(proc.stderr));
  }
  return JSON.parse(stdout.split("\n").pop()!);
}

describe("host paths use the reranker", () => {
  const CANDIDATES = `
candidates = [
  { id: "mem_high", memory: "above the threshold", similarity: 0.75 },
  { id: "mem_low", memory: "below the threshold", similarity: 0.42 },
];
`;
  const RERANKER_ON = {
    rerankerEnabled: true,
    rerankerApiUrl: "http://127.0.0.1:3008/v1",
    rerankerModel: "Qwen3-Reranker-0.6B",
  };

  it("buildRetrievalSection (Pi, OpenCode V2, Claude Code) returns the reranked order", () => {
    const output = runHostScenario(
      `
${CANDIDATES}
const { buildRetrievalSection } = await import(${JSON.stringify(retrievalUrl)});
const { CONFIG } = await import(${JSON.stringify(configUrl)});
captured = await buildRetrievalSection("queue?", "/repo", "ses-1", true, undefined, CONFIG);
`,
      { configExtra: RERANKER_ON }
    );
    // The 0.42 memory is lifted above the 0.5 threshold and ordered first.
    expect(output.fetchCalls).toHaveLength(1);
    expect(output.formatted).toEqual([["mem_low", "mem_high"]]);
    expect(output.captured).toContain("below the threshold");
    expect(output.captured.indexOf("below")).toBeLessThan(output.captured.indexOf("above"));
  });

  it("the manual memory search uses the same reranked search", () => {
    const output = runHostScenario(
      `
${CANDIDATES}
const { executeMemoryOperation } = await import(${JSON.stringify(memoryOperationsUrl)});
captured = await executeMemoryOperation({ mode: "search", query: "queue?" }, { directory: "/repo", config: await import(${JSON.stringify(configUrl)}) });
`,
      { configExtra: RERANKER_ON }
    );
    expect(output.fetchCalls).toHaveLength(1);
    expect(output.captured.success).toBe(true);
    const ids = output.captured.results.map((r: { id: string }) => r.id);
    expect(ids).toEqual(["mem_low", "mem_high"]);
    expect(output.captured.results[0].content).toBe("below the threshold");
  });

  it("every host prompt path routes through buildRetrievalSection", () => {
    const repoRoot = join(import.meta.dir, "..");
    for (const relative of [
      "src/adapters/pi/session-context.ts",
      "src/v2/memory-bridge.ts",
      "src/services/hooks/claude-hook-context.ts",
    ]) {
      const source = readFileSync(join(repoRoot, relative), "utf8");
      expect(source, relative).toContain("buildRetrievalSection");
    }
  });

  it("injects nothing in buildRetrievalSection when rerankerMinScore drops every candidate", () => {
    const output = runHostScenario(
      `
${CANDIDATES}
const { buildRetrievalSection } = await import(${JSON.stringify(retrievalUrl)});
const { CONFIG } = await import(${JSON.stringify(configUrl)});
captured = await buildRetrievalSection("queue?", "/repo", "ses-1", true, undefined, CONFIG);
`,
      { configExtra: { ...RERANKER_ON, rerankerMinScore: 0.95 } }
    );
    expect(output.fetchCalls).toHaveLength(1);
    expect(output.captured).toBeNull();
    expect(output.formatted).toEqual([]);
  });
});

describe("memoryClient.searchMemories reranker wiring", () => {
  it("with the reranker off, keeps today's search call and result untouched", () => {
    const output = runClientScenario(`
candidates = [
  { id: "mem_high", memory: "kept", similarity: 0.75 },
  { id: "mem_low", memory: "cut", similarity: 0.42 },
];
captured = await memoryClient.searchMemories("query", "omms_project_0123456789abcdef", "project", {
  config: STUB_CONFIG,
});
`);
    expect(output.searchCalls).toEqual([
      { limit: 10, threshold: 0.5, query: "query", containerTag: "omms_project_0123456789abcdef" },
    ]);
    expect(output.fetchCalls).toEqual([]);
    expect(output.captured.results.map((r: { id: string }) => r.id)).toEqual(["mem_high"]);
  });

  it("with the reranker on, reads the pool, calls the server, and returns the reranked order", () => {
    const output = runClientScenario(
      `
candidates = [
  { id: "mem_high", memory: "high memory", similarity: 0.75 },
  { id: "mem_low", memory: "low memory", similarity: 0.42 },
];
captured = await memoryClient.searchMemories("query", "omms_project_0123456789abcdef", "project", {
  config: STUB_CONFIG,
});
`,
      {
        configExtra: {
          rerankerEnabled: true,
          rerankerApiUrl: "http://127.0.0.1:3008/v1",
          rerankerModel: "Qwen3-Reranker-0.6B",
        },
        fetchReply: {
          results: [
            { index: 1, relevance_score: 0.9 },
            { index: 0, relevance_score: 0.2 },
          ],
        },
      }
    );
    expect(output.searchCalls).toEqual([
      { limit: 50, threshold: 0, query: "query", containerTag: "omms_project_0123456789abcdef" },
    ]);
    expect(output.fetchCalls).toHaveLength(1);
    expect(output.fetchCalls[0].url).toBe("http://127.0.0.1:3008/v1/rerank");
    expect(output.fetchCalls[0].body.model).toBe("Qwen3-Reranker-0.6B");
    // The reply lifts index 1 (the 0.42 memory) to the top.
    expect(output.captured.results.map((r: { id: string }) => r.id)).toEqual([
      "mem_low",
      "mem_high",
    ]);
  });

  it("with the switch on but no URL, logs reranker_not_configured and searches normally", () => {
    const output = runClientScenario(
      `
candidates = [
  { id: "mem_high", memory: "kept", similarity: 0.75 },
  { id: "mem_low", memory: "cut", similarity: 0.42 },
];
captured = await memoryClient.searchMemories("query", "omms_project_0123456789abcdef", "project", {
  config: STUB_CONFIG,
});
`,
      { configExtra: { rerankerEnabled: true } }
    );
    expect(output.searchCalls).toEqual([
      { limit: 10, threshold: 0.5, query: "query", containerTag: "omms_project_0123456789abcdef" },
    ]);
    expect(output.fetchCalls).toEqual([]);
    expect(
      output.logs.some((entry: { code?: string }) => entry.code === "reranker_not_configured")
    ).toBe(true);
    expect(output.captured.results.map((r: { id: string }) => r.id)).toEqual(["mem_high"]);
  });

  it("snapshots the reranker settings at the start of the search", () => {
    const output = runClientScenario(
      `
candidates = [{ id: "mem_a", memory: "m", similarity: 0.9 }];
const { CONFIG } = await import(${JSON.stringify(configUrl)});
const search = memoryClient.searchMemories("query", "omms_project_0123456789abcdef", "project", {
  config: STUB_CONFIG,
});
// Flip the switch after entry, while awaits are still in flight.
CONFIG.rerankerEnabled = false;
captured = await search;
`,
      {
        configExtra: {
          rerankerEnabled: true,
          rerankerApiUrl: "http://127.0.0.1:3008/v1",
          rerankerModel: "Qwen3-Reranker-0.6B",
        },
        fetchReply: { results: [{ index: 0, relevance_score: 1 }] },
      }
    );
    // The entry snapshot had the reranker on, so the server was still called.
    expect(output.fetchCalls).toHaveLength(1);
    expect(output.captured.results.map((r: { id: string }) => r.id)).toEqual(["mem_a"]);
  });
});
