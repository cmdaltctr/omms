export const SKILLS_MODES = [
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

const LAUNCHER_TIMEOUT_MS = 60_000;
const MODEL_MODES: readonly string[] = ["ideas", "draft"];
const MODEL_TIMEOUT_MS = LAUNCHER_TIMEOUT_MS + 120_000;

const DESCRIPTION = [
  "Lists this project's skills ranked by use, drafts improvements as reviewable proposals, and applies a proposal only when the user asks. Use this tool instead of running `om-memory-system skills` through run_command; it runs the same command.",
  'mode "list": skills ranked by use in the last 30 days. "ideas": up to three new skill ideas from recorded turns.',
  '"draft" (skill, or an idea from "ideas" {name, description, reason, evidenceTurnIds} with folder): the external API drafts a pending proposal; it changes no file.',
  'To fix a skill yourself: call "evidence" (skill, limit) for its SKILL.md and recorded turns, write the fixed SKILL.md, then call "propose" (skill, or idea with folder; content, summary, evidence turn ids). Show the user the diff.',
  "This path makes no external API call, but the recorded turn text enters this session.",
  '"proposals" (state), "show" (id): review proposals and their diffs.',
  '"apply" (id): write a pending proposal to its SKILL.md, only when the user asks. "reject" (id), "undo" (id).',
  '"archived": list archived skills. "archive" (skill, confirm), "restore" (id), "delete" (skill or id, confirm): archive, restore and delete only when the user asks; call without confirm first and show the user the preview; archive needs confirm: true; delete needs confirm set to the exact skill name. "restore-all" (confirm) puts every archived skill back in its original folder, only when the user asks; call without confirm first and show the user the preview; it restores only with confirm: true.',
  'Bulk archive, only when the user asks: "archive-all" (folder, query, days, skills, confirm) archives every unlocked unused skill flat into archived/<name>/. "auto-archive" (method "similarity" or "name", folder, query, days, groups, skills, confirm) archives them in groups into archived/<group>/<name>/; to confirm, send back each group\'s name and its skills\' paths as strings ({name, skills: [path, ...]}), renamed or removed as the user asks. Also send, in skills, the paths of the skills shown without a group, plus the paths of the skills in any group the user removed, because they archive flat (for archive-all, the paths of all the skills shown); keep the skills of retained groups in groups, not in skills. Then only previewed skills move. Call without confirm first and show the user the preview; each moves only with confirm: true. "lock" (skill), "unlock" (skill): archive-all and auto-archive skip a locked skill.',
  '"workflows" (includeIneligible, minFrequency): list active profile workflows ranked for promotion into loop-ready skills. "promote-workflow" (workflow, folder, name, maxRetries, useModel, includeUnvalidated, dryRun): create a pending 4-part loop-ready SKILL.md proposal (offline deterministic by default; External API with useModel: true); apply still waits for the user.',
  '"help".',
].join(" ");

export const SKILLS_TOOL_DEFINITION = {
  name: "skills",
  description: DESCRIPTION,
  inputSchema: {
    type: "object",
    properties: {
      mode: {
        type: "string",
        enum: [...SKILLS_MODES],
        description: 'Which operation to run. Default "help".',
      },
      skill: {
        type: "string",
        description: "Skill name, or the full path of its SKILL.md (draft).",
      },
      idea: {
        type: "object",
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          reason: { type: "string" },
          evidenceTurnIds: { type: "array", items: { type: "number" } },
        },
        description: 'A new skill idea from "ideas", passed as returned (draft). Needs folder.',
      },
      folder: { type: "string", description: "Watched folder for a new skill (draft)." },
      state: {
        type: "string",
        enum: ["pending", "applied", "stale", "rejected", "undone"],
        description: "Only proposals in this state (proposals).",
      },
      order: {
        type: "string",
        enum: ["uses", "attention"],
        description: "Sort order: most used (default) or needs attention (list).",
      },
      id: { type: "string", description: "Proposal id (show, apply, reject, undo)." },
      limit: {
        type: "number",
        description: "Recorded turns to return, 1 to 20; default 10 (evidence).",
      },
      content: {
        type: "string",
        description: "The full new SKILL.md, front matter included (propose).",
      },
      summary: { type: "string", description: "What changed and why (propose)." },
      evidence: {
        type: "array",
        items: { type: "number" },
        description: "Ids of the recorded turns that show the need (propose).",
      },
      confirm: {
        anyOf: [{ type: "boolean" }, { type: "string" }],
        description:
          "Confirm archiving (true) or permanent deletion (exact skill name). Omit to preview.",
      },
      workflow: {
        type: "string",
        description: "Profile workflow id, 1-based rank index or description (promote-workflow).",
      },
      name: {
        type: "string",
        description: "Optional custom kebab-case skill name (promote-workflow).",
      },
      maxRetries: {
        type: "number",
        description: "Bounded verify-and-retry cap, 1 to 10; default 3 (promote-workflow).",
      },
      useModel: {
        type: "boolean",
        description: "Refine deterministic loop skill with External API (promote-workflow).",
      },
      includeIneligible: {
        type: "boolean",
        description: "Include ineligible workflows with reasons (workflows).",
      },
      includeUnvalidated: {
        type: "boolean",
        description: "Allow promoting a pendingValidation workflow (promote-workflow).",
      },
      minFrequency: {
        type: "number",
        description: "Minimum workflow frequency threshold; default 2 (workflows).",
      },
      dryRun: {
        type: "boolean",
        description: "Return preview without saving a proposal (promote-workflow).",
      },
      query: {
        type: "string",
        description: "Only skills whose name contains the text (archive-all, auto-archive).",
      },
      days: {
        type: "number",
        description: "Unused means no use in the last n days (archive-all, auto-archive).",
      },
      method: {
        type: "string",
        enum: ["similarity", "name"],
        description: "How to group skills; default similarity (auto-archive).",
      },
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
        description:
          "The preview's groups to archive, renamed or removed as the user asks (auto-archive).",
      },
      skills: {
        type: "array",
        items: { type: "string" },
        description:
          "Paths of the skills the preview showed without a group, plus the skills of any group the user removed; with confirm only these move besides the groups (archive-all, auto-archive).",
      },
      directory: {
        type: "string",
        description: "Project workspace directory. Defaults to the active workspace root.",
      },
    },
  },
} as const;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const ID_MODES = new Set(["show", "apply", "reject", "undo", "restore"]);

/** Build the `skills <mode> ... --json` CLI invocation, or return the refusal error string. */
export function buildSkillsCliInvocation(
  input: Record<string, unknown>
): { args: string[]; timeoutMs: number; stdin?: string } | { error: string } {
  const safeInput = input && typeof input === "object" ? input : {};
  const mode = text(safeInput.mode) || "help";
  if (!(SKILLS_MODES as readonly string[]).includes(mode)) {
    return { error: `Unknown mode "${mode}". Use one of: ${SKILLS_MODES.join(", ")}.` };
  }

  const args = ["skills", mode];
  const flag = (name: string, value: string): void => {
    if (!value) return;
    if (value.startsWith("--")) args.push(`--${name}=${value}`);
    else args.push(`--${name}`, value);
  };

  let stdin: string | undefined;
  if (mode === "propose") {
    if (typeof safeInput.content !== "string" || !safeInput.content) {
      return { error: "propose needs content." };
    }
    stdin = safeInput.content;
  }
  if (mode === "draft" || mode === "propose") {
    const idea =
      safeInput.idea && typeof safeInput.idea === "object"
        ? (safeInput.idea as Record<string, unknown>)
        : null;
    const skill = text(safeInput.skill);
    if (!skill && !idea) return { error: `${mode} needs a skill or an idea.` };
    flag("skill", skill);
    if (idea) {
      flag("idea-name", text(idea.name));
      flag("idea-description", text(idea.description));
      flag("idea-reason", text(idea.reason));
      if (Array.isArray(idea.evidenceTurnIds))
        flag("idea-evidence", idea.evidenceTurnIds.join(","));
      flag("folder", text(safeInput.folder));
    }
  }
  if (mode === "evidence") {
    const skill = text(safeInput.skill);
    if (!skill) return { error: "evidence needs a skill." };
    flag("skill", skill);
    if (safeInput.limit !== undefined) flag("limit", String(safeInput.limit));
  }
  if (mode === "propose") {
    flag("summary", text(safeInput.summary));
    const ids = Array.isArray(safeInput.evidence)
      ? safeInput.evidence.map((id) => String(id).replace(/^\s*T/i, "").trim()).filter(Boolean)
      : [];
    if (ids.length > 0) flag("evidence", ids.join(","));
    args.push("--content-file", "-");
  }
  if (mode === "list") flag("order", text(safeInput.order));
  if (mode === "proposals") flag("state", text(safeInput.state));
  if (ID_MODES.has(mode)) {
    const id = text(safeInput.id);
    if (!id) return { error: `${mode} needs an id.` };
    flag("id", id);
  }
  if (mode === "archive") {
    const skill = text(safeInput.skill);
    if (!skill) return { error: "archive needs a skill." };
    flag("skill", skill);
    if (safeInput.confirm === true) args.push("--yes");
  }
  if (mode === "archive-all" || mode === "auto-archive") {
    if (mode === "auto-archive") flag("by", text(safeInput.method));
    flag("folder", text(safeInput.folder));
    flag("query", text(safeInput.query));
    if (safeInput.days !== undefined) flag("days", String(safeInput.days));
    if (mode === "auto-archive" && Array.isArray(safeInput.groups)) {
      flag("groups", JSON.stringify(safeInput.groups));
    }
    if (Array.isArray(safeInput.skills)) flag("skills", JSON.stringify(safeInput.skills));
    if (safeInput.confirm === true) {
      if (mode === "auto-archive" && !Array.isArray(safeInput.groups)) {
        return { error: "auto-archive with confirm needs the groups from the preview." };
      }
      args.push("--yes");
    }
  }
  if (mode === "restore-all" && safeInput.confirm === true) args.push("--yes");
  if (mode === "lock" || mode === "unlock") {
    const skill = text(safeInput.skill);
    if (!skill) return { error: `${mode} needs a skill.` };
    flag("skill", skill);
  }
  if (mode === "delete") {
    const skill = text(safeInput.skill);
    const id = text(safeInput.id);
    if (!skill && !id) return { error: "delete needs a skill or an id." };
    if (skill) flag("skill", skill);
    if (id) flag("id", id);
    if (typeof safeInput.confirm === "string" && safeInput.confirm.trim()) {
      flag("confirm", safeInput.confirm.trim());
    }
  }
  if (mode === "workflows") {
    if (safeInput.includeIneligible === true) args.push("--include-ineligible");
    if (safeInput.minFrequency !== undefined) flag("min-frequency", String(safeInput.minFrequency));
  }
  if (mode === "promote-workflow") {
    const wf = text(safeInput.workflow);
    if (!wf) return { error: "promote-workflow needs a workflow." };
    flag("workflow", wf);
    flag("folder", text(safeInput.folder));
    flag("name", text(safeInput.name));
    if (safeInput.maxRetries !== undefined) flag("max-retries", String(safeInput.maxRetries));
    if (safeInput.useModel === true) args.push("--use-model");
    if (safeInput.includeUnvalidated === true) args.push("--include-unvalidated");
    if (safeInput.dryRun === true) args.push("--dry-run");
  }
  if (mode === "apply") args.push("--applied-by", "agent");
  args.push("--json");

  const usesModel =
    MODEL_MODES.includes(mode) ||
    (mode === "promote-workflow" && safeInput.useModel === true) ||
    (mode === "auto-archive" && text(safeInput.method) !== "name");
  return { args, timeoutMs: usesModel ? MODEL_TIMEOUT_MS : LAUNCHER_TIMEOUT_MS, stdin };
}
