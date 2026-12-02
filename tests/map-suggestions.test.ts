import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { CONFIG } from "../src/config.js";
import {
  directoryMapsView,
  readOpencodeWorktrees,
  readStoreProjects,
  suggestMapTarget,
  suggestMapTargets,
} from "../src/importer/map-suggestions.js";
import { notProjectReason } from "../src/importer/map-suggestion-rules.js";
import { recordUnresolvedDirectories } from "../src/services/storage/backfill-state.js";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch (error) {
      // Windows can hold a closed SQLite file for a moment (EBUSY). A leftover temp folder is harmless there.
      if (process.platform !== "win32") throw error;
    }
  }
});

function root() {
  const dir = mkdtempSync(join(tmpdir(), "omms-suggest-"));
  dirs.push(dir);
  return dir;
}

function repo(path: string) {
  mkdirSync(join(path, ".git"), { recursive: true });
  return path;
}

/** A linked worktree of `main`: a `.git` file pointing into the main repository. */
function linkedWorktree(main: string, path: string) {
  mkdirSync(join(main, ".git", "worktrees", basename(path)), { recursive: true });
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, ".git"), `gitdir: ${join(main, ".git", "worktrees", basename(path))}\n`);
  return path;
}

const map = (target: string, confidence: string) => ({ kind: "map", target, confidence });

describe("directory map suggestions", () => {
  it("suggests the main repository of a deleted sibling worktree", () => {
    const home = root();
    const code = join(home, "code");
    const app = repo(join(code, "app"));
    repo(join(code, "ap"));
    mkdirSync(join(code, "apple"));
    expect(suggestMapTarget(join(code, "app-feat-x"), { home })).toEqual(map(app, "name"));
  });

  it("suggests a known project for a nested workspace path", () => {
    const base = root();
    const app = repo(join(base, "code", "app"));
    const other = repo(join(base, "code", "other"));
    mkdirSync(join(base, "orca", "workspaces"), { recursive: true });
    const missing = join(base, "orca", "workspaces", "app", "feat-x");
    expect(suggestMapTarget(missing, { knownProjects: [{ path: other }], home: base })).toEqual(
      map(app, "name")
    );
  });

  it("gives no suggestion for a directory with no candidate", () => {
    const base = root();
    const directories = [{ directory: join(base, "tmp-xyz"), sessions: 2 }];
    expect(suggestMapTargets(directories, { home: base })).toEqual([
      { directory: join(base, "tmp-xyz"), sessions: 2, suggestion: null },
    ]);
  });

  it("falls back to OpenCode's recorded worktree, read without writing", async () => {
    const base = root();
    const worktree = mkdirSync(join(base, "project"), { recursive: true })!;
    const dbPath = join(base, "opencode.db");
    const db = new DatabaseSync(dbPath);
    db.exec(`CREATE TABLE project (id TEXT, worktree TEXT);
      CREATE TABLE session (id TEXT, project_id TEXT, parent_id TEXT, directory TEXT, time_created INTEGER);
      CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
      CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);`);
    db.prepare("INSERT INTO project VALUES (?, ?)").run("p", worktree);
    const missing = join(base, "zz-deleted", "sub");
    db.prepare("INSERT INTO session VALUES (?, ?, ?, ?, ?)").run("s", "p", null, missing, 1);
    db.close();
    const hash = () => createHash("sha256").update(readFileSync(dbPath)).digest("hex");
    const before = hash();
    const entries = readdirSync(base).sort();

    const worktrees = await readOpencodeWorktrees(dbPath);
    const opencodeWorktree = (dir: string) => worktrees.get(dir);
    expect(suggestMapTarget(missing, { opencodeWorktree, home: base })).toEqual(
      map(worktree, "exact")
    );
    expect(hash()).toBe(before);
    expect(readdirSync(base).sort()).toEqual(entries);
  });
});

describe("the suggestion search stays local", () => {
  it("never suggests a folder from the filesystem root or beside the home folder", () => {
    const base = root();
    const home = join(base, "home", "me");
    mkdirSync(home, { recursive: true });
    // A project next to the home folder, and one directly under the "root".
    repo(join(base, "home", "tmp"));
    repo(join(base, "scratch"));
    const context = { home };
    // Walking up from a missing folder under home must not scan beside home.
    expect(suggestMapTarget(join(home, "tmp-gone", "x"), context)).toBeNull();
    // A missing folder beside home must not scan the folder that holds home.
    // (The test home sits in a temporary folder, so it may be proposed for Ignore.)
    expect(suggestMapTarget(join(base, "home", "tmp-feat"), context)?.kind).not.toBe("map");
    // Still finds a real sibling inside home.
    const app = repo(join(home, "code", "app"));
    expect(suggestMapTarget(join(home, "code", "app-feat-x"), context)).toEqual(map(app, "name"));
  });
});

describe("the suggestion rules", () => {
  it("proposes to ignore folders that are not projects, with the reason", () => {
    const home = root();
    const reason = (path: string) => suggestMapTarget(path, { home });
    expect(reason("/private/tmp/pi-verify-repo")).toEqual({ kind: "ignore", reason: "temporary" });
    expect(reason("/tmp/scratch")).toEqual({ kind: "ignore", reason: "temporary" });
    expect(reason(join(home, ".pi", "agent", "npm", "node_modules", "pi-mcp-adapter"))).toEqual({
      kind: "ignore",
      reason: "node_modules",
    });
    expect(reason(join(home, "Library", "Application Support", "Open Design", "x"))).toEqual({
      kind: "ignore",
      reason: "app-data",
    });
    expect(reason(join(home, ".agents", "skills", "s-pi-agent-build"))).toEqual({
      kind: "ignore",
      reason: "skills",
    });
    expect(reason(join(home, ".claude", "skills", "s-x"))).toEqual({
      kind: "ignore",
      reason: "skills",
    });
    expect(reason(join(home, "code", "notes"))).toBeNull();
  });

  it("treats skills in Claude Code's configured folder as not a project", () => {
    const home = root();
    const claudeFolder = join(home, ".claude-work");
    const skills = { kind: "ignore", reason: "skills" };
    expect(suggestMapTarget(join(claudeFolder, "skills", "s-x"), { home, claudeFolder })).toEqual(
      skills
    );
    // Without a configured folder, the default ~/.claude still counts.
    expect(suggestMapTarget(join(home, ".claude", "skills", "s-x"), { home })).toEqual(skills);
    expect(suggestMapTarget(join(claudeFolder, "skills", "s-x"), { home })).toBeNull();
  });

  it("matches the stored remote for a recorded path with a trailing separator", () => {
    const home = root();
    const old = join(home, "old", "tool");
    const renamed = repo(join(home, "new", "tool-renamed"));
    const remote = "git@example.com:me/tool.git";
    const knownProjects = [
      { path: old, candidates: [old], remote },
      { path: renamed, candidates: [renamed], remote },
    ];
    expect(suggestMapTarget(`${old}/`, { home, knownProjects })).toEqual(map(renamed, "exact"));
  });

  it("never searches the home folder or a non-project folder for name matches", () => {
    const home = root();
    repo(join(home, "foo"));
    const modules = join(home, "x", "node_modules");
    repo(join(modules, "foo"));
    // Store projects directly in the home folder and inside node_modules.
    mkdirSync(join(home, "scratch"));
    mkdirSync(join(modules, "pkg"));
    const knownProjects = [{ path: join(home, "scratch") }, { path: join(modules, "pkg") }];
    expect(suggestMapTarget(join(home, "code", "foo-bar"), { home, knownProjects })).toBeNull();
  });

  it("reuses project checks within one request", () => {
    const home = root();
    const app = repo(join(home, "code", "app"));
    const rows = [{ directory: join(home, "code", "app-feat-x"), sessions: 1 }];
    expect(suggestMapTargets(rows, { home })[0].suggestion).toEqual(map(app, "name"));
    // A folder already checked in this request is not read from disk again.
    const projects = new Map([[app, false]]);
    expect(suggestMapTargets(rows, { home, projects })[0].suggestion).toBeNull();
  });

  it("matches folders whatever separator a recorded path uses", () => {
    // Windows paths can mix separators, such as `C:\\Users\\me/.agents/skills/x`.
    const home = "C:\\Users\\me";
    expect(suggestMapTarget("C:\\Users\\me\\.agents\\skills\\s-x", { home })).toEqual({
      kind: "ignore",
      reason: "skills",
    });
    expect(suggestMapTarget("C:\\Users\\me/.claude/skills/s-x", { home })).toEqual({
      kind: "ignore",
      reason: "skills",
    });
    expect(suggestMapTarget("/private/tmp\\pi-verify-repo", { home })).toEqual({
      kind: "ignore",
      reason: "temporary",
    });
  });

  it("flags a temporary folder inside the home folder, as on Windows", () => {
    // Windows keeps its temporary folder under the home folder (AppData\\Local\\Temp).
    const temp = tmpdir();
    const home = dirname(dirname(temp));
    expect(suggestMapTarget(join(temp, "scratch-123"), { home })).toEqual({
      kind: "ignore",
      reason: "temporary",
    });
  });

  it("flags a temporary folder nested under /tmp inside home while keeping home projects unignored", () => {
    const tempFolder = "/tmp/oacp-501/run-1";
    expect(
      notProjectReason("/tmp/oacp-501/run-1/scratch", "/tmp/oacp-501", undefined, tempFolder)
    ).toBe("temporary");
    expect(
      notProjectReason("/tmp/oacp-501/code/app", "/tmp/oacp-501", undefined, tempFolder)
    ).toBeNull();
    expect(
      notProjectReason(
        "/tmp/oacp-501/run-1/test-home/code/app",
        "/tmp/oacp-501/run-1/test-home",
        undefined,
        tempFolder
      )
    ).toBeNull();
  });

  it("maps to a new location the store recorded, only while its remote still matches", () => {
    const home = root();
    const old = join(home, "old", "app");
    const renamed = repo(join(home, "new", "app-renamed"));
    const remote = "git@example.com:me/app.git";
    const origin = (url: string) =>
      writeFileSync(join(renamed, ".git", "config"), `[remote "origin"]\n\turl = ${url}\n`);
    const knownProjects = [{ path: old, candidates: [old, renamed], remote }];
    origin(remote);
    expect(suggestMapTarget(old, { home, knownProjects })).toEqual(map(renamed, "exact"));
    // Another project now uses the recorded folder: no exact map to it.
    origin("git@example.com:someone/other.git");
    expect(suggestMapTarget(old, { home, knownProjects })?.kind).not.toBe("map");
  });

  it("maps to the one existing project with the same stored remote", () => {
    const home = root();
    const old = join(home, "old", "tool");
    const renamed = repo(join(home, "new", "tool-renamed"));
    const remote = "git@example.com:me/tool.git";
    const knownProjects = [
      { path: old, candidates: [old], remote },
      { path: renamed, candidates: [renamed], remote },
    ];
    expect(suggestMapTarget(old, { home, knownProjects })).toEqual(map(renamed, "exact"));
    const fork = repo(join(home, "new", "tool-fork"));
    knownProjects.push({ path: fork, candidates: [fork], remote });
    expect(suggestMapTarget(old, { home, knownProjects })).toBeNull();
  });

  it("follows OpenCode's recorded folder when it is missing too", () => {
    const home = root();
    const recorded = join(home, "clients", "team", "shop-2025");
    const moved = join(home, "projects", "templates", "shop-2025");
    mkdirSync(moved, { recursive: true });
    const missing = join(home, ".local", "share", "opencode", "worktree", "72a8", "feat-google");
    const context = {
      home,
      knownProjects: [{ path: moved }],
      opencodeWorktree: (dir: string) => (dir === missing ? recorded : undefined),
    };
    expect(suggestMapTarget(missing, context)).toEqual(map(moved, "name"));
  });

  it("maps a deleted worktree to the main repository, not a live linked worktree", () => {
    const home = root();
    const app = repo(join(home, "code", "app"));
    linkedWorktree(app, join(home, "code", "app-feat-x"));
    expect(suggestMapTarget(join(home, "code", "app-feat-x-2"), { home })).toEqual(
      map(app, "name")
    );
  });

  it("maps a moved folder to the one known project with its name", () => {
    const home = root();
    const missing = join(home, "clients", "shop-2025");
    const moved = join(home, "projects", "templates", "shop-2025");
    mkdirSync(moved, { recursive: true });
    expect(suggestMapTarget(missing, { home, knownProjects: [{ path: moved }] })).toEqual(
      map(moved, "name")
    );
    const second = join(home, "archive", "shop-2025");
    mkdirSync(second, { recursive: true });
    const knownProjects = [{ path: moved }, { path: second }];
    expect(suggestMapTarget(missing, { home, knownProjects })).toBeNull();
  });

  it("guesses a rename by name parts and initials", () => {
    const home = root();
    const ext = join(home, "ext");
    const renamed = repo(join(ext, "om-pi-subagents"));
    repo(join(ext, "om-pi"));
    const missing = join(ext, "opinionated-modular-pi-subagents-system-ompss");
    expect(suggestMapTarget(missing, { home })).toEqual(map(renamed, "guess"));
    // `om-pi` matches only one part exactly, and `ompts-todo` matches no part list.
    rmSync(renamed, { recursive: true });
    expect(suggestMapTarget(missing, { home })).toBeNull();
    repo(join(ext, "om-pi-todo"));
    expect(suggestMapTarget(join(ext, "ompts-todo"), { home })).toBeNull();
  });

  it("inherits an existing target from a saved map for a sibling deleted worktree", () => {
    const home = root();
    const code = join(home, "code");
    const target = repo(join(code, "om-systems", "omrs", "omrs"));
    const savedMaps = [{ from: join(code, "rag-mcp-feat-a"), to: target }];
    expect(suggestMapTarget(join(code, "rag-mcp-deps-major"), { home, savedMaps })).toEqual(
      map(target, "name")
    );
    // Direct root saved map also applies to sibling worktrees.
    const rootSaved = [{ from: join(code, "rag-mcp"), to: target }];
    expect(
      suggestMapTarget(join(code, "rag-mcp-exp5b-worker"), { home, savedMaps: rootSaved })
    ).toEqual(map(target, "name"));
    // Ambiguous saved maps pointing to two distinct existing targets return null.
    const otherTarget = repo(join(code, "other-repo"));
    const ambiguous = [
      { from: join(code, "rag-mcp-feat-a"), to: target },
      { from: join(code, "rag-mcp-feat-b"), to: otherTarget },
    ];
    expect(
      suggestMapTarget(join(code, "rag-mcp-deps-major"), { home, savedMaps: ambiguous })
    ).toBeNull();
    // Single-segment unrelated sibling names do not inherit without a worktree marker.
    const unrelatedSaved = [{ from: join(code, "my-blog"), to: target }];
    expect(
      suggestMapTarget(join(code, "my-notes"), { home, savedMaps: unrelatedSaved })
    ).toBeNull();
  });

  it("finds a repository moved into a nested subfolder up to 2 levels under a parent", () => {
    const home = root();
    const code = join(home, "code");
    const nested = repo(join(code, "group", "tool"));
    expect(suggestMapTarget(join(code, "tool-feat-x"), { home })).toEqual(map(nested, "name"));
    // Also matches an exact moved folder name inside a known project's parent.
    const anchor = repo(join(code, "anchor"));
    expect(
      suggestMapTarget(join(home, "clients", "tool"), {
        home,
        knownProjects: [{ path: anchor }],
      })
    ).toEqual(map(nested, "name"));
  });

  it("uses the first rule that gives a result", () => {
    const home = root();
    const missing = join(home, "clients", "shop");
    const renamed = repo(join(home, "new", "shop-renamed"));
    const sameName = join(home, "projects", "shop");
    mkdirSync(sameName, { recursive: true });
    const remote = "git@example.com:me/shop.git";
    const knownProjects = [
      { path: missing, candidates: [missing], remote },
      { path: renamed, remote },
      { path: sameName },
    ];
    // Same remote (rule 2) wins over the moved-folder name match (rule 5).
    expect(suggestMapTarget(missing, { home, knownProjects })).toEqual(map(renamed, "exact"));
    // Not a project (rule 1) wins over a deleted-worktree name match (rule 4).
    const modules = join(home, "code", "node_modules");
    repo(join(modules, "app"));
    expect(suggestMapTarget(join(modules, "app-feat-x"), { home })).toEqual({
      kind: "ignore",
      reason: "node_modules",
    });
  });
});

describe("the Directory maps view", () => {
  const previous = {
    storagePath: CONFIG.storagePath,
    ignored: CONFIG.importIgnoredDirectories,
    maps: CONFIG.importPathMaps,
  };
  afterEach(() => {
    CONFIG.storagePath = previous.storagePath;
    CONFIG.importIgnoredDirectories = previous.ignored;
    CONFIG.importPathMaps = previous.maps;
  });

  it("drops ignored directories from every host list and returns them", async () => {
    const storage = mkdtempSync(join(tmpdir(), "omms-maps-view-"));
    try {
      CONFIG.storagePath = storage;
      CONFIG.importPathMaps = [];
      CONFIG.importIgnoredDirectories = ["/x/scratch"];
      await recordUnresolvedDirectories("pi", [
        { directory: "/x/scratch", sessions: 6 },
        { directory: "/x/kept", sessions: 4 },
      ]);
      // A recorded path with a trailing separator is the same folder.
      await recordUnresolvedDirectories("claude-code", [{ directory: "/x/scratch/", sessions: 1 }]);
      const view = await directoryMapsView({ opencodeDbPath: join(storage, "none.db") });
      expect(view.ignored).toEqual(["/x/scratch"]);
      expect(view.pi.map((item) => item.directory)).toEqual(["/x/kept"]);
      expect(view["claude-code"]).toEqual([]);
      expect(Array.isArray(view.knownProjects)).toBe(true);
    } finally {
      await cleanupTursoTestDirectory(storage);
    }
  });

  it("returns sorted unique existing known projects in directoryMapsView", async () => {
    const storage = mkdtempSync(join(tmpdir(), "omms-maps-view-known-"));
    const base = root();
    try {
      const a = repo(join(base, "code", "alpha"));
      const b = repo(join(base, "code", "group", "beta"));
      CONFIG.storagePath = storage;
      CONFIG.importPathMaps = [{ from: join(base, "code", "alpha-old"), to: a }];
      CONFIG.importIgnoredDirectories = [];
      const view = await directoryMapsView({
        opencodeDbPath: join(storage, "none.db"),
        knownProjects: [{ path: a }, { path: join(base, "code", "gone") }],
        home: base,
      });
      expect(view.knownProjects).toEqual([a, b].sort());
    } finally {
      await cleanupTursoTestDirectory(storage);
    }
  });
});

describe("known projects from the memory store", () => {
  const previous = { storagePath: CONFIG.storagePath, dimensions: CONFIG.embeddingDimensions };
  afterEach(() => {
    CONFIG.storagePath = previous.storagePath;
    CONFIG.embeddingDimensions = previous.dimensions;
  });

  /** Every file under `dir` with its modification time and size. */
  function fileStamps(dir: string): Record<string, string> {
    const stamps: Record<string, string> = {};
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      const stat = statSync(path);
      stamps[path] = `${stat.mtimeMs}:${stat.size}`;
    }
    return stamps;
  }

  it("reads paths and remotes without writing the store or Git metadata", async () => {
    const base = mkdtempSync(join(tmpdir(), "omms-suggest-store-"));
    try {
      const home = join(base, "home");
      const old = join(home, "old", "tool");
      const renamed = repo(join(home, "new", "tool-renamed"));
      linkedWorktree(renamed, join(home, "new", "tool-renamed-feat-x"));
      CONFIG.storagePath = join(base, "storage");
      CONFIG.embeddingDimensions = 2;
      expect(await readStoreProjects(renamed)).toEqual([]);
      expect(existsSync(CONFIG.storagePath)).toBe(false);

      const { getProjectTagInfo } = await import("../src/services/tags.js");
      const { tursoShardManager } = await import("../src/services/turso/shard-manager.js");
      const { tursoConnectionManager } =
        await import("../src/services/turso/connection-manager.js");
      const { tursoVectorSearch } = await import("../src/services/turso/vector-search.js");
      const remote = "git@example.com:me/tool.git";
      for (const [index, projectPath] of [old, renamed].entries()) {
        const tag = getProjectTagInfo(projectPath);
        const shard = await tursoShardManager.createShard("project", `${index}`.repeat(16), 0);
        const db = await tursoConnectionManager.getConnection(shard.dbPath);
        await tursoVectorSearch.insertVector(db, {
          id: `mem_${index}`,
          content: "note",
          vector: new Float32Array([1, 0]),
          containerTag: tag.tag,
          type: "project",
          createdAt: 100,
          updatedAt: 100,
          projectPath,
          projectName: tag.projectName,
          displayName: tag.displayName,
          gitRepoUrl: remote,
        });
        await tursoShardManager.incrementVectorCount(shard.id);
      }
      // The web server's memory routes open the store first; its startup gate is not part of this read.
      const { ensureTursoReady } = await import("../src/services/turso/ready.js");
      await ensureTursoReady();
      const before = { store: fileStamps(CONFIG.storagePath), git: fileStamps(home) };

      const knownProjects = await readStoreProjects(renamed);
      expect(knownProjects).toEqual(
        expect.arrayContaining([
          { path: old, candidates: [old], remote },
          { path: renamed, candidates: [renamed], remote },
        ])
      );
      const suggestions = suggestMapTargets(
        [
          { directory: old, sessions: 1 },
          { directory: join(home, "new", "tool-renamed-feat-x-2"), sessions: 1 },
        ],
        { home, knownProjects }
      );
      expect(suggestions.map((item) => item.suggestion)).toEqual([
        map(renamed, "exact"),
        map(renamed, "name"),
      ]);
      expect(fileStamps(home)).toEqual(before.git);
      // Existing store files stay unchanged; a read may open a SQLite side file.
      const after = fileStamps(CONFIG.storagePath);
      for (const [path, stamp] of Object.entries(before.store)) expect(after[path]).toBe(stamp);
    } finally {
      await cleanupTursoTestDirectory(base);
    }
  });
});
