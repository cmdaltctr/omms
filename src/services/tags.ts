import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  getContainerTagPrefix,
  getUserEmailOverride,
  getUserNameOverride,
} from "./storage/active-space-access.js";
import { normalize, resolve, isAbsolute, basename, dirname } from "node:path";
import { realpathSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { hasProjectMarker, resolveTrustedGitCommand } from "./trusted-git.js";

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex").slice(0, 16);
}

function runGit(args: string[], directory: string = process.cwd()): string | null {
  const gitCommand = resolveTrustedGitCommand(directory);
  if (!gitCommand) return null;

  try {
    const output = execFileSync(gitCommand.executable, args, {
      encoding: "utf-8",
      cwd: directory,
      stdio: ["ignore", "pipe", "ignore"],
      shell: gitCommand.shell,
    }).trim();
    return output || null;
  } catch {
    return null;
  }
}

/**
 * Walk up from `directory` (inclusive) to the filesystem root looking for a
 * project marker file (`.omms-project` or `.opencode-mem-project`). Returns the
 * first directory that contains one, or `null` when no marker is found so the
 * caller can fall back to git detection.
 */
export function findMarkerProjectRoot(directory: string): string | null {
  let dir = resolve(directory);
  while (true) {
    if (hasProjectMarker(dir)) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return null;
}

export interface TagInfo {
  tag: string;
  displayName: string;
  userName?: string;
  userEmail?: string;
  projectPath?: string;
  projectName?: string;
  gitRepoUrl?: string;
}

export function getGitEmail(directory: string = process.cwd()): string | null {
  return runGit(["config", "user.email"], directory);
}

/** The `--global` git email, read from the home directory. */
export function getGlobalGitEmail(): string | null {
  return runGit(["config", "--global", "user.email"], homedir());
}

export function getGitName(directory: string = process.cwd()): string | null {
  return runGit(["config", "user.name"], directory);
}

export function getGitRepoUrl(directory: string): string | null {
  return runGit(["config", "--get", "remote.origin.url"], directory);
}

export function getGitCommonDir(directory: string): string | null {
  try {
    const commonDir = runGit(["rev-parse", "--git-common-dir"], directory);
    if (!commonDir) return null;

    const resolved = isAbsolute(commonDir)
      ? normalize(commonDir)
      : normalize(resolve(directory, commonDir));

    if (existsSync(resolved)) {
      const canonical =
        process.platform === "win32" ? realpathSync.native(resolved) : realpathSync(resolved);
      return normalize(canonical);
    }

    return resolved;
  } catch {
    return null;
  }
}

export function getGitTopLevel(directory: string): string | null {
  return runGit(["rev-parse", "--show-toplevel"], directory);
}

// Git-only fallbacks, kept separate so the marker-aware entry points below
// can short-circuit on a marker and reuse these without re-running detection.
function getGitProjectRoot(directory: string): string {
  const commonDir = getGitCommonDir(directory);
  if (commonDir && basename(commonDir) === ".git") {
    return dirname(commonDir);
  }

  const topLevel = getGitTopLevel(directory);
  if (topLevel) {
    return topLevel;
  }

  return directory;
}

function getGitProjectIdentity(directory: string): string {
  const commonDir = getGitCommonDir(directory);
  if (commonDir) {
    return `git-common:${commonDir}`;
  }

  const gitRepoUrl = getGitRepoUrl(directory);
  if (gitRepoUrl) {
    return `remote:${gitRepoUrl}`;
  }

  return `path:${normalize(directory)}`;
}

export function getProjectRoot(directory: string): string {
  return findMarkerProjectRoot(directory) ?? getGitProjectRoot(directory);
}

export function getProjectIdentity(directory: string): string {
  const markerRoot = findMarkerProjectRoot(directory);
  return markerRoot ? `path:${markerRoot}` : getGitProjectIdentity(directory);
}

export function getProjectName(directory: string): string {
  const normalized = normalize(directory).replace(/\\/g, "/");
  const parts = normalized.split("/").filter((p) => p && p !== ".");
  return parts[parts.length - 1] || directory;
}

export function getUserTagInfo(directory: string = process.cwd()): TagInfo {
  const email = getUserEmailOverride() || getGitEmail(directory);
  const name = getUserNameOverride() || getGitName(directory);

  if (email) {
    return {
      tag: `${getContainerTagPrefix()}_user_${sha256(email)}`,
      displayName: name || email,
      userName: name || undefined,
      userEmail: email,
    };
  }

  const fallback = name || process.env.USER || process.env.USERNAME || "anonymous";
  return {
    tag: `${getContainerTagPrefix()}_user_${sha256(fallback)}`,
    displayName: fallback,
    userName: fallback,
    userEmail: undefined,
  };
}

export function getProjectTagInfo(directory: string): TagInfo {
  // Resolve the marker exactly once and derive root + identity from it, so a
  // single getProjectTagInfo call never walks the ancestry more than once.
  const markerRoot = findMarkerProjectRoot(directory);
  const projectRoot = markerRoot ?? getGitProjectRoot(directory);
  const projectName = getProjectName(projectRoot);
  // When a marker pins the project root, any git remote belongs to a single
  // nested sub-repo and would be misleading for the grouped workspace, so
  // leave it unset.
  const gitRepoUrl = markerRoot ? null : getGitRepoUrl(directory);
  const projectIdentity = markerRoot ? `path:${markerRoot}` : getGitProjectIdentity(projectRoot);

  return {
    tag: `${getContainerTagPrefix()}_project_${sha256(projectIdentity)}`,
    displayName: projectRoot,
    projectPath: projectRoot,
    projectName,
    gitRepoUrl: gitRepoUrl || undefined,
  };
}

export function getTags(directory: string): {
  user: TagInfo;
  project: TagInfo;
} {
  return {
    user: getUserTagInfo(directory),
    project: getProjectTagInfo(directory),
  };
}
