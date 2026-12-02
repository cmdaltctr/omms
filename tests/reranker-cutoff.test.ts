import { describe, expect, it } from "bun:test";
import { RerankError, type RerankerSettings } from "../src/services/reranker.js";
import {
  RERANKER_CALIBRATION_QUERIES,
  runRerankerCutoffSuggestion,
  suggestRerankerCutoff,
} from "../src/services/reranker-cutoff.js";

const SETTINGS: RerankerSettings = {
  apiUrl: "http://127.0.0.1:3008/v1",
  model: "Qwen3-Reranker-0.6B",
  timeoutMs: 2000,
};

describe("RERANKER_CALIBRATION_QUERIES", () => {
  it("contains at least 6 coding-project queries with one match, one near miss, and unrelated docs", () => {
    expect(RERANKER_CALIBRATION_QUERIES.length).toBeGreaterThanOrEqual(6);
    for (const item of RERANKER_CALIBRATION_QUERIES) {
      expect(item.query.trim().length).toBeGreaterThan(10);
      expect(item.match.id.length).toBeGreaterThan(0);
      expect(item.match.memory.trim().length).toBeGreaterThan(10);
      expect(item.nearMiss.id).not.toBe(item.match.id);
      expect(item.nearMiss.memory.trim().length).toBeGreaterThan(10);
      const nonMatches = [item.nearMiss, ...item.unrelated];
      expect(nonMatches.length).toBeGreaterThanOrEqual(3);
      const ids = new Set([item.match.id, ...nonMatches.map((doc) => doc.id)]);
      expect(ids.size).toBe(1 + nonMatches.length);
      const allText = [item.query, item.match.memory, ...nonMatches.map((doc) => doc.memory)].join(
        "\n"
      );
      expect(allText).not.toMatch(/\/Users\/|\/home\/|@/);
    }
  });
});

describe("suggestRerankerCutoff", () => {
  it("computes the rounded midpoint when lowestMatch is above highestNonMatch", () => {
    expect(suggestRerankerCutoff(0.62, 0.18)).toEqual({
      lowestMatch: 0.62,
      highestNonMatch: 0.18,
      suggested: 0.4,
    });
    expect(suggestRerankerCutoff(4.1, -2.3)).toEqual({
      lowestMatch: 4.1,
      highestNonMatch: -2.3,
      suggested: 0.9,
    });
    expect(suggestRerankerCutoff(-1.2, -4.6)).toEqual({
      lowestMatch: -1.2,
      highestNonMatch: -4.6,
      suggested: -2.9,
    });
    expect(suggestRerankerCutoff(0.333, 0.111)).toEqual({
      lowestMatch: 0.333,
      highestNonMatch: 0.111,
      suggested: 0.22,
    });
  });

  it("keeps narrow-gap suggestions inside (highestNonMatch, lowestMatch] instead of rounding past a bound", () => {
    for (const [low, high] of [
      [0.508, 0.506],
      [0.504, 0.502],
      [0.306, 0.305],
      [0.304, 0.303],
    ] as const) {
      const result = suggestRerankerCutoff(low, high);
      expect(result.suggested).not.toBeNull();
      expect(result.suggested!).toBeGreaterThan(high);
      expect(result.suggested!).toBeLessThanOrEqual(low);
    }
  });

  it("normalises -0 to 0", () => {
    const result = suggestRerankerCutoff(0.002, -0.004);
    expect(result.suggested).toBe(0);
    expect(Object.is(result.suggested, -0)).toBe(false);
  });

  it("returns suggested: null when scores overlap or tie", () => {
    expect(suggestRerankerCutoff(0.3, 0.41)).toEqual({
      lowestMatch: 0.3,
      highestNonMatch: 0.41,
      suggested: null,
    });
    expect(suggestRerankerCutoff(0.5, 0.5)).toEqual({
      lowestMatch: 0.5,
      highestNonMatch: 0.5,
      suggested: null,
    });
  });
});

describe("runRerankerCutoffSuggestion", () => {
  it("sends only the fixed calibration queries and docs, and computes the suggestion", async () => {
    const requests: Array<{ url: string; model: string; query: string; documents: string[] }> = [];
    const expectedQueries = new Map(
      RERANKER_CALIBRATION_QUERIES.map((item) => [
        item.query,
        [item.match.memory, item.nearMiss.memory, ...item.unrelated.map((doc) => doc.memory)],
      ])
    );

    let callIndex = 0;
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        model: string;
        query: string;
        documents: string[];
      };
      requests.push({
        url: String(url),
        model: body.model,
        query: body.query,
        documents: body.documents,
      });
      const matchScore = callIndex === 0 ? 0.62 : 0.85;
      const nearMissScore = callIndex === 1 ? 0.18 : 0.1;
      callIndex++;
      return Response.json({
        results: body.documents.map((_, index) => ({
          index,
          relevance_score: index === 0 ? matchScore : index === 1 ? nearMissScore : 0.05,
        })),
      });
    }) as typeof fetch;

    const result = await runRerankerCutoffSuggestion(SETTINGS, fakeFetch);
    expect(requests).toHaveLength(RERANKER_CALIBRATION_QUERIES.length);
    for (const req of requests) {
      expect(req.url).toBe("http://127.0.0.1:3008/v1/rerank");
      expect(req.model).toBe("Qwen3-Reranker-0.6B");
      expect(req.documents).toEqual(expectedQueries.get(req.query)!);
    }
    expect(result).toEqual({
      lowestMatch: 0.62,
      highestNonMatch: 0.18,
      suggested: 0.4,
    });
  });

  it("returns suggested: null when the reranker scores overlap across queries", async () => {
    let callIndex = 0;
    const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { documents: string[] };
      const matchScore = callIndex === 0 ? 0.3 : 0.7;
      const nearMissScore = callIndex === 1 ? 0.41 : 0.2;
      callIndex++;
      return Response.json({
        results: body.documents.map((_, index) => ({
          index,
          relevance_score: index === 0 ? matchScore : index === 1 ? nearMissScore : 0.1,
        })),
      });
    }) as typeof fetch;

    const result = await runRerankerCutoffSuggestion(SETTINGS, fakeFetch);
    expect(result).toEqual({
      lowestMatch: 0.3,
      highestNonMatch: 0.41,
      suggested: null,
    });
  });

  it("throws RerankError when the reranker server fails", async () => {
    const failingFetch = (async () => {
      throw new TypeError("connect ECONNREFUSED");
    }) as typeof fetch;

    const caught = await runRerankerCutoffSuggestion(SETTINGS, failingFetch).catch((err) => err);
    expect(caught).toBeInstanceOf(RerankError);
    expect((caught as RerankError).code).toBe("reranker_unreachable");
  });
});
