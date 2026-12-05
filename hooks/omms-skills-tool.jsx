// The `skills` tool for Claude Code, which Claude sees as `mcp__omms__skills`.
// Pi and OpenCode ship a `skills` tool beside `memory`. This tool runs
// `om-memory-system skills <mode> --json` through the plugin's launcher, the
// same way `omms-memory-tool.jsx` runs `memory`. Apply passes the hidden
// `--applied-by agent`, so the command records `agent` as the Pi and OpenCode
// tools do. Propose sends the new SKILL.md on standard input (`--content-file -`).
// The tool is registered from the plugin's one `session.start` hook, in `omms.jsx`.

export const TOOL = "skills";
const FULL_NAME = `mcp__omms__${TOOL}`;
// A first `npx` download can take longer than the 30 second default.
const LAUNCHER_TIMEOUT_MS = 60_000;
// `ideas` and `draft` also wait up to two minutes for the model (SKILL_MODEL_TIMEOUT_MS).
// `auto-archive` by similarity waits as long, for the local embedding model.
const MODEL_MODES = ["ideas", "draft"];
const MODEL_TIMEOUT_MS = LAUNCHER_TIMEOUT_MS + 120_000;
const REASON_LIMIT = 500;

// `record-past` and `delete-turns` are left out on purpose: they read every
// host's history or delete every recorded turn. The user runs them in a terminal.
const MODES = [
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
];

export const DESCRIPTION = [
  "Lists this project's skills ranked by use, drafts improvements as reviewable proposals, and applies a proposal only when the user asks. Use this tool instead of running `om-memory-system skills` through Bash; it runs the same command.",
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

export const INPUT_SCHEMA = {
  type: "object",
  properties: {
    mode: { type: "string", enum: MODES, description: 'Which operation to run. Default "help".' },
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
  },
};

const text = (value) => (typeof value === "string" ? value.trim() : "");

/** The `skills <mode> ...` arguments for one tool call, or the reason the call is refused. */
function skillsArgs(input) {
  const mode = text(input.mode) || "help";
  if (!MODES.includes(mode)) {
    return { error: `Unknown mode "${mode}". Use one of: ${MODES.join(", ")}.` };
  }
  const args = ["skills", mode];
  const flag = (name, value) => {
    if (value) args.push(`--${name}`, value);
  };

  let stdin;
  if (mode === "propose") {
    if (typeof input.content !== "string" || !input.content) {
      return { error: "propose needs content." };
    }
    stdin = input.content;
  }
  if (mode === "draft" || mode === "propose") {
    const idea = input.idea && typeof input.idea === "object" ? input.idea : null;
    const skill = text(input.skill);
    if (!skill && !idea) return { error: `${mode} needs a skill or an idea.` };
    flag("skill", skill);
    if (idea) {
      flag("idea-name", text(idea.name));
      flag("idea-description", text(idea.description));
      flag("idea-reason", text(idea.reason));
      if (Array.isArray(idea.evidenceTurnIds))
        flag("idea-evidence", idea.evidenceTurnIds.join(","));
      flag("folder", text(input.folder));
    }
  }
  if (mode === "evidence") {
    const skill = text(input.skill);
    if (!skill) return { error: "evidence needs a skill." };
    flag("skill", skill);
    if (input.limit !== undefined) flag("limit", String(input.limit));
  }
  if (mode === "propose") {
    flag("summary", text(input.summary));
    const ids = Array.isArray(input.evidence)
      ? input.evidence.map((id) => String(id).replace(/^\s*T/i, "").trim()).filter(Boolean)
      : [];
    if (ids.length > 0) flag("evidence", ids.join(","));
    args.push("--content-file", "-");
  }
  if (mode === "list") flag("order", text(input.order));
  if (mode === "proposals") flag("state", text(input.state));
  if (["show", "apply", "reject", "undo", "restore"].includes(mode)) {
    const id = text(input.id);
    if (!id) return { error: `${mode} needs an id.` };
    flag("id", id);
  }
  if (mode === "archive") {
    const skill = text(input.skill);
    if (!skill) return { error: "archive needs a skill." };
    flag("skill", skill);
    if (input.confirm === true) args.push("--yes");
  }
  if (mode === "archive-all" || mode === "auto-archive") {
    if (mode === "auto-archive") flag("by", text(input.method));
    flag("folder", text(input.folder));
    flag("query", text(input.query));
    if (input.days !== undefined) flag("days", String(input.days));
    if (mode === "auto-archive" && Array.isArray(input.groups)) {
      flag("groups", JSON.stringify(input.groups));
    }
    if (Array.isArray(input.skills)) flag("skills", JSON.stringify(input.skills));
    if (input.confirm === true) {
      // The agent confirms the groups the user saw; the command alone would re-preview.
      if (mode === "auto-archive" && !Array.isArray(input.groups)) {
        return { error: "auto-archive with confirm needs the groups from the preview." };
      }
      args.push("--yes");
    }
  }
  if (mode === "restore-all" && input.confirm === true) args.push("--yes");
  if (mode === "lock" || mode === "unlock") {
    const skill = text(input.skill);
    if (!skill) return { error: `${mode} needs a skill.` };
    flag("skill", skill);
  }
  if (mode === "delete") {
    const skill = text(input.skill);
    const id = text(input.id);
    if (!skill && !id) return { error: "delete needs a skill or an id." };
    if (skill) flag("skill", skill);
    if (id) flag("id", id);
    if (typeof input.confirm === "string" && input.confirm.trim()) {
      flag("confirm", input.confirm.trim());
    }
  }
  if (mode === "workflows") {
    if (input.includeIneligible === true) args.push("--include-ineligible");
    if (input.minFrequency !== undefined) flag("min-frequency", String(input.minFrequency));
  }
  if (mode === "promote-workflow") {
    const wf = text(input.workflow);
    if (!wf) return { error: "promote-workflow needs a workflow." };
    flag("workflow", wf);
    flag("folder", text(input.folder));
    flag("name", text(input.name));
    if (input.maxRetries !== undefined) flag("max-retries", String(input.maxRetries));
    if (input.useModel === true) args.push("--use-model");
    if (input.includeUnvalidated === true) args.push("--include-unvalidated");
    if (input.dryRun === true) args.push("--dry-run");
  }
  // The agent applied it, so the command records agent, as on Pi and OpenCode.
  if (mode === "apply") args.push("--applied-by", "agent");
  args.push("--json");
  const usesModel =
    MODEL_MODES.includes(mode) ||
    (mode === "promote-workflow" && input.useModel === true) ||
    (mode === "auto-archive" && text(input.method) !== "name");
  const timeoutMs = usesModel ? MODEL_TIMEOUT_MS : LAUNCHER_TIMEOUT_MS;
  return { args, timeoutMs, stdin };
}

const failed = (reason) => ({ deny: `skills failed: ${reason.slice(0, REASON_LIMIT)}` });

/** What Claude reads: the command's JSON on success, the reply text otherwise. */
function readOutcome(run) {
  const out = run.stdout.trim();
  let reply = null;
  try {
    reply = JSON.parse(out);
  } catch {
    reply = null;
  }
  if (run.exitCode === 0 && reply?.success !== false && out) return { result: out };
  const reason =
    (typeof reply?.text === "string" && reply.text) ||
    run.stderr.trim() ||
    out ||
    `exit code ${run.exitCode}`;
  return failed(reason);
}

export const registerSkillsTool = (on) => {
  // A matcher: Claude Code allows one unmatched `tool.call` hook per plugin, and the memory tool has it.
  on("tool.call", { tool: FULL_NAME }, async ($, e) => {
    const parsed = skillsArgs(e);
    if ("error" in parsed) return { deny: parsed.error };
    try {
      const cwd = await $.session.cwd();
      // The launcher's npx fallback runs from the temp folder, so name the project.
      const run = await $.process.run(
        [
          "node",
          `${$.plugin.root}/bin/omms-launch.mjs`,
          "--at-least-own-version",
          ...parsed.args,
          "--directory",
          cwd,
        ],
        {
          cwd,
          timeoutMs: parsed.timeoutMs,
          ...(parsed.stdin === undefined ? {} : { stdin: parsed.stdin }),
        }
      );
      return readOutcome(run);
    } catch (error) {
      // Node.js is missing, or the run passed the time limit.
      return failed(error instanceof Error ? error.message : String(error));
    }
  });
};
