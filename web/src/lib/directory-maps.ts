import type { MapDecision, PathMap } from "$lib/external-api-settings";

/** The entry the server uses for sessions that recorded no directory. */
export const NO_DIRECTORY = "";

export type MapConfidence = "exact" | "name" | "guess";
export type IgnoreReason = "temporary" | "node_modules" | "app-data" | "skills" | "ai";
export type MapSuggestion =
  | {
      kind: "map";
      target: string;
      confidence: MapConfidence;
      source?: "local" | "ai";
      reason?: string;
    }
  | { kind: "ignore"; reason: IgnoreReason; source?: "local" | "ai"; detail?: string };
export type SuggestedDirectory = {
  directory: string;
  sessions: number;
  suggestion: MapSuggestion | null;
};
export type ReviewedMap = {
  from: string;
  to: string;
  sessions: number;
  confidence: MapConfidence;
  source?: "local" | "ai";
  reason?: string;
};
export type ReviewedIgnore = {
  directory: string;
  sessions: number;
  reason: IgnoreReason;
  source?: "local" | "ai";
  detail?: string;
};
export type UnresolvedAction = { kind: "map"; target: string } | { kind: "ignore" };
export type DirectoryMapReview = {
  maps: ReviewedMap[];
  ignores: ReviewedIgnore[];
  unmapped: SuggestedDirectory[];
};
export type UnresolvedGroup = {
  id: string;
  parent: string;
  /** Non-null when two or more sibling rows share a repository prefix. */
  prefix: string | null;
  rows: SuggestedDirectory[];
  sessions: number;
};

const WORKTREE_MARKER =
  /^(feat|fix|chore|refactor|docs|test|deps|exp\d*|v\d+|worktree|branch|pr|wip|hotfix|release|cleanup|worker)(-|$)/i;

function splitDir(path: string): { parent: string; name: string } {
  const clean = path.replace(/[\\/]+$/, "");
  const slash = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  if (slash < 0) return { parent: "", name: clean };
  return { parent: clean.slice(0, slash) || "/", name: clean.slice(slash + 1) };
}

function commonHyphenPrefix(names: readonly string[]): string | null {
  if (names.length < 2) return null;
  const parts = names.map((name) => name.split("-").filter(Boolean));
  let shared = 0;
  const first = parts[0]!;
  while (shared < first.length && parts.every((seg) => seg[shared] === first[shared])) {
    shared++;
  }
  if (shared === 0) return null;
  const prefix = first.slice(0, shared).join("-");
  if (shared >= 2) return prefix;
  const allWorktreeLike = parts.every((seg) => {
    const rest = seg.slice(shared).join("-");
    return !rest || WORKTREE_MARKER.test(rest);
  });
  return allWorktreeLike ? prefix : null;
}

/**
 * Group unmatched directories (excluding NO_DIRECTORY) into sibling worktree
 * families when two or more entries in the same parent share a qualifying
 * repository prefix. Sorted by combined session count descending, then path.
 */
export function groupUnresolvedFamilies(rows: readonly SuggestedDirectory[]): {
  groups: UnresolvedGroup[];
  noDirectory: SuggestedDirectory | null;
} {
  let noDirSessions = 0;
  let hasNoDir = false;
  const byParent = new Map<string, SuggestedDirectory[]>();
  for (const row of rows) {
    if (row.directory === NO_DIRECTORY) {
      hasNoDir = true;
      noDirSessions += row.sessions;
      continue;
    }
    const { parent } = splitDir(row.directory);
    byParent.set(parent, [...(byParent.get(parent) ?? []), row]);
  }
  const noDirectory: SuggestedDirectory | null = hasNoDir
    ? { directory: NO_DIRECTORY, sessions: noDirSessions, suggestion: null }
    : null;
  const groups: UnresolvedGroup[] = [];
  for (const [parent, siblings] of byParent) {
    const remaining = [...siblings].sort((a, b) => a.directory.localeCompare(b.directory));
    const used = new Set<number>();
    for (let i = 0; i < remaining.length; i++) {
      if (used.has(i)) continue;
      const seedName = splitDir(remaining[i]!.directory).name;
      const cluster = [i];
      for (let j = i + 1; j < remaining.length; j++) {
        if (used.has(j)) continue;
        const candidateName = splitDir(remaining[j]!.directory).name;
        const candidateNames = [
          ...cluster.map((idx) => splitDir(remaining[idx]!.directory).name),
          candidateName,
        ];
        if (commonHyphenPrefix([seedName, candidateName]) && commonHyphenPrefix(candidateNames)) {
          cluster.push(j);
        }
      }
      for (const idx of cluster) used.add(idx);
      const memberRows = cluster.map((idx) => remaining[idx]!);
      const prefix =
        memberRows.length >= 2
          ? commonHyphenPrefix(memberRows.map((row) => splitDir(row.directory).name))
          : null;
      groups.push({
        id: prefix ? `${parent}/${prefix}*` : memberRows[0]!.directory,
        parent,
        prefix,
        rows: memberRows.sort(
          (a, b) => b.sessions - a.sessions || a.directory.localeCompare(b.directory)
        ),
        sessions: memberRows.reduce((sum, row) => sum + row.sessions, 0),
      });
    }
  }
  groups.sort((a, b) => b.sessions - a.sessions || a.id.localeCompare(b.id));
  return { groups, noDirectory };
}

/** Merge on-demand AI fallback suggestions into rows that still have no local suggestion. */
export function mergeAiSuggestions(
  rows: readonly SuggestedDirectory[],
  aiSuggestions: Readonly<Record<string, MapSuggestion>>
): SuggestedDirectory[] {
  return rows.map((row) =>
    !row.suggestion && aiSuggestions[row.directory]
      ? { ...row, suggestion: aiSuggestions[row.directory]! }
      : row
  );
}

/** The target a row shows: the user's edit, else a suggested map target. */
export function rowTarget(row: SuggestedDirectory, decision?: MapDecision): string {
  if (decision) return decision.target;
  return row.suggestion?.kind === "map" ? row.suggestion.target : "";
}

/**
 * Build a host's review without changing drafts. An edited target counts as
 * exact; an explicitly cleared target stays unmapped.
 */
export function reviewDirectoryMaps(
  rows: readonly SuggestedDirectory[],
  decisions: Readonly<Record<string, MapDecision>>
): DirectoryMapReview {
  const maps = new Map<string, ReviewedMap>();
  const ignores = new Map<string, ReviewedIgnore>();
  const unmapped: SuggestedDirectory[] = [];
  for (const row of rows) {
    const decision = decisions[row.directory];
    const target = rowTarget(row, decision).trim();
    if (row.directory !== NO_DIRECTORY && target) {
      const fromSuggestion = !decision && row.suggestion?.kind === "map" ? row.suggestion : null;
      const confidence = fromSuggestion ? fromSuggestion.confidence : "exact";
      const previous = maps.get(row.directory);
      const sessions = (previous?.sessions ?? 0) + row.sessions;
      maps.set(row.directory, {
        from: row.directory,
        to: target,
        sessions,
        confidence,
        ...(fromSuggestion?.source ? { source: fromSuggestion.source } : {}),
        ...(fromSuggestion?.reason ? { reason: fromSuggestion.reason } : {}),
      });
    } else if (row.directory !== NO_DIRECTORY && !decision && row.suggestion?.kind === "ignore") {
      const previous = ignores.get(row.directory);
      const sessions = (previous?.sessions ?? 0) + row.sessions;
      ignores.set(row.directory, {
        directory: row.directory,
        sessions,
        reason: row.suggestion.reason,
        ...(row.suggestion.source ? { source: row.suggestion.source } : {}),
        ...(row.suggestion.detail ? { detail: row.suggestion.detail } : {}),
      });
    } else {
      unmapped.push({ ...row });
    }
  }
  return { maps: [...maps.values()], ignores: [...ignores.values()], unmapped };
}

/** The items ticked when the dialog opens: local exact/name maps and local ignore proposals. */
export function defaultTicks(review: DirectoryMapReview): Set<string> {
  return new Set([
    ...review.maps
      .filter((map) => map.confidence !== "guess" && map.source !== "ai")
      .map((map) => map.from),
    ...review.ignores.filter((item) => item.source !== "ai").map((item) => item.directory),
  ]);
}

/** Count maps and ignores that Confirm will save, including interactive No target choices. */
export function countConfirmedActions(
  review: DirectoryMapReview,
  ticked: ReadonlySet<string>,
  unresolvedActions: Readonly<Record<string, UnresolvedAction>> = {}
): { mapCount: number; ignoreCount: number; total: number } {
  let mapCount = review.maps.filter((map) => ticked.has(map.from)).length;
  let ignoreCount = review.ignores.filter((item) => ticked.has(item.directory)).length;
  const seen = new Set<string>();
  for (const row of review.unmapped) {
    if (row.directory === NO_DIRECTORY || seen.has(row.directory)) continue;
    seen.add(row.directory);
    const action = unresolvedActions[row.directory];
    if (!action) continue;
    if (action.kind === "map" && action.target.trim()) mapCount++;
    else if (action.kind === "ignore") ignoreCount++;
  }
  return { mapCount, ignoreCount, total: mapCount + ignoreCount };
}

/**
 * The settings edits for Confirm: saved maps and ignored directories plus ticked
 * proposals and interactive unresolved assignments. A key with nothing to save is left out.
 */
export function confirmedEdits(
  saved: readonly PathMap[],
  ignored: readonly string[],
  review: DirectoryMapReview,
  ticked: ReadonlySet<string>,
  unresolvedActions: Readonly<Record<string, UnresolvedAction>> = {}
): { importPathMaps?: PathMap[]; importIgnoredDirectories?: string[] } {
  const edits: { importPathMaps?: PathMap[]; importIgnoredDirectories?: string[] } = {};
  const addedMaps: PathMap[] = review.maps
    .filter((map) => ticked.has(map.from))
    .map((map) => ({ from: map.from, to: map.to }));
  const addedIgnores: string[] = review.ignores
    .filter((item) => ticked.has(item.directory))
    .map((item) => item.directory);
  for (const row of review.unmapped) {
    if (row.directory === NO_DIRECTORY) continue;
    const action = unresolvedActions[row.directory];
    if (!action) continue;
    if (action.kind === "map" && action.target.trim()) {
      addedMaps.push({ from: row.directory, to: action.target.trim() });
    } else if (action.kind === "ignore") {
      addedIgnores.push(row.directory);
    }
  }
  if (addedMaps.length) {
    const byFrom = new Map(saved.map((map) => [map.from, { ...map }]));
    for (const map of addedMaps) byFrom.set(map.from, { from: map.from, to: map.to });
    edits.importPathMaps = [...byFrom.values()];
  }
  if (addedIgnores.length) {
    edits.importIgnoredDirectories = [...new Set([...ignored, ...addedIgnores])];
  }
  return edits;
}

/** Saved maps grouped by target: the largest group first, then by target path. */
export function groupSavedMaps(saved: readonly PathMap[]): { target: string; maps: PathMap[] }[] {
  const byTarget = new Map<string, PathMap[]>();
  for (const map of saved) byTarget.set(map.to, [...(byTarget.get(map.to) ?? []), map]);
  return [...byTarget]
    .map(([target, maps]) => ({
      target,
      maps: maps.sort((a, b) => a.from.localeCompare(b.from)),
    }))
    .sort((a, b) => b.maps.length - a.maps.length || a.target.localeCompare(b.target));
}

/** The rows Ignore all covers: every listed directory except the entry with no recorded directory. */
export function ignorableRows(rows: readonly SuggestedDirectory[]): SuggestedDirectory[] {
  return rows.filter((row) => row.directory !== NO_DIRECTORY);
}

/** The ignored list after Ignore all: the existing entries, then each listed directory once. */
export function ignoreAllList(
  ignored: readonly string[],
  rows: readonly SuggestedDirectory[]
): string[] {
  return [...new Set([...ignored, ...ignorableRows(rows).map((row) => row.directory)])];
}

export type DirectoryMapsSnapshot = {
  readOnly?: boolean;
  revision: string;
  settings?: {
    importPathMaps?: { globalValue?: PathMap[] };
    smartResolveAiFallback?: { value?: boolean; globalValue?: boolean };
  };
};

export type DirectoryMapsView = {
  saved: PathMap[];
  ignored?: string[];
  knownProjects?: string[];
  pi: SuggestedDirectory[];
  opencode: SuggestedDirectory[];
  "claude-code"?: SuggestedDirectory[];
  antigravity?: SuggestedDirectory[];
};

export function recoveryNotice(
  wasSaved: boolean,
  hasPending: boolean,
  ok: boolean
): { target: "message" | "review"; text: string } {
  if (ok) {
    if (wasSaved)
      return { target: "message", text: "Saved. Maps apply to the next import or backfill run." };
    if (hasPending)
      return {
        target: "review",
        text: "Settings changed elsewhere. Review these maps and confirm again.",
      };
    return { target: "message", text: "Settings refreshed. No maps were saved." };
  }
  if (wasSaved) {
    return {
      target: "message",
      text: "Maps were saved, but the list could not be refreshed. Refresh the list without saving again.",
    };
  }
  if (hasPending) {
    return {
      target: "review",
      text: "Settings changed elsewhere and could not be refreshed. Refresh the list before confirming again.",
    };
  }
  return { target: "message", text: "Settings could not be refreshed. Try Refresh list again." };
}
