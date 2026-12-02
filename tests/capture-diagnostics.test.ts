import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const logged: Array<{ message: string; data: unknown }> = [];
mock.module("../src/services/logger.js", () => ({
  log: (message: string, data?: unknown) => logged.push({ message, data }),
}));
mock.module("../src/services/capture-attempt-store.js", () => ({
  saveCaptureAttempt: async () => {},
}));

const {
  buildCaptureAttemptRecord,
  emitCaptureAttempt,
  getTraceDirectory,
  pruneTraces,
  protectTracePath,
  redactTraceText,
  resetTraceStateForTests,
} = await import("../src/services/capture-diagnostics.js");

const RECORD_KEYS = [
  "blockTypes",
  "cacheReadTokens",
  "cacheWriteTokens",
  "durationMs",
  "host",
  "inputTokens",
  "model",
  "outcome",
  "outputTokens",
  "path",
  "promptChars",
  "provider",
  "reason",
  "replyChars",
  "sessionId",
  "sourceType",
  "stopReason",
].sort();

const context = { host: "pi" as const, sourceType: "live-capture" as const, sessionId: "s1" };
const fakeKey = "sk-proj-abcdefghijklmnopqrstuvwxyz0123";

function windowsAcl(path: string, script: string): string {
  return execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    encoding: "utf8",
    env: { ...process.env, OMMS_TRACE_TEST_PATH: path },
    timeout: 10_000,
    windowsHide: true,
  }).trim();
}

function expectPrivateTracePath(path: string, mode: number): void {
  if (process.platform !== "win32") {
    expect(statSync(path).mode & 0o777).toBe(mode);
    return;
  }
  const output = windowsAcl(
    path,
    `$ErrorActionPreference = 'Stop'
$path = $env:OMMS_TRACE_TEST_PATH
$acl = if ([System.IO.Directory]::Exists($path)) {
  [System.IO.Directory]::GetAccessControl($path)
} else {
  [System.IO.File]::GetAccessControl($path)
}
$allowed = [System.Collections.Generic.List[string]]::new()
foreach ($rule in $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])) {
  if ($rule.AccessControlType -eq [System.Security.AccessControl.AccessControlType]::Allow) {
    $allowed.Add($rule.IdentityReference.Value)
  }
}
$current = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
[Console]::WriteLine("$($acl.AreAccessRulesProtected)|$current|$($allowed -join ',')")`
  );
  const [protectedAcl, current, allowed] = output.split("|");
  expect(protectedAcl).toBe("True");
  expect(allowed?.split(",")).toEqual([current]);
}

let logDir: string;
let previousLogFile: string | undefined;

beforeEach(() => {
  logged.length = 0;
  resetTraceStateForTests();
  logDir = mkdtempSync(join(tmpdir(), "omms-diag-"));
  previousLogFile = process.env.OMMS_LOG_FILE;
  process.env.OMMS_LOG_FILE = join(logDir, "omms.log");
});

afterEach(() => {
  if (previousLogFile === undefined) delete process.env.OMMS_LOG_FILE;
  else process.env.OMMS_LOG_FILE = previousLogFile;
  rmSync(logDir, { recursive: true, force: true });
});

describe("capture attempt record", () => {
  it("has the same keys whatever the path could observe", () => {
    const full = buildCaptureAttemptRecord(
      context,
      {
        path: "host-model",
        provider: "zai",
        model: "glm-5.3",
        stopReason: "stop",
        blockTypes: ["thinking", "text"],
        systemPrompt: "sys",
        userPrompt: "user",
        rawReply: "{}",
        failureReason: "schema-mismatch",
      },
      "failed",
      12
    );
    const empty = buildCaptureAttemptRecord(context, {}, "failed", 3);
    expect(Object.keys(full).sort()).toEqual(RECORD_KEYS);
    expect(Object.keys(empty).sort()).toEqual(RECORD_KEYS);
    expect(full).toMatchObject({ promptChars: 7, replyChars: 2, reason: "schema-mismatch" });
    expect(empty).toMatchObject({ provider: null, promptChars: null, reason: "call-error" });
  });

  it("carries no reason unless the attempt failed", () => {
    const record = buildCaptureAttemptRecord(context, { failureReason: "empty-text" }, "saved", 1);
    expect(record.reason).toBeNull();
  });

  it("stores valid token counts and defaults missing or non-numeric fields to null", () => {
    const valid = buildCaptureAttemptRecord(
      context,
      {
        usage: {
          inputTokens: 1200,
          outputTokens: 180,
          cacheReadTokens: 0,
          cacheWriteTokens: null,
        },
      },
      "saved",
      4
    );
    expect(valid).toMatchObject({
      inputTokens: 1200,
      outputTokens: 180,
      cacheReadTokens: 0,
      cacheWriteTokens: null,
    });

    const missing = buildCaptureAttemptRecord(context, {}, "saved", 4);
    expect(missing).toMatchObject({
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });

    const malformed = buildCaptureAttemptRecord(
      context,
      {
        usage: {
          inputTokens: "1200",
          outputTokens: Number.NaN,
          cacheReadTokens: -5,
          cacheWriteTokens: 42,
        } as unknown as NonNullable<Parameters<typeof buildCaptureAttemptRecord>[1]["usage"]>,
      },
      "saved",
      4
    );
    expect(malformed).toMatchObject({
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: 42,
    });
  });

  it("logs metadata only, never prompt or reply text", () => {
    const diagnostics = {
      provider: "zai",
      model: "glm-5.3",
      userPrompt: `please remember ${fakeKey}`,
      rawReply: `reply with ${fakeKey} and more words`,
      failureReason: "invalid-json" as const,
    };
    const record = buildCaptureAttemptRecord(context, diagnostics, "failed", 5);
    emitCaptureAttempt(record, diagnostics, {});
    expect(logged).toHaveLength(1);
    expect(logged[0]?.message).toBe("Capture attempt");
    const text = JSON.stringify(logged);
    expect(text).not.toContain(fakeKey);
    expect(text).not.toContain("please remember");
    expect(text).not.toContain("more words");
  });
});

describe("trace redaction", () => {
  it("removes private regions", () => {
    expect(redactTraceText("a <private>my password</private> b", {})).toBe("a [REDACTED] b");
  });

  it("removes each known key format", () => {
    const samples = [
      "sk-ant-api03-abcdefghijklmnop",
      fakeKey,
      "github_pat_11ABCDEFG0123456789abcdef",
      "ghp_abcdefghijklmnopqrstuvwxyz0123",
      "AKIAABCDEFGHIJKLMNOP",
      "xoxb-1234567890-abcdefghij",
      `AIza${"a".repeat(35)}`,
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop",
      "-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----",
    ];
    for (const sample of samples) {
      expect(redactTraceText(`before ${sample} after`, {})).toBe("before [REDACTED] after");
    }
    expect(redactTraceText("Authorization: Bearer abcdefghijklmnop1234", {})).toBe(
      "Authorization: Bearer [REDACTED]"
    );
  });

  it("removes configured secret values but not unresolved references", () => {
    const config = { memoryApiKey: "plain-custom-secret", embeddingApiKey: "env://EMBED_KEY" };
    expect(redactTraceText("key=plain-custom-secret env://EMBED_KEY", config)).toBe(
      "key=[REDACTED] env://EMBED_KEY"
    );
  });

  it("leaves ordinary text alone", () => {
    const text = "Edited src/core/capture.ts and ran bun test; the task-list was skipped.";
    expect(redactTraceText(text, { memoryApiKey: "short" })).toBe(text);
  });
});

describe("trace files", () => {
  it("uses a protected Windows ACL instead of Unix mode bits", () => {
    const calls: Array<{ command: string; args: string[]; path: string | undefined }> = [];
    protectTracePath("C:\\trace[1].jsonl", 0o600, "win32", (command, args, options) => {
      calls.push({ command, args, path: options.env.OMMS_PRIVATE_PATH });
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.command).toBe("powershell.exe");
    expect(calls[0]?.path).toBe("C:\\trace[1].jsonl");
    expect(calls[0]?.args.join(" ")).toContain(".GetOwner(");
    expect(calls[0]?.args.join(" ")).toContain("SetAccessRuleProtection($true, $false)");
    expect(calls[0]?.args.join(" ")).toContain("[System.IO.File]::SetAccessControl");
    expect(calls[0]?.args.join(" ")).not.toMatch(/\b(Get-Acl|Set-Acl|Get-Item)\b/);
  });

  const diagnostics = {
    provider: "zai",
    model: "glm-5.3",
    systemPrompt: "system",
    userPrompt: "a <private>hidden</private> prompt",
    rawReply: `reply ${fakeKey}`,
  };

  it("writes nothing when tracing is off", () => {
    const record = buildCaptureAttemptRecord(context, diagnostics, "saved", 1);
    emitCaptureAttempt(record, diagnostics, {});
    expect(existsSync(getTraceDirectory())).toBe(false);
  });

  it("appends one redacted JSON line per attempt with private permissions", () => {
    const now = new Date(2026, 8, 27, 12);
    const record = buildCaptureAttemptRecord(context, diagnostics, "saved", 1);
    emitCaptureAttempt(record, diagnostics, { captureTrace: true }, now);
    emitCaptureAttempt(record, diagnostics, { captureTrace: true }, now);

    const dir = getTraceDirectory();
    const file = join(dir, "capture-2026-09-27.jsonl");
    const lines = readFileSync(file, "utf8").trim().split("\n");
    expect(lines).toHaveLength(2);
    const entry = JSON.parse(lines[0] ?? "{}");
    expect(entry).toMatchObject({
      schemaVersion: 1,
      outcome: "saved",
      systemPrompt: "system",
      userPrompt: "a [REDACTED] prompt",
      reply: "reply [REDACTED]",
    });
    expectPrivateTracePath(dir, 0o700);
    expectPrivateTracePath(file, 0o600);
  });

  it("narrows an existing trace file that has wider permissions", () => {
    const now = new Date(2026, 8, 27, 12);
    const dir = getTraceDirectory();
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "capture-2026-09-27.jsonl");
    writeFileSync(file, "", { mode: 0o644 });
    if (process.platform === "win32") {
      windowsAcl(
        file,
        `$ErrorActionPreference = 'Stop'
$path = $env:OMMS_TRACE_TEST_PATH
$acl = [System.IO.File]::GetAccessControl($path)
$world = [System.Security.Principal.SecurityIdentifier]::new('S-1-1-0')
$rule = [System.Security.AccessControl.FileSystemAccessRule]::new($world, 'Read', 'Allow')
$acl.AddAccessRule($rule)
[System.IO.File]::SetAccessControl($path, $acl)`
      );
    } else {
      chmodSync(file, 0o644);
    }
    const record = buildCaptureAttemptRecord(context, diagnostics, "saved", 1);
    emitCaptureAttempt(record, diagnostics, { captureTrace: true }, now);
    expectPrivateTracePath(file, 0o600);
  });

  it("narrows retained trace files before writing a new day", () => {
    const dir = getTraceDirectory();
    mkdirSync(dir, { recursive: true });
    const retained = join(dir, "capture-2026-09-25.jsonl");
    writeFileSync(retained, "{}\n", { mode: 0o644 });
    if (process.platform === "win32") {
      windowsAcl(
        retained,
        `$ErrorActionPreference = 'Stop'
$path = $env:OMMS_TRACE_TEST_PATH
$acl = [System.IO.File]::GetAccessControl($path)
$world = [System.Security.Principal.SecurityIdentifier]::new('S-1-1-0')
$acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($world, 'Read', 'Allow'))
[System.IO.File]::SetAccessControl($path, $acl)`
      );
    } else {
      chmodSync(retained, 0o644);
    }
    const record = buildCaptureAttemptRecord(context, diagnostics, "saved", 1);
    emitCaptureAttempt(record, diagnostics, { captureTrace: true }, new Date(2026, 8, 27, 12));
    expectPrivateTracePath(retained, 0o600);
  });

  it("keeps the outcome and logs without content when the trace cannot be written", () => {
    // A plain file where the traces directory should be makes every write fail.
    writeFileSync(getTraceDirectory(), "not a directory");
    const record = buildCaptureAttemptRecord(context, diagnostics, "saved", 1);
    expect(() =>
      emitCaptureAttempt(record, diagnostics, { captureTrace: true }, new Date(2026, 8, 27))
    ).not.toThrow();
    const failure = logged.find((entry) => entry.message === "Capture trace write failed");
    expect(failure).toBeDefined();
    expect(JSON.stringify(logged)).not.toContain("hidden");
    expect(JSON.stringify(logged)).not.toContain(fakeKey);
  });
});

describe("trace retention", () => {
  it("deletes only trace files older than the limit", () => {
    const dir = getTraceDirectory();
    mkdirSync(dir, { recursive: true });
    const names = [
      "capture-2026-09-01.jsonl",
      "capture-2026-09-19.jsonl",
      "capture-2026-09-20.jsonl",
      "capture-2026-09-27.jsonl",
      "notes-2020-01-01.jsonl",
      "capture-2020-01-01.txt",
    ];
    for (const name of names) writeFileSync(join(dir, name), "{}\n");

    const removed = pruneTraces({ captureTraceRetentionDays: 7 }, new Date(2026, 8, 27, 9));
    expect(removed).toBe(2);
    expect(readdirSync(dir).sort()).toEqual(
      [
        "capture-2020-01-01.txt",
        "capture-2026-09-20.jsonl",
        "capture-2026-09-27.jsonl",
        "notes-2020-01-01.jsonl",
      ].sort()
    );
  });

  it("does nothing when there is no traces directory", () => {
    expect(pruneTraces({}, new Date())).toBe(0);
  });
});
