import { afterEach, describe, expect, it } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG } from "../src/config.js";
import {
  discoverAntigravityConversations,
  openAntigravityHistorySource,
  readAntigravityHistoryWorkspaces,
} from "../src/importer/antigravity-reader.js";
import { recordAntigravityWorkspace } from "../src/services/storage/antigravity-workspaces.js";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

const FIXTURES = join(import.meta.dir, "fixtures", "antigravity");
const previousStorage = CONFIG.storagePath;
const tempDirs: string[] = [];

afterEach(async () => {
  CONFIG.storagePath = previousStorage;
  for (const dir of tempDirs.splice(0)) await cleanupTursoTestDirectory(dir);
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** A Gemini folder in a temp dir, with a store of its own. */
function geminiRoot(): string {
  CONFIG.storagePath = join(tempDir("antigravity-store-"), "data");
  return tempDir("antigravity-root-");
}

function addConversation(
  root: string,
  app: string,
  id: string,
  files: Array<"transcript_full.jsonl" | "transcript.jsonl"> = ["transcript_full.jsonl"]
): string {
  const logs = join(root, app, "brain", id, ".system_generated", "logs");
  mkdirSync(logs, { recursive: true });
  for (const name of files) copyFileSync(join(FIXTURES, name), join(logs, name));
  return logs;
}

function addHistory(root: string, app: string, lines: unknown[]): void {
  writeFileSync(
    join(root, app, "history.jsonl"),
    lines.map((line) => (typeof line === "string" ? line : JSON.stringify(line))).join("\n")
  );
}

describe("Antigravity conversation discovery", () => {
  it("lists conversations from all three app data folders, oldest first", async () => {
    const root = geminiRoot();
    addConversation(root, "antigravity", "app-1");
    addConversation(root, "antigravity-cli", "cli-1");
    addConversation(root, "antigravity-ide", "ide-1", ["transcript.jsonl"]);
    // Not an app data folder: never read. A name that only starts with "antigravity" is not one either.
    addConversation(root, "other-tool", "other-1");
    addConversation(root, "antigravity-other", "other-2");
    addConversation(root, "antigravity-evil", "other-3");
    const found = await discoverAntigravityConversations({ root });
    expect(found.sessions.map((session) => session.key).sort()).toEqual([
      "antigravity-cli/brain/cli-1",
      "antigravity-ide/brain/ide-1",
      "antigravity/brain/app-1",
    ]);
    const ide = found.sessions.find((session) => session.sessionId === "ide-1")!;
    expect(ide.file.endsWith("transcript.jsonl")).toBe(true);
    expect(ide.timestamp).toBe(Date.parse("2026-11-28T23:59:45Z"));
    expect(found.noTranscript).toBe(0);
  });

  it("prefers the full transcript when both files exist", async () => {
    const root = geminiRoot();
    addConversation(root, "antigravity-cli", "c1", ["transcript.jsonl", "transcript_full.jsonl"]);
    const [session] = (await discoverAntigravityConversations({ root })).sessions;
    expect(session!.file.endsWith("transcript_full.jsonl")).toBe(true);
  });

  it("skips and counts a brain folder with no transcript", async () => {
    const root = geminiRoot();
    addConversation(root, "antigravity-cli", "c1");
    mkdirSync(join(root, "antigravity-cli", "brain", "empty", ".system_generated", "logs"), {
      recursive: true,
    });
    mkdirSync(join(root, "antigravity-cli", "brain", "bare"), { recursive: true });
    const found = await discoverAntigravityConversations({ root });
    expect(found.sessions.map((session) => session.sessionId)).toEqual(["c1"]);
    expect(found.noTranscript).toBe(2);
    expect(found.unrecognized.map((item) => item.reason)).toEqual([
      "no transcript",
      "no transcript",
    ]);
  });

  it("reads an empty or missing root as no conversations", async () => {
    const found = await discoverAntigravityConversations({ root: join(geminiRoot(), "absent") });
    expect(found).toEqual({ sessions: [], unrecognized: [], noTranscript: 0 });
  });
});

describe("Antigravity project folder lookup", () => {
  it("reads a conversation's workspace from history.jsonl, last line wins, bad lines ignored", () => {
    const root = geminiRoot();
    mkdirSync(join(root, "antigravity-cli"), { recursive: true });
    addHistory(root, "antigravity-cli", [
      { display: "a", timestamp: 1, workspace: "/work/old", conversationId: "c1" },
      { display: "b", timestamp: 2, workspace: "/work/none" },
      "{ broken",
      { display: "c", timestamp: 3, workspace: "/work/app", conversationId: "c1" },
    ]);
    expect(readAntigravityHistoryWorkspaces(join(root, "antigravity-cli"))).toEqual(
      new Map([["c1", "/work/app"]])
    );
  });

  it("uses the hook record first, then history.jsonl, then no folder", async () => {
    const root = geminiRoot();
    addConversation(root, "antigravity-cli", "hooked");
    addConversation(root, "antigravity-cli", "historied");
    addConversation(root, "antigravity-cli", "unknown");
    addHistory(root, "antigravity-cli", [
      { workspace: "/work/from-history", conversationId: "hooked" },
      { workspace: "/work/app", conversationId: "historied" },
    ]);
    await recordAntigravityWorkspace("hooked", "/work/from-hook");
    const found = await discoverAntigravityConversations({ root });
    const cwd = Object.fromEntries(found.sessions.map((s) => [s.sessionId, s.cwd]));
    expect(cwd).toEqual({
      hooked: "/work/from-hook",
      historied: "/work/app",
      unknown: null,
    });
  });

  it("imports a conversation with a known folder and lists one without a folder as unresolved", async () => {
    const root = geminiRoot();
    const project = tempDir("antigravity-project-");
    addConversation(root, "antigravity-cli", "known");
    addConversation(root, "antigravity-cli", "unknown");
    addHistory(root, "antigravity-cli", [{ workspace: project, conversationId: "known" }]);
    const source = await openAntigravityHistorySource({ root });
    expect(source.sessionsDiscovered).toBe(2);
    expect(source.unresolvableSessions).toEqual([
      {
        file: join(
          root,
          "antigravity-cli",
          "brain",
          "unknown",
          ".system_generated",
          "logs",
          "transcript_full.jsonl"
        ),
        cwd: null,
      },
    ]);
    const sessions = [];
    for await (const session of source.open()) sessions.push(session);
    expect(sessions.map((session) => [session.sessionId, session.directory])).toEqual([
      ["known", project],
    ]);
    expect(sessions[0]!.units.map((unit) => unit.userEntryId)).toEqual(["known:0", "known:8"]);
    expect(source.unreadableLines).toBe(1);
    expect(source.unknownTypes).toBe(1);
    expect(source.noTranscript).toBe(0);
  });

  it("uses a directory map for a recorded folder that is gone", async () => {
    const root = geminiRoot();
    const project = tempDir("antigravity-mapped-");
    addConversation(root, "antigravity-cli", "moved");
    addHistory(root, "antigravity-cli", [{ workspace: "/gone/app", conversationId: "moved" }]);
    const source = await openAntigravityHistorySource({
      root,
      pathMaps: [{ from: "/gone/app", to: project }],
    });
    const sessions = [];
    for await (const session of source.open()) sessions.push(session);
    expect(sessions.map((session) => session.directory)).toEqual([project]);
  });
});
