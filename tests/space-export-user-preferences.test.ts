import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { cleanupTursoTestDirectory, removeTestDir } from "./turso-test-utils.js";
import { renderPreferences, type PreferencesFile } from "../src/core/user-preferences/format.js";
import type { EvidenceEvent } from "../src/core/user-preferences/lifecycle.js";
import { sha256File } from "../src/services/legacy-migration.js";
import { backupSpace, verifyBackup } from "../src/services/spaces/backup.js";
import { deleteSpace } from "../src/services/spaces/delete.js";
import type { ExportSpaceOptions } from "../src/services/spaces/export-space.js";
import {
  createStoredSpace,
  spaceFiles,
  switchStoredSpace,
} from "../src/services/spaces/registry-store.js";
import { resetStoreHandles } from "../src/services/spaces/store-handles.js";
import { getProjectTagInfo } from "../src/services/tags.js";
import {
  readPreferenceInjection,
  resetContextPreferenceFingerprints,
  resolveContextPreferenceInjection,
} from "../src/services/user-preferences/injection.js";
import {
  USER_PREFERENCES_EVIDENCE_FILENAME,
  USER_PREFERENCES_FILENAME,
  USER_PREFERENCES_STATE_FILENAME,
  userPreferencesPathsForFolder,
} from "../src/services/user-preferences/paths.js";
import { SpaceExportDocumentSchema } from "../src/shared/api/space-export-schemas.js";

const HASH = "a1b2c3d4e5f60718";
const PROJECT_TAG = `omms_project_${HASH}`;
const HOME = "/Users/qa";

function hashFolder(folder: string): Map<string, string> {
  const hashes = new Map<string, string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else {
        const digest = createHash("sha256").update(readFileSync(full)).digest("hex");
        hashes.set(relative(folder, full), digest);
      }
    }
  };
  walk(folder);
  return hashes;
}

async function prepare(label: string): Promise<string> {
  const folder = mkdtempSync(join(tmpdir(), `space-pref-export-${label}-`));
  const { CONFIG } = await import("../src/config.js");
  CONFIG.storagePath = folder;
  CONFIG.embeddingDimensions = 4;
  return folder;
}

async function seedMemory(folder: string, id = "mem_pref_1"): Promise<void> {
  const { tursoVectorSearch } = await import("../src/services/turso/vector-search.js");
  const { openSpaceStore } = await import("../src/services/storage/space-store.js");
  const store = openSpaceStore(folder, "write");
  try {
    const shard = await store.shards.getWriteShard("project", HASH);
    const db = await store.connections.getConnection(shard.dbPath);
    await tursoVectorSearch.insertVector(db, {
      id,
      content: "shared project memory",
      vector: new Float32Array([1, 0, 0, 0]),
      containerTag: PROJECT_TAG,
      createdAt: 1000,
      updatedAt: 1000,
    });
    await store.shards.incrementVectorCount(shard.id);
  } finally {
    await store.close();
  }
}

function seedPreferences(
  folder: string,
  file: PreferencesFile,
  evidence: EvidenceEvent[] = [],
  state = { processed: ["pi:s1:m1"], baselines: [] }
): void {
  const paths = userPreferencesPathsForFolder(folder);
  writeFileSync(paths.preferencesPath, renderPreferences(file), "utf8");
  writeFileSync(
    paths.evidencePath,
    evidence.map((event) => JSON.stringify(event)).join("\n") + (evidence.length > 0 ? "\n" : ""),
    "utf8"
  );
  writeFileSync(paths.statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

function baseOptions(folder: string, outPath: string): ExportSpaceOptions {
  return {
    folder,
    outPath,
    embeddingModel: "test-embed",
    embeddingDimensions: 4,
    ommsVersion: "9.9.9-test",
    homePath: HOME,
  };
}

async function runExport(options: ExportSpaceOptions) {
  const { exportSpace } = await import("../src/services/spaces/export-space.js");
  return exportSpace(options);
}

describe("space export with user preferences (Task 9.1)", () => {
  let folder = "";

  afterEach(async () => {
    await cleanupTursoTestDirectory();
    if (folder) await removeTestDir(folder);
    folder = "";
  });

  it("leaves user preferences out of a default export", async () => {
    folder = await prepare("default");
    await seedMemory(folder);
    seedPreferences(
      folder,
      {
        items: [
          { id: "p1", text: "Keep notes in /Users/jo/notes", state: "confirmed", support: 2 },
        ],
      },
      [
        {
          at: "2026-12-14T01:00:00.000Z",
          itemId: "p1",
          kind: "support",
          sessionId: "sess-1",
          projectPath: "/Users/jo/work/app",
          changedFiles: ["src/main.py"],
          text: "Keep notes in /Users/jo/notes",
        },
      ]
    );

    const outPath = join(folder, "out", "default.json");
    const result = await runExport(baseOptions(folder, outPath));

    expect(result.written).toBe(true);
    const raw = readFileSync(outPath, "utf8");
    const document = JSON.parse(raw) as Record<string, unknown>;
    expect(document.userPreferences).toBeUndefined();
    expect(raw).not.toContain("userPreferences");
    expect(raw).not.toContain("Keep notes");
  });

  it("exports scrubbed preferences and evidence under --include-profile and handles manual events with empty projectPath", async () => {
    folder = await prepare("optin");
    await seedMemory(folder);

    const appProjectPath = "/Users/jo/work/app";
    const expectedAppTag = getProjectTagInfo(appProjectPath).tag;
    const cwdTag = getProjectTagInfo(process.cwd()).tag;

    seedPreferences(
      folder,
      {
        items: [
          {
            id: "p1",
            text: "Keep notes in /Users/jo/notes and copy jo@example.org",
            state: "confirmed",
            support: 2,
          },
          {
            id: "p2",
            text: "Use British spelling in docs",
            state: "candidate",
            support: 1,
          },
          {
            id: "p3",
            text: "Add a Tested with line to commits",
            state: "retired",
            support: 2,
          },
          {
            id: "p4",
            text: "<private>Never export this secret rule</private>",
            state: "confirmed",
            support: 2,
          },
        ],
      },
      [
        {
          at: "2026-12-14T01:00:00.000Z",
          itemId: "p1",
          kind: "support",
          sessionId: "sess-1",
          projectPath: appProjectPath,
          changedFiles: ["src/main.py", "tests/test_main.py"],
          text: "Keep notes in /Users/jo/notes and copy jo@example.org",
        },
        {
          at: "2026-12-14T02:00:00.000Z",
          itemId: "p2",
          kind: "manual",
          action: "add",
          sessionId: "web-manual",
          projectPath: "",
          changedFiles: [],
          text: "Use British spelling in docs",
        },
        {
          at: "2026-12-14T03:00:00.000Z",
          itemId: "p3",
          kind: "manual",
          action: "retire",
          previousState: "confirmed",
          sessionId: "web-manual",
          projectPath: "",
          changedFiles: [],
          text: "Add a Tested with line to commits",
        },
        {
          at: "2026-12-14T00:30:00.000Z",
          itemId: "p99",
          kind: "support",
          sessionId: "sess-old",
          projectPath: appProjectPath,
          changedFiles: ["old.py"],
          text: "Deleted preference that must not leak",
        },
      ]
    );

    const beforeHashes = hashFolder(folder);
    const outPath = join(folder, "..", `pref-optin-${Date.now()}.json`);
    try {
      const result = await runExport({ ...baseOptions(folder, outPath), includeProfile: true });
      expect(result.written).toBe(true);
      expect(hashFolder(folder)).toEqual(beforeHashes);

      const raw = readFileSync(outPath, "utf8");
      const document = SpaceExportDocumentSchema.parse(JSON.parse(raw)) as Record<string, unknown>;
      const userPreferences = document.userPreferences as {
        items: Array<{
          id: string;
          text: string;
          state: string;
          support: number;
          evidence: Array<Record<string, unknown>>;
        }>;
      };

      expect(userPreferences).toBeDefined();
      expect(userPreferences.items.map((item) => item.id)).toEqual(["p1", "p2", "p3"]);

      const p1 = userPreferences.items[0]!;
      expect(p1).toEqual({
        id: "p1",
        text: "Keep notes in ~/notes and copy <email>",
        state: "confirmed",
        support: 2,
        evidence: [
          {
            at: "2026-12-14T01:00:00.000Z",
            kind: "support",
            projectTag: expectedAppTag,
            text: "Keep notes in ~/notes and copy <email>",
          },
        ],
      });

      const p2 = userPreferences.items[1]!;
      expect(p2.evidence).toEqual([
        {
          at: "2026-12-14T02:00:00.000Z",
          kind: "manual",
          action: "add",
          text: "Use British spelling in docs",
        },
      ]);
      expect(p2.evidence[0]!.projectTag).toBeUndefined();
      expect(p2.evidence[0]!.projectTag).not.toBe(cwdTag);

      const p3 = userPreferences.items[2]!;
      expect(p3.evidence).toEqual([
        {
          at: "2026-12-14T03:00:00.000Z",
          kind: "manual",
          action: "retire",
          previousState: "confirmed",
          text: "Add a Tested with line to commits",
        },
      ]);

      expect(raw).not.toContain("/Users/jo");
      expect(raw).not.toContain("jo@example.org");
      expect(raw).not.toContain("src/main.py");
      expect(raw).not.toContain("tests/test_main.py");
      expect(raw).not.toContain("changedFiles");
      expect(raw).not.toContain("projectPath");
      expect(raw).not.toContain("Never export this secret rule");
      expect(raw).not.toContain("Deleted preference");
      expect(raw).not.toContain(cwdTag);
      expect(result.counts.pathsReplaced).toBe(2);
      expect(result.counts.emailsReplaced).toBe(2);
    } finally {
      if (existsSync(outPath)) {
        await removeTestDir(outPath);
      }
    }
  });

  it("accepts null projectTag on manual events in SpaceExportDocumentSchema", () => {
    const parsed = SpaceExportDocumentSchema.parse({
      format: "omms-space-export",
      schemaVersion: 1,
      exportedAt: "2026-12-14T00:00:00.000Z",
      ommsVersion: "9.9.9",
      embedding: { model: "test-embed", dimensions: 4 },
      memories: [],
      userPreferences: {
        items: [
          {
            id: "p1",
            text: "Keep commit subjects short",
            state: "confirmed",
            support: 0,
            evidence: [
              {
                at: "2026-12-14T02:00:00.000Z",
                kind: "manual",
                action: "add",
                projectTag: null,
                text: "Keep commit subjects short",
              },
            ],
          },
        ],
      },
    }) as Record<string, unknown>;

    expect(parsed.userPreferences).toBeDefined();
  });
});

describe("space backup and delete with user preferences (Task 9.2)", () => {
  let root = "";

  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    root = "";
  });

  it("backs up the three user-preferences files with matching checksums and skips lock and tmp files", async () => {
    root = mkdtempSync(join(tmpdir(), "space-pref-backup-"));
    const files = spaceFiles(root);
    const created = await createStoredSpace(files, "Experiments");
    const spaceFolder = join(files.spacesRoot, created.id);

    seedPreferences(
      spaceFolder,
      {
        items: [{ id: "p1", text: "Use British spelling in docs", state: "confirmed", support: 2 }],
      },
      [
        {
          at: "2026-12-14T01:00:00.000Z",
          itemId: "p1",
          kind: "support",
          sessionId: "s1",
          projectPath: "/repo/a",
          changedFiles: ["README.md"],
          text: "Use British spelling in docs",
        },
      ]
    );
    mkdirSync(join(spaceFolder, ".write-locks"), { recursive: true });
    writeFileSync(join(spaceFolder, ".write-locks", "user-preferences.lock"), '{"pid":1}', "utf8");
    writeFileSync(join(spaceFolder, "stray.lock"), "lock", "utf8");
    writeFileSync(join(spaceFolder, "user-preferences.md.999.1.tmp"), "partial write", "utf8");
    writeFileSync(join(spaceFolder, "user-preferences-state.json.tmp"), "{}", "utf8");

    const { backupPath, manifest } = await backupSpace({
      space: { id: created.id, name: created.name },
      spaceFolder,
      backupsRoot: files.backupsRoot,
      ommsVersion: "9.9.9-test",
    });

    verifyBackup(backupPath, manifest);

    const manifestPaths = manifest.files.map((entry) => entry.path).sort();
    expect(manifestPaths).toEqual(
      [
        USER_PREFERENCES_EVIDENCE_FILENAME,
        USER_PREFERENCES_FILENAME,
        USER_PREFERENCES_STATE_FILENAME,
      ].sort()
    );

    for (const rel of manifestPaths) {
      const entry = manifest.files.find((f) => f.path === rel)!;
      expect(entry.sha256).toBe(sha256File(join(spaceFolder, rel)));
      expect(readFileSync(join(backupPath, rel), "utf8")).toBe(
        readFileSync(join(spaceFolder, rel), "utf8")
      );
    }

    expect(existsSync(join(backupPath, ".write-locks", "user-preferences.lock"))).toBe(false);
    expect(existsSync(join(backupPath, "stray.lock"))).toBe(false);
    expect(existsSync(join(backupPath, "user-preferences.md.999.1.tmp"))).toBe(false);
    expect(existsSync(join(backupPath, "user-preferences-state.json.tmp"))).toBe(false);
  });

  it("deleting a space backs up preferences without lock/tmp files and removes the preferences files", async () => {
    root = mkdtempSync(join(tmpdir(), "space-pref-delete-"));
    const files = spaceFiles(root);
    const created = await createStoredSpace(files, "Experiments");
    const spaceFolder = join(files.spacesRoot, created.id);

    seedPreferences(spaceFolder, {
      items: [{ id: "p1", text: "Keep PRs focused", state: "confirmed", support: 2 }],
    });
    mkdirSync(join(spaceFolder, ".write-locks"), { recursive: true });
    writeFileSync(join(spaceFolder, ".write-locks", "user-preferences.lock"), '{"pid":1}', "utf8");
    writeFileSync(join(spaceFolder, "user-preferences.md.42.1.tmp"), "partial", "utf8");

    const deleted = await deleteSpace(files, created.id, { ommsVersion: "9.9.9-test" });

    expect(deleted.leftoverFolder).toBeUndefined();
    expect(existsSync(spaceFolder)).toBe(false);
    expect(existsSync(join(spaceFolder, USER_PREFERENCES_FILENAME))).toBe(false);
    expect(existsSync(join(spaceFolder, USER_PREFERENCES_EVIDENCE_FILENAME))).toBe(false);
    expect(existsSync(join(spaceFolder, USER_PREFERENCES_STATE_FILENAME))).toBe(false);

    expect(existsSync(join(deleted.backupPath, USER_PREFERENCES_FILENAME))).toBe(true);
    expect(existsSync(join(deleted.backupPath, USER_PREFERENCES_EVIDENCE_FILENAME))).toBe(true);
    expect(existsSync(join(deleted.backupPath, USER_PREFERENCES_STATE_FILENAME))).toBe(true);
    expect(existsSync(join(deleted.backupPath, ".write-locks", "user-preferences.lock"))).toBe(
      false
    );
    expect(existsSync(join(deleted.backupPath, "user-preferences.md.42.1.tmp"))).toBe(false);
  });
});

describe("space isolation and switching for preference injection (Task 9.3)", () => {
  let root = "";

  afterEach(async () => {
    resetContextPreferenceFingerprints();
    await resetStoreHandles();
    if (root) rmSync(root, { recursive: true, force: true });
    root = "";
  });

  it("starts a new space with no injected preference and switches injection to the active space's file", async () => {
    root = mkdtempSync(join(tmpdir(), "space-pref-switch-"));
    const ommsDir = join(root, "omms");
    const defaultFolder = join(ommsDir, "data");
    mkdirSync(defaultFolder, { recursive: true });
    const files = spaceFiles(ommsDir);
    const pathsOptions = { ommsDir, globalConfig: { storagePath: defaultFolder } };
    const config = { userPreferences: true, userPreferencesTokenBudget: 400 };

    seedPreferences(defaultFolder, {
      items: [{ id: "p1", text: "Use British spelling in docs", state: "confirmed", support: 2 }],
    });
    const defaultBefore = readFileSync(join(defaultFolder, USER_PREFERENCES_FILENAME), "utf8");

    await resetStoreHandles();
    const fromDefault = readPreferenceInjection({ config, pathsOptions });
    expect(fromDefault).not.toBeNull();
    expect(fromDefault!.text).toContain("Use British spelling in docs");

    const experiments = await createStoredSpace(files, "Experiments");
    await switchStoredSpace(files, experiments.id);
    await resetStoreHandles();

    expect(readPreferenceInjection({ config, pathsOptions })).toBeNull();
    expect(readFileSync(join(defaultFolder, USER_PREFERENCES_FILENAME), "utf8")).toBe(
      defaultBefore
    );

    const experimentsFolder = join(files.spacesRoot, experiments.id);
    seedPreferences(experimentsFolder, {
      items: [{ id: "p1", text: "Prefer concise commit subjects", state: "confirmed", support: 2 }],
    });

    const fromExperiments = readPreferenceInjection({ config, pathsOptions });
    expect(fromExperiments).not.toBeNull();
    expect(fromExperiments!.text).toContain("Prefer concise commit subjects");
    expect(fromExperiments!.text).not.toContain("Use British spelling in docs");

    const contextFirst = resolveContextPreferenceInjection({
      config,
      pathsOptions,
      sessionId: "sess-switch",
    });
    expect(contextFirst?.text).toContain("Prefer concise commit subjects");

    await switchStoredSpace(files, "default");
    await resetStoreHandles();

    const backToDefault = readPreferenceInjection({ config, pathsOptions });
    expect(backToDefault).not.toBeNull();
    expect(backToDefault!.text).toContain("Use British spelling in docs");
    expect(backToDefault!.text).not.toContain("Prefer concise commit subjects");

    const contextAfterSwitch = resolveContextPreferenceInjection({
      config,
      pathsOptions,
      sessionId: "sess-switch",
    });
    expect(contextAfterSwitch?.text).toContain("Use British spelling in docs");
  });
});
