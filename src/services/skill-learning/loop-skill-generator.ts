import { z } from "zod";
import {
  recordProfileFailure,
  skillDraftBackoff,
  type Backoff,
} from "../../core/profile-backoff.js";
import {
  ProfileModelError,
  profileFailureCode,
  profileResultCode,
  type ProfileFailureCode,
} from "../../core/profile-failure.js";
import { HOSTS, HOST_INFO } from "../../shared/hosts.js";
import type { ToolCallResult } from "../ai/providers/base-provider.js";
import type { UserProfileWorkflow } from "../user-profile/types.js";
import { MAX_PROPOSED_BYTES } from "./agent-proposals.js";
import {
  SKILL_NAME,
  tool,
  withFinalNewline,
  type DraftFailure,
  type SkillModel,
} from "./drafting.js";
import { readFrontMatter } from "./skill-index.js";

export const DEFAULT_LOOP_MAX_RETRIES = 3;
export const MIN_LOOP_MAX_RETRIES = 1;
export const MAX_LOOP_MAX_RETRIES = 10;

export type LoopContractMissingPart =
  | "frontmatter-name"
  | "frontmatter-description"
  | "when-to-use"
  | "workflow-steps"
  | "verify-and-retry-loop"
  | "retry-cap"
  | "exhaustion-rule"
  | "stop-gates"
  | "too-large";

export interface LoopSkillContractStatus {
  valid: boolean;
  parts: {
    frontmatterAndTriggers: boolean;
    orderedSteps: boolean;
    verifyAndRetryLoop: boolean;
    stopGates: boolean;
  };
  missing: LoopContractMissingPart[];
}

export interface GenerateLoopSkillInput {
  name: string;
  workflow: Pick<
    UserProfileWorkflow,
    "description" | "steps" | "frequency" | "confidence" | "pendingValidation"
  >;
  matchedSkills?: readonly string[];
  maxRetries?: number;
}

export interface GeneratedLoopSkill {
  content: string;
  summary: string;
  maxRetries: number;
  checks: string[];
  contract: LoopSkillContractStatus;
}

export interface RefineLoopSkillInput extends GenerateLoopSkillInput {
  baseline: string;
  model: SkillModel;
  now?: () => number;
  backoff?: Backoff;
}

export type RefineLoopSkillResult =
  | {
      ok: true;
      content: string;
      summary: string;
      contract: LoopSkillContractStatus;
    }
  | DraftFailure;

const RefineReply = z.object({
  content: z.string().min(1),
  summary: z.string().min(1),
});

const REFINE_LOOP_TOOL = tool(
  "write_loop_skill",
  "Return the refined 4-part loop-ready SKILL.md and a short summary",
  {
    content: {
      type: "string",
      description:
        "Full SKILL.md including YAML frontmatter and sections: ## When to use, ## Workflow steps, ## Verify-and-retry loop, and ## Stop gates",
    },
    summary: {
      type: "string",
      description: "One sentence summarising the loop skill and what was refined",
    },
  }
);

/** Host names from the host registry, for example "Pi, OpenCode, Claude Code, or Antigravity". */
function hostList(conjunction: "and" | "or"): string {
  const labels = HOSTS.map((host) => HOST_INFO[host].label);
  if (labels.length < 2) return labels.join("");
  return `${labels.slice(0, -1).join(", ")}, ${conjunction} ${labels[labels.length - 1]}`;
}

const REFINE_LOOP_SYSTEM = [
  "You refine a loop-ready coding agent skill file (SKILL.md) derived from a validated user workflow.",
  `Keep the exact YAML frontmatter \`name\` and improve \`description\` so ${hostList("and")} load it accurately.`,
  "Preserve all four required sections verbatim in heading structure: `## When to use`, `## Workflow steps`, `## Verify-and-retry loop`, and `## Stop gates`.",
  "Keep all ordered workflow steps, reference any matching watched skills where helpful, keep the explicit `Max retries: <N>` cap and exhaustion escalation rule, and keep explicit stop gates prohibiting git commit, git push, PR merge, and destructive actions without user approval.",
  "Write plain British English without em dashes. Call the write_loop_skill tool.",
].join(" ");

const COMMAND_PATTERN =
  /\b((?:bun|npm|pnpm|yarn|uv|pytest|cargo|go|php|composer)\s+(?:run\s+)?[a-z0-9:_./-]+(?:\s+[a-z0-9:_./=-]+){0,3})(?=$|[\s,;)\]"'])/gi;

const PROSE_STOP_TOKENS = new Set([
  "and",
  "or",
  "then",
  "to",
  "in",
  "on",
  "for",
  "across",
  "before",
  "after",
  "until",
  "while",
  "from",
  "into",
  "the",
  "read",
]);

function trimTrailingProse(cmd: string): string {
  const parts = cmd.split(/\s+/);
  const kept: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const token = parts[i]!;
    if (i >= 2 && PROSE_STOP_TOKENS.has(token.toLowerCase())) break;
    kept.push(token);
  }
  return kept.join(" ");
}

/** Extracts concrete shell verification commands mentioned in workflow steps. */
export function extractVerificationChecks(steps: readonly string[]): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const step of steps) {
    for (const match of step.matchAll(COMMAND_PATTERN)) {
      const raw = match[1]?.trim();
      if (!raw) continue;
      // A single full stop ends the sentence; `./...` style arguments keep theirs.
      const cmd = trimTrailingProse(raw).replace(/(?<=[^\s.])\.$/, "");
      const lower = cmd.toLowerCase();
      if (lower.startsWith("bun install") || lower.startsWith("npm install")) continue;
      if (!seen.has(lower)) {
        seen.add(lower);
        found.push(cmd);
      }
    }
  }
  return found;
}

/** Sanitises a single-line YAML scalar so quotes or newlines cannot break frontmatter. */
function yamlQuoted(value: string): string {
  const singleLine = value
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const escaped = singleLine.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${escaped}"`;
}

/** Clamps and validates a retry cap to 1..10. */
export function normaliseMaxRetries(value: number | undefined): number {
  if (value === undefined) return DEFAULT_LOOP_MAX_RETRIES;
  if (!Number.isInteger(value) || value < MIN_LOOP_MAX_RETRIES || value > MAX_LOOP_MAX_RETRIES) {
    throw new RangeError(
      `maxRetries must be an integer between ${MIN_LOOP_MAX_RETRIES} and ${MAX_LOOP_MAX_RETRIES}`
    );
  }
  return value;
}

function sectionBody(markdown: string, heading: string): string | null {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const start = new RegExp(`^##\\s+${escaped}\\s*$`, "im").exec(markdown);
  if (!start) return null;
  const rest = markdown.slice(start.index + start[0].length);
  const next = /^##\s+\S/m.exec(rest);
  return (next ? rest.slice(0, next.index) : rest).trim();
}

export interface LoopContractOptions {
  expectedMaxRetries?: number;
  minSteps?: number;
}

/** Validates that a SKILL.md satisfies the 4-part loop-ready contract. */
export function validateLoopSkillMarkdown(
  content: string,
  expectedName: string,
  options: LoopContractOptions = {}
): LoopSkillContractStatus {
  const missing: LoopContractMissingPart[] = [];
  if (Buffer.byteLength(content, "utf8") > MAX_PROPOSED_BYTES) {
    missing.push("too-large");
  }
  const front = readFrontMatter(content);
  const nameOk = Boolean(front.name && front.name === expectedName && SKILL_NAME.test(front.name));
  if (!nameOk) missing.push("frontmatter-name");
  const descOk = Boolean(front.description && front.description.trim().length > 0);
  if (!descOk) missing.push("frontmatter-description");

  const whenBody = sectionBody(content, "When to use");
  const whenOk = Boolean(whenBody && whenBody.length >= 10);
  if (!whenOk) missing.push("when-to-use");

  const stepsBody = sectionBody(content, "Workflow steps");
  const numberedSteps = stepsBody ? (stepsBody.match(/^\s*\d+\.\s+\S/gm)?.length ?? 0) : 0;
  const requiredSteps = Math.max(3, options.minSteps ?? 3);
  const stepsOk = numberedSteps >= requiredSteps;
  if (!stepsOk) missing.push("workflow-steps");

  const loopBody = sectionBody(content, "Verify-and-retry loop");
  const loopSectionOk = Boolean(loopBody && loopBody.length >= 20);
  if (!loopSectionOk) missing.push("verify-and-retry-loop");
  // A cap such as `3.5` is not an integer cap; a sentence-ending full stop is fine.
  const retryMatch = loopBody?.match(/max(?:imum)?\s+retries\s*:\s*([1-9]|10)(?![\d.,]\d)\b/i);
  const retryCapOk = Boolean(
    retryMatch &&
    (options.expectedMaxRetries === undefined ||
      Number(retryMatch[1]) === options.expectedMaxRetries)
  );
  if (!retryCapOk) missing.push("retry-cap");
  const exhaustionOk = Boolean(
    loopBody &&
    /(?:exhaust|after\s+\d+|reaches?\s+the\s+cap|stops?\s+retrying|escalat)/i.test(loopBody)
  );
  if (!exhaustionOk) missing.push("exhaustion-rule");

  const stopBody = sectionBody(content, "Stop gates");
  const stopLower = (stopBody ?? "").toLowerCase();
  const hasApprovalGate =
    /(?:require|ask|explicit|approval|confirm|never|do\s+not|don't|prohibit|forbid|must\s+not|stop\s+before)/.test(
      stopLower
    );
  // A clause that permits an action without approval contradicts the gate. A
  // clause that forbids it ("Do not commit ... without user approval") does not.
  // Clauses split at sentence ends and semicolons, so a forbidding word in one
  // clause cannot excuse a permission in the next. Inline code is dropped and a
  // full stop counts only before a space, so `package.json` stays one clause.
  const contradictsGate = stopLower
    .replace(/`[^`\n]*`/g, "code")
    .split(/[\n;!?]+|\.(?=\s|$)|\bbut\b/)
    .some(
      (line) =>
        /(?:without\s+(?:user\s+)?approval|auto[- ]?(?:commit|push|merge)|automatically\s+(?:commit|push|merge|delete))/.test(
          line
        ) && !/(?:\bnever\b|\bdo\s+not\b|\bdon't\b|\bmust\s+not\b|\bprohibit|\bforbid)/.test(line)
    );
  const stopGatesOk = Boolean(
    stopBody &&
    hasApprovalGate &&
    !contradictsGate &&
    stopLower.includes("commit") &&
    stopLower.includes("push") &&
    /\bmerg(?:e|ing)\b/.test(stopLower) &&
    /(?:destruct|delete|remove|force)/.test(stopLower)
  );
  if (!stopGatesOk) missing.push("stop-gates");

  return {
    valid: missing.length === 0,
    parts: {
      frontmatterAndTriggers: nameOk && descOk && whenOk,
      orderedSteps: stepsOk,
      verifyAndRetryLoop: loopSectionOk && retryCapOk && exhaustionOk,
      stopGates: stopGatesOk,
    },
    missing,
  };
}

function titleCase(text: string): string {
  const clean = text.trim();
  return clean ? clean[0]!.toUpperCase() + clean.slice(1) : "Workflow Loop";
}

function annotateStepWithSkills(step: string, matchedSkills: readonly string[]): string {
  const lower = step.toLowerCase();
  const hinted: string[] = [];
  for (const skill of matchedSkills) {
    if (lower.includes(skill.toLowerCase())) continue;
    if (skill === "openspec-propose" && /\bpropos/i.test(lower)) hinted.push(`/${skill}`);
    else if (skill === "openspec-apply-change" && /\b(?:implement|apply|tasks)\b/i.test(lower)) {
      hinted.push(`/${skill}`);
    } else if (skill === "openspec-verify-change" && /\bverif/i.test(lower)) {
      hinted.push(`/${skill}`);
    } else if (skill === "openspec-archive-change" && /\barchiv/i.test(lower)) {
      hinted.push(`/${skill}`);
    } else if (skill === "s-handoff" && /\b(?:handoff|handover|pr|report)\b/i.test(lower)) {
      hinted.push(`/${skill}`);
    }
  }
  return hinted.length > 0 ? `${step} (see ${hinted.join(", ")})` : step;
}

/** Deterministic offline 4-part loop-ready `SKILL.md` generator (zero LLM calls). */
export function generateLoopSkillDeterministic(input: GenerateLoopSkillInput): GeneratedLoopSkill {
  const maxRetries = normaliseMaxRetries(input.maxRetries);
  const steps = input.workflow.steps.map((s) => s.trim()).filter((s) => s.length > 0);
  const descriptionText = input.workflow.description.trim();
  const matched = [...new Set((input.matchedSkills ?? []).filter(Boolean))];
  const checks = extractVerificationChecks(steps);
  const freq = Math.max(0, Math.round(input.workflow.frequency || 0));
  const confPct = Math.round(Math.max(0, Math.min(1, input.workflow.confidence || 0)) * 100);

  const hosts = hostList("or");
  const frontmatterDescription = `Run the repeatable loop workflow: ${descriptionText}. Use when the user asks to execute, verify, and iterate on this workflow end to end across ${hosts}.`;

  const provenance = input.workflow.pendingValidation === true ? "an unvalidated" : "a validated";
  const lines: string[] = [
    "---",
    `name: ${yamlQuoted(input.name)}`,
    `description: ${yamlQuoted(frontmatterDescription)}`,
    "---",
    "",
    `# ${titleCase(descriptionText)}`,
    "",
    `Promoted from ${provenance} OMMS profile workflow (${freq} recorded runs, ${confPct}% confidence, ${steps.length} steps).`,
    "",
    "## When to use",
    "",
    `- Use this skill when the user asks to run or automate: "${descriptionText}".`,
    `- Trigger phrasing: "/${input.name}", "run the ${input.name} loop", or requests matching the workflow steps below in ${hosts}.`,
  ];

  if (matched.length > 0) {
    lines.push(
      `- Related watched skills to coordinate with: ${matched.map((s) => `\`/${s}\``).join(", ")}.`
    );
  }

  lines.push("", "## Workflow steps", "");
  steps.forEach((step, idx) => {
    lines.push(`${idx + 1}. ${annotateStepWithSkills(step, matched)}`);
  });

  lines.push(
    "",
    "## Verify-and-retry loop",
    "",
    `- Max retries: ${maxRetries}`,
    "- Run the concrete verification checks below after each implementation or fix pass:"
  );

  if (checks.length > 0) {
    for (const check of checks) {
      lines.push(`  - \`${check}\``);
    }
  } else {
    lines.push(
      "  - Run the repository's focused failing test first, then the project's local check and test suite."
    );
  }

  lines.push(
    "- Loop rule: confirm the failing test reproduces the defect before editing, apply a minimal fix, and re-run verification until every check exits 0.",
    `- Exhaustion rule: if verification still fails after ${maxRetries} retries, stop retrying immediately, report the exact failing command, raw error output, and suspected root cause to the user, and wait for direction. Never weaken or skip tests to make a check pass.`,
    "",
    "## Stop gates",
    "",
    "- Require explicit user approval before running `git commit`.",
    "- Require explicit user approval before running `git push` or opening/updating a remote pull request.",
    "- Require explicit user approval before merging any pull request.",
    "- Require explicit user approval before destructive actions (deleting files, removing worktrees or branches, force-pushing, or mutating live stores outside a scratch `HOME`).",
    "- Stop cleanly once verification passes and report exact checks, changed files, and next actions."
  );

  const content = withFinalNewline(lines.join("\n"));
  const contract = validateLoopSkillMarkdown(content, input.name);
  const summary = `Loop-ready skill promoted offline from profile workflow "${descriptionText}" (${freq} runs, ${steps.length} steps, max ${maxRetries} retries).`;

  return { content, summary, maxRetries, checks, contract };
}

const FAILURE_TEXT: Partial<Record<ProfileFailureCode, string>> = {
  "not-configured": "The external API is not set up. Set it up in the External API card.",
  "invalid-reply":
    "The model reply did not satisfy the 4-part loop skill contract, so nothing was saved. Try again.",
  timeout: "The model did not reply in time",
};

function failRefine(code: ProfileFailureCode, now: () => number, backoff: Backoff): DraftFailure {
  recordProfileFailure(
    null,
    "Loop skill refinement failed",
    new ProfileModelError(code),
    now(),
    backoff
  );
  return { ok: false, code, message: FAILURE_TEXT[code] ?? `Refinement failed: ${code}` };
}

/**
 * Refines a deterministic loop skill baseline through the configured External API
 * model and validates the reply against the 4-part contract.
 */
export async function refineLoopSkillWithModel(
  input: RefineLoopSkillInput
): Promise<RefineLoopSkillResult> {
  const now = input.now ?? Date.now;
  const backoff = input.backoff ?? skillDraftBackoff;
  if (!input.model.ready) return failRefine("not-configured", now, backoff);

  const maxRetries = normaliseMaxRetries(input.maxRetries);
  const matched = input.matchedSkills?.length ? input.matchedSkills.join(", ") : "(none)";
  const user = [
    `Skill name: ${input.name}`,
    `Max retries: ${maxRetries}`,
    `Matched watched skills: ${matched}`,
    `Workflow description: ${input.workflow.description}`,
    `Recorded frequency: ${input.workflow.frequency}, confidence: ${input.workflow.confidence}`,
    `Deterministic baseline SKILL.md:\n<<<\n${input.baseline}\n>>>`,
  ].join("\n\n");

  let result: ToolCallResult;
  try {
    result = await input.model.callTool(REFINE_LOOP_SYSTEM, user, REFINE_LOOP_TOOL);
  } catch (error) {
    return failRefine(profileFailureCode(error), now, backoff);
  }
  if (!result.success) return failRefine(profileResultCode(result), now, backoff);

  const parsed = RefineReply.safeParse(result.data);
  if (!parsed.success) return failRefine("invalid-reply", now, backoff);

  const content = withFinalNewline(parsed.data.content);
  const sourceSteps = input.workflow.steps.filter((s) => s.trim().length > 0).length;
  const contract = validateLoopSkillMarkdown(content, input.name, {
    expectedMaxRetries: maxRetries,
    minSteps: sourceSteps,
  });
  if (!contract.valid) return failRefine("invalid-reply", now, backoff);

  backoff.recordSuccess();
  return {
    ok: true,
    content,
    summary: parsed.data.summary.trim(),
    contract,
  };
}
