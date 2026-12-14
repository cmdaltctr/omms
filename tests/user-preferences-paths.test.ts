import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registeredStoreResets, resetStoreHandles } from "../src/services/spaces/store-handles.js";
import {
  USER_PREFERENCES_EVIDENCE_FILENAME,
  USER_PREFERENCES_FILENAME,
  USER_PREFERENCES_PATHS_HANDLE,
  USER_PREFERENCES_STATE_FILENAME,
  resolveUserPreferencesPaths,
  userPreferencesPathsForFolder,
} from "../src/services/user-preferences/paths.js";

describe("user-preferences paths", () => {
  let root: string;
  let ommsDir: string;
  let globalStore: string;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "omms-user-pref-paths-"));
    ommsDir = join(root, "omms");
    globalStore = join(ommsDir, "data");
    mkdirSync(globalStore, { recursive: true });
    await resetStoreHandles();
  });

  afterEach(async () => {
    await resetStoreHandles();
    rmSync(root, { recursive: true, force: true });
  });

  function writeActiveSpace(id: string, name: string, createFolder = true): string {
    const spaceFolder = join(ommsDir, "spaces", id);
    if (createFolder) mkdirSync(spaceFolder, { recursive: true });
    writeFileSync(
      join(ommsDir, "spaces.json"),
      JSON.stringify({
        version: 1,
        activeSpaceId: id,
        spaces: [{ id, name, createdAt: "2026-12-14T00:00:00.000Z", archived: false }],
      }),
      "utf8"
    );
    return spaceFolder;
  }

  test("registers its resettable store handle", () => {
    expect(registeredStoreResets()).toContain(USER_PREFERENCES_PATHS_HANDLE);
  });

  test("resolves Default space paths from globalConfig.storagePath", () => {
    const paths = resolveUserPreferencesPaths({
      ommsDir,
      globalConfig: { storagePath: globalStore },
    });
    expect(paths).toEqual({
      spaceId: "default",
      folder: globalStore,
      preferencesPath: join(globalStore, USER_PREFERENCES_FILENAME),
      evidencePath: join(globalStore, USER_PREFERENCES_EVIDENCE_FILENAME),
      statePath: join(globalStore, USER_PREFERENCES_STATE_FILENAME),
      lockPath: join(globalStore, ".write-locks", "user-preferences.lock"),
    });
    expect(userPreferencesPathsForFolder(globalStore)).toEqual(paths);
  });

  test("a project storagePath does not move the file out of the active space folder", () => {
    const experimentsFolder = writeActiveSpace("experiments", "Experiments", true);
    const projectCustomStore = join(root, "repo-project-store");
    mkdirSync(projectCustomStore, { recursive: true });

    // Even when a project has its own storagePath, callers pass globalConfig (never project storagePath),
    // and paths.ts passes projectSetsStoragePath=false to resolveActiveSpace.
    const paths = resolveUserPreferencesPaths({
      ommsDir,
      globalConfig: { storagePath: globalStore },
    });
    expect(paths.spaceId).toBe("experiments");
    expect(paths.folder).toBe(experimentsFolder);
    expect(paths.preferencesPath).toBe(join(experimentsFolder, "user-preferences.md"));
    expect(paths.folder).not.toBe(projectCustomStore);
  });

  test("falls back to Default when the active space folder is missing", () => {
    writeActiveSpace("missing-space", "Missing Space", false);

    const paths = resolveUserPreferencesPaths({
      ommsDir,
      globalConfig: { storagePath: globalStore },
    });
    expect(paths.spaceId).toBe("default");
    expect(paths.folder).toBe(globalStore);
    expect(paths.preferencesPath).toBe(join(globalStore, "user-preferences.md"));
  });

  test("caches the resolved paths and drops the cache on resetStoreHandles() during a space switch", async () => {
    const first = resolveUserPreferencesPaths({
      ommsDir,
      globalConfig: { storagePath: globalStore },
    });
    expect(first.spaceId).toBe("default");
    expect(first.folder).toBe(globalStore);

    // Switch spaces.json on disk without resetting handles yet: cache holds previous resolution.
    const experimentsFolder = writeActiveSpace("experiments", "Experiments", true);
    const stillCached = resolveUserPreferencesPaths({
      ommsDir,
      globalConfig: { storagePath: globalStore },
    });
    expect(stillCached.folder).toBe(globalStore);

    // Resetting store handles drops the cache so the next call picks up the new space.
    await resetStoreHandles();
    const afterSwitch = resolveUserPreferencesPaths({
      ommsDir,
      globalConfig: { storagePath: globalStore },
    });
    expect(afterSwitch.spaceId).toBe("experiments");
    expect(afterSwitch.folder).toBe(experimentsFolder);
  });

  test("expands both ~/ and ~\\ in globalConfig.storagePath against home", () => {
    const posixHome = join(root, "home");
    mkdirSync(posixHome, { recursive: true });
    const slashPaths = resolveUserPreferencesPaths({
      home: posixHome,
      ommsDir,
      globalConfig: { storagePath: "~/rules" },
    });
    const backslashPaths = resolveUserPreferencesPaths({
      home: posixHome,
      ommsDir,
      globalConfig: { storagePath: "~\\rules" },
    });
    expect(slashPaths.preferencesPath).toBe(join(posixHome, "rules", "user-preferences.md"));
    expect(backslashPaths.preferencesPath).toBe(slashPaths.preferencesPath);
  });
});
