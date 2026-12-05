import type { SkillOperationMode } from "./skill-operations.js";

/** The `help` mode's list: one line per mode, its arguments and what it does. */
export const SKILL_OPERATION_HELP: Array<{
  mode: SkillOperationMode;
  args: string;
  description: string;
}> = [
  {
    mode: "list",
    args: "order?",
    description: "Skills ranked by use in the last 30 days, or by attention with order attention",
  },
  { mode: "ideas", args: "", description: "Up to three new skill ideas from recorded turns" },
  {
    mode: "draft",
    args: "skill | idea + folder",
    description: "Draft an improvement for a skill, or a new skill from an idea",
  },
  {
    mode: "evidence",
    args: "skill, limit?",
    description: "A skill's SKILL.md, its numbers and its recorded turns, failed ones first",
  },
  {
    mode: "propose",
    args: "skill | idea + folder, content, summary, evidence?",
    description: "Save your own fixed SKILL.md as a pending proposal; no external API call",
  },
  { mode: "proposals", args: "state?", description: "List proposals, newest first" },
  { mode: "show", args: "id", description: "One proposal with its summary, evidence and diff" },
  { mode: "apply", args: "id", description: "Write a pending proposal to its SKILL.md" },
  { mode: "reject", args: "id", description: "Reject a pending proposal" },
  { mode: "undo", args: "id", description: "Restore the file an applied proposal changed" },
  { mode: "archived", args: "", description: "List archived skills across watched folders" },
  {
    mode: "archive",
    args: "skill, confirm?",
    description: "Preview or archive a skill into <watched>/archived/ (confirm: true to archive)",
  },
  {
    mode: "archive-all",
    args: "folder?, query?, days?, confirm?",
    description:
      "Preview or archive every unlocked unused skill into <watched>/archived/<name>/ (confirm: true to archive)",
  },
  {
    mode: "auto-archive",
    args: "method?, folder?, query?, days?, groups?, confirm?",
    description:
      "Preview groups of unlocked unused skills by similarity or name; confirm: true with groups moves them to <watched>/archived/<group>/<name>/",
  },
  { mode: "lock", args: "skill", description: "Lock a skill so bulk archive skips it" },
  { mode: "unlock", args: "skill", description: "Clear a skill's lock" },
  { mode: "restore", args: "id", description: "Restore an archived skill to its original folder" },
  {
    mode: "restore-all",
    args: "confirm?",
    description:
      "Preview or restore every archived skill to its original folder (confirm: true to restore)",
  },
  {
    mode: "delete",
    args: "skill | id, confirm?",
    description: "Preview or permanently delete a skill (confirm must equal the exact skill name)",
  },
  {
    mode: "workflows",
    args: "includeIneligible?, minFrequency?",
    description: "List active profile workflows ranked for promotion into loop-ready skills",
  },
  {
    mode: "promote-workflow",
    args: "workflow, folder?, name?, maxRetries?, useModel?, dryRun?",
    description: "Promote a profile workflow into a pending 4-part loop-ready SKILL.md proposal",
  },
  { mode: "help", args: "", description: "This list" },
];
