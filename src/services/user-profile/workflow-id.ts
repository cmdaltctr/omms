import { createHash } from "node:crypto";
import type { UserProfileWorkflow } from "./types.js";

/**
 * Workflow promotion ids. Lives with the profile code so the profile API
 * can import it without reaching the skill store (host-neutral boundary).
 */

export function cleanSteps(steps: unknown): string[] {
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
