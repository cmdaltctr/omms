import { existsSync } from "node:fs";
import { tursoConnectionManager } from "../turso/connection-manager.js";
import { importLedgerDbPath } from "./import-ledger.js";

/**
 * The workspace folder that a live Antigravity hook saw for each conversation.
 * The transcript does not name the folder, so the history import reads it here
 * first (design decision 5). It lives in `import-ledger.db`, so it moves and
 * switches with the memory space like the ledger. No handle is kept: the path
 * is read from the active space on every call.
 */

const TABLE_SQL = `CREATE TABLE IF NOT EXISTS antigravity_workspaces (
  conversation_id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  updated_at INTEGER NOT NULL
)`;

/** Save or replace the workspace a hook reported for one conversation. */
export async function recordAntigravityWorkspace(
  conversationId: string,
  workspace: string,
  now = Date.now()
): Promise<void> {
  const db = await tursoConnectionManager.getConnection(importLedgerDbPath());
  await db.run(TABLE_SQL);
  await db.run(
    `INSERT INTO antigravity_workspaces (conversation_id, workspace, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(conversation_id) DO UPDATE SET
       workspace = excluded.workspace, updated_at = excluded.updated_at`,
    [conversationId, workspace, now]
  );
}

/**
 * The recorded workspace of each given conversation that has one. Read-only:
 * a missing file or table reads as empty, and nothing is created.
 */
export async function lookupAntigravityWorkspaces(
  conversationIds: readonly string[]
): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const ids = [...new Set(conversationIds.filter((id) => id !== ""))];
  // Opening a connection creates the file, so a missing ledger is read as empty first.
  if (ids.length === 0 || !existsSync(importLedgerDbPath())) return found;
  const db = await tursoConnectionManager.getConnection(importLedgerDbPath());
  const table = await db.get(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'antigravity_workspaces'`
  );
  if (!table) return found;
  for (let start = 0; start < ids.length; start += 500) {
    const chunk = ids.slice(start, start + 500);
    const rows = await db.all(
      `SELECT conversation_id, workspace FROM antigravity_workspaces
       WHERE conversation_id IN (${chunk.map(() => "?").join(", ")})`,
      chunk
    );
    for (const row of rows) found.set(String(row.conversation_id), String(row.workspace));
  }
  return found;
}
