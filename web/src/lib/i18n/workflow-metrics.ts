import { arabicCount } from "./arabic-count";

interface WorkflowMetrics {
  frequency: number;
  steps: number;
  confidence: number;
  readinessScore: number;
}

/** A counted message with its English one/other form, or the Arabic form for the count. */
function counted(
  count: number,
  one: string,
  other: string,
  language: string,
  t: (message: string) => string
): string {
  const arabic = language === "ar" ? arabicCount(other, count) : undefined;
  return arabic ?? t(count === 1 ? one : other).replace("{count}", count.toLocaleString("en-US"));
}

/** "{runs} · {steps} · {confidence}% confidence · readiness {score}" with plural-aware counts. */
export function workflowMetricsText(
  metrics: WorkflowMetrics,
  language: string,
  t: (message: string) => string
): string {
  const runs = counted(metrics.frequency, "{count} run", "{count} runs", language, t);
  const steps = counted(metrics.steps, "{count} step", "{count} steps", language, t);
  return t("{runs} · {steps} · {confidence}% confidence · readiness {score}")
    .replace("{runs}", runs)
    .replace("{steps}", steps)
    .replace("{confidence}", String(Math.round(metrics.confidence * 100)))
    .replace("{score}", metrics.readinessScore.toFixed(2));
}
