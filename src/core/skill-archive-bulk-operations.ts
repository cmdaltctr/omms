import { join } from "node:path";
import { log } from "../services/logger.js";
import { ARCHIVED_FOLDER_NAME } from "../services/skill-learning/archive-rule.js";
import {
  checkGroupTarget,
  GROUP_NAME_MAX,
  validateGroupName,
} from "../services/skill-learning/skill-archive-groups.js";
import {
  groupByName,
  groupBySimilarity,
  type EmbedFn,
  type GroupingMethod,
} from "../services/skill-learning/skill-grouping.js";
import { buildSkillIndex, type SkillIndexEntry } from "../services/skill-learning/skill-index.js";
import { lockSkill, unlockSkill } from "../services/storage/skills/locks.js";
import { SkillStoreError } from "../services/storage/skills/store.js";
import { redactSecrets } from "../utils/redact-secrets.js";
import {
  CONFIRM_LINE,
  NO_EMBED_REASON,
  URL_USERINFO,
  confirmedReply,
  inspect,
  isCandidate,
  isRefList,
  isReply,
  loadScope,
  moveAll,
  previewSet,
  recheck,
  refusalLines,
  resolveRefs,
  row,
  type BulkArchiveGroup,
  type BulkResult,
  type Candidate,
  type Scope,
} from "./skill-archive-bulk-shared.js";
import { reply, resolveSkillPath } from "./skill-operation-reply.js";
import type {
  SkillOperationArgs,
  SkillOperationResult,
  SkillOperationsDeps,
} from "./skill-operations.js";

export type {
  BulkArchiveArgs,
  BulkArchiveGroup,
  BulkRefusal,
  BulkResult,
  BulkSkillRef,
  BulkSkillRow,
} from "./skill-archive-bulk-shared.js";

/**
 * Archive all, Auto archive, lock and unlock modes for `runSkillOperation`
 * (design.md decision 5). Without `confirm` both bulk modes return a preview and
 * move nothing. With it they read unused and locks again and move each skill
 * through the single-skill `archiveSkill`; one refusal never stops the rest.
 */

export async function archiveAllMode(
  args: SkillOperationArgs,
  deps: SkillOperationsDeps,
  now: number
): Promise<SkillOperationResult> {
  if (args.skills !== undefined && !isRefList(args.skills)) {
    return reply(
      "archive-all",
      false,
      "invalid-args",
      "skills must be a list of skill names or paths."
    );
  }
  const scope = await loadScope("archive-all", args, deps, now);
  if (isReply(scope)) return scope;

  if (args.confirm !== true) {
    const { movable, refused, locked } = previewSet(deps, scope);
    const skills = movable.map((c) => row(c, scope.homeDir));
    const lines = [
      `Archive all preview: ${skills.length} skills move to archived/<name>/.`,
      ...skills.map((s) => `- ${s.name} -> ${s.target}`),
      ...refusalLines(refused, locked),
      CONFIRM_LINE,
    ];
    return reply("archive-all", true, "preview", lines.join("\n"), { skills, locked, refused });
  }

  const { matched, missing } = args.skills
    ? resolveRefs(args.skills, scope)
    : {
        matched: scope.entries.filter((e) => scope.unused.get(e.path)?.locked === false),
        missing: [],
      };
  const results = [...(await moveAll(matched, deps, scope, now, new Set())), ...missing];
  return confirmedReply("archive-all", results);
}

/** Wraps `embed` so the real failure reaches the log, never the reply. */
function loggedEmbed(embed: EmbedFn): EmbedFn {
  return async (texts) => {
    try {
      return await embed(texts);
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      const message = redactSecrets(raw).replace(URL_USERINFO, "$1[redacted]@").slice(0, 300);
      log("skills auto-archive: embed failed", { code: "embed-failed", message }, "warn");
      throw error;
    }
  };
}

/** `name`, or `name-2`, `name-3`, ... when another group or an archived skill entry holds it. */
function freeGroupName(name: string, homes: string[], taken: Set<string>): string {
  let candidate = name;
  const clashes = (n: string) =>
    taken.has(n) || homes.some((h) => !checkGroupTarget(join(h, ARCHIVED_FOLDER_NAME), n).ok);
  for (let n = 2; clashes(candidate); n++) {
    const suffix = `-${n}`;
    candidate = name.slice(0, GROUP_NAME_MAX - suffix.length).replace(/-+$/, "") + suffix;
  }
  taken.add(candidate);
  return candidate;
}

async function autoArchivePreview(
  deps: SkillOperationsDeps,
  scope: Scope,
  method: GroupingMethod
): Promise<SkillOperationResult> {
  const { movable, refused, locked } = previewSet(deps, scope);
  const byName = new Map<string, Candidate[]>();
  for (const c of movable) byName.set(c.entry.name, [...(byName.get(c.entry.name) ?? []), c]);
  const skills = [...byName.keys()].map((name) => ({
    name,
    description: scope.unused.get(byName.get(name)![0]!.entry.path)?.description ?? "",
  }));
  const grouping =
    method === "name"
      ? groupByName(skills)
      : deps.embed
        ? await groupBySimilarity(skills, loggedEmbed(deps.embed))
        : groupByName(skills, NO_EMBED_REASON);

  const taken = new Set(grouping.groups.map((g) => g.name));
  const groups = grouping.groups.map((g) => {
    const members = g.skills.flatMap((n) => byName.get(n) ?? []);
    taken.delete(g.name);
    const name = freeGroupName(g.name, [...new Set(members.map((m) => m.home))], taken);
    return { name, skills: members.map((m) => row(m, scope.homeDir, name)) };
  });
  const flat = grouping.flat.flatMap((n) => byName.get(n) ?? []).map((c) => row(c, scope.homeDir));

  const label = grouping.method === "similarity" ? "by similarity" : "by name";
  const lines = [`Auto archive preview (${label}):`];
  if (grouping.fallbackReason) lines.push(grouping.fallbackReason);
  for (const g of groups) {
    lines.push(
      `Group ${g.name} (${g.skills.length}):`,
      ...g.skills.map((s) => `- ${s.name} -> ${s.target}`)
    );
  }
  if (flat.length > 0) {
    lines.push(
      `Without a group (${flat.length}):`,
      ...flat.map((s) => `- ${s.name} -> ${s.target}`)
    );
  }
  lines.push(...refusalLines(refused, locked), CONFIRM_LINE);
  return reply("auto-archive", true, "preview", lines.join("\n"), {
    method: grouping.method,
    ...(grouping.fallbackReason ? { fallbackReason: grouping.fallbackReason } : {}),
    groups,
    flat,
    locked,
    refused,
  });
}

function isGroupList(value: unknown): value is BulkArchiveGroup[] {
  return (
    Array.isArray(value) &&
    value.every(
      (g) =>
        typeof g === "object" &&
        g !== null &&
        typeof (g as { name?: unknown }).name === "string" &&
        isRefList((g as { skills?: unknown }).skills)
    )
  );
}

async function autoArchiveConfirm(
  args: SkillOperationArgs,
  deps: SkillOperationsDeps,
  scope: Scope,
  now: number,
  groups: BulkArchiveGroup[]
): Promise<SkillOperationResult> {
  const results: BulkResult[] = [];
  const planned: Array<{ name: string; entries: SkillIndexEntry[]; movable: Candidate[] }> = [];
  const claimed = new Set<string>();
  // The skills of a group that can move: used or locked ones and archive blockers (such as an
  // outside symlink) do not count.
  const movableOf = async (entries: SkillIndexEntry[]) => {
    const movable: Candidate[] = [];
    for (const entry of entries) {
      if ((await recheck(entry, deps, scope)) !== null) continue;
      const inspected = inspect(entry, deps, scope);
      if (isCandidate(inspected)) movable.push(inspected);
    }
    return movable;
  };
  for (const group of groups) {
    const { matched, missing } = resolveRefs(group.skills, scope);
    results.push(...missing.map((m) => ({ ...m, group: group.name })));
    // Claiming each path as it is read also drops a skill listed twice, so it counts once.
    const entries: SkillIndexEntry[] = [];
    for (const e of matched) {
      if (claimed.has(e.path)) continue;
      claimed.add(e.path);
      entries.push(e);
    }
    planned.push({ name: group.name, entries, movable: await movableOf(entries) });
  }
  // A group with fewer than two skills that can move is no group: its skills go flat.
  const real = planned.filter((g) => g.movable.length >= 2);

  const done = new Set<string>();
  for (const group of real) {
    // A group whose archive folder is now taken is refused alone; the other groups still move.
    const blocked = group.movable
      .map((c) => checkGroupTarget(join(c.home, ARCHIVED_FOLDER_NAME), group.name))
      .find((t) => !t.ok);
    if (blocked && !blocked.ok) {
      for (const c of group.movable) {
        done.add(c.entry.path);
        results.push({
          name: c.entry.name,
          path: c.entry.path,
          code: blocked.code,
          message: blocked.message,
          group: group.name,
        });
      }
    }
    results.push(...(await moveAll(group.entries, deps, scope, now, done, group.name)));
  }
  const lone = planned.filter((g) => !real.includes(g)).flatMap((g) => g.entries);
  results.push(...(await moveAll(lone, deps, scope, now, done)));
  if (args.skills) {
    const { matched, missing } = resolveRefs(args.skills, scope);
    const moved = await moveAll(matched, deps, scope, now, done);
    results.push(...moved, ...missing.filter((m) => !results.some((r) => r.name === m.name)));
  } else {
    const rest = scope.entries.filter(
      (e) => scope.unused.get(e.path)?.locked === false && !claimed.has(e.path)
    );
    results.push(...(await moveAll(rest, deps, scope, now, done)));
  }
  return confirmedReply("auto-archive", results);
}

export async function autoArchiveMode(
  args: SkillOperationArgs,
  deps: SkillOperationsDeps,
  now: number
): Promise<SkillOperationResult> {
  const method = args.method ?? "similarity";
  if (method !== "similarity" && method !== "name") {
    return reply("auto-archive", false, "invalid-args", "method must be similarity or name.");
  }
  if (args.skills !== undefined && !isRefList(args.skills)) {
    return reply(
      "auto-archive",
      false,
      "invalid-args",
      "skills must be a list of skill names or paths."
    );
  }
  if (args.confirm === true) {
    if (args.groups === undefined) {
      return reply(
        "auto-archive",
        false,
        "groups-required",
        "Send the groups from the preview with confirm. Send an empty list to archive every skill without a group."
      );
    }
    if (!isGroupList(args.groups)) {
      return reply(
        "auto-archive",
        false,
        "invalid-args",
        "groups must be a list of { name, skills }."
      );
    }
    for (const group of args.groups) {
      const named = validateGroupName(group.name);
      if (!named.ok)
        return reply("auto-archive", false, named.code, `Group "${group.name}": ${named.message}`);
    }
  }
  const scope = await loadScope("auto-archive", args, deps, now);
  if (isReply(scope)) return scope;
  if (args.confirm !== true) return autoArchivePreview(deps, scope, method);
  return autoArchiveConfirm(args, deps, scope, now, args.groups!);
}

export async function lockMode(
  mode: "lock" | "unlock",
  args: SkillOperationArgs,
  deps: SkillOperationsDeps,
  now: number
): Promise<SkillOperationResult> {
  const skill = args.skill?.trim();
  if (!skill) return reply(mode, false, "invalid-args", "Give skill (name or SKILL.md path).");
  const index = buildSkillIndex(deps.folders);
  const found = resolveSkillPath(mode, skill, index);
  if (isReply(found)) return found;
  const entry = index.entries.find((e) => e.path === found.path);
  if (!entry) return reply(mode, false, "not-found", "No watched skill has this path.");
  try {
    if (mode === "lock") {
      await deps.store.init();
      await lockSkill(deps.store, entry.path, now);
    } else {
      // A missing skills.db holds no lock; do not create it.
      if (await deps.store.existingDb()) await deps.store.init();
      await unlockSkill(deps.store, entry.path);
    }
  } catch (error) {
    if (error instanceof SkillStoreError) return reply(mode, false, "read-only", error.message);
    throw error;
  }
  const text =
    mode === "lock"
      ? `Locked ${entry.name}. Archive all and Auto archive skip it.`
      : `Unlocked ${entry.name}.`;
  return reply(mode, true, "ok", text, {
    name: entry.name,
    path: entry.path,
    locked: mode === "lock",
  });
}
