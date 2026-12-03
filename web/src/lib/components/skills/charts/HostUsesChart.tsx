import { Bar, BarChart, LabelList, XAxis, YAxis } from "recharts";
import { HOST_INFO, isMemoryHost } from "$shared/hosts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "$lib/components/ui/chart";
import { useSettingsText } from "$lib/i18n/settings";
import { withSuccess } from "$lib/skill-activity";
import type { HostUse } from "$lib/skills-api";
import { fill } from "$lib/skills-model";
import { ChartCard } from "./ChartCard";
import { SEGMENT_GAP, UsesLegend, useUseConfig } from "./UseMarks";

function hostDisplayName(host: string): string {
  return isMemoryHost(host) ? HOST_INFO[host].label : host;
}

/** Skill uses per host in the chosen range, split into successful and failed turns. */
export function HostUsesChart({
  hosts,
  className,
}: {
  hosts: readonly HostUse[];
  className?: string;
}) {
  const s = useSettingsText();
  const config = useUseConfig();
  const data = hosts
    .filter((row) => row.uses > 0)
    .map((row) => ({ ...withSuccess(row), label: hostDisplayName(row.host) }));
  const top = data[0];

  return (
    <ChartCard
      className={className}
      title={s("Uses by host")}
      summary={
        top
          ? fill(s("{name} leads with {uses} uses."), { name: top.label, uses: top.uses })
          : undefined
      }
      emptyText={data.length === 0 ? s("No host uses in this range.") : ""}
      table={{
        columns: [s("Host"), s("Uses"), s("Failed")],
        rows: data.map((row) => [row.label, row.uses, row.failed]),
      }}
    >
      <ChartContainer config={config} className="aspect-auto h-44 w-full">
        <BarChart
          data={data}
          layout="vertical"
          accessibilityLayer={false}
          margin={{ top: 0, right: 32, left: 0, bottom: 0 }}
        >
          <XAxis type="number" hide allowDecimals={false} />
          <YAxis type="category" dataKey="label" width={104} tickLine={false} axisLine={false} />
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
      <UsesLegend />
    </ChartCard>
  );
}
