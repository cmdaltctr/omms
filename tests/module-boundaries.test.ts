import { describe, expect, it } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { HOSTS } from "../src/shared/hosts.js";
import {
  HOST_SDK_SPECIFIER,
  crossings,
  localImports,
  srcRoot,
  staticImportClosure,
  tsFiles,
} from "./source-imports.js";

// Shared layers that must not name any host SDK.
const sharedAreas = ["core", "services", "types", "utils", "shared", "config.ts"];
// The importer keeps its Pi reader exception (pi-adapter-boundary), so only the OpenCode SDK is checked there.
const openCodeSdkSpecifier = /["'`]@opencode\//;
// The OpenCode host is its adapter folder plus the V2 plugin entry points.
const openCodeEntryAreas = ["v2", "plugin.ts"];

/** Reads each host folder under `src/adapters/` at run time, so a new host is checked too. */
function hostAreas(): Map<string, string[]> {
  const hosts = readdirSync(join(srcRoot, "adapters"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  return new Map(
    hosts.map((host) => [
      host,
      host === "opencode" ? [`adapters/${host}`, ...openCodeEntryAreas] : [`adapters/${host}`],
    ])
  );
}

function filesNaming(areas: string[], pattern: RegExp): string[] {
  return areas
    .flatMap(tsFiles)
    .filter((file) => pattern.test(readFileSync(join(srcRoot, file), "utf8")))
    .map((file) => `src/${file}`);
}

describe("module boundaries", () => {
  it("resolves the CLI's lazy import of the hook command", () => {
    // Guards the scanner itself: a scan that finds nothing would pass every check below.
    expect(localImports("cli/index.ts")).toContain("adapters/claude-code/hook-command.ts");
  });

  it("keeps host SDKs out of the shared layers", () => {
    expect(filesNaming(sharedAreas, HOST_SDK_SPECIFIER)).toEqual([]);
  });

  it("keeps the OpenCode SDK out of the importer", () => {
    expect(filesNaming(["importer"], openCodeSdkSpecifier)).toEqual([]);
  });

  it("keeps each host adapter out of every other host adapter", () => {
    const hosts = hostAreas();
    expect([...hosts.keys()]).toEqual(expect.arrayContaining([...HOSTS]));
    const offenders: string[] = [];
    for (const [host, areas] of hosts) {
      for (const [other, otherAreas] of hosts) {
        if (other !== host) offenders.push(...crossings(areas, otherAreas));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("lets only the OpenCode host import the V2 plugin and src/plugin.ts", () => {
    const openCodeHost = hostAreas().get("opencode")!;
    const outside = tsFiles(".").filter(
      (file) => !openCodeHost.some((area) => file === area || file.startsWith(`${area}/`))
    );
    expect(crossings(outside, openCodeEntryAreas)).toEqual([]);
  });

  it("keeps host adapters and entry points out of src/utils/ and src/config.ts", () => {
    // Guards the scan: an empty utils folder would pass the check below.
    expect(tsFiles("utils")).toContain("utils/backfill-model.ts");
    expect(crossings(["utils", "config.ts"], ["adapters", "v2", "plugin.ts"])).toEqual([]);
  });

  it("keeps src/shared/ a leaf that imports only itself and packages", () => {
    const offenders = tsFiles("shared").flatMap((file) =>
      localImports(file)
        .filter((target) => !target.startsWith("shared/"))
        .map((target) => `src/${file} -> src/${target}`)
    );
    expect(offenders).toEqual([]);
  });

  // The hook runs on every prompt, so it must start fast: no store, no embedding model (design decision 1).
  it("keeps the Antigravity hook client and command from loading the store, the memory client or embeddings at start-up", () => {
    const forbidden = (file: string) =>
      file.startsWith("services/turso/") ||
      file.startsWith("services/storage/") ||
      /^services\/client[.-]/.test(file) ||
      file.startsWith("services/embedding");
    const entries = ["adapters/antigravity/hook-client.ts", "adapters/antigravity/hook-command.ts"];
    for (const entry of entries) {
      const closure = staticImportClosure(entry);
      // Guards the scan: a closure that stops at the entry would pass the check below.
      expect(closure).toContain("core/hook-client-base.ts");
      expect(closure).toContain("adapters/antigravity/hook-client.ts");
      expect([entry, closure.filter(forbidden)]).toEqual([entry, []]);
    }
  });

  it("leaves the lazy imports of the Antigravity hook command out of the start-up closure", () => {
    const closure = staticImportClosure("adapters/antigravity/hook-command.ts");
    // The command loads the update and the logger with import(), so they are not start-up files.
    expect(closure).not.toContain("adapters/antigravity/plugin-self-update.ts");
    expect(closure).not.toContain("services/logger.ts");
  });
});
