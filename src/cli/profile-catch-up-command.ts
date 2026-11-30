import { parseArgs } from "node:util";
import { redactSecrets } from "../utils/redact-secrets.js";

const usage = `Usage: om-memory-system profile-catch-up [options]

Analyse every prompt that waits for profile learning, in batches of 50.
Without --yes the command prints the counts and exits without model calls.

Options:
  --yes                     Start the run
  --dry-run                 Print the counts only
  --provider <type>         Provider type (default: saved memoryProvider)
  --model <id>              Model id (default: saved memoryModel)
  --api-url <url>           API URL (default: saved memoryApiUrl)
  --api-key-env <NAME>      Read the API key from this environment variable
  --help                    Show this help`;

type Flags = { yes: boolean; dryRun: boolean; help: boolean; model: Record<string, string> };

function parseFlags(argv: string[]): Flags {
  const { values } = parseArgs({
    args: argv,
    options: {
      yes: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      provider: { type: "string" },
      model: { type: "string" },
      "api-url": { type: "string" },
      "api-key-env": { type: "string" },
    },
    strict: true,
    allowPositionals: false,
  });
  const model: Record<string, string> = {};
  if (values.provider) model.provider = values.provider;
  if (values.model) model.model = values.model;
  if (values["api-url"]) model.apiUrl = values["api-url"];
  if (values["api-key-env"]) model.apiKeyEnv = values["api-key-env"];
  return { yes: values.yes, dryRun: values["dry-run"], help: values.help, model };
}

/** `om-memory-system profile-catch-up`: the same run as the Settings page button. */
export async function runProfileCatchUpCommand(
  argv: string[],
  print: (line: string) => void = console.log,
  printError?: (line: string) => void
): Promise<number> {
  const errorOut = printError ?? (print === console.log ? console.error : print);
  let flags: Flags;
  try {
    flags = parseFlags(argv);
  } catch (error) {
    errorOut(error instanceof Error ? error.message : String(error));
    return 1;
  }
  if (flags.help) {
    print(usage);
    return 0;
  }
  const { CONFIG, initConfig, initConfigWithLegacyMigration } = await import("../config.js");
  try {
    if (flags.dryRun || !flags.yes) initConfig(process.cwd());
    else initConfigWithLegacyMigration(process.cwd());
    const { previewCatchUp, CATCH_UP_BATCH_SIZE } = await import("../importer/profile-catch-up.js");
    const preview = await previewCatchUp();
    print(`Waiting prompts: ${preview.waiting}`);
    print(`Model calls: ${preview.calls} (batches of ${CATCH_UP_BATCH_SIZE})`);
    if (flags.dryRun) return 0;
    if (!flags.yes) {
      print("Run again with --yes to start.");
      return 0;
    }
    const { getTags } = await import("../services/tags.js");
    const user = getTags(process.cwd()).user;
    if (!user.userEmail) throw new Error("Profile learning needs a user email");
    const { selectImportModel } = await import("../importer/model-selection.js");
    const selected = selectImportModel(flags.model);
    print(`Profile model: ${selected.provider}/${selected.modelId}`);
    // A cold embedding service makes profile merging buffer findings (capped at 50 per type).
    // A backlog that needs no model call never merges, so it does not start the service.
    if (preview.calls > 0) {
      try {
        const { memoryClient } = await import("../services/client.js");
        await memoryClient.warmup();
      } catch (error) {
        print(
          `Embedding warm-up failed: ${error instanceof Error ? error.message : String(error)}. ` +
            "Profile findings may be held back until it works."
        );
      }
    }
    const { drainProfileBacklog } = await import("../importer/profile-backlog.js");
    const { catchUpLeaseHooks } = await import("../importer/profile-catch-up.js");
    const hooks = await catchUpLeaseHooks();
    const report = await drainProfileBacklog({
      beforeBatch: hooks.beforeBatch,
      afterBatch: hooks.afterBatch,
      user: { ...user, userEmail: user.userEmail },
      model: selected.profile,
      batchSize: CATCH_UP_BATCH_SIZE,
      onProgress: ({ batchesBuilt, remaining }) =>
        print(`Batches done: ${batchesBuilt}; prompts waiting: ${remaining}`),
    }).finally(() => hooks.release().catch(() => {}));
    print(`Batches done: ${report.batchesBuilt}; prompts waiting: ${report.remaining}`);
    if (report.superseded) {
      print("Stopped: a newer catch-up run took over.");
      return 0;
    }
    if (report.reason) {
      errorOut(`Stopped: ${report.reason}. Run the command again to continue.`);
      return 1;
    }
    return 0;
  } catch (error) {
    const key = flags.model.apiKeyEnv ? process.env[flags.model.apiKeyEnv] : undefined;
    const raw = error instanceof Error ? error.message : String(error);
    errorOut(`Profile catch-up failed: ${redactSecrets(raw, CONFIG, [key])}`);
    return 1;
  }
}
