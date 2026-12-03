import { afterEach, expect, it } from "bun:test";
import { skillsArchiveApi } from "../src/lib/skills-archive-api.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function capture() {
  const calls: { path: string; method?: string; body?: unknown }[] = [];
  Object.assign(globalThis, {
    window: { __OMMS_TOKEN__: "token" },
    fetch: async (path: string, init: RequestInit = {}) => {
      calls.push({
        path,
        method: init.method,
        body: init.body ? JSON.parse(String(init.body)) : undefined,
      });
      return new Response(JSON.stringify({ success: true, code: "ok", data: {} }));
    },
  });
  return calls;
}

it("posts the skill path to the lock and unlock routes", async () => {
  const calls = capture();
  const path = "/home/u/.agents/skills/s-rare/SKILL.md";
  expect((await skillsArchiveApi.lock(path)).ok).toBe(true);
  expect((await skillsArchiveApi.unlock(path)).code).toBe("ok");
  expect(calls).toEqual([
    { path: "/api/skills/lock", method: "POST", body: { skill: path } },
    { path: "/api/skills/unlock", method: "POST", body: { skill: path } },
  ]);
});
