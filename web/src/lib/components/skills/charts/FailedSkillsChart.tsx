import { Bar, BarChart, LabelList, XAxis, YAxis } from "recharts";
import { Button } from "$lib/components/ui/button";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "$lib/components/ui/chart";
import { Tooltip } from "$lib/components/ui/tooltip";
import { useSettingsText } from "$lib/i18n/settings";
import { failedShareRows, TOP_LOADED } from "$lib/skill-activity";
import type { TopSkill } from "$lib/skills-api";
import { fill } from "$lib/skills-model";
import { fillBdi } from "../Callout";
import { ChartCard } from "./ChartCard";

const ROW = 26;

/**
 * Skills with at least 3 uses and at least 1 failed turn, ranked by failed
 * share (0 to 100%). Clicking a name or bar opens the skill.
 */
export function FailedSkillsChart({
  skills,
  total,
  onOpen,
  className,
}: {
  skills: readonly TopSkill[];
  total: number;
  onOpen: (skill: TopSkill) => void;
  className?: string;
}) {
  const s = useSettingsText();
  const rows = failedShareRows(skills, { minUses: 3, limit: 8 });
  const data = rows.map((row) => ({
    ...row,
    label: fill(s("{share}% · {failed} of {uses}"), {
      share: row.share,
      failed: row.failed,
      uses: row.uses,
    }),
  }));
  const top = data[0];
  const config: ChartConfig = {
    share: { label: s("Failed share"), color: "var(--destructive)" },
  };
  const open = (row: unknown) => {
    const skill = (row as { payload?: TopSkill } | undefined)?.payload;
    if (skill) onOpen(skill);
  };

  return (
    <ChartCard
      className={className}
      interactive
      title={s("Most failed skills")}
      summary={
        top
          ? fillBdi(
              fill(s("{name} has the highest failure share at {share}% ({failed} of {uses})."), {
                name: "{name}",
                share: top.share,
                failed: top.failed,
                uses: top.uses,
              }),
              "{name}",
              top.name
            )
          : undefined
      }
      emptyText={data.length === 0 ? s("No skill with 3 or more uses had a failed turn.") : ""}
      table={{
        columns: [s("Skill"), s("Failed share"), s("Failed"), s("Uses")],
        rows: data.map((row) => [row.name, `${row.share}%`, row.failed, row.uses]),
      }}
    >
      <div dir="ltr" className="flex gap-2">
        <ol className="w-[6.5rem] shrink-0" aria-label={s("Most failed skills")}>
          {data.map((skill) => (
            <li
              key={`${skill.name}\n${skill.path ?? ""}`}
              className="flex h-[26px] items-center justify-end"
            >
              <Tooltip content={skill.name} className="min-w-0 max-w-full">
                <Button
                  type="button"
                  variant="link"
                  className="block h-auto max-w-full truncate rounded-sm p-0 text-end text-xs font-normal text-foreground"
                  onClick={() => onOpen(skill)}
                >
                  <bdi>{skill.name}</bdi>
                </Button>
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
              margin={{ top: 0, right: 84, left: 0, bottom: 0 }}
            >
              <XAxis type="number" domain={[0, 100]} hide />
              <YAxis type="category" dataKey="name" hide />
              <ChartTooltip
                cursor={{ fill: "var(--interactive-hover)" }}
                content={<ChartTooltipContent />}
              />
              <Bar
                dataKey="share"
                fill="var(--color-share)"
                radius={[0, 2, 2, 0]}
                cursor="pointer"
                isAnimationActive={false}
                onClick={open}
              >
                <LabelList
                  dataKey="label"
                  position="right"
                  className="fill-foreground text-[11px]"
                />
              </Bar>
            </BarChart>
          </ChartContainer>
        </div>
      </div>
      {total > skills.length ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {fill(s("Ranks the {loaded} most used skills."), {
            loaded: Math.max(skills.length, TOP_LOADED),
          })}
        </p>
      ) : null}
    </ChartCard>
  );
}
