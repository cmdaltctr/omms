import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { translateSettings } from "../src/lib/i18n/settings.ts";
import { translations } from "../src/lib/i18n/translations.ts";

const skills = join(import.meta.dir, "../src/lib/components/skills");
const files = [
  "ArchiveAllDialog.tsx",
  "AutoArchiveDialog.tsx",
  "AutoArchiveGroupCard.tsx",
  "BulkArchiveButtons.tsx",
  "BulkArchiveParts.tsx",
  "BulkResultSummary.tsx",
  "RestoreAllDialog.tsx",
].map((name) => join(skills, name));
files.push(join(import.meta.dir, "../src/lib/skills-bulk-archive.ts"));

// A UI message in these files is a double-quoted literal that starts with a capital letter
// or a {slot}. Imports and class names start in lower case.
const messages = new Set<string>();
for (const file of files) {
  for (const match of readFileSync(file, "utf8").matchAll(/"((?:[^"\\\n]|\\.)+)"/g)) {
    const text = match[1]!;
    // Keyboard key names such as "ArrowLeft" are code, not messages.
    if (/^(Arrow(Left|Right|Up|Down)|Home|End)$/.test(text)) continue;
    if (/^[A-Z{]/.test(text) && /[a-z]/.test(text)) messages.add(text);
  }
}

describe("Archive all and Auto archive messages", () => {
  it("finds the messages to check", () => {
    expect(messages.size).toBeGreaterThan(30);
    expect(messages.has("Fix the group names first.")).toBe(true);
  });

  it("has a Chinese and an Arabic text for every message", () => {
    const missing = [...messages].filter(
      (text) => translateSettings(text, "zh") === text || translateSettings(text, "ar") === text
    );
    expect(missing).toEqual([]);
  });

  it("has Chinese and Arabic text for the two explanation panels", () => {
    for (const key of ["help-archive-all", "help-auto-archive"]) {
      const english = (translations.en as Record<string, string>)[key]!;
      for (const language of ["zh", "ar"] as const) {
        const text = (translations[language] as Record<string, string>)[key];
        expect(text).toBeTruthy();
        expect(text).not.toBe(english);
      }
    }
  });
});
