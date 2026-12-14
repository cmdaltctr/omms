/**
 * Pure lifecycle rules (`applyLearning`) for `user-preferences.md`.
 *
 * No file access and no `CONFIG` import; callers supply `confirmAfter`.
 */

import { stripPrivateContent } from "../../services/privacy.js";
import { nextFreeNumber, type PreferenceItem, type PreferencesFile } from "./format.js";

export type ManualPreferenceAction = "add" | "edit" | "confirm" | "retire" | "restore";
export type EvidenceKind = "support" | "contradict" | "confirm" | "manual";

export interface EvidenceEvent {
  at: string;
  itemId: string;
  kind: EvidenceKind;
  sessionId: string;
  projectPath: string;
  changedFiles: string[];
  /** The preference sentence stored beside the user's own rules file. */
  text: string;
  action?: ManualPreferenceAction;
  previousState?: "confirmed" | "candidate";
}

export type ModelItem = { supports: string } | { contradicts: string } | { new: string };

export interface LearningSession {
  sessionId: string;
  projectPath: string;
  changedFiles: string[];
  at: string;
}

export interface LearningOptions {
  confirmAfter: number;
}

export interface LearningChanges {
  added: string[];
  supported: string[];
  confirmed: string[];
  retired: string[];
  /** Model items that changed nothing: a second support in one session, a retired contradiction, or a missing id. */
  skipped: number;
}

export function normalisePreferenceText(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.!]+$/, "")
    .toLowerCase();
}

interface SessionSupportFootprint {
  projects: Set<string>;
  files: Set<string>;
}

/**
 * Two sessions with non-empty changed-file sets are independent when disjoint.
 * An empty changed-file set is independent only of sessions in another project (D6).
 */
export function areSessionsIndependent(
  a: SessionSupportFootprint,
  b: SessionSupportFootprint
): boolean {
  if (a.files.size === 0 || b.files.size === 0) {
    return ![...a.projects].some((project) => b.projects.has(project));
  }
  return ![...a.files].some((file) => b.files.has(file));
}

function hasIndependentSessions(sessions: SessionSupportFootprint[], k: number): boolean {
  const chosen: SessionSupportFootprint[] = [];
  const search = (start: number): boolean => {
    if (chosen.length === k) return true;
    for (let i = start; i < sessions.length; i++) {
      const candidate = sessions[i];
      if (!candidate) continue;
      if (chosen.some((existing) => !areSessionsIndependent(existing, candidate))) continue;
      chosen.push(candidate);
      if (search(i + 1)) return true;
      chosen.pop();
    }
    return false;
  };
  return search(0);
}

function qualifies(itemId: string, evidence: EvidenceEvent[], options: LearningOptions): boolean {
  const footprintsBySession = new Map<string, SessionSupportFootprint>();
  for (const event of evidence) {
    if (event.itemId !== itemId || event.kind !== "support") continue;
    const footprint = footprintsBySession.get(event.sessionId) ?? {
      projects: new Set<string>(),
      files: new Set<string>(),
    };
    footprint.projects.add(event.projectPath);
    // A file is its canonical project path plus its repo-relative path.
    for (const file of event.changedFiles) footprint.files.add(`${event.projectPath}\n${file}`);
    footprintsBySession.set(event.sessionId, footprint);
  }
  if (footprintsBySession.size < options.confirmAfter) return false;
  return hasIndependentSessions([...footprintsBySession.values()], options.confirmAfter);
}

export function supportCount(itemId: string, evidence: EvidenceEvent[]): number {
  return new Set(
    evidence.filter((e) => e.itemId === itemId && e.kind === "support").map((e) => e.sessionId)
  ).size;
}

/**
 * Apply one validated model reply to the rules file.
 * Evidence for an id no longer in the file is ignored, so a hand-deleted item
 * never returns. Support for a retired item starts a new candidate with a new id.
 */
export function applyLearning(
  file: PreferencesFile,
  evidence: EvidenceEvent[],
  modelItems: ModelItem[],
  session: LearningSession,
  options: LearningOptions
): { file: PreferencesFile; newEvidence: EvidenceEvent[]; changes: LearningChanges } {
  const items = file.items.map((item) => ({ ...item }));
  const preExistingById = new Map(items.map((item) => [item.id, item]));
  const fileIds = new Set(preExistingById.keys());
  const liveEvidence = evidence.filter((event) => fileIds.has(event.itemId));
  const newEvidence: EvidenceEvent[] = [];
  const changes: LearningChanges = {
    added: [],
    supported: [],
    confirmed: [],
    retired: [],
    skipped: 0,
  };
  const referencedIds = modelItems.flatMap((m) =>
    "supports" in m ? [m.supports] : "contradicts" in m ? [m.contradicts] : []
  );
  let next = nextFreeNumber([
    ...fileIds,
    ...evidence.map((event) => event.itemId),
    ...referencedIds,
  ]);
  const supportedNow = new Set(
    liveEvidence
      .filter((e) => e.sessionId === session.sessionId && e.kind === "support")
      .map((e) => e.itemId)
  );
  const { sessionId, projectPath, at } = session;

  const record = (
    item: PreferenceItem,
    kind: "support" | "contradict" | "confirm",
    previousState?: "confirmed" | "candidate"
  ) =>
    newEvidence.push({
      at,
      itemId: item.id,
      kind,
      sessionId,
      projectPath,
      changedFiles: [...session.changedFiles],
      text: stripPrivateContent(item.text).trim(),
      ...(previousState ? { previousState } : {}),
    });

  const support = (item: PreferenceItem) => {
    if (supportedNow.has(item.id)) {
      changes.skipped++;
      return;
    }
    supportedNow.add(item.id);
    record(item, "support");
    changes.supported.push(item.id);
  };

  // Support the live item with matching text, or start a new candidate. Retired items never match.
  const supportText = (text: string) => {
    const existing = items.find(
      (i) =>
        i.state !== "retired" && normalisePreferenceText(i.text) === normalisePreferenceText(text)
    );
    if (existing) {
      support(existing);
      return;
    }
    const item: PreferenceItem = {
      id: `p${next++}`,
      text: text.trim(),
      state: "candidate",
      support: 0,
    };
    items.push(item);
    changes.added.push(item.id);
    support(item);
  };

  for (const modelItem of modelItems) {
    if ("new" in modelItem) {
      supportText(modelItem.new);
      continue;
    }
    const id = "supports" in modelItem ? modelItem.supports : modelItem.contradicts;
    const item = preExistingById.get(id);
    if (!item) {
      changes.skipped++;
    } else if ("contradicts" in modelItem) {
      if (item.state === "retired") {
        changes.skipped++;
      } else {
        const previousState = item.state;
        item.state = "retired";
        record(item, "contradict", previousState);
        changes.retired.push(item.id);
      }
    } else if (item.state === "retired") {
      supportText(item.text);
    } else {
      support(item);
    }
  }

  const allEvidence = [...liveEvidence, ...newEvidence];
  for (const item of items) {
    if (!changes.supported.includes(item.id)) continue;
    item.support = supportCount(item.id, allEvidence);
    if (item.state === "candidate" && qualifies(item.id, allEvidence, options)) {
      item.state = "confirmed";
      record(item, "confirm");
      changes.confirmed.push(item.id);
    }
  }
  return { file: { items }, newEvidence, changes };
}
