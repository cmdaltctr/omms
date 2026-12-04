import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";
import {
  MCP_TOOL_DEFINITIONS,
  buildMemoryCliInvocation,
  buildSkillsCliInvocation,
  formatToolOutcome,
  type McpToolName,
} from "./mcp-tools.js";

const DEFAULT_PROTOCOL_VERSION = "2025-03-26";
const DEFAULT_ROOTS_WAIT_MS = 500;
const REASON_LIMIT = 500;

export interface AntigravityMcpOptions {
  stdin?: NodeJS.ReadableStream;
  writeStdout?: (text: string) => void;
  cwd?: () => string;
  env?: NodeJS.ProcessEnv;
  cliScript?: string;
  runCliProcess?: (spec: {
    command: string;
    args: string[];
    cwd: string;
    env: NodeJS.ProcessEnv;
    stdin?: string;
    timeoutMs: number;
  }) => Promise<{ exitCode: number | null; stdout: string; stderr: string }>;
  rootsWaitMs?: number;
  packageVersion?: string;
}

type JsonRpcId = string | number | null;
type CliRunResult = { exitCode: number | null; stdout: string; stderr: string };
const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  Boolean(v && typeof v === "object" && !Array.isArray(v));

function readDefaultPackageVersion(): string {
  try {
    const raw = readFileSync(new URL("../../../package.json", import.meta.url), "utf8");
    const version = (JSON.parse(raw) as { version?: unknown }).version;
    return typeof version === "string" && version ? version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function defaultCliScript(): string {
  const sibling = fileURLToPath(new URL("../../cli/index.js", import.meta.url));
  return existsSync(sibling)
    ? sibling
    : fileURLToPath(new URL("../../../dist/cli/index.js", import.meta.url));
}

function defaultRunCliProcess(
  spec: Parameters<NonNullable<AntigravityMcpOptions["runCliProcess"]>>[0]
): Promise<CliRunResult> {
  return new Promise((resolve) => {
    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      env: spec.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const stdoutDecoder = new StringDecoder("utf8");
    const stderrDecoder = new StringDecoder("utf8");
    const flushStreams = (): void => {
      stdout += stdoutDecoder.end();
      stderr += stderrDecoder.end();
    };
    const finish = (result: CliRunResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      flushStreams();
      resolve({ ...result, stdout, stderr });
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      flushStreams();
      finish({ exitCode: null, stdout, stderr: `timed out after ${spec.timeoutMs}ms` });
    }, spec.timeoutMs);

    child.stdout.on(
      "data",
      (c: Buffer | string) => (stdout += typeof c === "string" ? c : stdoutDecoder.write(c))
    );
    child.stderr.on(
      "data",
      (c: Buffer | string) => (stderr += typeof c === "string" ? c : stderrDecoder.write(c))
    );
    child.on("error", (err: Error) => finish({ exitCode: null, stdout, stderr: err.message }));
    child.on("close", (exitCode) => finish({ exitCode, stdout, stderr }));
    child.stdin.on("error", () => {});
    if (spec.stdin !== undefined) child.stdin.write(spec.stdin);
    child.stdin.end();
  });
}

function parseFirstFileRoot(result: unknown): string | undefined {
  if (!isPlainObject(result) || !Array.isArray(result.roots)) return undefined;
  for (const entry of result.roots) {
    if (!isPlainObject(entry) || typeof entry.uri !== "string" || !entry.uri.startsWith("file://"))
      continue;
    try {
      return fileURLToPath(entry.uri);
    } catch {
      /* Ignore malformed file URI and check next entry. */
    }
  }
  return undefined;
}

/** Run the OMMS Antigravity MCP JSON-RPC 2.0 stdio server until stdin closes. */
export async function runAntigravityMcpCommand(io: AntigravityMcpOptions = {}): Promise<number> {
  const stdin: NodeJS.ReadableStream = io.stdin ?? process.stdin;
  const writeStdout = io.writeStdout ?? ((text: string) => process.stdout.write(text));
  const cwdFn = io.cwd ?? (() => process.cwd());
  const baseEnv = io.env ?? process.env;
  const cliScript = io.cliScript ?? defaultCliScript();
  const runCliProcess = io.runCliProcess ?? defaultRunCliProcess;
  const rootsWaitMs = io.rootsWaitMs ?? DEFAULT_ROOTS_WAIT_MS;
  const version = io.packageVersion ?? readDefaultPackageVersion();

  let nextId = 1;
  let clientSupportsRoots = false;
  let cachedRoot: string | undefined;
  let inFlightRoots: Promise<void> | null = null;
  let latestRootsRequestId: number | undefined;
  const pendingRoots = new Map<JsonRpcId, () => void>();
  const activeTasks = new Set<Promise<void>>();

  const send = (payload: Record<string, unknown>): void =>
    writeStdout(`${JSON.stringify(payload)}\n`);
  const sendResult = (id: JsonRpcId, result: unknown): void => send({ jsonrpc: "2.0", id, result });
  const sendError = (id: JsonRpcId, code: number, message: string): void =>
    send({ jsonrpc: "2.0", id, error: { code, message } });

  const requestRootsList = (): void => {
    const id = nextId++;
    latestRootsRequestId = id;
    let done!: () => void;
    const promise = new Promise<void>((resolve) => (done = resolve));
    pendingRoots.set(id, done);
    const wrapped = promise.finally(() => {
      if (inFlightRoots === wrapped) inFlightRoots = null;
    });
    inFlightRoots = wrapped;
    send({ jsonrpc: "2.0", id, method: "roots/list", params: {} });
  };

  const resolveDirectory = async (explicitDirectory: unknown): Promise<string> => {
    if (typeof explicitDirectory === "string" && explicitDirectory.trim())
      return explicitDirectory.trim();
    if (inFlightRoots) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          inFlightRoots,
          new Promise<void>((resolve) => (timer = setTimeout(resolve, rootsWaitMs))),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    return cachedRoot ?? cwdFn();
  };

  const handleToolCall = async (id: JsonRpcId, params: Record<string, unknown>): Promise<void> => {
    const name = params.name;
    if (name !== "memory" && name !== "skills") {
      sendError(id, -32602, `Unknown tool: ${String(name)}`);
      return;
    }
    const tool: McpToolName = name;
    const toolArgs = isPlainObject(params.arguments) ? params.arguments : {};
    const convId =
      typeof baseEnv.ANTIGRAVITY_CONVERSATION_ID === "string"
        ? baseEnv.ANTIGRAVITY_CONVERSATION_ID.trim()
        : "";
    const parsed =
      tool === "memory"
        ? buildMemoryCliInvocation(toolArgs, convId || undefined)
        : buildSkillsCliInvocation(toolArgs);
    if ("error" in parsed) {
      sendResult(id, { content: [{ type: "text", text: parsed.error }], isError: true });
      return;
    }

    const resolvedDir = await resolveDirectory(toolArgs.directory);
    try {
      const run = await runCliProcess({
        command: process.execPath,
        args: [cliScript, ...parsed.args, "--directory", resolvedDir],
        cwd: resolvedDir,
        env: { ...baseEnv, ANTIGRAVITY_CONVERSATION_ID: convId || "antigravity-mcp" },
        stdin: "stdin" in parsed && typeof parsed.stdin === "string" ? parsed.stdin : undefined,
        timeoutMs: parsed.timeoutMs,
      });
      const outcome = formatToolOutcome(tool, run);
      sendResult(id, {
        content: [{ type: "text", text: outcome.text }],
        ...(outcome.isError ? { isError: true } : {}),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      sendResult(id, {
        content: [{ type: "text", text: `${tool} failed: ${reason.slice(0, REASON_LIMIT)}` }],
        isError: true,
      });
    }
  };

  const handleMessage = async (line: string): Promise<void> => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      sendError(null, -32700, "Parse error");
      return;
    }
    if (!isPlainObject(parsed)) {
      sendError(null, -32600, "Invalid Request");
      return;
    }

    const hasId = "id" in parsed && parsed.id !== undefined;
    const id = (hasId ? parsed.id : null) as JsonRpcId;
    if (typeof parsed.method !== "string") {
      if (hasId && ("result" in parsed || "error" in parsed)) {
        const resolveRoots = pendingRoots.get(id);
        if (resolveRoots) {
          pendingRoots.delete(id);
          if ("result" in parsed && id === latestRootsRequestId) {
            cachedRoot = parseFirstFileRoot(parsed.result);
          }
          resolveRoots();
        }
      } else if (hasId) {
        sendError(id, -32600, "Invalid Request");
      }
      return;
    }

    const method = parsed.method;
    const params = isPlainObject(parsed.params) ? parsed.params : {};
    if (method === "initialize") {
      const protocolVersion =
        typeof params.protocolVersion === "string" && params.protocolVersion
          ? params.protocolVersion
          : DEFAULT_PROTOCOL_VERSION;
      const caps = isPlainObject(params.capabilities) ? params.capabilities : undefined;
      clientSupportsRoots = Boolean(caps?.roots);
      if (hasId) {
        sendResult(id, {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "omms-tools", version },
        });
      }
    } else if (method === "notifications/initialized") {
      if (clientSupportsRoots) requestRootsList();
    } else if (method === "notifications/roots/list_changed") {
      requestRootsList();
    } else if (method === "ping") {
      if (hasId) sendResult(id, {});
    } else if (method === "tools/list") {
      if (hasId) sendResult(id, { tools: MCP_TOOL_DEFINITIONS });
    } else if (method === "tools/call") {
      if (hasId) await handleToolCall(id, params);
    } else if (hasId) {
      sendError(id, -32601, `Method not found: ${method}`);
    }
  };

  return new Promise<number>((resolve) => {
    const stdinDecoder = new StringDecoder("utf8");
    let buffer = "";
    let finished = false;
    const dispatchLine = (raw: string): void => {
      const line = raw.replace(/\r$/, "").trim();
      if (!line) return;
      const task = handleMessage(line).finally(() => activeTasks.delete(task));
      activeTasks.add(task);
    };
    const settle = async (): Promise<void> => {
      if (finished) return;
      finished = true;
      buffer += stdinDecoder.end();
      if (buffer.trim()) {
        dispatchLine(buffer);
        buffer = "";
      }
      await Promise.allSettled([...activeTasks]);
      for (const resolveRoots of pendingRoots.values()) resolveRoots();
      pendingRoots.clear();
      resolve(0);
    };

    stdin.on("data", (chunk: Buffer | string) => {
      buffer += typeof chunk === "string" ? chunk : stdinDecoder.write(chunk);
      let idx = buffer.indexOf("\n");
      while (idx !== -1) {
        dispatchLine(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 1);
        idx = buffer.indexOf("\n");
      }
    });
    for (const ev of ["end", "close", "error"] as const) stdin.on(ev, () => void settle());
  });
}
