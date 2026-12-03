import { homedir } from "node:os";
import { basename, resolve } from "node:path";
import { log } from "../services/logger.js";
import {
  ACTIVITY_DEFAULT_DAYS,
  ACTIVITY_MAX_DAYS,
  skillActivity,
  type UnusedSkill,
} from "../services/skill-learning/activity.js";
import {
  parseActivityQuery,
  type ActivityQuery,
} from "../services/skill-learning/activity-range.js";
import { ARCHIVED_FOLDER_NAME } from "../services/skill-learning/archive-rule.js";
import {
  archiveSkill,
  blockReasonMessage,
  previewSkillArchive,
} from "../services/skill-learning/skill-archive.js";
import { displayWithRealHome } from "../services/skill-learning/skill-archive-fs.js";
import type { GroupingMethod } from "../services/skill-learning/skill-grouping.js";
import {
  buildSkillIndex,
  type SkillIndex,
  type SkillIndexEntry,
} from "../services/skill-learning/skill-index.js";
import { isSkillLocked } from "../services/storage/skills/locks.js";
import { redactSecrets } from "../utils/redact-secrets.js";
import { expandHome, reply, watchedTarget } from "./skill-operation-reply.js";
import type {
  SkillOperationArgs,
  SkillOperationResult,
  SkillOperationsDeps,
} from "./skill-operations.js";

/**
 * Scope, checks and moves that the Archive all and Auto archive modes share
 * (`skill-archive-bulk-operations.ts`). Each move goes through the single-skill
 * `archiveSkill`; a refusal or a thrown error stays with its own skill.
 */

/** A skill as the caller names it: a name, a `SKILL.md` path, or a preview row. */
export type BulkSkillRef = string | { name?: string; path?: string };

export interface BulkArchiveGroup {
  name: string;
  skills: BulkSkillRef[];
}

export interface BulkArchiveArgs {
  /** Archive all, Auto archive: case-insensitive part of the skill name. */
  query?: string;
  /** Archive all, Auto archive: Activity range in days that decides unused (default 30). */
  days?: number;
  /**
   * Archive all, Auto archive: the other Activity ranges, read like the Activity route
   * reads `bucket`, `month`, `year` and `days`. They win over a bare `days` when `bucket` or
   * `month` is set.
   */
  bucket?: string;
  month?: string;
  year?: number | string;
  /** Auto archive: `similarity` (default) or `name`. */
  method?: GroupingMethod;
  /** Auto archive with confirm: the groups the caller accepts, renamed or dropped. */
  groups?: BulkArchiveGroup[];
  /** Archive all, Auto archive with confirm: the skills the preview showed. */
  skills?: BulkSkillRef[];
}

export interface BulkSkillRow {
  name: string;
  path: string;
  target: string;
}

export interface BulkRefusal {
  name: string;
  path: string;
  code: string;
  message: string;
}

export interface BulkResult {
  name: string;
  path: string | null;
  code: string;
  message?: string;
  group?: string;
  /** Archive id of a moved skill, for restore. */
  id?: string;
}

export const NO_EMBED_REASON =
  "Grouping by similarity needs the embedding model, which is not set up here.";
const NOT_UNUSED = "This skill is not among the unused skills shown, so it stays in place.";
const NOW_USED = "This skill was used after the preview, so it stays in place.";
const LOCKED = "This skill was locked after the preview, so it stays in place.";
export const CONFIRM_LINE =
  "No files changed. Confirm with --yes (CLI) or confirm: true (tool) to archive.";
export const URL_USERINFO = /([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi;

export interface Candidate {
  entry: SkillIndexEntry;
  home: string;
  realDir: string;
}

export interface Scope {
  index: SkillIndex;
  /** Index entries inside the folder and name filter. */
  entries: SkillIndexEntry[];
  /** Unused skills by path, with their lock flag. */
  unused: Map<string, UnusedSkill>;
  homeDir: string;
}

export function isReply(value: object): value is SkillOperationResult {
  return "code" in value;
}

export function parseDays(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return ACTIVITY_DEFAULT_DAYS;
  const days = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isInteger(days) || days < 1) return null;
  return Math.min(days, ACTIVITY_MAX_DAYS);
}

/**
 * The Activity range that decides unused. `bucket` or `month` selects a range the
 * Activity route's own parser reads; otherwise `days` as before.
 */
function activityQueryOf(
  mode: string,
  args: SkillOperationArgs,
  now: number
): ActivityQuery | SkillOperationResult {
  if (args.bucket !== undefined || args.month !== undefined) {
    const params = new URLSearchParams();
    for (const key of ["bucket", "month", "year", "days"] as const) {
      if (args[key] !== undefined && args[key] !== null) params.set(key, String(args[key]));
    }
    const parsed = parseActivityQuery(new URL(`http://omms.invalid/?${params}`), now);
    return "error" in parsed ? reply(mode, false, "invalid-args", parsed.error) : parsed;
  }
  const days = parseDays(args.days);
  if (days === null) {
    return reply(
      mode,
      false,
      "invalid-args",
      `days must be a whole number from 1 to ${ACTIVITY_MAX_DAYS}.`
    );
  }
  return { bucket: "day", days };
}

/** The index, the skills inside `folder` and `query`, and the unused set for the Activity range. */
export async function loadScope(
  mode: string,
  args: SkillOperationArgs,
  deps: SkillOperationsDeps,
  now: number
): Promise<Scope | SkillOperationResult> {
  const activityQuery = activityQueryOf(mode, args, now);
  if (isReply(activityQuery)) return activityQuery;
  let folder: string | null = null;
  if (args.folder) {
    const target = watchedTarget(mode, deps.folders, args.folder);
    if (isReply(target)) return target;
    folder = target.folder;
  }
  const query = args.query?.trim().toLowerCase() ?? "";
  const index = buildSkillIndex(deps.folders);
  const entries = index.entries.filter(
    (e) =>
      (folder === null || resolve(expandHome(e.folder)) === folder) &&
      e.name.toLowerCase().includes(query)
  );
  const activity = await skillActivity(deps.store, index, now, activityQuery);
  const unused = new Map(activity.unused.map((u) => [u.path, u]));
  return { index, entries, unused, homeDir: deps.home ?? homedir() };
}

/** The real folder and archive home of a skill, or why it cannot be archived. */
export function inspect(
  entry: SkillIndexEntry,
  deps: SkillOperationsDeps,
  scope: Scope
): Candidate | BulkRefusal {
  const result = previewSkillArchive(entry.path, deps.folders, scope.index, scope.homeDir, true);
  const refuse = (code: string, message: string) => ({
    name: entry.name,
    path: entry.path,
    code,
    message,
  });
  if (!result.ok) return refuse(result.code, result.message);
  const { preview } = result;
  if (preview.blocked || !preview.homeFolder) {
    const code = preview.blocked ?? "outside-watched";
    return refuse(code, blockReasonMessage(code));
  }
  return { entry, home: preview.homeFolder, realDir: preview.realPath };
}

export function isCandidate(value: Candidate | BulkRefusal): value is Candidate {
  return "realDir" in value;
}

export function targetOf(c: Candidate, homeDir: string, group?: string): string {
  const root = displayWithRealHome(c.home, homeDir).replace(/[\\/]+$/, "");
  return [root, ARCHIVED_FOLDER_NAME, ...(group ? [group] : []), basename(c.realDir)].join("/");
}

export const row = (c: Candidate, homeDir: string, group?: string): BulkSkillRow => ({
  name: c.entry.name,
  path: c.entry.path,
  target: targetOf(c, homeDir, group),
});

/** Unlocked unused skills in scope split into movable ones and refusals, plus the locked count. */
export function previewSet(deps: SkillOperationsDeps, scope: Scope) {
  const movable: Candidate[] = [];
  const refused: BulkRefusal[] = [];
  let locked = 0;
  for (const entry of scope.entries) {
    const unused = scope.unused.get(entry.path);
    if (!unused) continue;
    if (unused.locked) {
      locked += 1;
      continue;
    }
    const inspected = inspect(entry, deps, scope);
    if (isCandidate(inspected)) movable.push(inspected);
    else refused.push(inspected);
  }
  return { movable, refused, locked };
}

export function refusalLines(refused: BulkRefusal[], locked: number): string[] {
  const lines: string[] = [];
  if (locked > 0) lines.push(`Locked and skipped: ${locked}`);
  if (refused.length > 0) {
    lines.push("Cannot archive:", ...refused.map((r) => `- ${r.name} (${r.code}): ${r.message}`));
  }
  return lines;
}

export function resultText(results: BulkResult[]): string {
  const moved = results.filter((r) => r.code === "archived").length;
  const lines = [`Archived ${moved} of ${results.length} skills.`];
  for (const r of results) {
    const where = r.group ? ` into group ${r.group}` : "";
    lines.push(
      r.code === "archived"
        ? `- ${r.name}: archived${where}`
        : `- ${r.name}: not archived (${r.code})${r.message ? `: ${r.message}` : ""}`
    );
  }
  return lines.join("\n");
}

/** One skill through `archiveSkill`. A thrown error becomes this skill's result only. */
export function archiveOne(
  entry: SkillIndexEntry,
  deps: SkillOperationsDeps,
  scope: Scope,
  now: number,
  group?: string
): BulkResult {
  const base = { name: entry.name, path: entry.path, ...(group ? { group } : {}) };
  try {
    const result = archiveSkill(entry.path, deps.folders, scope.index, {
      home: scope.homeDir,
      now,
      ...(group ? { group } : {}),
    });
    if (!result.ok) return { ...base, code: result.code, message: result.message };
    return { ...base, code: "archived", id: result.entry.id };
  } catch (error) {
    log(
      "skills bulk archive: move failed",
      { code: "error", name: (error as Error)?.name },
      "warn"
    );
    const raw = error instanceof Error ? error.message : String(error);
    return { ...base, code: "error", message: redactSecrets(raw) };
  }
}

/**
 * The result for a skill that is no longer unused or is now locked, or null when it can move.
 * The lock is read from the store here, not from the scope snapshot, so a lock set while the
 * confirm runs is seen right before the skill moves.
 */
export async function recheck(
  entry: SkillIndexEntry,
  deps: SkillOperationsDeps,
  scope: Scope
): Promise<BulkResult | null> {
  if (!scope.unused.has(entry.path)) {
    return { name: entry.name, path: entry.path, code: "now-used", message: NOW_USED };
  }
  if (await isSkillLocked(deps.store, entry.path)) {
    return { name: entry.name, path: entry.path, code: "locked", message: LOCKED };
  }
  return null;
}

export function refKey(ref: BulkSkillRef): string {
  if (typeof ref === "string") return ref.trim();
  return (typeof ref.path === "string" ? ref.path : (ref.name ?? "")).trim();
}

export function isRefList(value: unknown): value is BulkSkillRef[] {
  return (
    Array.isArray(value) &&
    value.every(
      (r) =>
        typeof r === "string" ||
        (typeof r === "object" &&
          r !== null &&
          (typeof (r as { path?: unknown }).path === "string" ||
            typeof (r as { name?: unknown }).name === "string"))
    )
  );
}

/** Index entries in scope that `refs` name, by path or name; names that match none are `not-unused`. */
export function resolveRefs(refs: BulkSkillRef[], scope: Scope) {
  const matched: SkillIndexEntry[] = [];
  const missing: BulkResult[] = [];
  for (const ref of refs) {
    const key = refKey(ref);
    const isPath = /[/\\]/.test(key);
    const hits = scope.entries.filter((e) =>
      isPath ? resolve(e.path) === resolve(expandHome(key)) : e.name === key
    );
    if (hits.length === 0) {
      missing.push({
        name: key,
        path: isPath ? key : null,
        code: "not-unused",
        message: NOT_UNUSED,
      });
    }
    matched.push(...hits);
  }
  return { matched, missing };
}

/** Archives each entry not handled yet, after the unused and lock check. */
export async function moveAll(
  entries: SkillIndexEntry[],
  deps: SkillOperationsDeps,
  scope: Scope,
  now: number,
  done: Set<string>,
  group?: string
): Promise<BulkResult[]> {
  const results: BulkResult[] = [];
  for (const entry of entries) {
    if (done.has(entry.path)) continue;
    done.add(entry.path);
    results.push((await recheck(entry, deps, scope)) ?? archiveOne(entry, deps, scope, now, group));
  }
  return results;
}

export function confirmedReply(mode: string, results: BulkResult[]): SkillOperationResult {
  const archived = results.filter((r) => r.code === "archived").length;
  return reply(mode, true, "archived", resultText(results), { results, archived });
}
