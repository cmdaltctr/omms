import { afterEach, describe, expect, it } from "bun:test";
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const tempDirs: string[] = [];

function makeDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function runWorker(
  script: string,
  env: Record<string, string>
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolveDone) => {
    const child = spawn(process.execPath, ["-e", script], {
      cwd: resolve(import.meta.dir, ".."),
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("close", (code) => {
      resolveDone({ code: code ?? 1, stdout, stderr });
    });
  });
}

describe("shared atomic hard-link tombstone lock reclamation", () => {
  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("serialises two processes reclaiming a stale write lock with no overlap or tombstones", async () => {
    const root = makeDir("omms-lock-proc-");
    const lockDir = join(root, ".write-locks");
    mkdirSync(lockDir, { recursive: true });
    const hash = "0123456789abcdef";
    const stalePath = join(lockDir, `project_${hash}.lock`);
    writeFileSync(
      stalePath,
      JSON.stringify({ pid: 2147483647, timestamp: "2020-01-01T00:00:00.000Z" })
    );

    const tracePath = join(root, "trace.log");
    const script = `
      import { appendFileSync } from "node:fs";
      import { withCrossProcessWriteLock } from "./src/services/turso/cross-process-write-lock.js";
      const root = process.env.LOCK_ROOT;
      const hash = process.env.LOCK_HASH;
      const id = process.env.WORKER_ID;
      const trace = process.env.TRACE_PATH;
      await withCrossProcessWriteLock("project", hash, async () => {
        appendFileSync(trace, "enter:" + id + "\\n");
        await new Promise((r) => setTimeout(r, 40));
        appendFileSync(trace, "exit:" + id + "\\n");
      }, root);
    `;

    const [a, b] = await Promise.all([
      runWorker(script, {
        LOCK_ROOT: root,
        LOCK_HASH: hash,
        WORKER_ID: "A",
        TRACE_PATH: tracePath,
      }),
      runWorker(script, {
        LOCK_ROOT: root,
        LOCK_HASH: hash,
        WORKER_ID: "B",
        TRACE_PATH: tracePath,
      }),
    ]);

    expect(a.code).toBe(0);
    expect(b.code).toBe(0);
    const lines = readFileSync(tracePath, "utf-8").trim().split("\n");
    expect(lines).toHaveLength(4);
    // Strict mutual exclusion: whichever entered first must exit before the second enters.
    const first = lines[0]!.split(":")[1];
    const second = first === "A" ? "B" : "A";
    expect(lines).toEqual([`enter:${first}`, `exit:${first}`, `enter:${second}`, `exit:${second}`]);
    expect(readdirSync(lockDir)).toEqual([]);
  });

  it("reclaims stale operation lock atomically without stealing a live racer's lock", async () => {
    const root = makeDir("omms-op-lock-proc-");
    const opLockPath = join(root, ".turso-operation.lock");
    writeFileSync(
      opLockPath,
      JSON.stringify({
        pid: 2147483647,
        timestamp: "2020-01-01T00:00:00.000Z",
        operation: "crashed",
      })
    );

    const script = `
      import { acquireTursoOperationLock } from "./src/services/turso/operation-lock.js";
      const root = process.env.LOCK_ROOT;
      try {
        const release = acquireTursoOperationLock("migrate", root);
        console.log("acquired");
        await new Promise((r) => setTimeout(r, 80));
        release();
      } catch (err) {
        console.log("blocked:" + (err instanceof Error ? err.message : String(err)));
      }
    `;

    const [a, b] = await Promise.all([
      runWorker(script, { LOCK_ROOT: root }),
      runWorker(script, { LOCK_ROOT: root }),
    ]);

    expect(a.code).toBe(0);
    expect(b.code).toBe(0);
    const outputs = [a.stdout.trim(), b.stdout.trim()].sort();
    expect(outputs[0]).toBe("acquired");
    expect(outputs[1]).toMatch(/^blocked:Database migration is in progress/);
    expect(existsSync(opLockPath)).toBe(false);
    expect(readdirSync(root).filter((f) => f.endsWith(".stale"))).toEqual([]);
  });
});
