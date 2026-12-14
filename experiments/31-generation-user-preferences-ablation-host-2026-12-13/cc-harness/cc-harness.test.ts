import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const HARNESS_DIR = import.meta.dir;
const MCP_SERVER_PATH = join(HARNESS_DIR, "container-bash-mcp.ts");
const distUrl = (rel: string) => new URL(`../../../dist/${rel}`, import.meta.url).href;
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeFakeDocker(logDir: string): string {
  const scriptPath = join(logDir, "fake-docker.sh");
  const script = `#!/usr/bin/env bash
set -u
printf '%s\n' "$*" >> ${JSON.stringify(join(logDir, "docker-invocations.log"))}
sub="$1"; shift || true
[[ "$sub" == "exec" ]] || exit 1
workdir=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    -w) workdir="$2"; shift 2 ;;
    -e) echo "unexpected -e flag" >&2; exit 99 ;;
    *) break ;;
  esac
done
container="$1"; shift || true
[[ "$container" == "test-container" ]] || { echo "wrong container: $container" >&2; exit 98; }
if [[ "$1" == "setsid" ]]; then
  shift 4
  export FAKE_WORKDIR="$workdir"
  python3 -c 'import subprocess, sys; p = subprocess.Popen(["bash", "-lc", sys.argv[1]], start_new_session=True); sys.exit(p.wait())' "$1"
  exit $?
fi
if [[ "$1" == "bash" && "$2" == "-c" ]]; then
  printf '%s\n' "$3" >> ${JSON.stringify(join(logDir, "cleanup-calls.log"))}
  bash -c "$3"
  exit $?
fi
if [[ "$1" == "rm" ]]; then rm -f "$3"; exit 0; fi
exit 1
`;
  writeFileSync(scriptPath, script);
  chmodSync(scriptPath, 0o755);
  return scriptPath;
}

interface JsonRpcResponse {
  jsonrpc: string;
  id?: number | string | null;
  result?: any;
  error?: { code: number; message: string };
}

function spawnMcpClient(env: Record<string, string>) {
  const proc = spawn("bun", ["run", MCP_SERVER_PATH], {
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let buf = "";
  let stderr = "";
  const lines: JsonRpcResponse[] = [];
  const waiters: Array<() => void> = [];
  proc.stdout.on("data", (chunk: Buffer) => {
    buf += chunk.toString("utf8");
    while (true) {
      const idx = buf.indexOf("\n");
      if (idx === -1) break;
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      lines.push(JSON.parse(line) as JsonRpcResponse);
      while (waiters.length > 0) waiters.shift()!();
    }
  });
  proc.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  const nextResponse = async (timeoutMs = 5000): Promise<JsonRpcResponse> => {
    const deadline = Date.now() + timeoutMs;
    while (lines.length === 0) {
      if (Date.now() > deadline) throw new Error(`Timed out waiting for MCP response. stderr=${stderr}`);
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 50);
        waiters.push(() => {
          clearTimeout(t);
          resolve();
        });
      });
    }
    return lines.shift()!;
  };
  const sendLine = (msg: Record<string, unknown>) => proc.stdin.write(`${JSON.stringify(msg)}\n`);
  const close = async () => {
    proc.stdin.end();
    await new Promise<void>((resolve) => proc.on("close", () => resolve()));
  };
  return { sendLine, nextResponse, close };
}

function makeGitRepo(dir: string): void {
  execFileSync("git", ["init"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "study@example.invalid"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.name", "Study Tester"], { cwd: dir, stdio: "ignore" });
  writeFileSync(join(dir, "README.md"), "init\n");
  execFileSync("git", ["add", "README.md"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["-c", "commit.gpgsign=false", "commit", "-m", "init"], { cwd: dir, stdio: "ignore" });
}

function writeTranscript(path: string, lines: Array<Record<string, unknown>>): void {
  writeFileSync(path, lines.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
}

function appendTranscript(path: string, lines: Array<Record<string, unknown>>): void {
  appendFileSync(path, lines.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
}

afterAll(async () => {
  try {
    const { memoryClient } = await import(distUrl("services/client.js"));
    await memoryClient.close();
  } catch {
    // Ignore if never initialised.
  }
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe("container-bash-mcp", () => {
  it("completes stdio handshake, executes Bash, caps output, sets isError, and kills timed-out groups", async () => {
    const tmp = makeTempDir("cc-mcp-test-");
    const fakeDocker = makeFakeDocker(tmp);
    const bashLog = join(tmp, "bash-commands.jsonl");
    const workCwd = join(tmp, "repo");
    mkdirSync(workCwd, { recursive: true });

    const client = spawnMcpClient({
      DOCKER_BIN: fakeDocker,
      STUDY_CONTAINER: "test-container",
      STUDY_WORK_CWD: workCwd,
      STUDY_ACTIVATE: "true",
      STUDY_BASH_LOG: bashLog,
    });

    try {
      client.sendLine({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1" } },
      });
      const initReply = await client.nextResponse();
      expect(initReply.id).toBe(1);
      expect(initReply.result.serverInfo).toEqual({ name: "container", version: "1.0.0" });
      expect(initReply.result.capabilities).toEqual({ tools: {} });

      // Notifications must emit no response.
      client.sendLine({ jsonrpc: "2.0", method: "notifications/initialized" });
      client.sendLine({ jsonrpc: "2.0", id: 2, method: "ping" });
      expect((await client.nextResponse()).id).toBe(2);

      client.sendLine({ jsonrpc: "2.0", id: 3, method: "tools/list" });
      const listReply = await client.nextResponse();
      expect(listReply.id).toBe(3);
      expect(listReply.result.tools).toHaveLength(1);
      expect(listReply.result.tools[0].name).toBe("Bash");

      // Successful command + >64 KiB output cap check.
      client.sendLine({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "Bash", arguments: { command: "python3 -c 'print(\"x\" * 80000)'" } },
      });
      const okReply = await client.nextResponse();
      expect(okReply.id).toBe(4);
      expect(okReply.result.isError).toBe(false);
      expect(Buffer.byteLength(okReply.result.content[0].text, "utf8")).toBeLessThanOrEqual(64 * 1024);
      expect(okReply.result.content[0].text).toContain("output truncated");

      // Non-zero exit sets isError: true.
      client.sendLine({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "Bash", arguments: { command: "echo fail-msg >&2; exit 7" } },
      });
      const failReply = await client.nextResponse();
      expect(failReply.id).toBe(5);
      expect(failReply.result.isError).toBe(true);
      expect(failReply.result.content[0].text).toContain("fail-msg");

      // Timeout triggers kill -KILL -- -$(cat pidFile) cleanup.
      client.sendLine({
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "Bash", arguments: { command: "sleep 10", timeout: 0.2 } },
      });
      const timeoutReply = await client.nextResponse(5000);
      expect(timeoutReply.id).toBe(6);
      expect(timeoutReply.result.isError).toBe(true);
      expect(timeoutReply.result.content[0].text.toLowerCase()).toContain("timed out");
    } finally {
      await client.close();
    }

    const logLines = readFileSync(bashLog, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(logLines).toHaveLength(3);
    expect(logLines[0]).toMatchObject({ exitCode: 0, timedOut: false });
    expect(logLines[1]).toMatchObject({ command: "echo fail-msg >&2; exit 7", exitCode: 7, timedOut: false });
    expect(logLines[2]).toMatchObject({ command: "sleep 10", timedOut: true, cleanupOk: true });

    const cleanupLog = readFileSync(join(tmp, "cleanup-calls.log"), "utf8");
    expect(cleanupLog).toContain("kill -KILL -- -$(cat /tmp/cc-exec-");
    expect(cleanupLog).toContain("rm -f /tmp/cc-exec-");
  });

  it("also parses Content-Length framed messages and replies with Content-Length framing", async () => {
    const proc = spawn("bun", ["run", MCP_SERVER_PATH], {
      env: { ...process.env, STUDY_CONTAINER: "test-container" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const req = JSON.stringify({ jsonrpc: "2.0", id: 10, method: "ping" });
    proc.stdin.write(`Content-Length: ${Buffer.byteLength(req, "utf8")}\r\n\r\n${req}`);
    proc.stdin.end();
    const out = await new Promise<string>((resolve) => {
      let acc = "";
      proc.stdout.on("data", (chunk: Buffer) => {
        acc += chunk.toString("utf8");
      });
      proc.on("close", () => resolve(acc));
    });
    expect(out.startsWith("Content-Length: ")).toBe(true);
    expect(JSON.parse(out.split("\r\n\r\n")[1] ?? "")).toEqual({ jsonrpc: "2.0", id: 10, result: {} });
  });
});

describe("cc-memory-helper", () => {
  const testHome = homedir();
  const projectsRoot = join(testHome, ".claude", "projects");
  let helper: typeof import("./cc-memory-helper.js");
  let personaCore: typeof import("../../29-generation-user-persona-2026-12-08/pi-ext/persona-core.js");
  let ClaudeHookRequestError: typeof import("../../../dist/services/hooks/claude-hook-api.js").ClaudeHookRequestError;
  let memoryClient: typeof import("../../../dist/services/client.js").memoryClient;
  let getTags: typeof import("../../../dist/services/tags.js").getTags;

  beforeAll(async () => {
    mkdirSync(join(testHome, ".config", "omms"), { recursive: true });
    writeFileSync(
      join(testHome, ".config", "omms", "omms.jsonc"),
      JSON.stringify({
        storagePath: join(testHome, "store"),
        embeddingDimensions: 4,
        userEmailOverride: "dev@example.com",
        autoCaptureMaxRetries: 1,
        userProfileAnalysisInterval: 0,
        injectProfile: false,
        similarityThreshold: 0,
        autoCaptureEnabled: true,
        autoBackfill: false,
        memoryModel: "gpt-4o-mini",
        memoryApiUrl: "https://api.openai.com/v1",
        memoryApiKey: "sk-test-key",
      }),
    );

    const embeddingStub = {
      embedWithTimeout: async () => new Float32Array([0.25, 0.5, 0.75, 1]),
      embed: async () => new Float32Array([0.25, 0.5, 0.75, 1]),
      warmup: async () => {},
      isWarmedUp: true,
    };
    mock.module(distUrl("services/embedding.js"), () => ({
      embeddingService: embeddingStub,
      EmbeddingService: class {
        static getInstance() {
          return embeddingStub;
        }
      },
      applyEmbeddingTaskPrefix: (_model: string, text: string) => text,
      loadLocalTransformersBackend: async () => null,
    }));
    mock.module(distUrl("services/turso/ready.js"), () => ({
      ensureTursoReady: async () => {},
      resetTursoReady: () => {},
    }));

    helper = await import("./cc-memory-helper.js");
    personaCore = await import("../../29-generation-user-persona-2026-12-08/pi-ext/persona-core.js");
    ({ ClaudeHookRequestError } = await import(distUrl("services/hooks/claude-hook-api.js")));
    ({ memoryClient } = await import(distUrl("services/client.js")));
    ({ getTags } = await import(distUrl("services/tags.js")));
  });

  it("extracts main-chain user prompt texts and strips retrieval sections", () => {
    const raw = [
      { type: "user", uuid: "1", isMeta: true, message: { role: "user", content: "meta context" } },
      { type: "user", uuid: "2", isSidechain: true, message: { role: "user", content: "sidechain" } },
      { type: "user", uuid: "3", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] } },
      { type: "user", uuid: "4", message: { role: "user", content: "<local-command-stdout>noise</local-command-stdout>" } },
      { type: "user", uuid: "5", message: { role: "user", content: "<omms-retrieval>\nmem\n</omms-retrieval>\nReal prompt" } },
    ]
      .map((entry) => JSON.stringify(entry))
      .join("\n");
    expect(helper.extractUserPromptTexts(raw)).toEqual(["Real prompt"]);
  });

  it("uses explicit confirmAfter: 2 (not DEFAULT_LEARNING_OPTIONS.confirmAfter === 3) and confirms after 2 disjoint sessions", async () => {
    expect(helper.EXPLICIT_CC_LEARNING_OPTIONS).toEqual({ confirmAfter: 2, requireDisjointFiles: true });
    expect(personaCore.DEFAULT_LEARNING_OPTIONS.confirmAfter).toBe(3);

    const studyDir = makeTempDir("cc-study-persona-");
    const repoA = makeTempDir("cc-repo-a-");
    const repoB = makeTempDir("cc-repo-b-");
    makeGitRepo(repoA);
    makeGitRepo(repoB);
    writeFileSync(join(repoA, "alpha.py"), "x = 1\n");
    writeFileSync(join(repoB, "beta.py"), "y = 2\n");

    const projFolder = join(projectsRoot, "-persona-test");
    mkdirSync(projFolder, { recursive: true });
    const t1 = join(projFolder, "ses-p1.jsonl");
    const t2 = join(projFolder, "ses-p2.jsonl");
    writeTranscript(t1, [
      { type: "user", uuid: "u-1", isSidechain: false, timestamp: "2026-12-13T10:00:00Z", cwd: repoA, sessionId: "ses-p1", message: { role: "user", content: "Always end with a Risks: line." } },
      { type: "assistant", uuid: "a-1", isSidechain: false, timestamp: "2026-12-13T10:00:01Z", cwd: repoA, sessionId: "ses-p1", message: { role: "assistant", content: [{ type: "text", text: "Done." }] } },
    ]);
    writeTranscript(t2, [
      { type: "user", uuid: "u-2", isSidechain: false, timestamp: "2026-12-13T10:05:00Z", cwd: repoB, sessionId: "ses-p2", message: { role: "user", content: "Include a Risks: line at the end." } },
      { type: "assistant", uuid: "a-2", isSidechain: false, timestamp: "2026-12-13T10:05:01Z", cwd: repoB, sessionId: "ses-p2", message: { role: "assistant", content: [{ type: "text", text: "Done." }] } },
    ]);

    const dummyProvider = {
      async summarize() {
        return { summary: "Fixed issue in repo", type: "feature" as const, tags: [] };
      },
    };

    const res1 = await helper.runCapture(
      { sessionId: "ses-p1", cwd: repoA, studyDir, transcriptPath: t1 },
      {
        hookDeps: { captureProvider: () => dummyProvider },
        completePersona: async () => ({
          text: JSON.stringify({ items: [{ new: "End every final message with a Risks: line." }] }),
          usage: { input: 10, output: 5 },
        }),
      },
    );
    expect(res1.personaCalled).toBe(true);
    expect(res1.personaOk).toBe(true);
    expect(res1.changes?.added).toBe(1);
    expect(res1.changes?.confirmed).toBe(0);
    expect(personaCore.parsePersona(readFileSync(join(studyDir, "user-preferences.md"), "utf8")).items[0]?.state).toBe("candidate");

    const res2 = await helper.runCapture(
      { sessionId: "ses-p2", cwd: repoB, studyDir, transcriptPath: t2 },
      {
        hookDeps: { captureProvider: () => dummyProvider },
        completePersona: async () => ({
          text: JSON.stringify({ items: [{ supports: "p1" }] }),
          usage: { input: 12, output: 4 },
        }),
      },
    );
    expect(res2.personaCalled).toBe(true);
    expect(res2.personaOk).toBe(true);
    expect(res2.changes?.confirmed).toBe(1);

    const confirmed = personaCore.parsePersona(readFileSync(join(studyDir, "user-preferences.md"), "utf8"));
    expect(confirmed.items).toHaveLength(1);
    expect(confirmed.items[0]?.state).toBe("confirmed");
    expect(confirmed.items[0]?.support).toBe(2);
    expect(existsSync(join(studyDir, "persona-evidence.jsonl"))).toBe(true);
    expect(existsSync(join(studyDir, "persona-state.json"))).toBe(true);
    expect(existsSync(join(studyDir, "persona-usage.jsonl"))).toBe(true);
  });

  it("captures both turns across 2-turn cursor advancement, recalls memories with confirmed preferences, and rejects invalid transcript_path", async () => {
    const studyDir = makeTempDir("cc-study-int-");
    const repo = makeTempDir("cc-repo-int-");
    makeGitRepo(repo);

    const projDir = join(projectsRoot, "-repo");
    mkdirSync(projDir, { recursive: true });
    const sessionId = "11111111-2222-3333-4444-555555555555";
    const transcript = join(projDir, `${sessionId}.jsonl`);

    writeTranscript(transcript, [
      { type: "user", uuid: "turn-1-u", isSidechain: false, timestamp: "2026-12-13T11:00:00Z", cwd: repo, sessionId, message: { role: "user", content: "<omms-retrieval>old</omms-retrieval>\nFix Turn 1 bug in parser.py" } },
      { type: "assistant", uuid: "turn-1-a", isSidechain: false, timestamp: "2026-12-13T11:00:02Z", cwd: repo, sessionId, message: { role: "assistant", content: [{ type: "text", text: "Fixed parser.py in Turn 1." }] } },
    ]);
    expect(helper.findTranscriptPath(sessionId)).toBe(transcript);

    const capturedPrompts: string[] = [];
    const provider = {
      async summarize(req: { userPrompt: string }) {
        capturedPrompts.push(req.userPrompt);
        return { summary: `Captured memory for: ${req.userPrompt}`, type: "feature" as const, tags: [] };
      },
    };

    const r1 = await helper.runCapture({ sessionId, cwd: repo, studyDir, skipPersona: true }, { hookDeps: { captureProvider: () => provider } });
    expect(r1.ok).toBe(true);
    expect(r1.transcriptPath).toBe(transcript);

    appendTranscript(transcript, [
      { type: "user", uuid: "turn-2-u", isSidechain: false, timestamp: "2026-12-13T11:01:00Z", cwd: repo, sessionId, message: { role: "user", content: "Also verify Turn 2 edge case in lexer.py" } },
      { type: "assistant", uuid: "turn-2-a", isSidechain: false, timestamp: "2026-12-13T11:01:02Z", cwd: repo, sessionId, message: { role: "assistant", content: [{ type: "text", text: "Verified lexer.py in Turn 2." }] } },
    ]);

    const r2 = await helper.runCapture({ sessionId, cwd: repo, studyDir, skipPersona: true }, { hookDeps: { captureProvider: () => provider } });
    expect(r2.ok).toBe(true);
    expect(capturedPrompts).toEqual(["Fix Turn 1 bug in parser.py", "Also verify Turn 2 edge case in lexer.py"]);

    const listed = await memoryClient.listMemories(getTags(repo).project.tag, 20);
    expect(listed.memories.length).toBe(2);
    const summaries = listed.memories.map((m) => m.summary).join("\n");
    expect(summaries).toContain("Fix Turn 1 bug in parser.py");
    expect(summaries).toContain("Also verify Turn 2 edge case in lexer.py");

    writeFileSync(
      join(studyDir, "user-preferences.md"),
      personaCore.renderPersona({
        items: [{ id: "p1", text: "Use type hints in all public Python functions.", state: "confirmed", support: 2 }],
      }),
    );

    const retrieval = await helper.runRetrieve({
      sessionId: "22222222-3333-4444-5555-666666666666",
      cwd: repo,
      prompt: "How did we fix parser.py and lexer.py?",
      studyDir,
    });
    expect(retrieval.ommsChars).toBeGreaterThan(0);
    expect(retrieval.userProfileChars).toBeGreaterThan(0);
    expect(retrieval.personaIds).toEqual(["p1"]);
    expect(retrieval.systemPromptAppend).toContain("<omms-retrieval>");
    expect(retrieval.systemPromptAppend).toContain("<user-preferences>");
    expect(retrieval.systemPromptAppend).toContain("Use type hints in all public Python functions.");
    expect(retrieval.systemPromptAppend).toContain("Fix Turn 1 bug in parser.py");

    const opening = await helper.runRetrieve({
      sessionId: "33333333-4444-4555-8666-777777777777",
      cwd: repo,
      prompt: "Unrelated fresh task in the same repo",
      studyDir,
    });
    expect(opening.ommsChars).toBeGreaterThan(0);
    expect(opening.systemPromptAppend).toContain("<omms-retrieval>");

    const injections = readFileSync(join(studyDir, "injections.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(injections.at(-2)).toMatchObject({
      sessionId: "22222222-3333-4444-5555-666666666666",
      ommsChars: retrieval.ommsChars,
      userProfileChars: retrieval.userProfileChars,
      personaIds: ["p1"],
    });

    const outsideTranscript = join(makeTempDir("outside-"), `${sessionId}.jsonl`);
    writeFileSync(outsideTranscript, "");
    await expect(
      helper.runCapture({ sessionId, cwd: repo, studyDir, transcriptPath: outsideTranscript, skipPersona: true }),
    ).rejects.toThrow(ClaudeHookRequestError);
  });
});
