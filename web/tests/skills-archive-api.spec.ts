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

const rows = [
  {
    name: "s-a",
    path: "/home/u/.agents/skills/s-a/SKILL.md",
    target: "~/.agents/skills/archived/s-a",
  },
  {
    name: "s-b",
    path: "/home/u/.agents/skills/s-b/SKILL.md",
    target: "~/.agents/skills/archived/s-b",
  },
];

it("posts the scope to archive-all as a preview, then with confirm and the previewed paths", async () => {
  const calls = capture();
  const scope = {
    folder: "/home/u/.agents/skills",
    query: "s-",
    range: { bucket: "day" as const, month: null },
  };
  await skillsArchiveApi.archiveAllPreview(scope);
  await skillsArchiveApi.archiveAllConfirm(scope, rows);
  expect(calls).toEqual([
    {
      path: "/api/skills/archive-all",
      method: "POST",
      body: { folder: "/home/u/.agents/skills", query: "s-", days: 30 },
    },
    {
      path: "/api/skills/archive-all",
      method: "POST",
      body: {
        folder: "/home/u/.agents/skills",
        query: "s-",
        days: 30,
        confirm: true,
        skills: rows.map((row) => row.path),
      },
    },
  ]);
});

it("posts the method to auto-archive, then the edited groups and every previewed path", async () => {
  const calls = capture();
  const scope = { range: { bucket: "day" as const, month: null } };
  await skillsArchiveApi.autoArchivePreview(scope, "similarity");
  await skillsArchiveApi.autoArchiveConfirm(scope, "name", [{ name: "cf", skills: rows }], rows);
  expect(calls).toEqual([
    { path: "/api/skills/auto-archive", method: "POST", body: { days: 30, method: "similarity" } },
    {
      path: "/api/skills/auto-archive",
      method: "POST",
      body: {
        days: 30,
        method: "name",
        confirm: true,
        groups: [{ name: "cf", skills: rows.map((row) => row.path) }],
        skills: rows.map((row) => row.path),
      },
    },
  ]);
});

it("posts restore-all as a preview, then with confirm", async () => {
  const calls = capture();
  await skillsArchiveApi.restoreAllPreview();
  await skillsArchiveApi.restoreAllConfirm();
  expect(calls).toEqual([
    { path: "/api/skills/restore-all", method: "POST", body: {} },
    { path: "/api/skills/restore-all", method: "POST", body: { confirm: true } },
  ]);
});
