import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SkillIndex } from "../src/services/skill-learning/skill-index.js";
import type { SkillProposalRow } from "../src/services/storage/skills/proposals.js";
import type { UserProfileWorkflow } from "../src/services/user-profile/types.js";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

const OWNER_OPENSPEC_WORKFLOW: UserProfileWorkflow = {
  description: "Implement an OpenSpec change end to end in a dedicated worktree",
  steps: [
    "Verify worktree root, branch and worktree list",
    "Read AGENTS.md and the change's proposal, design, tasks and specs",
    "Install dependencies with frozen lockfile in the worktree",
    "Write failing tests and prove they fail on the broken code",
    "Implement the change per host with parallel subagents on non-colliding files",
    "Run isolated test files and tick tasks only after checks pass",
    "Run approved live checks in a scratch HOME with own port and store",
    "Run bun run ci:local and read the real exit line",
    "Ask the user before commit and push",
    "Open one PR pinned to the tested commit and merge only on the user's word",
    "Remove the worktree and branch after merge, copying out gitignored files first",
  ],
  confidence: 0.57,
  frequency: 484,
  evidence: ["e1"],
  lastSeen: 1_700_000_000_000,
  pendingValidation: false,
};

const EMPTY_INDEX: SkillIndex = { folders: [], entries: [] };

const OPENSPEC_INDEX: SkillIndex = {
  folders: ["/skills"],
  entries: [
    {
      name: "openspec-propose",
      path: "/skills/openspec-propose/SKILL.md",
      folder: "/skills",
      description: "Propose a new OpenSpec change",
    },
    {
      name: "openspec-apply-change",
      path: "/skills/openspec-apply-change/SKILL.md",
      folder: "/skills",
      description: "Implement tasks from an OpenSpec change",
    },
    {
      name: "openspec-verify-change",
      path: "/skills/openspec-verify-change/SKILL.md",
      folder: "/skills",
      description: "Verify implementation matches OpenSpec change artifacts",
    },
    {
      name: "s-handoff",
      path: "/skills/s-handoff/SKILL.md",
      folder: "/skills",
      description: "Generate a handoff prompt for the next session",
    },
    {
      name: "unrelated-cooking",
      path: "/skills/unrelated-cooking/SKILL.md",
      folder: "/skills",
      description: "Bake sourdough bread",
    },
  ],
};

describe("workflow ranking", () => {
  it("computes a stable deterministic workflow id regardless of extra whitespace", async () => {
    const { workflowId } = await import("../src/services/skill-learning/workflow-ranking.js");
    const a = workflowId(OWNER_OPENSPEC_WORKFLOW);
    const b = workflowId({
      ...OWNER_OPENSPEC_WORKFLOW,
      description: "  Implement an OpenSpec change   end to end in a dedicated worktree  ",
      steps: OWNER_OPENSPEC_WORKFLOW.steps.map((s) => `  ${s}  `),
    });
    expect(a).toMatch(/^wf_[0-9a-f]{12}$/);
    expect(b).toBe(a);
  });

  it("filters ineligible workflows and ranks validated workflows by readiness score", async () => {
    const { rankPromotableWorkflows } =
      await import("../src/services/skill-learning/workflow-ranking.js");
    const smallValid: UserProfileWorkflow = {
      description: "Run release check and tag version",
      steps: ["Run checks", "Tag commit", "Verify tarball"],
      confidence: 0.4,
      frequency: 4,
      evidence: [],
      lastSeen: 1_700_000_000_000,
    };
    const pendingWf: UserProfileWorkflow = {
      description: "Unvalidated draft workflow",
      steps: ["One", "Two", "Three", "Four"],
      confidence: 0.9,
      frequency: 50,
      evidence: [],
      lastSeen: 1_700_000_000_000,
      pendingValidation: true,
    };
    const tooShort: UserProfileWorkflow = {
      description: "Two step routine",
      steps: ["One", "Two"],
      confidence: 0.8,
      frequency: 12,
      evidence: [],
      lastSeen: 1_700_000_000_000,
    };
    const lowFreq: UserProfileWorkflow = {
      description: "Once seen workflow",
      steps: ["One", "Two", "Three"],
      confidence: 0.7,
      frequency: 1,
      evidence: [],
      lastSeen: 1_700_000_000_000,
    };

    const defaultList = rankPromotableWorkflows(
      [smallValid, pendingWf, tooShort, lowFreq, OWNER_OPENSPEC_WORKFLOW],
      OPENSPEC_INDEX
    );
    expect(defaultList.map((w) => w.description)).toEqual([
      OWNER_OPENSPEC_WORKFLOW.description,
      smallValid.description,
    ]);
    expect(defaultList[0]!.eligible).toBe(true);
    expect(defaultList[0]!.readinessScore).toBeGreaterThan(defaultList[1]!.readinessScore);
    expect(defaultList[0]!.readinessScore).toBeLessThanOrEqual(1);
    expect(defaultList[0]!.matchedSkills).toContain("openspec-propose");
    expect(defaultList[0]!.matchedSkills).toContain("openspec-apply-change");
    expect(defaultList[0]!.matchedSkills).not.toContain("unrelated-cooking");

    const all = rankPromotableWorkflows(
      [smallValid, pendingWf, tooShort, lowFreq, OWNER_OPENSPEC_WORKFLOW],
      OPENSPEC_INDEX,
      [],
      { includeIneligible: true }
    );
    expect(all).toHaveLength(5);
    const byDesc = new Map(all.map((w) => [w.description, w]));
    expect(byDesc.get(pendingWf.description)!.ineligibleReasons).toContain("pending-validation");
    expect(byDesc.get(tooShort.description)!.ineligibleReasons).toContain("too-few-steps");
    expect(byDesc.get(lowFreq.description)!.ineligibleReasons).toContain("low-frequency");
    // Eligible workflows sort before ineligible ones even when an ineligible one has high confidence.
    expect(all.slice(0, 2).every((w) => w.eligible)).toBe(true);
    expect(all.slice(2).every((w) => !w.eligible)).toBe(true);
  });

  it("derives valid kebab-case skill names and avoids watched-skill collisions", async () => {
    const { suggestLoopSkillName } =
      await import("../src/services/skill-learning/workflow-ranking.js");
    const base = suggestLoopSkillName("OpenSpec Change!", {
      folders: ["/skills"],
      entries: [
        {
          name: "openspec-change",
          path: "/skills/openspec-change/SKILL.md",
          folder: "/skills",
          description: "",
        },
      ],
    });
    expect(base).toBe("openspec-change-loop");

    const second = suggestLoopSkillName("OpenSpec Change!", {
      folders: ["/skills"],
      entries: [
        { name: "openspec-change", path: "/skills/a/SKILL.md", folder: "/skills", description: "" },
        {
          name: "openspec-change-loop",
          path: "/skills/b/SKILL.md",
          folder: "/skills",
          description: "",
        },
      ],
    });
    expect(second).toBe("openspec-change-loop-2");

    const longName = suggestLoopSkillName(OWNER_OPENSPEC_WORKFLOW.description, EMPTY_INDEX);
    expect(longName).toBe("implement-an-openspec-change-end-to-end");
    expect(longName.length).toBeLessThanOrEqual(48);
    expect(longName).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);

    // Collision on long workflow truncates on word boundaries (never mid-word) before -loop.
    const longCollision = suggestLoopSkillName(OWNER_OPENSPEC_WORKFLOW.description, {
      folders: ["/skills"],
      entries: [
        {
          name: longName,
          path: `/skills/${longName}/SKILL.md`,
          folder: "/skills",
          description: "",
        },
      ],
    });
    expect(longCollision).toBe("implement-an-openspec-change-end-to-end-loop");

    const tightDesc = "Automate end to end release verification checks";
    const tightBase = suggestLoopSkillName(tightDesc, EMPTY_INDEX);
    expect(tightBase).toBe("automate-end-to-end-release-verification-checks");
    const tightCollision = suggestLoopSkillName(tightDesc, {
      folders: ["/skills"],
      entries: [
        {
          name: tightBase,
          path: `/skills/${tightBase}/SKILL.md`,
          folder: "/skills",
          description: "",
        },
      ],
    });
    expect(tightCollision).toBe("automate-end-to-end-release-verification-loop");
    expect(tightCollision.length).toBeLessThanOrEqual(48);
  });

  it("links waiting pending proposals to matching workflows", async () => {
    const { rankPromotableWorkflows, suggestLoopSkillName } =
      await import("../src/services/skill-learning/workflow-ranking.js");
    const suggested = suggestLoopSkillName(OWNER_OPENSPEC_WORKFLOW.description, EMPTY_INDEX);
    const proposals: SkillProposalRow[] = [
      {
        id: "prop-waiting-1",
        kind: "new",
        skillName: suggested,
        skillPath: `/skills/${suggested}/SKILL.md`,
        state: "pending",
        appliedBy: null,
        draftedBy: "workflow",
        summary: "Loop skill",
        evidenceTurnIds: [],
        createdAt: 100,
        updatedAt: 100,
      },
    ];
    const ranked = rankPromotableWorkflows([OWNER_OPENSPEC_WORKFLOW], EMPTY_INDEX, proposals);
    expect(ranked[0]!.existingProposalId).toBe("prop-waiting-1");
  });
});

describe("read-only profile workflow loader", () => {
  let baseDir: string;
  let savedPath: string;

  beforeEach(async () => {
    baseDir = mkdtempSync(join(tmpdir(), "workflow-profile-loader-"));
    const { CONFIG } = await import("../src/config.js");
    savedPath = CONFIG.storagePath;
    CONFIG.storagePath = baseDir;
  });

  afterEach(async () => {
    const { CONFIG } = await import("../src/config.js");
    CONFIG.storagePath = savedPath;
    await cleanupTursoTestDirectory(baseDir);
  });

  it("returns empty workflows and does not create user-profiles.db when absent", async () => {
    const { loadProfileWorkflowsFromStorage } =
      await import("../src/services/skill-learning/profile-workflows.js");
    const result = await loadProfileWorkflowsFromStorage({
      storagePath: baseDir,
      resolveUserId: async () => "dev@example.com",
    });
    expect(result).toEqual([]);
    expect(existsSync(join(baseDir, "user-profiles.db"))).toBe(false);
  });

  it("reads active profile workflows when user-profiles.db exists", async () => {
    const { openProfileDb, USER_PROFILES_DB_NAME } =
      await import("../src/services/storage/profiles/connection.js");
    const { createProfileTables, createProfile } =
      await import("../src/services/storage/profiles/profiles.js");
    const { loadProfileWorkflowsFromStorage } =
      await import("../src/services/skill-learning/profile-workflows.js");

    const db = await openProfileDb(join(baseDir, USER_PROFILES_DB_NAME));
    await createProfileTables(db);
    await createProfile(
      db,
      "dev@example.com",
      "Dev",
      "Dev",
      "dev@example.com",
      { preferences: [], patterns: [], workflows: [OWNER_OPENSPEC_WORKFLOW] },
      10
    );

    const workflows = await loadProfileWorkflowsFromStorage({
      storagePath: baseDir,
      resolveUserId: async () => "dev@example.com",
    });
    expect(workflows).toHaveLength(1);
    expect(workflows[0]!.description).toBe(OWNER_OPENSPEC_WORKFLOW.description);
    expect(workflows[0]!.steps).toHaveLength(11);

    // Unmatched userId must not receive another user's active profile.
    const unmatched = await loadProfileWorkflowsFromStorage({
      storagePath: baseDir,
      resolveUserId: async () => "other@example.com",
    });
    expect(unmatched).toEqual([]);

    // Null userId falls back only when exactly one active profile exists.
    const soleFallback = await loadProfileWorkflowsFromStorage({
      storagePath: baseDir,
      resolveUserId: async () => null,
    });
    expect(soleFallback).toHaveLength(1);

    await createProfile(
      db,
      "second@example.com",
      "Second",
      "Second",
      "second@example.com",
      { preferences: [], patterns: [], workflows: [] },
      1
    );
    const ambiguousFallback = await loadProfileWorkflowsFromStorage({
      storagePath: baseDir,
      resolveUserId: async () => null,
    });
    expect(ambiguousFallback).toEqual([]);
  });
});
