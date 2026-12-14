import { accessSync, constants, existsSync, realpathSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join, normalize, relative, resolve } from "node:path";

/**
 * Marker files whose presence pins a directory as the omms project root.
 *
 * A multi-repo workspace (e.g. a tree managed by Google `repo`, a monorepo,
 * or any layout where several nested git repositories should share one memory
 * store) drops this file at the workspace root. Every session started anywhere
 * underneath then resolves onto that root instead of onto whichever physical
 * git repository the working directory happens to live in.
 *
 * Unlike an environment variable or a config-file value, the marker is found
 * by walking up from the working directory that every code path already passes
 * in (the plugin's `ctx.directory`, the web API's `process.cwd()`), so project
 * identity never depends on which long-lived opencode process happens to own
 * the shared web server.
 */
export const PROJECT_MARKERS = [
  ".omms-project",
  // Legacy marker from the opencode-mem days; still honoured.
  ".opencode-mem-project",
];

export function hasProjectMarker(dir: string): boolean {
  return PROJECT_MARKERS.some((marker) => existsSync(join(dir, marker)));
}

function canonicalPath(path: string): string {
  try {
    return process.platform === "win32"
      ? normalize(realpathSync.native(path))
      : normalize(realpathSync(path));
  } catch {
    return normalize(resolve(path));
  }
}

function isPathInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

// `null` when no repository or marker is above the directory: there is no
// project that could ship its own `git`, so every `PATH` entry is trusted.
function findUntrustedProjectRoot(directory: string): string | null {
  let current = canonicalPath(directory);
  while (true) {
    if (existsSync(join(current, ".git")) || hasProjectMarker(current)) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export interface GitCommand {
  executable: string;
  shell: false | string;
}

function resolveTrustedWindowsShell(untrustedRoot: string | null): string | null {
  const candidates = [
    process.env.ComSpec,
    process.env.SystemRoot ? join(process.env.SystemRoot, "System32", "cmd.exe") : undefined,
  ];

  for (const path of candidates) {
    if (!path || !isAbsolute(path)) continue;
    try {
      accessSync(path, constants.X_OK);
      const candidate = canonicalPath(path);
      if (!untrustedRoot || !isPathInside(untrustedRoot, candidate)) return candidate;
    } catch {
      // ignore unreadable or untrusted PATH entries
    }
  }
  return null;
}

export function resolveTrustedGitCommand(directory: string): GitCommand | null {
  const untrustedRoot = findUntrustedProjectRoot(directory);
  const executableNames =
    process.platform === "win32" ? ["git.exe", "git.cmd", "git.bat"] : ["git"];

  for (const rawEntry of (process.env.PATH ?? "").split(delimiter)) {
    const entry = rawEntry.trim().replace(/^"(.*)"$/, "$1");
    if (!entry || !isAbsolute(entry)) continue;

    for (const executableName of executableNames) {
      const candidatePath = join(entry, executableName);
      try {
        accessSync(candidatePath, constants.X_OK);
        const executable = canonicalPath(candidatePath);
        if (untrustedRoot && isPathInside(untrustedRoot, executable)) continue;

        if (executableName === "git.exe" || process.platform !== "win32") {
          return { executable, shell: false };
        }

        const shell = resolveTrustedWindowsShell(untrustedRoot);
        if (shell) return { executable, shell };
      } catch {
        // ignore unreadable or untrusted PATH entries
      }
    }
  }

  return null;
}
