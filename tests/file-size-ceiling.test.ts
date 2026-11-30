import { describe, expect, it } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const repoRoot = join(import.meta.dir, "..");
const CEILING = 500;

// Translation tables are data, so splitting them adds nothing.
const exemptPrefixes = ["web/src/lib/i18n/"];

// Files already over the ceiling, with their line count when the rule began.
// A file here may shrink but not grow. Delete its entry when it reaches the
// ceiling or is removed; the stale-entry check below fails until you do.
const overCeilingBaseline: Record<string, number> = {
  "src/config.ts": 903,
  "src/services/turso/legacy-migrator.ts": 657,
  "src/services/turso/shard-manager.ts": 621,
  "web/src/lib/components/explorer/AppSidebar.tsx": 560,
  "src/services/storage/maintenance/tag-prefix-migration.ts": 559,
  "src/services/ai/providers/openai-chat-completion.ts": 547,
  "src/services/storage/maintenance/shard-path-migration-service.ts": 508,
};

function sourceFiles(dir: string): string[] {
  const entries = readdirSync(join(repoRoot, dir), { recursive: true }) as string[];
  return entries
    .map((entry) => `${dir}/${entry.split("\\").join("/")}`)
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts"));
}

function lineCount(path: string): number {
  const text = readFileSync(join(repoRoot, path), "utf8");
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

const lineCounts = new Map<string, number>();
for (const path of [...sourceFiles("src"), ...sourceFiles("web/src")]) {
  if (exemptPrefixes.some((prefix) => path.startsWith(prefix))) continue;
  lineCounts.set(path, lineCount(path));
}

describe("file size ceiling", () => {
  it("scans the source tree", () => {
    // Guards the scanner itself: a scan that finds nothing would pass every check below.
    expect(lineCounts.size).toBeGreaterThan(200);
  });

  it(`keeps new files at ${CEILING} lines or fewer`, () => {
    const offenders = [...lineCounts]
      .filter(([path, lines]) => lines > CEILING && !(path in overCeilingBaseline))
      .map(([path, lines]) => `${path}: ${lines} lines`);
    expect(offenders).toEqual([]);
  });

  it("does not let a file over the ceiling grow", () => {
    const grown = Object.entries(overCeilingBaseline)
      .filter(([path, allowed]) => (lineCounts.get(path) ?? 0) > allowed)
      .map(([path, allowed]) => `${path}: ${lineCounts.get(path)} lines, allowed ${allowed}`);
    expect(grown).toEqual([]);
  });

  it("drops baseline entries for files that are gone or now within the ceiling", () => {
    const stale = Object.keys(overCeilingBaseline).filter(
      (path) => (lineCounts.get(path) ?? 0) <= CEILING
    );
    expect(stale).toEqual([]);
  });

  it("tightens baseline entries whenever a file shrinks", () => {
    const shrunk = Object.entries(overCeilingBaseline)
      .filter(([path, allowed]) => {
        const lines = lineCounts.get(path) ?? 0;
        return lines > CEILING && lines < allowed;
      })
      .map(([path, allowed]) => `${path}: shrank to ${lineCounts.get(path)} from ${allowed}`);
    expect(shrunk).toEqual([]);
  });
});
