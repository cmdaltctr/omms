import { afterEach, describe, expect, it } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { DATA_DIR, LEGACY_CONFIG_FILES } from "../src/config-paths.js";
import { resetStoreHandles } from "../src/services/spaces/store-handles.js";
import { resolveUserPreferencesPaths } from "../src/services/user-preferences/paths.js";
import {
  expandHomePath,
  preferencesUsage,
  runPreferencesCommand,
  type PreferencesCommandIO,
} from "../src/cli/preferences-command.js";

const tempDirs: string[] = [];
const cliEntry = fileURLToPath(new URL("../src/cli/index.ts", import.meta.url));

afterEach(async () => {
  await resetStoreHandles();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeScratchHome(): string {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "omms-cli-preferences-")));
  tempDirs.push(home);
  return home;
}

async function runCmd(argv: string[], io: PreferencesCommandIO = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runPreferencesCommand(argv, {
    ...io,
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
  });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

const SAMPLE_PREFERENCES = `# User preferences

Preferences learned from what you wrote. Edit or delete any line.
Only the items under "Confirmed" are sent to the agent.

## Confirmed

- [p1] Use British spelling in docs (support: 2 sessions)
- [p2] Add a Tested with line to every commit message (support: 3 sessions)

## Candidates

- [p3] Prefer early returns over nested else blocks (support: 1 session)

## Retired

- [p4] Add type annotations to test helpers (support: 2 sessions)
`;

describe("om-memory-system preferences", () => {
  it("prints help and exits 0 without touching the filesystem", async () => {
    const home = makeScratchHome();
    const result = await runCmd(["--help"], { home });
    expect(result.code).toBe(0);
    expect(result.out).toBe(preferencesUsage);
    expect(result.err).toBe("");
    expect(existsSync(join(home, ".omms"))).toBe(false);
    expect(existsSync(join(home, ".config"))).toBe(false);
  });

  it("rejects unknown flags and positional arguments with usage on stderr", async () => {
    const home = makeScratchHome();
    const badFlag = await runCmd(["--bogus"], { home });
    expect(badFlag.code).toBe(1);
    expect(badFlag.out).toBe("");
    expect(badFlag.err).toContain("Usage: om-memory-system preferences");

    const badPositional = await runCmd(["extra"], { home });
    expect(badPositional.code).toBe(1);
    expect(badPositional.out).toBe("");
    expect(badPositional.err).toContain("Usage: om-memory-system preferences");
  });

  it("prints text output with path and items grouped by state and support counts", async () => {
    const home = makeScratchHome();
    const dataDir = join(home, ".omms", "data");
    mkdirSync(dataDir, { recursive: true });
    const prefPath = join(dataDir, "user-preferences.md");
    writeFileSync(prefPath, SAMPLE_PREFERENCES, "utf8");

    const result = await runCmd([], { home });
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    expect(result.out).toContain(`File: ${prefPath}`);
    expect(result.out).not.toContain("(not created yet)");
    expect(result.out).toContain("Confirmed (2):");
    expect(result.out).toContain("- [p1] Use British spelling in docs (support: 2 sessions)");
    expect(result.out).toContain(
      "- [p2] Add a Tested with line to every commit message (support: 3 sessions)"
    );
    expect(result.out).toContain("Candidates (1):");
    expect(result.out).toContain(
      "- [p3] Prefer early returns over nested else blocks (support: 1 session)"
    );
    expect(result.out).toContain("Retired (1):");
    expect(result.out).toContain(
      "- [p4] Add type annotations to test helpers (support: 2 sessions)"
    );
    // Read-only: leaves the file unchanged and creates no lock or state files.
    expect(readFileSync(prefPath, "utf8")).toBe(SAMPLE_PREFERENCES);
    expect(existsSync(join(dataDir, "user-preferences-state.json"))).toBe(false);
    expect(existsSync(join(dataDir, ".write-locks"))).toBe(false);
  });

  it("prints one JSON object with path and items by state on --json", async () => {
    const home = makeScratchHome();
    const dataDir = join(home, ".omms", "data");
    mkdirSync(dataDir, { recursive: true });
    const prefPath = join(dataDir, "user-preferences.md");
    writeFileSync(prefPath, SAMPLE_PREFERENCES, "utf8");

    const result = await runCmd(["--json"], { home });
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    const parsed = JSON.parse(result.out);
    expect(parsed).toEqual({
      path: prefPath,
      exists: true,
      spaceId: "default",
      confirmed: [
        { id: "p1", text: "Use British spelling in docs", support: 2 },
        { id: "p2", text: "Add a Tested with line to every commit message", support: 3 },
      ],
      candidates: [{ id: "p3", text: "Prefer early returns over nested else blocks", support: 1 }],
      retired: [{ id: "p4", text: "Add type annotations to test helpers", support: 2 }],
    });
  });

  it("handles an existing empty file in text and JSON modes without modifying it", async () => {
    const home = makeScratchHome();
    const dataDir = join(home, ".omms", "data");
    mkdirSync(dataDir, { recursive: true });
    const prefPath = join(dataDir, "user-preferences.md");
    writeFileSync(prefPath, "", "utf8");

    const textRes = await runCmd([], { home });
    expect(textRes.code).toBe(0);
    expect(textRes.err).toBe("");
    expect(textRes.out).toContain(`File: ${prefPath}`);
    expect(textRes.out).not.toContain("(not created yet)");
    expect(textRes.out).toContain("Confirmed (0):");
    expect(textRes.out).toContain("Candidates (0):");
    expect(textRes.out).toContain("Retired (0):");
    expect(textRes.out).toContain("(none)");

    const jsonRes = await runCmd(["--json"], { home });
    expect(jsonRes.code).toBe(0);
    expect(jsonRes.err).toBe("");
    expect(JSON.parse(jsonRes.out)).toEqual({
      path: prefPath,
      exists: true,
      spaceId: "default",
      confirmed: [],
      candidates: [],
      retired: [],
    });
    expect(readFileSync(prefPath, "utf8")).toBe("");
  });

  it("handles a missing file cleanly and creates no files or directories", async () => {
    const home = makeScratchHome();
    const expectedPath = join(home, ".omms", "data", "user-preferences.md");

    const textRes = await runCmd([], { home });
    expect(textRes.code).toBe(0);
    expect(textRes.err).toBe("");
    expect(textRes.out).toContain(`File: ${expectedPath} (not created yet)`);
    expect(textRes.out).toContain("Confirmed (0):");
    expect(textRes.out).toContain("Candidates (0):");
    expect(textRes.out).toContain("Retired (0):");

    const jsonRes = await runCmd(["--json"], { home });
    expect(jsonRes.code).toBe(0);
    expect(jsonRes.err).toBe("");
    expect(JSON.parse(jsonRes.out)).toEqual({
      path: expectedPath,
      exists: false,
      spaceId: "default",
      confirmed: [],
      candidates: [],
      retired: [],
    });

    expect(existsSync(join(home, ".omms"))).toBe(false);
    expect(existsSync(join(home, ".config"))).toBe(false);
  });

  it("reads the active memory space and global storagePath, ignoring project storagePath", async () => {
    const home = makeScratchHome();
    const customGlobal = join(home, "custom-global-store");
    const ommsDir = join(home, ".omms");
    const spaceFolder = join(ommsDir, "spaces", "space-exp01");
    mkdirSync(join(home, ".config", "omms"), { recursive: true });
    mkdirSync(spaceFolder, { recursive: true });
    writeFileSync(
      join(home, ".config", "omms", "omms.jsonc"),
      `{\n  // Global storage folder\n  "storagePath": ${JSON.stringify(customGlobal)},\n}\n`,
      "utf8"
    );
    writeFileSync(
      join(ommsDir, "spaces.json"),
      JSON.stringify({
        version: 1,
        activeSpaceId: "space-exp01",
        spaces: [
          {
            id: "space-exp01",
            name: "Experiments",
            createdAt: "2026-12-14T00:00:00.000Z",
            archived: false,
          },
        ],
      }),
      "utf8"
    );
    const spacePrefPath = join(spaceFolder, "user-preferences.md");
    writeFileSync(
      spacePrefPath,
      `# User preferences\n\n## Confirmed\n\n- [p7] Keep functions short (support: 2 sessions)\n`,
      "utf8"
    );

    const jsonRes = await runCmd(["--json"], { home });
    expect(jsonRes.code).toBe(0);
    expect(JSON.parse(jsonRes.out)).toEqual({
      path: spacePrefPath,
      exists: true,
      spaceId: "space-exp01",
      confirmed: [{ id: "p7", text: "Keep functions short", support: 2 }],
      candidates: [],
      retired: [],
    });
  });

  it("sends config warnings to stderr while keeping stdout valid JSON", async () => {
    const home = makeScratchHome();
    mkdirSync(join(home, ".config", "omms"), { recursive: true });
    writeFileSync(join(home, ".config", "omms", "omms.jsonc"), "{ not valid json", "utf8");

    const jsonRes = await runCmd(["--json"], { home });
    expect(jsonRes.code).toBe(0);
    expect(jsonRes.err.length).toBeGreaterThan(0);
    const parsed = JSON.parse(jsonRes.out);
    expect(parsed.path).toBe(join(home, ".omms", "data", "user-preferences.md"));
    expect(parsed.exists).toBe(false);
  });

  it("assigns un-ided hand-edited items past logged evidence ids without modifying disk", async () => {
    const home = makeScratchHome();
    const dataDir = join(home, ".omms", "data");
    mkdirSync(dataDir, { recursive: true });
    const prefPath = join(dataDir, "user-preferences.md");
    const raw =
      "# User preferences\n\n## Confirmed\n\n- Keep commit subjects under 72 characters\n";
    writeFileSync(prefPath, raw, "utf8");
    writeFileSync(
      join(dataDir, "user-preferences-evidence.jsonl"),
      `${JSON.stringify({ itemId: "p9", kind: "support", sessionId: "s1", projectPath: "/repo", files: [], text: "old", at: "2026-12-14T00:00:00.000Z" })}\n`,
      "utf8"
    );

    const jsonRes = await runCmd(["--json"], { home });
    expect(jsonRes.code).toBe(0);
    const parsed = JSON.parse(jsonRes.out);
    expect(parsed.confirmed).toEqual([
      { id: "p10", text: "Keep commit subjects under 72 characters", support: 0 },
    ]);
    expect(readFileSync(prefPath, "utf8")).toBe(raw);
  });

  it("dispatches through src/cli/index.ts and lists preferences in --help", () => {
    const home = makeScratchHome();
    // Windows reads the home folder from USERPROFILE, not HOME.
    const env = {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      OMMS_NO_HANDOFF: "1",
      OMMS_DISABLE_RUNTIME_RECORD: "1",
    };

    const helpProc = Bun.spawnSync(["bun", "run", cliEntry, "--help"], {
      env,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(helpProc.exitCode).toBe(0);
    expect(helpProc.stdout.toString("utf8")).toContain("preferences [--json]");

    const dataDir = join(home, ".omms", "data");
    mkdirSync(dataDir, { recursive: true });
    const prefPath = join(dataDir, "user-preferences.md");
    writeFileSync(prefPath, SAMPLE_PREFERENCES, "utf8");

    const jsonProc = Bun.spawnSync(["bun", "run", cliEntry, "preferences", "--json"], {
      env,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(jsonProc.exitCode).toBe(0);
    expect(jsonProc.stderr.toString("utf8")).toBe("");
    const parsed = JSON.parse(jsonProc.stdout.toString("utf8"));
    expect(parsed.path).toBe(prefPath);
    expect(parsed.confirmed).toHaveLength(2);
    expect(parsed.candidates).toHaveLength(1);
    expect(parsed.retired).toHaveLength(1);
    expect(existsSync(join(home, ".config"))).toBe(false);
  });

  it("ignores a project config storagePath when run from a project directory", () => {
    const home = makeScratchHome();
    const projectDir = join(home, "repo");
    const projectStore = join(home, "repo-store");
    const globalStore = join(home, "global-store");
    mkdirSync(join(home, ".config", "omms"), { recursive: true });
    mkdirSync(join(projectDir, ".opencode"), { recursive: true });
    mkdirSync(projectStore, { recursive: true });
    mkdirSync(globalStore, { recursive: true });

    writeFileSync(
      join(home, ".config", "omms", "omms.jsonc"),
      JSON.stringify({ storagePath: "~/global-store" }),
      "utf8"
    );
    writeFileSync(
      join(projectDir, ".opencode", "omms.jsonc"),
      JSON.stringify({ storagePath: projectStore }),
      "utf8"
    );
    writeFileSync(
      join(globalStore, "user-preferences.md"),
      "# User preferences\n\n## Confirmed\n\n- [p1] Global rule (support: 2 sessions)\n",
      "utf8"
    );
    writeFileSync(
      join(projectStore, "user-preferences.md"),
      "# User preferences\n\n## Confirmed\n\n- [p9] Project rule (support: 2 sessions)\n",
      "utf8"
    );

    const proc = Bun.spawnSync(["bun", "run", cliEntry, "preferences", "--json"], {
      cwd: projectDir,
      // Windows reads the home folder from USERPROFILE, not HOME.
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        OMMS_NO_HANDOFF: "1",
        OMMS_DISABLE_RUNTIME_RECORD: "1",
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(proc.exitCode).toBe(0);
    expect(proc.stderr.toString("utf8")).toBe("");
    const parsed = JSON.parse(proc.stdout.toString("utf8"));
    expect(parsed.path).toBe(join(globalStore, "user-preferences.md"));
    expect(parsed.confirmed).toEqual([{ id: "p1", text: "Global rule", support: 2 }]);
  });

  it("falls back to a legacy global config via config-paths and prefers omms.jsonc when present", async () => {
    const home = makeScratchHome();
    const legacyStore = join(home, "legacy-store");
    const ommsStore = join(home, "omms-store");
    mkdirSync(legacyStore, { recursive: true });
    mkdirSync(ommsStore, { recursive: true });

    const legacyRelPath = relative(dirname(DATA_DIR), LEGACY_CONFIG_FILES[0]!);
    const legacyConfigPath = join(home, legacyRelPath);
    mkdirSync(dirname(legacyConfigPath), { recursive: true });
    writeFileSync(legacyConfigPath, JSON.stringify({ storagePath: legacyStore }), "utf8");
    writeFileSync(
      join(legacyStore, "user-preferences.md"),
      "# User preferences\n\n## Confirmed\n\n- [p1] Legacy config rule (support: 2 sessions)\n",
      "utf8"
    );

    const legacyRes = await runCmd(["--json"], { home });
    expect(legacyRes.code).toBe(0);
    expect(legacyRes.err).toBe("");
    expect(JSON.parse(legacyRes.out)).toEqual({
      path: join(legacyStore, "user-preferences.md"),
      exists: true,
      spaceId: "default",
      confirmed: [{ id: "p1", text: "Legacy config rule", support: 2 }],
      candidates: [],
      retired: [],
    });
    expect(existsSync(join(home, ".omms"))).toBe(false);

    mkdirSync(join(home, ".config", "omms"), { recursive: true });
    writeFileSync(
      join(home, ".config", "omms", "omms.jsonc"),
      JSON.stringify({ storagePath: ommsStore }),
      "utf8"
    );
    writeFileSync(
      join(ommsStore, "user-preferences.md"),
      "# User preferences\n\n## Confirmed\n\n- [p2] OMMS config rule (support: 3 sessions)\n",
      "utf8"
    );

    const ommsRes = await runCmd(["--json"], { home });
    expect(ommsRes.code).toBe(0);
    expect(ommsRes.err).toBe("");
    expect(JSON.parse(ommsRes.out)).toEqual({
      path: join(ommsStore, "user-preferences.md"),
      exists: true,
      spaceId: "default",
      confirmed: [{ id: "p2", text: "OMMS config rule", support: 3 }],
      candidates: [],
      retired: [],
    });
  });

  it("expands Windows backslash tilde storage paths (~\\) against the home folder", async () => {
    const home = makeScratchHome();
    const store = join(home, "win-store");
    mkdirSync(store, { recursive: true });
    writeFileSync(
      join(store, "user-preferences.md"),
      "# User preferences\n\n## Confirmed\n\n- [p1] Windows rule (support: 2 sessions)\n",
      "utf8"
    );

    const res = await runCmd(["--json"], {
      home,
      globalConfig: { storagePath: "~\\win-store" },
    });
    expect(res.code).toBe(0);
    expect(res.err).toBe("");
    expect(JSON.parse(res.out)).toEqual({
      path: join(store, "user-preferences.md"),
      exists: true,
      spaceId: "default",
      confirmed: [{ id: "p1", text: "Windows rule", support: 2 }],
      candidates: [],
      retired: [],
    });
    // Also verify Windows path separator handling explicitly via node:path.win32.
    expect(expandHomePath("~\\win-store", "C:\\Users\\runneradmin", win32.join)).toBe(
      "C:\\Users\\runneradmin\\win-store"
    );
    expect(expandHomePath("~/win-store", "C:\\Users\\runneradmin", win32.join)).toBe(
      "C:\\Users\\runneradmin\\win-store"
    );
    expect(expandHomePath("~", "C:\\Users\\runneradmin", win32.join)).toBe(
      "C:\\Users\\runneradmin"
    );
    expect(expandHomePath("D:\\custom\\store", "C:\\Users\\runneradmin", win32.join)).toBe(
      "D:\\custom\\store"
    );

    // Runtime resolver and CLI must select the same Default-space file for `~\...` settings.
    await resetStoreHandles();
    const runtimeWithHome = resolveUserPreferencesPaths({
      home,
      globalConfig: { storagePath: "~\\win-store" },
    });
    expect(runtimeWithHome.preferencesPath).toBe(join(store, "user-preferences.md"));
    expect(JSON.parse(res.out).path).toBe(runtimeWithHome.preferencesPath);

    await resetStoreHandles();
    const runtimeDefaultHome = resolveUserPreferencesPaths({
      globalConfig: { storagePath: "~\\win-store" },
    });
    const cliDefaultHome = await runCmd(["--json"], {
      globalConfig: { storagePath: "~\\win-store" },
    });
    expect(cliDefaultHome.code).toBe(0);
    expect(runtimeDefaultHome.preferencesPath).toBe(
      join(homedir(), "win-store", "user-preferences.md")
    );
    expect(JSON.parse(cliDefaultHome.out).path).toBe(runtimeDefaultHome.preferencesPath);
  });
});
