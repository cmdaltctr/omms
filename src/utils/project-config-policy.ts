/**
 * Explicit allowlist of configuration keys a project config file may override.
 * Everything else (web server bind/port/auth/tokens, remote provider endpoints,
 * reranker, memorisation, backfill, folder overrides, retention/deletion, and
 * unknown keys) stays global-only so untrusted repositories cannot hijack the
 * global server or exfiltrate data.
 */
export const PROJECT_CONFIG_ALLOWLIST: ReadonlySet<string> = new Set([
  "storagePath",
  "userEmailOverride",
  "userNameOverride",
  "memory",
  "embeddingModel",
  "embeddingDimensions",
  "embeddingUseTaskPrefixes",
  "similarityThreshold",
  "maxMemories",
  "keywordBoost",
  "keywordMode",
  "retrievalMaxTokens",
  "injectProfile",
  "containerTagPrefix",
  "autoCaptureEnabled",
  "autoCaptureMaxIterations",
  "autoCaptureIterationTimeout",
  "autoCaptureMaxRetries",
  "autoCaptureMaxContextBytes",
  "autoCaptureLanguage",
  "memoryModel",
  "memoryTemperature",
  "memoryExtraParams",
  "opencodeProvider",
  "opencodeModel",
  "piProvider",
  "piModel",
  "aiSessionRetentionDays",
  "captureTrace",
  "captureAttemptRetentionDays",
  "skillLearning",
  "userPreferences",
  "visibleRecall",
  "openingContext",
  "subagentMemory",
  "maxVectorsPerShard",
  "deduplicationEnabled",
  "deduplicationSimilarityThreshold",
  "userProfileAnalysisInterval",
  "userProfileMaxContextBytes",
  "userProfileInjectPreferences",
  "userProfileInjectPatterns",
  "userProfileInjectWorkflows",
  "userProfileConfidenceDecayDays",
  "userProfileChangelogRetentionCount",
  "userProfileEmbeddingThresholdSameCat",
  "userProfileEmbeddingThresholdSameCatWeak",
  "userProfileEmbeddingThresholdCrossCat",
  "userProfileEmbeddingThresholdCrossCatWeak",
  "userProfileCentroidDriftThreshold",
  "userProfileEmbeddingMinDescriptionLength",
  "userProfileMinEvidenceForRetention",
  "userProfileStaleDays",
  "userProfileWorkflowStaleDays",
  "showAutoCaptureToasts",
  "showErrorToasts",
  "compaction",
  "chatMessage",
]);

/** Keep only allowlisted keys on `overrides`; report any stripped key via `onBlocked`. */
export function filterProjectConfigOverrides<T extends Record<string, unknown>>(
  overrides: T,
  onBlocked?: (key: string) => void
): T {
  for (const key of Object.keys(overrides)) {
    if (!PROJECT_CONFIG_ALLOWLIST.has(key)) {
      delete overrides[key];
      onBlocked?.(key);
    }
  }
  return overrides;
}

/** Keep only `false` on off-only project switches; report an ignored `true`. */
export function applyOffOnlyProjectSwitches(
  project: Record<string, unknown>,
  overrides: Record<string, unknown>,
  keys: readonly string[],
  onIgnoredTurnOn: (key: string) => void
): void {
  for (const key of keys) {
    if (project[key] === true) onIgnoredTurnOn(key);
    if (project[key] !== false) delete overrides[key];
  }
}
