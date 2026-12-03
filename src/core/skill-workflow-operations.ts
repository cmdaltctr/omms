import { existsSync } from "node:fs";
import { join } from "node:path";
import { SKILL_FILE_NAME } from "../services/skill-learning/apply.js";
import { READ_ONLY, SKILL_NAME } from "../services/skill-learning/drafting.js";
import { lineDiff } from "../services/skill-learning/line-diff.js";
import {
  DEFAULT_LOOP_MAX_RETRIES,
  MAX_LOOP_MAX_RETRIES,
  MIN_LOOP_MAX_RETRIES,
  generateLoopSkillDeterministic,
  normaliseMaxRetries,
  refineLoopSkillWithModel,
} from "../services/skill-learning/loop-skill-generator.js";
import { getSkillIndex } from "../services/skill-learning/skill-index.js";
import {
  DEFAULT_MIN_WORKFLOW_FREQUENCY,
  rankPromotableWorkflows,
  type PromotableWorkflow,
} from "../services/skill-learning/workflow-ranking.js";
import { createProposal, listProposalRows } from "../services/storage/skills/proposals.js";
import { reply, watchedTarget } from "./skill-operation-reply.js";
import type {
  SkillOperationArgs,
  SkillOperationResult,
  SkillOperationsDeps,
} from "./skill-operations.js";

/**
 * Shared `workflows` and `promote-workflow` modes for `runSkillOperation`
 * (ADR-061, ADR-062). Used by CLI, Pi, OpenCode V2, Claude Code and Web API.
 */

export interface WorkflowOperationArgs {
  /** Promote-workflow: workflow id, 1-based rank index, or description match. */
  workflow?: string;
  /** Promote-workflow: optional custom kebab-case skill name. */
  name?: string;
  /** Promote-workflow: bounded retry cap (1 to 10, default 3). */
  maxRetries?: number | string;
  /** Promote-workflow: refine deterministic draft with External API. */
  useModel?: boolean;
  /** Workflows: include ineligible workflows with reasons. */
  includeIneligible?: boolean;
  /** Promote-workflow: allow promoting a pendingValidation workflow. */
  includeUnvalidated?: boolean;
  /** Workflows: minimum frequency threshold (default 2). */
  minFrequency?: number | string;
  /** Promote-workflow: return preview without writing to skills.db. */
  dryRun?: boolean;
}

function isReply(value: object): value is SkillOperationResult {
  return "code" in value;
}

function parseOptionalInt(
  raw: number | string | undefined,
  name: string,
  min: number,
  max: number
): number | SkillOperationResult | undefined {
  if (raw === undefined || raw === "") return undefined;
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(num) || num < min || num > max) {
    return reply(
      "promote-workflow",
      false,
      "invalid-args",
      `${name} must be an integer between ${min} and ${max}.`
    );
  }
  return num;
}

function workflowLine(item: PromotableWorkflow, index: number, numbered: boolean): string {
  const conf = Math.round(item.confidence * 100);
  const parts = [
    `id ${item.id}`,
    `${item.frequency} runs`,
    `${conf}% confidence`,
    `${item.steps.length} steps`,
    `readiness ${item.readinessScore.toFixed(2)}`,
    `suggested ${item.suggestedName}`,
  ];
  if (!item.eligible) parts.push(`ineligible (${item.ineligibleReasons.join(", ")})`);
  if (item.existingProposalId) parts.push(`waiting proposal ${item.existingProposalId}`);
  const line = `${numbered ? `${index + 1}.` : "-"} ${item.description} (${parts.join(", ")})`;
  return item.matchedSkills.length > 0
    ? `${line}\n   Matched skills: ${item.matchedSkills.join(", ")}`
    : line;
}

/** Lists active profile workflows ranked for promotion into loop-ready skills. */
export async function workflowsMode(
  args: SkillOperationArgs,
  deps: SkillOperationsDeps,
  now: number
): Promise<SkillOperationResult> {
  const minFreq = parseOptionalInt(args.minFrequency, "minFrequency", 1, 10_000);
  if (minFreq && typeof minFreq === "object") return { ...minFreq, mode: "workflows" };
  const includeIneligible = args.includeIneligible === true;

  const rawWorkflows = deps.loadProfileWorkflows ? await deps.loadProfileWorkflows() : [];
  const index = getSkillIndex(deps.folders, now);
  const pending = await listProposalRows(deps.store, { state: "pending" });
  const all = rankPromotableWorkflows(rawWorkflows, index, pending, {
    includeIneligible: true,
    minFrequency: minFreq ?? DEFAULT_MIN_WORKFLOW_FREQUENCY,
  });
  const shown = includeIneligible ? all : all.filter((item) => item.eligible);
  const eligibleCount = all.filter((item) => item.eligible).length;

  // A rank number from a filtered list points at a different workflow in the
  // default list that promote-workflow uses, so a filtered list shows ids only.
  const numbered = minFreq === undefined || minFreq === DEFAULT_MIN_WORKFLOW_FREQUENCY;
  const text =
    shown.length === 0
      ? "No promotable profile workflows found."
      : [
          `Promotable profile workflows (${eligibleCount} eligible of ${all.length}):`,
          ...(numbered
            ? []
            : [
                "Rank numbers are hidden because --min-frequency changes the ranking. Promote by id, or pass the same --min-frequency with a rank number.",
              ]),
          ...shown.map((item, index) => workflowLine(item, index, numbered)),
        ].join("\n");

  return reply("workflows", true, "ok", text, {
    workflows: shown,
    total: all.length,
    eligibleCount,
    folders: deps.folders,
  });
}

function resolveWorkflow(
  query: string,
  all: readonly PromotableWorkflow[]
): PromotableWorkflow | SkillOperationResult {
  const trimmed = query.trim();
  if (!trimmed) {
    return reply(
      "promote-workflow",
      false,
      "invalid-args",
      "Give workflow as an id, 1-based rank index, or description."
    );
  }
  const byId = all.find((item) => item.id === trimmed);
  if (byId) return byId;

  if (/^\d+$/.test(trimmed)) {
    const idx = Number(trimmed) - 1;
    const eligible = all.filter((item) => item.eligible);
    const pool = idx >= 0 && idx < eligible.length ? eligible : all;
    if (idx >= 0 && idx < pool.length) return pool[idx]!;
    return reply(
      "promote-workflow",
      false,
      "not-found",
      `No profile workflow at index ${trimmed}. Run workflows to see available workflows.`
    );
  }

  const lower = trimmed.toLowerCase();
  const exact = all.filter((item) => item.description.toLowerCase() === lower);
  if (exact.length === 1) return exact[0]!;

  const partial = all.filter((item) => item.description.toLowerCase().includes(lower));
  if (partial.length === 1) return partial[0]!;
  if (partial.length > 1) {
    const names = partial.map((item) => `- ${item.id}: ${item.description}`).join("\n");
    return reply(
      "promote-workflow",
      false,
      "ambiguous",
      `More than one workflow matches "${trimmed}". Give one of these ids:\n${names}`,
      { ids: partial.map((item) => item.id) }
    );
  }
  return reply(
    "promote-workflow",
    false,
    "not-found",
    `No profile workflow matches "${trimmed}". Run workflows to see available workflows.`
  );
}

/**
 * Promotes a profile workflow into a pending `new` 4-part loop-ready `SKILL.md`
 * proposal in `skills.db` (offline deterministic by default, or External API
 * refined with `useModel: true`).
 */
export async function promoteWorkflowMode(
  args: SkillOperationArgs,
  deps: SkillOperationsDeps,
  now: number
): Promise<SkillOperationResult> {
  const maxRetriesParsed = parseOptionalInt(
    args.maxRetries,
    "maxRetries",
    MIN_LOOP_MAX_RETRIES,
    MAX_LOOP_MAX_RETRIES
  );
  if (maxRetriesParsed && typeof maxRetriesParsed === "object") return maxRetriesParsed;
  const maxRetries = normaliseMaxRetries(maxRetriesParsed ?? DEFAULT_LOOP_MAX_RETRIES);

  const minFreqParsed = parseOptionalInt(args.minFrequency, "minFrequency", 1, 10_000);
  if (minFreqParsed && typeof minFreqParsed === "object") return minFreqParsed;
  const minFrequency = minFreqParsed ?? DEFAULT_MIN_WORKFLOW_FREQUENCY;

  const rawWorkflows = deps.loadProfileWorkflows ? await deps.loadProfileWorkflows() : [];
  const index = getSkillIndex(deps.folders, now);
  const pending = await listProposalRows(deps.store, { state: "pending" });
  const all = rankPromotableWorkflows(rawWorkflows, index, pending, {
    includeIneligible: true,
    minFrequency,
  });

  const targetWorkflow = resolveWorkflow(args.workflow ?? "", all);
  if (isReply(targetWorkflow)) return targetWorkflow;

  const blockedReasons = targetWorkflow.ineligibleReasons.filter(
    (reason) => !(args.includeUnvalidated === true && reason === "pending-validation")
  );
  if (blockedReasons.length > 0) {
    return reply(
      "promote-workflow",
      false,
      "ineligible",
      `Workflow "${targetWorkflow.description}" is not eligible (${blockedReasons.join(", ")}).`,
      { workflow: targetWorkflow, reasons: blockedReasons }
    );
  }

  const chosenName = (args.name?.trim() || targetWorkflow.suggestedName).trim();
  if (!SKILL_NAME.test(chosenName)) {
    return reply(
      "promote-workflow",
      false,
      "invalid-name",
      "A new skill name may hold only lower-case letters, digits and single hyphens"
    );
  }

  const requestedFolder =
    args.folder?.trim() || (deps.folders.length === 1 ? deps.folders[0] : undefined);
  const target = watchedTarget("promote-workflow", deps.folders, requestedFolder);
  if (isReply(target)) return target;

  const skillPath = join(target.folder, chosenName, SKILL_FILE_NAME);
  if (existsSync(skillPath)) {
    return reply("promote-workflow", false, "exists", `${skillPath} already exists`);
  }

  const deterministic = generateLoopSkillDeterministic({
    name: chosenName,
    workflow: targetWorkflow,
    matchedSkills: targetWorkflow.matchedSkills,
    maxRetries,
  });

  let content = deterministic.content;
  let summary = deterministic.summary;
  let contract = deterministic.contract;
  let draftedBy: "workflow" | "model" = "workflow";

  if (args.dryRun === true) {
    return reply(
      "promote-workflow",
      true,
      "preview",
      [
        `Preview loop skill ${chosenName} -> ${skillPath} (not saved).`,
        contract.valid
          ? "4-part loop skill contract: passed."
          : `4-part loop skill contract: failed (${contract.missing.join(", ")}).`,
        "",
        content,
      ].join("\n"),
      {
        content,
        summary,
        skillName: chosenName,
        skillPath,
        maxRetries,
        workflow: targetWorkflow,
        contract,
        existingProposalId: pending.find((p) => p.skillName === chosenName)?.id ?? null,
      }
    );
  }

  await deps.store.init();
  if (deps.store.isReadOnly()) {
    return reply("promote-workflow", false, READ_ONLY.code, READ_ONLY.message);
  }

  if (args.useModel === true) {
    const refined = await refineLoopSkillWithModel({
      name: chosenName,
      workflow: targetWorkflow,
      matchedSkills: targetWorkflow.matchedSkills,
      maxRetries,
      baseline: content,
      model: deps.model,
      now: () => now,
    });
    if (!refined.ok) return reply("promote-workflow", false, refined.code, refined.message);
    // A model reply can echo private text or secrets; redact before saving.
    const redact = deps.redactText ?? ((text: string) => text);
    content = redact(refined.content);
    summary = redact(refined.summary);
    contract = refined.contract;
    draftedBy = "model";
  }

  if (!contract.valid) {
    const code = contract.missing.includes("too-large") ? "too-large" : "invalid-reply";
    return reply(
      "promote-workflow",
      false,
      code,
      code === "too-large"
        ? "Generated SKILL.md exceeds the 100 KB proposal size limit."
        : `Generated SKILL.md failed the 4-part loop skill contract (${contract.missing.join(", ")}).`,
      { contract }
    );
  }

  const proposal = await createProposal(
    deps.store,
    {
      kind: "new",
      skillName: chosenName,
      skillPath,
      baseHash: null,
      content,
      diff: lineDiff("", content),
      // The id links this proposal back to its workflow in the Ideas list.
      summary: `${summary} [${targetWorkflow.id}]`,
      evidenceTurnIds: [],
      draftedBy,
    },
    now
  );

  return reply(
    "promote-workflow",
    true,
    "proposed",
    `Saved pending loop-skill proposal ${proposal.id} for ${proposal.skillName}. Review it with show, then apply or reject it.`,
    { proposal, workflow: targetWorkflow, contract, path: skillPath }
  );
}
