import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SPACE_BACKUP_KIND, writeBackupManifest } from "../src/services/spaces/backup.js";
import { restoreBackup } from "../src/services/spaces/restore.js";
import { spaceFiles } from "../src/services/spaces/registry-store.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("space backup manifest security", () => {
  it("refuses path traversal entries before modifying any space", async () => {
    const root = mkdtempSync(join(tmpdir(), "omms-bk-sec-"));
    dirs.push(root);
    const files = spaceFiles(root);
    const victimDir = join(files.spacesRoot, "space-victim");
    mkdirSync(victimDir, { recursive: true });
    writeFileSync(join(victimDir, "metadata.db"), "victim-intact");

    const backupDir = join(files.backupsRoot, "space-evil-1");
    const targetOutside = join(files.backupsRoot, "space-victim");
    mkdirSync(backupDir, { recursive: true });
    mkdirSync(targetOutside, { recursive: true });
    const payload = Buffer.from("overwritten");
    writeFileSync(join(targetOutside, "metadata.db"), payload);

    writeBackupManifest(backupDir, {
      createdAt: new Date().toISOString(),
      kind: SPACE_BACKUP_KIND,
      spaceId: "space-evil",
      spaceName: "Evil",
      ommsVersion: "7.6.0",
      fileCount: 1,
      files: [
        {
          path: "../space-victim/metadata.db",
          size: payload.length,
          sha256: createHash("sha256").update(payload).digest("hex"),
        },
      ],
    });

    await expect(restoreBackup(files, backupDir)).rejects.toThrow();
    expect(readFileSync(join(victimDir, "metadata.db"), "utf8")).toBe("victim-intact");
    expect(existsSync(files.registryPath)).toBe(false);
  });

  it("refuses symlinks inside backup manifests", async () => {
    if (process.platform === "win32") return;
    const root = mkdtempSync(join(tmpdir(), "omms-bk-sym-"));
    dirs.push(root);
    const files = spaceFiles(root);
    const outside = join(root, "secret.txt");
    writeFileSync(outside, "top-secret");
    const backupDir = join(files.backupsRoot, "space-sym-1");
    mkdirSync(backupDir, { recursive: true });
    symlinkSync(outside, join(backupDir, "metadata.db"));

    writeBackupManifest(backupDir, {
      createdAt: new Date().toISOString(),
      kind: SPACE_BACKUP_KIND,
      spaceId: "space-sym",
      spaceName: "Sym",
      ommsVersion: "7.6.0",
      fileCount: 1,
      files: [
        {
          path: "metadata.db",
          size: 10,
          sha256: createHash("sha256").update("top-secret").digest("hex"),
        },
      ],
    });

    await expect(restoreBackup(files, backupDir)).rejects.toThrow(/symlink|file type|damaged/i);
  });
});
