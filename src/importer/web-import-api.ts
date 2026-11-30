/**
 * The import pieces the web server loads for the Settings page, behind one
 * dynamic import so the server's boundary with the importer stays small.
 */
export { importReadiness } from "./import-readiness.js";
export { browseImportSources, validateImportSource } from "./import-sources.js";
export { listImportSessions, validateSessionListRequest } from "./import-sessions.js";
export { opencodeSnapshots, sweepOrphanSnapshots } from "./opencode-snapshot.js";
export { stopStandaloneOpencodeReads } from "./opencode-standalone-models.js";
export { BackfillControls } from "./backfill-controls.js";
export {
  directoryMapsView,
  existingKnownProjectsMeta,
  readStoreProjects,
  type KnownProject,
} from "./map-suggestions.js";
export { MAX_AI_UNRESOLVED, suggestMapTargetsWithAi } from "./map-suggestion-ai.js";
export { testExternalApi } from "./external-api-test.js";
export { catchUpState, pauseCatchUp, previewCatchUp, startCatchUp } from "./profile-catch-up.js";

import { importReadiness } from "./import-readiness.js";
import { startRecordPastTurns } from "./record-past-turns.js";
import type { SettingsImportJobs } from "./web-import-jobs.js";

/** Start Record past turns in the web app's import job slot. */
export async function startRecordPast(jobs: () => Promise<SettingsImportJobs>, cwd: string) {
  return startRecordPastTurns(await jobs(), cwd, await importReadiness());
}
