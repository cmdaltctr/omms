import { afterEach, beforeAll, describe, expect, it } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostFacts, HostSetupDeps } from "../src/core/host-setup.js";
import {
  antigravitySetup,
  antigravityStatusLineCommand,
  mergeAntigravitySettings,
} from "../src/adapters/antigravity/setup.js";
import { runDoctorCommand } from "../src/cli/doctor-command.js";
import { runSetupCommand, setupUsage } from "../src/cli/setup-command.js";
import {
  changingCalls,
  fakeCalls,
  scratchEnv,
  writeFakeHost,
  type FakeHost,
  type FakeHostOptions,
} from "./fake-hosts.js";

// `setup` and `doctor` for Antigravity, with a fake `agy` in a scratch home. No test
// runs the real `agy` or touches the real `~/.gemini`.

const SETTINGS_URL = "http://127.0.0.1:4747/settings#settings-section-external-api";
const INSTALL = "agy plugin install https://github.com/cmdaltctr/omms/tree/stable";
// The folder of the installed OMMS Antigravity plugin holds its manifest; a Claude Code
// import of an older copy does not.
const WITH_MANIFEST = "/scratch/home/.gemini/config/plugins/omms";
const WITHOUT_MANIFEST = "/scratch/home/.gemini/config/plugins/omms-old";
const OMMS_ANTIGRAVITY = {
  name: "omms",
  enabled: true,
  source: "antigravity",
  path: WITH_MANIFEST,
  hooks: ["omms"],
};
const OMMS_FROM_CLAUDE = {
  name: "omms",
  enabled: true,
  source: "claude-code",
  path: WITHOUT_MANIFEST,
  hooks: ["omms"],
};
const roots: string[] = [];
let freePort: number;

beforeAll(() => {
  const spare = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
  freePort = spare.port!;
  spare.stop(true);
});

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A fake `agy` that answers from a table and records each call. */
function tableDeps(listReply: { status?: number; stdout: string }) {
  const calls: string[] = [];
  const deps: HostSetupDeps = {
    env: {},
    home: "/scratch/home",
    platform: "linux",
    program: "/scratch/bin/agy",
    readFile: (path) =>
      path.replace(/\\/g, "/") === `${WITH_MANIFEST}/.antigravity-plugin/plugin.json`
        ? '{"name":"omms"}'
        : null,
    run: (command, args) => {
      const key = [command, ...args].join(" ");
      calls.push(key);
      if (key !== "agy plugin list --json") return { status: 2, stdout: "", stderr: "unknown" };
      return { status: listReply.status ?? 0, stdout: listReply.stdout, stderr: "agy broke" };
    },
  };
  return { deps, calls };
}

const facts = (captureReady: boolean, changed = true): HostFacts => ({
  id: "antigravity",
  version: "1.5.19",
  registered: true,
  changed,
  captureReady,
  settingsUrl: SETTINGS_URL,
});

function machine(hosts: Partial<Record<FakeHost, FakeHostOptions>>) {
  const root = mkdtempSync(join(tmpdir(), "omms-antigravity-setup-"));
  roots.push(root);
  const bin = join(root, "bin");
  mkdirSync(bin, { recursive: true });
  for (const [name, options] of Object.entries(hosts))
    writeFakeHost(bin, name as FakeHost, options);
  const env = scratchEnv(root, bin);
  mkdirSync(env.HOME!, { recursive: true });
  return { bin, env };
}

async function setup(m: ReturnType<typeof machine>, argv: string[], captureReady = false) {
  const out: string[] = [];
  const code = await runSetupCommand(argv, {
    env: m.env,
    home: m.env.HOME!,
    platform: process.platform,
    isTTY: false,
    ask: async () => "",
    out: (text) => out.push(text),
    err: (text) => out.push(text),
    config: () => ({
      notice: { autoBackfill: true, webServerAutoStart: true },
      claudeCaptureReady: captureReady,
      settingsUrl: SETTINGS_URL,
    }),
  });
  return { code, out: out.join("\n") };
}

async function doctorRows(m: ReturnType<typeof machine>) {
  const out: string[] = [];
  await runDoctorCommand(["--json", "--skip-model-test"], {
    env: m.env,
    home: m.env.HOME!,
    platform: process.platform,
    nodeVersion: "24.1.0",
    web: () => ({ host: "127.0.0.1", port: freePort }),
    token: () => "token",
    fetch,
    out: (text) => out.push(text),
    err: () => {},
  });
  const rows = JSON.parse(out.join("\n")) as Array<Record<string, unknown>>;
  return rows.filter((row) => row.host === "antigravity");
}

const row = (rows: Array<Record<string, unknown>>, check: string) =>
  rows.find((entry) => entry.check === check);

describe("antigravitySetup", () => {
  it("decides by the manifest in the plugin folder, not by the source label", () => {
    const listed = (plugins: unknown[]) =>
      antigravitySetup.registered(tableDeps({ stdout: JSON.stringify(plugins) }).deps);
    // agy keeps the old source label when an install replaces a Claude Code import.
    expect(listed([{ ...OMMS_FROM_CLAUDE, path: WITH_MANIFEST }])).toBe(true);
    expect(listed([{ ...OMMS_ANTIGRAVITY, path: WITHOUT_MANIFEST }])).toBe(false);
    expect(listed([{ ...OMMS_ANTIGRAVITY, path: undefined }])).toBe(false);
  });

  it("is registered only for an omms entry from the Antigravity source", () => {
    const listed = (plugins: unknown[]) =>
      antigravitySetup.registered(tableDeps({ stdout: JSON.stringify(plugins) }).deps);
    expect(listed([OMMS_ANTIGRAVITY])).toBe(true);
    expect(listed([{ ...OMMS_ANTIGRAVITY, name: "other" }])).toBe(false);
    expect(listed([OMMS_FROM_CLAUDE])).toBe(false);
    expect(listed([])).toBe(false);
  });

  it("is not registered when the list fails or is not a JSON array", () => {
    const reply = (stdout: string, status = 0) =>
      antigravitySetup.registered(tableDeps({ stdout, status }).deps);
    expect(reply(JSON.stringify([OMMS_ANTIGRAVITY]), 1)).toBe(false);
    expect(reply("not json")).toBe(false);
    expect(reply('{"name":"omms","source":"antigravity"}')).toBe(false);
  });

  it("names the Claude Code import and a broken list, and nothing for a plain absence", () => {
    const problem = (stdout: string, status = 0) =>
      antigravitySetup.registrationProblem?.(tableDeps({ stdout, status }).deps) ?? null;
    expect(problem("[]")).toBeNull();
    const imported = problem(JSON.stringify([OMMS_FROM_CLAUDE]));
    expect(imported?.reason).toContain('"claude-code"');
    expect(imported?.fix).toContain(INSTALL);
    const broken = problem("not json");
    expect(broken?.reason).toContain("agy plugin list --json");
    expect(broken?.fix).toContain("om-memory-system@latest setup");
    expect(problem("", 1)?.reason).toContain("agy broke");
  });

  it("installs from GitHub with agy and nothing else", () => {
    const { deps, calls } = tableDeps({ stdout: "[]" });
    expect(antigravitySetup.installSteps(deps).map((step) => [step.command, ...step.args])).toEqual(
      [INSTALL.split(" ")]
    );
    expect(calls).toEqual([]);
  });

  it("asks for a new conversation, and names the External API link only when capture is not ready", () => {
    expect(antigravitySetup.nextStep(facts(true))).toBe("Start a new Antigravity conversation.");
    const notReady = antigravitySetup.nextStep(facts(false));
    expect(notReady).toContain("Start a new Antigravity conversation.");
    expect(notReady).toContain("external API");
    expect(notReady).toContain(SETTINGS_URL);
    expect(antigravitySetup.nextStep(facts(true, false))).toBe("");
  });
});

describe("om-memory-system setup with Antigravity", () => {
  it("lists the install command in the plan when agy has no omms plugin", async () => {
    const m = machine({ agy: { version: "1.5.19" } });
    const result = await setup(m, ["--dry-run"]);
    expect(result.code).toBe(0);
    expect(result.out).toContain("- Antigravity 1.5.19: will run");
    expect(result.out).toContain(`    ${INSTALL}`);
    expect(result.out).toContain("OMMS does these things on its own");
    expect(result.out).not.toContain("webServerAutoStart");
    expect(changingCalls(m.bin)).toEqual([]);
  });

  it("installs with --yes, gives the next step with the External API link, then changes nothing", async () => {
    const m = machine({ agy: {} });
    const first = await setup(m, ["--yes"]);
    expect(first.code).toBe(0);
    expect(changingCalls(m.bin)).toEqual([INSTALL]);
    expect(first.out).toContain("✓ Antigravity: set up.");
    expect(first.out).toContain(
      `  Next: Start a new Antigravity conversation. Capture needs the external API: fill in the External API card at ${SETTINGS_URL}`
    );
    const second = await setup(m, ["--yes"]);
    expect(second.code).toBe(0);
    expect(second.out).toContain("already set up in every host found");
    expect(changingCalls(m.bin)).toEqual([INSTALL]);
  });

  it("leaves the External API link out when capture is ready", async () => {
    const result = await setup(machine({ agy: {} }), ["--yes"], true);
    expect(result.out).toContain("  Next: Start a new Antigravity conversation.");
    expect(result.out).not.toContain(SETTINGS_URL);
  });

  it("says Antigravity is already set up and gives it no next step", async () => {
    const m = machine({ agy: { version: "1.5.19", installed: true }, pi: {} });
    const result = await setup(m, ["--yes"]);
    expect(result.out).toContain("- Antigravity 1.5.19: already set up.");
    expect(result.out).toContain("✓ Antigravity: already set up.");
    expect(result.out).not.toContain("Antigravity conversation");
    expect(changingCalls(m.bin)).toEqual(["pi install npm:om-memory-system"]);
  });

  it("treats the Claude Code import as not set up and installs the Antigravity plugin", async () => {
    const m = machine({ agy: { plugins: [OMMS_FROM_CLAUDE] } });
    const plan = await setup(m, ["--dry-run"]);
    expect(plan.out).toContain(`    ${INSTALL}`);
    expect(plan.out).toContain(
      '  Note: Antigravity lists an "omms" plugin from source "claude-code"'
    );
    const result = await setup(m, ["--yes"]);
    expect(result.code).toBe(0);
    expect(changingCalls(m.bin)).toEqual([INSTALL]);
  });

  it("warns in the plan when agy is older than 1.3.2", async () => {
    const old = await setup(machine({ agy: { version: "1.3.1" } }), ["--dry-run"]);
    expect(old.out).toContain("Warning: Antigravity 1.3.2 or later is needed");
    const current = await setup(machine({ agy: { version: "1.3.2" } }), ["--dry-run"]);
    expect(current.out).not.toContain("Warning:");
  });

  it("prints not found for an absent agy and runs no agy command", async () => {
    const m = machine({ pi: {} });
    const result = await setup(m, ["--yes"]);
    expect(result.out).toContain("- Antigravity: not found.");
    expect(fakeCalls(m.bin).some((call) => call.startsWith("agy "))).toBe(false);
  });

  it("names Antigravity when no host is found and in the help", async () => {
    const result = await setup(machine({}), ["--yes"]);
    expect(result.code).toBe(1);
    expect(result.out).toContain("No OpenCode, Pi, Claude Code or Antigravity was found");
    expect(result.out).toContain("https://antigravity.google");
    expect(setupUsage).toContain("Claude Code and Antigravity");
  });
});

describe("om-memory-system doctor with Antigravity", () => {
  it("prints no Antigravity row when agy is absent", async () => {
    expect(await doctorRows(machine({ pi: {} }))).toEqual([]);
  });

  it("passes the version and plugin rows when the Antigravity plugin is installed", async () => {
    const rows = await doctorRows(machine({ agy: { version: "1.5.19", installed: true } }));
    expect(row(rows, "Antigravity version")).toMatchObject({
      status: "pass",
      reason: "Antigravity 1.5.19",
    });
    expect(row(rows, "Antigravity plugin")?.status).toBe("pass");
  });

  it("lists the Antigravity model row as skipped while the web app is not running", async () => {
    const rows = await doctorRows(machine({ agy: { version: "1.5.19" } }));
    expect(row(rows, "Antigravity model")).toMatchObject({
      status: "skipped",
      host: "antigravity",
    });
  });

  it("fails the plugin row with the setup command when agy has no omms plugin", async () => {
    const rows = await doctorRows(machine({ agy: { version: "1.5.19" } }));
    expect(row(rows, "Antigravity plugin")).toMatchObject({
      status: "fail",
      reason: "OMMS is not set up in Antigravity.",
      fix: "Run: npx om-memory-system@latest setup",
    });
  });

  it("fails the plugin row for the Claude Code import with the reinstall command", async () => {
    const rows = await doctorRows(machine({ agy: { plugins: [OMMS_FROM_CLAUDE] } }));
    const plugin = row(rows, "Antigravity plugin");
    expect(plugin?.status).toBe("fail");
    expect(String(plugin?.reason)).toContain('"claude-code"');
    expect(String(plugin?.fix)).toContain(INSTALL);
  });

  it("fails the plugin row with a plain reason when the list is broken or fails", async () => {
    for (const options of [{ listOutput: "<html>" }, { listOutput: "", listStatus: 3 }]) {
      const plugin = row(await doctorRows(machine({ agy: options })), "Antigravity plugin");
      expect(plugin?.status).toBe("fail");
      expect(String(plugin?.reason)).toContain("agy plugin list --json");
      expect(String(plugin?.fix)).toContain("om-memory-system@latest setup");
    }
  });

  it("fails the version row below 1.3.2 with the update fix", async () => {
    const old = await doctorRows(machine({ agy: { version: "1.3.1" } }));
    expect(row(old, "Antigravity version")).toMatchObject({
      status: "fail",
      reason: "Antigravity 1.3.1 is older than 1.3.2.",
      fix: "Update Antigravity to 1.3.2 or later.",
    });
    const current = await doctorRows(machine({ agy: { version: "1.3.2" } }));
    expect(row(current, "Antigravity version")?.status).toBe("pass");
  });

  it("checks the Antigravity status line across present, unset, custom, and missing states", async () => {
    const m = machine({ agy: { version: "1.5.19", installed: true } });
    const settingsDir = join(m.env.HOME!, ".gemini", "antigravity-cli");
    const settingsPath = join(settingsDir, "settings.json");

    const missingRows = await doctorRows(m);
    expect(row(missingRows, "Antigravity status line")?.status).toBe("warn");

    mkdirSync(settingsDir, { recursive: true });
    writeFileSync(settingsPath, '{\n  "colorScheme": "dark"\n}\n');
    const unsetRows = await doctorRows(m);
    expect(row(unsetRows, "Antigravity status line")).toMatchObject({
      status: "warn",
      fix: expect.stringContaining("om-memory-system@latest setup"),
    });

    writeFileSync(
      settingsPath,
      JSON.stringify({ statusLine: { type: "command", command: "~/.gemini/my-status.sh" } })
    );
    const customRows = await doctorRows(m);
    expect(row(customRows, "Antigravity status line")).toMatchObject({
      status: "warn",
      fix: expect.stringContaining("antigravity-statusline"),
    });

    writeFileSync(
      settingsPath,
      JSON.stringify({
        statusLine: {
          type: "command",
          command: antigravityStatusLineCommand(m.env.HOME!),
          stack_with_default: true,
        },
      })
    );
    const presentRows = await doctorRows(m);
    expect(row(presentRows, "Antigravity status line")?.status).toBe("pass");
  });
});

describe("mergeAntigravitySettings", () => {
  const command = 'node "/home/u/.omms/bin/omms-launch.mjs" antigravity-statusline';

  it("adds statusLine with stack_with_default while keeping other keys, comments, and formatting", () => {
    const input = '{\n  // user theme\n  "colorScheme": "dark"\n}\n';
    const merged = mergeAntigravitySettings(input, command);
    expect(merged.state).toBe("add");
    if (merged.state !== "add") return;
    expect(merged.text).toContain("// user theme");
    const parsed = JSON.parse(merged.text.replace(/\/\/[^\n]*\n/, "")) as Record<string, unknown>;
    expect(parsed.colorScheme).toBe("dark");
    expect(parsed.statusLine).toEqual({
      type: "command",
      command,
      stack_with_default: true,
    });
  });

  it("treats any statusLine naming antigravity-statusline as present, even when disabled", () => {
    const disabled = JSON.stringify({
      statusLine: { type: "command", command, enabled: false, padding: 1 },
    });
    expect(mergeAntigravitySettings(disabled, command)).toEqual({ state: "present" });
    const direct = JSON.stringify({
      statusLine: { command: "om-memory-system antigravity-statusline" },
    });
    expect(mergeAntigravitySettings(direct, command)).toEqual({ state: "present" });
  });

  it("marks a non-OMMS statusLine as custom without touching it", () => {
    const custom = JSON.stringify({
      statusLine: { type: "command", command: "~/.gemini/antigravity-cli/statusline.sh" },
    });
    expect(mergeAntigravitySettings(custom, command)).toEqual({ state: "custom" });
    expect(mergeAntigravitySettings(JSON.stringify({ statusLine: {} }), command)).toEqual({
      state: "custom",
    });
  });

  it("marks invalid JSON or non-object statusLine as broken", () => {
    expect(mergeAntigravitySettings("{broken", command)).toEqual({ state: "broken" });
    expect(mergeAntigravitySettings("[]", command)).toEqual({ state: "broken" });
    expect(mergeAntigravitySettings('{"statusLine": true}', command)).toEqual({ state: "broken" });
    expect(mergeAntigravitySettings('{"statusLine": []}', command)).toEqual({ state: "broken" });
  });
});

describe("antigravityStatusLineCommand", () => {
  it("quotes POSIX paths with single quotes so spaces, literal $, and apostrophes stay literal", () => {
    expect(antigravityStatusLineCommand("/home/alice$work", "linux")).toBe(
      "node '/home/alice$work/.omms/bin/omms-launch.mjs' antigravity-statusline"
    );
    expect(antigravityStatusLineCommand("/home/o'brien space", "darwin")).toBe(
      "node '/home/o'\\''brien space/.omms/bin/omms-launch.mjs' antigravity-statusline"
    );
  });

  it("quotes Windows paths with double quotes", () => {
    expect(antigravityStatusLineCommand("C:\\Users\\Alice Smith", "win32")).toBe(
      'node "C:\\Users\\Alice Smith\\.omms\\bin\\omms-launch.mjs" antigravity-statusline'
    );
  });
});

describe("antigravitySetup.fileChecks", () => {
  function fsDeps(home: string): HostSetupDeps {
    return {
      env: {},
      home,
      platform: process.platform,
      program: "/scratch/bin/agy",
      readFile: (path) => {
        try {
          return readFileSync(path, "utf8");
        } catch {
          return null;
        }
      },
      run: () => ({ status: 0, stdout: "[]", stderr: "" }),
    };
  }

  function scratchHome(): string {
    const home = mkdtempSync(join(tmpdir(), "omms-agy-settings-"));
    roots.push(home);
    return home;
  }

  it("never creates a missing settings.json", () => {
    const home = scratchHome();
    const [check] = antigravitySetup.fileChecks!(fsDeps(home));
    expect(check?.state).toBe("missing");
    expect(() => check?.apply()).toThrow();
    expect(existsSync(join(home, ".gemini", "antigravity-cli", "settings.json"))).toBe(false);
  });

  it("writes the merged settings.json atomically, keeps mode, and leaves no temp file", () => {
    const home = scratchHome();
    const dir = join(home, ".gemini", "antigravity-cli");
    const file = join(dir, "settings.json");
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, '{\n  "colorScheme": "dark"\n}\n', { mode: 0o600 });
    chmodSync(file, 0o600);

    const [check] = antigravitySetup.fileChecks!(fsDeps(home));
    expect(check?.state).toBe("add");
    expect(check?.planLine).toContain(file);
    check!.apply();

    const parsed = JSON.parse(readFileSync(file, "utf8")) as {
      colorScheme: string;
      statusLine: { type: string; command: string; stack_with_default: boolean };
    };
    expect(parsed.colorScheme).toBe("dark");
    expect(parsed.statusLine).toEqual({
      type: "command",
      command: antigravityStatusLineCommand(home),
      stack_with_default: true,
    });
    expect(readdirSync(dir)).toEqual(["settings.json"]);
    if (process.platform !== "win32") {
      expect(statSync(file).mode & 0o777).toBe(0o600);
    }
    expect(antigravitySetup.fileChecks!(fsDeps(home))[0]?.state).toBe("present");
  });

  it("preserves symbolic links and concurrent changes between detection and apply", () => {
    const home = scratchHome();
    const dotfiles = join(home, "dotfiles");
    const realFile = join(dotfiles, "settings.json");
    const dir = join(home, ".gemini", "antigravity-cli");
    const linkPath = join(dir, "settings.json");
    mkdirSync(dotfiles, { recursive: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(realFile, '{\n  "colorScheme": "dark"\n}\n');
    symlinkSync(realFile, linkPath);

    const [check] = antigravitySetup.fileChecks!(fsDeps(home));
    expect(check?.state).toBe("add");
    // Simulate another edit arriving before apply.
    writeFileSync(realFile, '{\n  "colorScheme": "dark",\n  "notifications": true\n}\n');
    check!.apply();

    expect(lstatSync(linkPath).isSymbolicLink()).toBe(true);
    const parsed = JSON.parse(readFileSync(realFile, "utf8")) as Record<string, unknown>;
    expect(parsed.notifications).toBe(true);
    expect(parsed.statusLine).toBeDefined();
  });

  it("wires settings.json in setup when unset and preserves custom statusLine with a snippet", async () => {
    const m = machine({ agy: { version: "1.5.19", installed: true } });
    const dir = join(m.env.HOME!, ".gemini", "antigravity-cli");
    const file = join(dir, "settings.json");
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, '{\n  "colorScheme": "dark"\n}\n');

    const dry = await setup(m, ["--dry-run"]);
    expect(dry.code).toBe(0);
    expect(dry.out).toContain("Will add the OMMS status line to");
    expect(dry.out).toContain(file);

    const applied = await setup(m, ["--yes"]);
    expect(applied.code).toBe(0);
    expect(JSON.parse(readFileSync(file, "utf8")).statusLine.stack_with_default).toBe(true);

    const second = await setup(m, ["--yes"]);
    expect(second.code).toBe(0);
    expect(second.out).toContain("already set up in every host found");

    // Replace with a custom statusLine and confirm setup leaves it alone and prints the snippet.
    const customJson = '{\n  "statusLine": { "type": "command", "command": "~/my-status.sh" }\n}\n';
    writeFileSync(file, customJson);
    const withCustom = await setup(m, ["--yes"]);
    expect(withCustom.code).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(customJson);
    expect(withCustom.out).toContain("already set up in every host found");
    expect(withCustom.out).toContain("antigravity-statusline");
  });
});
