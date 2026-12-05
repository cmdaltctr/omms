import {
  hostUseRows,
  lastUsedByPathRows,
  methodUseRows,
  projectUseRows,
} from "../storage/skills/breakdown-queries.js";
import {
  bucketUseRows,
  dailyUseRows,
  skillUseRows,
  usedMonthRows,
  type SkillsDb,
} from "../storage/skills/turn-queries.js";
import {
  ACTIVITY_DEFAULT_TOP,
  activityWindow,
  previousWindow,
  utcYear,
  type ActivityBucket,
  type ActivityQuery,
} from "./activity-range.js";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { listSkillLocks, pruneSkillLocks } from "../storage/skills/locks.js";
import { indexPayloadJson } from "./archive-rule.js";
import { relinkMovedSkills } from "./moved-skills.js";
import { publicDescription, type SkillIndex } from "./skill-index.js";
import type { SkillStore, SkillUseMethod } from "../storage/skills/store.js";

/** The per-skill chart always shows this many days. */
export const SKILL_DAILY_DAYS = 30;
export { ACTIVITY_DEFAULT_DAYS, ACTIVITY_MAX_DAYS } from "./activity-range.js";

export interface DailyUses {
  /** UTC day, `YYYY-MM-DD`. */
  day: string;
  /** Turns that used the skill that day. */
  uses: number;
  /** Of those turns, the ones with a failed tool call after the skill was used. */
  failed: number;
}

/** Uses in one UTC period: a day `YYYY-MM-DD`, a month `YYYY-MM` or a year `YYYY`. */
export interface PeriodUses {
  key: string;
  uses: number;
  failed: number;
}

export const ACTIVITY_MAX_PROJECTS = 8;

export interface HostUses {
  host: string;
  uses: number;
  failed: number;
}

export interface ProjectUses {
  project: string | null;
  uses: number;
  failed: number;
}

export interface MethodUses {
  method: SkillUseMethod;
  uses: number;
  failed: number;
}

export interface PreviousTotals {
  uses: number;
  failed: number;
  activeSkills: number;
  start: number;
  end: number;
}

export interface UnusedSkill {
  name: string;
  path: string;
  /** All-time most recent recorded use timestamp, or `null` if never used. */
  lastUsedAt: number | null;
  /** True while the skill is locked, so Archive all and Auto archive skip it. */
  locked: boolean;
  /** Front matter `description`, `<private>` text removed, at most 1,000 characters; empty when none. */
  description: string;
}

export interface SkillActivity {
  bucket: ActivityBucket;
  /** One entry per period of the window, oldest first, zero-filled. */
  series: PeriodUses[];
  /** The day series as `{ day }` rows, as before. Empty for months and years. */
  days: DailyUses[];
  topSkills: { name: string; path: string | null; uses: number; failed: number }[];
  /** Distinct skills used in the window, so a list of the top skills knows when to stop. */
  topTotal: number;
  hosts: HostUses[];
  projects: ProjectUses[];
  /** Distinct projects with a use in the window; `null` counts as one. */
  projectTotal: number;
  methods: MethodUses[];
  previous: PreviousTotals | null;
  unused: UnusedSkill[];
  totals: { uses: number; failed: number; activeSkills: number };
  /** Months with a use, and years with a use plus this year, newest first. */
  available: { months: string[]; years: number[] };
}

function fillKeys(keys: string[], rows: Record<string, unknown>[]): PeriodUses[] {
  const byKey = new Map(rows.map((r) => [String(r.key), r]));
  return keys.map((key) => {
    const row = byKey.get(key);
    return { key, uses: Number(row?.uses ?? 0), failed: Number(row?.failed ?? 0) };
  });
}

const asDays = (series: PeriodUses[]): DailyUses[] =>
  series.map(({ key, uses, failed }) => ({ day: key, uses, failed }));

/**
 * A lock is stale when its `SKILL.md` is gone but the folder that held the
 * skill is still there. A folder that is also missing (an unmounted drive) keeps
 * the lock, so the skill is still protected when the drive returns.
 */
const lockIsStale = (path: string): boolean =>
  !existsSync(path) && existsSync(dirname(dirname(path)));

/** The locked paths. With `prune`, locks of skills that no longer exist are removed first. */
async function lockedPaths(store: SkillStore, prune: boolean): Promise<Set<string>> {
  if (prune) await pruneSkillLocks(store, lockIsStale);
  return new Set((await listSkillLocks(store)).map((l) => l.skillPath));
}

const entriesJson = (index: SkillIndex) => indexPayloadJson(index);

/**
 * One skill's uses and failed turns for each of the last 30 UTC days, oldest
 * first, with zero days included. A missing `skills.db` gives all zeros and
 * stays missing.
 */
export async function skillDaily(
  store: SkillStore,
  index: SkillIndex,
  skill: { name: string; path: string | null },
  now: number
): Promise<DailyUses[]> {
  const window = activityWindow({ bucket: "day", days: SKILL_DAILY_DAYS }, now, null);
  const db = await store.existingDb();
  if (!db) return asDays(fillKeys(window.keys, []));
  const rows = await dailyUseRows(db, entriesJson(index), window.start, skill);
  return asDays(fillKeys(window.keys, rows));
}

/** Every month with a use, newest first, and those years plus the year of `now`. */
async function availablePeriods(db: SkillsDb | null, json: string, now: number) {
  const rows = db ? await usedMonthRows(db, json) : [];
  const months = rows.map((r) => String(r.month));
  const years = [...new Set([utcYear(now), ...months.map((m) => Number(m.slice(0, 4)))])];
  return { months, years: years.sort((a, b) => b - a) };
}

/**
 * Uses and failed turns per UTC period across all skills, the `top` most used
 * skills in the same window (8 by default), and the window totals. Counts a use like the
 * ranking does, so a turn that used two skills counts once for each. A number
 * asks for that many days ending today, as before.
 */
export async function skillActivity(
  store: SkillStore,
  index: SkillIndex,
  now: number,
  request: ActivityQuery | number,
  top = ACTIVITY_DEFAULT_TOP
): Promise<SkillActivity> {
  const query: ActivityQuery =
    typeof request === "number" ? { bucket: "day", days: request } : request;
  // A failed relink leaves moved locks at their old paths; pruning would delete them.
  const relinked = await relinkMovedSkills(store, index);
  const db = await store.existingDb();
  const json = entriesJson(index);
  const available = await availablePeriods(db, json, now);
  const oldest = available.months.at(-1);
  const window = activityWindow(query, now, oldest ? Number(oldest.slice(0, 4)) : null);
  const prev = previousWindow(query, window);
  const keyRows = db ? await bucketUseRows(db, query.bucket, json, window.start, window.end) : [];
  const skillRows = db ? await skillUseRows(db, json, window.start, window.end) : [];
  const [hostRows, projectRows, methodRows, prevRows, lastUsedRows] = db
    ? await Promise.all([
        hostUseRows(db, json, window.start, window.end),
        projectUseRows(db, json, window.start, window.end),
        methodUseRows(db, json, window.start, window.end),
        prev ? skillUseRows(db, json, prev.start, prev.end) : Promise.resolve([]),
        lastUsedByPathRows(db, json),
      ])
    : [[], [], [], [], []];
  const lastUsedByPath = new Map<string, number>();
  for (const r of lastUsedRows) {
    if (r.path != null && r.last_used_at != null) {
      lastUsedByPath.set(String(r.path), Number(r.last_used_at));
    }
  }
  const series = fillKeys(window.keys, keyRows);
  const skills = skillRows.map((r) => ({
    name: String(r.name),
    path: r.path == null ? null : String(r.path),
    uses: Number(r.uses),
    failed: Number(r.failed),
  }));
  const usedPaths = new Set(skills.map((s) => s.path).filter((p): p is string => p !== null));
  const locked = await lockedPaths(store, relinked);
  const unused: UnusedSkill[] = index.entries
    .filter((entry) => !usedPaths.has(entry.path))
    .map((entry) => ({
      name: entry.name,
      path: entry.path,
      lastUsedAt: lastUsedByPath.get(entry.path) ?? null,
      locked: locked.has(entry.path),
      description: publicDescription(entry.description),
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
  const previous: PreviousTotals | null = prev
    ? {
        uses: prevRows.reduce((n, r) => n + Number(r.uses), 0),
        failed: prevRows.reduce((n, r) => n + Number(r.failed), 0),
        activeSkills: prevRows.length,
        start: prev.start,
        end: prev.end,
      }
    : null;
  const hosts: HostUses[] = hostRows.map((r) => ({
    host: String(r.host),
    uses: Number(r.uses),
    failed: Number(r.failed),
  }));
  const allProjects: ProjectUses[] = projectRows.map((r) => ({
    project: r.project == null ? null : String(r.project),
    uses: Number(r.uses),
    failed: Number(r.failed),
  }));
  const methods: MethodUses[] = methodRows.map((r) => ({
    method: String(r.method) as SkillUseMethod,
    uses: Number(r.uses),
    failed: Number(r.failed),
  }));
  return {
    bucket: query.bucket,
    series,
    days: query.bucket === "day" ? asDays(series) : [],
    topSkills: skills.slice(0, top),
    topTotal: skills.length,
    hosts,
    projects: allProjects.slice(0, ACTIVITY_MAX_PROJECTS),
    projectTotal: allProjects.length,
    methods,
    previous,
    unused,
    totals: {
      uses: series.reduce((n, d) => n + d.uses, 0),
      failed: series.reduce((n, d) => n + d.failed, 0),
      activeSkills: skills.length,
    },
    available,
  };
}
