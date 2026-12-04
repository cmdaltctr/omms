import { describe, expect, it } from "bun:test";
import { PassThrough } from "node:stream";
import { RETRIEVAL_TAG } from "../src/core/hook-client-base.js";
import {
  ANTIGRAVITY_CONTEXT_LIMIT,
  runAntigravityHook,
} from "../src/adapters/antigravity/hook-client.js";
import {
  runAntigravityHookCommand,
  type AntigravityHookCommandOptions,
} from "../src/adapters/antigravity/hook-command.js";

const TOKEN = "local-token-123";
const BASE = "http://127.0.0.1:4747";
const SECRET_PROMPT = "please remember my secret plan zebra-42";
const TRANSCRIPT =
  "/home/u/.gemini/antigravity-cli/brain/conv-1/.system_generated/logs/transcript_full.jsonl";

type Call = { url: string; method: string; headers: Record<string, string>; body?: any };

function stdinOf(text: string | null): PassThrough {
  const stream = new PassThrough();
  if (text !== null) stream.end(text);
  return stream;
}

/** The camelCase input Antigravity sends (see docs/hosts/antigravity-adapter.md). */
function payload(event: string, extra: Record<string, unknown> = {}) {
  const base = {
    conversationId: "conv-1",
    workspacePaths: ["/work/app"],
    cwd: "/work/app",
    transcriptPath: TRANSCRIPT,
    lastUserInput: SECRET_PROMPT,
  };
  if (event === "session-start") return { ...base, hookEventName: "SessionStart", ...extra };
  if (event === "pre-invocation") {
    return { ...base, hookEventName: "PreInvocation", invocationNum: 0, ...extra };
  }
  if (event === "pre-tool-use") {
    return {
      ...base,
      hookEventName: "PreToolUse",
      toolCall: {
        name: "invoke_subagent",
        args: { Prompt: "Investigate auth flow" },
      },
      ...extra,
    };
  }
  return { ...base, hookEventName: "Stop", executionNum: 0, fullyIdle: true, ...extra };
}

interface Harness {
  options: AntigravityHookCommandOptions;
  calls: Call[];
  spawns: unknown[];
  logs: { message: string; data: unknown }[];
  out: string[];
  clock: { t: number };
}

/** A fake web app. `up` says whether health answers; `route` answers the POST. */
function harness(
  input: string | null,
  config: {
    up?: boolean;
    route?: (call: Call) => Response | Promise<Response>;
    enabled?: boolean;
    loadSettingsThrows?: boolean;
  } = {}
): Harness {
  const calls: Call[] = [];
  const spawns: unknown[] = [];
  const logs: Harness["logs"] = [];
  const out: string[] = [];
  const clock = { t: 0 };
  const lockFiles = new Map<string, string>();
  const up = config.up ?? true;
  const fakeFetch = async (url: string | URL | Request, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => (headers[key] = value));
    const call: Call = {
      url: String(url),
      method: init?.method ?? "GET",
      headers,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    if (call.url.endsWith("/api/health")) {
      if (!up) throw new TypeError("fetch failed");
      return Response.json({ success: true, status: "ok" });
    }
    if (config.route) return config.route(call);
    if (call.url.endsWith("/api/antigravity/retrieve")) {
      return Response.json({ systemMessage: "<omms-retrieval>\nmemo\n</omms-retrieval>" });
    }
    return Response.json({ queued: true }, { status: 202 });
  };
  const options: AntigravityHookCommandOptions = {
    // These tests never run the real plugin update (npm request, `agy`).
    skipSelfUpdate: true,
    stdin: stdinOf(input),
    writeStdout: (text) => out.push(text),
    fetch: fakeFetch as typeof fetch,
    spawn: ((_command: string, _args: string[], _options: unknown) => {
      spawns.push({ _command, _args });
      return { unref: () => undefined, on: () => undefined };
    }) as unknown as AntigravityHookCommandOptions["spawn"],
    now: () => clock.t,
    sleep: async (ms) => {
      clock.t += ms;
    },
    log: (message, data) => logs.push({ message, data }),
    readToken: async () => TOKEN,
    recordedVersion: () => null,
    resolveRuntime: async () => "/usr/bin/node",
    cliScript: "/pkg/dist/cli/index.js",
    ensureDeps: {
      lockPath: "/fake/.omms/web-start.lock",
      lockFs: {
        createExclusive: (path, text) => {
          if (lockFiles.has(path)) return false;
          lockFiles.set(path, text);
          return true;
        },
        read: (path) => lockFiles.get(path) ?? null,
        remove: (path) => void lockFiles.delete(path),
      },
      pidAlive: () => true,
      log: () => undefined,
    },
    loadSettings: async () => {
      if (config.loadSettingsThrows) throw new Error("config broke");
      return { enabled: config.enabled ?? true, baseUrl: BASE };
    },
  };
  return { options, calls, spawns, logs, out, clock };
}

const posts = (h: Harness) => h.calls.filter((call) => call.method === "POST");
const logged = (h: Harness) => h.logs[0]?.data as Record<string, unknown>;

/** Every run prints exactly one JSON object. */
function printed(h: Harness): any {
  expect(h.out).toHaveLength(1);
  expect(h.out[0]!.endsWith("\n")).toBe(true);
  const value = JSON.parse(h.out[0]!);
  expect(value && typeof value === "object" && !Array.isArray(value)).toBe(true);
  return value;
}

describe("antigravity-hook command", () => {
  it("posts session-start to the retrieve route and prints {}", async () => {
    const h = harness(JSON.stringify(payload("session-start")));
    expect(await runAntigravityHookCommand(["session-start"], h.options)).toBe(0);
    expect(posts(h)).toHaveLength(1);
    expect(posts(h)[0]?.url).toBe(`${BASE}/api/antigravity/retrieve`);
    expect(posts(h)[0]?.body).toEqual({
      event: "session-start",
      session_id: "conv-1",
      cwd: "/work/app",
      notices: true,
    });
    expect(printed(h)).toEqual({});
    expect(logged(h)).toMatchObject({ event: "session-start", code: "ok" });
  });

  it("starts the web app on demand at session-start and still prints {}", async () => {
    const h = harness(JSON.stringify(payload("session-start")), { up: false });
    h.options.fetch = (async (url: string | URL | Request) => {
      // The web app answers once it has been started.
      const started = h.spawns.length > 0;
      if (String(url).endsWith("/api/health") && !started) throw new TypeError("fetch failed");
      return Response.json({ success: true, status: "ok", queued: true });
    }) as typeof fetch;
    expect(await runAntigravityHookCommand(["session-start"], h.options)).toBe(0);
    expect(h.spawns).toHaveLength(1);
    expect(printed(h)).toEqual({});
  });

  it("sends pre-invocation with the prompt, the transcript path, the token and the first workspace path", async () => {
    const h = harness(
      JSON.stringify(payload("pre-invocation", { workspacePaths: ["/work/a", "/work/b"] }))
    );
    expect(await runAntigravityHookCommand(["pre-invocation"], h.options)).toBe(0);
    expect(posts(h)[0]?.body).toEqual({
      event: "pre-invocation",
      session_id: "conv-1",
      cwd: "/work/a",
      notices: true,
      prompt: SECRET_PROMPT,
      transcript_path: TRANSCRIPT,
    });
    expect(posts(h)[0]?.headers["x-omms-token"]).toBe(TOKEN);
  });

  it("leaves transcript_path out of pre-invocation when the input has none", async () => {
    const h = harness(JSON.stringify(payload("pre-invocation", { transcriptPath: undefined })));
    expect(await runAntigravityHookCommand(["pre-invocation"], h.options)).toBe(0);
    expect(posts(h)[0]?.body).toEqual({
      event: "pre-invocation",
      session_id: "conv-1",
      cwd: "/work/app",
      notices: true,
      prompt: SECRET_PROMPT,
    });
  });

  it("uses cwd when the input has no workspace paths", async () => {
    const h = harness(
      JSON.stringify(payload("pre-invocation", { workspacePaths: undefined, cwd: "/work/c" }))
    );
    await runAntigravityHookCommand(["pre-invocation"], h.options);
    expect(posts(h)[0]?.body.cwd).toBe("/work/c");
  });

  it("emits a user-only notice step on session-start and confirms noticeKeys after writing stdout", async () => {
    let outLenAtConfirm = -1;
    const h = harness(JSON.stringify(payload("session-start")), {
      route: (call) => {
        if (call.url.endsWith("/api/antigravity/notices/confirm")) {
          outLenAtConfirm = h.out.length;
          return Response.json({ ok: true });
        }
        return Response.json({
          userNotice: "Set **memoryApiKey** in settings.",
          noticeKeys: ["antigravity-capture-setup"],
        });
      },
    });
    expect(await runAntigravityHookCommand(["session-start"], h.options)).toBe(0);
    expect(printed(h)).toEqual({
      injectSteps: [
        {
          systemMessage: {
            systemMessage: "",
            metadata: { user_markdown: "Set **memoryApiKey** in settings." },
          },
        },
      ],
    });
    expect(outLenAtConfirm).toBe(1);
    expect(posts(h)).toHaveLength(2);
    expect(posts(h)[1]?.url).toBe(`${BASE}/api/antigravity/notices/confirm`);
    expect(posts(h)[1]?.body).toEqual({ keys: ["antigravity-capture-setup"] });
    expect(logged(h)).toMatchObject({ event: "session-start", code: "ok" });
  });

  it("prints {} on session-start when no userNotice is returned, even if systemMessage or noticeKeys are present", async () => {
    const h = harness(JSON.stringify(payload("session-start")), {
      route: () =>
        Response.json({
          systemMessage: "<omms-retrieval>\nmemo\n</omms-retrieval>",
          noticeKeys: ["ignored"],
        }),
    });
    expect(await runAntigravityHookCommand(["session-start"], h.options)).toBe(0);
    expect(printed(h)).toEqual({});
    expect(posts(h)).toHaveLength(1);
    expect(logged(h)).toMatchObject({ event: "session-start", code: "ok" });
  });

  it("prints the injectSteps shape when the web app answers with memories", async () => {
    const h = harness(JSON.stringify(payload("pre-invocation")));
    expect(await runAntigravityHookCommand(["pre-invocation"], h.options)).toBe(0);
    expect(printed(h)).toEqual({
      injectSteps: [
        { systemMessage: { systemMessage: "<omms-retrieval>\nmemo\n</omms-retrieval>" } },
      ],
    });
  });

  it("attaches metadata.user_markdown on pre-invocation when userMarkdown is returned", async () => {
    const summary =
      '● **memory** `[mode=search, query="auth", limit=1]`\n\n1. 88% `mem_1` Auth decision';
    const h = harness(JSON.stringify(payload("pre-invocation")), {
      route: () =>
        Response.json({
          systemMessage: "<omms-retrieval>\nmemo\n</omms-retrieval>",
          userMarkdown: summary,
        }),
    });
    expect(await runAntigravityHookCommand(["pre-invocation"], h.options)).toBe(0);
    expect(printed(h)).toEqual({
      injectSteps: [
        {
          systemMessage: {
            systemMessage: "<omms-retrieval>\nmemo\n</omms-retrieval>",
            metadata: { user_markdown: summary },
          },
        },
      ],
    });
    expect(posts(h)).toHaveLength(1);
  });

  it("emits both user-only notice step and recall step on pre-invocation and confirms noticeKeys", async () => {
    let outLenAtConfirm = -1;
    const summary =
      '● **memory** `[mode=search, query="auth", limit=1]`\n\n1. 88% `mem_1` Auth decision';
    const h = harness(JSON.stringify(payload("pre-invocation")), {
      route: (call) => {
        if (call.url.endsWith("/api/antigravity/notices/confirm")) {
          outLenAtConfirm = h.out.length;
          return Response.json({ ok: true });
        }
        return Response.json({
          userNotice: "Profile updated for this project.",
          noticeKeys: ["antigravity-profile-updated"],
          systemMessage: "<omms-retrieval>\nmemo\n</omms-retrieval>",
          userMarkdown: summary,
        });
      },
    });
    expect(await runAntigravityHookCommand(["pre-invocation"], h.options)).toBe(0);
    expect(printed(h)).toEqual({
      injectSteps: [
        {
          systemMessage: {
            systemMessage: "",
            metadata: { user_markdown: "Profile updated for this project." },
          },
        },
        {
          systemMessage: {
            systemMessage: "<omms-retrieval>\nmemo\n</omms-retrieval>",
            metadata: { user_markdown: summary },
          },
        },
      ],
    });
    expect(outLenAtConfirm).toBe(1);
    expect(posts(h)).toHaveLength(2);
    expect(posts(h)[1]?.url).toBe(`${BASE}/api/antigravity/notices/confirm`);
    expect(posts(h)[1]?.body).toEqual({ keys: ["antigravity-profile-updated"] });
  });

  it("emits user-only notice step on pre-invocation even when no memories match, and survives confirm failure", async () => {
    const h = harness(JSON.stringify(payload("pre-invocation")), {
      route: (call) => {
        if (call.url.endsWith("/api/antigravity/notices/confirm")) {
          throw new TypeError("confirm failed");
        }
        return Response.json({
          userNotice: "Profile updated.",
          noticeKeys: ["antigravity-profile-updated"],
        });
      },
    });
    expect(await runAntigravityHookCommand(["pre-invocation"], h.options)).toBe(0);
    expect(printed(h)).toEqual({
      injectSteps: [
        {
          systemMessage: {
            systemMessage: "",
            metadata: { user_markdown: "Profile updated." },
          },
        },
      ],
    });
    expect(logged(h)).toMatchObject({ event: "pre-invocation", code: "ok" });
  });

  it("rewrites invoke_subagent Prompt on pre-tool-use when memories match and never injects notices", async () => {
    const h = harness(JSON.stringify(payload("pre-tool-use")), {
      route: () =>
        Response.json({
          systemMessage: "<omms-retrieval>\nprior auth fix\n</omms-retrieval>",
          userMarkdown: "should not appear",
          userNotice: "should not appear",
          noticeKeys: ["k1"],
        }),
    });
    expect(await runAntigravityHookCommand(["pre-tool-use"], h.options)).toBe(0);
    expect(posts(h)).toHaveLength(1);
    expect(posts(h)[0]?.url).toBe(`${BASE}/api/antigravity/retrieve`);
    expect(posts(h)[0]?.body).toEqual({
      event: "subagent-start",
      session_id: "conv-1",
      cwd: "/work/app",
      prompt: "Investigate auth flow",
    });
    expect(printed(h)).toEqual({
      overwrite: {
        Prompt: "<omms-retrieval>\nprior auth fix\n</omms-retrieval>\n\nInvestigate auth flow",
      },
    });
    expect(logged(h)).toMatchObject({ event: "pre-tool-use", code: "ok" });
  });

  it("truncates long subagent retrieval context to limit while preserving the closing tag and original Prompt", async () => {
    const long = `<${RETRIEVAL_TAG}>\n${"x".repeat(12_000)}\n</${RETRIEVAL_TAG}>`;
    const h = harness(JSON.stringify(payload("pre-tool-use")), {
      route: () => Response.json({ systemMessage: long }),
    });
    expect(await runAntigravityHookCommand(["pre-tool-use"], h.options)).toBe(0);
    const rewritten = printed(h).overwrite.Prompt as string;
    const suffix = "\n\nInvestigate auth flow";
    expect(rewritten.endsWith(suffix)).toBe(true);
    const section = rewritten.slice(0, -suffix.length);
    expect(section.length).toBeLessThanOrEqual(ANTIGRAVITY_CONTEXT_LIMIT);
    expect(section.endsWith(`</${RETRIEVAL_TAG}>`)).toBe(true);
  });

  it("prints {} on pre-tool-use when no memories match", async () => {
    const h = harness(JSON.stringify(payload("pre-tool-use")), {
      route: () => Response.json({}),
    });
    expect(await runAntigravityHookCommand(["pre-tool-use"], h.options)).toBe(0);
    expect(printed(h)).toEqual({});
    expect(logged(h)).toMatchObject({ event: "pre-tool-use", code: "ok" });
  });

  it("skips web server and fetch on pre-tool-use when Prompt already contains <omms-retrieval>", async () => {
    const h = harness(
      JSON.stringify(
        payload("pre-tool-use", {
          toolCall: {
            name: "invoke_subagent",
            args: { Prompt: `<${RETRIEVAL_TAG}>\nexisting\n</${RETRIEVAL_TAG}>\n\nDo work` },
          },
        })
      )
    );
    expect(await runAntigravityHookCommand(["pre-tool-use"], h.options)).toBe(0);
    expect(h.calls).toHaveLength(0);
    expect(h.spawns).toHaveLength(0);
    expect(printed(h)).toEqual({});
    expect(logged(h)).toMatchObject({ event: "pre-tool-use", code: "ok" });
  });

  it("skips web server and prints {} on pre-tool-use for non-invoke_subagent tools or missing/empty Prompt", async () => {
    const cases: Record<string, unknown>[] = [
      { toolCall: { name: "run_command", args: { CommandLine: "ls" } } },
      { toolCall: { name: "invoke_subagent", args: {} } },
      { toolCall: { name: "invoke_subagent", args: { Prompt: "   " } } },
      { toolCall: { name: "invoke_subagent", args: { Prompt: 123 } } },
      { toolCall: { name: "invoke_subagent", args: [] } },
      { toolCall: null },
      { toolCall: undefined },
    ];
    for (const extra of cases) {
      const h = harness(JSON.stringify(payload("pre-tool-use", extra)));
      expect(await runAntigravityHookCommand(["pre-tool-use"], h.options)).toBe(0);
      expect(h.calls).toHaveLength(0);
      expect(h.spawns).toHaveLength(0);
      expect(printed(h)).toEqual({});
      expect(logged(h)).toMatchObject({ event: "pre-tool-use", code: "ok" });
    }
  });

  it("prints {} and exits 0 on pre-tool-use when the web app is unreachable or times out", async () => {
    const hDown = harness(JSON.stringify(payload("pre-tool-use")), { up: false });
    expect(await runAntigravityHookCommand(["pre-tool-use"], hDown.options)).toBe(0);
    expect(printed(hDown)).toEqual({});
    expect(posts(hDown)).toHaveLength(0);
    expect(hDown.clock.t).toBeLessThanOrEqual(3_000);
    expect(logged(hDown)?.code).toBe("start-timeout");

    const hTimeout = harness(JSON.stringify(payload("pre-tool-use")));
    const fetchImpl = hTimeout.options.fetch!;
    hTimeout.options.fetch = (async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/api/health")) return fetchImpl(url, init);
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    }) as typeof fetch;
    hTimeout.options.requestTimeoutMs = 30;
    expect(await runAntigravityHookCommand(["pre-tool-use"], hTimeout.options)).toBe(0);
    expect(printed(hTimeout)).toEqual({});
    expect(logged(hTimeout)?.code).toBe("timeout");
  });

  it("prints {} when the web app has no memories", async () => {
    const h = harness(JSON.stringify(payload("pre-invocation")), {
      route: () => Response.json({}),
    });
    expect(await runAntigravityHookCommand(["pre-invocation"], h.options)).toBe(0);
    expect(printed(h)).toEqual({});
    expect(logged(h)?.code).toBe("ok");
  });

  it("cuts a long system message at the limit and keeps the closing retrieval tag", async () => {
    const long = `<${RETRIEVAL_TAG}>\n${"x".repeat(12_000)}\n</${RETRIEVAL_TAG}>`;
    const h = harness(JSON.stringify(payload("pre-invocation")), {
      route: () => Response.json({ systemMessage: long }),
    });
    await runAntigravityHookCommand(["pre-invocation"], h.options);
    const text = printed(h).injectSteps[0].systemMessage.systemMessage as string;
    expect(text.length).toBeLessThanOrEqual(ANTIGRAVITY_CONTEXT_LIMIT);
    expect(text.endsWith(`</${RETRIEVAL_TAG}>`)).toBe(true);
  });

  it("prints {} and stays inside the budget when the web app is down at pre-invocation", async () => {
    const h = harness(JSON.stringify(payload("pre-invocation")), { up: false });
    expect(await runAntigravityHookCommand(["pre-invocation"], h.options)).toBe(0);
    expect(printed(h)).toEqual({});
    expect(posts(h)).toHaveLength(0);
    // Well under the 10 second hook timeout.
    expect(h.clock.t).toBeLessThanOrEqual(3_000);
    expect(logged(h)?.code).toBe("start-timeout");
  });

  it("prints {} when the request times out", async () => {
    const h = harness(JSON.stringify(payload("pre-invocation")));
    const fetchImpl = h.options.fetch!;
    h.options.fetch = (async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/api/health")) return fetchImpl(url, init);
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    }) as typeof fetch;
    h.options.requestTimeoutMs = 30;
    expect(await runAntigravityHookCommand(["pre-invocation"], h.options)).toBe(0);
    expect(printed(h)).toEqual({});
    expect(logged(h)?.code).toBe("timeout");
  });

  it("posts stop to the capture route when the agent is fully idle and prints {}", async () => {
    const h = harness(JSON.stringify(payload("stop")));
    expect(await runAntigravityHookCommand(["stop"], h.options)).toBe(0);
    const [post] = posts(h);
    expect(post?.url).toBe(`${BASE}/api/antigravity/capture`);
    expect(post?.body).toEqual({
      session_id: "conv-1",
      cwd: "/work/app",
      transcript_path: TRANSCRIPT,
    });
    expect(printed(h)).toEqual({});
    expect(logged(h)).toMatchObject({ event: "stop", code: "ok" });
  });

  it("sends nothing at stop when fullyIdle is false, not even a health check", async () => {
    for (const extra of [{ fullyIdle: false }, { fullyIdle: undefined }, { fullyIdle: "true" }]) {
      const h = harness(JSON.stringify(payload("stop", extra)));
      expect(await runAntigravityHookCommand(["stop"], h.options)).toBe(0);
      expect(h.calls).toHaveLength(0);
      expect(printed(h)).toEqual({});
    }
  });

  const badInputs: [string, string | null, string][] = [
    ["bad JSON", "{not json", "bad-input"],
    ["a JSON array", "[1]", "bad-input"],
    ["a missing conversation id", JSON.stringify({ cwd: "/x" }), "bad-input"],
    ["no workspace and no cwd", JSON.stringify({ conversationId: "c" }), "bad-input"],
    ["an empty input", "", "no-input"],
  ];
  for (const [name, input, code] of badInputs) {
    for (const event of ["session-start", "pre-invocation", "pre-tool-use", "stop"]) {
      it(`prints {} and logs ${code} on ${name} at ${event}`, async () => {
        const h = harness(input);
        expect(await runAntigravityHookCommand([event], h.options)).toBe(0);
        expect(h.calls).toHaveLength(0);
        expect(printed(h)).toEqual({});
        expect(logged(h)?.code).toBe(code);
      });
    }
  }

  it("prints {} on stop input without a transcript path", async () => {
    const h = harness(JSON.stringify(payload("stop", { transcriptPath: undefined })));
    expect(await runAntigravityHookCommand(["stop"], h.options)).toBe(0);
    expect(h.calls).toHaveLength(0);
    expect(printed(h)).toEqual({});
  });

  it("prints {} when stdin never ends", async () => {
    const h = harness(null);
    h.options.inputTimeoutMs = 30;
    expect(await runAntigravityHookCommand(["pre-invocation"], h.options)).toBe(0);
    expect(printed(h)).toEqual({});
    expect(logged(h)?.code).toBe("no-input");
  });

  const httpFailures: [string, () => Response | Promise<Response>, string][] = [
    ["HTTP 500", () => new Response("boom", { status: 500 }), "http-500"],
    ["HTTP 401", () => Response.json({ error: "Unauthorized" }, { status: 401 }), "http-401"],
    [
      "a network error",
      () => {
        throw new TypeError("fetch failed");
      },
      "network-error",
    ],
    ["a reply that is not JSON", () => new Response("<html>", { status: 200 }), "bad-response"],
  ];
  for (const [name, route, code] of httpFailures) {
    for (const event of ["session-start", "pre-invocation", "pre-tool-use", "stop"]) {
      // A reply body is not read for stop.
      if (code === "bad-response" && event === "stop") continue;
      it(`prints {} and logs ${code} on ${name} at ${event}`, async () => {
        const h = harness(JSON.stringify(payload(event)), { route });
        expect(await runAntigravityHookCommand([event], h.options)).toBe(0);
        expect(printed(h)).toEqual({});
        expect(logged(h)?.code).toBe(code);
      });
    }
  }

  it("starts nothing and prints {} when the web app is turned off", async () => {
    const h = harness(JSON.stringify(payload("session-start")), { up: false, enabled: false });
    expect(await runAntigravityHookCommand(["session-start"], h.options)).toBe(0);
    expect(h.calls).toHaveLength(0);
    expect(h.spawns).toHaveLength(0);
    expect(printed(h)).toEqual({});
    expect(logged(h)?.code).toBe("server-disabled");
  });

  it("prints {} when a dependency throws", async () => {
    const h = harness(JSON.stringify(payload("session-start")), { loadSettingsThrows: true });
    expect(await runAntigravityHookCommand(["session-start"], h.options)).toBe(0);
    expect(printed(h)).toEqual({});
    expect(logged(h)?.code).toBe("error");
  });

  it("exits 0 and prints {} even when the logger throws", async () => {
    const h = harness(JSON.stringify(payload("pre-invocation")));
    h.options.log = () => {
      throw new Error("disk full");
    };
    expect(await runAntigravityHookCommand(["pre-invocation"], h.options)).toBe(0);
    expect(printed(h).injectSteps).toHaveLength(1);
  });

  it("prints {} and logs an unknown event without reading the input", async () => {
    const h = harness(JSON.stringify(payload("stop")));
    expect(await runAntigravityHookCommand(["post-invocation"], h.options)).toBe(0);
    expect(h.calls).toHaveLength(0);
    expect(printed(h)).toEqual({});
    expect(logged(h)).toEqual({ event: "unknown", code: "bad-event" });
    expect(JSON.stringify(h.logs)).not.toContain("post-invocation");
  });

  it("exits 0 and prints {} on an unknown event even when the logger throws", async () => {
    const h = harness(null);
    h.options.log = () => {
      throw new Error("disk full");
    };
    expect(await runAntigravityHookCommand([], h.options)).toBe(0);
    expect(printed(h)).toEqual({});
  });

  it("logs exactly one metadata line without the prompt, the memories or the token", async () => {
    const h = harness(JSON.stringify(payload("pre-invocation")), {
      route: () => Response.json({ systemMessage: "<omms-retrieval>secret memo</omms-retrieval>" }),
    });
    await runAntigravityHookCommand(["pre-invocation"], h.options);
    expect(h.logs).toHaveLength(1);
    const text = JSON.stringify(h.logs);
    expect(text).not.toContain("zebra-42");
    expect(text).not.toContain("secret memo");
    expect(text).not.toContain(TOKEN);
    expect(logged(h)).toMatchObject({ event: "pre-invocation", code: "ok", spawned: false });
    expect(logged(h)?.inputBytes).toBe(
      Buffer.byteLength(JSON.stringify(payload("pre-invocation")))
    );
    expect(logged(h)?.outputBytes).toBe(Buffer.byteLength(h.out[0]!));
  });
});

describe("antigravity-hook plugin self-update", () => {
  it("starts the update once at session-start and still prints {}", async () => {
    const h = harness(JSON.stringify(payload("session-start")));
    let started = 0;
    h.options.selfUpdate = async () => {
      started += 1;
    };
    expect(await runAntigravityHookCommand(["session-start"], h.options)).toBe(0);
    expect(started).toBe(1);
    expect(printed(h)).toEqual({});
    expect(logged(h)).toMatchObject({ event: "session-start", code: "ok" });
  });

  it("does not start the update for pre-invocation, pre-tool-use or stop", async () => {
    for (const event of ["pre-invocation", "pre-tool-use", "stop"]) {
      const h = harness(JSON.stringify(payload(event)));
      let started = 0;
      h.options.selfUpdate = async () => {
        started += 1;
      };
      await runAntigravityHookCommand([event], h.options);
      expect(started).toBe(0);
    }
  });

  it("prints {} and exits 0 when the update check throws", async () => {
    const h = harness(JSON.stringify(payload("session-start")));
    h.options.selfUpdate = () => {
      throw new Error("update broke");
    };
    expect(await runAntigravityHookCommand(["session-start"], h.options)).toBe(0);
    expect(printed(h)).toEqual({});
    expect(logged(h)).toMatchObject({ event: "session-start", code: "ok" });
  });

  it("prints {} and exits 0 when the update check rejects", async () => {
    const h = harness(JSON.stringify(payload("session-start")));
    h.options.selfUpdate = () => Promise.reject(new Error("update broke"));
    expect(await runAntigravityHookCommand(["session-start"], h.options)).toBe(0);
    expect(printed(h)).toEqual({});
  });

  it("never throws from the hook client when the update check fails", async () => {
    for (const selfUpdate of [
      () => {
        throw new Error("update broke");
      },
      () => Promise.reject(new Error("update broke")),
    ]) {
      const h = harness(JSON.stringify(payload("session-start")));
      const result = await runAntigravityHook("session-start", { ...h.options, selfUpdate });
      expect(result.code).toBe("ok");
      expect(printed(h)).toEqual({});
    }
  });

  it("prints {} and exits when the update check hangs", async () => {
    const h = harness(JSON.stringify(payload("session-start")));
    h.options.selfUpdate = () => new Promise<void>(() => undefined);
    h.options.selfUpdateMaxMs = 40;
    const begun = performance.now();
    expect(await runAntigravityHookCommand(["session-start"], h.options)).toBe(0);
    expect(performance.now() - begun).toBeLessThan(2_000);
    expect(printed(h)).toEqual({});
  });

  it("does not wait on the update check when it is already done", async () => {
    const h = harness(JSON.stringify(payload("session-start")));
    h.options.selfUpdate = async () => undefined;
    h.options.selfUpdateMaxMs = 60_000;
    const begun = performance.now();
    await runAntigravityHookCommand(["session-start"], h.options);
    expect(performance.now() - begun).toBeLessThan(2_000);
  });
});
