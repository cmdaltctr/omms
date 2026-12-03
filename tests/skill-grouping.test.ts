import { describe, expect, it } from "bun:test";
import {
  EMBED_BATCH_SIZE,
  SIMILARITY_THRESHOLD,
  groupByName,
  groupBySimilarity,
  nameWords,
  type EmbedFn,
  type GroupingResult,
} from "../src/services/skill-learning/skill-grouping.js";

const VALID_GROUP_NAME = /^[a-z0-9-]{1,40}$/;

function skills(...names: string[]) {
  return names.map((name) => ({ name }));
}

function expectValidGroupNames(result: GroupingResult) {
  for (const group of result.groups) {
    expect(group.name).toMatch(VALID_GROUP_NAME);
    expect(group.name).not.toBe("archived");
  }
}

describe("nameWords", () => {
  it("splits at dash, underscore and colon and lowercases", () => {
    expect(nameWords("Cloudflare_Workers:Deploy-now")).toEqual([
      "cloudflare",
      "workers",
      "deploy",
      "now",
    ]);
  });

  it("drops host prefixes, stop words and words under 3 characters", () => {
    expect(nameWords("s-omms-opsx-the-cloudflare-ab-and-workers")).toEqual([
      "cloudflare",
      "workers",
    ]);
    expect(nameWords("c-a-s")).toEqual([]);
  });
});

describe("groupByName", () => {
  it("groups skills that share their first topic word", () => {
    const result = groupByName(
      skills("cloudflare-workers", "cloudflare-email-service", "cloudflare-one", "graphify")
    );
    expect(result.method).toBe("name");
    expect(result.fallbackReason).toBeUndefined();
    expect(result.groups).toEqual([
      {
        name: "cloudflare",
        skills: ["cloudflare-email-service", "cloudflare-one", "cloudflare-workers"],
      },
    ]);
    expect(result.flat).toEqual(["graphify"]);
  });

  it("ignores host prefixes, stop words and short words when it finds the topic", () => {
    const result = groupByName(
      skills(
        "s-cloudflare-kv",
        "c-cloudflare-d1",
        "a_cloudflare_r2",
        "the-cloudflare-x",
        "ab-cloudflare-y"
      )
    );
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].name).toBe("cloudflare");
    expect(result.groups[0].skills).toHaveLength(5);
    expect(result.flat).toEqual([]);
  });

  it("splits colon names like opsx:explore and omms:remember", () => {
    const result = groupByName(
      skills("opsx:explore", "openspec-explore", "omms:memory", "omms:remember")
    );
    expect(result.groups).toEqual([
      { name: "explore", skills: ["openspec-explore", "opsx:explore"] },
    ]);
    expect(result.flat).toEqual(["omms:memory", "omms:remember"]);
  });

  it("keeps a one-skill group flat", () => {
    const result = groupByName(skills("docker-compose", "terraform-plan"));
    expect(result.groups).toEqual([]);
    expect(result.flat).toEqual(["docker-compose", "terraform-plan"]);
  });

  it("puts a skill with no topic word left in flat", () => {
    const result = groupByName(skills("s-a", "c-c", "cloudflare-one", "cloudflare-two"));
    expect(result.groups.map((g) => g.name)).toEqual(["cloudflare"]);
    expect(result.flat).toEqual(["c-c", "s-a"]);
  });

  it("lets a later word join a group that other skills start with", () => {
    const result = groupByName(
      skills("cloudflare-workers", "cloudflare-kv", "edge-cloudflare", "wrangler")
    );
    expect(result.groups).toEqual([
      {
        name: "cloudflare",
        skills: ["cloudflare-kv", "cloudflare-workers", "edge-cloudflare"],
      },
    ]);
    expect(result.flat).toEqual(["wrangler"]);
  });

  it("is deterministic and sorted whatever the input order", () => {
    const names = ["zeta-b", "alpha-two", "zeta-a", "alpha-one", "solo"];
    const forward = groupByName(skills(...names));
    const backward = groupByName(skills(...[...names].reverse()));
    expect(backward).toEqual(forward);
    expect(forward.groups.map((g) => g.name)).toEqual(["alpha", "zeta"]);
    expect(forward.groups[1].skills).toEqual(["zeta-a", "zeta-b"]);
  });

  it("never names a group archived, and keeps names valid", () => {
    const result = groupByName(skills("archived-one", "archived-two", "x.y.z-1", "x.y.z-2"));
    expectValidGroupNames(result);
    expect(result.groups).toHaveLength(2);
  });

  it("returns empty groups for empty input", () => {
    expect(groupByName([])).toEqual({ method: "name", groups: [], flat: [] });
  });
});

/** A fake embedder that maps each text to the vector of the first topic key the text starts with. */
function topicEmbed(topics: Record<string, number[]>, calls: string[][] = []): EmbedFn {
  return async (texts) => {
    calls.push([...texts]);
    return texts.map((text) => {
      const key = Object.keys(topics).find((k) => text.startsWith(k));
      if (!key) throw new Error(`no topic for ${text}`);
      return topics[key];
    });
  };
}

describe("groupBySimilarity", () => {
  const cloud = { name: "cloudflare-workers", description: "Deploy workers" };
  const cloud2 = { name: "cloudflare-kv", description: "Key value store" };
  const cloud3 = { name: "wrangler", description: "Cloudflare CLI" };
  const paper = { name: "paper-search", description: "Find papers" };
  const paper2 = { name: "paper-zotero", description: "Cite papers" };
  const lone = { name: "graphify", description: "Graphs" };
  const topics = {
    cloudflare: [1, 0, 0],
    wrangler: [0.99, 0.01, 0],
    paper: [0, 1, 0],
    graphify: [0, 0, 1],
  };

  it("clusters near vectors and labels each group from the most common name word", async () => {
    const result = await groupBySimilarity(
      [paper2, lone, cloud3, cloud, paper, cloud2],
      topicEmbed(topics)
    );
    expect(result.method).toBe("similarity");
    expect(result.fallbackReason).toBeUndefined();
    expect(result.groups).toEqual([
      { name: "cloudflare", skills: ["cloudflare-kv", "cloudflare-workers", "wrangler"] },
      { name: "paper", skills: ["paper-search", "paper-zotero"] },
    ]);
    expect(result.flat).toEqual(["graphify"]);
  });

  it("embeds the text name: description, or the name alone without a description", async () => {
    const calls: string[][] = [];
    await groupBySimilarity(
      [cloud, { name: "wrangler" }],
      topicEmbed({ cloudflare: [1, 0], wrangler: [1, 0] }, calls)
    );
    expect(calls).toEqual([["cloudflare-workers: Deploy workers", "wrangler"]]);
  });

  it("embeds in batches no larger than the batch size", async () => {
    const calls: string[][] = [];
    const many = Array.from({ length: 40 }, (_, i) => ({
      name: `skill-${String(i).padStart(3, "0")}`,
    }));
    expect(EMBED_BATCH_SIZE).toBeGreaterThan(0);
    expect(EMBED_BATCH_SIZE).toBeLessThan(many.length);
    await groupBySimilarity(many, topicEmbed({ skill: [1, 0] }, calls));
    expect(calls).toHaveLength(Math.ceil(many.length / EMBED_BATCH_SIZE));
    for (const batch of calls) expect(batch.length).toBeLessThanOrEqual(EMBED_BATCH_SIZE);
    expect(calls.flat()).toEqual(many.map((s) => s.name));
  });

  it("uses the named threshold constant as the merge point", async () => {
    const at = (cosine: number) =>
      topicEmbed({ alpha: [1, 0], beta: [cosine, Math.sqrt(1 - cosine * cosine)] });
    const pair = skills("alpha-one", "beta-two");
    expect(SIMILARITY_THRESHOLD).toBeGreaterThan(0);
    expect(SIMILARITY_THRESHOLD).toBeLessThan(1);
    const above = await groupBySimilarity(pair, at(SIMILARITY_THRESHOLD + 0.02));
    expect(above.groups).toHaveLength(1);
    const below = await groupBySimilarity(pair, at(SIMILARITY_THRESHOLD - 0.02));
    expect(below.groups).toHaveLength(0);
    expect(below.flat).toEqual(["alpha-one", "beta-two"]);
  });

  it("accepts a threshold override", async () => {
    const embed = topicEmbed({ alpha: [1, 0], beta: [0.8, 0.6] });
    const pair = skills("alpha-one", "beta-two");
    expect((await groupBySimilarity(pair, embed, { threshold: 0.7 })).groups).toHaveLength(1);
    expect((await groupBySimilarity(pair, embed, { threshold: 0.9 })).groups).toHaveLength(0);
  });

  it("uses average linkage, not single linkage", async () => {
    // A-B and B-C are 0.85 similar; A-C is about 0.45. Average linkage joins A and B,
    // then sees (0.45 + 0.85) / 2 = 0.65, below 0.75, and leaves C alone.
    const theta = Math.acos(0.85);
    const embed = topicEmbed({
      aaa: [1, 0],
      bbb: [Math.cos(theta), Math.sin(theta)],
      ccc: [Math.cos(2 * theta), Math.sin(2 * theta)],
    });
    const result = await groupBySimilarity(skills("ccc-x", "bbb-x", "aaa-x"), embed, {
      threshold: 0.75,
    });
    expect(result.groups).toEqual([{ name: "group-1", skills: ["aaa-x", "bbb-x"] }]);
    expect(result.flat).toEqual(["ccc-x"]);
  });

  it("is deterministic whatever the input order", async () => {
    const all = [cloud, cloud2, cloud3, paper, paper2, lone];
    const forward = await groupBySimilarity(all, topicEmbed(topics));
    const backward = await groupBySimilarity([...all].reverse(), topicEmbed(topics));
    expect(backward).toEqual(forward);
  });

  it("falls back to the most common description word, then group-n", async () => {
    const result = await groupBySimilarity(
      [
        { name: "alpha", description: "Manages invoices for accountants" },
        { name: "bravo", description: "Reads invoices quickly" },
        { name: "charlie", description: "Zebra" },
        { name: "delta", description: "Giraffe" },
      ],
      topicEmbed({ alpha: [1, 0], bravo: [1, 0], charlie: [0, 1], delta: [0, 1] })
    );
    expect(result.groups).toEqual([
      { name: "group-2", skills: ["charlie", "delta"] },
      { name: "invoices", skills: ["alpha", "bravo"] },
    ]);
  });

  it("gives colliding labels a unique suffix", async () => {
    const result = await groupBySimilarity(
      skills("cloudflare-a", "cloudflare-b", "cloudflare-c", "cloudflare-d"),
      topicEmbed({
        "cloudflare-a": [1, 0],
        "cloudflare-b": [1, 0],
        "cloudflare-c": [0, 1],
        "cloudflare-d": [0, 1],
      })
    );
    expect(result.groups.map((g) => g.name)).toEqual(["cloudflare", "cloudflare-2"]);
  });

  it("sanitises labels: valid characters, at most 40 characters, never archived", async () => {
    const longWord = "x".repeat(60);
    const result = await groupBySimilarity(
      skills(
        `${longWord}-a`,
        `${longWord}-b`,
        "archived-a",
        "archived-b",
        "weird.name-a",
        "weird.name-b"
      ),
      topicEmbed({ x: [1, 0, 0], archived: [0, 1, 0], weird: [0, 0, 1] })
    );
    expect(result.groups).toHaveLength(3);
    expectValidGroupNames(result);
    expect(result.groups.some((g) => g.name === "x".repeat(40))).toBe(true);
    expect(result.groups.some((g) => g.name.startsWith("group-"))).toBe(true);
  });

  it("does not call embed for fewer than two skills", async () => {
    const calls: string[][] = [];
    const embed = topicEmbed({ solo: [1] }, calls);
    expect(await groupBySimilarity([], embed)).toEqual({
      method: "similarity",
      groups: [],
      flat: [],
    });
    expect(await groupBySimilarity(skills("solo"), embed)).toEqual({
      method: "similarity",
      groups: [],
      flat: ["solo"],
    });
    expect(calls).toHaveLength(0);
  });

  it("falls back to by-name with a reason when embed fails", async () => {
    const input = skills("cloudflare-one", "cloudflare-two", "graphify");
    const result = await groupBySimilarity(input, async () => {
      throw new Error("connect ECONNREFUSED secret-key-123");
    });
    expect(result.method).toBe("name");
    expect(result.fallbackReason).toBeTruthy();
    expect(result.fallbackReason).not.toContain("secret-key-123");
    expect(result.groups).toEqual(groupByName(input).groups);
    expect(result.flat).toEqual(["graphify"]);
  });

  it("falls back with a timeout reason when embed never answers", async () => {
    const result = await groupBySimilarity(
      skills("cloudflare-one", "cloudflare-two"),
      () => new Promise(() => {}),
      { timeoutMs: 20 }
    );
    expect(result.method).toBe("name");
    expect(result.fallbackReason).toContain("in time");
    expect(result.groups.map((g) => g.name)).toEqual(["cloudflare"]);
  });

  it("falls back when the abort signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    let called = false;
    const result = await groupBySimilarity(
      skills("cloudflare-one", "cloudflare-two"),
      async (texts) => {
        called = true;
        return texts.map(() => [1]);
      },
      { signal: controller.signal }
    );
    expect(called).toBe(false);
    expect(result.method).toBe("name");
    expect(result.fallbackReason).toBeTruthy();
  });

  it("falls back when embed returns the wrong number of vectors", async () => {
    const result = await groupBySimilarity(skills("cloudflare-one", "cloudflare-two"), async () => [
      [1, 0],
    ]);
    expect(result.method).toBe("name");
    expect(result.fallbackReason).toBeTruthy();
  });
});
