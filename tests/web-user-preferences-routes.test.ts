import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as configModule from "../src/config.js";
import { initConfig } from "../src/config.js";
import { renderPreferences } from "../src/core/user-preferences/format.js";
import {
  applyLearning,
  supportCount,
  type EvidenceEvent,
} from "../src/core/user-preferences/lifecycle.js";
import { AUTH_HEADER, getOrCreateAuthToken } from "../src/services/auth-token.js";
import { readEvidenceEvents } from "../src/services/user-preferences/store.js";
import { WebAuth } from "../src/services/web-auth.js";
import { userPreferencesPathsForFolder } from "../src/services/user-preferences/paths.js";
import { routeUserPreferences } from "../src/services/user-preferences-routes.js";
import { routeRequest } from "../src/services/web-server/routes.js";
import type { RouteHost } from "../src/services/web-server/route-host.js";

let workspaceDir: string;
let spaceDir: string;

function makeFakeRouteHost(auth?: WebAuth): RouteHost {
  return {
    config: {
      host: "127.0.0.1",
      port: 14747,
      directory: workspaceDir,
      auth,
    },
    loadConfig: async () => ({
      ...configModule,
      getLastGoodGlobalFileConfig: () => ({ storagePath: spaceDir }) as never,
    }),
    serveStaticFile: () => new Response("ok"),
    webControl: async () => null,
    backfillControls: async () =>
      ({
        status: async () => ({}),
        pause: async () => ({}),
        resume: async () => ({}),
        runNow: async () => ({}),
      }) as never,
    importJobs: async () =>
      ({
        current: () => null,
        start: async () => ({}),
        cancel: () => ({}),
      }) as never,
    importer: {
      api: async () =>
        ({
          startRecordPast: async () => ({}),
          testExternalApi: async () => ({ ok: true, model: "m" }),
        }) as never,
      models: async () => ({ listSettingsModels: async () => null }) as never,
      health: async () => ({ runSettingsHealth: async () => ({}) }) as never,
      claudeHook: async () => ({}) as never,
      antigravityHook: async () => ({}) as never,
    },
  };
}

beforeEach(() => {
  workspaceDir = mkdtempSync(join(tmpdir(), "omms-up-routes-ws-"));
  spaceDir = mkdtempSync(join(tmpdir(), "omms-up-routes-space-"));
  mkdirSync(workspaceDir, { recursive: true });
  initConfig(workspaceDir);
});

afterEach(() => {
  rmSync(workspaceDir, { recursive: true, force: true });
  rmSync(spaceDir, { recursive: true, force: true });
});

describe("user preferences routes (7.1)", () => {
  it("ignores paths outside /api/user-preferences", async () => {
    const paths = userPreferencesPathsForFolder(spaceDir);
    const res = await routeUserPreferences(
      "/api/memories",
      "GET",
      async () => ({}),
      workspaceDir,
      configModule,
      { paths }
    );
    expect(res).toBeUndefined();
  });

  it("serves GET /api/user-preferences without creating files when none exist", async () => {
    const paths = userPreferencesPathsForFolder(spaceDir);
    const res = await routeUserPreferences(
      "/api/user-preferences",
      "GET",
      async () => ({}),
      workspaceDir,
      configModule,
      { paths }
    );
    expect(res?.status).toBe(200);
    expect(res?.body).toMatchObject({
      success: true,
      data: {
        path: paths.preferencesPath,
        exists: false,
        items: [],
      },
    });
    expect(existsSync(paths.preferencesPath)).toBe(false);
    expect(existsSync(paths.evidencePath)).toBe(false);
  });

  it("enforces the same token and Basic Auth access checks as /api/user-profile/item", async () => {
    const host = makeFakeRouteHost();
    const unauthPref = await routeRequest(
      host,
      new Request("http://127.0.0.1:14747/api/user-preferences/items/p1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retire" }),
      }),
      "127.0.0.1"
    );
    const unauthProfile = await routeRequest(
      host,
      new Request("http://127.0.0.1:14747/api/user-profile/item", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "preferences", index: 0, action: "delete" }),
      }),
      "127.0.0.1"
    );
    expect(unauthPref.status).toBe(401);
    expect(unauthPref.status).toBe(unauthProfile.status);
    expect(await unauthPref.json()).toEqual(await unauthProfile.json());

    // With Basic Auth enabled, missing credentials or session cookie is also refused identically.
    const guard = new WebAuth({ username: "admin", password: "secret-password" });
    const guardedHost = makeFakeRouteHost(guard);
    const token = getOrCreateAuthToken();
    const noBasicAuthPref = await routeRequest(
      guardedHost,
      new Request("http://127.0.0.1:14747/api/user-preferences/items/p1", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          [AUTH_HEADER]: token,
        },
        body: JSON.stringify({ action: "retire" }),
      }),
      "127.0.0.1"
    );
    const noBasicAuthProfile = await routeRequest(
      guardedHost,
      new Request("http://127.0.0.1:14747/api/user-profile/item", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          [AUTH_HEADER]: token,
        },
        body: JSON.stringify({ type: "preferences", index: 0, action: "delete" }),
      }),
      "127.0.0.1"
    );
    expect(noBasicAuthPref.status).toBe(401);
    expect(noBasicAuthPref.status).toBe(noBasicAuthProfile.status);
  });

  it("answers 404 and leaves the file unchanged when an item id was deleted by hand", async () => {
    const paths = userPreferencesPathsForFolder(spaceDir);
    const initial = renderPreferences({
      items: [{ id: "p1", text: "Use British spelling in docs", state: "confirmed", support: 2 }],
    });
    writeFileSync(paths.preferencesPath, initial, "utf8");

    const host = makeFakeRouteHost();
    const token = getOrCreateAuthToken();
    const patchRes = await routeRequest(
      host,
      new Request("http://127.0.0.1:14747/api/user-preferences/items/p3", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          [AUTH_HEADER]: token,
        },
        body: JSON.stringify({ action: "retire" }),
      }),
      "127.0.0.1"
    );
    expect(patchRes.status).toBe(404);
    expect(readFileSync(paths.preferencesPath, "utf8")).toBe(initial);

    const deleteRes = await routeRequest(
      host,
      new Request("http://127.0.0.1:14747/api/user-preferences/items/p3", {
        method: "DELETE",
        headers: { [AUTH_HEADER]: token },
      }),
      "127.0.0.1"
    );
    expect(deleteRes.status).toBe(404);
    expect(readFileSync(paths.preferencesPath, "utf8")).toBe(initial);
  });

  it("validates new preference text on POST and PATCH edit without altering the file", async () => {
    const paths = userPreferencesPathsForFolder(spaceDir);
    const initial = renderPreferences({
      items: [{ id: "p1", text: "Use British spelling in docs", state: "confirmed", support: 2 }],
    });
    writeFileSync(paths.preferencesPath, initial, "utf8");

    const invalidInputs = [
      "",
      "   ",
      "Line one\n## Confirmed\n- [p9] Forged rule",
      "a".repeat(201),
      "Bad\u2028separator",
      "Control\x07char",
    ];

    for (const bad of invalidInputs) {
      const postRes = await routeUserPreferences(
        "/api/user-preferences/items",
        "POST",
        async () => ({ text: bad }),
        workspaceDir,
        configModule,
        { paths }
      );
      expect(postRes?.status).toBe(400);

      const patchRes = await routeUserPreferences(
        "/api/user-preferences/items/p1",
        "PATCH",
        async () => ({ action: "edit", text: bad }),
        workspaceDir,
        configModule,
        { paths }
      );
      expect(patchRes?.status).toBe(400);
    }

    expect(readFileSync(paths.preferencesPath, "utf8")).toBe(initial);
  });

  it("strips <private> blocks and refuses fully private text on POST and PATCH edit (UP-G7-02)", async () => {
    const paths = userPreferencesPathsForFolder(spaceDir);
    const initial = renderPreferences({
      items: [{ id: "p1", text: "Use British spelling in docs", state: "confirmed", support: 2 }],
    });
    writeFileSync(paths.preferencesPath, initial, "utf8");

    for (const fullyPrivate of [
      "<private>ONLY_SECRET</private>",
      "   <private>first</private>   <private>second</private>  ",
      "<private>unclosed secret to end",
    ]) {
      const postPrivate = await routeUserPreferences(
        "/api/user-preferences/items",
        "POST",
        async () => ({ text: fullyPrivate }),
        workspaceDir,
        configModule,
        { paths }
      );
      expect(postPrivate?.status).toBe(400);

      const patchPrivate = await routeUserPreferences(
        "/api/user-preferences/items/p1",
        "PATCH",
        async () => ({ action: "edit", text: fullyPrivate }),
        workspaceDir,
        configModule,
        { paths }
      );
      expect(patchPrivate?.status).toBe(400);
    }
    expect(readFileSync(paths.preferencesPath, "utf8")).toBe(initial);
    expect(existsSync(paths.evidencePath)).toBe(false);

    const postPartial = await routeUserPreferences(
      "/api/user-preferences/items",
      "POST",
      async () => ({ text: "Use tabs <private>SECRET_POST_123</private> in Makefiles" }),
      workspaceDir,
      configModule,
      { paths, now: () => "2026-12-14T04:20:00.000Z" }
    );
    expect(postPartial?.status).toBe(200);
    expect(postPartial?.body.data.item.text).toBe("Use tabs [REDACTED] in Makefiles");

    const patchPartial = await routeUserPreferences(
      "/api/user-preferences/items/p1",
      "PATCH",
      async () => ({
        action: "edit",
        text: "Use British spelling <private>SECRET_EDIT_456</private>",
      }),
      workspaceDir,
      configModule,
      { paths, now: () => "2026-12-14T04:21:00.000Z" }
    );
    expect(patchPartial?.status).toBe(200);
    expect(patchPartial?.body.data.item.text).toBe("Use British spelling [REDACTED]");

    const storedMd = readFileSync(paths.preferencesPath, "utf8");
    const storedEvidence = readFileSync(paths.evidencePath, "utf8");
    expect(storedMd).not.toContain("SECRET_POST_123");
    expect(storedMd).not.toContain("SECRET_EDIT_456");
    expect(storedMd).not.toContain("<private>");
    expect(storedEvidence).not.toContain("SECRET_POST_123");
    expect(storedEvidence).not.toContain("SECRET_EDIT_456");
    expect(storedEvidence).not.toContain("<private>");
  });
});

describe("user preferences actions (7.2)", () => {
  it("adds a confirmed item skipping used evidence ids and records a manual event without support", async () => {
    const paths = userPreferencesPathsForFolder(spaceDir);
    const oldEvidence: EvidenceEvent = {
      at: "2026-12-01T00:00:00.000Z",
      itemId: "p4",
      kind: "support",
      sessionId: "s1",
      projectPath: "/repo",
      changedFiles: ["a.ts"],
      text: "Old deleted item",
    };
    writeFileSync(paths.evidencePath, `${JSON.stringify(oldEvidence)}\n`, "utf8");

    const added = await routeUserPreferences(
      "/api/user-preferences/items",
      "POST",
      async () => ({ text: "  Always add a Tested with line  " }),
      workspaceDir,
      configModule,
      { paths, now: () => "2026-12-14T04:00:00.000Z" }
    );
    expect(added?.status).toBe(200);
    expect(added?.body).toMatchObject({
      success: true,
      data: {
        item: {
          id: "p5",
          text: "Always add a Tested with line",
          state: "confirmed",
          support: 0,
        },
      },
    });

    const events = readEvidenceEvents(paths.evidencePath).filter((e) => e.itemId === "p5");
    expect(events).toEqual([
      {
        at: "2026-12-14T04:00:00.000Z",
        itemId: "p5",
        kind: "manual",
        action: "add",
        sessionId: "",
        projectPath: "",
        changedFiles: [],
        text: "Always add a Tested with line",
      },
    ]);
    expect(supportCount("p5", events)).toBe(0);
  });

  it("edits text keeping id, state and support, and confirms a candidate without adding support", async () => {
    const paths = userPreferencesPathsForFolder(spaceDir);
    writeFileSync(
      paths.preferencesPath,
      renderPreferences({
        items: [{ id: "p2", text: "Prefer concise comments", state: "candidate", support: 1 }],
      }),
      "utf8"
    );
    const initialSupport: EvidenceEvent = {
      at: "2026-12-10T00:00:00.000Z",
      itemId: "p2",
      kind: "support",
      sessionId: "s1",
      projectPath: "/repo-a",
      changedFiles: ["a.ts"],
      text: "Prefer concise comments",
    };
    writeFileSync(paths.evidencePath, `${JSON.stringify(initialSupport)}\n`, "utf8");

    const edited = await routeUserPreferences(
      "/api/user-preferences/items/p2",
      "PATCH",
      async () => ({ action: "edit", text: "Prefer short British English comments" }),
      workspaceDir,
      configModule,
      { paths, now: () => "2026-12-14T04:01:00.000Z" }
    );
    expect(edited?.status).toBe(200);
    expect(edited?.body.data.item).toMatchObject({
      id: "p2",
      text: "Prefer short British English comments",
      state: "candidate",
      support: 1,
    });

    // A second session supporting a candidate that also has manual edit events must still need 2 real support sessions, not 1 + manual.
    const eventsAfterEdit = readEvidenceEvents(paths.evidencePath);
    expect(supportCount("p2", eventsAfterEdit)).toBe(1);
    const checkLearning = applyLearning(
      {
        items: [
          {
            id: "p2",
            text: "Prefer short British English comments",
            state: "candidate",
            support: 1,
          },
        ],
      },
      eventsAfterEdit,
      [],
      { sessionId: "s2", projectPath: "/repo-b", changedFiles: [], at: "2026-12-14T04:01:30.000Z" },
      { confirmAfter: 2 }
    );
    expect(checkLearning.file.items[0]?.state).toBe("candidate");

    const confirmed = await routeUserPreferences(
      "/api/user-preferences/items/p2",
      "PATCH",
      async () => ({ action: "confirm" }),
      workspaceDir,
      configModule,
      { paths, now: () => "2026-12-14T04:02:00.000Z" }
    );
    expect(confirmed?.status).toBe(200);
    expect(confirmed?.body.data.item).toMatchObject({
      id: "p2",
      state: "confirmed",
      support: 1,
    });

    const events = readEvidenceEvents(paths.evidencePath);
    expect(
      events
        .filter((e) => e.kind === "manual")
        .map((e) => ({ action: e.action, projectPath: e.projectPath }))
    ).toEqual([
      { action: "edit", projectPath: "" },
      { action: "confirm", projectPath: "" },
    ]);
    expect(supportCount("p2", events)).toBe(1);
  });

  it("retires recording previousState and restores hand-promoted confirmed items, candidates and legacy events", async () => {
    const paths = userPreferencesPathsForFolder(spaceDir);
    // p1: hand-promoted confirmed item (no confirm event in evidence), then retired by learning step with previousState: "confirmed"
    // p2: candidate retired manually through the web route
    // p3: legacy retired item without previousState on its contradict event, but with an earlier confirm event
    // p4: legacy retired item without previousState and without any confirm event
    writeFileSync(
      paths.preferencesPath,
      renderPreferences({
        items: [
          { id: "p1", text: "Hand-moved confirmed rule", state: "retired", support: 1 },
          { id: "p2", text: "Candidate rule", state: "candidate", support: 1 },
          { id: "p3", text: "Legacy confirmed rule", state: "retired", support: 2 },
          { id: "p4", text: "Legacy candidate rule", state: "retired", support: 1 },
        ],
      }),
      "utf8"
    );
    const seedEvidence: EvidenceEvent[] = [
      {
        at: "2026-12-12T00:00:00.000Z",
        itemId: "p1",
        kind: "contradict",
        previousState: "confirmed",
        sessionId: "s9",
        projectPath: "/repo",
        changedFiles: [],
        text: "Hand-moved confirmed rule",
      },
      {
        at: "2026-12-10T00:00:00.000Z",
        itemId: "p3",
        kind: "confirm",
        sessionId: "s2",
        projectPath: "/repo",
        changedFiles: [],
        text: "Legacy confirmed rule",
      },
      {
        at: "2026-12-11T00:00:00.000Z",
        itemId: "p3",
        kind: "contradict",
        sessionId: "s3",
        projectPath: "/repo",
        changedFiles: [],
        text: "Legacy confirmed rule",
      },
      {
        at: "2026-12-11T00:00:00.000Z",
        itemId: "p4",
        kind: "contradict",
        sessionId: "s4",
        projectPath: "/repo",
        changedFiles: [],
        text: "Legacy candidate rule",
      },
    ];
    writeFileSync(
      paths.evidencePath,
      `${seedEvidence.map((e) => JSON.stringify(e)).join("\n")}\n`,
      "utf8"
    );

    // Restore p1 (hand-promoted confirmed rule with no confirm event, using previousState from contradict)
    const restoredP1 = await routeUserPreferences(
      "/api/user-preferences/items/p1",
      "PATCH",
      async () => ({ action: "restore" }),
      workspaceDir,
      configModule,
      { paths, now: () => "2026-12-14T04:10:00.000Z" }
    );
    expect(restoredP1?.status).toBe(200);
    expect(restoredP1?.body.data.item.state).toBe("confirmed");

    // Retire p1 manually (records previousState: "confirmed") and restore it again
    const retiredP1 = await routeUserPreferences(
      "/api/user-preferences/items/p1",
      "PATCH",
      async () => ({ action: "retire" }),
      workspaceDir,
      configModule,
      { paths, now: () => "2026-12-14T04:11:00.000Z" }
    );
    expect(retiredP1?.status).toBe(200);
    expect(retiredP1?.body.data.item.state).toBe("retired");
    const retireEventP1 = readEvidenceEvents(paths.evidencePath)
      .filter((e) => e.itemId === "p1" && e.kind === "manual" && e.action === "retire")
      .at(-1);
    expect(retireEventP1).toMatchObject({
      kind: "manual",
      action: "retire",
      previousState: "confirmed",
      projectPath: "",
    });

    const restoredP1Again = await routeUserPreferences(
      "/api/user-preferences/items/p1",
      "PATCH",
      async () => ({ action: "restore" }),
      workspaceDir,
      configModule,
      { paths, now: () => "2026-12-14T04:12:00.000Z" }
    );
    expect(restoredP1Again?.body.data.item.state).toBe("confirmed");

    // Retire p2 (candidate -> records previousState: "candidate") and restore it -> candidate
    const retiredP2 = await routeUserPreferences(
      "/api/user-preferences/items/p2",
      "PATCH",
      async () => ({ action: "retire" }),
      workspaceDir,
      configModule,
      { paths, now: () => "2026-12-14T04:13:00.000Z" }
    );
    expect(retiredP2?.status).toBe(200);
    expect(retiredP2?.body.data.item.state).toBe("retired");

    const restoredP2 = await routeUserPreferences(
      "/api/user-preferences/items/p2",
      "PATCH",
      async () => ({ action: "restore" }),
      workspaceDir,
      configModule,
      { paths, now: () => "2026-12-14T04:14:00.000Z" }
    );
    expect(restoredP2?.status).toBe(200);
    expect(restoredP2?.body.data.item.state).toBe("candidate");

    // Legacy fallback when previousState is absent
    const restoredP3 = await routeUserPreferences(
      "/api/user-preferences/items/p3",
      "PATCH",
      async () => ({ action: "restore" }),
      workspaceDir,
      configModule,
      { paths, now: () => "2026-12-14T04:15:00.000Z" }
    );
    expect(restoredP3?.body.data.item.state).toBe("confirmed");

    const restoredP4 = await routeUserPreferences(
      "/api/user-preferences/items/p4",
      "PATCH",
      async () => ({ action: "restore" }),
      workspaceDir,
      configModule,
      { paths, now: () => "2026-12-14T04:16:00.000Z" }
    );
    expect(restoredP4?.body.data.item.state).toBe("candidate");
  });

  it("deletes an item line and removes its evidence while preserving other items", async () => {
    const paths = userPreferencesPathsForFolder(spaceDir);
    writeFileSync(
      paths.preferencesPath,
      renderPreferences({
        items: [
          { id: "p1", text: "Keep this rule", state: "confirmed", support: 2 },
          { id: "p2", text: "Delete this rule", state: "candidate", support: 1 },
        ],
      }),
      "utf8"
    );
    const seedEvidence: EvidenceEvent[] = [
      {
        at: "2026-12-10T00:00:00.000Z",
        itemId: "p1",
        kind: "support",
        sessionId: "s1",
        projectPath: "/repo",
        changedFiles: [],
        text: "Keep this rule",
      },
      {
        at: "2026-12-10T00:00:00.000Z",
        itemId: "p2",
        kind: "support",
        sessionId: "s1",
        projectPath: "/repo",
        changedFiles: [],
        text: "Delete this rule",
      },
    ];
    writeFileSync(
      paths.evidencePath,
      `${seedEvidence.map((e) => JSON.stringify(e)).join("\n")}\n`,
      "utf8"
    );

    const deleted = await routeUserPreferences(
      "/api/user-preferences/items/p2",
      "DELETE",
      async () => ({}),
      workspaceDir,
      configModule,
      { paths }
    );
    expect(deleted?.status).toBe(200);
    expect(deleted?.body).toMatchObject({ success: true, data: { deleted: "p2" } });

    const remainingGet = await routeUserPreferences(
      "/api/user-preferences",
      "GET",
      async () => ({}),
      workspaceDir,
      configModule,
      { paths }
    );
    expect(remainingGet?.body.data.items.map((i: { id: string }) => i.id)).toEqual(["p1"]);
    expect(readEvidenceEvents(paths.evidencePath).map((e) => e.itemId)).toEqual(["p1"]);
  });

  it("refuses stale mutations after a space switch with 409 space-mismatch and leaves both spaces unchanged", async () => {
    const workDir = join(spaceDir, "work");
    const personalDir = join(spaceDir, "personal");
    mkdirSync(workDir, { recursive: true });
    mkdirSync(personalDir, { recursive: true });

    const workPaths = userPreferencesPathsForFolder(workDir, "work");
    const personalPaths = userPreferencesPathsForFolder(personalDir, "personal");

    const workMd = renderPreferences({
      items: [{ id: "p1", text: "Work rule one", state: "confirmed", support: 2 }],
    });
    const personalMd = renderPreferences({
      items: [{ id: "p1", text: "Personal rule one", state: "confirmed", support: 2 }],
    });
    const workEv = `${JSON.stringify({
      at: "2026-12-10T00:00:00.000Z",
      itemId: "p1",
      kind: "support",
      sessionId: "sw1",
      projectPath: "/work",
      changedFiles: [],
      text: "Work rule one",
    } satisfies EvidenceEvent)}\n`;
    const personalEv = `${JSON.stringify({
      at: "2026-12-10T00:00:00.000Z",
      itemId: "p1",
      kind: "support",
      sessionId: "sp1",
      projectPath: "/personal",
      changedFiles: [],
      text: "Personal rule one",
    } satisfies EvidenceEvent)}\n`;

    writeFileSync(workPaths.preferencesPath, workMd, "utf8");
    writeFileSync(workPaths.evidencePath, workEv, "utf8");
    writeFileSync(personalPaths.preferencesPath, personalMd, "utf8");
    writeFileSync(personalPaths.evidencePath, personalEv, "utf8");

    // Active space switched to "personal", while the browser view still holds spaceId "work".
    const stalePost = await routeUserPreferences(
      "/api/user-preferences/items",
      "POST",
      async () => ({ text: "New rule from stale Work tab", spaceId: "work" }),
      workspaceDir,
      configModule,
      { paths: personalPaths }
    );
    expect(stalePost?.status).toBe(409);
    expect(stalePost?.body).toMatchObject({ success: false, code: "space-mismatch" });

    for (const body of [
      { action: "edit", text: "Edited from stale Work tab", spaceId: "work" },
      { action: "retire", spaceId: "work" },
    ]) {
      const stalePatch = await routeUserPreferences(
        "/api/user-preferences/items/p1",
        "PATCH",
        async () => body,
        workspaceDir,
        configModule,
        { paths: personalPaths }
      );
      expect(stalePatch?.status).toBe(409);
      expect(stalePatch?.body).toMatchObject({ success: false, code: "space-mismatch" });
    }

    const staleDelete = await routeUserPreferences(
      "/api/user-preferences/items/p1",
      "DELETE",
      async () => ({ spaceId: "work" }),
      workspaceDir,
      configModule,
      { paths: personalPaths }
    );
    expect(staleDelete?.status).toBe(409);
    expect(staleDelete?.body).toMatchObject({ success: false, code: "space-mismatch" });

    // Also check through routeRequest with an HTTP DELETE carrying a JSON spaceId body
    // against Default ("default") when the request expects "work".
    const defaultPaths = userPreferencesPathsForFolder(spaceDir);
    writeFileSync(defaultPaths.preferencesPath, personalMd, "utf8");
    writeFileSync(defaultPaths.evidencePath, personalEv, "utf8");
    const host = makeFakeRouteHost();
    const token = getOrCreateAuthToken();
    const httpStaleDelete = await routeRequest(
      host,
      new Request("http://127.0.0.1:14747/api/user-preferences/items/p1", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          [AUTH_HEADER]: token,
        },
        body: JSON.stringify({ spaceId: "work" }),
      }),
      "127.0.0.1"
    );
    expect(httpStaleDelete.status).toBe(409);
    expect(await httpStaleDelete.json()).toMatchObject({
      success: false,
      code: "space-mismatch",
    });

    // Invalid non-string or blank spaceId is rejected with 400 invalid-space.
    const invalidSpace = await routeUserPreferences(
      "/api/user-preferences/items/p1",
      "DELETE",
      async () => ({ spaceId: "" }),
      workspaceDir,
      configModule,
      { paths: personalPaths }
    );
    expect(invalidSpace?.status).toBe(400);
    expect(invalidSpace?.body).toMatchObject({ success: false, code: "invalid-space" });

    // Neither space was modified.
    expect(readFileSync(workPaths.preferencesPath, "utf8")).toBe(workMd);
    expect(readFileSync(workPaths.evidencePath, "utf8")).toBe(workEv);
    expect(readFileSync(personalPaths.preferencesPath, "utf8")).toBe(personalMd);
    expect(readFileSync(personalPaths.evidencePath, "utf8")).toBe(personalEv);
    expect(readFileSync(defaultPaths.preferencesPath, "utf8")).toBe(personalMd);
    expect(readFileSync(defaultPaths.evidencePath, "utf8")).toBe(personalEv);
  });
});
