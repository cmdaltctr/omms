import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  formatMemoriesForCompaction,
  stripRetrievalSections,
  wrapRetrievalSection,
} from "../src/core/retrieval.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const retrievalUrl = new URL("../src/core/retrieval.js", import.meta.url).href;
const clientUrl = new URL("../src/services/client.js", import.meta.url).href;
const configUrl = new URL("../src/config.js", import.meta.url).href;
const tagsUrl = new URL("../src/services/tags.js", import.meta.url).href;
const contextServiceUrl = new URL("../src/services/context.js", import.meta.url).href;

function runScenario(code: string, excludeCurrentSession = true): any {
  const dir = mkdtempSync(join(tmpdir(), "omms-core-retrieval-"));
  tempDirs.push(dir);
  const scriptPath = join(dir, "scenario.mjs");

  const script = `
import { mock } from "bun:test";

const searchQueries = [];
const formatted = [];
let results = [];


mock.module(${JSON.stringify(clientUrl)}, () => ({
  memoryClient: {
    searchMemories: async (query, tag) => {
      searchQueries.push([query, tag]);
      return { success: true, results, total: results.length, timing: 0 };
    },
  },
}));

mock.module(${JSON.stringify(tagsUrl)}, () => ({
  getTags: () => ({
    project: { tag: "omms_project_test" },
    user: { userEmail: "user@example.com" },
  }),
}));

mock.module(${JSON.stringify(contextServiceUrl)}, () => ({
  formatContextForPrompt: async (userId, memories) => {
    formatted.push([userId, memories.results.map((r) => r.id)]);
    if (memories.results.length === 0) return "";
    return "<memory_context>" + memories.results.map((r) => r.memory).join("|") + "</memory_context>";
  },
}));

const { buildRetrievalSection } = await import(${JSON.stringify(retrievalUrl)});
const { CONFIG } = await import(${JSON.stringify(configUrl)});
const EXCLUDE = ${excludeCurrentSession};
let captured;
${code}
console.log(JSON.stringify({ captured, searchQueries, formatted }));
`;

  writeFileSync(scriptPath, script);
  const proc = Bun.spawnSync(["bun", scriptPath], { stdout: "pipe", stderr: "pipe" });
  const stdout = new TextDecoder().decode(proc.stdout).trim();
  if (proc.exitCode !== 0) {
    throw new Error(new TextDecoder().decode(proc.stderr));
  }
  return JSON.parse(stdout.split("\n").pop()!);
}

describe("shared retrieval", () => {
  it("skips the search for an empty prompt", () => {
    const output = runScenario(
      `captured = await buildRetrievalSection("   ", "/repo", "ses-1", EXCLUDE, undefined, CONFIG);`
    );
    expect(output.captured).toBeNull();
    expect(output.searchQueries).toEqual([]);
  });

  it("returns null when nothing relevant is found", () => {
    const output = runScenario(
      `captured = await buildRetrievalSection("queue?", "/repo", "ses-1", EXCLUDE, undefined, CONFIG);`
    );
    expect(output.captured).toBeNull();
    expect(output.searchQueries).toEqual([["queue?", "omms_project_test"]]);
    // D3 calls formatContextForPrompt to check the user profile when injectProfile is enabled.
    expect(output.formatted).toEqual([["user@example.com", []]]);

    const off = runScenario(
      `captured = await buildRetrievalSection("queue?", "/repo", "ses-1", EXCLUDE, undefined, { ...CONFIG, injectProfile: false });`
    );
    expect(off.captured).toBeNull();
    expect(off.formatted).toEqual([]);
  });

  it("excludes memories from the current session when configured", () => {
    const output = runScenario(`
results = [
  { id: "own", memory: "from this session", similarity: 0.9, metadata: { sessionID: "ses-1" } },
  { id: "other", memory: "from another session", similarity: 0.8, metadata: { sessionID: "ses-2" } },
];
captured = await buildRetrievalSection("queue?", "/repo", "ses-1", EXCLUDE, undefined, CONFIG);
`);
    expect(output.captured).toBe("<memory_context>from another session</memory_context>");
    expect(output.formatted).toEqual([["user@example.com", ["other"]]]);
  });

  it("keeps current-session memories when exclusion is disabled", () => {
    const output = runScenario(
      `
results = [
  { id: "own", memory: "from this session", similarity: 0.9, metadata: { sessionID: "ses-1" } },
];
captured = await buildRetrievalSection("queue?", "/repo", "ses-1", EXCLUDE, undefined, CONFIG);
`,
      false
    );
    expect(output.formatted).toEqual([["user@example.com", ["own"]]]);
  });

  it("wraps a section in the omms-retrieval tag", () => {
    expect(wrapRetrievalSection("body")).toBe("<omms-retrieval>\nbody\n</omms-retrieval>");
  });

  it("strips a closed retrieval section and keeps an unclosed tag typed by the user", () => {
    const injected = wrapRetrievalSection("remembered fact");
    expect(stripRetrievalSections(`${injected}\nWhat is next?`)).toBe("What is next?");
    const typed = "<omms-retrieval> explain this tag to me";
    expect(stripRetrievalSections(typed)).toBe(typed);
  });

  it("formats restored session memories and strips a matching tags footer", () => {
    const text = formatMemoriesForCompaction([
      { memory: "Use WAL mode\n\nTags: db, queue", tags: ["queue", "db"] },
    ]);
    expect(text).toBe(
      "## Restored Session Memory\n\n### Memory 1\nUse WAL mode\n\nTags: queue, db\n\n"
    );
  });

  // Moved from the V1 compaction test: the V2 compaction hook uses the same formatter.
  it("appends one Tags line when the restored memory has no footer", () => {
    const text = formatMemoriesForCompaction([
      { memory: "Plain memory body without footer.", tags: ["decision"] },
    ]);
    expect(text.match(/^Tags: .*/gm) ?? []).toEqual(["Tags: decision"]);
  });

  it("keeps a trailing Tags line that does not match the structured tags", () => {
    const text = formatMemoriesForCompaction([
      {
        memory: "Imported note from the API.\n\nTags: user-authored evidence",
        tags: ["canonical"],
      },
    ]);
    expect(text).toContain("Imported note from the API.");
    expect(text.match(/^Tags: .*/gm) ?? []).toEqual([
      "Tags: user-authored evidence",
      "Tags: canonical",
    ]);
  });
});
