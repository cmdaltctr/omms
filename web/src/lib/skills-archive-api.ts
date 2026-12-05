import { skillsCall } from "./skills-api";
import {
  archiveAllConfirmBody,
  autoArchiveConfirmBody,
  bulkScopeBody,
  type ArchiveAllPreview,
  type AutoArchivePreview,
  type BulkConfirmed,
  type BulkGroup,
  type BulkRow,
  type BulkScope,
  type GroupingMethod,
} from "./skills-bulk-archive";

/** An archived skill that Restore all cannot put back, with the refusal code. */
export type RestoreRefusal = { name: string; id: string; code: string; message: string };
/** Restore all preview: each skill with its original folder. Empty when nothing is archived. */
export type RestoreAllPreview = {
  skills?: { name: string; id: string; target: string }[];
  refused?: RestoreRefusal[];
};
export type RestoreAllDone = { restored: number; refused?: RestoreRefusal[] };

/**
 * Lock calls for the Unused list. A locked skill is skipped by Archive all and
 * Auto archive; its own Archive and Delete still work. `skill` is the path of its SKILL.md.
 * The bulk calls take the scope the list shows; a confirm sends the previewed paths.
 */
export const skillsArchiveApi = {
  lock: (skill: string) => skillsCall<Record<string, unknown>>("/api/skills/lock", { skill }),
  unlock: (skill: string) => skillsCall<Record<string, unknown>>("/api/skills/unlock", { skill }),
  archiveAllPreview: (scope: BulkScope) =>
    skillsCall<ArchiveAllPreview>("/api/skills/archive-all", bulkScopeBody(scope)),
  archiveAllConfirm: (scope: BulkScope, skills: BulkRow[]) =>
    skillsCall<BulkConfirmed>("/api/skills/archive-all", archiveAllConfirmBody(scope, skills)),
  autoArchivePreview: (scope: BulkScope, method: GroupingMethod) =>
    skillsCall<AutoArchivePreview>("/api/skills/auto-archive", { ...bulkScopeBody(scope), method }),
  autoArchiveConfirm: (
    scope: BulkScope,
    method: GroupingMethod,
    groups: BulkGroup[],
    skills: BulkRow[]
  ) =>
    skillsCall<BulkConfirmed>(
      "/api/skills/auto-archive",
      autoArchiveConfirmBody(scope, method, groups, skills)
    ),
  restoreAllPreview: () => skillsCall<RestoreAllPreview>("/api/skills/restore-all", {}),
  restoreAllConfirm: () => skillsCall<RestoreAllDone>("/api/skills/restore-all", { confirm: true }),
};
