import { createHash } from "node:crypto";
import { MIN_WORKFLOW_STEPS } from "../../core/extraction.js";
import type { SkillProposalRow } from "../storage/skills/proposals.js";
import type { UserProfileWorkflow } from "../user-profile/types.js";
import { SKILL_NAME } from "./drafting.js";
import type { SkillIndex, SkillIndexEntry } from "./skill-index.js";

export const DEFAULT_MIN_WORKFLOW_FREQUENCY = 2;
const MAX_SKILL_SLUG_LENGTH = 48;
const MAX_MATCHED_SKILLS = 6;

export type WorkflowIneligibleReason = "pending-validation" | "too-few-steps" | "low-frequency";

export interface PromotableWorkflow {
  /** Stable deterministic id derived from description and ordered steps. */
  id: string;
  description: string;
  steps: string[];
  frequency: number;
  confidence: number;
  lastSeen: number;
  pendingValidation: boolean;
  eligible: boolean;
  ineligibleReasons: WorkflowIneligibleReason[];
  /** 0.00 to 1.00 score combining frequency, confidence and step completeness. */
  readinessScore: number;
  /** Valid kebab-case skill name avoiding watched-skill collisions. */
  suggestedName: string;
  /** Existing watched skills matched from the workflow description and steps. */
  matchedSkills: string[];
  /** Pending proposal id if a waiting proposal already targets `suggestedName`. */
  existingProposalId: string | null;
}

export interface RankWorkflowOptions {
  includeIneligible?: boolean;
  minFrequency?: number;
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "by",
  "change",
  "changes",
  "end",
  "for",
  "from",
  "in",
  "into",
  "is",
  "it",
  "of",
  "on",
  "or",
  "per",
  "the",
  "to",
  "use",
  "with",
]);

function cleanSteps(steps: unknown): string[] {
  if (!Array.isArray(steps)) return [];
  return steps.map((s) => (typeof s === "string" ? s.trim() : "")).filter((s) => s.length > 0);
}

function normaliseText(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/** A profile workflow; `sourceId` is the id of its text before redaction. */
export type RankableWorkflow = UserProfileWorkflow & { sourceId?: string };

/** Stable deterministic id for a profile workflow, invariant to extra whitespace. */
export function workflowId(workflow: Pick<UserProfileWorkflow, "description" | "steps">): string {
  const desc = normaliseText(workflow.description || "");
  const steps = cleanSteps(workflow.steps).map(normaliseText);
  const digest = createHash("sha256")
    .update(`${desc}\0${steps.join("\0")}`)
    .digest("hex");
  return `wf_${digest.slice(0, 12)}`;
}

const TRAILING_CONNECTORS = new Set([
  "a",
  "an",
  "the",
  "in",
  "on",
  "of",
  "to",
  "for",
  "from",
  "into",
  "with",
  "by",
  "at",
  "as",
  "and",
  "or",
  "per",
]);

function truncateSlugWords(raw: string, maxLength: number): string {
  const words = raw.split("-").filter(Boolean);
  if (words.length === 0) return "";
  const kept: string[] = [];
  let length = 0;
  for (const word of words) {
    const nextLen = kept.length === 0 ? word.length : length + 1 + word.length;
    if (nextLen > maxLength) break;
    kept.push(word);
    length = nextLen;
  }
  if (kept.length === 0) {
    return words[0]!.slice(0, maxLength).replace(/-+$/g, "");
  }
  while (kept.length > 1 && TRAILING_CONNECTORS.has(kept[kept.length - 1]!)) {
    kept.pop();
  }
  return kept.join("-");
}

function slugBase(description: string): string {
  const raw = description
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
  const trimmed = truncateSlugWords(raw, MAX_SKILL_SLUG_LENGTH);
  return trimmed && SKILL_NAME.test(trimmed) ? trimmed : "workflow-loop";
}

function capSlug(base: string, suffix: string): string {
  const maxBase = Math.max(1, MAX_SKILL_SLUG_LENGTH - suffix.length);
  const head = truncateSlugWords(base, maxBase) || "workflow";
  return `${head}${suffix}`;
}

/**
 * Derives a valid kebab-case skill name that does not collide with watched
 * skills or with names already suggested for other workflows (`alsoTaken`).
 */
export function suggestLoopSkillName(
  description: string,
  index: SkillIndex,
  alsoTaken: ReadonlySet<string> = new Set()
): string {
  const taken = new Set([...index.entries.map((entry) => entry.name.toLowerCase()), ...alsoTaken]);
  const base = slugBase(description);
  if (!taken.has(base)) return base;
  const withLoop = capSlug(base, "-loop");
  if (!taken.has(withLoop)) return withLoop;
  for (let n = 2; n < 100; n++) {
    const candidate = capSlug(base, `-loop-${n}`);
    if (!taken.has(candidate)) return candidate;
  }
  return capSlug(base, "-loop-x");
}

function tokensOf(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
  return new Set(tokens);
}

/**
 * Finds watched skills referenced directly by name or sharing domain keywords
 * with the workflow description and steps.
 */
export function matchWatchedSkills(
  workflow: Pick<UserProfileWorkflow, "description" | "steps">,
  index: SkillIndex
): string[] {
  if (index.entries.length === 0) return [];
  const fullText = [workflow.description || "", ...cleanSteps(workflow.steps)]
    .join(" ")
    .toLowerCase();
  const workflowTokens = tokensOf(fullText);

  const scored: Array<{ name: string; score: number }> = [];
  const seen = new Set<string>();
  for (const entry of index.entries) {
    const key = entry.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const score = skillOverlapScore(entry, fullText, workflowTokens);
    if (score > 0) scored.push({ name: entry.name, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, MAX_MATCHED_SKILLS)
    .map((item) => item.name);
}

function skillOverlapScore(
  entry: SkillIndexEntry,
  fullText: string,
  workflowTokens: Set<string>
): number {
  const nameLower = entry.name.toLowerCase();
  if (fullText.includes(nameLower)) return 10;
  const nameParts = nameLower.split(/[-_:]+/).filter((part) => part.length >= 3);
  const directPartHits = nameParts.filter(
    (part) => !STOP_WORDS.has(part) && workflowTokens.has(part)
  );
  if (directPartHits.length === 0) return 0;
  const descHits = [...tokensOf(entry.description)].filter((token) => workflowTokens.has(token));
  // Require either a strong domain name token (such as openspec, handoff, orca) or 2+ overlapping tokens.
  const score = directPartHits.length * 2 + Math.min(2, descHits.length);
  return score >= 2 ? score : 0;
}

/** 0.00 to 1.00 readiness score from frequency, confidence and step completeness. */
export function workflowReadinessScore(
  frequency: number,
  confidence: number,
  stepCount: number
): number {
  const freqFactor = Math.min(1, Math.log10(Math.max(0, frequency) + 1) / 3);
  const confFactor = Math.max(0, Math.min(1, Number.isFinite(confidence) ? confidence : 0));
  const stepFactor = Math.min(1, Math.max(0, stepCount) / 8);
  return Math.round((freqFactor * 0.45 + confFactor * 0.35 + stepFactor * 0.2) * 100) / 100;
}

/** Evaluates eligibility reasons for one workflow. */
export function workflowIneligibleReasons(
  workflow: UserProfileWorkflow,
  steps: readonly string[],
  minFrequency: number
): WorkflowIneligibleReason[] {
  const reasons: WorkflowIneligibleReason[] = [];
  if (workflow.pendingValidation === true) reasons.push("pending-validation");
  if (steps.length < MIN_WORKFLOW_STEPS) reasons.push("too-few-steps");
  const freq = Number.isFinite(workflow.frequency) ? workflow.frequency : 0;
  if (freq < minFrequency) reasons.push("low-frequency");
  return reasons;
}

/**
 * Ranks profile workflows for promotion into loop-ready skills. Eligible
 * workflows sort first, then by readiness score, frequency, confidence and
 * description.
 */
export function rankPromotableWorkflows(
  workflows: readonly RankableWorkflow[],
  index: SkillIndex,
  existingProposals: readonly SkillProposalRow[] = [],
  options: RankWorkflowOptions = {}
): PromotableWorkflow[] {
  const minFrequency = Math.max(
    1,
    Math.floor(options.minFrequency ?? DEFAULT_MIN_WORKFLOW_FREQUENCY)
  );
  // Promotion writes `[wf_…]` into the proposal summary. Link by that id, since a
  // suggested name can move to another workflow once a watched skill takes it.
  // Older proposals without an id still link by name.
  const pendingById = new Map<string, string>();
  const pendingByName = new Map<string, string>();
  for (const proposal of existingProposals) {
    if (proposal.state !== "pending") continue;
    const marked = /\[(wf_[0-9a-f]{12})\]/.exec(proposal.summary ?? "")?.[1];
    if (marked) {
      if (!pendingById.has(marked)) pendingById.set(marked, proposal.id);
    } else if (!pendingByName.has(proposal.skillName)) {
      pendingByName.set(proposal.skillName, proposal.id);
    }
  }

  // Two workflows must not share a suggested name, or both would link one proposal.
  const suggested = new Set<string>();
  const ranked = workflows
    .map((workflow): PromotableWorkflow => {
      const description = (workflow.description || "").trim();
      const steps = cleanSteps(workflow.steps);
      const frequency = Number.isFinite(workflow.frequency) ? workflow.frequency : 0;
      const confidence = Number.isFinite(workflow.confidence) ? workflow.confidence : 0;
      const ineligibleReasons = workflowIneligibleReasons(workflow, steps, minFrequency);
      const id = workflow.sourceId ?? workflowId({ description, steps });
      const suggestedName = suggestLoopSkillName(description, index, suggested);
      suggested.add(suggestedName);
      return {
        id,
        description,
        steps,
        frequency,
        confidence,
        lastSeen: Number.isFinite(workflow.lastSeen) ? workflow.lastSeen : 0,
        pendingValidation: workflow.pendingValidation === true,
        eligible: ineligibleReasons.length === 0,
        ineligibleReasons,
        readinessScore: workflowReadinessScore(frequency, confidence, steps.length),
        suggestedName,
        matchedSkills: matchWatchedSkills({ description, steps }, index),
        existingProposalId: pendingById.get(id) ?? pendingByName.get(suggestedName) ?? null,
      };
    })
    .filter((item) => item.description.length > 0)
    .filter((item) => (options.includeIneligible ? true : item.eligible));

  return ranked.sort(
    (a, b) =>
      Number(b.eligible) - Number(a.eligible) ||
      b.readinessScore - a.readinessScore ||
      b.frequency - a.frequency ||
      b.confidence - a.confidence ||
      a.description.localeCompare(b.description)
  );
}
