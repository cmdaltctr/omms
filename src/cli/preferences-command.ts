import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { CONFIG_FILES, DATA_DIR } from "../config-paths.js";
import type { PreferenceItem } from "../core/user-preferences/format.js";
import { stripJsoncComments } from "../services/jsonc.js";
import { resolveDefaultStoragePath } from "../services/legacy-migration.js";
import { resolveUserPreferencesPaths } from "../services/user-preferences/paths.js";
import { readUserPreferencesSnapshot } from "../services/user-preferences/store.js";

/**
 * `om-memory-system preferences [--json]`: read-only view of the active memory
 * space's `user-preferences.md`. Avoids importing `src/config.ts` so running
 * the command never creates config templates, data folders or lock files.
 */

export const preferencesUsage = `Usage: om-memory-system preferences [--json]

Prints the active memory space's user-preferences.md path and items grouped by
state with their support counts. Read-only: changes no file.

Options:
  --json      Print one JSON object to standard output
  --help, -h  Show this help`;

export interface PreferencesCommandItem {
  id: string;
  text: string;
  support: number;
}

export interface PreferencesCommandJson {
  path: string;
  exists: boolean;
  spaceId: string;
  confirmed: PreferencesCommandItem[];
  candidates: PreferencesCommandItem[];
  retired: PreferencesCommandItem[];
}

export interface PreferencesCommandIO {
  home?: string;
  ommsDir?: string;
  globalConfig?: { storagePath?: string };
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
}

const CONFIG_PATHS_HOME = dirname(DATA_DIR);
const GLOBAL_CONFIG_REL_PATHS = CONFIG_FILES.map((candidate) =>
  relative(CONFIG_PATHS_HOME, candidate)
);

function globalConfigFilesForHome(home: string): string[] {
  if (home === CONFIG_PATHS_HOME) return [...CONFIG_FILES];
  return GLOBAL_CONFIG_REL_PATHS.map((relPath) => join(home, relPath));
}

export function expandHomePath(
  path: string,
  home: string,
  joinPath: (...paths: string[]) => string = join
): string {
  if (path.startsWith("~/") || path.startsWith("~\\")) return joinPath(home, path.slice(2));
  if (path === "~") return home;
  return path;
}

/** Read only `storagePath` from the first existing global config file, without writing anything. */
function readGlobalStoragePath(home: string, stderr: (text: string) => void): string {
  const fallback = resolveDefaultStoragePath(home);
  const configPath = globalConfigFilesForHome(home).find((candidate) => existsSync(candidate));
  if (!configPath) return fallback;
  try {
    const raw = readFileSync(configPath, "utf8");
    const parsed = JSON.parse(stripJsoncComments(raw)) as { storagePath?: unknown };
    if (parsed && typeof parsed === "object" && typeof parsed.storagePath === "string") {
      const trimmed = parsed.storagePath.trim();
      if (trimmed) return expandHomePath(trimmed, home);
    }
  } catch {
    stderr("Warning: could not parse global config; using default storage path.");
  }
  return fallback;
}

function toOutputItem(item: PreferenceItem): PreferencesCommandItem {
  return { id: item.id, text: item.text, support: item.support };
}

function formatItem(item: PreferencesCommandItem): string {
  const unit = item.support === 1 ? "session" : "sessions";
  return `  - [${item.id}] ${item.text} (support: ${item.support} ${unit})`;
}

function formatSection(title: string, items: PreferencesCommandItem[]): string[] {
  if (items.length === 0) return [`${title} (0):`, "  (none)"];
  return [`${title} (${items.length}):`, ...items.map(formatItem)];
}

export function formatPreferencesText(data: PreferencesCommandJson): string {
  const header = data.exists ? `File: ${data.path}` : `File: ${data.path} (not created yet)`;
  return [
    header,
    "",
    ...formatSection("Confirmed", data.confirmed),
    "",
    ...formatSection("Candidates", data.candidates),
    "",
    ...formatSection("Retired", data.retired),
  ].join("\n");
}

/** Run `om-memory-system preferences [--json]` and return the process exit code. */
export async function runPreferencesCommand(
  argv: string[],
  io: PreferencesCommandIO = {}
): Promise<number> {
  const origConsoleLog = console.log;
  const stdout = io.stdout ?? ((text: string) => origConsoleLog(text));
  const stderr = io.stderr ?? ((text: string) => console.error(text));

  let values: { json: boolean; help: boolean };
  try {
    values = parseArgs({
      args: argv,
      options: {
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
      strict: true,
      allowPositionals: false,
    }).values;
  } catch (error) {
    stderr(`${error instanceof Error ? error.message : String(error)}\n\n${preferencesUsage}`);
    return 1;
  }

  if (values.help) {
    stdout(preferencesUsage);
    return 0;
  }

  // Keep stdout clean for the command payload (especially with `--json`).
  console.log = (...args: unknown[]) => stderr(args.map(String).join(" "));
  try {
    const home = io.home ?? homedir();
    const ommsDir = io.ommsDir ?? join(home, ".omms");
    const storagePath = io.globalConfig?.storagePath
      ? expandHomePath(io.globalConfig.storagePath, home)
      : readGlobalStoragePath(home, stderr);

    const paths = resolveUserPreferencesPaths({
      ommsDir,
      globalConfig: { storagePath },
    });
    const snapshot = readUserPreferencesSnapshot(paths);

    const payload: PreferencesCommandJson = {
      path: paths.preferencesPath,
      exists: snapshot.hasPreferencesFile,
      spaceId: paths.spaceId,
      confirmed: snapshot.file.items.filter((item) => item.state === "confirmed").map(toOutputItem),
      candidates: snapshot.file.items
        .filter((item) => item.state === "candidate")
        .map(toOutputItem),
      retired: snapshot.file.items.filter((item) => item.state === "retired").map(toOutputItem),
    };

    stdout(values.json ? JSON.stringify(payload, null, 2) : formatPreferencesText(payload));
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    stderr(`Failed to read user preferences: ${message}`);
    return 1;
  } finally {
    console.log = origConsoleLog;
  }
}
