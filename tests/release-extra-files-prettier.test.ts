import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * release-please rewrites each JSON file in `extra-files` with JSON.stringify,
 * which expands the short arrays and objects that Prettier keeps on one line.
 * Prettier must skip those files, or `format:check` fails on every release pull
 * request and blocks the release.
 */

const root = join(import.meta.dir, "..");

describe("release-please extra files", () => {
  it("lists every JSON file that release-please rewrites in .prettierignore", () => {
    const config = JSON.parse(readFileSync(join(root, "release-please-config.json"), "utf8"));
    const jsonFiles = Object.values(
      config.packages as Record<string, { "extra-files"?: { type: string; path: string }[] }>
    )
      .flatMap((pkg) => pkg["extra-files"] ?? [])
      .filter((file) => file.type === "json")
      .map((file) => file.path);
    const ignored = readFileSync(join(root, ".prettierignore"), "utf8")
      .split("\n")
      .map((line) => line.trim());

    expect(jsonFiles.length).toBeGreaterThan(0);
    expect(jsonFiles.filter((path) => !ignored.includes(path))).toEqual([]);
  });
});
