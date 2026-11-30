import { join } from "node:path";
import { resettable } from "../spaces/store-handles.js";
import { tursoConnectionManager } from "../turso/connection-manager.js";

/**
 * The `step_index` of the last Antigravity `USER_INPUT` step that live capture
 * handled, per conversation. It lives in `user-prompts.db` next to the capture
 * retry queue, so a web app restart does not capture the last turn again.
 * Callers pass `CONFIG`.
 */
export interface AntigravityCaptureCursorConfig {
  storagePath: string;
}

/** A conversation with no capture for this long loses its cursor. */
const CURSOR_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const prepared = resettable(
  "antigravity-capture-cursors-prepared",
  new Map<string, Promise<void>>(),
  (map) => {
    map.clear();
  }
);

async function database(config: AntigravityCaptureCursorConfig) {
  const path = join(config.storagePath, "user-prompts.db");
  const db = await tursoConnectionManager.getConnection(path);
  let ready = prepared.get(path);
  if (!ready) {
    ready = db
      .batch([
        {
          sql: `CREATE TABLE IF NOT EXISTS antigravity_capture_cursors (
          conversation_id TEXT PRIMARY KEY,
          last_step_index INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )`,
        },
        {
          sql: "DELETE FROM antigravity_capture_cursors WHERE updated_at < ?",
          args: [Date.now() - CURSOR_RETENTION_MS],
        },
      ])
      .then(() => undefined);
    // A failed preparation is tried again on the next call.
    ready.catch(() => prepared.delete(path));
    prepared.set(path, ready);
  }
  await ready;
  return db;
}

export async function readAntigravityCaptureCursor(
  conversationId: string,
  config: AntigravityCaptureCursorConfig
): Promise<number | null> {
  const db = await database(config);
  const row = await db.get<{ last_step_index: number }>(
    "SELECT last_step_index FROM antigravity_capture_cursors WHERE conversation_id = ?",
    [conversationId]
  );
  return row ? Number(row.last_step_index) : null;
}

export async function writeAntigravityCaptureCursor(
  conversationId: string,
  stepIndex: number,
  config: AntigravityCaptureCursorConfig,
  now = Date.now()
): Promise<void> {
  const db = await database(config);
  await db.run(
    `INSERT INTO antigravity_capture_cursors (conversation_id, last_step_index, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(conversation_id) DO UPDATE SET
       last_step_index = excluded.last_step_index, updated_at = excluded.updated_at`,
    [conversationId, stepIndex, now]
  );
}
