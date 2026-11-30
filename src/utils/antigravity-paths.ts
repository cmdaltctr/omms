import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Where Antigravity keeps its data. Pure path facts with no imports beyond
 * Node, so the host registry can read them without loading the reader.
 */

/**
 * The app data folders under the Gemini folder, one per Antigravity app. The history
 * import and the transcript path rule both use this closed list; a folder that only
 * starts with `antigravity` is not one of them.
 */
export const ANTIGRAVITY_APP_FOLDERS: readonly string[] = [
  "antigravity",
  "antigravity-cli",
  "antigravity-ide",
];

/** The Gemini folder that holds every Antigravity app data folder. */
export function defaultAntigravityRoot(): string {
  return join(homedir(), ".gemini");
}
