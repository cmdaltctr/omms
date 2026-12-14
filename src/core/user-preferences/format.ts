/**
 * Pure parser and renderer for `user-preferences.md`.
 *
 * No file access and no `CONFIG` import so core, services and the web routes
 * share one grammar.
 */

export type PreferenceState = "confirmed" | "candidate" | "retired";

export interface PreferenceItem {
  id: string;
  text: string;
  state: PreferenceState;
  support: number;
}

export interface PreferencesFile {
  /** Every item in file order. Rendering groups them by state and preserves order within each section. */
  items: PreferenceItem[];
}

const SECTION_TITLES: Record<PreferenceState, string> = {
  confirmed: "Confirmed",
  candidate: "Candidates",
  retired: "Retired",
};
const STATE_ORDER: PreferenceState[] = ["confirmed", "candidate", "retired"];
const HEADER = [
  "# User preferences",
  "",
  "Preferences learned from what you wrote. Edit or delete any line.",
  'Only the items under "Confirmed" are sent to the agent.',
];
const ITEM_LINE = /^\s*[-*]\s+(?:\[(p\d+)\]\s*)?(.*?)\s*(?:\(support:\s*(\d+)\s*sessions?\))?\s*$/i;

export function idNumber(id: string): number {
  const match = /^p(\d+)$/i.exec(id);
  return match?.[1] ? Number(match[1]) : 0;
}

export function nextFreeNumber(ids: Iterable<string>): number {
  let max = 0;
  for (const id of ids) max = Math.max(max, idNumber(id));
  return max + 1;
}

/**
 * Parse a `user-preferences.md` document. Lines outside the three sections and
 * lines that are not list items are ignored. A line without an id gets the next
 * free id, skipping `usedIds` from the evidence log so a new line never inherits
 * evidence from an item deleted by hand. When an id appears twice, the first line
 * keeps it.
 */
export function parsePreferences(
  markdown: string,
  usedIds: Iterable<string> = []
): PreferencesFile {
  const parsed: Array<{ id?: string; text: string; state: PreferenceState; support: number }> = [];
  let state: PreferenceState | undefined;

  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading?.[1]) {
      const title = heading[1].toLowerCase();
      state = STATE_ORDER.find((s) => SECTION_TITLES[s].toLowerCase() === title);
      continue;
    }
    if (!state) continue;
    const match = ITEM_LINE.exec(line);
    const text = match?.[2]?.trim();
    if (!match || !text) continue;
    parsed.push({
      id: match[1]?.toLowerCase(),
      text,
      state,
      support: match[3] ? Number(match[3]) : 0,
    });
  }

  // A duplicated id keeps its first line; later copies count as lines without an id.
  const seen = new Set<string>();
  for (const item of parsed) {
    if (item.id && seen.has(item.id)) item.id = undefined;
    if (item.id) seen.add(item.id);
  }
  let next = nextFreeNumber([...seen, ...usedIds]);
  return {
    items: parsed.map((item) => ({ ...item, id: item.id ?? `p${next++}` })),
  };
}

function formatItemLine(item: PreferenceItem): string {
  const unit = item.support === 1 ? "session" : "sessions";
  return `- [${item.id}] ${item.text} (support: ${item.support} ${unit})`;
}

export function renderPreferences(file: PreferencesFile): string {
  const lines = [...HEADER];
  for (const state of STATE_ORDER) {
    lines.push("", `## ${SECTION_TITLES[state]}`);
    const items = file.items.filter((item) => item.state === state);
    if (items.length > 0) lines.push("", ...items.map(formatItemLine));
  }
  return `${lines.join("\n")}\n`;
}
