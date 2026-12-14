#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { redactSecrets } from "../utils/redact-secrets.js";
import {
  historyImportUsage,
  importNeedsModel,
  parseHistoryImportArgs,
  type HistoryImportArgs,
  type ImportHost,
} from "../importer/import-args.js";
import { HOST_INFO, HOSTS } from "../shared/hosts.js";

const COMMANDS = new Map<string, ImportHost>(
  HOSTS.map((host) => [`import-${HOST_INFO[host].commandName}-history`, host])
);

const usage = `Usage: om-memory-system <command> [options]

Commands:
  setup [--yes] [--dry-run] Add OMMS to OpenCode, Pi, Claude Code and Antigravity on this computer
  doctor [--json] [--skip-model-test]
                            Check the OMMS install and print a fix for each problem
  import-opencode-history   Import OpenCode history into omms
  import-pi-history         Import Pi history into omms
  import-claude-history     Import Claude Code history into omms
  import-antigravity-history  Import Antigravity history into omms
  web                       Start the web app in the foreground
  web install|uninstall|status  Manage the web app login item
  web update                Update the global install and restart the web app
  memory <mode> [options]   Search, add, list, or forget memories (run with --help)
  space <action> [name]     List, create, switch, or archive memory spaces (run with --help)
  skills <mode> [options]   List skills, review proposals, archive or lock skills, record or delete turns (run with --help)
  reranker suggest-cutoff [--save]
                            Suggest or save a reranker score cutoff (run with --help)
  profile-catch-up          Analyse every prompt waiting for profile learning (run with --help)
  profile-normalise-categories  Preview or confirm profile category renames (run with --help)
  profile-cleanup-categories    Group category names by meaning; preview, apply or undo (run with --help)
  preferences [--json]      Print the active space's learned user preferences (read-only)
  claude-hook <event>       Run a Claude Code hook (used by the Claude Code plugin)
  antigravity-hook <event>  Run an Antigravity hook (used by the Antigravity plugin)
  antigravity-mcp           Run the Antigravity MCP stdio server (used by the Antigravity plugin)
  antigravity-statusline    Print the Antigravity CLI status line (used by agy statusLine)

Options:
  --version, -v             Print the installed version

Import commands take the same options; run one with --help to see them.
Inside a session, /memory-import-opencode-history and /memory-import-pi-history
use that session's model instead of an API key. import-claude-history and
import-antigravity-history always use the external API or --provider, --api-url,
and --api-key-env.`;

export function parseImportArgs(argv: string[]): { host: ImportHost; args: HistoryImportArgs } {
  const [command, ...rest] = argv;
  const host = command ? COMMANDS.get(command) : undefined;
  if (!host) {
    throw new Error(
      "Expected import-opencode-history, import-pi-history, import-claude-history, or import-antigravity-history; use --help"
    );
  }
  const args = parseHistoryImportArgs(rest, { host, surface: "cli" });
  if (!args.help && args.errors.length > 0) throw new Error(args.errors.join("; "));
  return { host, args };
}

export async function runCli(argv: string[]): Promise<number> {
  // An older copy runs the newest recorded copy instead; otherwise it records itself.
  const { handOffOrRegister } = await import("../services/runtime-handoff.js");
  const handedOff = await handOffOrRegister(argv);
  if (handedOff !== null) return handedOff;
  if (argv[0] === "--version" || argv[0] === "-v") {
    const { packageVersion } = await import("../services/package-version.js");
    console.log(packageVersion());
    return 0;
  }
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h") {
    console.log(usage);
    return 0;
  }
  if (argv[0] === "claude-hook") {
    const origStdoutWrite = process.stdout.write.bind(process.stdout);
    const origConsoleLog = console.log;
    console.log = console.error;
    (process.stdout as { write: typeof process.stdout.write }).write = ((...args: unknown[]) =>
      (process.stderr.write as (...a: unknown[]) => boolean)(
        ...args
      )) as typeof process.stdout.write;
    try {
      const { runClaudeHookCommand } = await import("../adapters/claude-code/hook-command.js");
      await runClaudeHookCommand(argv.slice(1), {
        writeStdout: (text: string) => {
          origStdoutWrite(text);
        },
      });
    } finally {
      console.log = origConsoleLog;
      (process.stdout as { write: typeof process.stdout.write }).write = origStdoutWrite;
    }
    // An idle fetch connection could keep the hook alive past its Claude Code timeout.
    process.exit(0);
  }
  if (argv[0] === "antigravity-hook") {
    const origStdoutWrite = process.stdout.write.bind(process.stdout);
    const origConsoleLog = console.log;
    console.log = console.error;
    (process.stdout as { write: typeof process.stdout.write }).write = ((...args: unknown[]) =>
      (process.stderr.write as (...a: unknown[]) => boolean)(
        ...args
      )) as typeof process.stdout.write;
    try {
      const { runAntigravityHookCommand } = await import("../adapters/antigravity/hook-command.js");
      await runAntigravityHookCommand(argv.slice(1), {
        writeStdout: (text: string) => {
          origStdoutWrite(text);
        },
      });
    } finally {
      console.log = origConsoleLog;
      (process.stdout as { write: typeof process.stdout.write }).write = origStdoutWrite;
    }
    // An idle fetch connection could keep the hook alive past its Antigravity timeout.
    process.exit(0);
  }
  if (argv[0] === "antigravity-mcp") {
    const origStdoutWrite = process.stdout.write.bind(process.stdout);
    const origConsoleLog = console.log;
    console.log = console.error;
    (process.stdout as { write: typeof process.stdout.write }).write = ((...args: unknown[]) =>
      (process.stderr.write as (...a: unknown[]) => boolean)(
        ...args
      )) as typeof process.stdout.write;
    try {
      const { runAntigravityMcpCommand } = await import("../adapters/antigravity/mcp-server.js");
      return await runAntigravityMcpCommand({
        writeStdout: (text: string) => {
          origStdoutWrite(text);
        },
      });
    } finally {
      console.log = origConsoleLog;
      (process.stdout as { write: typeof process.stdout.write }).write = origStdoutWrite;
    }
  }
  if (argv[0] === "antigravity-statusline") {
    const origStdoutWrite = process.stdout.write.bind(process.stdout);
    const origConsoleLog = console.log;
    console.log = console.error;
    (process.stdout as { write: typeof process.stdout.write }).write = ((...args: unknown[]) =>
      (process.stderr.write as (...a: unknown[]) => boolean)(
        ...args
      )) as typeof process.stdout.write;
    try {
      const { runAntigravityStatuslineCommand } =
        await import("../adapters/antigravity/statusline.js");
      await runAntigravityStatuslineCommand({
        writeStdout: (text: string) => {
          origStdoutWrite(text);
        },
      });
    } finally {
      console.log = origConsoleLog;
      (process.stdout as { write: typeof process.stdout.write }).write = origStdoutWrite;
    }
    // An idle fetch connection could keep the status line alive past its Antigravity timeout.
    process.exit(0);
  }
  if (argv[0] === "setup") {
    const { productionSetupDeps, runSetupCommand } = await import("./setup-command.js");
    return await runSetupCommand(argv.slice(1), await productionSetupDeps());
  }
  if (argv[0] === "doctor") {
    const { productionDoctorDeps, runDoctorCommand } = await import("./doctor-command.js");
    return await runDoctorCommand(
      argv.slice(1),
      await productionDoctorDeps(argv.includes("--json"))
    );
  }
  if (argv[0] === "memory") {
    const { runMemoryCommand } = await import("./memory-command.js");
    return await runMemoryCommand(argv.slice(1));
  }
  if (argv[0] === "space") {
    const { runSpaceCommand } = await import("./space-command.js");
    return await runSpaceCommand(argv.slice(1));
  }
  if (argv[0] === "skills") {
    const { runSkillsCommand } = await import("./skills-command.js");
    return await runSkillsCommand(argv.slice(1));
  }
  if (argv[0] === "reranker") {
    const { runRerankerCommand } = await import("./reranker-command.js");
    return await runRerankerCommand(argv.slice(1));
  }
  if (argv[0] === "profile-catch-up") {
    const { runProfileCatchUpCommand } = await import("./profile-catch-up-command.js");
    return await runProfileCatchUpCommand(argv.slice(1));
  }
  if (argv[0] === "profile-normalise-categories") {
    const { runProfileNormaliseCategoriesCommand } =
      await import("./profile-normalise-categories-command.js");
    return await runProfileNormaliseCategoriesCommand(argv.slice(1));
  }
  if (argv[0] === "profile-cleanup-categories") {
    const { runProfileCleanupCategoriesCommand } =
      await import("./profile-cleanup-categories-command.js");
    return await runProfileCleanupCategoriesCommand(argv.slice(1));
  }
  if (argv[0] === "preferences") {
    const origConsoleLog = console.log;
    console.log = console.error;
    try {
      const { runPreferencesCommand } = await import("./preferences-command.js");
      return await runPreferencesCommand(argv.slice(1), {
        stdout: (text) => origConsoleLog(text),
        stderr: (text) => console.error(text),
      });
    } finally {
      console.log = origConsoleLog;
    }
  }
  if (argv[0] === "web") {
    try {
      const { runWebCommand } = await import("./web-command.js");
      return await runWebCommand(argv.slice(1));
    } catch (error) {
      const { CONFIG } = await import("../config.js").catch(() => ({ CONFIG: undefined }));
      const raw = error instanceof Error ? error.message : String(error);
      console.error(`OMMS web command failed: ${redactSecrets(raw, CONFIG)}`);
      return 1;
    }
  }
  const apiKeyEnv =
    argv.find((_, index) => argv[index - 1] === "--api-key-env") ??
    argv.find((value) => value.startsWith("--api-key-env="))?.slice("--api-key-env=".length);
  try {
    const { host, args } = parseImportArgs(argv);
    if (args.help) {
      console.log(historyImportUsage(host, "cli"));
      return 0;
    }
    const { initConfig, initConfigWithLegacyMigration } = await import("../config.js");
    if (args.dryRun) initConfig(process.cwd());
    else initConfigWithLegacyMigration(process.cwd());
    let models = {};
    let model: string | undefined;
    if (importNeedsModel(args)) {
      const { selectImportModel } = await import("../importer/model-selection.js");
      const selected = selectImportModel({
        provider: args.provider,
        model: args.model,
        apiUrl: args.apiUrl,
        apiKeyEnv: args.apiKeyEnv,
      });
      models = {
        ...(!args.skipMemories ? { capture: selected.capture } : {}),
        ...(!args.skipProfile ? { profile: selected.profile } : {}),
      };
      model = `${selected.provider}/${selected.modelId}`;
      console.log(`Import model: ${model}`);
    }
    // Profile merging buffers findings (capped at 50 per type) while the embedding service is
    // cold, and a profile-only import never embeds through the memory store. Warm it first.
    if (!args.dryRun && !args.skipProfile) {
      try {
        const { memoryClient } = await import("../services/client.js");
        await memoryClient.warmup();
      } catch (error) {
        console.warn(
          `Embedding warm-up failed: ${error instanceof Error ? error.message : String(error)}. ` +
            "Profile findings may be held back until it works."
        );
      }
    }
    const { formatHistoryImportReport, historyImportFailed, runHistoryImport } =
      await import("../importer/run-import.js");
    const report = await runHistoryImport(host, args, {
      cwd: process.cwd(),
      models,
      track: { surface: "cli" },
    });
    console.log(formatHistoryImportReport(host, report, model));
    return historyImportFailed(report) ? 1 : 0;
  } catch (error) {
    const { CONFIG } = await import("../config.js").catch(() => ({ CONFIG: undefined }));
    const raw = error instanceof Error ? error.message : String(error);
    const extra = apiKeyEnv ? process.env[apiKeyEnv] : undefined;
    console.error(`Import failed: ${redactSecrets(raw, CONFIG, [extra])}`);
    return 1;
  }
}

function isDirectRun(): boolean {
  if (!process.argv[1]) return false;
  try {
    // Resolve symlinks: npm/npx expose the bin through node_modules/.bin links,
    // so comparing the raw argv[1] against the module URL would never match.
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  runCli(process.argv.slice(2))
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch(async (error: unknown) => {
      const { CONFIG } = await import("../config.js").catch(() => ({ CONFIG: undefined }));
      const raw = error instanceof Error ? error.message : String(error);
      console.error(`OMMS failed: ${redactSecrets(raw, CONFIG)}`);
      process.exitCode = 1;
    });
}
