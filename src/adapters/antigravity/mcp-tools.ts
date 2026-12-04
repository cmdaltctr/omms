import {
  MEMORY_MODES,
  MEMORY_TOOL_DEFINITION,
  buildMemoryCliInvocation,
} from "./mcp-memory-tool.js";
import {
  SKILLS_MODES,
  SKILLS_TOOL_DEFINITION,
  buildSkillsCliInvocation,
} from "./mcp-skills-tool.js";

export {
  MEMORY_MODES,
  MEMORY_TOOL_DEFINITION,
  SKILLS_MODES,
  SKILLS_TOOL_DEFINITION,
  buildMemoryCliInvocation,
  buildSkillsCliInvocation,
};

export const MCP_TOOL_DEFINITIONS = [MEMORY_TOOL_DEFINITION, SKILLS_TOOL_DEFINITION] as const;

export type McpToolName = "memory" | "skills";

const REASON_LIMIT = 500;

/** Format a spawned CLI tool run into MCP tool output text and error status. */
export function formatToolOutcome(
  tool: McpToolName,
  run: { exitCode: number | null; stdout: string; stderr: string }
): { text: string; isError: boolean } {
  const out = run.stdout.trim();
  let reply: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(out);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      reply = parsed as Record<string, unknown>;
    }
  } catch {
    reply = null;
  }

  if (run.exitCode === 0 && reply?.success !== false && out.length > 0) {
    return { text: out, isError: false };
  }

  const replyText = tool === "skills" && typeof reply?.text === "string" ? reply.text : "";
  const replyError = typeof reply?.error === "string" ? reply.error : "";
  const reason = replyText || replyError || run.stderr.trim() || out || `exit code ${run.exitCode}`;
  return {
    text: `${tool} failed: ${reason.slice(0, REASON_LIMIT)}`,
    isError: true,
  };
}
