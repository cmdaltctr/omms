import { parseArgs } from "node:util";
import type { ImportHost } from "../importer/import-args.js";
import type { GroupImportJob } from "../importer/web-import-group.js";
import { hostLabelList } from "../shared/hosts.js";
import { redactSecrets } from "../utils/redact-secrets.js";

export const RECORD_PAST_USAGE = `Usage: om-memory-system skills record-past [options]

Record past turns from every set-up host's history (${hostLabelList(", ")}),
all projects, with no date limit. It calls no model and is safe to run again.
Without --yes the command prints the counts and records nothing.

Options:
  --yes                     Start the run
  --dry-run                 Print the counts only
  --help                    Show this help`;

type Print = (line: string) => void;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function hostLines(job: GroupImportJob, dryRun: boolean, label: (host: ImportHost) => string) {
  return job.hosts.map((child) => {
    const s = child.summary;
    const counts = !s
      ? "not run"
      : dryRun
        ? `${s.skillTurnsWouldRecord} to record, ${s.skillTurnsAlreadyRecorded} already recorded`
        : `${s.skillTurnsRecorded} recorded, ${s.skillTurnsAlreadyPresent} already present`;
    return `${label(child.host)}: ${counts}${child.error ? ` (${child.error})` : ""}`;
  });
}

/** `om-memory-system skills record-past`: the same grouped run as the web page. */
export async function runSkillsRecordPast(
  argv: string[],
  print: Print = console.log,
  progress: Print = console.error,
  printError: Print = console.error
): Promise<number> {
  let values: { yes: boolean; "dry-run": boolean; help: boolean };
  try {
    values = parseArgs({
      args: argv,
      options: {
        yes: { type: "boolean", default: false },
        "dry-run": { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
      strict: true,
      allowPositionals: false,
    }).values;
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).replace(
      /^Unknown option '([^']+)'/,
      "Unknown option $1"
    );
    printError(`${message}; use --help`);
    return 1;
  }
  if (values.help) {
    print(RECORD_PAST_USAGE);
    return 0;
  }
  const yes = values.yes;
  const dryRunFlag = values["dry-run"];
  const dryRun = dryRunFlag || !yes;
  const { CONFIG, initConfig, initConfigWithLegacyMigration } = await import("../config.js");
  try {
    if (dryRun) initConfig(process.cwd());
    else initConfigWithLegacyMigration(process.cwd());
    if (!CONFIG.skillLearning) {
      printError("Skill learning is off. Set skillLearning to true in the global config first.");
      return 1;
    }
    const [{ importReadiness }, { startRecordPastTurns }, { SettingsImportJobs }, { hostLabel }] =
      await Promise.all([
        import("../importer/import-readiness.js"),
        import("../importer/record-past-turns.js"),
        import("../importer/web-import-jobs.js"),
        import("../shared/hosts.js"),
      ]);
    const readiness = await importReadiness();
    const jobs = new SettingsImportJobs({ surface: "cli", readiness: async () => readiness });
    await startRecordPastTurns(jobs, process.cwd(), readiness, { dryRun });
    let job = jobs.current() as GroupImportJob;
    let shown = -1;
    while (job.state === "running" || job.state === "cancelling") {
      if (job.processed !== shown) {
        shown = job.processed;
        progress(`Reading past turns: ${job.processed}/${job.total}`);
      }
      await sleep(250);
      job = jobs.current() as GroupImportJob;
    }
    for (const line of hostLines(job, dryRun, hostLabel)) print(line);
    if (job.state !== "done") {
      printError(`Record past turns ${job.state}${job.error ? `: ${job.error}` : ""}`);
      return 1;
    }
    if (!dryRunFlag && !yes) print("Run again with --yes to start.");
    return 0;
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    printError(`Record past turns failed: ${redactSecrets(raw)}`);
    return 1;
  }
}
