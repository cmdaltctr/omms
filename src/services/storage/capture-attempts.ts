import { join } from "node:path";
import type { CaptureTokenUsage } from "../../core/host.js";
import { getStoragePath } from "./active-space-access.js";
import { HOSTS, type MemoryHost } from "../../shared/hosts.js";
import { sanitiseCaptureUsage } from "../ai/capture-usage.js";
import type { CaptureAttemptRecord } from "../capture-diagnostics.js";
import { tursoConnectionManager } from "../turso/connection-manager.js";
import { resettable } from "../spaces/store-handles.js";

const USAGE_COLUMNS = [
  "input_tokens",
  "output_tokens",
  "cache_read_tokens",
  "cache_write_tokens",
] as const;

export interface CaptureUsageRow {
  host: string;
  provider: string | null;
  model: string | null;
  attempts: number;
  reported: number;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
}

export interface CaptureAttemptsDb {
  all: (sql: string) => Promise<Array<Record<string, unknown>>>;
  run: (sql: string) => Promise<unknown>;
}

/**
 * Add the token usage columns to an existing `capture_attempts` table without
 * dropping rows. Ignores duplicate-column errors from concurrent startups.
 */
export async function ensureUsageColumns(db: CaptureAttemptsDb): Promise<void> {
  const columns = await db.all("PRAGMA table_info(capture_attempts)");
  const existing = new Set(columns.map((column) => String(column.name)));
  for (const column of USAGE_COLUMNS) {
    if (existing.has(column)) continue;
    try {
      await db.run(`ALTER TABLE capture_attempts ADD COLUMN ${column} INTEGER`);
    } catch (error) {
      if (!String((error as Error)?.message ?? error).includes("duplicate column")) throw error;
    }
  }
}

function nullableNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

const preparing = new Map<string, Promise<void>>();
const prepared = resettable("capture-attempts-prepared", new Set<string>(), (set) => {
  set.clear();
  preparing.clear();
});

async function database() {
  const path = join(getStoragePath(), "user-prompts.db");
  const db = await tursoConnectionManager.getConnection(path);
  if (!prepared.has(path)) {
    let pending = preparing.get(path);
    if (!pending) {
      pending = db
        .batch([
          {
            sql: `CREATE TABLE IF NOT EXISTS capture_attempts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          created_at INTEGER NOT NULL,
          host TEXT NOT NULL, source_type TEXT NOT NULL, session_id TEXT NOT NULL,
          path TEXT, provider TEXT, model TEXT, stop_reason TEXT, block_types TEXT,
          prompt_chars INTEGER, reply_chars INTEGER, duration_ms INTEGER NOT NULL,
          outcome TEXT NOT NULL, reason TEXT,
          input_tokens INTEGER, output_tokens INTEGER,
          cache_read_tokens INTEGER, cache_write_tokens INTEGER
        )`,
          },
          {
            sql: "CREATE INDEX IF NOT EXISTS idx_capture_attempts_time ON capture_attempts(created_at)",
          },
          {
            sql: "CREATE INDEX IF NOT EXISTS idx_capture_attempts_host_model ON capture_attempts(host, provider, model, created_at)",
          },
        ])
        .then(() => ensureUsageColumns(db))
        .then(() => {
          prepared.add(path);
        })
        .finally(() => {
          preparing.delete(path);
        });
      preparing.set(path, pending);
    }
    await pending;
  }
  return db;
}
export type SaveCaptureAttemptInput = Omit<
  CaptureAttemptRecord,
  "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens"
> &
  Partial<CaptureTokenUsage>;

export async function saveCaptureAttempt(
  record: SaveCaptureAttemptInput,
  now = Date.now()
): Promise<void> {
  const db = await database();
  const usage = sanitiseCaptureUsage(record);
  await db.run(
    `INSERT INTO capture_attempts
    (created_at, host, source_type, session_id, path, provider, model, stop_reason,
     block_types, prompt_chars, reply_chars, duration_ms, outcome, reason,
     input_tokens, output_tokens, cache_read_tokens, cache_write_tokens)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      now,
      record.host,
      record.sourceType,
      record.sessionId,
      record.path ?? null,
      record.provider ?? null,
      record.model ?? null,
      record.stopReason ?? null,
      record.blockTypes ? JSON.stringify(record.blockTypes) : null,
      record.promptChars ?? null,
      record.replyChars ?? null,
      record.durationMs,
      record.outcome,
      record.reason ?? null,
      usage.inputTokens,
      usage.outputTokens,
      usage.cacheReadTokens,
      usage.cacheWriteTokens,
    ]
  );
}

/** True when any capture attempt from this host is recorded. */
export async function hasCaptureAttempts(host: string): Promise<boolean> {
  const db = await database();
  return Boolean(await db.get("SELECT 1 FROM capture_attempts WHERE host = ? LIMIT 1", [host]));
}

/** Each host's newest live capture that saved a memory, in milliseconds, or null. */
export async function lastLiveSaves(): Promise<Record<MemoryHost, number | null>> {
  const db = await database();
  const rows = await db.all(
    `SELECT host, MAX(created_at) AS at FROM capture_attempts
    WHERE source_type = 'live-capture' AND outcome = 'saved' GROUP BY host`
  );
  const at = (host: string) => {
    const row = rows.find((entry) => entry.host === host);
    return row ? Number(row.at) : null;
  };
  return Object.fromEntries(HOSTS.map((host) => [host, at(host)])) as Record<
    MemoryHost,
    number | null
  >;
}

export async function pruneCaptureAttempts(days: number, now = Date.now()): Promise<number> {
  const db = await database();
  return db.run("DELETE FROM capture_attempts WHERE created_at < ?", [now - days * 86400000]);
}

export async function queryCaptureAttempts(from: number, to: number, limit = 100, host?: string) {
  const db = await database();
  // One optional clause keeps every list filtered the same way, so `recent` fills its limit.
  const where = host ? "created_at BETWEEN ? AND ? AND host = ?" : "created_at BETWEEN ? AND ?";
  const range = host ? [from, to, host] : [from, to];
  const byModel = await db.all(
    `SELECT host, provider, model, COUNT(*) AS total,
    SUM(CASE WHEN outcome = 'saved' THEN 1 ELSE 0 END) AS saved,
    SUM(CASE WHEN outcome = 'skipped' THEN 1 ELSE 0 END) AS skipped,
    SUM(CASE WHEN outcome = 'failed' THEN 1 ELSE 0 END) AS failed
    FROM capture_attempts WHERE ${where}
    GROUP BY host, provider, model ORDER BY total DESC`,
    range
  );
  const byReason = await db.all(
    `SELECT host, provider, model, reason, COUNT(*) AS count
    FROM capture_attempts WHERE ${where} AND outcome = 'failed'
    GROUP BY host, provider, model, reason ORDER BY count DESC`,
    range
  );
  const usage = await db.all(
    `SELECT host, provider, model, COUNT(*) AS attempts,
    SUM(CASE WHEN input_tokens IS NOT NULL
              OR output_tokens IS NOT NULL
              OR cache_read_tokens IS NOT NULL
              OR cache_write_tokens IS NOT NULL
             THEN 1 ELSE 0 END) AS reported,
    SUM(input_tokens) AS inputTokens,
    SUM(output_tokens) AS outputTokens,
    SUM(cache_read_tokens) AS cacheReadTokens,
    SUM(cache_write_tokens) AS cacheWriteTokens
    FROM capture_attempts WHERE ${where}
    GROUP BY host, provider, model
    HAVING reported > 0
    ORDER BY attempts DESC`,
    range
  );
  const recent = await db.all(
    `SELECT created_at AS timestamp, host,
    source_type AS sourceType, session_id AS sessionId, path, provider, model,
    stop_reason AS stopReason, block_types AS blockTypes, prompt_chars AS promptChars,
    reply_chars AS replyChars, duration_ms AS durationMs, outcome, reason,
    input_tokens AS inputTokens, output_tokens AS outputTokens,
    cache_read_tokens AS cacheReadTokens, cache_write_tokens AS cacheWriteTokens
    FROM capture_attempts WHERE ${where}
    ORDER BY created_at DESC, id DESC LIMIT ?`,
    [...range, Math.max(1, Math.min(500, limit))]
  );
  return {
    byModel: byModel.map((row) => ({
      ...row,
      total: Number(row.total),
      saved: Number(row.saved),
      skipped: Number(row.skipped),
      failed: Number(row.failed),
    })),
    byReason: byReason.map((row) => ({
      host: String(row.host),
      provider: row.provider,
      model: row.model,
      reason: String(row.reason),
      count: Number(row.count),
    })),
    usage: usage.map((row): CaptureUsageRow => ({
      host: String(row.host),
      provider: row.provider === null || row.provider === undefined ? null : String(row.provider),
      model: row.model === null || row.model === undefined ? null : String(row.model),
      attempts: Number(row.attempts),
      reported: Number(row.reported),
      inputTokens: nullableNumber(row.inputTokens),
      outputTokens: nullableNumber(row.outputTokens),
      cacheReadTokens: nullableNumber(row.cacheReadTokens),
      cacheWriteTokens: nullableNumber(row.cacheWriteTokens),
    })),
    recent: recent.map((row) => ({
      ...row,
      blockTypes: row.blockTypes ? JSON.parse(String(row.blockTypes)) : null,
      inputTokens: nullableNumber(row.inputTokens),
      outputTokens: nullableNumber(row.outputTokens),
      cacheReadTokens: nullableNumber(row.cacheReadTokens),
      cacheWriteTokens: nullableNumber(row.cacheWriteTokens),
    })),
  };
}
