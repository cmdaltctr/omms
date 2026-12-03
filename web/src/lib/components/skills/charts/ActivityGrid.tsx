import { useSettingsText } from "$lib/i18n/settings";
import { USES_TITLE, rangeText, type ActivityRange } from "$lib/skill-activity";
import type { ProposalSummary, SkillActivity, TopSkill } from "$lib/skills-api";
import { cn } from "$lib/utils";
import { FailedSkillsChart } from "./FailedSkillsChart";
import { HostUsesChart } from "./HostUsesChart";
import { MethodUsesChart } from "./MethodUsesChart";
import { PipelineChart } from "./PipelineChart";
import { ProjectUsesChart } from "./ProjectUsesChart";
import { TopSkillsChart } from "./TopSkillsChart";
import { UsesChart } from "./UsesChart";

/**
 * The Skills page chart grid in the reading order of design.md decision 1:
 * Uses per period (full row), Most used | Most failed, Uses by host | How
 * skills were invoked, Uses by project | Proposal pipeline.
 */
export function ActivityGrid({
  activity,
  shownRange,
  period,
  empty,
  dim,
  proposals,
  onOpen,
}: {
  activity: SkillActivity | null;
  shownRange: ActivityRange;
  period: string;
  empty: boolean;
  dim: string;
  proposals: readonly ProposalSummary[];
  onOpen: (skill: TopSkill) => void;
}) {
  const s = useSettingsText();
  const rangeKey = rangeText(shownRange);
  return (
    <div id="skills-activity-charts" className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
      {activity && !empty ? (
        <>
          <UsesChart
            className={cn("lg:col-span-2", dim)}
            rows={activity.series}
            bucket={activity.bucket}
            period={period}
            title={s(USES_TITLE[activity.bucket])}
          />
          <TopSkillsChart
            key={`top-${rangeKey}`}
            className={dim}
            skills={activity.topSkills}
            total={activity.topTotal}
            onOpen={onOpen}
          />
          <FailedSkillsChart
            key={`failed-${rangeKey}`}
            className={dim}
            skills={activity.topSkills}
            total={activity.topTotal}
            onOpen={onOpen}
          />
          <HostUsesChart className={dim} hosts={activity.hosts} />
          <MethodUsesChart className={dim} methods={activity.methods} />
          <ProjectUsesChart
            className={dim}
            projects={activity.projects}
            total={activity.projectTotal}
          />
        </>
      ) : null}
      <PipelineChart proposals={proposals} />
    </div>
  );
}
