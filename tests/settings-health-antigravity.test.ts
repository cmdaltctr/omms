import { expect, it } from "bun:test";
import { realHealthRows } from "./real-health-rows.js";

const row = (rows: any[], name: string) => rows.find((check) => check.check === name);
const READY_API = {
  memoryModel: "glm-5.3",
  memoryApiUrl: "https://api.invalid/v1",
  memoryApiKey: "antigravity-health-secret",
  memoryProvider: "openai-chat",
};
const snapshot = (ready: boolean) => ({
  effective: {
    "claude-code": { ready: true },
    antigravity: ready
      ? { ready: true }
      : {
          ready: false,
          issues: ["memoryApiUrl is not configured", "memoryApiKey is not configured"],
        },
  },
  claudeFolder: { root: "/home/me/.claude/projects", source: "default", exists: true },
});

it("shows an Antigravity model row and a folder row, tagged with the host", () => {
  const rows = realHealthRows(READY_API, snapshot(true));
  expect(row(rows, "Antigravity model")).toMatchObject({
    status: "pass",
    reason: "Resolved: external API",
    host: "antigravity",
  });
  const folder = row(rows, "Antigravity folder");
  expect(folder.host).toBe("antigravity");
  // The test home has no ~/.gemini folder, so the row warns with the path it checked.
  expect(folder.status).toBe("warn");
  expect(folder.reason).toMatch(/[\\/]\.gemini$/);
  expect(folder.fix).toContain("Start Antigravity once");
  expect(JSON.stringify(rows)).not.toContain("antigravity-health-secret");
});

it("fails the Antigravity model row with the missing settings and the External API fix", () => {
  const model = row(realHealthRows({}, snapshot(false)), "Antigravity model");
  expect(model.status).toBe("fail");
  expect(model.reason).toBe("The external API is missing: API URL, API key.");
  expect(model.fix).toContain("External API card");
});

it("fails, and does not throw, when the snapshot has no Antigravity data", () => {
  const model = row(realHealthRows(READY_API, {}), "Antigravity model");
  expect(model.status).toBe("fail");
  expect(model.reason).toBe("Antigravity model status is unavailable");
});

it("runs an Antigravity model test when its external API is ready", () => {
  const rows = realHealthRows(READY_API, snapshot(true), { testModels: true });
  expect(row(rows, "Antigravity model test")?.host).toBe("antigravity");
  const skipped = realHealthRows(READY_API, snapshot(false), { testModels: true });
  expect(row(skipped, "Antigravity model test")).toBeUndefined();
});
