import { existsSync } from "node:fs";
import { join } from "node:path";
import { openProfileDb, USER_PROFILES_DB_NAME } from "../storage/profiles/connection.js";
import { readActiveProfileData } from "../storage/profiles/profiles.js";
import type { UserProfileData, UserProfileWorkflow } from "../user-profile/types.js";

export interface ProfileWorkflowLoaderDeps {
  /** Active storage directory that holds `user-profiles.db`. */
  storagePath: string;
  /** Resolves the current user's profile id, or null when unknown. */
  resolveUserId: () => Promise<string | null>;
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
): Promise<UserProfileWorkflow[]> {
  if (!deps.storagePath) return [];
  const dbPath = join(deps.storagePath, USER_PROFILES_DB_NAME);
  if (!existsSync(dbPath)) return [];
  try {
    const db = await openProfileDb(dbPath);
    const userId = await deps.resolveUserId();
    return parseWorkflows(await readActiveProfileData(db, userId));
  } catch {
    return [];
  }
}
