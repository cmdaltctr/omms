import { Bar, BarChart, LabelList, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "$lib/components/ui/chart";
import { Tooltip } from "$lib/components/ui/tooltip";
import { useSettingsText } from "$lib/i18n/settings";
import { withSuccess } from "$lib/skill-activity";
import type { ProjectUse } from "$lib/skills-api";
import { fill } from "$lib/skills-model";
import { fillBdi } from "../Callout";
import { ChartCard } from "./ChartCard";
import { SEGMENT_GAP, UsesLegend, useUseConfig } from "./UseMarks";

const ROW = 26;

/** Uses by project (top 8) in the chosen range; `null` projects show as No project. */
export function ProjectUsesChart({
  projects,
  total,
  className,
}: {
  projects: readonly ProjectUse[];
  total: number;
  className?: string;
}) {
  const s = useSettingsText();
  const config = useUseConfig();
  const data = projects
    .filter((row) => row.uses > 0)
    .slice(0, 8)
    .map((row) => ({
      ...withSuccess(row),
      label: row.project ?? s("No project"),
    }));
  const top = data[0];

  return (
    <ChartCard
      className={className}
      interactive
      title={s("Uses by project")}
      summary={
        top
          ? fillBdi(
              fill(s("{name} leads with {uses} uses."), { name: "{name}", uses: top.uses }),
              "{name}",
              top.label
            )
          : undefined
      }
      emptyText={data.length === 0 ? s("No project uses in this range.") : ""}
      table={{
        columns: [s("Project"), s("Uses"), s("Failed")],
        rows: data.map((row) => [row.label, row.uses, row.failed]),
      }}
    >
      <div dir="ltr" className="flex gap-2">
        <ol className="w-[6.5rem] shrink-0" aria-label={s("Uses by project")}>
          {data.map((row, index) => (
            <li
              key={`${row.project ?? "__none__"}-${index}`}
              className="flex h-[26px] items-center justify-end"
            >
              <Tooltip content={row.label} className="min-w-0 max-w-full">
                <span
                  tabIndex={0}
                  className="block max-w-full truncate rounded-sm text-end text-xs focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <bdi>{row.label}</bdi>
                </span>
              </Tooltip>
            </li>
          ))}
        </ol>
        <div aria-hidden="true" className="min-w-0 flex-1">
          <ChartContainer
            config={config}
            className="aspect-auto w-full"
            style={{ height: `${data.length * ROW}px` }}
          >
            <BarChart
              data={data}
              layout="vertical"
              accessibilityLayer={false}
              margin={{ top: 0, right: 32, left: 0, bottom: 0 }}
            >
              <XAxis type="number" hide allowDecimals={false} />
              <YAxis type="category" dataKey="label" hide />
              <ChartTooltip
                cursor={{ fill: "var(--interactive-hover)" }}
                content={<ChartTooltipContent />}
              />
              <Bar
                dataKey="succeeded"
                stackId="uses"
                fill="var(--color-succeeded)"
                isAnimationActive={false}
                {...SEGMENT_GAP}
              />
              <Bar
                dataKey="failed"
                stackId="uses"
                fill="var(--color-failed)"
                radius={[0, 2, 2, 0]}
                isAnimationActive={false}
                {...SEGMENT_GAP}
              />
              <Bar
                dataKey={() => 0}
                stackId="uses"
                minPointSize={1}
                fill="transparent"
                stroke="none"
                tooltipType="none"
                isAnimationActive={false}
              >
                <LabelList dataKey="uses" position="right" className="fill-foreground" />
              </Bar>
            </BarChart>
          </ChartContainer>
        </div>
      </div>
      <div aria-hidden="true">
        <UsesLegend />
      </div>
      {total > data.length ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {fill(s("Top {shown} of {total} projects"), { shown: data.length, total })}
        </p>
      ) : null}
    </ChartCard>
  );
}
