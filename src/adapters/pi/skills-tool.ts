import { Type } from "typebox";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  SKILLS_TOOL_DESCRIPTION,
  SKILLS_TOOL_MODES,
  runSkillsTool,
} from "../../core/skills-tool.js";
import type { SkillConfigModule } from "../../services/skill-learning/settings-for.js";

/** The Pi `skills` tool, registered beside `memory`. */
export function registerPiSkillsTool(pi: ExtensionAPI, config: SkillConfigModule): void {
  pi.registerTool({
    name: "skills",
    label: "Skills",
    description: SKILLS_TOOL_DESCRIPTION,
    parameters: Type.Object({
      mode: Type.Optional(Type.Union(SKILLS_TOOL_MODES.map((mode) => Type.Literal(mode)))),
      skill: Type.Optional(Type.String()),
      id: Type.Optional(Type.String()),
      state: Type.Optional(Type.String()),
      order: Type.Optional(Type.String()),
      folder: Type.Optional(Type.String()),
      idea: Type.Optional(
        Type.Object({
          name: Type.Optional(Type.String()),
          description: Type.Optional(Type.String()),
          reason: Type.Optional(Type.String()),
          evidenceTurnIds: Type.Optional(Type.Array(Type.Number())),
        })
      ),
      limit: Type.Optional(Type.Number()),
      content: Type.Optional(Type.String()),
      summary: Type.Optional(Type.String()),
      evidence: Type.Optional(Type.Array(Type.Number())),
      confirm: Type.Optional(Type.Union([Type.Boolean(), Type.String()])),
      workflow: Type.Optional(Type.String()),
      name: Type.Optional(Type.String()),
      maxRetries: Type.Optional(Type.Number()),
      useModel: Type.Optional(Type.Boolean()),
      includeIneligible: Type.Optional(Type.Boolean()),
      includeUnvalidated: Type.Optional(Type.Boolean()),
      minFrequency: Type.Optional(Type.Number()),
      dryRun: Type.Optional(Type.Boolean()),
      query: Type.Optional(Type.String()),
      days: Type.Optional(Type.Number()),
      method: Type.Optional(Type.Union([Type.Literal("similarity"), Type.Literal("name")])),
      groups: Type.Optional(
        Type.Array(Type.Object({ name: Type.String(), skills: Type.Array(Type.String()) }))
      ),
      skills: Type.Optional(Type.Array(Type.String())),
    }),
    async execute(_toolCallId, args, _signal, _onUpdate, ctx) {
      return {
        content: [{ type: "text" as const, text: await runSkillsTool(args, ctx.cwd, config) }],
        details: {},
      };
    },
  });
}
