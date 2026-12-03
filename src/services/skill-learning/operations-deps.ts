import type { SkillOperationsDeps } from "../../core/skill-operations.js";
import { redactTraceText, type CaptureDiagnosticsConfig } from "../capture-diagnostics.js";
import { redactSecrets } from "../../utils/redact-secrets.js";
import { resolveProfileUserId } from "../profile-identity.js";
import { SkillStore, skillsDbPath } from "../storage/skills/store.js";
import { getGitEmail, getGlobalGitEmail } from "../tags.js";
import { loadProfileWorkflowsFromStorage } from "./profile-workflows.js";
import { skillTurnSettingsFor, type SkillConfigModule } from "./settings-for.js";
import { skillModel } from "./skill-model.js";
import type { EmbedFn } from "./skill-grouping.js";

/** Removes `<private>` text, configured secrets, key formats and URL credentials. */
export function redactWorkflowText(text: string, secrets: CaptureDiagnosticsConfig): string {
  return redactSecrets(redactTraceText(text, secrets));
}

/**
 * Embeds skill texts with the configured embedding model for Auto archive by
 * similarity. The embedding module loads on the first call only, so a host that
 * never groups by similarity never loads the model.
 */
export const embedSkillTexts: EmbedFn = async (texts) => {
  const { embeddingService } = await import("../embedding.js");
  return Promise.all(
    texts.map(async (text) =>
      Array.from(await embeddingService.embedWithTimeout(text, { task: "document" }))
    )
  );
};

/**
 * The wiring point between the live config module and the `skills` operations. The terminal
 * command passes `person` and the host tools pass `agent`. The store is not
 * opened here; reads never create `skills.db` or `user-profiles.db`.
 * The web app passes `resolveUserId` so promotion reads the same profile as
 * the profile page. Workflow text loses `<private>` regions and secrets
 * before it reaches a proposal, the External API or a reply.
 */
export function skillOperationsDeps(
  directory: string,
  appliedBy: SkillOperationsDeps["appliedBy"],
  config: SkillConfigModule,
  options: { resolveUserId?: () => Promise<string | null> } = {}
): SkillOperationsDeps {
  const settings = skillTurnSettingsFor(directory, config);
  const profileStoragePath = config.CONFIG.storagePath;
  const userEmailOverride = config.CONFIG.userEmailOverride;
  return {
    enabled: settings.enabled,
    store: new SkillStore(skillsDbPath(settings.storagePath)),
    folders: settings.folders,
    model: skillModel(config.CONFIG),
    appliedBy,
    embed: embedSkillTexts,
    redactText: (text) => redactWorkflowText(text, settings.secrets),
    loadProfileWorkflows: () =>
      loadProfileWorkflowsFromStorage({
        storagePath: profileStoragePath,
        redact: (text) => redactWorkflowText(text, settings.secrets),
        resolveUserId:
          options.resolveUserId ??
          (() =>
            resolveProfileUserId(
              { userEmailOverride },
              {
                cwdGitEmail: () => getGitEmail(directory),
                globalGitEmail: getGlobalGitEmail,
                activeProfileUserIds: async () => [],
              }
            )),
      }),
  };
}
