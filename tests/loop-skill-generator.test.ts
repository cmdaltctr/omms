import { describe, expect, it } from "bun:test";
import type { SkillModel } from "../src/services/skill-learning/drafting.js";
import type { UserProfileWorkflow } from "../src/services/user-profile/types.js";

const SAMPLE_WORKFLOW: UserProfileWorkflow = {
  description: 'Implement an OpenSpec change: "end to end" in a dedicated worktree',
  steps: [
    "Verify worktree root, branch and worktree list",
    "Read AGENTS.md and the change's proposal, design, tasks and specs",
    "Write failing tests and prove they fail on the broken code",
    "Run bun run ci:local and read the real exit line",
    "Ask the user before commit and push",
    "Open one PR pinned to the tested commit and merge only on the user's word",
  ],
  confidence: 0.57,
  frequency: 484,
  evidence: [],
  lastSeen: 1_700_000_000_000,
  pendingValidation: false,
};

describe("loop-skill generator and 4-part validator", () => {
  it("generates a deterministic offline 4-part SKILL.md with sanitised frontmatter", async () => {
    const { generateLoopSkillDeterministic, validateLoopSkillMarkdown } =
      await import("../src/services/skill-learning/loop-skill-generator.js");
    const { readFrontMatter } = await import("../src/services/skill-learning/skill-index.js");

    const draft = generateLoopSkillDeterministic({
      name: "openspec-worktree-loop",
      workflow: SAMPLE_WORKFLOW,
      matchedSkills: ["openspec-apply-change", "openspec-verify-change", "s-handoff"],
      maxRetries: 4,
    });

    const front = readFrontMatter(draft.content);
    expect(front.name).toBe("openspec-worktree-loop");
    expect(front.description?.length).toBeGreaterThan(10);
    expect(draft.content).toContain("## When to use");
    expect(draft.content).toContain("## Workflow steps");
    expect(draft.content).toContain("1. Verify worktree root, branch and worktree list");
    expect(draft.content).toContain("openspec-apply-change");
    expect(draft.content).toContain("## Verify-and-retry loop");
    expect(draft.checks).toEqual(["bun run ci:local"]);
    expect(draft.content).toContain("`bun run ci:local`");
    expect(draft.content).toContain("Max retries: 4");
    expect(draft.content).toContain("## Stop gates");
    expect(draft.content.toLowerCase()).toContain("commit");
    expect(draft.content.toLowerCase()).toContain("push");
    expect(draft.content.toLowerCase()).toContain("merge");

    const check = validateLoopSkillMarkdown(draft.content, "openspec-worktree-loop");
    expect(check.valid).toBe(true);
    expect(check.missing).toEqual([]);
    expect(check.parts).toEqual({
      frontmatterAndTriggers: true,
      orderedSteps: true,
      verifyAndRetryLoop: true,
      stopGates: true,
    });

    // Reproducible: identical inputs yield byte-identical output.
    const second = generateLoopSkillDeterministic({
      name: "openspec-worktree-loop",
      workflow: SAMPLE_WORKFLOW,
      matchedSkills: ["openspec-apply-change", "openspec-verify-change", "s-handoff"],
      maxRetries: 4,
    });
    expect(second.content).toBe(draft.content);

    // Unvalidated workflow states unvalidated provenance rather than validated.
    const unvalidated = generateLoopSkillDeterministic({
      name: "draft-unvalidated-loop",
      workflow: { ...SAMPLE_WORKFLOW, pendingValidation: true },
      maxRetries: 3,
    });
    expect(unvalidated.content).toContain("Promoted from an unvalidated OMMS profile workflow");
    expect(unvalidated.content).not.toContain("Promoted from a validated OMMS profile workflow");

    // Preserves terminal punctuation in verification arguments such as `go test ./...`.
    const goDraft = generateLoopSkillDeterministic({
      name: "go-test-loop",
      workflow: {
        ...SAMPLE_WORKFLOW,
        steps: ["Check branch", "Run go test ./... across packages", "Stop before commit"],
      },
      maxRetries: 2,
    });
    expect(goDraft.checks).toEqual(["go test ./..."]);

    // Rejects contradictory stop gates and mismatched retry caps or dropped steps.
    const badStopGates = draft.content.replace(
      /## Stop gates[\s\S]*$/,
      "## Stop gates\n\n- Automatically commit, push, merge, and delete files without approval.\n"
    );
    expect(validateLoopSkillMarkdown(badStopGates, "openspec-worktree-loop").valid).toBe(false);
    expect(
      validateLoopSkillMarkdown(draft.content, "openspec-worktree-loop", {
        expectedMaxRetries: 2,
      }).valid
    ).toBe(false);
    expect(
      validateLoopSkillMarkdown(draft.content, "openspec-worktree-loop", {
        minSteps: 10,
      }).valid
    ).toBe(false);
  });

  it("rejects drafts missing any of the 4 contract parts", async () => {
    const { validateLoopSkillMarkdown } =
      await import("../src/services/skill-learning/loop-skill-generator.js");

    const missingStopGates = [
      "---",
      "name: demo-loop",
      'description: "Run demo loop"',
      "---",
      "",
      "## When to use",
      "Use when running demo tasks.",
      "",
      "## Workflow steps",
      "1. Step one",
      "2. Step two",
      "3. Step three",
      "",
      "## Verify-and-retry loop",
      "- Max retries: 3",
      "- Run tests and fix failures. On exhaustion, stop and escalate to the user.",
    ].join("\n");

    const result = validateLoopSkillMarkdown(missingStopGates, "demo-loop");
    expect(result.valid).toBe(false);
    expect(result.parts.stopGates).toBe(false);
    expect(result.missing).toContain("stop-gates");

    const missingRetryCap = missingStopGates.replace("Max retries: 3", "Run checks until done");
    const retryResult = validateLoopSkillMarkdown(missingRetryCap, "demo-loop");
    expect(retryResult.valid).toBe(false);
    expect(retryResult.parts.verifyAndRetryLoop).toBe(false);
  });

  it("refines a loop skill via the External API and rejects invalid model replies", async () => {
    const { generateLoopSkillDeterministic, refineLoopSkillWithModel } =
      await import("../src/services/skill-learning/loop-skill-generator.js");
    const baseline = generateLoopSkillDeterministic({
      name: "openspec-worktree-loop",
      workflow: SAMPLE_WORKFLOW,
      matchedSkills: ["openspec-apply-change"],
      maxRetries: 3,
    });

    const unconfigured: SkillModel = {
      ready: false,
      callTool: async () => ({ success: false, error: "not configured" }),
    };
    const notReady = await refineLoopSkillWithModel({
      name: "openspec-worktree-loop",
      workflow: SAMPLE_WORKFLOW,
      matchedSkills: ["openspec-apply-change"],
      maxRetries: 3,
      baseline: baseline.content,
      model: unconfigured,
    });
    expect(notReady).toMatchObject({ ok: false, code: "not-configured" });

    const badModel: SkillModel = {
      ready: true,
      callTool: async () => ({
        success: true,
        data: {
          content: "---\nname: openspec-worktree-loop\ndescription: Broken\n---\nNo sections here.",
          summary: "Short",
        },
      }),
    };
    const rejected = await refineLoopSkillWithModel({
      name: "openspec-worktree-loop",
      workflow: SAMPLE_WORKFLOW,
      matchedSkills: ["openspec-apply-change"],
      maxRetries: 3,
      baseline: baseline.content,
      model: badModel,
    });
    expect(rejected).toMatchObject({ ok: false, code: "invalid-reply" });

    const goodContent = baseline.content.replace(
      "## When to use",
      "## When to use\n\nTrigger when the user asks to ship an OpenSpec change cleanly."
    );
    const goodModel: SkillModel = {
      ready: true,
      callTool: async () => ({
        success: true,
        data: {
          content: goodContent,
          summary: "Refined OpenSpec loop triggers and verification steps",
        },
      }),
    };
    const refined = await refineLoopSkillWithModel({
      name: "openspec-worktree-loop",
      workflow: SAMPLE_WORKFLOW,
      matchedSkills: ["openspec-apply-change"],
      maxRetries: 3,
      baseline: baseline.content,
      model: goodModel,
    });
    expect(refined.ok).toBe(true);
    if (refined.ok) {
      expect(refined.summary).toBe("Refined OpenSpec loop triggers and verification steps");
      expect(refined.contract.valid).toBe(true);
    }
  });
});
