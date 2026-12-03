const normaliseText = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

/** Same id as `workflowId` in src/services/skill-learning/workflow-ranking.ts. */
export async function profileWorkflowId(
  description: string,
  steps: readonly unknown[]
): Promise<string> {
  const clean = steps
    .map((step) => (typeof step === "string" ? step.trim() : ""))
    .filter((step) => step.length > 0)
    .map(normaliseText);
  const bytes = new TextEncoder().encode(`${normaliseText(description)}\0${clean.join("\0")}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `wf_${hex.slice(0, 12)}`;
}
