import { existsSync } from "node:fs";
import { join } from "node:path";
import { openProfileDb, USER_PROFILES_DB_NAME } from "../storage/profiles/connection.js";
import { readActiveProfileData } from "../storage/profiles/profiles.js";
import type { UserProfileData, UserProfileWorkflow } from "../user-profile/types.js";
import { workflowId, type RankableWorkflow } from "../user-profile/workflow-id.js";

export interface ProfileWorkflowLoaderDeps {
  /** Active storage directory that holds `user-profiles.db`. */
  storagePath: string;
  /** Resolves the current user's profile id, or null when unknown. */
  resolveUserId: () => Promise<string | null>;
  /** Removes `<private>` text and secrets from each description and step. */
  redact?: (text: string) => string;
}

function parseWorkflows(raw: string | null): UserProfileWorkflow[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as Partial<UserProfileData>;
    return Array.isArray(parsed.workflows) ? parsed.workflows : [];
  } catch {
    return [];
  }
}

/**
 * Strictly read-only loader for active profile workflows. Returns `[]` without
 * creating `user-profiles.db` when the file or table does not exist.
 */
export async function loadProfileWorkflowsFromStorage(
  deps: ProfileWorkflowLoaderDeps
): Promise<RankableWorkflow[]> {
  if (!deps.storagePath) return [];
  const dbPath = join(deps.storagePath, USER_PROFILES_DB_NAME);
  if (!existsSync(dbPath)) return [];
  const db = await openProfileDb(dbPath);
  const userId = await deps.resolveUserId();
  const workflows = parseWorkflows(await readActiveProfileData(db, userId));
  const redact = deps.redact;
  if (!redact) return workflows;
  // The id comes from the unredacted text, so the profile card can still find it.
  return workflows.map((workflow) => ({
    ...workflow,
    sourceId: workflowId(workflow),
    description: redact(workflow.description ?? ""),
    steps: Array.isArray(workflow.steps) ? workflow.steps.map((step) => redact(step)) : [],
  }));
}
