import { skillsCall } from "./skills-api";

/**
 * Lock calls for the Unused list. A locked skill is skipped by Archive all and
 * Auto archive; its own Archive and Delete still work. `skill` is the path of its SKILL.md.
 */
export const skillsArchiveApi = {
  lock: (skill: string) => skillsCall<Record<string, unknown>>("/api/skills/lock", { skill }),
  unlock: (skill: string) => skillsCall<Record<string, unknown>>("/api/skills/unlock", { skill }),
};
