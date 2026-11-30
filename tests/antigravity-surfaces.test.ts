import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { CONFIG } from "../src/config.js";
import { extractAntigravityWindows } from "../src/core/antigravity-conversation.js";
import {
  discoverAntigravityConversations,
  openAntigravityHistorySource,
} from "../src/importer/antigravity-reader.js";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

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

function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function snapshotStats(files: string[]) {
  return files.map((file) => {
    const st = statSync(file);
    return { file, size: st.size, mtimeMs: st.mtimeMs, hash: sha256(file) };
  });
}

function createSummariesDb(
  appDir: string,
  summaries: Array<{
    conversation_id: string;
    title: string;
    preview?: string;
    last_modified_time: string | number;
    workspace_uris: string[];
  }>,
  fts: Array<{
    conversation_id: string;
    chunk_index: number;
    title?: string;
    user_body: string;
    agent_body: string;
  }>,
  leaveWal = false
) {
  mkdirSync(appDir, { recursive: true });
  const dbPath = join(appDir, "conversation_summaries.db");
  const db = new DatabaseSync(dbPath);
  if (leaveWal) {
    db.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;");
  }
  db.exec(`
    CREATE TABLE conversation_summaries (
      conversation_id TEXT PRIMARY KEY,
      title TEXT,
      preview TEXT,
      last_modified_time TEXT,
      workspace_uris TEXT
    );
    CREATE TABLE conversations_fts (
      conversation_id TEXT,
      chunk_index INTEGER,
      chunk_first_step INTEGER,
      chunk_last_step INTEGER,
      title TEXT,
      user_body TEXT,
      agent_body TEXT
    );
  `);
  const insSummary = db.prepare("INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?)");
  for (const s of summaries) {
    insSummary.run(
      s.conversation_id,
      s.title,
      s.preview ?? null,
      String(s.last_modified_time),
      JSON.stringify(s.workspace_uris)
    );
  }
  const insFts = db.prepare("INSERT INTO conversations_fts VALUES (?, ?, 0, 2, ?, ?, ?)");
  for (const row of fts) {
    insFts.run(
      row.conversation_id,
      row.chunk_index,
      row.title ?? null,
      row.user_body,
      row.agent_body
    );
  }
  if (!leaveWal) db.close();
  return db;
}

describe("Three-surface Antigravity support (Task 2.2)", () => {
  it("discovers and extracts Tier-1 CLI, Tier-2 App Markdown artefacts, and Tier-3 IDE WAL FTS without modifying source files", async () => {
    CONFIG.storagePath = join(tempDir("agy-store-"), "data");
    const root = tempDir("agy-3surfaces-");
    const cliProj = tempDir("proj-cli-");
    const appProj = tempDir("proj-app-");
    const ideProj = tempDir("proj-ide-");

    // Surface 1: antigravity-cli (Tier-1 JSONL + history.jsonl)
    const cliLogs = join(root, "antigravity-cli", "brain", "conv-cli", ".system_generated", "logs");
    mkdirSync(cliLogs, { recursive: true });
    const cliTranscript = join(cliLogs, "transcript_full.jsonl");
    writeFileSync(
      cliTranscript,
      [
        JSON.stringify({
          step_index: 0,
          type: "USER_INPUT",
          created_at: "2026-11-28T10:00:00Z",
          content:
            "<USER_REQUEST>\nFix bug referencing literal </USER_REQUEST> tag inside code\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nmeta\n</ADDITIONAL_METADATA>",
        }),
        JSON.stringify({
          step_index: 1,
          type: "PLANNER_RESPONSE",
          created_at: "2026-11-28T10:00:05Z",
          content: "Checked file and fixed.",
          tool_calls: [{ name: "view_file", args: { AbsolutePath: `${cliProj}/src/main.ts` } }],
        }),
      ].join("\n")
    );
    const cliHistory = join(root, "antigravity-cli", "history.jsonl");
    writeFileSync(cliHistory, JSON.stringify({ conversationId: "conv-cli", workspace: cliProj }));

    // Surface 2: antigravity App 2.0 (NO history.jsonl, Tier-2 Markdown artefacts + conversation_summaries.db)
    const appConvDir = join(root, "antigravity", "brain", "conv-app");
    mkdirSync(appConvDir, { recursive: true });
    const planMd = join(appConvDir, "implementation_plan.md");
    writeFileSync(planMd, "# Auth Plan\n\nUse JWT rotation.");
    writeFileSync(
      `${planMd}.metadata.json`,
      JSON.stringify({
        summary: "Plan JWT rotation",
        updatedAt: "2026-11-28T11:00:00Z",
        artifactType: "ARTIFACT_TYPE_IMPLEMENTATION_PLAN",
      })
    );
    writeFileSync(
      join(appConvDir, "implementation_plan.md.resolved.0"),
      "Backup copy should be ignored"
    );
    writeFileSync(join(appConvDir, ".hidden.md"), "Hidden should be ignored");
    // Symlink artefact inside brain dir must be skipped.
    symlinkSync(planMd, join(appConvDir, "linked.md"));
    const appSummaryConn = createSummariesDb(
      join(root, "antigravity"),
      [
        {
          conversation_id: "conv-app",
          title: "Auth Architecture",
          last_modified_time: "2026-11-28T11:05:00Z",
          workspace_uris: [pathToFileURL(appProj).href],
        },
      ],
      []
    );
    void appSummaryConn;

    // Surface 3: antigravity-ide (WAL uncheckpointed conversation_summaries.db + Tier-3 FTS chunks only)
    const ideAppDir = join(root, "antigravity-ide");
    const openIdeDb = createSummariesDb(
      ideAppDir,
      [
        {
          conversation_id: "conv-ide",
          title: "IDE Indexing Fix",
          last_modified_time: "2026-11-28T12:00:00Z",
          workspace_uris: [pathToFileURL(ideProj).href],
        },
      ],
      [
        {
          conversation_id: "conv-ide",
          chunk_index: 0,
          title: "IDE Indexing Fix",
          user_body: "Why is SQLite FTS slow?",
          agent_body: "Added trigram tokenizer.",
        },
      ],
      true
    );

    const trackedFiles = [
      cliTranscript,
      cliHistory,
      planMd,
      join(root, "antigravity", "conversation_summaries.db"),
      join(ideAppDir, "conversation_summaries.db"),
    ];
    const ideWal = join(ideAppDir, "conversation_summaries.db-wal");
    if (existsSync(ideWal)) trackedFiles.push(ideWal);
    const before = snapshotStats(trackedFiles);

    try {
      const discovery = await discoverAntigravityConversations({ root });
      expect(discovery.sessions.map((s) => [s.sessionId, s.cwd])).toEqual([
        ["conv-cli", cliProj],
        ["conv-app", appProj],
        ["conv-ide", ideProj],
      ]);

      const source = await openAntigravityHistorySource({ root });
      expect(source.sessionsLoaded).toBe(3);

      const loaded: Record<string, any> = {};
      for await (const session of source.open()) {
        loaded[session.sessionId] = session;
      }

      // Tier-1 CLI: outermost <USER_REQUEST> and readToolPath populated for view_file
      expect(loaded["conv-cli"].units).toHaveLength(1);
      expect(loaded["conv-cli"].units[0].userPrompt).toBe(
        "Fix bug referencing literal </USER_REQUEST> tag inside code"
      );
      expect(loaded["conv-cli"].units[0].toolCalls[0].path).toBe(`${cliProj}/src/main.ts`);

      // Tier-2 App: artefact keyed <id>:artifact:<filename>, skips .resolved.0 and symlinks
      expect(loaded["conv-app"].units).toHaveLength(1);
      expect(loaded["conv-app"].units[0].userEntryId).toBe(
        "conv-app:artifact:implementation_plan.md"
      );
      expect(loaded["conv-app"].units[0].userPrompt).toContain("Plan JWT rotation");
      expect(loaded["conv-app"].units[0].textResponses[0]).toContain("Use JWT rotation.");

      // Tier-3 IDE: FTS chunk keyed <id>:fts:<chunk_index> read from uncheckpointed WAL
      expect(loaded["conv-ide"].units).toHaveLength(1);
      expect(loaded["conv-ide"].units[0].userEntryId).toBe("conv-ide:fts:0");
      expect(loaded["conv-ide"].units[0].userPrompt).toBe("Why is SQLite FTS slow?");
      expect(loaded["conv-ide"].units[0].textResponses).toEqual(["Added trigram tokenizer."]);

      // Zero writes to any source file across all 3 surfaces.
      expect(snapshotStats(trackedFiles)).toEqual(before);
    } finally {
      openIdeDb.close();
    }
  });

  it("deduplicates cross-surface conversations by conversationId preferring richest tier and preserves cwd", async () => {
    CONFIG.storagePath = join(tempDir("agy-dedup-store-"), "data");
    const root = tempDir("agy-dedup-root-");
    const sharedProj = tempDir("proj-shared-");

    // Surface antigravity has Tier-2 artefact + workspace URI in summaries DB
    const appDir = join(root, "antigravity");
    const appBrain = join(appDir, "brain", "shared-conv");
    mkdirSync(appBrain, { recursive: true });
    writeFileSync(join(appBrain, "notes.md"), "# Notes\nApp artefact only");
    createSummariesDb(
      appDir,
      [
        {
          conversation_id: "shared-conv",
          title: "Shared session",
          last_modified_time: "2026-11-28T09:00:00Z",
          workspace_uris: [pathToFileURL(sharedProj).href],
        },
      ],
      []
    );

    // Surface antigravity-cli has Tier-1 full transcript WITHOUT history.jsonl
    const cliLogs = join(
      root,
      "antigravity-cli",
      "brain",
      "shared-conv",
      ".system_generated",
      "logs"
    );
    mkdirSync(cliLogs, { recursive: true });
    writeFileSync(
      join(cliLogs, "transcript_full.jsonl"),
      [
        JSON.stringify({
          step_index: 0,
          type: "USER_INPUT",
          created_at: "2026-11-28T09:00:00Z",
          content: "<USER_REQUEST>CLI turn</USER_REQUEST>",
        }),
        JSON.stringify({
          step_index: 1,
          type: "PLANNER_RESPONSE",
          created_at: "2026-11-28T09:00:05Z",
          content: "CLI reply",
        }),
      ].join("\n")
    );

    // Symlinked brain folder must be skipped safely.
    const symlinkTarget = tempDir("outside-sym-");
    symlinkSync(symlinkTarget, join(root, "antigravity-cli", "brain", "symlinked-conv"));

    const discovery = await discoverAntigravityConversations({ root });
    expect(discovery.sessions).toHaveLength(1);
    expect(discovery.sessions[0]!.sessionId).toBe("shared-conv");
    expect(discovery.sessions[0]!.file).toContain("antigravity-cli");
    // Merged workspace from antigravity surface summaries DB
    expect(discovery.sessions[0]!.cwd).toBe(sharedProj);

    const source = await openAntigravityHistorySource({ root });
    const loaded: any[] = [];
    for await (const session of source.open()) loaded.push(session);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].units[0].userEntryId).toBe("shared-conv:0");
  });

  it("extracts outermost <USER_REQUEST> when nested closing tags appear in body", () => {
    const windows = extractAntigravityWindows(
      [
        {
          step_index: 0,
          type: "USER_INPUT",
          created_at: "2026-11-28T09:00:00Z",
          content:
            "<USER_REQUEST>\nLine 1\n</USER_REQUEST>\nLine 2\n</USER_REQUEST>\n<ADDITIONAL_METADATA>ignored</ADDITIONAL_METADATA>",
        },
        {
          step_index: 1,
          type: "PLANNER_RESPONSE",
          content: "Done",
        },
      ],
      "nested-1"
    );
    expect(windows[0]!.userPrompt).toBe("Line 1\n</USER_REQUEST>\nLine 2");
  });
});
