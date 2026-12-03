import type { SkillOperationsDeps } from "../../core/skill-operations.js";
import { redactTraceText, type CaptureDiagnosticsConfig } from "../capture-diagnostics.js";
import { redactSecrets } from "../../utils/redact-secrets.js";
import { resolveProfileUserId } from "../profile-identity.js";
import { SkillStore, skillsDbPath } from "../storage/skills/store.js";
import { getGitEmail, getGlobalGitEmail } from "../tags.js";
import { loadProfileWorkflowsFromStorage } from "./profile-workflows.js";
import { skillTurnSettingsFor, type SkillConfigModule } from "./settings-for.js";
import { skillModel } from "./skill-model.js";

/** Removes `<private>` text, configured secrets, key formats and URL credentials. */
export function redactWorkflowText(text: string, secrets: CaptureDiagnosticsConfig): string {
  return redactSecrets(redactTraceText(text, secrets));
}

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
