import type { ImportLedgerRow, PiImportLedger } from "../services/storage/import-ledger.js";
import type { MemoryHost } from "../types/index.js";
import { HOST_IMPORTERS } from "./host-importers.js";
import type { ImportWindow } from "./importer.js";

/**
 * How a host finds a ledger row that already handled a unit. The default is
 * the exact key; host-specific overrides live on `HOST_IMPORTERS`.
 */
export type HandledLookup = (
  ledger: PiImportLedger,
  query: { key: string; sessionId: string; window: ImportWindow; readOnly: boolean }
) => Promise<ImportLedgerRow | null>;

export const exactKeyLookup: HandledLookup = (ledger, { key, readOnly }) =>
  readOnly ? ledger.peek(key) : ledger.get(key);

/** The lookup for a host, chosen once per import run. */
export function handledLookupFor(host: MemoryHost): HandledLookup {
  return HOST_IMPORTERS[host].handledLookup ?? exactKeyLookup;
}
