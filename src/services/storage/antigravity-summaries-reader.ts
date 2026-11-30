import { lstatSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { createSqliteSnapshot, removeSnapshotDir } from "../../utils/sqlite-snapshot.js";

/**
 * Read-only reader for Antigravity's per-surface `conversation_summaries.db`.
 * Uses a private WAL-safe snapshot so source `.db`, `-wal`, and `-shm` files
 * are never mutated or locked during discovery or import.
 */

export interface AntigravityFtsChunk {
  chunkIndex: number;
  chunkFirstStep: number | null;
  chunkLastStep: number | null;
  title: string | null;
  userBody: string;
  agentBody: string;
}

export interface AntigravitySummaryEntry {
  conversationId: string;
  title: string | null;
  preview: string | null;
  lastModifiedTime: number | null;
  workspaces: string[];
  ftsChunks: AntigravityFtsChunk[];
}

export function parseWorkspaceUris(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const resolved: string[] = [];
  for (const item of parsed) {
    if (typeof item !== "string" || !item.trim()) continue;
    if (item.startsWith("file://")) {
      try {
        resolved.push(fileURLToPath(item));
      } catch {
        // Ignore non-local or malformed file URIs.
      }
      continue;
    }
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(item)) {
      resolved.push(item);
    }
  }
  return resolved;
}

function parseModifiedMs(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === "string" && raw.trim()) {
    const num = Number(raw);
    if (Number.isFinite(num) && /^\d+(\.\d+)?$/.test(raw.trim())) {
      return num > 1e12 ? num : num * 1000;
    }
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function tableColumns(db: DatabaseSync, table: string): Set<string> | null {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?")
    .get(table);
  if (!row) return null;
  return new Set(
    (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
      (col) => col.name
    )
  );
}

/**
 * Snapshot and read `<appDir>/conversation_summaries.db`. Returns an empty map
 * if the database does not exist or is a symlink.
 */
export async function readAntigravitySummaries(
  appDir: string
): Promise<Map<string, AntigravitySummaryEntry>> {
  const result = new Map<string, AntigravitySummaryEntry>();
  const dbPath = join(appDir, "conversation_summaries.db");
  try {
    const stat = lstatSync(dbPath);
    if (stat.isSymbolicLink() || !stat.isFile()) return result;
  } catch {
    return result;
  }

  let snapshot: { dir: string; path: string } | null = null;
  let db: DatabaseSync | null = null;
  try {
    snapshot = await createSqliteSnapshot(dbPath, {
      prefix: "omms-agy-summaries-",
      label: "Antigravity summaries",
      dbFileName: "conversation_summaries.db",
    });
    db = new DatabaseSync(snapshot.path, { readOnly: true });

    const summaryCols = tableColumns(db, "conversation_summaries");
    if (summaryCols?.has("conversation_id")) {
      const sel = [
        "conversation_id",
        summaryCols.has("title") ? "title" : "NULL AS title",
        summaryCols.has("preview") ? "preview" : "NULL AS preview",
        summaryCols.has("last_modified_time") ? "last_modified_time" : "NULL AS last_modified_time",
        summaryCols.has("workspace_uris") ? "workspace_uris" : "NULL AS workspace_uris",
      ].join(", ");
      const rows = db.prepare(`SELECT ${sel} FROM conversation_summaries`).all() as Array<
        Record<string, unknown>
      >;
      for (const row of rows) {
        if (typeof row.conversation_id !== "string" || !row.conversation_id) continue;
        result.set(row.conversation_id, {
          conversationId: row.conversation_id,
          title: typeof row.title === "string" && row.title ? row.title : null,
          preview: typeof row.preview === "string" && row.preview ? row.preview : null,
          lastModifiedTime: parseModifiedMs(row.last_modified_time),
          workspaces: parseWorkspaceUris(row.workspace_uris),
          ftsChunks: [],
        });
      }
    }

    const ftsCols = tableColumns(db, "conversations_fts");
    if (ftsCols?.has("conversation_id")) {
      const sel = [
        "conversation_id",
        ftsCols.has("chunk_index") ? "chunk_index" : "0 AS chunk_index",
        ftsCols.has("chunk_first_step") ? "chunk_first_step" : "NULL AS chunk_first_step",
        ftsCols.has("chunk_last_step") ? "chunk_last_step" : "NULL AS chunk_last_step",
        ftsCols.has("title") ? "title" : "NULL AS title",
        ftsCols.has("user_body") ? "user_body" : "'' AS user_body",
        ftsCols.has("agent_body") ? "agent_body" : "'' AS agent_body",
      ].join(", ");
      const orderBy = ftsCols.has("chunk_index")
        ? "ORDER BY conversation_id, CAST(chunk_index AS INTEGER)"
        : "";
      const rows = db.prepare(`SELECT ${sel} FROM conversations_fts ${orderBy}`).all() as Array<
        Record<string, unknown>
      >;
      for (const row of rows) {
        if (typeof row.conversation_id !== "string" || !row.conversation_id) continue;
        let entry = result.get(row.conversation_id);
        if (!entry) {
          entry = {
            conversationId: row.conversation_id,
            title: typeof row.title === "string" && row.title ? row.title : null,
            preview: null,
            lastModifiedTime: null,
            workspaces: [],
            ftsChunks: [],
          };
          result.set(row.conversation_id, entry);
        }
        const rawIdx = row.chunk_index;
        const chunkIndex =
          typeof rawIdx === "number"
            ? rawIdx
            : typeof rawIdx === "string" && /^\d+$/.test(rawIdx)
              ? Number(rawIdx)
              : entry.ftsChunks.length;
        const firstStep =
          typeof row.chunk_first_step === "number"
            ? row.chunk_first_step
            : typeof row.chunk_first_step === "string" && /^\d+$/.test(row.chunk_first_step)
              ? Number(row.chunk_first_step)
              : null;
        const lastStep =
          typeof row.chunk_last_step === "number"
            ? row.chunk_last_step
            : typeof row.chunk_last_step === "string" && /^\d+$/.test(row.chunk_last_step)
              ? Number(row.chunk_last_step)
              : null;
        entry.ftsChunks.push({
          chunkIndex,
          chunkFirstStep: firstStep,
          chunkLastStep: lastStep,
          title: typeof row.title === "string" && row.title ? row.title : null,
          userBody: typeof row.user_body === "string" ? row.user_body : "",
          agentBody: typeof row.agent_body === "string" ? row.agent_body : "",
        });
      }
    }
  } catch {
    // Missing or unreadable summaries DB never blocks transcript discovery.
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore close error on malformed DB.
    }
    if (snapshot) await removeSnapshotDir(snapshot.dir);
  }
  return result;
}
