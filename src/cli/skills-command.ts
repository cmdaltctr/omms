import { readFileSync } from "node:fs";
import type { SkillOperationArgs, SkillOperationResult } from "../core/skill-operations.js";

/**
 * `om-memory-system skills <mode>`. Each mode lives in its own handler; this
 * file only dispatches. Logs and progress go to stderr, results to stdout.
 * The shared modes (list to help) run `runSkillOperation`, the same code as the
 * hosts' `skills` tool, and record `person` on apply. The Claude Code tool
 * passes the hidden `--applied-by agent`, so its applies record `agent`.
 */

const usage = `Usage: om-memory-system skills <mode> [options]

Modes:
  list                      Skills ranked by use in the last 30 days
  ideas                     Up to three new skill ideas from recorded turns
  draft                     Draft an improvement (--skill) or a new skill
                            (--idea-name, --idea-description, --folder) as a pending proposal
  evidence                  A skill's SKILL.md, numbers and recorded turns (--skill, --limit)
  propose                   Save a fixed SKILL.md as a pending proposal, with no model call
                            (--skill or the idea options, --content-file, --summary, --evidence)
  proposals                 List proposals, newest first (--state)
  show                      One proposal with its summary, evidence and diff (--id)
  apply                     Write a pending proposal to its SKILL.md (--id)
  reject                    Reject a pending proposal (--id)
  undo                      Restore the file an applied proposal changed (--id)
  archived                  List archived skills across watched folders
  archive <skill> [--yes]   Preview or archive a skill into <watched>/archived/
  archive-all [--yes]       Preview or archive every unlocked unused skill, flat into archived/<name>/
                            (--folder, --query, --days, --skills)
  auto-archive [--yes]      Preview or archive unlocked unused skills in groups, archived/<group>/<name>/
                            (--by, --folder, --query, --days, --groups, --skills)
  lock <skill>              Lock a skill so archive-all and auto-archive skip it
  unlock <skill>            Remove the lock from a skill
  restore <id>              Restore an archived skill to its original folder
  restore-all [--yes]       Preview or restore every archived skill to its original folder
  delete <skill|id> [--confirm <name>]
                            Preview or permanently delete a skill (--confirm <name> required)
  workflows                 List active profile workflows ranked for promotion into loop skills
  promote-workflow [<wf>]   Promote a profile workflow into a pending 4-part loop SKILL.md proposal
                            (--workflow, --folder, --name, --max-retries, --use-model, --dry-run)
  help                      List the modes
  record-past [--yes]       Record past turns from every set-up host's history; no model call
  delete-turns [--yes]      Delete every recorded turn; proposals and saved skill versions stay

Options for the modes from list to help:
  --skill <name|path>       Skill name, or the full path of its SKILL.md (draft, evidence, propose, archive, delete)
  --idea-name <name>        Name of a new skill idea (draft, propose)
  --idea-description <text> Description of a new skill idea (draft, propose)
  --idea-reason <text>      Why the idea is needed, from ideas (draft)
  --idea-evidence <ids>     The idea's evidence turn ids, such as 12,14 (draft)
  --folder <path>           Watched folder for a new skill (draft, propose), or only skills in it
                            (archive-all, auto-archive)
  --query <text>            Only skills whose name contains the text (archive-all, auto-archive)
  --days <n>                Unused means no use in the last n days (archive-all, auto-archive)
  --by <method>             similarity (default) or name: how to group skills (auto-archive)
  --groups <json>           Groups to archive, such as [{"name":"cloudflare","skills":["a","b"]}].
                            Without it, --yes archives the previewed groups as they are (auto-archive)
  --skills <json>           Paths of the skills to archive, such as ["/path/a/SKILL.md"]. With --yes only
                            these move, plus the groups; without it, every unlocked unused skill in scope
                            moves (archive-all, auto-archive)
  --limit <n>               Recorded turns to show, 1 to 20; default 10 (evidence)
  --content-file <path>     File with the full new SKILL.md; - reads standard input (propose)
  --summary <text>          What changed and why (propose)
  --evidence <ids>          Turn ids that show the need, such as 12,14 (propose)
  --state <state>           pending, applied, stale, rejected or undone (proposals)
  --order <order>           uses (default) or attention (list)
  --id <id>                 Proposal id (show, apply, reject, undo) or archive id (restore, delete)
  --yes                     Confirm (archive, archive-all, auto-archive, restore-all)
  --confirm <name>          Exact skill name to confirm permanent deletion (delete)
  --workflow <id|n|text>    Profile workflow id, 1-based rank index or description (promote-workflow)
  --name <skill-name>       Custom kebab-case skill name (promote-workflow)
  --max-retries <1-10>      Bounded verify-and-retry cap; default 3 (promote-workflow)
  --min-frequency <n>       Minimum workflow frequency threshold; default 2 (workflows)
  --include-ineligible      Include ineligible workflows with reasons (workflows)
  --include-unvalidated     Allow promoting a pendingValidation workflow (promote-workflow)
  --use-model               Refine the deterministic draft with the external API (promote-workflow)
  --dry-run                 Preview generated SKILL.md without saving a proposal (promote-workflow)
  --directory <path>        Project folder (default: the working folder)
  --json                   Print the result as one JSON document

Without --yes or --confirm, archive, archive-all, auto-archive, restore-all, delete, record-past
and delete-turns print a preview and change nothing.
Run record-past or delete-turns with --help to see its options.`;

type Print = (line: string) => void;

const OPERATION_MODES = new Set([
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
]);

const POSITIONAL_MODES = new Set([
  "archive",
  "lock",
  "unlock",
  "restore",
  "delete",
  "promote-workflow",
]);

/** Modes that `--yes` confirms. Delete needs `--confirm <name>` instead. */
const YES_MODES = new Set(["archive", "archive-all", "auto-archive", "restore-all"]);

const VALUE_FLAGS = new Set([
  "--skill",
  "--id",
  "--state",
  "--order",
  "--folder",
  "--idea-name",
  "--idea-description",
  "--idea-reason",
  "--idea-evidence",
  "--directory",
  "--limit",
  "--content-file",
  "--summary",
  "--evidence",
  "--confirm",
  "--workflow",
  "--name",
  "--max-retries",
  "--min-frequency",
  "--query",
  "--days",
  "--by",
  "--groups",
  "--skills",
  // Hidden: the Claude Code tool passes `--applied-by agent`.
  "--applied-by",
]);

type AppliedBy = "person" | "agent";

/** A group of skills that auto-archive moves into `archived/<name>/`. */
interface ArchiveGroup {
  name: string;
  skills: string[];
}

/** The shared operation arguments plus the bulk archive ones (archive-all, auto-archive). */
export type CliOperationArgs = SkillOperationArgs & {
  query?: string;
  days?: number;
  method?: "similarity" | "name";
  groups?: ArchiveGroup[];
  skills?: string[];
};

function parseDays(value: string): number {
  const days = /^\d+$/.test(value) ? Number(value) : 0;
  if (days < 1) throw new Error("--days needs a whole number of days, 1 or more");
  return days;
}

function parseMethod(value: string): "similarity" | "name" {
  if (value !== "similarity" && value !== "name") {
    throw new Error("--by accepts similarity or name");
  }
  return value;
}

function parseGroups(value: string): ArchiveGroup[] {
  const message =
    '--groups needs a JSON list such as [{"name":"cloudflare","skills":["a","b"]}]. ' +
    "Each skill is a path string, not the preview's {name, path, target} object.";
  let groups: unknown;
  try {
    groups = JSON.parse(value);
  } catch {
    throw new Error(message);
  }
  const valid =
    Array.isArray(groups) &&
    groups.every(
      (group) =>
        typeof group?.name === "string" &&
        Array.isArray(group.skills) &&
        group.skills.every((skill: unknown) => typeof skill === "string")
    );
  if (!valid) throw new Error(message);
  return groups as ArchiveGroup[];
}

function parseSkills(value: string): string[] {
  const message =
    '--skills needs a JSON list of skill paths such as ["/path/a/SKILL.md","/path/b/SKILL.md"]. ' +
    "Each skill is a path string, not the preview's {name, path, target} object.";
  let skills: unknown;
  try {
    skills = JSON.parse(value);
  } catch {
    throw new Error(message);
  }
  if (!Array.isArray(skills) || !skills.every((skill) => typeof skill === "string")) {
    throw new Error(message);
  }
  return skills as string[];
}

/** Parse the shared modes' options. Throws on bad input or an unreadable content file. */
export function parseOperationArgs(
  argv: string[],
  mode?: string
): {
  args: CliOperationArgs;
  json: boolean;
  appliedBy: AppliedBy;
  directory?: string;
} {
  const values: Record<string, string> = {};
  let json = false;
  let yes = false;
  let includeIneligible = false;
  let includeUnvalidated = false;
  let useModel = false;
  let dryRun = false;
  let positional: string | undefined;
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index]!;
    if (token === "--json") {
      json = true;
      continue;
    }
    if (token === "--yes") {
      yes = true;
      continue;
    }
    if (token === "--include-ineligible") {
      includeIneligible = true;
      continue;
    }
    if (token === "--include-unvalidated") {
      includeUnvalidated = true;
      continue;
    }
    if (token === "--use-model") {
      useModel = true;
      continue;
    }
    if (token === "--dry-run") {
      dryRun = true;
      continue;
    }
    const equals = token.indexOf("=");
    const flag = equals === -1 ? token : token.slice(0, equals);
    if (!flag.startsWith("--")) {
      if (mode && POSITIONAL_MODES.has(mode) && positional === undefined) {
        positional = token;
        continue;
      }
      throw new Error(`Unexpected argument "${token}"`);
    }
    if (!VALUE_FLAGS.has(flag)) throw new Error(`Unknown option ${flag}`);
    // A following flag is not a value; literal text that starts with "--" needs `--flag=value`.
    const next = argv[index + 1];
    const value =
      equals !== -1
        ? token.slice(equals + 1)
        : next !== undefined && !next.startsWith("--")
          ? argv[++index]
          : undefined;
    if (value === undefined) throw new Error(`${flag} needs a value`);
    values[flag] = value;
  }
  if (mode === "delete" && yes) {
    throw new Error("Delete cannot use --yes. Confirm with --confirm <skill-name>.");
  }
  const args: CliOperationArgs = {
    skill: values["--skill"],
    id: values["--id"],
    state: values["--state"],
    order: values["--order"],
    folder: values["--folder"],
    limit: values["--limit"],
    summary: values["--summary"],
    evidence: values["--evidence"],
    workflow: values["--workflow"],
    name: values["--name"],
    maxRetries: values["--max-retries"],
    minFrequency: values["--min-frequency"],
    ...(values["--query"] !== undefined ? { query: values["--query"] } : {}),
    ...(values["--days"] !== undefined ? { days: parseDays(values["--days"]) } : {}),
    ...(values["--by"] !== undefined ? { method: parseMethod(values["--by"]) } : {}),
    ...(values["--groups"] !== undefined ? { groups: parseGroups(values["--groups"]) } : {}),
    ...(values["--skills"] !== undefined ? { skills: parseSkills(values["--skills"]) } : {}),
    ...(includeIneligible ? { includeIneligible: true } : {}),
    ...(includeUnvalidated ? { includeUnvalidated: true } : {}),
    ...(useModel ? { useModel: true } : {}),
    ...(dryRun ? { dryRun: true } : {}),
  };
  if (positional !== undefined) {
    if (mode === "restore" && !args.id) args.id = positional;
    else if (mode === "promote-workflow" && !args.workflow) args.workflow = positional;
    else if (!args.skill && !args.id) args.skill = positional;
  }
  if (values["--confirm"] !== undefined) {
    args.confirm = values["--confirm"];
  } else if (yes && mode && YES_MODES.has(mode)) {
    args.confirm = true;
  }
  const contentFile = values["--content-file"];
  if (contentFile !== undefined) {
    try {
      args.content = readFileSync(contentFile === "-" ? 0 : contentFile, "utf8");
    } catch {
      throw new Error(`Cannot read --content-file ${contentFile}`);
    }
  }
  const appliedBy = values["--applied-by"];
  if (appliedBy !== undefined && appliedBy !== "agent") {
    throw new Error("--applied-by accepts only agent");
  }
  if (values["--idea-name"] !== undefined || values["--idea-description"] !== undefined) {
    args.idea = { name: values["--idea-name"], description: values["--idea-description"] };
    if (values["--idea-reason"] !== undefined) args.idea.reason = values["--idea-reason"];
    const evidence = values["--idea-evidence"];
    if (evidence !== undefined) {
      args.idea.evidenceTurnIds = evidence
        .split(",")
        .map((item) => /^\s*T?(\d+)\s*$/i.exec(item)?.[1])
        .filter((id): id is string => id !== undefined)
        .map(Number);
    }
  }
  return {
    args,
    json,
    appliedBy: appliedBy === "agent" ? "agent" : "person",
    directory: values["--directory"],
  };
}

type RunMode = (mode: string, args: CliOperationArgs) => Promise<SkillOperationResult>;

/**
 * `auto-archive --yes` with no `--groups` confirms the preview's groups and flat
 * skills as they are: it previews first, then sends the groups and the flat skills'
 * paths back with `confirm`, so a skill the preview never listed stays in place. An
 * explicit `--skills` list replaces the flat paths, so only those move besides the
 * groups. A failed preview stops there and moves nothing. Every other call runs once.
 */
export async function confirmWithPreviewGroups(
  mode: string,
  args: CliOperationArgs,
  run: RunMode
): Promise<SkillOperationResult> {
  if (mode !== "auto-archive" || args.confirm !== true || args.groups !== undefined) {
    return run(mode, args);
  }
  const { confirm: _confirm, ...previewArgs } = args;
  const preview = await run(mode, previewArgs);
  const data = preview.data as { groups?: unknown; flat?: Array<{ path: string }> } | undefined;
  if (!preview.success || !Array.isArray(data?.groups) || !Array.isArray(data.flat)) return preview;
  return run(mode, {
    ...args,
    groups: data.groups as ArchiveGroup[],
    skills: args.skills ?? data.flat.map((row) => row.path),
  });
}

/** Run one shared `skills` mode for the working directory (spec: Agents and terminal reach operations). */
async function runOperation(
  mode: string,
  argv: string[],
  print: Print,
  printError: Print
): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    print(usage);
    return 0;
  }
  let parsed: ReturnType<typeof parseOperationArgs>;
  try {
    parsed = parseOperationArgs(argv, mode);
  } catch (error) {
    printError(`${error instanceof Error ? error.message : String(error)}\n\n${usage}`);
    return 1;
  }
  const directory = parsed.directory ?? process.cwd();
  const secrets: string[] = [];
  let result: SkillOperationResult;
  try {
    const configModule = await import("../config.js");
    configModule.initConfig(directory);
    for (const secret of [configModule.CONFIG.memoryApiKey, configModule.CONFIG.embeddingApiKey]) {
      if (secret) secrets.push(secret);
    }
    const { runSkillOperation } = await import("../core/skill-operations.js");
    const { skillOperationsDeps } = await import("../services/skill-learning/operations-deps.js");
    const deps = skillOperationsDeps(directory, parsed.appliedBy, configModule);
    result = await confirmWithPreviewGroups(mode, parsed.args, (runMode, runArgs) =>
      runSkillOperation(runMode, runArgs, deps)
    );
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    result = { success: false, mode, code: "error", text };
  }
  let output = parsed.json ? JSON.stringify(result, null, 2) : result.text;
  for (const secret of secrets) output = output.replaceAll(secret, "[redacted]");
  print(output);
  return result.success ? 0 : 1;
}

/** Delete every recorded turn with its tool calls and skill uses (spec: The user can delete recorded turns). */
async function runDeleteTurns(argv: string[], print: Print, printError: Print): Promise<number> {
  let yes = false;
  for (const flag of argv) {
    if (flag === "--yes") yes = true;
    else if (flag === "--help" || flag === "-h") {
      print(
        "Usage: om-memory-system skills delete-turns [--yes]\n\nDelete every recorded turn. Proposals and saved skill versions stay."
      );
      return 0;
    } else {
      printError(`Unknown option ${flag}; use --help`);
      return 1;
    }
  }
  try {
    const { existsSync } = await import("node:fs");
    const { CONFIG, initConfig } = await import("../config.js");
    initConfig(process.cwd());
    const { SkillStore, skillsDbPath } = await import("../services/storage/skills/store.js");
    const { skillStoragePath } = await import("../services/skill-learning/skill-folders.js");
    const path = skillsDbPath(skillStoragePath(CONFIG));
    const store = new SkillStore(path);
    if (!yes) {
      print(`Recorded turns: ${await store.countTurns()}`);
      print("Run again with --yes to delete them. Proposals and saved skill versions stay.");
      return 0;
    }
    // init checks the schema version, so a file from a newer OMMS is never changed.
    if (existsSync(path)) await store.init();
    const deleted = await store.deleteAllTurns();
    print(`Deleted ${deleted} recorded turns. Proposals and saved skill versions stay.`);
    return 0;
  } catch (error) {
    printError(`Delete turns failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

export async function runSkillsCommand(
  argv: string[],
  print: Print = console.log,
  printError: Print = console.error
): Promise<number> {
  const [mode, ...rest] = argv;
  if (!mode || mode === "--help" || mode === "-h") {
    print(usage);
    return 0;
  }
  if (OPERATION_MODES.has(mode)) return runOperation(mode, rest, print, printError);
  if (mode === "record-past") {
    const { runSkillsRecordPast } = await import("./skills-record-past.js");
    return runSkillsRecordPast(rest, print, printError, printError);
  }
  if (mode === "delete-turns") return runDeleteTurns(rest, print, printError);
  printError(`Unknown skills mode: ${mode}\n\n${usage}`);
  return 1;
}
