/**
 * Minimal zero-dependency stdio MCP server exposing one "Bash" tool
 * (`mcp__container__Bash`) that executes commands inside an isolated
 * SWE-bench task container via `docker exec`.
 *
 * Environment:
 *   STUDY_CONTAINER  Target container id or name (required for tools/call).
 *   DOCKER_BIN       Docker CLI binary (default "docker").
 *   STUDY_WORK_CWD   Working directory inside container (default process.cwd()).
 *   STUDY_ACTIVATE   Shell snippet run before command (default conda testbed).
 *   STUDY_BASH_LOG   Optional JSONL file recording command metadata.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const DEFAULT_ACTIVATE = "source /opt/miniconda3/bin/activate && conda activate testbed";
const DEFAULT_TIMEOUT_SEC = 120;
const MAX_TIMEOUT_SEC = 600;
const CLEANUP_TIMEOUT_MS = 5_000;
const MAX_OUTPUT_BYTES = 64 * 1024;

export interface ContainerExecOptions {
  container?: string;
  dockerBin?: string;
  cwd?: string;
  activate?: string;
  timeoutSec?: number;
  bashLogPath?: string;
}

export interface ContainerExecResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  text: string;
  isError: boolean;
}

interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

type FramingMode = "ndjson" | "content-length";

function runProcess(bin: string, args: string[], timeoutMs?: number): Promise<number | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (code: number | null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(code);
    };
    const child = spawn(bin, args, { stdio: "ignore" });
    const timer =
      timeoutMs && timeoutMs > 0
        ? setTimeout(() => {
            try {
              child.kill("SIGKILL");
            } catch {
              // Best-effort local cleanup timeout.
            }
            done(null);
          }, timeoutMs)
        : undefined;
    child.on("error", () => done(null));
    child.on("close", (code) => done(code));
  });
}

function capOutputBytes(text: string, maxBytes = MAX_OUTPUT_BYTES): string {
  const buf = Buffer.from(text, "utf8");
  if (buf.length <= maxBytes) return text;
  const headBytes = Math.floor(maxBytes * 0.25);
  const marker = `\n...[output truncated: ${buf.length} bytes total, cap ${maxBytes} bytes]...\n`;
  const markerBytes = Buffer.byteLength(marker, "utf8");
  const tailBytes = Math.max(0, maxBytes - headBytes - markerBytes);
  const head = buf.subarray(0, headBytes).toString("utf8");
  const tail = buf.subarray(buf.length - tailBytes).toString("utf8");
  return `${head}${marker}${tail}`;
}

function appendBashLog(
  logPath: string | undefined,
  entry: { at: string; command: string; exitCode: number | null; timedOut: boolean; durationMs: number },
): void {
  if (!logPath) return;
  try {
    mkdirSync(dirname(logPath), { recursive: true });
    appendFileSync(logPath, `${JSON.stringify(entry)}\n`);
  } catch (err) {
    process.stderr.write(`container-bash-mcp: failed to append bash log: ${String(err)}\n`);
  }
}

function clampTimeoutSec(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.min(raw, MAX_TIMEOUT_SEC);
  }
  return DEFAULT_TIMEOUT_SEC;
}

export async function execInContainer(
  command: string,
  options: ContainerExecOptions = {},
): Promise<ContainerExecResult> {
  const container = (options.container ?? process.env.STUDY_CONTAINER ?? "").trim();
  const dockerBin = (options.dockerBin ?? process.env.DOCKER_BIN ?? "").trim() || "docker";
  const cwd = (options.cwd ?? process.env.STUDY_WORK_CWD ?? "").trim() || process.cwd();
  const activate = (options.activate ?? process.env.STUDY_ACTIVATE ?? "").trim() || DEFAULT_ACTIVATE;
  const bashLogPath = (options.bashLogPath ?? process.env.STUDY_BASH_LOG ?? "").trim() || undefined;
  const timeoutSec = clampTimeoutSec(options.timeoutSec);
  const startedAt = Date.now();

  if (!container) {
    const durationMs = Date.now() - startedAt;
    appendBashLog(bashLogPath, {
      at: new Date().toISOString(),
      command,
      exitCode: 1,
      timedOut: false,
      durationMs,
    });
    return {
      stdout: "",
      stderr: "STUDY_CONTAINER is not set",
      exitCode: 1,
      timedOut: false,
      durationMs,
      text: "STUDY_CONTAINER is not set",
      isError: true,
    };
  }

  const pidFile = `/tmp/cc-exec-${randomUUID()}.pid`;
  const script = `echo $$ > ${pidFile}\n${activate} || exit 97\n${command}`;

  return new Promise<ContainerExecResult>((resolve) => {
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let timedOut = false;
    let settled = false;
    let spawnErr: string | null = null;

    // Never pass -e flags so host secrets never enter the container.
    const child = spawn(dockerBin, ["exec", "-w", cwd, container, "setsid", "-w", "bash", "-lc", script], {
      stdio: ["ignore", "pipe", "pipe"],
    });

    const killProcessGroup = async () => {
      if (timedOut) return;
      timedOut = true;
      try {
        await runProcess(
          dockerBin,
          [
            "exec",
            container,
            // Use bash rather than sh because dash rejects "--" in kill.
            "bash",
            "-c",
            `kill -KILL -- -$(cat ${pidFile}) 2>/dev/null; rm -f ${pidFile}`,
          ],
          CLEANUP_TIMEOUT_MS,
        );
      } finally {
        try {
          child.kill("SIGKILL");
        } catch {
          // Process already exited.
        }
        setTimeout(() => {
          if (!settled) {
            child.stdout.destroy();
            child.stderr.destroy();
            finish(null);
          }
        }, 500).unref();
      }
    };

    const timer = setTimeout(() => {
      void killProcessGroup();
    }, timeoutSec * 1000);

    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));

    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const durationMs = Date.now() - startedAt;
      const stdout = Buffer.concat(stdoutChunks).toString("utf8");
      const stderr = Buffer.concat(stderrChunks).toString("utf8");

      if (!timedOut) {
        void runProcess(dockerBin, ["exec", container, "rm", "-f", pidFile], CLEANUP_TIMEOUT_MS);
      }

      const combined = [stdout, stderr, spawnErr].filter(Boolean).join(stdout && stderr ? "\n" : "");
      const body = timedOut
        ? [`Command timed out after ${timeoutSec}s.`, combined].filter(Boolean).join("\n")
        : combined || `(exit code ${exitCode ?? "null"})`;
      const text = capOutputBytes(body);
      const isError = timedOut || exitCode !== 0;

      appendBashLog(bashLogPath, {
        at: new Date().toISOString(),
        command,
        exitCode,
        timedOut,
        durationMs,
      });

      resolve({ stdout, stderr, exitCode, timedOut, durationMs, text, isError });
    };

    child.on("error", (err) => {
      spawnErr = err instanceof Error ? err.message : String(err);
      finish(1);
    });
    child.on("close", (code) => finish(code));
  });
}

function rpcError(id: string | number | null, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

export async function handleJsonRpcMessage(
  raw: unknown,
  execFn: typeof execInContainer = execInContainer,
): Promise<JsonRpcResponse | null> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return rpcError(null, -32600, "Invalid Request");
  }
  const msg = raw as JsonRpcRequest;
  const hasId = Object.prototype.hasOwnProperty.call(msg, "id") && msg.id !== undefined;
  const id = hasId ? (msg.id as string | number | null) : null;

  if (typeof msg.method !== "string") {
    return hasId ? rpcError(id, -32600, "Invalid Request: missing method") : null;
  }

  // Notifications carry no id and never emit a response.
  if (!hasId) {
    return null;
  }

  switch (msg.method) {
    case "initialize": {
      const protocolVersion =
        typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : "2024-11-05";
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "container", version: "1.0.0" },
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: [
            {
              name: "Bash",
              description:
                "Execute a bash command inside the isolated SWE-bench task container with the testbed conda environment activated.",
              inputSchema: {
                type: "object",
                properties: {
                  command: { type: "string", description: "Bash command to execute." },
                  timeout: { type: "number", description: "Timeout in seconds (default 120, max 600)." },
                },
                required: ["command"],
                additionalProperties: false,
              },
            },
          ],
        },
      };
    case "tools/call": {
      const params = msg.params;
      if (!params || params.name !== "Bash") {
        return rpcError(id, -32602, "Invalid params: expected tool name 'Bash'");
      }
      const toolArgs = params.arguments as Record<string, unknown> | undefined;
      if (!toolArgs || typeof toolArgs.command !== "string") {
        return rpcError(id, -32602, "Invalid params: arguments.command must be a string");
      }
      const timeoutSec = typeof toolArgs.timeout === "number" ? toolArgs.timeout : undefined;
      const result = await execFn(toolArgs.command, { timeoutSec });
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: result.text }],
          isError: result.isError,
        },
      };
    }
    default:
      return rpcError(id, -32601, `Method not found: ${msg.method}`);
  }
}

function writeFramedMessage(output: NodeJS.WritableStream, mode: FramingMode, payload: JsonRpcResponse): void {
  const json = JSON.stringify(payload);
  if (mode === "content-length") {
    const bytes = Buffer.from(json, "utf8");
    output.write(`Content-Length: ${bytes.length}\r\n\r\n`);
    output.write(bytes);
  } else {
    output.write(`${json}\n`);
  }
}

function parseHeaderSeparator(buf: Buffer): { index: number; length: number } | null {
  const crlf = buf.indexOf("\r\n\r\n");
  const lf = buf.indexOf("\n\n");
  if (crlf === -1 && lf === -1) return null;
  if (crlf !== -1 && (lf === -1 || crlf < lf)) return { index: crlf, length: 4 };
  return { index: lf, length: 2 };
}

export function startStdioServer(
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
): Promise<void> {
  return new Promise((resolve) => {
    let buffer = Buffer.alloc(0);
    const inFlight = new Set<Promise<void>>();
    let ended = false;

    const maybeDone = () => {
      if (ended && inFlight.size === 0) resolve();
    };

    const dispatch = (text: string, mode: FramingMode) => {
      const task = (async () => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          writeFramedMessage(output, mode, rpcError(null, -32700, "Parse error"));
          return;
        }
        const reply = await handleJsonRpcMessage(parsed);
        if (reply) writeFramedMessage(output, mode, reply);
      })()
        .catch((err) => {
          process.stderr.write(`container-bash-mcp: handler error: ${String(err)}\n`);
        })
        .finally(() => {
          inFlight.delete(task);
          maybeDone();
        });
      inFlight.add(task);
    };

    const drainBuffer = () => {
      while (buffer.length > 0) {
        // Trim leading newlines between ndjson lines.
        if (buffer[0] === 0x0a || buffer[0] === 0x0d) {
          buffer = buffer.subarray(1);
          continue;
        }
        const headPreview = buffer.subarray(0, Math.min(buffer.length, 64)).toString("ascii");
        if (/^content-length:/i.test(headPreview)) {
          const sep = parseHeaderSeparator(buffer);
          if (!sep) break;
          const headers = buffer.subarray(0, sep.index).toString("ascii");
          const match = /content-length:\s*(\d+)/i.exec(headers);
          if (!match) {
            buffer = buffer.subarray(sep.index + sep.length);
            continue;
          }
          const bodyLen = Number(match[1]);
          const bodyStart = sep.index + sep.length;
          if (buffer.length < bodyStart + bodyLen) break;
          const body = buffer.subarray(bodyStart, bodyStart + bodyLen).toString("utf8");
          buffer = buffer.subarray(bodyStart + bodyLen);
          dispatch(body, "content-length");
          continue;
        }
        const nl = buffer.indexOf(0x0a);
        if (nl === -1) break;
        const line = buffer.subarray(0, nl).toString("utf8").replace(/\r$/, "").trim();
        buffer = buffer.subarray(nl + 1);
        if (line) dispatch(line, "ndjson");
      }
    };

    input.on("data", (chunk: Buffer | string) => {
      const bytes = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      buffer = Buffer.concat([buffer, bytes]);
      drainBuffer();
    });

    input.on("end", () => {
      ended = true;
      const tail = buffer.toString("utf8").trim();
      buffer = Buffer.alloc(0);
      if (tail) dispatch(tail, "ndjson");
      maybeDone();
    });
  });
}

if (import.meta.main) {
  await startStdioServer();
}
