/**
 * Single-turn contradiction guard and quote stripping for preference learning (D8).
 *
 * Pure logic with modes `full` and `strip` only.
 */

import type { PreferenceItem } from "./format.js";
import type { ModelItem } from "./lifecycle.js";

export type UserPreferencesGuardMode = "full" | "strip";

const QUOTED_XML_BLOCK =
  /<(issue|problem_statement|bug|error|traceback|quote)\b[^>]*>[\s\S]*?<\/\1>/gi;
const FENCE_OPEN = /^\s{0,3}(`{3,}|~{3,})/;

export const REVERSAL_CUE =
  /\b(?:stop|don't|do not|no longer|no more(?!\s+than\b)|never|drop|remove|exclude|leave out|forget|scratch|omit|skip|cease|quit|disable|turn off|revert|instead of|changed my mind|change my mind|not\s+(?:anymore|want|need|include|add|use|start|end))\b/i;

export const STOP_WORDS = new Set([
  "with",
  "from",
  "that",
  "this",
  "your",
  "into",
  "only",
  "each",
  "every",
  "when",
  "then",
  "than",
  "have",
  "been",
  "will",
  "should",
  "would",
  "could",
  "must",
  "make",
  "sure",
  "always",
  "include",
  "including",
  "line",
  "lines",
  "note",
  "section",
  "message",
  "messages",
  "final",
  "reply",
  "replies",
  "text",
  "code",
  "file",
  "files",
  "function",
  "method",
]);

/**
 * Strip pasted issue descriptions, fenced code (respecting fence length and
 * unclosed fences), and Markdown blockquotes (including lazy continuations).
 */
export function stripQuotedIssueText(text: string): string {
  const withoutXml = text.replace(QUOTED_XML_BLOCK, " ");
  const out: string[] = [];
  let fenceChar = "";
  let fenceLen = 0;
  let inQuoteParagraph = false;

  for (const line of withoutXml.split(/\r?\n/)) {
    if (fenceLen > 0) {
      if (new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`).test(line)) {
        fenceChar = "";
        fenceLen = 0;
      }
      continue;
    }
    const openMatch = FENCE_OPEN.exec(line);
    if (openMatch?.[1]) {
      fenceChar = openMatch[1][0] ?? "";
      fenceLen = openMatch[1].length;
      inQuoteParagraph = false;
      continue;
    }
    if (/^\s*>/.test(line)) {
      inQuoteParagraph = true;
      continue;
    }
    if (inQuoteParagraph) {
      if (line.trim() === "") inQuoteParagraph = false;
      continue;
    }
    out.push(line);
  }
  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function itemKeywords(text: string): string[] {
  const withoutRedacted = text.split("[REDACTED]").join(" ");
  const words = withoutRedacted.toLowerCase().match(/[a-z0-9_]{4,}/g) ?? [];
  return [...new Set(words.filter((w) => !STOP_WORDS.has(w)))];
}

/**
 * Drop spurious single-turn contradictions unless the user's unquoted prose
 * explicitly reverses a preference. Matches against live items only (`state !== "retired"`).
 */
export function guardContradictions(
  modelItems: ModelItem[],
  userTexts: string[],
  knownItems: PreferenceItem[] = []
): ModelItem[] {
  const proseUnits = userTexts
    .map((text) => stripQuotedIssueText(text).split("[REDACTED]").join(" "))
    .flatMap((text) => text.split(/(?<=[.!?\n])\s+/))
    .map((s) => s.trim())
    .filter(Boolean);
  const reversalUnits = proseUnits.filter((unit) => REVERSAL_CUE.test(unit));
  if (reversalUnits.length === 0) {
    return modelItems.filter((item) => !("contradicts" in item));
  }

  const liveItems = knownItems.filter((item) => item.state !== "retired");
  const byId = new Map(liveItems.map((item) => [item.id, item]));
  const matchesTarget = (target: PreferenceItem): boolean => {
    const keywords = itemKeywords(target.text);
    return (
      keywords.length > 0 &&
      reversalUnits.some((unit) => keywords.some((kw) => unit.toLowerCase().includes(kw)))
    );
  };
  const anyKnownNamed = liveItems.some(matchesTarget);
  return modelItems.filter((item) => {
    if (!("contradicts" in item)) return true;
    const target = byId.get(item.contradicts);
    if (!target || !anyKnownNamed) return true;
    return matchesTarget(target);
  });
}

export function filterReplyForGuardMode(
  mode: UserPreferencesGuardMode,
  modelItems: ModelItem[],
  userTexts: string[],
  knownItems: PreferenceItem[] = []
): ModelItem[] {
  return mode === "full" ? guardContradictions(modelItems, userTexts, knownItems) : modelItems;
}
