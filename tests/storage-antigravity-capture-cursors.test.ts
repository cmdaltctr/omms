import { afterAll, describe, expect, it } from "bun:test";
import { createClient } from "@libsql/client";
import { mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

// Characterisation of the Antigravity capture cursor store. Real stores in
// the isolated test home. The store takes the storage folder as an argument.
const { CONFIG } = await import("../src/config.js");
const { readAntigravityCaptureCursor, writeAntigravityCaptureCursor } =
  await import("../src/services/storage/antigravity-capture-cursors.js");

const folders: string[] = [];
function freshFolder(): string {
  // The connection manager only opens files under the active storage folder.
  mkdirSync(CONFIG.storagePath, { recursive: true });
  const folder = mkdtempSync(join(CONFIG.storagePath, "cursors-"));
  folders.push(folder);
  return folder;
}
afterAll(async () => {
  for (const folder of folders) await cleanupTursoTestDirectory(folder);
});

describe("Antigravity capture cursor storage", () => {
  it("(r) reads a cursor that a raw client wrote", async () => {
    const storagePath = freshFolder();
    const raw = createClient({ url: `file:${join(storagePath, "user-prompts.db")}` });
    await raw.execute(`CREATE TABLE IF NOT EXISTS antigravity_capture_cursors (
      conversation_id TEXT PRIMARY KEY,
      last_step_index INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`);
    await raw.execute({
      sql: "INSERT INTO antigravity_capture_cursors (conversation_id, last_step_index, updated_at) VALUES (?, ?, ?)",
      args: ["conv-raw", 9, Date.now()],
    });
    raw.close();
    expect(await readAntigravityCaptureCursor("conv-raw", { storagePath })).toBe(9);
    expect(await readAntigravityCaptureCursor("conv-none", { storagePath })).toBeNull();
  });

  it("(w) writes through the API, replaces on a second write, and a raw client sees it", async () => {
    const storagePath = freshFolder();
    await writeAntigravityCaptureCursor("conv-1", 1, { storagePath }, 1000);
    await writeAntigravityCaptureCursor("conv-1", 2, { storagePath }, 2000);
    const raw = createClient({ url: `file:${join(storagePath, "user-prompts.db")}` });
    const rows = (await raw.execute("SELECT * FROM antigravity_capture_cursors")).rows;
    raw.close();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      conversation_id: "conv-1",
      last_step_index: 2,
      updated_at: 2000,
    });
  });

  it("prunes cursors that are older than 30 days when a store is first prepared", async () => {
    const storagePath = freshFolder();
    const raw = createClient({ url: `file:${join(storagePath, "user-prompts.db")}` });
    await raw.execute(`CREATE TABLE antigravity_capture_cursors (
      conversation_id TEXT PRIMARY KEY, last_step_index INTEGER NOT NULL, updated_at INTEGER NOT NULL
    )`);
    const day = 24 * 60 * 60 * 1000;
    await raw.execute({
      sql: "INSERT INTO antigravity_capture_cursors VALUES (?, ?, ?), (?, ?, ?)",
      args: ["old", 5, Date.now() - 31 * day, "fresh", 6, Date.now() - day],
    });
    raw.close();
    expect(await readAntigravityCaptureCursor("old", { storagePath })).toBeNull();
    expect(await readAntigravityCaptureCursor("fresh", { storagePath })).toBe(6);
  });

  it("(s) two storage paths keep separate rows for the same session id", async () => {
    const a = freshFolder();
    const b = freshFolder();
    await writeAntigravityCaptureCursor("conv-same", 3, { storagePath: a });
    expect(await readAntigravityCaptureCursor("conv-same", { storagePath: b })).toBeNull();
    await writeAntigravityCaptureCursor("conv-same", 4, { storagePath: b });
    expect(await readAntigravityCaptureCursor("conv-same", { storagePath: a })).toBe(3);
    expect(await readAntigravityCaptureCursor("conv-same", { storagePath: b })).toBe(4);
  });
});
