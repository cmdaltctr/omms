import type { ModelPort } from "../../core/profile-analysis.js";
import { setPendingAntigravityProfileNotice } from "./antigravity-hook-notices.js";
import { getHookRuntime } from "./hook-runtime.js";

/**
 * Run one shared learning pass for Antigravity with the external API model. The pass
 * decides whether enough prompts wait, applies the catch-up setting, and never
 * throws. Its notice waits for the next hook that can show it.
 */
export async function learnAntigravityProfile(
  directory: string,
  resolveModel: () => ModelPort | Promise<ModelPort>
): Promise<void> {
  const runtime = getHookRuntime();
  runtime.refreshConfigIfChanged(directory);
  const { runProfileLearningPass } = await import("../../core/profile-learning/pass.js");
  let model: ModelPort | null = null;
  await runProfileLearningPass({
    host: "antigravity",
    directory,
    config: runtime.getConfig(),
    model: async () => (model = await resolveModel()),
    notify: setPendingAntigravityProfileNotice,
    cleanupModel: () => model,
  });
}
