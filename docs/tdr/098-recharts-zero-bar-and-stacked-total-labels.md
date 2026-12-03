# TDR-098: Recharts zero-value bars drop LabelList on stacked and pipeline charts

- **Status:** Accepted
- **Date:** 2026-12-03
- **Related:** `skills-page-charts-and-tabs`

## Symptom

During browser verification of the Skills page charts in Recharts:

1. On **Proposal pipeline** (`PipelineChart.tsx`), states with `count: 0` (such as `stale` and `undone`) rendered no bar shape and dropped their `<LabelList>` text unless `minPointSize` was set.
2. On the three stacked horizontal breakdown charts (**Uses by host**, **How skills were invoked**, and **Uses by project**), attaching `<LabelList dataKey="uses" position="right" />` to the trailing `<Bar dataKey="failed" stackId="uses" />` dropped the total label for every row where `failed === 0`. For example, `Claude Code` (4 uses, 0 failed), `Antigravity` (2 uses, 0 failed), `Slash command` (3 uses, 0 failed), `No project` (2 uses, 0 failed) and `docs-site` (1 use, 0 failed) rendered bars with no number at the end.
3. Default Recharts bar animations stalled in background browser tabs and withheld `<LabelList>` until the animation completed, causing stitched screenshots and fast range switches to show stub bars with missing labels.
4. Under Arabic (`dir="rtl"`), Recharts SVG `<text>` inherited `direction: rtl`, which flipped `text-anchor="end"` on Y-axis ticks and `text-anchor="start"` on `<LabelList position="right">` onto the bars themselves.

## Root cause

Recharts couples `<LabelList>` rendering to the existence and settled animation frame of its parent `<Bar>` rectangle, and computes all SVG label coordinates assuming LTR text-anchor geometry:

- When a bar's value is `0` and `minPointSize` is unset, Recharts skips drawing the rectangle and also skips its `<LabelList>` entry for that row.
- On a stacked bar (`succeeded` + `failed`), attaching `<LabelList>` to `failed` fails whenever `failed === 0`, and attaching it to `succeeded` fails whenever `succeeded === 0`. Setting `minPointSize` on `failed` is not acceptable because it paints a visible red hairline on rows with zero failures.
- With default animations enabled (`isAnimationActive={true}`), `<LabelList>` mounts only after the animation timer completes.
- Recharts places vertical-layout Y-axis ticks at `x = width - padding` with `text-anchor="end"` and bar labels at `x = barRight + offset` with `text-anchor="start"`. Inherited `direction: rtl` reverses SVG `start`/`end` anchoring so both collide with the bars.

## Fix

1. On `PipelineChart.tsx`, keep `minPointSize={2}` on `<Bar dataKey="count">` so zero-count states render a 2 px hairline and display `"0"` next to the track.
2. On `HostUsesChart.tsx`, `MethodUsesChart.tsx`, and `ProjectUsesChart.tsx`, attach `<LabelList dataKey="uses" position="right" />` to a third zero-value transparent stacked `<Bar>` (`dataKey={() => 0}`, `stackId="uses"`, `minPointSize={1}`, `fill="transparent"`, `stroke="none"`, `tooltipType="none"`). Because it sits at the end of the stack and always has a 1 px invisible shape, every row receives its total label whether `failed` or `succeeded` is zero, while contributing zero to the axis scale and nothing to tooltips.
3. Set `isAnimationActive={false}` on the `<Bar>` components of the Skills page charts so bars and `<LabelList>` numbers appear immediately without animation stalls or partial-frame tearing.
4. Set `dir="ltr"` on `ChartContainer` (`web/src/lib/components/ui/chart.tsx`) and on the horizontal row+chart flex wrappers of `TopSkillsChart.tsx`, `FailedSkillsChart.tsx` and `ProjectUsesChart.tsx`, keeping titles, summaries, legends and tooltips in the page's active RTL direction while preserving Recharts SVG anchor geometry.
5. Use `data.length * ROW` (matching `TopSkillsChart.tsx`) rather than `Math.max(data.length * ROW, 60)` on `FailedSkillsChart.tsx` and `ProjectUsesChart.tsx` so custom HTML row labels stay vertically centred against 1- or 2-row charts.

## Verification

1. Built the web bundle (`bun run web:build`) and inspected every chart SVG in the live Orca browser against synthetic data containing zero-count pipeline states and zero-failure rows.
2. Confirmed every row of **Proposal pipeline** renders its count (`["4", "1", "1", "0", "0"]`), and every row of **Uses by host**, **How skills were invoked** and **Uses by project** renders its total label.
