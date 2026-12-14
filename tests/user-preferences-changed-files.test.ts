import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  ensureSessionBaseline,
  parsePorcelainZ,
  recordSessionBaseline,
  resolveSessionChangedFiles,
} from "../src/services/user-preferences/changed-files.js";
import {
  userPreferencesPathsForFolder,
  type UserPreferencesPaths,
} from "../src/services/user-preferences/paths.js";
import {
  getSessionBaseline,
  readUserPreferencesSnapshot,
  sessionBaselineKey,
} from "../src/services/user-preferences/store.js";

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test User",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test User",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    },
  });
}

function initRepoWithCommit(dir: string, files: Record<string, string> = { "README.md": "hi\n" }) {
  git(dir, ["init", "-b", "main"]);
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(join(dir, rel, ".."), { recursive: true });
    writeFileSync(join(dir, rel), content, "utf8");
  }
  git(dir, ["add", "."]);
  git(dir, ["commit", "-m", "initial"]);
}

describe("user-preferences changed-files", () => {
  let root: string;
  let storeDir: string;
  let repoDir: string;
  let paths: UserPreferencesPaths;
  const enabledConfig = { userPreferences: true, autoCaptureEnabled: true };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "omms-up-changed-files-"));
    storeDir = join(root, "space");
    repoDir = join(root, "repo");
    mkdirSync(storeDir, { recursive: true });
    mkdirSync(repoDir, { recursive: true });
    paths = userPreferencesPathsForFolder(storeDir);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test("D7: a file dirty before the session is not counted", async () => {
    initRepoWithCommit(repoDir, { "notes.md": "v1\n", "app.py": "print(1)\n" });
    // Dirty notes.md before the session starts.
    writeFileSync(join(repoDir, "notes.md"), "dirty before session\n", "utf8");
    const fixedTime = new Date("2026-12-10T00:00:00Z");
    utimesSync(join(repoDir, "notes.md"), fixedTime, fixedTime);

    await recordSessionBaseline({
      paths,
      host: "pi",
      sessionId: "s1",
      cwd: repoDir,
      config: enabledConfig,
    });

    // Session modifies app.py only and leaves notes.md untouched.
    writeFileSync(join(repoDir, "app.py"), "print(2)\n", "utf8");

    const resolved = await resolveSessionChangedFiles({
      paths,
      host: "pi",
      sessionId: "s1",
      cwd: repoDir,
      config: enabledConfig,
    });
    expect(resolved.changedFiles).toEqual(["app.py"]);

    // If notes.md IS modified further during the session, its marker changes and it IS counted.
    writeFileSync(join(repoDir, "notes.md"), "dirty before and edited during session\n", "utf8");
    const afterTouch = await resolveSessionChangedFiles({
      paths,
      host: "pi",
      sessionId: "s1",
      cwd: repoDir,
      config: enabledConfig,
    });
    expect(afterTouch.changedFiles).toEqual(["app.py", "notes.md"]);
  });

  test("D7: a file committed during the session is counted", async () => {
    initRepoWithCommit(repoDir, { "app.py": "v1\n" });

    await recordSessionBaseline({
      paths,
      host: "pi",
      sessionId: "s-commit",
      cwd: repoDir,
      config: enabledConfig,
    });

    writeFileSync(join(repoDir, "app.py"), "v2\n", "utf8");
    writeFileSync(join(repoDir, "added.py"), "new\n", "utf8");
    git(repoDir, ["add", "."]);
    git(repoDir, ["commit", "-m", "agent work"]);

    const resolved = await resolveSessionChangedFiles({
      paths,
      host: "pi",
      sessionId: "s-commit",
      cwd: repoDir,
      config: enabledConfig,
    });
    expect(resolved.changedFiles).toEqual(["added.py", "app.py"]);
  });

  test("D7: a non-git folder gives an empty set", async () => {
    const plainDir = join(root, "plain-folder");
    mkdirSync(plainDir, { recursive: true });
    writeFileSync(join(plainDir, "file.txt"), "hello\n", "utf8");

    await recordSessionBaseline({
      paths,
      host: "pi",
      sessionId: "s-nongit",
      cwd: plainDir,
      config: enabledConfig,
    });

    writeFileSync(join(plainDir, "file.txt"), "changed\n", "utf8");
    const resolved = await resolveSessionChangedFiles({
      paths,
      host: "pi",
      sessionId: "s-nongit",
      cwd: plainDir,
      config: enabledConfig,
    });
    expect(resolved.projectPath).toBe(realpathSync(plainDir));
    expect(resolved.changedFiles).toEqual([]);
  });

  test("D7: a missing baseline gives an empty set and records one", async () => {
    initRepoWithCommit(repoDir, { "app.py": "v1\n" });
    writeFileSync(join(repoDir, "app.py"), "already dirty\n", "utf8");

    // No baseline recorded at session start. First learning step records one and returns [].
    const first = await resolveSessionChangedFiles({
      paths,
      host: "pi",
      sessionId: "s-missing",
      cwd: repoDir,
      config: enabledConfig,
    });
    expect(first.changedFiles).toEqual([]);

    const stored = getSessionBaseline(
      readUserPreferencesSnapshot(paths).state,
      sessionBaselineKey("pi", "s-missing")
    );
    expect(stored).toBeDefined();

    // Subsequent edits after the lazily recorded baseline ARE detected.
    writeFileSync(join(repoDir, "next.py"), "created\n", "utf8");
    const second = await resolveSessionChangedFiles({
      paths,
      host: "pi",
      sessionId: "s-missing",
      cwd: repoDir,
      config: enabledConfig,
    });
    expect(second.changedFiles).toEqual(["next.py"]);
  });

  test("D7: porcelain -z rename parses both tokens", async () => {
    // Unit-check raw NUL-separated porcelain v1 stream with rename (R) and copy (C) entries.
    const raw = [
      "R  src/new-name.ts\0src/old-name.ts",
      "C  src/copied.ts\0src/source.ts",
      " M src/modified.ts",
      "?? untracked.ts",
      "",
    ].join("\0");
    expect(parsePorcelainZ(raw)).toEqual([
      "src/copied.ts",
      "src/modified.ts",
      "src/new-name.ts",
      "untracked.ts",
    ]);

    // End-to-end check against real `git mv` inside a repository.
    initRepoWithCommit(repoDir, { "old.py": "content = 1\n", "keep.py": "x = 1\n" });
    await recordSessionBaseline({
      paths,
      host: "pi",
      sessionId: "s-rename",
      cwd: repoDir,
      config: enabledConfig,
    });

    git(repoDir, ["mv", "old.py", "renamed.py"]);
    const resolved = await resolveSessionChangedFiles({
      paths,
      host: "pi",
      sessionId: "s-rename",
      cwd: repoDir,
      config: enabledConfig,
    });
    expect(resolved.changedFiles).toEqual(["renamed.py"]);
  });

  test("D7: subdirectory cwd resolves to repo root for stat and projectPath", async () => {
    initRepoWithCommit(repoDir, {
      "root.py": "a = 1\n",
      "web/sub.ts": "export const x = 1;\n",
    });
    const subDir = join(repoDir, "web");
    // Dirty root.py before the session starts, while running from repo/web!
    writeFileSync(join(repoDir, "root.py"), "dirty at root\n", "utf8");

    await recordSessionBaseline({
      paths,
      host: "pi",
      sessionId: "s-sub",
      cwd: subDir,
      config: enabledConfig,
    });

    // Modify web/sub.ts during the session, still passing subDir as cwd.
    writeFileSync(join(subDir, "sub.ts"), "export const x = 2;\n", "utf8");

    const resolved = await resolveSessionChangedFiles({
      paths,
      host: "pi",
      sessionId: "s-sub",
      cwd: subDir,
      config: enabledConfig,
    });
    expect(resolved.projectPath).toBe(realpathSync(repoDir));
    // root.py's stat was resolved from repoRoot (not subDir), so its pre-session dirtiness is ignored!
    expect(resolved.changedFiles).toEqual(["web/sub.ts"]);
  });

  test("D7: unborn HEAD still tracks dirty files", async () => {
    git(repoDir, ["init", "-b", "main"]);
    writeFileSync(join(repoDir, "preexisting.py"), "before\n", "utf8");

    await recordSessionBaseline({
      paths,
      host: "pi",
      sessionId: "s-unborn",
      cwd: repoDir,
      config: enabledConfig,
    });

    const baseline = getSessionBaseline(
      readUserPreferencesSnapshot(paths).state,
      sessionBaselineKey("pi", "s-unborn")
    );
    expect(baseline?.head).toBeNull();

    // Create a new dirty file while HEAD is still unborn.
    writeFileSync(join(repoDir, "app.py"), "print('unborn')\n", "utf8");
    const dirtyWhileUnborn = await resolveSessionChangedFiles({
      paths,
      host: "pi",
      sessionId: "s-unborn",
      cwd: repoDir,
      config: enabledConfig,
    });
    expect(dirtyWhileUnborn.changedFiles).toEqual(["app.py"]);

    // Commit the first commit so HEAD goes from null -> commit SHA; committed file is still tracked.
    git(repoDir, ["add", "app.py"]);
    git(repoDir, ["commit", "-m", "root commit"]);
    const afterRootCommit = await resolveSessionChangedFiles({
      paths,
      host: "pi",
      sessionId: "s-unborn",
      cwd: repoDir,
      config: enabledConfig,
    });
    expect(afterRootCommit.changedFiles).toEqual(["app.py"]);
  });

  test("creates no state file when userPreferences or autoCaptureEnabled is off", async () => {
    initRepoWithCommit(repoDir);

    await recordSessionBaseline({
      paths,
      host: "pi",
      sessionId: "s-off-1",
      cwd: repoDir,
      config: { userPreferences: false, autoCaptureEnabled: true },
    });
    await ensureSessionBaseline({
      paths,
      host: "pi",
      sessionId: "s-off-2",
      cwd: repoDir,
      config: { userPreferences: true, autoCaptureEnabled: false },
    });

    expect(existsSync(paths.statePath)).toBe(false);
  });
});
