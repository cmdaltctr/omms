import { afterEach, expect, it } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG } from "../src/config.js";
import {
  lookupAntigravityWorkspaces,
  recordAntigravityWorkspace,
} from "../src/services/storage/antigravity-workspaces.js";
import { importLedgerDbPath } from "../src/services/storage/import-ledger.js";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

const previousStorage = CONFIG.storagePath;
const directories: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "omms-antigravity-workspaces-"));
  directories.push(dir);
  return dir;
}
afterEach(async () => {
  CONFIG.storagePath = previousStorage;
  for (const dir of directories.splice(0)) await cleanupTursoTestDirectory(dir);
});

it("reads a missing ledger as empty and does not create it", async () => {
  CONFIG.storagePath = tempDir();
  expect(await lookupAntigravityWorkspaces(["c1"])).toEqual(new Map());
  expect(existsSync(importLedgerDbPath())).toBe(false);
});

it("records a workspace per conversation in import-ledger.db and replaces it on a new record", async () => {
  const folder = tempDir();
  CONFIG.storagePath = folder;
  await recordAntigravityWorkspace("c1", "/work/one", 1);
  await recordAntigravityWorkspace("c2", "/work/two", 2);
  await recordAntigravityWorkspace("c1", "/work/moved", 3);
  expect(existsSync(join(folder, "import-ledger.db"))).toBe(true);
  const found = await lookupAntigravityWorkspaces(["c1", "c2", "c3"]);
  expect([...found.entries()].sort()).toEqual([
    ["c1", "/work/moved"],
    ["c2", "/work/two"],
  ]);
});

it("follows the active memory space", async () => {
  const first = tempDir();
  const second = tempDir();
  CONFIG.storagePath = first;
  await recordAntigravityWorkspace("c1", "/work/one");
  CONFIG.storagePath = second;
  expect(await lookupAntigravityWorkspaces(["c1"])).toEqual(new Map());
  CONFIG.storagePath = first;
  expect(await lookupAntigravityWorkspaces(["c1"])).toEqual(new Map([["c1", "/work/one"]]));
});
