/** Shapes and calls for the `/api/skills` routes. The server owns the meaning of each code. */

export type SkillMode = "manual" | "automatic";
export type ProposalState = "pending" | "applied" | "stale" | "rejected" | "undone";

export type SkillRow = {
  name: string;
  path: string | null;
  notInWatchedFolder: boolean;
  uses: number;
  failedTurns: number;
  attention: number;
  lastUsedAt: number | null;
  mode: SkillMode;
  suggested: boolean;
  /** At least one proposal of this skill is applied now; an undone one does not count. */
  modified: boolean;
  /** When the newest applied proposal was applied, or null when the skill is not modified. */
  lastAppliedAt: number | null;
  /** Front matter description, at most 1,000 characters; empty when the skill has none. */
  description: string;
};
export type FolderRow = {
  path: string;
  /** `~/...` when under the home folder; an older server omits it and callers fall back to `path`. */
  display?: string;
  skills: number;
  /** Count of skill folders in this watched folder that are not symlinks. */
  realSkills?: number;
  exists: boolean;
};
export const folderDisplay = (folder: Pick<FolderRow, "path" | "display">): string =>
  folder.display || folder.path;
export type SkillsOverview = { recording: boolean; skills: SkillRow[]; folders: FolderRow[] };
export type TurnSummary = {
  id: number;
  createdAt: number;
  host: string;
  projectName: string | null;
  promptPreview: string;
  failedToolCalls: number;
};
export type Proposal = {
  id: string;
  kind: "improve" | "new";
  skillName: string;
  skillPath: string | null;
  content: string;
  diff: string | null;
  summary: string | null;
  evidenceTurnIds: number[];
  state: ProposalState;
  appliedBy: "person" | "agent" | "automatic" | null;
  draftedBy?: "model" | "agent" | "workflow";
  createdAt: number;
  updatedAt: number;
  /** Lists only: false when a newer applied change superseded this one. Absent after apply. */
  canUndo?: boolean;
};
/**
 * A proposal as a list holds it: no content and no diff (TDR-059). `added` and
 * `removed` are the server's line counts, and `hasDiff` is false for a new skill.
 * `proposal(id)` and the replies to apply, reject and undo carry the full `Proposal`.
 */
export type ProposalSummary = Omit<Proposal, "content" | "diff"> & {
  added: number;
  removed: number;
  hasDiff: boolean;
};
/** Uses of one UTC day. `failed` counts the turns that had a failed tool call. */
export type DailyUse = { day: string; uses: number; failed: number };
export type SkillDetailData = {
  skill: SkillRow;
  recentTurns: TurnSummary[];
  proposals: ProposalSummary[];
  /** All recorded turns of this skill. An older server leaves it out. */
  turnTotal?: number;
  /** The last 30 UTC days, oldest first. An older server leaves it out. */
  daily?: DailyUse[];
};
export type TopSkill = { name: string; path: string | null; uses: number; failed: number };
export type ActivityBucket = "day" | "month" | "year";
/** Uses of one UTC period. `key` is `YYYY-MM-DD`, `YYYY-MM` or `YYYY`. */
export type PeriodUse = { key: string; uses: number; failed: number };
export type SkillUseMethod = "read" | "command" | "tool";
export type HostUse = { host: string; uses: number; failed: number };
export type ProjectUse = { project: string | null; uses: number; failed: number };
export type MethodUse = { method: SkillUseMethod; uses: number; failed: number };
export type PreviousTotals = {
  uses: number;
  failed: number;
  activeSkills: number;
  start: number;
  end: number;
};
export type UnusedSkill = {
  name: string;
  path: string;
  lastUsedAt: number | null;
  /** A locked skill is skipped by Archive all and Auto archive. */
  locked: boolean;
  /** Front matter description, at most 1,000 characters; empty when the skill has none. */
  description: string;
};
export type SkillActivity = {
  bucket: ActivityBucket;
  /** One entry per period, oldest first, zero-filled. */
  series: PeriodUse[];
  /** The day series as before; empty for months and years. */
  days: DailyUse[];
  topSkills: TopSkill[];
  /** Distinct skills used in the window; `topSkills` may hold fewer. */
  topTotal: number;
  hosts: HostUse[];
  projects: ProjectUse[];
  projectTotal: number;
  methods: MethodUse[];
  previous: PreviousTotals | null;
  unused: UnusedSkill[];
  totals: { uses: number; failed: number; activeSkills: number };
  /** Months with a use, and years with a use plus this year, newest first. */
  available: { months: string[]; years: number[] };
};
export type SkillArchivePreview = {
  name: string;
  indexedPath: string | null;
  realPath: string;
  display: string;
  homeFolder: string | null;
  homeDisplay: string | null;
  targetDisplay: string | null;
  files: number;
  bytes: number;
  links: string[];
  linkDisplays: string[];
  blocked: string | null;
  blockedMessage: string | null;
  archived?: boolean;
  id?: string;
};
export type ArchivedSkillEntry = {
  id: string;
  name: string;
  originalPath: string;
  originalDisplay: string;
  archivePath: string;
  archiveDisplay: string;
  homeFolder: string;
  homeDisplay: string;
  archivedAt: number | null;
  files: number;
  bytes: number;
  links: string[];
  linkDisplays: string[];
  byHand: boolean;
  /** The group folder of a skill that Auto archive grouped. */
  group?: string;
};
/** `month` (`YYYY-MM`) wins over `days` for the day bucket; `year` applies to the month bucket. */
export type ActivityRequest = {
  bucket?: ActivityBucket;
  days?: number;
  month?: string;
  year?: number;
  /** How many of the most used skills to return, 1 to 100. The server default is 8. */
  top?: number;
};
export type HistoryKind = "created" | "applied" | "rejected" | "undone" | "stale";
export type HistoryEntry = {
  id: string;
  proposalId: string;
  kind: HistoryKind;
  at: number;
  summary: string;
  appliedBy: string | null;
  versionId: string | null;
  canUndo: boolean;
  laterAppliedCount: number;
  added: number;
  removed: number;
};
export type SkillHistoryPage = { total: number; entries: HistoryEntry[] };
/** One window of a server-paged list. */
export type ListWindow = { limit: number; offset: number };
export type SkillIdea = {
  name: string;
  description: string;
  reason: string;
  evidenceTurnIds: number[];
};
export type WorkflowIneligibleReason = "pending-validation" | "too-few-steps" | "low-frequency";
export type PromotableWorkflow = {
  id: string;
  description: string;
  steps: string[];
  frequency: number;
  confidence: number;
  lastSeen: number;
  pendingValidation: boolean;
  eligible: boolean;
  ineligibleReasons: WorkflowIneligibleReason[];
  readinessScore: number;
  suggestedName: string;
  matchedSkills: string[];
  existingProposalId: string | null;
};
export type WorkflowContractStatus = {
  valid: boolean;
  parts: {
    frontmatterAndTriggers: boolean;
    orderedSteps: boolean;
    verifyAndRetryLoop: boolean;
    stopGates: boolean;
  };
  missing: string[];
};
export type WorkflowsListData = {
  workflows: PromotableWorkflow[];
  total: number;
  eligibleCount: number;
  folders: string[];
};
export type WorkflowPreviewData = {
  content: string;
  summary: string;
  skillName: string;
  skillPath: string;
  maxRetries: number;
  workflow: PromotableWorkflow;
  contract: WorkflowContractStatus;
  existingProposalId: string | null;
};
export type WorkflowPromoteRequest = {
  workflow: string;
  folder?: string;
  name?: string;
  maxRetries?: number;
  useModel?: boolean;
  includeUnvalidated?: boolean;
};
export type WorkflowPromoteData = {
  proposal: Proposal;
  workflow: PromotableWorkflow;
  contract: WorkflowContractStatus;
  path: string;
};
export type SkillStats = { turns: number; fileSize: number; recording: boolean; redact: boolean };
/** One failed tool call, with the input the server sent (cut at 20000 characters). */
export type FailedCall = {
  position: number;
  name: string;
  input: string;
  /** True when the stored input was longer than the server cap. */
  inputCut: boolean;
  error: string | null;
};
/** A group's latest failed call, with the time and project of its turn. */
export type FailureGroupCall = FailedCall & {
  turnId: number;
  createdAt: number;
  projectName: string | null;
};
/** One skill's failed calls grouped by tool name and first error line. */
export type FailureGroup = {
  name: string;
  errorLine: string | null;
  calls: number;
  turns: number;
  lastSeenAt: number;
  /** The latest 5 calls of the group, newest first. */
  latest: FailureGroupCall[];
};
/** What a cause is blamed on; a lead from error text only. */
export type ExplainCauseKind = "skill" | "harness" | "environment" | "unknown";
export type ExplainCause = {
  kind: ExplainCauseKind;
  explanation: string;
  actions: string[];
};
/** The model's explanation: a summary and labelled causes. Shown, never saved. */
export type FailureExplanation = { summary: string; causes: ExplainCause[] };

const ARCHIVE_REASON_TEXT: Record<string, string> = {
  "not-indexed": "This path is not a skill in the current skill index.",
  "not-found": "The skill folder could not be found.",
  "folder-root":
    "SKILL.md sits directly in a watched folder, so the skill folder is the watched folder itself.",
  "nested-skills": "Another indexed skill sits inside this skill's folder.",
  "outside-watched":
    "The real skill folder sits outside every watched folder. Remove the link by hand instead.",
  "archive-folder-taken":
    "A skill named archived already uses this folder. Rename that skill, then archive again.",
  "target-exists": "A folder already exists at the original location.",
  "parent-missing": "The parent folder for this skill no longer exists.",
  "confirm-mismatch": "The confirmation text does not match the skill name.",
};

/** Translates a server archive/restore/delete refusal code, keeping custom errors as fallback. */
export function archiveReasonText(
  code: string | null | undefined,
  fallback: string,
  translate: (key: string) => string
): string {
  const key = code ? ARCHIVE_REASON_TEXT[code] : undefined;
  return key ? translate(key) : fallback;
}

const WORKFLOW_REASON_TEXT: Record<string, string> = {
  exists: "A skill with this name already exists in that folder. Choose another name.",
  "invalid-name": "Lower-case letters, digits and single hyphens only.",
  ineligible: "This workflow cannot be promoted yet.",
  "not-found": "This workflow is no longer in your profile. Reload the list.",
  "not-watched": "Choose one of the watched folders.",
  "read-only": "skills.db is from a newer OMMS and is read-only.",
  "too-large": "The generated SKILL.md is larger than 100 KB.",
  "invalid-reply":
    "The model reply did not meet the 4-part loop skill contract, so nothing was saved. Try again.",
  "not-configured": "The External API is not set up. Set it up in the External API card.",
  timeout: "The model did not reply in time.",
};

/** Translates a workflow preview or promotion refusal code, keeping other server text as is. */
export function workflowReasonText(
  code: string | null | undefined,
  fallback: string,
  translate: (key: string) => string
): string {
  const key = code ? WORKFLOW_REASON_TEXT[code] : undefined;
  return key ? translate(key) : fallback;
}

export type SkillsReply<T> =
  | { ok: true; code: string; data: T; message?: string }
  | { ok: false; code: string; error: string; savedContent?: string | null };

type Wire = {
  success: boolean;
  code?: string;
  data?: unknown;
  message?: string;
  error?: string;
  savedContent?: string | null;
};

/** One call. A network failure and a refusal both come back as `ok: false`, never as a throw. */
export async function skillsCall<T>(
  path: string,
  body?: Record<string, unknown>
): Promise<SkillsReply<T>> {
  try {
    const response = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: {
        "x-omms-token": window.__OMMS_TOKEN__ ?? "",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const wire = (await response.json()) as Wire;
    if (wire.success) {
      return { ok: true, code: wire.code ?? "ok", data: wire.data as T, message: wire.message };
    }
    return {
      ok: false,
      code: wire.code ?? "error",
      error: wire.error ?? `Request failed (${response.status})`,
      ...(wire.savedContent !== undefined ? { savedContent: wire.savedContent } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      code: "network",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** One skill by its path, or by its name when it has no path. */
const skillQuery = (path: string | null, name: string) =>
  path ? `path=${encodeURIComponent(path)}` : `name=${encodeURIComponent(name)}`;

export const skillsApi = {
  overview: () => skillsCall<SkillsOverview>("/api/skills"),
  skill: (path: string | null, name: string, turns?: ListWindow) =>
    skillsCall<SkillDetailData>(
      `/api/skills/skill?${skillQuery(path, name)}${turns ? `&turnLimit=${turns.limit}&turnOffset=${turns.offset}` : ""}`
    ),
  activity: (request: ActivityRequest = { days: 30 }) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(request)) {
      if (value !== undefined) query.set(key, String(value));
    }
    return skillsCall<SkillActivity>(`/api/skills/activity?${query}`);
  },
  history: (path: string | null, name: string, page: ListWindow) =>
    skillsCall<SkillHistoryPage>(
      `/api/skills/history?${skillQuery(path, name)}&limit=${page.limit}&offset=${page.offset}`
    ),
  proposals: (state?: ProposalState) =>
    skillsCall<{ proposals: ProposalSummary[] }>(
      state ? `/api/skills/proposals?state=${state}` : "/api/skills/proposals"
    ),
  proposal: (id: string) =>
    skillsCall<{ proposal: Proposal; evidence: TurnSummary[] }>(
      `/api/skills/proposals/${encodeURIComponent(id)}`
    ),
  stats: () => skillsCall<SkillStats>("/api/skills/stats"),
  turnFailures: (turnId: number) =>
    skillsCall<{ failures: FailedCall[] }>(`/api/skills/turns/${turnId}/failures`),
  skillFailures: (path: string | null, name: string) =>
    skillsCall<{ groups: FailureGroup[] }>(`/api/skills/failures?${skillQuery(path, name)}`),
  explainFailures: (path: string | null, name: string) =>
    skillsCall<{ explanation: FailureExplanation }>("/api/skills/explain-failures", {
      path: path ?? undefined,
      name: path ? undefined : name,
    }),
  draftImprovement: (skill: string) =>
    skillsCall<{ proposal?: Proposal }>("/api/skills/draft", { skill }),
  draftNew: (idea: SkillIdea, folder: string) =>
    skillsCall<{ proposal?: Proposal }>("/api/skills/draft", { idea, folder }),
  ideas: () => skillsCall<{ ideas: SkillIdea[] }>("/api/skills/ideas", {}),
  /** Reads the watched folders again instead of the cached list. */
  refresh: () => skillsCall<Record<string, never>>("/api/skills/refresh", {}),
  apply: (id: string) =>
    skillsCall<{ proposal: Proposal; path: string }>("/api/skills/apply", { id }),
  reject: (id: string) => skillsCall<{ proposal: Proposal }>("/api/skills/reject", { id }),
  undo: (id: string) =>
    skillsCall<{ proposal: Proposal; path: string }>("/api/skills/undo", { id }),
  setMode: (skillPath: string, mode: SkillMode) =>
    skillsCall<{ skillPath: string; mode: SkillMode }>("/api/skills/mode", { skillPath, mode }),
  deleteTurns: () => skillsCall<{ deleted: number }>("/api/skills/delete-turns", { confirm: true }),
  recordPast: () => skillsCall<{ id: string }>("/api/skills/record-past", {}),
  archive: () => skillsCall<{ archived: ArchivedSkillEntry[] }>("/api/skills/archive"),
  archivePreview: (target: { path?: string; id?: string; action?: "archive" | "delete" }) => {
    const query = new URLSearchParams();
    if (target.path) query.set("path", target.path);
    if (target.id) query.set("id", target.id);
    if (target.action) query.set("action", target.action);
    return skillsCall<{ preview: SkillArchivePreview }>(`/api/skills/archive/preview?${query}`);
  },
  archiveSkill: (path: string) =>
    skillsCall<{ entry: ArchivedSkillEntry }>("/api/skills/archive", { path }),
  restoreSkill: (id: string) =>
    skillsCall<{ entry: ArchivedSkillEntry }>("/api/skills/restore", { id }),
  deleteSkill: (target: { path?: string; id?: string; confirm: string }) =>
    skillsCall<{ preview?: SkillArchivePreview; entry?: ArchivedSkillEntry }>(
      "/api/skills/delete-skill",
      target
    ),
  workflows: (options: { includeIneligible?: boolean; minFrequency?: number } = {}) => {
    const query = new URLSearchParams();
    if (options.includeIneligible) query.set("includeIneligible", "true");
    if (options.minFrequency !== undefined) query.set("minFrequency", String(options.minFrequency));
    const suffix = query.toString() ? `?${query}` : "";
    return skillsCall<WorkflowsListData>(`/api/skills/workflows${suffix}`);
  },
  previewWorkflow: (request: Omit<WorkflowPromoteRequest, "useModel">) =>
    skillsCall<WorkflowPreviewData>("/api/skills/workflows/preview", request),
  promoteWorkflow: (request: WorkflowPromoteRequest) =>
    skillsCall<WorkflowPromoteData>("/api/skills/workflows/promote", request),
};
