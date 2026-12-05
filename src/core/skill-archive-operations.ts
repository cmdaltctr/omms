import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { log } from "../services/logger.js";
import {
  archiveSkill,
  blockReasonMessage,
  deleteArchivedSkill,
  deleteIndexedSkill,
  findArchivedSkill,
  listArchivedSkills,
  previewSkillArchive,
  restoreArchivedEntry,
  restoreArchivedSkill,
  restoreBlock,
  type ArchivedSkillEntry,
  type SkillArchivePreview,
} from "../services/skill-learning/skill-archive.js";
import { realPathOrSelf } from "../services/skill-learning/skill-folders.js";
import { buildSkillIndex } from "../services/skill-learning/skill-index.js";
import { redactSecrets } from "../utils/redact-secrets.js";
import { reply, resolveSkillPath } from "./skill-operation-reply.js";
import type {
  SkillOperationArgs,
  SkillOperationResult,
  SkillOperationsDeps,
} from "./skill-operations.js";

/**
 * Archive, restore, delete and list-archived modes for `runSkillOperation`
 * (ADR-057, design.md decision 12). One code path shared by the web routes,
 * `om-memory-system skills` and the agent `skills` tool.
 */

const LINKS_WARNING = "Other tools that link to this folder lose this skill too.";
const RESTORE_LINKS_NOTE = "The links work again after a restore.";

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function formatDate(ms: number | null): string {
  return ms === null ? "archived by hand" : `archived ${new Date(ms).toISOString().slice(0, 10)}`;
}

function isReply(value: object): value is SkillOperationResult {
  return "code" in value;
}

function archivePreviewText(preview: SkillArchivePreview): string {
  const lines = [
    `Archive preview for ${preview.name}:`,
    `Folder: ${preview.display} (${plural(preview.files, "file")})`,
  ];
  if (preview.targetDisplay) lines.push(`Destination: ${preview.targetDisplay}`);
  if (preview.linkDisplays.length > 0) {
    lines.push(`Links: ${preview.linkDisplays.join(", ")}`);
    lines.push(`${LINKS_WARNING} ${RESTORE_LINKS_NOTE}`);
  }
  if (preview.blocked) {
    lines.push(`Cannot archive (${preview.blocked}): ${preview.blockedMessage}`);
  } else {
    lines.push("No files changed. Confirm with --yes (CLI) or confirm: true (tool) to archive.");
  }
  return lines.join("\n");
}

function deletePreviewText(
  name: string,
  display: string,
  files: number,
  linkDisplays: readonly string[],
  blocked: string | null,
  blockedMessage: string | null
): string {
  const lines = [
    `Delete preview for ${name} (cannot be undone):`,
    `Folder: ${display} (${plural(files, "file")})`,
  ];
  if (linkDisplays.length > 0) {
    lines.push(`Links: ${linkDisplays.join(", ")}`);
    lines.push(LINKS_WARNING);
  }
  if (blocked) {
    lines.push(`Cannot delete (${blocked}): ${blockedMessage}`);
  } else {
    lines.push(
      `No files changed. Confirm with --confirm ${name} (CLI) or confirm: "${name}" (tool) to delete permanently.`
    );
  }
  return lines.join("\n");
}

function archivedLine(entry: ArchivedSkillEntry): string {
  return `- ${entry.id}: ${entry.name} (was in ${entry.originalDisplay}, ${formatDate(entry.archivedAt)}, ${plural(entry.files, "file")})`;
}

export function archivedMode(deps: SkillOperationsDeps): SkillOperationResult {
  const home = deps.home ?? homedir();
  const archived = listArchivedSkills(deps.folders, home);
  const text =
    archived.length === 0
      ? "No archived skills."
      : ["Archived skills:", ...archived.map(archivedLine)].join("\n");
  return reply("archived", true, "ok", text, { archived });
}

export function archiveMode(
  args: SkillOperationArgs,
  deps: SkillOperationsDeps,
  now: number
): SkillOperationResult {
  const skill = args.skill?.trim();
  if (!skill) return reply("archive", false, "invalid-args", "Give skill (name or SKILL.md path).");
  const home = deps.home ?? homedir();
  const index = buildSkillIndex(deps.folders);
  const found = resolveSkillPath("archive", skill, index);
  if (isReply(found)) return found;

  const inspected = previewSkillArchive(found.path, deps.folders, index, home, true);
  if (!inspected.ok) return reply("archive", false, inspected.code, inspected.message);
  const { preview } = inspected;

  if (args.confirm !== true) {
    return reply("archive", true, "preview", archivePreviewText(preview), { preview });
  }
  if (preview.blocked) {
    return reply("archive", false, preview.blocked, preview.blockedMessage!, { preview });
  }
  const result = archiveSkill(found.path, deps.folders, index, { home, now });
  if (!result.ok) return reply("archive", false, result.code, result.message);
  const lines = [
    `Archived ${result.entry.name} to ${result.entry.archiveDisplay}.`,
    `Archive id: ${result.entry.id}`,
  ];
  if (result.entry.linkDisplays.length > 0) {
    lines.push(`${LINKS_WARNING} ${RESTORE_LINKS_NOTE}`);
  }
  return reply("archive", true, "archived", lines.join("\n"), { entry: result.entry });
}

export function restoreMode(
  args: SkillOperationArgs,
  deps: SkillOperationsDeps
): SkillOperationResult {
  const id = args.id?.trim();
  if (!id) return reply("restore", false, "invalid-args", "Give the archive id.");
  const home = deps.home ?? homedir();
  const result = restoreArchivedSkill(id, deps.folders, { home });
  if (!result.ok) return reply("restore", false, result.code, result.message);
  return reply(
    "restore",
    true,
    "restored",
    `Restored ${result.entry.name} to ${result.entry.originalDisplay}.`,
    { entry: result.entry }
  );
}

/** One skill Restore all could not put back, and why. */
interface RestoreRefusal {
  name: string;
  id: string;
  code: string;
  message: string;
}

/**
 * Restore all: every archived skill in the watched folders goes back to its
 * original folder, whether Archive, Archive all or Auto archive moved it. Without
 * `confirm: true` it previews and changes nothing. One refusal never stops the rest.
 */
export function restoreAllMode(
  args: SkillOperationArgs,
  deps: SkillOperationsDeps
): SkillOperationResult {
  const home = deps.home ?? homedir();
  const entries = listArchivedSkills(deps.folders, home);
  if (entries.length === 0) {
    return reply("restore-all", true, "none", "No archived skill to restore.", { restored: 0 });
  }
  if (args.confirm !== true) {
    const refused: RestoreRefusal[] = [];
    const skills = [];
    // Two archives of one folder: confirm restores the first and refuses the next.
    const claimed = new Set<string>();
    for (const entry of entries) {
      const target = restoreTargetKey(entry);
      const code =
        restoreBlock(entry, deps.folders) ?? (claimed.has(target) ? "target-exists" : null);
      if (code) refused.push(refusal(entry, code, blockReasonMessage(code)));
      else {
        claimed.add(target);
        skills.push({ name: entry.name, id: entry.id, target: entry.originalDisplay });
      }
    }
    const lines = [
      `Restore all preview: ${skills.length} skills go back to their folders.`,
      ...skills.map((s) => `- ${s.name} -> ${s.target}`),
      ...refusalList("Cannot restore", refused),
      "No files changed. Confirm with --yes (CLI) or confirm: true (tool) to restore.",
    ];
    return reply("restore-all", true, "preview", lines.join("\n"), { skills, refused });
  }
  const restored: ArchivedSkillEntry[] = [];
  const refused: RestoreRefusal[] = [];
  for (const entry of entries) {
    // A thrown move error becomes this skill's refusal; the rest still go back.
    try {
      const result = restoreArchivedEntry(entry, deps.folders, { home });
      if (result.ok) restored.push(result.entry);
      else refused.push(refusal(entry, result.code, result.message));
    } catch (error) {
      try {
        log(
          "skills restore-all: restore failed",
          { code: "error", name: (error as Error)?.name },
          "warn"
        );
      } catch {
        // A log that cannot be written must not stop the other restores.
      }
      const raw = error instanceof Error ? error.message : String(error);
      refused.push(refusal(entry, "error", redactSecrets(raw)));
    }
  }
  const lines = [
    `Restored ${restored.length} skills.`,
    ...restored.map((e) => `- ${e.name} -> ${e.originalDisplay}`),
    ...refusalList("Not restored", refused),
  ];
  return reply("restore-all", true, "restored", lines.join("\n"), {
    restored: restored.length,
    refused,
  });
}

/** The folder a restore writes, through the real parent, so a linked parent matches too. */
function restoreTargetKey(entry: ArchivedSkillEntry): string {
  const target = resolve(entry.originalPath);
  return join(realPathOrSelf(dirname(target)), basename(target));
}

const refusal = (entry: ArchivedSkillEntry, code: string, message: string): RestoreRefusal => ({
  name: entry.name,
  id: entry.id,
  code,
  message,
});

const refusalList = (heading: string, refused: readonly RestoreRefusal[]): string[] =>
  refused.length === 0
    ? []
    : [`${heading} (${refused.length}):`, ...refused.map((r) => `- ${r.name}: ${r.message}`)];

function deleteArchivedTarget(
  entry: ArchivedSkillEntry,
  confirm: boolean | string | undefined,
  deps: SkillOperationsDeps,
  home: string
): SkillOperationResult {
  const preview = {
    name: entry.name,
    indexedPath: null,
    realPath: entry.archivePath,
    display: entry.archiveDisplay,
    homeFolder: entry.homeFolder,
    homeDisplay: entry.homeDisplay,
    targetDisplay: null,
    files: entry.files,
    bytes: entry.bytes,
    links: entry.links,
    linkDisplays: entry.linkDisplays,
    blocked: null,
    blockedMessage: null,
    archived: true,
    id: entry.id,
  };
  if (confirm === undefined || confirm === false || confirm === "") {
    return reply(
      "delete",
      true,
      "preview",
      deletePreviewText(
        entry.name,
        entry.archiveDisplay,
        entry.files,
        entry.linkDisplays,
        null,
        null
      ),
      { preview }
    );
  }
  if (typeof confirm !== "string" || confirm !== entry.name) {
    return reply(
      "delete",
      false,
      "confirm-mismatch",
      blockReasonMessage("confirm-mismatch", entry.name),
      { preview }
    );
  }
  const result = deleteArchivedSkill(entry.id, confirm, deps.folders, { home });
  if (!result.ok) return reply("delete", false, result.code, result.message);
  return reply(
    "delete",
    true,
    "deleted",
    `Deleted archived skill ${result.entry.name} (${result.entry.archiveDisplay}).`,
    { entry: result.entry }
  );
}

export function deleteMode(
  args: SkillOperationArgs,
  deps: SkillOperationsDeps
): SkillOperationResult {
  const home = deps.home ?? homedir();
  const id = args.id?.trim();
  const skill = args.skill?.trim();
  if (!id && !skill) {
    return reply("delete", false, "invalid-args", "Give skill (name or path) or archive id.");
  }

  if (id) {
    const archived = findArchivedSkill(id, deps.folders, home);
    if (!archived) return reply("delete", false, "not-found", blockReasonMessage("not-found"));
    return deleteArchivedTarget(archived, args.confirm, deps, home);
  }

  const maybeArchived = findArchivedSkill(skill!, deps.folders, home);
  if (maybeArchived) {
    return deleteArchivedTarget(maybeArchived, args.confirm, deps, home);
  }

  const index = buildSkillIndex(deps.folders);
  const found = resolveSkillPath("delete", skill!, index);
  if (isReply(found)) return found;

  const inspected = previewSkillArchive(found.path, deps.folders, index, home, false);
  if (!inspected.ok) return reply("delete", false, inspected.code, inspected.message);
  const { preview } = inspected;

  if (args.confirm === undefined || args.confirm === false || args.confirm === "") {
    return reply(
      "delete",
      true,
      "preview",
      deletePreviewText(
        preview.name,
        preview.display,
        preview.files,
        preview.linkDisplays,
        preview.blocked,
        preview.blockedMessage
      ),
      { preview: { ...preview, archived: false } }
    );
  }
  if (preview.blocked) {
    return reply("delete", false, preview.blocked, preview.blockedMessage!, { preview });
  }
  if (typeof args.confirm !== "string" || args.confirm !== preview.name) {
    return reply(
      "delete",
      false,
      "confirm-mismatch",
      blockReasonMessage("confirm-mismatch", preview.name),
      { preview }
    );
  }
  const result = deleteIndexedSkill(found.path, args.confirm, deps.folders, index, { home });
  if (!result.ok) return reply("delete", false, result.code, result.message);
  return reply(
    "delete",
    true,
    "deleted",
    `Deleted ${result.preview.name} (${result.preview.display}).`,
    { preview: result.preview }
  );
}
