/**
 * The `skills` tool that Pi and OpenCode register beside `memory` (design §8).
 * The operations, their store and the model load with `import()` on the first
 * call, so the plugin bundles stay light. A call records `agent` on apply.
 */
import type { SkillConfigModule } from "../services/skill-learning/settings-for.js";

/** Same list as `SKILL_OPERATION_MODES`; a test keeps the two equal. */
export const SKILLS_TOOL_MODES = [
  "list",
  "ideas",
  "draft",
  "evidence",
  "propose",
  "proposals",
  "show",
  "apply",
  "reject",
  "undo",
  "archived",
  "archive",
  "archive-all",
  "auto-archive",
  "lock",
  "unlock",
  "restore",
  "restore-all",
  "delete",
  "workflows",
  "promote-workflow",
  "help",
] as const;

export const SKILLS_TOOL_DESCRIPTION = [
  "Lists this project's skills ranked by use, drafts improvements as reviewable proposals, and applies a proposal only when the user asks.",
  'mode "list" (order "uses" or "attention"): skills ranked by use in the last 30 days, or by attention. "ideas": up to three new skill ideas from recorded turns.',
  '"draft" (skill, or an idea from "ideas" {name, description, reason, evidenceTurnIds} with folder): the external API drafts a pending proposal; it changes no file.',
  'To fix a skill yourself: call "evidence" (skill, limit) for its SKILL.md and recorded turns, write the fixed SKILL.md, then call "propose" (skill, or idea with folder; content, summary, evidence turn ids). Show the user the diff.',
  "This path makes no external API call, but the recorded turn text enters this session.",
  '"proposals" (state): list proposals as summaries, with line counts and no content or diff. "show" (id): one proposal with its diff and content.',
  '"apply" (id): write a pending proposal to its SKILL.md, only when the user asks. "reject" (id), "undo" (id).',
  '"archived": list archived skills. "archive" (skill, confirm), "restore" (id), "delete" (skill or id, confirm): archive, restore and delete only when the user asks; call without confirm first and show the user the preview; archive needs confirm: true; delete needs confirm set to the exact skill name. "restore-all" (confirm) puts every archived skill back in its original folder, only when the user asks; call without confirm first and show the user the preview; it restores only with confirm: true.',
  'Bulk archive, only when the user asks: "archive-all" (folder, query, days, skills, confirm) archives every unlocked unused skill flat into archived/<name>/. "auto-archive" (method "similarity" or "name", folder, query, days, groups, skills, confirm) archives them in groups into archived/<group>/<name>/; to confirm, send back each group\'s name and its skills\' paths as strings ({name, skills: [path, ...]}), renamed or removed as the user asks. Also send, in skills, the paths of the skills shown without a group, plus the paths of the skills in any group the user removed, because they archive flat (for archive-all, the paths of all the skills shown); keep the skills of retained groups in groups, not in skills. Then only previewed skills move. Call without confirm first and show the user the preview; each moves only with confirm: true. "lock" (skill), "unlock" (skill): archive-all and auto-archive skip a locked skill.',
  '"workflows" (includeIneligible, minFrequency): list active profile workflows ranked for promotion into loop-ready skills. "promote-workflow" (workflow, folder, name, maxRetries, useModel, includeUnvalidated, dryRun): generate a 4-part loop-ready SKILL.md proposal (offline deterministic by default; External API refinement with useModel: true); apply still waits for the user.',
  '"help".',
].join(" ");

/** JSON Schema for the tool input; the V2 adapter passes it as is. */
export const SKILLS_TOOL_INPUT_SCHEMA = {
  type: "object",
  properties: {
    mode: { type: "string", enum: [...SKILLS_TOOL_MODES] },
    skill: { type: "string" },
    id: { type: "string" },
    state: { type: "string" },
    order: { type: "string", enum: ["uses", "attention"] },
    folder: { type: "string" },
    idea: {
      type: "object",
      properties: {
        name: { type: "string" },
        description: { type: "string" },
        reason: { type: "string" },
        evidenceTurnIds: { type: "array", items: { type: "number" } },
      },
    },
    limit: { type: "number" },
    content: { type: "string" },
    summary: { type: "string" },
    evidence: { type: "array", items: { type: "number" } },
    confirm: { anyOf: [{ type: "boolean" }, { type: "string" }] },
    workflow: { type: "string" },
    name: { type: "string" },
    maxRetries: { type: "number" },
    useModel: { type: "boolean" },
    includeIneligible: { type: "boolean" },
    includeUnvalidated: { type: "boolean" },
    minFrequency: { type: "number" },
    dryRun: { type: "boolean" },
    query: { type: "string" },
    days: { type: "number" },
    method: { type: "string", enum: ["similarity", "name"] },
    groups: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          skills: { type: "array", items: { type: "string" } },
        },
        required: ["name", "skills"],
      },
    },
    skills: { type: "array", items: { type: "string" } },
  },
  additionalProperties: false,
} as const;

export interface SkillsToolArgs {
  mode?: string;
  skill?: string;
  id?: string;
  state?: string;
  order?: string;
  folder?: string;
  idea?: { name?: string; description?: string; reason?: string; evidenceTurnIds?: number[] };
  limit?: number;
  content?: string;
  summary?: string;
  evidence?: number[];
  confirm?: boolean | string;
  workflow?: string;
  name?: string;
  maxRetries?: number;
  useModel?: boolean;
  includeIneligible?: boolean;
  includeUnvalidated?: boolean;
  minFrequency?: number;
  dryRun?: boolean;
  query?: string;
  days?: number;
  method?: "similarity" | "name";
  groups?: { name: string; skills: string[] }[];
  skills?: string[];
}

/** Run one `skills` tool call for the project in `directory`; returns the result as JSON. */
export async function runSkillsTool(
  args: SkillsToolArgs,
  directory: string,
  config: SkillConfigModule
): Promise<string> {
  const [{ runSkillOperation }, { skillOperationsDeps }] = await Promise.all([
    import("./skill-operations.js"),
    import("../services/skill-learning/operations-deps.js"),
  ]);
  const { mode, ...rest } = args;
  const result = await runSkillOperation(
    mode,
    rest,
    skillOperationsDeps(directory, "agent", config)
  );
  return JSON.stringify(result);
}
