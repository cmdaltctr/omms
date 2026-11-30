import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPiSessionForImport } from "../src/importer/session-loader.js";

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fingerprint(file: string) {
  const st = statSync(file);
  const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
  return { size: st.size, mtimeMs: st.mtimeMs, hash };
}

function makeTempFile(name: string, content: string, readOnly = false): string {
  const dir = mkdtempSync(join(tmpdir(), "omms-pi-ro-"));
  tempDirs.push(dir);
  const file = join(dir, name);
  writeFileSync(file, content, "utf8");
  if (readOnly) chmodSync(file, 0o444);
  return file;
}

describe("Task 2.3 strictly read-only Pi session loader", () => {
  it("never modifies empty session files (mtime, size, SHA-256 unchanged)", () => {
    const file = makeTempFile("empty-session.jsonl", "");
    const before = fingerprint(file);

    const loaded = loadPiSessionForImport(file);
    expect(loaded).toEqual({
      sessionId: "empty-session",
      sourceFile: file,
      cwd: null,
      branch: [],
    });
    expect(fingerprint(file)).toEqual(before);
  });

  it("never appends a trailing newline to non-newline-terminated session files", () => {
    const lines = [
      JSON.stringify({
        type: "session",
        version: 3,
        id: "pi-no-nl",
        timestamp: "2026-11-28T00:00:00Z",
        cwd: "/work/pi-proj",
      }),
      JSON.stringify({
        type: "message",
        id: "e1",
        parentId: null,
        timestamp: "2026-11-28T00:00:01Z",
        message: { role: "user", content: [{ type: "text", text: "Hello Pi" }] },
      }),
      JSON.stringify({
        type: "message",
        id: "e2",
        parentId: "e1",
        timestamp: "2026-11-28T00:00:02Z",
        message: { role: "assistant", content: [{ type: "text", text: "Hi there" }] },
      }),
    ].join("\n"); // deliberately no trailing newline

    const file = makeTempFile("no-newline.jsonl", lines, true);
    const before = fingerprint(file);

    const loaded = loadPiSessionForImport(file);
    expect(loaded.sessionId).toBe("pi-no-nl");
    expect(loaded.cwd).toBe("/work/pi-proj");
    expect(loaded.branch).toHaveLength(2);
    expect(fingerprint(file)).toEqual(before);
  });

  it("migrates legacy v1 and v2 Pi session files strictly in memory without disk writes", () => {
    const v1Content = [
      JSON.stringify({
        type: "session",
        version: 1,
        id: "pi-v1",
        timestamp: "2026-11-28T00:00:00Z",
        cwd: "/work/v1",
      }),
      JSON.stringify({
        type: "message",
        timestamp: "2026-11-28T00:00:01Z",
        message: { role: "user", content: "v1 user question" },
      }),
      JSON.stringify({
        type: "message",
        timestamp: "2026-11-28T00:00:02Z",
        message: { role: "assistant", content: [{ type: "text", text: "v1 answer" }] },
      }),
    ].join("\n");

    const v2Content = [
      JSON.stringify({
        type: "session",
        version: 2,
        id: "pi-v2",
        timestamp: "2026-11-28T00:00:00Z",
        cwd: "/work/v2",
      }),
      JSON.stringify({
        type: "message",
        id: "m1",
        parentId: null,
        timestamp: "2026-11-28T00:00:01Z",
        message: { role: "user", content: "v2 user question" },
      }),
      JSON.stringify({
        type: "message",
        id: "m2",
        parentId: "m1",
        timestamp: "2026-11-28T00:00:02Z",
        message: { role: "assistant", content: [{ type: "text", text: "v2 answer" }] },
      }),
    ].join("\n");

    const v1File = makeTempFile("v1.jsonl", v1Content, true);
    const v2File = makeTempFile("v2.jsonl", v2Content, true);
    const beforeV1 = fingerprint(v1File);
    const beforeV2 = fingerprint(v2File);

    const loadedV1 = loadPiSessionForImport(v1File);
    const loadedV2 = loadPiSessionForImport(v2File);

    expect(loadedV1.sessionId).toBe("pi-v1");
    expect(loadedV1.branch).toHaveLength(2);
    expect(loadedV2.sessionId).toBe("pi-v2");
    expect(loadedV2.branch).toHaveLength(2);
    expect(fingerprint(v1File)).toEqual(beforeV1);
    expect(fingerprint(v2File)).toEqual(beforeV2);
  });

  it("walks only the active root-to-leaf branch and ignores dead side-branches", () => {
    const branched = [
      JSON.stringify({
        type: "session",
        version: 3,
        id: "pi-br",
        timestamp: "2026-11-28T00:00:00Z",
        cwd: "/work/b",
      }),
      JSON.stringify({
        type: "message",
        id: "r",
        parentId: null,
        timestamp: "2026-11-28T00:00:01Z",
        message: { role: "user", content: "root" },
      }),
      JSON.stringify({
        type: "message",
        id: "dead",
        parentId: "r",
        timestamp: "2026-11-28T00:00:02Z",
        message: { role: "assistant", content: [] },
      }),
      JSON.stringify({
        type: "message",
        id: "live",
        parentId: "r",
        timestamp: "2026-11-28T00:00:03Z",
        message: { role: "assistant", content: [] },
      }),
    ].join("\n");

    const file = makeTempFile("branched.jsonl", branched);
    const loaded = loadPiSessionForImport(file);
    expect(loaded.branch.map((e: any) => e.id)).toEqual(["r", "live"]);
  });
});
