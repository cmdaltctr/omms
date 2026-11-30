import { runLegacyTursoMigration } from "./legacy-migrator.js";
import { runStartupTagPrefixGate } from "../storage/maintenance/tag-prefix-migration.js";
import { tursoShardManager } from "./shard-manager.js";
import { resettable } from "./connection-manager.js";
import { spaceGeneration } from "../spaces/store-handles.js";
import { log } from "../logger.js";

let initPromise: Promise<void> | null = null;
let isReady = false;

export async function ensureTursoReady(): Promise<void> {
  if (isReady) return;
  if (initPromise) return initPromise;

  const gen = spaceGeneration();
  initPromise = (async () => {
    try {
      await runLegacyTursoMigration();
      if (spaceGeneration() !== gen) {
        throw new Error("Memory space changed during initialization");
      }
      // Gate every read/write on the one-time container tag prefix migration:
      // either the store is fully on omms_, or initialisation fails loudly
      // (no silent dual-prefix fallback). Skipped under
      // OMMS_SKIP_TAG_PREFIX_MIGRATION=1 (tests).
      await runStartupTagPrefixGate();
      const { shardPathMigrationService } =
        await import("../storage/maintenance/shard-path-migration-service.js");
      await shardPathMigrationService.recoverInterruptedSwap();
      await tursoShardManager.getAllShards("user", "");
      if (spaceGeneration() !== gen) {
        throw new Error("Memory space changed during initialization");
      }
      isReady = true;
    } catch (error) {
      initPromise = null;
      isReady = false;
      log("Turso ready gate failed", { error: String(error) }, "error");
      throw error;
    }
  })();

  return initPromise;
}

export function resetTursoReady(): void {
  isReady = false;
  initPromise = null;
}

resettable("turso-ready", null, resetTursoReady);
