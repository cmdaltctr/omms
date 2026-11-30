import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { FileEntry, SessionEntry, SessionHeader } from "@earendil-works/pi-coding-agent";
import type { PiSessionEntry } from "./pi-conversation.js";
import { loadPiSdk } from "./pi-sdk.js";

// Outside Pi (the login web app), the SDK is found where Pi is installed.
const { migrateSessionEntries, parseSessionEntries } = await loadPiSdk();

/**
 * Loads a Pi session file for import strictly read-only: reads with `readFileSync`,
 * parses and runs Pi's legacy-version migration in memory, and walks the active
 * branch without ever calling `SessionManager.open()` (which rewrites v1/v2, empty,
 * or non-newline-terminated files on disk).
 */

export interface LoadedPiSession {
  sessionId: string;
  sourceFile: string;
  cwd: string | null;
  /** Entries of the session's active/current branch, root to leaf. */
  branch: PiSessionEntry[];
}

function walkActiveBranch(entries: SessionEntry[]): SessionEntry[] {
  if (entries.length === 0) return [];
  const byId = new Map<string, SessionEntry>();
  for (const entry of entries) {
    if (typeof entry.id === "string" && entry.id) {
      byId.set(entry.id, entry);
    }
  }
  const path: SessionEntry[] = [];
  const visited = new Set<string>();
  let current: SessionEntry | undefined = entries[entries.length - 1];
  while (current) {
    if (typeof current.id === "string" && current.id) {
      if (visited.has(current.id)) break;
      visited.add(current.id);
    }
    path.push(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  path.reverse();
  return path;
}

export function loadPiSessionForImport(file: string): LoadedPiSession {
  const raw = readFileSync(file, "utf8");
  const fileEntries: FileEntry[] = parseSessionEntries(raw);
  if (fileEntries.length === 0 || fileEntries[0]?.type !== "session") {
    return {
      sessionId: basename(file, ".jsonl"),
      sourceFile: file,
      cwd: null,
      branch: [],
    };
  }

  migrateSessionEntries(fileEntries);
  const header = fileEntries[0] as SessionHeader;
  const entries = fileEntries.slice(1) as SessionEntry[];
  const branch = walkActiveBranch(entries) as unknown as PiSessionEntry[];

  return {
    sessionId: typeof header.id === "string" && header.id ? header.id : basename(file, ".jsonl"),
    sourceFile: file,
    cwd: typeof header.cwd === "string" && header.cwd ? header.cwd : null,
    branch,
  };
}
