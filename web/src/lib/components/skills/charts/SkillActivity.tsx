import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Loader } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import { dateContext } from "$lib/format";
import { useSettingsText } from "$lib/i18n/settings";
import { readPreference, writePreference } from "$lib/preferences";
import { ROUTES } from "$lib/routes";
import {
  noUses,
  periodChange,
  periodLabel,
  periodName,
  type ActivityRange,
  type LabelContext,
  type PeriodChange,
} from "$lib/skill-activity";
import type { ProposalSummary, SkillActivity, TopSkill } from "$lib/skills-api";
import { countText, fill } from "$lib/skills-model";
import { cn } from "$lib/utils";
import { ActivityGrid } from "./ActivityGrid";
import { ActivityRangeControl } from "./ActivityRangeControl";
import { useSkillActivity } from "./use-skill-activity";

export const CHARTS_OPEN_KEY = "omms-skills-charts-open";
const NO_DATA = { months: [], years: [] };
const CHARTS_APPEAR = "The use charts appear after OMMS records agent turns that use a skill.";

type ViewProps = {
  /** null while the first range loads. */
  activity: SkillActivity | null;
  /** The chosen range. */
  range: ActivityRange;
  /** The range `activity` covers. It lags `range` while a new range loads. */
  shownRange?: ActivityRange;
  loading: boolean;
  error: string;
  proposals: readonly ProposalSummary[];
  /** Whether recording is currently on; off shows a link to Recording in the empty state. */
  recording?: boolean;
  /** Optional controlled open state for tests; uncontrolled uses localStorage. */
  chartsOpen?: boolean;
  onChartsOpen?: (open: boolean) => void;
  onOpen: (skill: TopSkill) => void;
  onRange: (range: ActivityRange) => void;
  onOpenUnused?: () => void;
  onOpenRecording?: () => void;
};

/** The empty-state sentence for the shown window. */
function emptyText(range: ActivityRange, period: string, s: (message: string) => string) {
  if (range.bucket === "year") return `${s("No skill uses are recorded yet.")} ${s(CHARTS_APPEAR)}`;
  if (range.bucket === "day" && !range.month) {
    return s(
      "No skill uses are recorded in the last 30 days. The use charts appear after OMMS records agent turns that use a skill."
    );
  }
  return `${fill(s("No skill uses are recorded in {period}."), { period })} ${s(CHARTS_APPEAR)}`;
}

function comparisonLine(
  range: ActivityRange,
  previous: SkillActivity["previous"],
  ctx: LabelContext,
  s: (message: string) => string
): string | null {
  if (!previous || range.bucket === "year") return null;
  if (range.bucket === "month") return s("Compared with the 12 months before.");
  if (range.month) {
    const prevKey = new Date(previous.start).toISOString().slice(0, 7);
    return fill(s("Compared with {period}."), {
      period: periodLabel("month", prevKey, true, ctx),
    });
  }
  return s("Compared with the previous 30 days.");
}

function ChangeText({ change }: { change: PeriodChange }) {
  const s = useSettingsText();
  if (change.kind === "none") return null;
  if (change.kind === "new") {
    return <span className="text-xs text-muted-foreground">{s("new")}</span>;
  }
  if (change.kind === "same") {
    return <span className="text-xs text-muted-foreground">{s("no change")}</span>;
  }
  if (change.kind === "up") {
    const label = change.capped
      ? s("up more than 999%")
      : fill(s("up {percent}%"), { percent: change.percent });
    return (
      <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground">
        <ArrowUp className="size-3" aria-hidden="true" />
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground">
      <ArrowDown className="size-3" aria-hidden="true" />
      {fill(s("down {percent}%"), { percent: change.percent })}
    </span>
  );
}

/**
 * The Activity band: range control, Hide/Show charts button, count strip with
 * previous-period deltas, Unused skills link, and the seven charts.
 */
export function SkillActivityView({
  activity,
  range,
  shownRange = range,
  loading,
  error,
  proposals,
  recording,
  chartsOpen: controlledOpen,
  onChartsOpen,
  onOpen,
  onRange,
  onOpenUnused,
  onOpenRecording,
}: ViewProps) {
  const s = useSettingsText();
  const ctx = dateContext();
  const [savedOpen, setSavedOpen] = useState<boolean>(
    () => readPreference(CHARTS_OPEN_KEY, CHARTS_OPEN_KEY) !== "0"
  );
  const open = controlledOpen ?? savedOpen;
  const toggleCharts = () => {
    const next = !open;
    if (controlledOpen === undefined) {
      setSavedOpen(next);
      writePreference(CHARTS_OPEN_KEY, next ? "1" : "0");
    }
    onChartsOpen?.(next);
  };

  const empty = activity !== null && noUses(activity.series);
  const period = activity ? periodName(shownRange, activity.series, ctx, s) : "";
  const lastDays = shownRange.bucket === "day" && !shownRange.month;
  const busy = loading && activity !== null;
  // The pipeline does not depend on the range, so only the range's parts dim.
  const dim = cn("transition-opacity duration-150", busy && "opacity-60");
  const pendingCount = proposals.filter((p) => p.state === "pending").length;
  const compared = activity ? comparisonLine(shownRange, activity.previous, ctx, s) : null;
  const recordingHref = `${ROUTES.skills}#skills-section-recording`;

  return (
    <section
      id="skills-section-activity"
      className="scroll-mt-4 space-y-3"
      aria-labelledby="skills-activity-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="skills-activity-title" className="text-section-title font-semibold">
          {s("Activity")}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <ActivityRangeControl
            range={range}
            available={activity?.available ?? NO_DATA}
            currentYear={new Date().getUTCFullYear()}
            loading={busy}
            onChange={onRange}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={open}
            aria-controls="skills-activity-charts"
            onClick={toggleCharts}
          >
            {open ? (
              <>
                <ChevronUp aria-hidden="true" />
                {s("Hide charts")}
              </>
            ) : (
              <>
                <ChevronDown aria-hidden="true" />
                {s("Show charts")}
              </>
            )}
          </Button>
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive-label">
          {s("Activity could not load.")} {error}
        </p>
      ) : null}
      {activity === null && !error ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader className="size-4 animate-spin" aria-hidden="true" />
          {s("Loading…")}
        </p>
      ) : null}
      <div aria-busy={busy || undefined} className="space-y-3">
        {activity ? (
          <div className={cn("space-y-1", dim)}>
            <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1.5 text-sm">
              {(
                [
                  [
                    lastDays ? s("Uses in 30 days") : fill(s("Uses in {period}"), { period }),
                    activity.totals.uses,
                    periodChange(activity.totals.uses, activity.previous?.uses),
                  ],
                  [
                    s("Failed turns"),
                    activity.totals.failed,
                    periodChange(activity.totals.failed, activity.previous?.failed),
                  ],
                  [
                    s("Active skills"),
                    activity.totals.activeSkills,
                    periodChange(activity.totals.activeSkills, activity.previous?.activeSkills),
                  ],
                ] as const
              ).map(([term, value, delta]) => (
                <div key={term} className="flex flex-wrap items-baseline gap-1.5">
                  <dt className="text-muted-foreground">{term}</dt>
                  <dd className="font-semibold tabular-nums">{countText(value)}</dd>
                  <ChangeText change={delta} />
                </div>
              ))}
              <div className="flex items-baseline gap-1.5">
                <dt className="text-muted-foreground">
                  {onOpenUnused ? (
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-sm font-normal text-muted-foreground hover:text-foreground"
                      onClick={onOpenUnused}
                    >
                      {s("Unused skills")}
                    </Button>
                  ) : (
                    s("Unused skills")
                  )}
                </dt>
                <dd className="font-semibold tabular-nums">{countText(activity.unused.length)}</dd>
              </div>
              <div className="flex items-baseline gap-1.5">
                <dt className="text-muted-foreground">{s("Pending proposals")}</dt>
                <dd className="font-semibold tabular-nums">{countText(pendingCount)}</dd>
              </div>
            </dl>
            {compared ? <p className="text-xs text-muted-foreground">{compared}</p> : null}
          </div>
        ) : null}
        {open && activity && empty ? (
          <p className="text-sm text-muted-foreground">
            {emptyText(shownRange, period, s)}
            {recording === false ? (
              <>
                {" "}
                <a
                  className="underline"
                  href={recordingHref}
                  onClick={(event) => {
                    if (!onOpenRecording) return;
                    event.preventDefault();
                    onOpenRecording();
                  }}
                >
                  {s("Open Recording")}
                </a>
              </>
            ) : null}
          </p>
        ) : null}
        {open ? (
          <ActivityGrid
            activity={activity}
            shownRange={shownRange}
            period={period}
            empty={empty}
            dim={dim}
            proposals={proposals}
            onOpen={onOpen}
          />
        ) : null}
      </div>
    </section>
  );
}

/**
 * Owns the range through `useSkillActivity`. Preserved for callers that do not
 * lift activity state up to `SkillsView`.
 */
export function SkillActivitySection({
  proposals,
  recording,
  onOpen,
  onOpenUnused,
  onOpenRecording,
  reloadKey,
}: Pick<ViewProps, "proposals" | "recording" | "onOpen" | "onOpenUnused" | "onOpenRecording"> & {
  reloadKey: number;
}) {
  const state = useSkillActivity(reloadKey);
  return (
    <SkillActivityView
      {...state}
      proposals={proposals}
      recording={recording}
      onOpen={onOpen}
      onOpenUnused={onOpenUnused}
      onOpenRecording={onOpenRecording}
    />
  );
}
