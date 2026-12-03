import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { UserProfileWorkflow } from "../src/services/user-profile/types.js";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

mock.module("../src/services/logger.js", () => ({ log: () => {} }));

const SAMPLE_WORKFLOW: UserProfileWorkflow = {
  description: "Implement an OpenSpec change end to end in a dedicated worktree",
  steps: [
    "Verify worktree root, branch and worktree list",
    "Write failing tests and prove they fail on the broken code",
    "Run bun run ci:local and read the real exit line",
    "Ask the user before commit and push",
  ],
  confidence: 0.57,
  frequency: 484,
  evidence: [],
  lastSeen: 1_700_000_000_000,
  pendingValidation: false,
};

const INELIGIBLE_WORKFLOW: UserProfileWorkflow = {
  description: "Unvalidated scratch routine",
  steps: ["One", "Two", "Three"],
  confidence: 0.5,
  frequency: 10,
  evidence: [],
  lastSeen: 1_700_000_000_000,
  pendingValidation: true,
};

describe("web skill workflow routes", () => {
  let baseDir: string;
  let skillsDir: string;
  let savedConfig: Record<string, unknown>;

  beforeEach(async () => {
    baseDir = mkdtempSync(join(tmpdir(), "web-skill-wf-"));
    skillsDir = join(baseDir, "skills");
    mkdirSync(join(skillsDir, "openspec-apply-change"), { recursive: true });
    writeFileSync(
      join(skillsDir, "openspec-apply-change", "SKILL.md"),
      "---\nname: openspec-apply-change\ndescription: Implement tasks from an OpenSpec change\n---\n"
    );
    const { CONFIG } = await import("../src/config.js");
    savedConfig = {
      storagePath: CONFIG.storagePath,
      skillStoragePath: CONFIG.skillStoragePath,
      skillLearning: CONFIG.skillLearning,
      skillFolders: CONFIG.skillFolders,
      userEmailOverride: CONFIG.userEmailOverride,
      memoryApiUrl: CONFIG.memoryApiUrl,
      memoryApiKey: CONFIG.memoryApiKey,
      memoryModel: CONFIG.memoryModel,
    };
    Object.assign(CONFIG, {
      storagePath: baseDir,
      skillStoragePath: baseDir,
      skillLearning: false,
      skillFolders: [skillsDir],
      userEmailOverride: "dev@example.com",
      memoryApiUrl: undefined,
      memoryApiKey: undefined,
      memoryModel: undefined,
    });
    const { clearSkillIndexCache } = await import("../src/services/skill-learning/skill-index.js");
    clearSkillIndexCache();
  });

  afterEach(async () => {
    const { CONFIG } = await import("../src/config.js");
    Object.assign(CONFIG, savedConfig);
    await cleanupTursoTestDirectory(baseDir);
  });

  async function callRoute(
    method: "GET" | "POST",
    pathWithQuery: string,
    body: Record<string, unknown> = {}
  ) {
    const { routeSkills } = await import("../src/services/skill-routes.js");
    const configModule = await import("../src/config.js");
    const url = new URL(`http://127.0.0.1:4747${pathWithQuery}`);
    return routeSkills(url.pathname, method, url, async () => body, {
      cwd: baseDir,
      configModule: {
        CONFIG: configModule.CONFIG,
        refreshConfigIfChanged: () => {},
      },
      startRecordPast: async () => ({ id: "job-1" }),
    });
  }

  async function seedProfile(workflows: UserProfileWorkflow[]) {
    const { openProfileDb, USER_PROFILES_DB_NAME } =
      await import("../src/services/storage/profiles/connection.js");
    const { createProfileTables, createProfile } =
      await import("../src/services/storage/profiles/profiles.js");
    const db = await openProfileDb(join(baseDir, USER_PROFILES_DB_NAME));
    await createProfileTables(db);
    await createProfile(
      db,
      "dev@example.com",
      "Dev",
      "Dev",
      "dev@example.com",
      { preferences: [], patterns: [], workflows },
      10
    );
  }

  it("returns empty list without creating user-profiles.db when missing", async () => {
    const res = await callRoute("GET", "/api/skills/workflows");
    expect(res?.status).toBe(200);
    expect(res?.body).toMatchObject({ success: true, code: "ok" });
    expect((res?.body as any).data.workflows).toEqual([]);
    expect(existsSync(join(baseDir, "user-profiles.db"))).toBe(false);
  });

  it("lists workflows, previews without saving, promotes offline, and maps error statuses", async () => {
    await seedProfile([SAMPLE_WORKFLOW, INELIGIBLE_WORKFLOW]);

    const listed = await callRoute("GET", "/api/skills/workflows?includeIneligible=true");
    expect(listed?.status).toBe(200);
    const workflows = (listed?.body as any).data.workflows;
    expect(workflows).toHaveLength(2);
    const topId = workflows[0].id as string;

    // Preview does not create skills.db.
    const preview = await callRoute("POST", "/api/skills/workflows/preview", {
      workflow: topId,
      folder: skillsDir,
      maxRetries: 4,
    });
    expect(preview?.status).toBe(200);
    expect((preview?.body as any).data.content).toContain("Max retries: 4");
    expect(existsSync(join(baseDir, "skills.db"))).toBe(false);

    // Promote offline creates a pending proposal in skills.db.
    const promoted = await callRoute("POST", "/api/skills/workflows/promote", {
      workflow: topId,
      folder: skillsDir,
      name: "openspec-worktree-loop",
      maxRetries: 3,
    });
    expect(promoted?.status).toBe(200);
    expect((promoted?.body as any).code).toBe("proposed");
    expect((promoted?.body as any).data.proposal.draftedBy).toBe("workflow");

    // Ineligible workflow without opt-in returns 409 ineligible.
    const ineligible = await callRoute("POST", "/api/skills/workflows/promote", {
      workflow: workflows[1].id,
      folder: skillsDir,
    });
    expect(ineligible?.status).toBe(409);
    expect((ineligible?.body as any).code).toBe("ineligible");

    // useModel without External API returns 409 not-configured.
    const unconfigured = await callRoute("POST", "/api/skills/workflows/promote", {
      workflow: topId,
      folder: skillsDir,
      name: "another-loop",
      useModel: true,
    });
    expect(unconfigured?.status).toBe(409);
    expect((unconfigured?.body as any).code).toBe("not-configured");

    // Missing workflow returns 404.
    const missing = await callRoute("POST", "/api/skills/workflows/promote", {
      workflow: "wf_missing00000",
      folder: skillsDir,
    });
    expect(missing?.status).toBe(404);

    // Invalid maxRetries returns 400.
    const badRetries = await callRoute("POST", "/api/skills/workflows/preview", {
      workflow: topId,
      folder: skillsDir,
      maxRetries: 99,
    });
    expect(badRetries?.status).toBe(400);

    // Invalid name and non-watched path traversal return 400.
    const badName = await callRoute("POST", "/api/skills/workflows/promote", {
      workflow: topId,
      folder: skillsDir,
      name: "../evil",
    });
    expect(badName?.status).toBe(400);
    expect((badName?.body as any).code).toBe("invalid-name");

    const badFolder = await callRoute("POST", "/api/skills/workflows/promote", {
      workflow: topId,
      folder: join(baseDir, "..", "outside"),
      name: "safe-loop",
    });
    expect(badFolder?.status).toBe(400);
    expect((badFolder?.body as any).code).toBe("not-watched");
  });
});
