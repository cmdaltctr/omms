import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SkillModel } from "../src/services/skill-learning/drafting.js";
import type { UserProfileWorkflow } from "../src/services/user-profile/types.js";
import { cleanupTursoTestDirectory } from "./turso-test-utils.js";

const VALID_WORKFLOW: UserProfileWorkflow = {
  description: "Implement an OpenSpec change end to end in a dedicated worktree",
  steps: [
    "Verify worktree root, branch and worktree list",
    "Read AGENTS.md and the change's proposal, design, tasks and specs",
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

const SECOND_WORKFLOW: UserProfileWorkflow = {
  description: "Implement a release verification checklist",
  steps: ["Run build", "Inspect package tarball", "Check changelog"],
  confidence: 0.6,
  frequency: 12,
  evidence: [],
  lastSeen: 1_700_000_000_000,
  pendingValidation: false,
};

const UNVALIDATED_WORKFLOW: UserProfileWorkflow = {
  description: "Draft experimental pipeline",
  steps: ["Step one", "Step two", "Step three"],
  confidence: 0.8,
  frequency: 20,
  evidence: [],
  lastSeen: 1_700_000_000_000,
  pendingValidation: true,
};

describe("skill workflow operations", () => {
  let baseDir: string;
  let skillsDir: string;
  let savedPath: string;

  beforeEach(async () => {
    baseDir = mkdtempSync(join(tmpdir(), "skill-wf-ops-"));
    skillsDir = join(baseDir, "skills");
    mkdirSync(join(skillsDir, "openspec-apply-change"), { recursive: true });
    writeFileSync(
      join(skillsDir, "openspec-apply-change", "SKILL.md"),
      "---\nname: openspec-apply-change\ndescription: Implement tasks from an OpenSpec change\n---\n"
    );
    const { CONFIG } = await import("../src/config.js");
    savedPath = CONFIG.storagePath;
    CONFIG.storagePath = baseDir;
    const { clearSkillIndexCache } = await import("../src/services/skill-learning/skill-index.js");
    clearSkillIndexCache();
  });

  afterEach(async () => {
    const { CONFIG } = await import("../src/config.js");
    CONFIG.storagePath = savedPath;
    await cleanupTursoTestDirectory(baseDir);
  });

  async function depsWith(
    workflows: UserProfileWorkflow[],
    options: { enabled?: boolean; model?: SkillModel; folders?: string[] } = {}
  ) {
    const { SkillStore, skillsDbPath } = await import("../src/services/storage/skills/store.js");
    return {
      enabled: options.enabled ?? false,
      store: new SkillStore(skillsDbPath(baseDir)),
      folders: options.folders ?? [skillsDir],
      model:
        options.model ??
        ({ ready: false, callTool: async () => ({ success: false, error: "off" }) } as SkillModel),
      appliedBy: "person" as const,
      loadProfileWorkflows: async () => workflows,
      now: () => 1_700_000_000_000,
    };
  }

  it("lists ranked workflows and runs promote -> show -> apply -> undo with recording off", async () => {
    const { runSkillOperation } = await import("../src/core/skill-operations.js");
    const deps = await depsWith([SECOND_WORKFLOW, UNVALIDATED_WORKFLOW, VALID_WORKFLOW], {
      enabled: false,
    });

    const listed = await runSkillOperation("workflows", {}, deps);
    expect(listed).toMatchObject({ success: true, code: "ok" });
    const rows = listed.data?.workflows as Array<{
      id: string;
      description: string;
      eligible: boolean;
    }>;
    expect(rows).toHaveLength(2);
    expect(rows[0]!.description).toBe(VALID_WORKFLOW.description);

    const withIneligible = await runSkillOperation("workflows", { includeIneligible: true }, deps);
    expect((withIneligible.data?.workflows as unknown[]).length).toBe(3);

    // Dry-run preview writes nothing to skills.db.
    const preview = await runSkillOperation(
      "promote-workflow",
      { workflow: rows[0]!.id, folder: skillsDir, maxRetries: 4, dryRun: true },
      deps
    );
    expect(preview).toMatchObject({ success: true, code: "preview" });
    expect(preview.data?.content).toContain("Max retries: 4");
    expect(existsSync(join(baseDir, "skills.db"))).toBe(false);

    // Promote offline creates a pending proposal with draftedBy: workflow.
    const promoted = await runSkillOperation(
      "promote-workflow",
      { workflow: "1", folder: skillsDir, name: "openspec-worktree-loop", maxRetries: 3 },
      deps
    );
    expect(promoted).toMatchObject({ success: true, code: "proposed" });
    const proposal = promoted.data?.proposal as { id: string; draftedBy: string; state: string };
    expect(proposal.draftedBy).toBe("workflow");
    expect(proposal.state).toBe("pending");
    const targetFile = join(skillsDir, "openspec-worktree-loop", "SKILL.md");
    expect(existsSync(targetFile)).toBe(false);

    // Show notes workflow provenance.
    const shown = await runSkillOperation("show", { id: proposal.id }, deps);
    expect(shown.success).toBe(true);
    expect(shown.text).toContain("Generated from a profile workflow");

    // Apply writes SKILL.md, show preserves workflow provenance after apply, and Undo removes it cleanly.
    const applied = await runSkillOperation("apply", { id: proposal.id }, deps);
    expect(applied).toMatchObject({ success: true, code: "applied" });
    expect(existsSync(targetFile)).toBe(true);
    expect(readFileSync(targetFile, "utf8")).toContain("## Stop gates");

    const shownApplied = await runSkillOperation("show", { id: proposal.id }, deps);
    expect(shownApplied.text).toContain("Generated from a profile workflow");
    expect(shownApplied.text).toContain("Applied by person");

    const undone = await runSkillOperation("undo", { id: proposal.id }, deps);
    expect(undone).toMatchObject({ success: true, code: "undone" });
    expect(existsSync(targetFile)).toBe(false);
  });

  it("handles collisions, ambiguity, not-found, ineligible opt-in and External API refinement", async () => {
    const { runSkillOperation } = await import("../src/core/skill-operations.js");
    const deps = await depsWith([VALID_WORKFLOW, SECOND_WORKFLOW, UNVALIDATED_WORKFLOW]);

    // Ambiguous substring matches both "Implement..." workflows.
    const amb = await runSkillOperation("promote-workflow", { workflow: "Implement" }, deps);
    expect(amb).toMatchObject({ success: false, code: "ambiguous" });

    // Unknown workflow returns not-found.
    const missing = await runSkillOperation(
      "promote-workflow",
      { workflow: "wf_000000000000" },
      deps
    );
    expect(missing).toMatchObject({ success: false, code: "not-found" });

    // Existing skill file on disk refuses with exists.
    const exists = await runSkillOperation(
      "promote-workflow",
      { workflow: "1", folder: skillsDir, name: "openspec-apply-change" },
      deps
    );
    expect(exists).toMatchObject({ success: false, code: "exists" });

    // Unvalidated workflow refuses unless includeUnvalidated is true.
    const refused = await runSkillOperation(
      "promote-workflow",
      { workflow: "Draft experimental pipeline", folder: skillsDir },
      deps
    );
    expect(refused).toMatchObject({ success: false, code: "ineligible" });

    const allowed = await runSkillOperation(
      "promote-workflow",
      { workflow: "Draft experimental pipeline", folder: skillsDir, includeUnvalidated: true },
      deps
    );
    expect(allowed).toMatchObject({ success: true, code: "proposed" });
    expect((allowed.data?.proposal as { content: string }).content).toContain(
      "Promoted from an unvalidated OMMS profile workflow"
    );

    // useModel without External API refuses with not-configured.
    const noModel = await runSkillOperation(
      "promote-workflow",
      { workflow: "1", folder: skillsDir, name: "loop-with-model", useModel: true },
      deps
    );
    expect(noModel).toMatchObject({ success: false, code: "not-configured" });
  });

  it("resolves custom preview existingProposalId, enforces boundaries/read-only, and runs useModel through runSkillOperation", async () => {
    const { runSkillOperation } = await import("../src/core/skill-operations.js");
    const refinedBody = [
      "---",
      "name: model-refined-loop",
      'description: "Run the refined loop workflow end to end across hosts."',
      "---",
      "",
      "## When to use",
      "- Trigger on `/model-refined-loop`.",
      "",
      "## Workflow steps",
      "1. Verify worktree root, branch and worktree list",
      "2. Read AGENTS.md and the change's proposal, design, tasks and specs",
      "3. Write failing tests and prove they fail on the broken code",
      "4. Run bun run ci:local and read the real exit line",
      "5. Ask the user before commit and push",
      "",
      "## Verify-and-retry loop",
      "- Max retries: 3",
      "- Run `bun run ci:local` after each fix and retry until it exits 0.",
      "- Exhaustion rule: stop after 3 failed retries and report the error.",
      "",
      "## Stop gates",
      "- Require explicit user approval before commit, push, merge, or destructive actions.",
    ].join("\n");

    const readyModel: SkillModel = {
      ready: true,
      callTool: async () => ({
        success: true,
        data: { content: refinedBody, summary: "Model refined loop skill" },
      }),
    };

    const deps = await depsWith([VALID_WORKFLOW], { model: readyModel });

    // Invalid name and path traversal outside watched folders are refused.
    const badName = await runSkillOperation(
      "promote-workflow",
      { workflow: "1", folder: skillsDir, name: "../evil" },
      deps
    );
    expect(badName).toMatchObject({ success: false, code: "invalid-name" });

    const outside = await runSkillOperation(
      "promote-workflow",
      { workflow: "1", folder: join(baseDir, "..", "outside"), name: "safe-loop" },
      deps
    );
    expect(outside).toMatchObject({ success: false, code: "not-watched" });

    // Create a pending proposal for custom name "custom-loop".
    const createdCustom = await runSkillOperation(
      "promote-workflow",
      { workflow: "1", folder: skillsDir, name: "custom-loop" },
      deps
    );
    expect(createdCustom).toMatchObject({ success: true, code: "proposed" });
    const customId = (createdCustom.data?.proposal as { id: string }).id;

    // Preview with custom name "custom-loop" reports its pending proposal id.
    const previewCustom = await runSkillOperation(
      "promote-workflow",
      { workflow: "1", folder: skillsDir, name: "custom-loop", dryRun: true },
      deps
    );
    expect(previewCustom.data?.existingProposalId).toBe(customId);

    // Preview with an unused name reports null even if suggestedName has a pending proposal.
    await runSkillOperation("promote-workflow", { workflow: "1", folder: skillsDir }, deps);
    const previewUnused = await runSkillOperation(
      "promote-workflow",
      { workflow: "1", folder: skillsDir, name: "brand-new-unused-loop", dryRun: true },
      deps
    );
    expect(previewUnused.data?.existingProposalId).toBeNull();

    // useModel: true returns draftedBy: "model" through runSkillOperation.
    const refined = await runSkillOperation(
      "promote-workflow",
      { workflow: "1", folder: skillsDir, name: "model-refined-loop", useModel: true },
      deps
    );
    expect(refined).toMatchObject({ success: true, code: "proposed" });
    expect((refined.data?.proposal as { draftedBy: string }).draftedBy).toBe("model");

    // Read-only store refuses promote-workflow cleanly.
    const readOnlyStore = Object.assign(
      Object.create(Object.getPrototypeOf(deps.store)),
      deps.store,
      {
        init: async () => {},
        isReadOnly: () => true,
      }
    );
    const readOnlyReply = await runSkillOperation(
      "promote-workflow",
      { workflow: "1", folder: skillsDir, name: "ro-loop" },
      { ...deps, store: readOnlyStore }
    );
    expect(readOnlyReply).toMatchObject({ success: false, code: "read-only" });
  });
});
