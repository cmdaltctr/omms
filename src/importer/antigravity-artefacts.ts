import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  AntigravityFtsChunk,
  AntigravitySummaryEntry,
} from "../services/storage/antigravity-summaries-reader.js";
import type { ImportWindow } from "./importer.js";

export type AntigravitySourceTier = "transcript" | "artefacts" | "fts";

export interface AntigravityCandidateRecord {
  file: string;
  key: string;
  sessionId: string;
  timestamp: number | null;
  tierRank: 1 | 2 | 3;
  tier: AntigravitySourceTier;
  richnessScore: number;
  history: string | null;
  summaryWorkspace: string | null;
  summary: AntigravitySummaryEntry | null;
}

function candidateIsRicher(
  next: AntigravityCandidateRecord,
  current: AntigravityCandidateRecord
): boolean {
  if (next.tierRank !== current.tierRank) return next.tierRank < current.tierRank;
  return next.richnessScore > current.richnessScore;
}

export function mergeDuplicateAntigravityCandidate(
  existing: AntigravityCandidateRecord,
  incoming: AntigravityCandidateRecord
): AntigravityCandidateRecord {
  const winner = candidateIsRicher(incoming, existing) ? incoming : existing;
  const fallback = winner === incoming ? existing : incoming;
  return {
    ...winner,
    history: winner.history ?? fallback.history,
    summaryWorkspace: winner.summaryWorkspace ?? fallback.summaryWorkspace,
    timestamp: winner.timestamp ?? fallback.timestamp,
    summary: winner.summary ?? fallback.summary,
  };
}

/**
 * Tier-2 and Tier-3 extraction for Antigravity App 2.0 / IDE surfaces where
 * step-by-step `.system_generated/logs/` JSONL transcripts are absent.
 */

export interface AntigravityArtefactMetadata {
  summary?: string;
  updatedAt?: number;
  artifactType?: string;
}

export interface DiscoveredArtefactFile {
  filename: string;
  path: string;
  timestamp: number | null;
}

/**
 * List top-level non-symlink `*.md` artefact files inside `brainDir`
 * (excluding hidden files and `.resolved*` backup snapshots).
 */
export function listBrainArtefactFiles(brainDir: string): DiscoveredArtefactFile[] {
  let entries: string[];
  try {
    entries = readdirSync(brainDir).sort();
  } catch {
    return [];
  }
  const files: DiscoveredArtefactFile[] = [];
  for (const name of entries) {
    if (name.startsWith(".")) continue;
    if (!name.endsWith(".md") || name.includes(".resolved")) continue;
    const fullPath = join(brainDir, name);
    let mtimeMs: number | null;
    try {
      const stat = lstatSync(fullPath);
      if (stat.isSymbolicLink() || !stat.isFile()) continue;
      mtimeMs = Number.isFinite(stat.mtimeMs) ? Math.floor(stat.mtimeMs) : null;
    } catch {
      continue;
    }
    const meta = readArtefactMetadata(`${fullPath}.metadata.json`);
    files.push({
      filename: name,
      path: fullPath,
      timestamp: meta.updatedAt ?? mtimeMs,
    });
  }
  return files;
}

function readArtefactMetadata(metaPath: string): AntigravityArtefactMetadata {
  try {
    const stat = lstatSync(metaPath);
    if (stat.isSymbolicLink() || !stat.isFile()) return {};
    const parsed = JSON.parse(readFileSync(metaPath, "utf8")) as Record<string, unknown>;
    const updated =
      typeof parsed.updatedAt === "string"
        ? Date.parse(parsed.updatedAt)
        : typeof parsed.updatedAt === "number"
          ? parsed.updatedAt
          : NaN;
    return {
      summary: typeof parsed.summary === "string" ? parsed.summary.trim() : undefined,
      artifactType:
        typeof parsed.artifactType === "string" ? parsed.artifactType.trim() : undefined,
      updatedAt: Number.isNaN(updated) ? undefined : updated,
    };
  } catch {
    return {};
  }
}

function headingFromMarkdown(text: string): string | null {
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = /^#{1,6}\s+(.+)$/.exec(trimmed);
    if (match?.[1]) return match[1].trim();
    return trimmed.slice(0, 120);
  }
  return null;
}

/** Build Tier-2 import windows from a brain folder's top-level Markdown artefacts. */
export function loadAntigravityArtefactWindows(
  brainDir: string,
  conversationId: string,
  fallbackTitle?: string | null
): ImportWindow[] {
  const files = listBrainArtefactFiles(brainDir);
  const windows: ImportWindow[] = [];
  for (const file of files) {
    let body: string;
    try {
      body = readFileSync(file.path, "utf8").trim();
    } catch {
      continue;
    }
    if (!body) continue;
    const meta = readArtefactMetadata(`${file.path}.metadata.json`);
    const label =
      meta.summary ||
      headingFromMarkdown(body) ||
      fallbackTitle?.trim() ||
      `Antigravity artefact (${file.filename})`;
    const entryId = `${conversationId}:artifact:${file.filename}`;
    const timestamp = file.timestamp ?? undefined;
    windows.push({
      userEntryId: entryId,
      userPrompt: meta.artifactType ? `[${meta.artifactType}] ${label}` : label,
      textResponses: [body],
      toolCalls: [],
      sourceEntryIds: [entryId],
      ...(timestamp !== undefined ? { userTimestamp: timestamp, sourceTimestamp: timestamp } : {}),
    });
  }
  return windows;
}

/** Build Tier-3 import windows from `conversations_fts` chunks. */
export function buildAntigravityFtsWindows(
  chunks: AntigravityFtsChunk[],
  conversationId: string,
  title: string | null,
  lastModifiedTime: number | null
): ImportWindow[] {
  const windows: ImportWindow[] = [];
  for (const chunk of chunks) {
    const userPrompt = chunk.userBody.trim() || chunk.title?.trim() || title?.trim() || "";
    const agentReply = chunk.agentBody.trim();
    if (!userPrompt && !agentReply) continue;
    const entryId = `${conversationId}:fts:${chunk.chunkIndex}`;
    windows.push({
      userEntryId: entryId,
      userPrompt: userPrompt || `Antigravity session ${conversationId}`,
      textResponses: agentReply ? [agentReply] : [],
      toolCalls: [],
      sourceEntryIds: [entryId],
      ...(lastModifiedTime !== null
        ? { userTimestamp: lastModifiedTime, sourceTimestamp: lastModifiedTime }
        : {}),
    });
  }
  return windows;
}
