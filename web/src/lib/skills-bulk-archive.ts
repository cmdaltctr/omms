import type { ActivityRange } from "./skill-activity";
import { archiveReasonText } from "./skills-api";

/*
 * Pure parts of Archive all and Auto archive: the request bodies, the group
 * name check that mirrors the server, target paths after a rename, the result
 * summary and the words for refusal codes. The dialogs only draw them.
 */

export type GroupingMethod = "similarity" | "name";

/** What the Unused list shows now; the server acts on the same scope. */
export type BulkScope = { folder?: string; query?: string; days: number };

export type BulkRow = { name: string; path: string; target: string };
export type BulkRefusal = { name: string; path: string; code: string; message: string };
export type BulkResult = {
  name: string;
  path: string | null;
  code: string;
  message?: string;
  group?: string;
  id?: string;
};
export type BulkGroup = { name: string; skills: BulkRow[] };

export type ArchiveAllPreview = { skills: BulkRow[]; locked: number; refused: BulkRefusal[] };
export type AutoArchivePreview = {
  /** The method that ran; "name" after a fallback. */
  method: GroupingMethod;
  fallbackReason?: string;
  groups: BulkGroup[];
  flat: BulkRow[];
  locked: number;
  refused: BulkRefusal[];
};
export type BulkConfirmed = { results: BulkResult[]; archived: number };

/** The server decides unused by whole days; only the last 30 days can be sent from this page. */
const LAST_DAYS = 30;

/** The days the Unused list covers, or null when it covers a month or a year. */
export function rangeDays(range: ActivityRange): number | null {
  return range.bucket === "day" && !range.month ? LAST_DAYS : null;
}

/** The scope fields of every bulk request: the folder, the name filter and the days. */
export function bulkScopeBody(scope: BulkScope): Record<string, unknown> {
  const query = scope.query?.trim() ?? "";
  return {
    ...(scope.folder ? { folder: scope.folder } : {}),
    ...(query ? { query } : {}),
    days: scope.days,
  };
}

/** Confirm sends the previewed paths, so a skill used since the preview reports `now-used`. */
export function archiveAllConfirmBody(scope: BulkScope, skills: BulkRow[]) {
  return { ...bulkScopeBody(scope), confirm: true, skills: skills.map((s) => s.path) };
}

export function autoArchiveConfirmBody(
  scope: BulkScope,
  method: GroupingMethod,
  groups: BulkGroup[],
  skills: BulkRow[]
) {
  return {
    ...bulkScopeBody(scope),
    method,
    confirm: true,
    groups: groups.map((g) => ({ name: g.name, skills: g.skills.map((s) => s.path) })),
    skills: skills.map((s) => s.path),
  };
}

export const GROUP_NAME_MAX = 40;
export type GroupNameCode =
  "group-empty" | "group-too-long" | "group-reserved" | "group-bad-characters" | "group-bad-dashes";

/**
 * The server rule for a group name, in the server's order: not empty, at most 40
 * characters, not `archived`, lowercase letters, digits and dashes, and single
 * dashes inside. Null when the name is fine.
 */
export function groupNameProblem(name: string): GroupNameCode | null {
  if (!name) return "group-empty";
  if (name.length > GROUP_NAME_MAX) return "group-too-long";
  if (name === "archived") return "group-reserved";
  if (!/^[a-z0-9-]+$/.test(name)) return "group-bad-characters";
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) return "group-bad-dashes";
  return null;
}

/**
 * A preview target with another group folder, or none. The target ends in
 * `<group>/<name>` for a grouped skill and `<name>` for a flat one.
 */
export function retargetGroup(target: string, group: string | null): string {
  const parts = target.split("/");
  const name = parts.pop() ?? "";
  parts.pop();
  return [...parts, ...(group ? [group] : []), name].join("/");
}

export function summariseResults(results: BulkResult[]): {
  moved: BulkResult[];
  refused: BulkResult[];
} {
  return {
    moved: results.filter((r) => r.code === "archived"),
    refused: results.filter((r) => r.code !== "archived"),
  };
}

/** English messages; the dialogs translate them. */
const BULK_REASON_TEXT: Record<string, string> = {
  "now-used": "This skill was used after the preview, so it stays in place.",
  locked: "This skill was locked after the preview, so it stays in place.",
  "not-unused": "This skill is not among the unused skills shown, so it stays in place.",
  "recording-off":
    "Skill learning is off, so OMMS cannot tell which skills are unused. Turn it on in Settings under Skill learning.",
  "groups-required": "The group list is missing. Reload the preview and try again.",
  "group-empty": "Give the group a name.",
  "group-too-long": "A group name can have at most 40 characters.",
  "group-reserved": "The name archived is reserved. Pick another group name.",
  "group-bad-characters": "A group name can use only lowercase letters, numbers and dashes.",
  "group-bad-dashes": "A group name cannot start or end with a dash, or hold two dashes in a row.",
  "group-is-skill":
    "A skill already sits in the archive under this group name. Pick another group name.",
};

/** Words for a bulk refusal code; single skill codes use the archive wording, the rest keep the server text. */
export function bulkReasonText(
  code: string | null | undefined,
  fallback: string,
  translate: (key: string) => string
): string {
  const key = code ? BULK_REASON_TEXT[code] : undefined;
  return key ? translate(key) : archiveReasonText(code, fallback, translate);
}

/** The server's fallback reason that already says what By similarity needs. */
const NO_EMBED_REASON =
  "Grouping by similarity needs the embedding model, which is not set up here.";

/** One line for the fallback: By similarity needs the embedding model, and why it did not run. */
export function fallbackLine(reason: string, translate: (key: string) => string): string {
  return reason === NO_EMBED_REASON
    ? translate(reason)
    : `${translate("By similarity needs the embedding model.")} ${translate(reason)}`;
}
