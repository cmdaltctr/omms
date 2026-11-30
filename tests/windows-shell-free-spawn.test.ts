import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveNpxCommand, runLauncher } from "../bin/omms-launch.mjs";
import { hostRunner, resolveHostInvocation } from "../src/cli/host-setups.js";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const METACHAR_ARGS = [
  "memory search",
  "hello & calc.exe",
  "a|b",
  "caret^test",
  "%COMSPEC%",
  'quoted "value"',
];

describe("Windows shell-free spawning", () => {
  it("resolves npx-cli.js beside execPath on win32 and never enables shell in runLauncher", async () => {
    const dir = makeTempDir("omms-win-launch-");
    const pluginRoot = join(dir, "plugin");
    mkdirSync(pluginRoot, { recursive: true });
    writeFileSync(
      join(pluginRoot, "package.json"),
      JSON.stringify({ name: "om-memory-system", version: "9.9.9" })
    );

    const execPath = "C:\\Program Files\\nodejs\\node.exe";
    const expectedCli = "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js";
    const resolved = resolveNpxCommand({
      execPath,
      platform: "win32",
      env: {},
      exists: (p: string) => p === expectedCli,
    });
    expect(resolved).toEqual({ command: execPath, argsPrefix: [expectedCli] });

    let capturedCall: { command: string; args: string[]; options: Record<string, unknown> } | null =
      null;
    const code = await runLauncher(["--at-least-own-version", ...METACHAR_ARGS], {
      dir: join(dir, ".omms"),
      execPath,
      ownRoot: pluginRoot,
      platform: "win32",
      env: {},
      exists: (p: string) => p === expectedCli,
      spawn: async (command: string, args: string[], options: Record<string, unknown>) => {
        capturedCall = { command, args, options };
        return 0;
      },
    } as never);

    expect(code).toBe(0);
    expect(capturedCall?.command).toBe(execPath);
    expect(capturedCall?.options.shell).toBe(false);
    expect(capturedCall?.args).toEqual([
      expectedCli,
      "--yes",
      "om-memory-system@9.9.9",
      ...METACHAR_ARGS,
    ]);
  });

  it("resolves npm .cmd shims to Node script + verbatim args in resolveHostInvocation", () => {
    const cmdPath = "C:\\Users\\dev\\AppData\\Roaming\\npm\\pi.cmd";
    const entryJs = "C:\\Users\\dev\\AppData\\Roaming\\npm\\node_modules\\pi\\cli.js";
    const cmdContent = '@ECHO off\r\n"%_prog%"  "%dp0%\\node_modules\\pi\\cli.js" %*\r\n';

    const invocation = resolveHostInvocation("pi", METACHAR_ARGS, {
      machine: {
        platform: "win32",
        home: "C:\\Users\\dev",
        env: { PATH: "C:\\Users\\dev\\AppData\\Roaming\\npm" },
      },
      program: cmdPath,
      execPath: "C:\\Program Files\\nodejs\\node.exe",
      isFile: (p) => p === cmdPath || p === entryJs,
      readFile: (p) => (p === cmdPath ? cmdContent : null),
    });

    expect(invocation).toEqual({
      command: "C:\\Program Files\\nodejs\\node.exe",
      args: [entryJs, ...METACHAR_ARGS],
    });
  });

  it("resolves %~dp0 shims without a trailing slash to Node script + verbatim args", () => {
    const cmdPath = "C:\\Users\\dev\\AppData\\Local\\Programs\\agy\\agy.CMD";
    const entryJs = "C:\\Users\\dev\\AppData\\Local\\Programs\\agy\\agy.js";
    const cmdContent = `@"${process.execPath}" "%~dp0agy.js" %*\r\n`;

    const invocation = resolveHostInvocation("agy", METACHAR_ARGS, {
      machine: {
        platform: "win32",
        home: "C:\\Users\\dev",
        env: { PATH: "C:\\Users\\dev\\AppData\\Local\\Programs\\agy" },
      },
      program: cmdPath,
      execPath: "C:\\Program Files\\nodejs\\node.exe",
      isFile: (p) => p === cmdPath || p === entryJs,
      readFile: (p) => (p === cmdPath ? cmdContent : null),
    });

    expect(invocation).toEqual({
      command: "C:\\Program Files\\nodejs\\node.exe",
      args: [entryJs, ...METACHAR_ARGS],
    });
  });

  it("preserves spaces and shell metacharacters verbatim when running hostRunner", () => {
    const dir = makeTempDir("omms-host-runner-");
    let program: string;
    if (process.platform === "win32") {
      const scriptJs = join(dir, "echo-host.js");
      writeFileSync(scriptJs, "console.log(JSON.stringify(process.argv.slice(2)));\n");
      program = join(dir, "echo-host.cmd");
      writeFileSync(program, `@"${process.execPath}" "%~dp0echo-host.js" %*\r\n`);
    } else {
      program = join(dir, "echo-host");
      writeFileSync(
        program,
        `#!${process.execPath}\nconsole.log(JSON.stringify(process.argv.slice(2)));\n`,
        { mode: 0o755 }
      );
    }
    const run = hostRunner(
      { platform: process.platform, home: dir, env: { ...process.env, PATH: dir } },
      program,
      5000
    );
    const result = run("echo-host", METACHAR_ARGS);
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(METACHAR_ARGS);
  });
});
