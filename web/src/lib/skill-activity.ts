import { formatDateOnlyWith, formatDayWith, type DateFormatChoice } from "./date-format";
import type {
  ActivityBucket,
  ActivityRequest,
  DailyUse,
  HistoryEntry,
  HistoryKind,
  HostUse,
  MethodUse,
  PeriodUse,
  PreviousTotals,
  ProjectUse,
  Proposal,
  ProposalState,
  SkillActivity,
  SkillHistoryPage,
  SkillUseMethod,
  TopSkill,
  UnusedSkill,
} from "./skills-api";
import { fill } from "./skills-model";

/*
 * Pure helpers for the Skills charts and the History timeline. A missing or
 * malformed field from an older server reads as empty, never as a crash.
 */

const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

export function normaliseDays(value: unknown): DailyUse[] {
  return list(value)
    .map(record)
    .filter((day) => typeof day.day === "string")
    .map((day) => ({ day: day.day as string, uses: count(day.uses), failed: count(day.failed) }));
}

export const dayRows = (days: readonly DailyUse[]): PeriodUse[] =>
  days.map(({ day, uses, failed }) => ({ key: day, uses, failed }));

const BUCKETS: readonly ActivityBucket[] = ["day", "month", "year"];
const METHODS: readonly SkillUseMethod[] = ["read", "command", "tool"];
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

function normalisePrevious(value: unknown): PreviousTotals | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  if (typeof data.start !== "number" || typeof data.end !== "number") return null;
  return {
    uses: count(data.uses),
    failed: count(data.failed),
    activeSkills: count(data.activeSkills),
    start: data.start,
    end: data.end,
  };
}

function normaliseAvailable(value: unknown): SkillActivity["available"] {
  const data = record(value);
  return {
    months: list(data.months).filter(
      (m): m is string => typeof m === "string" && MONTH_KEY.test(m)
    ),
    years: list(data.years).filter((y): y is number => Number.isInteger(y)),
  };
}

/** An older server sends only `days`; its series is the day list. */
export function normaliseActivity(value: unknown): SkillActivity {
  const data = record(value);
  const totals = record(data.totals);
  const days = normaliseDays(data.days);
  const series: PeriodUse[] = Array.isArray(data.series)
    ? data.series
        .map(record)
        .filter((row) => typeof row.key === "string")
        .map((row) => ({
          key: row.key as string,
          uses: count(row.uses),
          failed: count(row.failed),
        }))
    : dayRows(days);
  const topSkills: TopSkill[] = list(data.topSkills)
    .map(record)
    .filter((skill) => typeof skill.name === "string")
    .map((skill) => ({
      name: skill.name as string,
      path: typeof skill.path === "string" ? skill.path : null,
      uses: count(skill.uses),
      failed: count(skill.failed),
    }));
  const hosts: HostUse[] = list(data.hosts)
    .map(record)
    .filter((row) => typeof row.host === "string")
    .map((row) => ({ host: row.host as string, uses: count(row.uses), failed: count(row.failed) }));
  const projects: ProjectUse[] = list(data.projects)
    .map(record)
    .filter((row) => row.project === null || typeof row.project === "string")
    .map((row) => ({
      project: row.project === null ? null : (row.project as string),
      uses: count(row.uses),
      failed: count(row.failed),
    }));
  const methods: MethodUse[] = list(data.methods)
    .map(record)
    .filter((row) => METHODS.includes(row.method as SkillUseMethod))
    .map((row) => ({
      method: row.method as SkillUseMethod,
      uses: count(row.uses),
      failed: count(row.failed),
    }));
  const unused: UnusedSkill[] = list(data.unused)
    .map(record)
    .filter((row) => typeof row.name === "string" && typeof row.path === "string")
    .map((row) => ({
      name: row.name as string,
      path: row.path as string,
      lastUsedAt: typeof row.lastUsedAt === "number" ? row.lastUsedAt : null,
      locked: row.locked === true,
      description: typeof row.description === "string" ? row.description : "",
    }));
  return {
    bucket: BUCKETS.includes(data.bucket as ActivityBucket)
      ? (data.bucket as ActivityBucket)
      : "day",
    series,
    days,
    topSkills,
    topTotal: Math.max(count(data.topTotal), topSkills.length),
    hosts,
    projects,
    projectTotal: Math.max(count(data.projectTotal), projects.length),
    methods,
    previous: normalisePrevious(data.previous),
    unused,
    totals: {
      uses: count(totals.uses),
      failed: count(totals.failed),
      activeSkills: count(totals.activeSkills),
    },
    available: normaliseAvailable(data.available),
  };
}

const KINDS: readonly HistoryKind[] = ["created", "applied", "rejected", "undone", "stale"];

export function normaliseHistory(value: unknown): SkillHistoryPage {
  const data = record(value);
  const entries: HistoryEntry[] = list(data.entries)
    .map(record)
    .filter((entry) => KINDS.includes(entry.kind as HistoryKind) && typeof entry.id === "string")
    .map((entry) => ({
      id: entry.id as string,
      proposalId: typeof entry.proposalId === "string" ? entry.proposalId : "",
      kind: entry.kind as HistoryKind,
      at: count(entry.at),
      summary: typeof entry.summary === "string" ? entry.summary : "",
      appliedBy: typeof entry.appliedBy === "string" ? entry.appliedBy : null,
      versionId: typeof entry.versionId === "string" ? entry.versionId : null,
      canUndo: entry.canUndo === true,
      laterAppliedCount: count(entry.laterAppliedCount),
      added: count(entry.added),
      removed: count(entry.removed),
    }));
  return { total: Math.max(count(data.total), entries.length), entries };
}

/** True when no period has a use, so the charts show their empty state. */
export const noUses = (rows: readonly { uses: number }[]): boolean =>
  rows.every((row) => row.uses === 0);

/** Successful uses are the uses without a failed turn. Stacked bars show both parts. */
export const withSuccess = <T extends { uses: number; failed: number }>(row: T) => ({
  ...row,
  succeeded: Math.max(0, row.uses - row.failed),
  failed: Math.min(row.failed, row.uses),
});

export const PIPELINE_STATES: readonly ProposalState[] = [
  "pending",
  "applied",
  "rejected",
  "stale",
  "undone",
];

/** Proposals per state, in pipeline order, from the proposals the page already holds. */
export function pipelineCounts(proposals: readonly Pick<Proposal, "state">[]) {
  return PIPELINE_STATES.map((state) => ({
    state,
    count: proposals.filter((proposal) => proposal.state === state).length,
  }));
}

/** A `YYYY-MM-DD` day at local noon, so formatting shows the same day in every time zone. */
export const dayTime = (day: string): number => Date.parse(`${day}T12:00:00`);

/*
 * The Activity range: Days (the last 30 days, or one month), Months (one
 * year) or Years (every year with a use). One choice drives the whole section.
 */
export type ActivityRange =
  { bucket: "day"; month: string | null } | { bucket: "month"; year: number } | { bucket: "year" };

export const DEFAULT_RANGE: ActivityRange = { bucket: "day", month: null };
/** Per-browser key of the remembered range. */
export const RANGE_KEY = "omms-skills-activity-range";
export const LAST_DAYS_VALUE = "last-30";
const LAST_DAYS = 30;
/** Most used skills: rows shown at first and added by each Show more. */
export const TOP_STEP = 8;
/** The section asks for this many top skills once per range and pages them here. */
export const TOP_LOADED = 100;

/** Rows after Show more: 8 more, up to every loaded skill. */
export const moreTop = (shown: number, loaded: number): number =>
  Math.min(loaded, shown + TOP_STEP);

/** English messages; the components translate them. */
export const USES_TITLE: Record<ActivityBucket, string> = {
  day: "Uses per day",
  month: "Uses per month",
  year: "Uses per year",
};
export const PERIOD_COLUMN: Record<ActivityBucket, string> = {
  day: "Day",
  month: "Month",
  year: "Year",
};

export function rangeRequest(range: ActivityRange): ActivityRequest {
  if (range.bucket === "year") return { bucket: "year" };
  if (range.bucket === "month") return { bucket: "month", year: range.year };
  return range.month ? { bucket: "day", month: range.month } : { bucket: "day", days: LAST_DAYS };
}

/** The saved text of a range: `day`, `day:YYYY-MM`, `month:YYYY` or `year`. */
export function rangeText(range: ActivityRange): string {
  if (range.bucket === "year") return "year";
  if (range.bucket === "month") return `month:${range.year}`;
  return range.month ? `day:${range.month}` : "day";
}

export function readRange(raw: string | null): ActivityRange {
  if (raw === "year") return { bucket: "year" };
  const month = /^day:(\d{4}-\d{2})$/.exec(raw ?? "")?.[1];
  if (month && MONTH_KEY.test(month)) return { bucket: "day", month };
  const year = /^month:(\d{4})$/.exec(raw ?? "")?.[1];
  if (year) return { bucket: "month", year: Number(year) };
  return DEFAULT_RANGE;
}

/** The same range while its month or year still has data, else the last 30 days. */
export function checkRange(
  range: ActivityRange,
  available: SkillActivity["available"]
): ActivityRange {
  if (range.bucket === "day" && range.month && !available.months.includes(range.month)) {
    return DEFAULT_RANGE;
  }
  if (range.bucket === "month" && !available.years.includes(range.year)) return DEFAULT_RANGE;
  return range;
}

/** Where a new choice of Days, Months or Years starts. */
export function rangeForBucket(bucket: ActivityBucket, currentYear: number): ActivityRange {
  if (bucket === "year") return { bucket };
  return bucket === "month" ? { bucket, year: currentYear } : DEFAULT_RANGE;
}

export const pickerValue = (range: ActivityRange): string =>
  range.bucket === "month"
    ? String(range.year)
    : range.bucket === "day"
      ? (range.month ?? LAST_DAYS_VALUE)
      : "";

export function rangeFromPicker(range: ActivityRange, value: string): ActivityRange {
  if (range.bucket === "month") return { bucket: "month", year: Number(value) };
  return value === LAST_DAYS_VALUE ? DEFAULT_RANGE : { bucket: "day", month: value };
}

/** How the page formats dates: its locale and the user's date style. */
export type LabelContext = { locale: string; choice: DateFormatChoice };

/**
 * A period key as text. Days follow the user's date style, as elsewhere.
 * Months use the Gregorian calendar in UTC, so `ar-SA` does not switch to
 * Hijri months. `full` adds the year for tooltips and tables.
 */
export function periodLabel(
  bucket: ActivityBucket,
  key: string,
  full: boolean,
  ctx: LabelContext
): string {
  if (bucket === "year") return key;
  if (bucket === "day") {
    const date = new Date(dayTime(key));
    return full
      ? formatDateOnlyWith(date, ctx.choice, ctx.locale)
      : formatDayWith(date, ctx.choice, ctx.locale);
  }
  const [year, month] = key.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat(ctx.locale, {
    month: full ? "long" : "short",
    ...(full ? { year: "numeric" } : {}),
    timeZone: "UTC",
    calendar: "gregory",
  }).format(Date.UTC(year, month - 1, 1));
}

/** The window of the shown numbers, for the summary line and the count strip. */
export function periodName(
  range: ActivityRange,
  series: readonly PeriodUse[],
  ctx: LabelContext,
  s: (message: string) => string
): string {
  if (range.bucket === "month") return String(range.year);
  if (range.bucket === "day") {
    return range.month ? periodLabel("month", range.month, true, ctx) : s("Last 30 days");
  }
  const from = series[0]?.key ?? "";
  const to = series.at(-1)?.key ?? "";
  return from === to ? to : fill(s("{from} to {to}"), { from, to });
}

/** The picker under Days or Months, newest first. The chosen value is always listed. */
export function pickerOptions(
  range: ActivityRange,
  available: SkillActivity["available"],
  currentYear: number,
  ctx: LabelContext,
  lastDaysLabel: string
): { value: string; label: string }[] {
  if (range.bucket === "year") return [];
  if (range.bucket === "month") {
    const years = [...new Set([currentYear, range.year, ...available.years])];
    return years
      .sort((a, b) => b - a)
      .map((year) => ({ value: String(year), label: String(year) }));
  }
  const months = [...new Set([...(range.month ? [range.month] : []), ...available.months])];
  return [
    { value: LAST_DAYS_VALUE, label: lastDaysLabel },
    ...months
      .sort((a, b) => b.localeCompare(a))
      .map((month) => ({ value: month, label: periodLabel("month", month, true, ctx) })),
  ];
}

export type FailedShareRow = TopSkill & { share: number };

/** Ranks skills with at least `minUses` and at least one failure by failed share, highest first. */
export function failedShareRows(
  topSkills: readonly TopSkill[],
  options: { minUses?: number; limit?: number } = {}
): FailedShareRow[] {
  const minUses = options.minUses ?? 3;
  const limit = options.limit ?? 8;
  return topSkills
    .filter((skill) => skill.uses >= minUses && skill.failed > 0)
    .map((skill) => ({
      ...skill,
      share: Math.min(100, Math.round((skill.failed / skill.uses) * 100)),
    }))
    .sort(
      (a, b) =>
        b.failed / b.uses - a.failed / a.uses ||
        b.failed - a.failed ||
        b.uses - a.uses ||
        a.name.localeCompare(b.name)
    )
    .slice(0, limit);
}

export type PeriodChange = {
  kind: "up" | "down" | "same" | "new" | "none";
  percent: number;
  capped: boolean;
};

/** Percentage change against the previous period, capped at 999%. */
export function periodChange(current: number, previous: number | null | undefined): PeriodChange {
  if (previous === null || previous === undefined)
    return { kind: "none", percent: 0, capped: false };
  if (previous === 0) {
    return current > 0
      ? { kind: "new", percent: 0, capped: false }
      : { kind: "none", percent: 0, capped: false };
  }
  if (current === previous) return { kind: "same", percent: 0, capped: false };
  const raw = Math.round((Math.abs(current - previous) / previous) * 100);
  if (raw === 0) return { kind: "same", percent: 0, capped: false };
  if (current > previous) {
    return raw > 999
      ? { kind: "up", percent: 999, capped: true }
      : { kind: "up", percent: raw, capped: false };
  }
  return { kind: "down", percent: raw, capped: false };
}

/** Median decision duration (ms) across person/agent applied and rejected proposals. */
export function decisionTimes(
  proposals: readonly Pick<Proposal, "state" | "appliedBy" | "createdAt" | "updatedAt">[]
): { median: number | null; count: number } {
  const durations = proposals
    .filter(
      (p) =>
        (p.state === "applied" && (p.appliedBy === "person" || p.appliedBy === "agent")) ||
        p.state === "rejected"
    )
    .map((p) => Math.max(0, p.updatedAt - p.createdAt))
    .sort((a, b) => a - b);
  const n = durations.length;
  if (n === 0) return { median: null, count: 0 };
  const mid = Math.floor(n / 2);
  const median =
    n % 2 === 1 ? durations[mid]! : Math.round((durations[mid - 1]! + durations[mid]!) / 2);
  return { median, count: n };
}

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/** Formats a duration in minutes under 1 hour, hours under 1 day, then days and hours. */
export function formatDuration(ms: number, s: (message: string) => string): string {
  const safe = Math.max(0, ms);
  if (safe < MINUTE_MS) return s("< 1 minute");
  if (safe < HOUR_MS) {
    const mins = Math.round(safe / MINUTE_MS);
    if (mins < 60) {
      return mins === 1 ? s("1 minute") : fill(s("{count} minutes"), { count: String(mins) });
    }
  }
  const totalHours = Math.round(safe / HOUR_MS);
  if (totalHours < 24) {
    return totalHours === 1 ? s("1 hour") : fill(s("{count} hours"), { count: String(totalHours) });
  }
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const dayPart = days === 1 ? s("1 day") : fill(s("{count} days"), { count: String(days) });
  if (hours === 0) return dayPart;
  const hourPart = hours === 1 ? s("1 hour") : fill(s("{count} hours"), { count: String(hours) });
  return fill(s("{days} {hours}"), { days: dayPart, hours: hourPart });
}
