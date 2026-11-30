import { beginManualImport } from "./manual-import-guard.js";
import type { HistoryImportArgs, ImportHost } from "./import-args.js";
import {
  formatHistoryImportReport,
  runHistoryImport,
  summarizeHistoryImportReport,
  type HistoryImportModels,
} from "./run-import.js";
import { memoryClient } from "../services/client.js";
import { log } from "../services/logger.js";

export interface SessionHistoryImportRun {
  host: ImportHost;
  hostLabel: string;
  commandName: string;
  cwd: string;
  parsed: HistoryImportArgs;
  models: HistoryImportModels;
  modelLabel?: string;
  notify?: (message: string) => void;
}

/** Shared runner for OpenCode and Pi interactive `/memory-import-*` slash commands. */
export async function executeSessionHistoryImport(input: SessionHistoryImportRun): Promise<string> {
  const { host, hostLabel, commandName, cwd, parsed, models, modelLabel, notify } = input;
  const endManualImport = beginManualImport(host);
  try {
    if (!parsed.dryRun) {
      try {
        await memoryClient.warmup();
      } catch (error) {
        log(`${hostLabel} import: memory warmup failed`, { error: String(error) }, "error");
      }
    }

    let lastProgress = 0;
    const report = await runHistoryImport(host, parsed, {
      cwd,
      models,
      track: { surface: "slash" },
      onProgress: (processed, total, promptPreview) => {
        if (processed - lastProgress >= 25 || processed === total) {
          lastProgress = processed;
          notify?.(`${hostLabel} import: ${processed}/${total} units (${promptPreview})`);
        }
      },
    });
    log(`${hostLabel} history import report`, summarizeHistoryImportReport(report));
    return formatHistoryImportReport(host, report, modelLabel);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`${hostLabel} history import failed`, { error: message }, "error");
    return `${commandName} failed: ${message}`;
  } finally {
    endManualImport();
  }
}
