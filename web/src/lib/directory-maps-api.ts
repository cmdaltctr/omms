import { settingsRequest } from "$lib/settings-api";
import type { WebHost } from "$lib/host-label";
import {
  mergeAiSuggestions,
  NO_DIRECTORY,
  reviewDirectoryMaps,
  type DirectoryMapReview,
  type MapSuggestion,
  type SuggestedDirectory,
} from "$lib/directory-maps";
import type { MapDecision } from "$lib/external-api-settings";

export const AI_UNCONFIGURED_NOTICE =
  "AI fallback needs an external memory model in Settings. Local rules and manual choices are ready below.";
export const AI_FAILED_NOTICE =
  "AI fallback could not run. Local rules and manual choices are ready below.";

/** Reload the settings snapshot and directory maps view together. */
export function fetchDirectoryMapsRefresh<S, V>(): Promise<[S, V]> {
  return Promise.all([
    settingsRequest<S>("/api/settings"),
    settingsRequest<V>("/api/settings/import-maps"),
  ]);
}

/** Patch global settings with revision protection. */
export function patchDirectoryMapsSettings(edits: Record<string, unknown>, revision: string) {
  return settingsRequest("/api/settings", {
    method: "PATCH",
    body: JSON.stringify({ edits, revision }),
  });
}

/** Local review plus unmatched mappable paths eligible for AI fallback. */
export function localSmartResolve(
  rows: readonly SuggestedDirectory[],
  decisions: Readonly<Record<string, MapDecision>>
): { review: DirectoryMapReview; unmatched: string[] } {
  const review = reviewDirectoryMaps(rows, decisions);
  const unmatched = review.unmapped
    .map((row) => row.directory)
    .filter((dir) => dir !== NO_DIRECTORY && !decisions[dir]);
  return { review, unmatched };
}

/** Call the server's metadata-only AI fallback for rows left unmatched by local rules. */
export async function resolveWithAiFallback(
  host: WebHost,
  rows: readonly SuggestedDirectory[],
  decisions: Readonly<Record<string, MapDecision>>,
  local: { review: DirectoryMapReview; unmatched: string[] }
): Promise<{ review: DirectoryMapReview; aiNotice: string }> {
  try {
    const response = await settingsRequest<{
      suggestions?: Record<string, MapSuggestion>;
      skipped?: "disabled" | "unconfigured";
      error?: string;
    }>("/api/settings/import-maps/smart-resolve", {
      method: "POST",
      body: JSON.stringify({ host, unresolved: local.unmatched }),
    });
    const merged = mergeAiSuggestions(rows, response.suggestions ?? {});
    const aiNotice =
      response.skipped === "unconfigured"
        ? AI_UNCONFIGURED_NOTICE
        : response.error
          ? AI_FAILED_NOTICE
          : "";
    return { review: reviewDirectoryMaps(merged, decisions), aiNotice };
  } catch {
    return { review: local.review, aiNotice: AI_FAILED_NOTICE };
  }
}
