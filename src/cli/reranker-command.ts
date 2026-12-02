import { resolve } from "node:path";
import { parseArgs } from "node:util";

/**
 * `om-memory-system reranker suggest-cutoff [--save]`: calibrate a score cutoff
 * using the saved global reranker settings and fixed calibration samples.
 * Config and HTTP helpers load lazily so `--help` stays fast and never writes
 * the config directory.
 */

export interface RerankerCommandIO {
  cwd?: string;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
  fetchImpl?: typeof fetch;
}

export const rerankerCommandUsage = `Usage: om-memory-system reranker <subcommand> [options]

Subcommands:
  suggest-cutoff [--save]   Run the fixed calibration set against the global
                            reranker settings and suggest a score cutoff

Options:
  --save                    Write the suggested cutoff to rerankerMinScore in
                            the global config when the samples separate
  --directory <path>        Project directory (default: the working directory)
  --help, -h                Show this help`;

interface ParsedRerankerCommand {
  help: boolean;
  save: boolean;
  directory?: string;
}

function parseRerankerArgs(argv: string[]): ParsedRerankerCommand {
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h") {
    return { help: true, save: false };
  }
  const [subcommand, ...rest] = argv;
  if (subcommand !== "suggest-cutoff") {
    throw new Error(`Unknown reranker subcommand "${subcommand}".`);
  }
  const { values } = parseArgs({
    args: rest,
    options: {
      save: { type: "boolean", default: false },
      directory: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  return {
    help: values.help,
    save: values.save,
    directory: values.directory,
  };
}

function plainRerankFailure(error: unknown, code: string | undefined, status?: number): string {
  if (code === "reranker_timeout") {
    return "Reranker cutoff suggestion failed: the reranker server timed out.";
  }
  if (code === "reranker_http_error") {
    return `Reranker cutoff suggestion failed: the reranker server returned HTTP ${status ?? "error"}.`;
  }
  if (code === "reranker_invalid_reply") {
    return "Reranker cutoff suggestion failed: the reranker server returned an invalid reply.";
  }
  if (code === "reranker_unreachable") {
    return "Reranker cutoff suggestion failed: could not reach the reranker server.";
  }
  return error instanceof Error ? error.message : String(error);
}

function formatScore(score: number): string {
  const value = score === 0 ? 0 : score;
  const fixed = value.toFixed(2);
  return Number(fixed) === value ? (fixed === "-0.00" ? "0.00" : fixed) : String(value);
}

/** Run `om-memory-system reranker ...` and return the process exit code. */
export async function runRerankerCommand(
  argv: string[],
  io: RerankerCommandIO = {}
): Promise<number> {
  const stdout = io.stdout ?? ((text: string) => console.log(text));
  const stderr = io.stderr ?? ((text: string) => console.error(text));

  let parsed: ParsedRerankerCommand;
  try {
    parsed = parseRerankerArgs(argv);
  } catch (error) {
    stderr(`${error instanceof Error ? error.message : String(error)}\n\n${rerankerCommandUsage}`);
    return 1;
  }
  if (parsed.help) {
    stdout(rerankerCommandUsage);
    return 0;
  }

  const directory = resolve(io.cwd ?? process.cwd(), parsed.directory ?? ".");
  const [{ readGlobalConfigRevision, writeGlobalConfigKeys }, { CONFIG, initConfig }] =
    await Promise.all([import("../config-writer.js"), import("../config.js")]);
  // Capture the disk revision before reading settings so concurrent edits conflict instead of saving stale cutoffs.
  const configRevision = readGlobalConfigRevision();
  initConfig(directory);

  const missing: string[] = [];
  if (!CONFIG.rerankerApiUrl) missing.push("rerankerApiUrl");
  if (!CONFIG.rerankerModel) missing.push("rerankerModel");
  if (missing.length > 0) {
    stderr(`Reranker is not configured: missing ${missing.join(" and ")} in global config.`);
    return 1;
  }

  const [{ RerankError, rerankSettingsFor }, { runRerankerCutoffSuggestion }, { redactSecrets }] =
    await Promise.all([
      import("../services/reranker.js"),
      import("../services/reranker-cutoff.js"),
      import("../utils/redact-secrets.js"),
    ]);

  const settings = rerankSettingsFor(CONFIG, true);
  if (!settings) {
    stderr(
      "Reranker is not configured: missing rerankerApiUrl and rerankerModel in global config."
    );
    return 1;
  }

  try {
    const suggestion = await runRerankerCutoffSuggestion(settings, io.fetchImpl);
    const lines = [
      `Lowest matching score: ${suggestion.lowestMatch}`,
      `Highest non-matching score: ${suggestion.highestNonMatch}`,
    ];
    if (suggestion.suggested === null) {
      lines.push("This reranker does not separate the samples; the cutoff is best left empty.");
    } else {
      lines.push(`Suggested cutoff: ${formatScore(suggestion.suggested)}`);
      if (parsed.save) {
        await writeGlobalConfigKeys({ rerankerMinScore: suggestion.suggested }, configRevision);
        lines.push(`Saved rerankerMinScore: ${suggestion.suggested}`);
      }
    }
    stdout(lines.join("\n"));
    return 0;
  } catch (error) {
    const code = error instanceof RerankError ? error.code : undefined;
    const status = error instanceof RerankError ? error.status : undefined;
    const message = plainRerankFailure(error, code, status);
    stderr(redactSecrets(message, CONFIG));
    return 1;
  }
}
