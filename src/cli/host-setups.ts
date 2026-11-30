import { spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { posix, win32 } from "node:path";
import type {
  HostSetup,
  HostSetupDeps,
  RegistrationProblem,
  SetupFileCheck,
} from "../core/host-setup.js";
import { antigravitySetup } from "../adapters/antigravity/setup.js";
import { claudeCodeSetup } from "../adapters/claude-code/setup.js";
import { opencodeSetup } from "../adapters/opencode/setup.js";
import { piSetup } from "../adapters/pi/setup.js";
import { findProgram } from "../services/find-program.js";
import { compareVersions } from "../services/version-compare.js";

// The hosts `setup` and `doctor` know, and the read-only detection both share.
// Host-specific rules live in each adapter's `setup.ts`; this file only lists them.

export const HOST_SETUPS: HostSetup[] = [opencodeSetup, piSetup, claudeCodeSetup, antigravitySetup];

/** The machine as `setup` and `doctor` see it. A test passes a scratch home and `PATH`. */
export interface Machine {
  env: Record<string, string | undefined>;
  home: string;
  platform: NodeJS.Platform;
}

export interface DetectedHost {
  setup: HostSetup;
  /** Null when the host is not installed. */
  program: string | null;
  version: string | null;
  registered: boolean;
  /** Why OMMS is not registered, when the host can say more. Null otherwise. */
  problem: RegistrationProblem | null;
  deps: HostSetupDeps;
  files: SetupFileCheck[];
}

const INSTALL_TIMEOUT_MS = 120_000;
const VERSION_TIMEOUT_MS = 10_000;

function defaultIsFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function cmdNodeEntrypoint(
  cmdPath: string,
  readFile: (path: string) => string | null
): string | null {
  const content = readFile(cmdPath);
  if (!content) return null;
  const match = /(?:%dp0%|%~dp0)[\\/]*([^"\r\n]+\.(?:mjs|cjs|js))/i.exec(content);
  if (!match?.[1]) return null;
  return win32.join(win32.dirname(cmdPath), match[1]);
}

export interface HostInvocationDeps {
  machine: Machine;
  program: string | null;
  env?: Record<string, string | undefined>;
  execPath?: string;
  readFile?: (path: string) => string | null;
  isFile?: (path: string) => boolean;
}

/**
 * Resolve a host CLI invocation so Windows runs Node scripts and native binaries
 * directly with `shell: false`, never passing arguments through `cmd.exe`.
 */
export function resolveHostInvocation(
  command: string,
  args: string[],
  deps: HostInvocationDeps
): { command: string; args: string[] } {
  if (deps.machine.platform !== "win32") {
    return { command, args };
  }
  const env = deps.env ?? deps.machine.env;
  const isFile = deps.isFile ?? defaultIsFile;
  const readFile = deps.readFile ?? readText;
  const execPath = deps.execPath ?? process.execPath;
  const programMatches =
    deps.program !== null &&
    win32.basename(deps.program, win32.extname(deps.program)).toLowerCase() ===
      command.toLowerCase();
  const resolved = isFile(command)
    ? command
    : programMatches
      ? deps.program!
      : findProgram(command, [], { env, platform: "win32", isFile });
  if (!resolved) return { command, args };
  if (/\.(cmd|bat)$/i.test(resolved)) {
    const entry = cmdNodeEntrypoint(resolved, readFile);
    if (entry && isFile(entry)) {
      return { command: execPath, args: [entry, ...args] };
    }
  }
  return { command: resolved, args };
}

/**
 * Runs a host command directly without a shell (`shell: false`), resolving Windows `.cmd`
 * npm shims to `node <script>` so spaces and shell metacharacters are preserved verbatim.
 * The host's folder goes first on `PATH`, so a host found in an install folder outside `PATH`
 * still runs cleanly.
 */
export function hostRunner(
  machine: Machine,
  program: string | null,
  timeoutMs: number
): HostSetupDeps["run"] {
  const windows = machine.platform === "win32";
  const pathKey = Object.keys(machine.env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  const folder = program ? (windows ? win32 : posix).dirname(program) : "";
  const env = {
    ...machine.env,
    [pathKey]: [folder, machine.env[pathKey]].filter(Boolean).join(windows ? ";" : ":"),
  };
  return (command, args) => {
    const resolved = resolveHostInvocation(command, args, { machine, program, env });
    const result = spawnSync(resolved.command, resolved.args, {
      encoding: "utf8",
      env,
      shell: false,
      windowsHide: true,
      timeout: timeoutMs,
    });
    return {
      status: result.status,
      stdout: result.stdout ?? "",
      stderr: result.stderr || result.error?.message || "",
    };
  };
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** The first `x.y.z` in a `--version` reply. */
export function parseVersion(text: string): string | null {
  return /\d+\.\d+\.\d+/.exec(text)?.[0] ?? null;
}

/** True only for a known version that is older than the minimum. */
export function belowMinimum(version: string | null, minimum: string): boolean {
  return version !== null && (compareVersions(version, minimum) ?? 0) < 0;
}

/** Finds each host and reads its state. Read-only: it runs only version and list commands. */
export function detectHosts(machine: Machine, setups = HOST_SETUPS): DetectedHost[] {
  return setups.map((setup) => {
    const program = findProgram(setup.binary, setup.extraFolders(machine.home), machine);
    const deps: HostSetupDeps = {
      ...machine,
      program,
      readFile: readText,
      run: hostRunner(machine, program, INSTALL_TIMEOUT_MS),
    };
    if (!program) {
      return { setup, program, version: null, registered: false, problem: null, deps, files: [] };
    }
    const reply = hostRunner(machine, program, VERSION_TIMEOUT_MS)(setup.binary, ["--version"]);
    const registered = setup.registered(deps);
    return {
      setup,
      program,
      version: parseVersion(reply.stdout),
      registered,
      problem: registered ? null : (setup.registrationProblem?.(deps) ?? null),
      deps,
      files: setup.fileChecks?.(deps) ?? [],
    };
  });
}
