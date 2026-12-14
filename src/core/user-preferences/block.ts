/**
 * Confirmed-item selection, `<user-preferences>` block formatting and SHA-256
 * fingerprinting.
 */

import { createHash } from "node:crypto";
import type { PreferenceItem, PreferencesFile } from "./format.js";

export const USER_PREFERENCES_TAG = "user-preferences";
export const USER_PREFERENCES_INTRO =
  "The user stated these standing preferences in earlier sessions. Follow them unless the current request says otherwise.";

export interface SelectedPreferencesBlock {
  ids: string[];
  text: string;
  estTokens: number;
  fingerprint: string;
}

function formatInjectionBlock(texts: string[]): string {
  return [
    `<${USER_PREFERENCES_TAG}>`,
    USER_PREFERENCES_INTRO,
    ...texts.map((text) => `- ${text}`),
    `</${USER_PREFERENCES_TAG}>`,
  ].join("\n");
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function fingerprintPreferenceBlock(text: string): string {
  if (text.length === 0) return "";
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Select confirmed items in file order, stopping before the whole block's token
 * estimate exceeds `budgetTokens` (break-not-skip).
 */
export function selectForInjection(
  file: PreferencesFile,
  budgetTokens: number
): SelectedPreferencesBlock {
  const chosen: PreferenceItem[] = [];
  for (const item of file.items) {
    if (item.state !== "confirmed") continue;
    const trial = formatInjectionBlock([...chosen, item].map((c) => c.text));
    if (estimateTokens(trial) > budgetTokens) break;
    chosen.push(item);
  }
  if (chosen.length === 0) {
    return { ids: [], text: "", estTokens: 0, fingerprint: "" };
  }
  const text = formatInjectionBlock(chosen.map((item) => item.text));
  return {
    ids: chosen.map((item) => item.id),
    text,
    estTokens: estimateTokens(text),
    fingerprint: fingerprintPreferenceBlock(text),
  };
}
