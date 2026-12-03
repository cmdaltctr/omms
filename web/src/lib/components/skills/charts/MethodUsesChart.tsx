import { Bar, BarChart, LabelList, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "$lib/components/ui/chart";
import { useSettingsText } from "$lib/i18n/settings";
import { withSuccess } from "$lib/skill-activity";
import type { MethodUse, SkillUseMethod } from "$lib/skills-api";
import { fill } from "$lib/skills-model";
import { ChartCard } from "./ChartCard";
import { SEGMENT_GAP, UsesLegend, useUseConfig } from "./UseMarks";

const METHOD_LABEL: Record<SkillUseMethod, string> = {
  read: "File read",
  command: "Slash command",
  tool: "Skill tool",
};

/** How skills were invoked (File read, Slash command, Skill tool) in the chosen range. */
export function MethodUsesChart({
  methods,
  className,
}: {
  methods: readonly MethodUse[];
  className?: string;
}) {
  const s = useSettingsText();
  const config = useUseConfig();
  const data = methods
    .filter((row) => row.uses > 0)
    .map((row) => ({ ...withSuccess(row), label: s(METHOD_LABEL[row.method]) }));
  const top = data[0];

  return (
    <ChartCard
      className={className}
      title={s("How skills were invoked")}
      summary={
        top
          ? fill(s("{name} leads with {uses} uses."), { name: top.label, uses: top.uses })
          : undefined
      }
      emptyText={data.length === 0 ? s("No invocations in this range.") : ""}
      table={{
        columns: [s("Method"), s("Uses"), s("Failed")],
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
          <YAxis type="category" dataKey="label" width={112} tickLine={false} axisLine={false} />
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
