import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SkillModel } from "../src/services/skill-learning/drafting.js";
import type { UserProfileWorkflow } from "../src/services/user-profile/types.js";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

// Regression tests for the Devin Review findings on PR 333.

function workflow(overrides: Partial<UserProfileWorkflow>): UserProfileWorkflow {
  return {
    description: "Sample workflow",
    steps: ["Step one", "Step two", "Step three"],
    confidence: 0.5,
    frequency: 5,
    evidence: [],
    lastSeen: 1_700_000_000_000,
    pendingValidation: false,
    ...overrides,
  };
}

function loopDraft(stopGates: string, retryLine = "Max retries: 3"): string {
  return [
    "---",
    'name: "sample-loop"',
    'description: "Run the sample loop"',
    "---",
    "",
    "## When to use",
    "",
    "- Use when the user asks for the sample loop.",
    "",
    "## Workflow steps",
    "",
    "1. Step one",
    "2. Step two",
    "3. Step three",
    "",
    "## Verify-and-retry loop",
    "",
    `- ${retryLine}`,
    "- Exhaustion rule: after the cap, stop retrying and escalate to the user.",
    "",
    "## Stop gates",
    "",
    stopGates,
    "",
  ].join("\n");
}

describe("loop skill generator review fixes", () => {
  it("drops sentence punctuation from extracted commands but keeps dotted arguments", async () => {
    const { extractVerificationChecks } =
      await import("../src/services/skill-learning/loop-skill-generator.js");
    expect(extractVerificationChecks(["Run npm test."])).toEqual(["npm test"]);
    expect(extractVerificationChecks(["Run bun run build."])).toEqual(["bun run build"]);
    expect(extractVerificationChecks(["Run go test ./..."])).toEqual(["go test ./..."]);
    expect(extractVerificationChecks(["Run go test ./... now"])).toEqual(["go test ./... now"]);
  });

  it("accepts stop gates that forbid actions without user approval", async () => {
    const { validateLoopSkillMarkdown } =
      await import("../src/services/skill-learning/loop-skill-generator.js");
    const prohibited = loopDraft(
      "- Do not commit, push, merge, or delete files without user approval."
    );
    expect(validateLoopSkillMarkdown(prohibited, "sample-loop").missing).not.toContain(
      "stop-gates"
    );
    const never = loopDraft("- Never auto-commit, push, merge or force-delete without approval.");
    expect(validateLoopSkillMarkdown(never, "sample-loop").missing).not.toContain("stop-gates");
  });

  it("still rejects stop gates that permit actions without approval", async () => {
    const { validateLoopSkillMarkdown } =
      await import("../src/services/skill-learning/loop-skill-generator.js");
    const permitted = loopDraft(
      "- Require approval before you merge or delete files.\n- Commit and push without user approval."
    );
    expect(validateLoopSkillMarkdown(permitted, "sample-loop").missing).toContain("stop-gates");
    const auto = loopDraft(
      "- Ask before you merge or delete files.\n- Auto-commit and push after each pass."
    );
    expect(validateLoopSkillMarkdown(auto, "sample-loop").missing).toContain("stop-gates");
  });

  it("rejects a fractional retry cap with the same integer prefix", async () => {
    const { validateLoopSkillMarkdown } =
      await import("../src/services/skill-learning/loop-skill-generator.js");
    const gates = "- Never commit, push, merge or delete files without approval.";
    const fractional = loopDraft(gates, "Max retries: 3.5");
    expect(
      validateLoopSkillMarkdown(fractional, "sample-loop", { expectedMaxRetries: 3 }).missing
    ).toContain("retry-cap");
    const whole = loopDraft(gates, "Max retries: 3.");
    expect(
      validateLoopSkillMarkdown(whole, "sample-loop", { expectedMaxRetries: 3 }).missing
    ).not.toContain("retry-cap");
  });

  it("quotes the generated skill name so YAML keeps it a string", async () => {
    const { generateLoopSkillDeterministic } =
      await import("../src/services/skill-learning/loop-skill-generator.js");
    const draft = generateLoopSkillDeterministic({ name: "true", workflow: workflow({}) });
    expect(draft.content).toContain('name: "true"');
    expect(draft.contract.valid).toBe(true);
  });

  it("names hosts from the host registry", async () => {
    const { generateLoopSkillDeterministic } =
      await import("../src/services/skill-learning/loop-skill-generator.js");
    const { HOSTS, HOST_INFO } = await import("../src/shared/hosts.js");
    const draft = generateLoopSkillDeterministic({ name: "sample-loop", workflow: workflow({}) });
    for (const host of HOSTS) expect(draft.content).toContain(HOST_INFO[host].label);
    const labels = HOSTS.map((host) => HOST_INFO[host].label);
    const expected = `${labels.slice(0, -1).join(", ")}, or ${labels[labels.length - 1]}`;
    expect(draft.content).toContain(expected);
  });
});

describe("workflow ranking review fixes", () => {
  it("gives workflows that share a suggested name distinct names", async () => {
    const { rankPromotableWorkflows } =
      await import("../src/services/skill-learning/workflow-ranking.js");
    const ranked = rankPromotableWorkflows(
      [
        workflow({ description: "构建并测试", steps: ["一", "二", "三"] }),
        workflow({ description: "发布版本", steps: ["一", "二", "三", "四"] }),
      ],
      { entries: [] } as never,
      [
        {
          id: "p1",
          state: "pending",
          skillName: "workflow-loop",
        } as never,
      ]
    );
    const names = ranked.map((item) => item.suggestedName);
    expect(new Set(names).size).toBe(2);
    expect(ranked.filter((item) => item.existingProposalId === "p1")).toHaveLength(1);
  });
});

describe("workflow operations review fixes", () => {
  let baseDir: string;
  let skillsDir: string;

  beforeEach(async () => {
    baseDir = mkdtempSync(join(tmpdir(), "wf-review-fixes-"));
    skillsDir = join(baseDir, "skills");
    mkdirSync(skillsDir, { recursive: true });
    const { clearSkillIndexCache } = await import("../src/services/skill-learning/skill-index.js");
    clearSkillIndexCache();
  });

  afterEach(async () => {
    await cleanupTursoTestDirectory(baseDir);
  });

  async function depsWith(workflows: UserProfileWorkflow[]) {
    const { SkillStore, skillsDbPath } = await import("../src/services/storage/skills/store.js");
    return {
      enabled: false,
      store: new SkillStore(skillsDbPath(baseDir)),
      folders: [skillsDir],
      model: { ready: false, callTool: async () => ({ success: false }) } as unknown as SkillModel,
      appliedBy: "person" as const,
      loadProfileWorkflows: async () => workflows,
    };
  }

  it("does not print rank numbers that a filtered list cannot honour", async () => {
    const { runSkillOperation } = await import("../src/core/skill-operations.js");
    const confident = workflow({
      description: "Confident long workflow",
      steps: ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8"],
      confidence: 0.95,
      frequency: 2,
    });
    const frequent = workflow({
      description: "Frequent short workflow",
      confidence: 0.1,
      frequency: 10,
    });
    const deps = await depsWith([confident, frequent]);

    const filtered = await runSkillOperation("workflows", { minFrequency: 10 }, deps);
    expect(filtered.success).toBe(true);
    expect(filtered.text).toContain("Frequent short workflow");
    expect(filtered.text).not.toMatch(/^1\. /m);

    const plain = await runSkillOperation("workflows", {}, deps);
    expect(plain.text).toMatch(/^1\. Confident long workflow/m);
  });

  it("prints the generated draft in a plain-text dry run", async () => {
    const { runSkillOperation } = await import("../src/core/skill-operations.js");
    const deps = await depsWith([workflow({ description: "Release checklist" })]);
    const preview = await runSkillOperation(
      "promote-workflow",
      { workflow: "1", folder: skillsDir, dryRun: true },
      deps
    );
    expect(preview.code).toBe("preview");
    expect(preview.text).toContain("## Workflow steps");
    expect(preview.text).toContain("## Stop gates");
    expect(preview.text).toContain("Max retries: 3");
  });
});

describe("profile workflow loader redaction", () => {
  let baseDir: string;
  let savedPath: string;

  beforeEach(async () => {
    baseDir = mkdtempSync(join(tmpdir(), "wf-loader-redact-"));
    const { CONFIG } = await import("../src/config.js");
    savedPath = CONFIG.storagePath;
    CONFIG.storagePath = baseDir;
  });

  afterEach(async () => {
    const { CONFIG } = await import("../src/config.js");
    CONFIG.storagePath = savedPath;
    await cleanupTursoTestDirectory(baseDir);
  });

  async function seedProfile(userId: string, workflows: UserProfileWorkflow[]) {
    const { openProfileDb, USER_PROFILES_DB_NAME } =
      await import("../src/services/storage/profiles/connection.js");
    const { createProfileTables, createProfile } =
      await import("../src/services/storage/profiles/profiles.js");
    const db = await openProfileDb(join(baseDir, USER_PROFILES_DB_NAME));
    await createProfileTables(db);
    await createProfile(
      db,
      userId,
      userId,
      userId,
      userId,
      { preferences: [], patterns: [], workflows },
      10
    );
  }

  it("strips private text and configured secrets from workflows built by skillOperationsDeps", async () => {
    await seedProfile("dev@example.com", [
      workflow({
        description: "Deploy <private>internal-host</private> release",
        steps: ["Export KEY sk-test-secret-123", "Run bun test", "Check logs"],
      }),
    ]);
    const configModule = await import("../src/config.js");
    const { skillOperationsDeps } =
      await import("../src/services/skill-learning/operations-deps.js");
    const stub = {
      CONFIG: {
        ...configModule.CONFIG,
        storagePath: baseDir,
        userEmailOverride: "dev@example.com",
        memoryApiKey: "sk-test-secret-123",
      },
      refreshConfigIfChanged: () => {},
    } as unknown as typeof configModule;
    const deps = skillOperationsDeps(baseDir, "person", stub);
    const [loaded] = await deps.loadProfileWorkflows!();
    expect(loaded!.description).not.toContain("internal-host");
    expect(loaded!.steps.join(" ")).not.toContain("sk-test-secret-123");
  });

  it("lets the web app resolve the profile user the same way as the profile page", async () => {
    await seedProfile("work@example.com", [workflow({ description: "Work-only workflow" })]);
    const configModule = await import("../src/config.js");
    const { skillOperationsDeps } =
      await import("../src/services/skill-learning/operations-deps.js");
    const stub = {
      CONFIG: { ...configModule.CONFIG, storagePath: baseDir, userEmailOverride: "" },
      refreshConfigIfChanged: () => {},
    } as unknown as typeof configModule;
    const deps = skillOperationsDeps(baseDir, "person", stub, {
      resolveUserId: async () => "work@example.com",
    });
    const loaded = await deps.loadProfileWorkflows!();
    expect(loaded.map((item) => item.description)).toEqual(["Work-only workflow"]);
  });
});

describe("Devin round 2 review fixes", () => {
  it("rejects a clause that permits automatic commits next to a forbidding clause", async () => {
    const { validateLoopSkillMarkdown } =
      await import("../src/services/skill-learning/loop-skill-generator.js");
    const mixed = loopDraft(
      "- Never push or merge without approval; automatically commit when tests pass. Ask before you delete files."
    );
    expect(validateLoopSkillMarkdown(mixed, "sample-loop").missing).toContain("stop-gates");
  });

  it("keeps a bare current-directory argument in extracted checks", async () => {
    const { extractVerificationChecks } =
      await import("../src/services/skill-learning/loop-skill-generator.js");
    expect(extractVerificationChecks(["Run pytest ."])).toEqual(["pytest ."]);
  });

  it("keeps the workflow id of the unredacted text so profile cards still match", async () => {
    const { workflowId, rankPromotableWorkflows } =
      await import("../src/services/skill-learning/workflow-ranking.js");
    const raw = workflow({ description: "Deploy <private>internal</private> release" });
    const redacted = {
      ...raw,
      description: "Deploy [REDACTED] release",
      sourceId: workflowId(raw),
    };
    const [ranked] = rankPromotableWorkflows([redacted], { entries: [] } as never);
    expect(ranked!.id).toBe(workflowId(raw));
  });

  it("links a pending proposal by workflow id, not by a name that can move", async () => {
    const { rankPromotableWorkflows, workflowId } =
      await import("../src/services/skill-learning/workflow-ranking.js");
    const a = workflow({ description: "构建并测试", steps: ["一", "二", "三"] });
    const b = workflow({ description: "发布版本", steps: ["一", "二", "三", "四"] });
    // `workflow-loop` was applied, so A now takes B's old name.
    const ranked = rankPromotableWorkflows(
      [a, b],
      { entries: [{ name: "workflow-loop" }] } as never,
      [
        {
          id: "pb",
          state: "pending",
          skillName: "workflow-loop-loop",
          summary: `Loop-ready skill [${workflowId(b)}]`,
        } as never,
      ]
    );
    const byDesc = Object.fromEntries(ranked.map((r) => [r.description, r.existingProposalId]));
    expect(byDesc["发布版本"]).toBe("pb");
    expect(byDesc["构建并测试"]).toBeNull();
  });
});

describe("Devin round 3 review fixes", () => {
  it("does not split stop-gate clauses at dots inside file names", async () => {
    const { validateLoopSkillMarkdown } =
      await import("../src/services/skill-learning/loop-skill-generator.js");
    const gates = loopDraft(
      "- Never commit, push or merge without approval.\n- Do not delete `package.json` or remove config.ts without user approval."
    );
    expect(validateLoopSkillMarkdown(gates, "sample-loop").missing).not.toContain("stop-gates");
  });

  it("redacts URL credential parameters from loaded workflows", async () => {
    const { redactWorkflowText } =
      await import("../src/services/skill-learning/operations-deps.js");
    const out = redactWorkflowText("curl https://x.test/v1?api_key=abc123secret&q=1", {});
    expect(out).not.toContain("abc123secret");
  });
});

describe("Devin round 3 follow-up", () => {
  it("redacts a refined model reply before saving the proposal", async () => {
    const { runSkillOperation } = await import("../src/core/skill-operations.js");
    const { SkillStore, skillsDbPath } = await import("../src/services/storage/skills/store.js");
    const { generateLoopSkillDeterministic } =
      await import("../src/services/skill-learning/loop-skill-generator.js");
    const base = mkdtempSync(join(tmpdir(), "wf-refine-redact-"));
    const { CONFIG } = await import("../src/config.js");
    const savedPath = CONFIG.storagePath;
    CONFIG.storagePath = base;
    const skills = join(base, "skills");
    mkdirSync(skills, { recursive: true });
    const wf = workflow({ description: "Release checklist" });
    const draft = generateLoopSkillDeterministic({ name: "release-checklist", workflow: wf });
    const leaky = draft.content.replace(
      "## Stop gates",
      "Token sk-leak-123456789012345\n\n## Stop gates"
    );
    const model = {
      ready: true,
      callTool: async () => ({
        success: true,
        data: { content: leaky, summary: "sum sk-leak-123456789012345" },
      }),
    } as unknown as SkillModel;
    const deps = {
      enabled: false,
      store: new SkillStore(skillsDbPath(base)),
      folders: [skills],
      model,
      appliedBy: "person" as const,
      loadProfileWorkflows: async () => [wf],
      redactText: (t: string) => t.replaceAll("sk-leak-123456789012345", "[REDACTED]"),
    };
    const out = await runSkillOperation(
      "promote-workflow",
      { workflow: "1", folder: skills, useModel: true },
      deps as never
    );
    expect(out.success).toBe(true);
    expect(JSON.stringify(out.data)).not.toContain("sk-leak-123456789012345");
    CONFIG.storagePath = savedPath;
    await cleanupTursoTestDirectory(base);
  });
});
