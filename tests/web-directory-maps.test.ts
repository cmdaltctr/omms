import { describe, expect, it } from "bun:test";
import {
  NO_DIRECTORY,
  confirmedEdits,
  countConfirmedActions,
  defaultTicks,
  groupSavedMaps,
  groupUnresolvedFamilies,
  ignorableRows,
  ignoreAllList,
  mergeAiSuggestions,
  reviewDirectoryMaps,
  type SuggestedDirectory,
  type UnresolvedAction,
} from "../web/src/lib/directory-maps.js";
import { mapsToSave } from "../web/src/lib/external-api-settings.js";
import {
  DEFAULT_PER_PAGE,
  paginate,
  sortItems,
} from "../web/src/lib/components/paged-list/paging.js";

describe("Directory map review helpers", () => {
  const rows: SuggestedDirectory[] = [
    {
      directory: "/code/app-feat-x",
      sessions: 3,
      suggestion: { kind: "map", target: "/code/app", confidence: "name" },
    },
    {
      directory: "/old/tool",
      sessions: 1,
      suggestion: { kind: "map", target: "/new/tool", confidence: "exact" },
    },
    {
      directory: "/ext/long-name",
      sessions: 2,
      suggestion: { kind: "map", target: "/ext/ln", confidence: "guess" },
    },
    { directory: "/tmp/scratch", sessions: 2, suggestion: { kind: "ignore", reason: "temporary" } },
    { directory: "/old/notes", sessions: 5, suggestion: null },
    { directory: NO_DIRECTORY, sessions: 4, suggestion: null },
  ];

  it("splits rows into maps with confidence, ignore proposals, and rows without a target", () => {
    const before = structuredClone(rows);
    const drafts = {};
    const review = reviewDirectoryMaps(rows, drafts);
    expect(review.maps).toEqual([
      { from: "/code/app-feat-x", to: "/code/app", sessions: 3, confidence: "name" },
      { from: "/old/tool", to: "/new/tool", sessions: 1, confidence: "exact" },
      { from: "/ext/long-name", to: "/ext/ln", sessions: 2, confidence: "guess" },
    ]);
    expect(review.ignores).toEqual([
      { directory: "/tmp/scratch", sessions: 2, reason: "temporary" },
    ]);
    expect(review.unmapped).toEqual(rows.slice(4));
    expect(drafts).toEqual({});
    expect(rows).toEqual(before);
  });

  it("ticks exact and name maps and every ignore proposal, never a guess", () => {
    const ticks = defaultTicks(reviewDirectoryMaps(rows, {}));
    expect([...ticks].sort()).toEqual(["/code/app-feat-x", "/old/tool", "/tmp/scratch"]);
  });

  it("counts an edited target as exact and keeps a cleared target unmapped", () => {
    const drafts = {
      "/ext/long-name": { directory: "/ext/long-name", target: " /ext/edited " },
      "/code/app-feat-x": { directory: "/code/app-feat-x", target: "" },
      "/tmp/scratch": { directory: "/tmp/scratch", target: "/manual" },
      "/unrelated": { directory: "/unrelated", target: "/other" },
    };
    const before = structuredClone(drafts);
    const review = reviewDirectoryMaps(rows, drafts);
    expect(review.maps).toEqual([
      { from: "/old/tool", to: "/new/tool", sessions: 1, confidence: "exact" },
      { from: "/ext/long-name", to: "/ext/edited", sessions: 2, confidence: "exact" },
      { from: "/tmp/scratch", to: "/manual", sessions: 2, confidence: "exact" },
    ]);
    expect(review.ignores).toEqual([]);
    expect(review.unmapped.map((row) => row.directory)).toEqual([
      "/code/app-feat-x",
      "/old/notes",
      NO_DIRECTORY,
    ]);
    expect(defaultTicks(review).has("/ext/long-name")).toBe(true);
    expect(drafts).toEqual(before);
  });

  it("combines repeated sources", () => {
    const review = reviewDirectoryMaps([rows[0], rows[0], rows[3], rows[3]], {});
    expect(review.maps).toEqual([
      { from: rows[0].directory, to: "/code/app", sessions: 6, confidence: "name" },
    ]);
    expect(review.ignores).toEqual([
      { directory: "/tmp/scratch", sessions: 4, reason: "temporary" },
    ]);
    expect(reviewDirectoryMaps([], {})).toEqual({ maps: [], ignores: [], unmapped: [] });
  });

  it("saves only ticked maps and ignores, keeping saved maps and ignored directories", () => {
    const saved = [
      { from: "/saved", to: "/keep" },
      { from: "/code/app-feat-x", to: "/old" },
    ];
    const ignored = ["/already/ignored"];
    const review = reviewDirectoryMaps(rows, {});
    const before = structuredClone({ saved, ignored });
    const edits = confirmedEdits(
      saved,
      ignored,
      review,
      new Set(["/code/app-feat-x", "/tmp/scratch"])
    );
    expect(edits).toEqual({
      importPathMaps: [
        { from: "/saved", to: "/keep" },
        { from: "/code/app-feat-x", to: "/code/app" },
      ],
      importIgnoredDirectories: ["/already/ignored", "/tmp/scratch"],
    });
    expect({ saved, ignored }).toEqual(before);
    // A key with nothing ticked is left out of the save.
    expect(confirmedEdits(saved, ignored, review, new Set(["/old/tool"]))).toEqual({
      importPathMaps: [...saved, { from: "/old/tool", to: "/new/tool" }],
    });
    expect(confirmedEdits(saved, ignored, review, new Set(["/tmp/scratch"]))).toEqual({
      importIgnoredDirectories: ["/already/ignored", "/tmp/scratch"],
    });
    expect(confirmedEdits(saved, ignored, review, new Set())).toEqual({});
  });

  it("groups saved maps by target, largest group first, then by path", () => {
    const groups = groupSavedMaps([
      { from: "/b-2", to: "/b" },
      { from: "/a-1", to: "/a" },
      { from: "/b-1", to: "/b" },
      { from: "/c-1", to: "/c" },
    ]);
    expect(groups).toEqual([
      {
        target: "/b",
        maps: [
          { from: "/b-1", to: "/b" },
          { from: "/b-2", to: "/b" },
        ],
      },
      { target: "/a", maps: [{ from: "/a-1", to: "/a" }] },
      { target: "/c", maps: [{ from: "/c-1", to: "/c" }] },
    ]);
  });

  it("saves removals only: saved maps minus the ones marked for removal", () => {
    const saved = [
      { from: "/a", to: "/x" },
      { from: "/b", to: "/y" },
    ];
    expect(mapsToSave(saved, new Set(["/a"]))).toEqual([{ from: "/b", to: "/y" }]);
    expect(mapsToSave(saved, new Set())).toEqual(saved);
  });
});

describe("Ignore all", () => {
  const rows: SuggestedDirectory[] = [
    { directory: "/private/tmp/oc-mem-phase1/project", sessions: 7, suggestion: null },
    {
      directory: "/Users/me/Open Design/x",
      sessions: 13,
      suggestion: { kind: "ignore", reason: "temporary" },
    },
    { directory: NO_DIRECTORY, sessions: 2, suggestion: null },
  ];

  it("lists every directory except the entry with no recorded directory", () => {
    expect(ignorableRows(rows).map((row) => row.directory)).toEqual([
      "/private/tmp/oc-mem-phase1/project",
      "/Users/me/Open Design/x",
    ]);
    expect(ignorableRows([{ directory: NO_DIRECTORY, sessions: 1, suggestion: null }])).toEqual([]);
  });

  it("adds the listed directories to the ignored list once, keeping the existing ones", () => {
    const existing = ["/old/ignored", "/private/tmp/oc-mem-phase1/project"];
    expect(ignoreAllList(existing, rows)).toEqual([
      "/old/ignored",
      "/private/tmp/oc-mem-phase1/project",
      "/Users/me/Open Design/x",
    ]);
    expect(existing).toEqual(["/old/ignored", "/private/tmp/oc-mem-phase1/project"]);
  });
});

describe("Worktree family grouping and interactive No target resolution", () => {
  const familyRows: SuggestedDirectory[] = [
    { directory: "/code/rag-mcp-harden-pipeline", sessions: 13, suggestion: null },
    { directory: "/code/rag-mcp-deps-major", sessions: 9, suggestion: null },
    { directory: "/code/rag-mcp-exp5b-worker", sessions: 4, suggestion: null },
    { directory: "/code/rag-mcp-feat-community", sessions: 4, suggestion: null },
    { directory: "/code/rag-original/llama_index", sessions: 2, suggestion: null },
    { directory: "/code/my-blog", sessions: 1, suggestion: null },
    { directory: "/code/my-notes", sessions: 1, suggestion: null },
    { directory: "/code/app-feat-a", sessions: 3, suggestion: null },
    { directory: "/code/app-fix-b", sessions: 2, suggestion: null },
    { directory: NO_DIRECTORY, sessions: 5, suggestion: null },
  ];

  it("groups sibling deleted worktrees without merging unrelated folders", () => {
    const { groups, noDirectory } = groupUnresolvedFamilies(familyRows);
    expect(noDirectory).toEqual({ directory: NO_DIRECTORY, sessions: 5, suggestion: null });

    const ragGroup = groups.find((g) => g.prefix === "rag-mcp");
    expect(ragGroup).toBeDefined();
    expect(ragGroup!.rows.map((r) => r.directory)).toEqual([
      "/code/rag-mcp-harden-pipeline",
      "/code/rag-mcp-deps-major",
      "/code/rag-mcp-exp5b-worker",
      "/code/rag-mcp-feat-community",
    ]);
    expect(ragGroup!.sessions).toBe(30);

    const appGroup = groups.find((g) => g.prefix === "app");
    expect(appGroup).toBeDefined();
    expect(appGroup!.rows.length).toBe(2);
    expect(appGroup!.sessions).toBe(5);

    // Unrelated single-segment siblings stay standalone.
    expect(groups.find((g) => g.id === "/code/my-blog")?.prefix).toBeNull();
    expect(groups.find((g) => g.id === "/code/my-notes")?.prefix).toBeNull();
    expect(groups.find((g) => g.id === "/code/rag-original/llama_index")?.prefix).toBeNull();
  });

  it("merges AI fallback suggestions only on unmatched rows and leaves AI proposals unticked", () => {
    const rows: SuggestedDirectory[] = [
      {
        directory: "/code/app-feat-x",
        sessions: 2,
        suggestion: { kind: "map", target: "/code/app", confidence: "name" },
      },
      { directory: "/code/rag-mcp-deps-major", sessions: 9, suggestion: null },
      { directory: "/code/scratch-temp", sessions: 1, suggestion: null },
    ];
    const merged = mergeAiSuggestions(rows, {
      "/code/app-feat-x": {
        kind: "map",
        target: "/code/wrong",
        confidence: "guess",
        source: "ai",
        reason: "Should not overwrite local rule",
      },
      "/code/rag-mcp-deps-major": {
        kind: "map",
        target: "/code/omrs",
        confidence: "guess",
        source: "ai",
        reason: "Renamed repository",
      },
      "/code/scratch-temp": {
        kind: "ignore",
        reason: "ai",
        source: "ai",
        detail: "Temporary scratch folder",
      },
    });
    const review = reviewDirectoryMaps(merged, {});
    expect(review.maps.find((m) => m.from === "/code/app-feat-x")?.to).toBe("/code/app");
    expect(review.maps.find((m) => m.from === "/code/rag-mcp-deps-major")).toMatchObject({
      to: "/code/omrs",
      confidence: "guess",
      source: "ai",
      reason: "Renamed repository",
    });
    expect(review.ignores).toEqual([
      {
        directory: "/code/scratch-temp",
        sessions: 1,
        reason: "ai",
        source: "ai",
        detail: "Temporary scratch folder",
      },
    ]);
    // Local name map starts ticked; AI map and AI ignore start unticked.
    expect([...defaultTicks(review)]).toEqual(["/code/app-feat-x"]);
  });

  it("saves family mappings, per-member overrides, and Ignore remaining in one payload", () => {
    const review = reviewDirectoryMaps(familyRows, {});
    const actions: Record<string, UnresolvedAction> = {
      "/code/rag-mcp-harden-pipeline": { kind: "map", target: "/code/omrs" },
      "/code/rag-mcp-deps-major": { kind: "map", target: "/code/omrs" },
      "/code/rag-mcp-exp5b-worker": { kind: "ignore" }, // member override
      "/code/my-blog": { kind: "ignore" },
    };
    expect(countConfirmedActions(review, new Set(), actions)).toEqual({
      mapCount: 2,
      ignoreCount: 2,
      total: 4,
    });
    const edits = confirmedEdits(
      [{ from: "/existing", to: "/keep" }],
      ["/already/ignored"],
      review,
      new Set(),
      actions
    );
    expect(edits).toEqual({
      importPathMaps: [
        { from: "/existing", to: "/keep" },
        { from: "/code/rag-mcp-harden-pipeline", to: "/code/omrs" },
        { from: "/code/rag-mcp-deps-major", to: "/code/omrs" },
      ],
      importIgnoredDirectories: ["/already/ignored", "/code/rag-mcp-exp5b-worker", "/code/my-blog"],
    });
  });

  it("pages unresolved directories, Saved maps, and Ignored directories at 5 per page", () => {
    expect(DEFAULT_PER_PAGE).toBe(5);
    const twentyTwo: SuggestedDirectory[] = Array.from({ length: 22 }, (_, i) => ({
      directory: `/code/dir-${String(i + 1).padStart(2, "0")}`,
      sessions: 22 - i,
      suggestion: null,
    }));
    twentyTwo.push({ directory: NO_DIRECTORY, sessions: 99, suggestion: null });
    const sorted = sortItems(
      twentyTwo,
      (a, b) => a.sessions - b.sessions || a.directory.localeCompare(b.directory),
      "desc",
      (row) => row.directory === NO_DIRECTORY
    );
    const page1 = paginate(sorted, 1, DEFAULT_PER_PAGE);
    const lastPage = paginate(sorted, page1.pageCount, DEFAULT_PER_PAGE);
    expect(page1.items.length).toBe(5);
    expect(page1.pageCount).toBe(5);
    expect(lastPage.items[lastPage.items.length - 1]?.directory).toBe(NO_DIRECTORY);

    // Unsaved edits from page 1 remain intact when reviewing all rows.
    const drafts = { "/code/dir-01": { directory: "/code/dir-01", target: "/code/omrs" } };
    const review = reviewDirectoryMaps(twentyTwo, drafts);
    expect(review.maps).toEqual([
      { from: "/code/dir-01", to: "/code/omrs", sessions: 22, confidence: "exact" },
    ]);
  });
});
