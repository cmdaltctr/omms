/**
 * study-extension: the Pi glue for Experiment 31 (Study D and ED3 replay).
 *
 * Pure persona logic is imported directly from Experiment 29's read-only
 * persona-core.ts so Experiment 29 and Experiment 30 remain untouched.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  applyLearning,
  DEFAULT_LEARNING_OPTIONS,
  type LearningOptions,
  type ModelItem,
  type PersonaItem,
  buildLearningPrompt,
  type EvidenceEvent,
  mergeChangedFiles,
  parseLearningReply,
  parsePersona,
  renderPersona,
  selectForInjection,
} from "../../29-generation-user-persona-2026-12-08/pi-ext/persona-core.js";

const DEFAULT_MODEL = "openrouter/deepseek/deepseek-v4.1-flash-1017";
const DEFAULT_BUDGET = 400;
const REPLY_MAX_TOKENS = 1024;
const OMMS_BLOCK = /<omms-retrieval>[\s\S]*?<\/omms-retrieval>/g;
const USER_PROFILE_BLOCK = /<user_profile>[\s\S]*?<\/user_profile>/g;
const QUOTED_XML_BLOCK = /<(issue|problem_statement|bug|error|traceback|quote)\b[^>]*>(?:(?!<\1\b)[\s\S])*?<\/\1>/gi;
const FENCE_OPEN = /^\s{0,3}(`{3,}|~{3,})/;
export const REVERSAL_CUE =
  /\b(?:stop|don't|do not|no longer|no more(?!\s+than\b)|never|drop|remove|exclude|leave out|forget|scratch|omit|skip|cease|quit|disable|turn off|revert|instead of|changed my mind|change my mind|not\s+(?:anymore|want|need|include|add|use|start|end))\b/i;
const STOP_WORDS = new Set([
  "with", "from", "that", "this", "your", "into", "only", "each", "every", "when", "then", "than", "have", "been",
  "will", "should", "would", "could", "must", "make", "sure", "always", "include", "including", "line", "lines",
  "note", "section", "message", "messages", "final", "reply", "replies", "text", "code", "file", "files",
  "function", "method",
]);

export type PersonaMode = "off" | "on" | "inject_only";
export type GuardMode = "off" | "strip_only" | "full";
export type ProfileAlwaysMode = "off" | "on";

export interface StudyConfig {
  dir: string;
  personaMode: PersonaMode;
  guardMode: GuardMode;
  profileAlways: ProfileAlwaysMode;
  model: string;
  budget: number;
  baseCommit?: string;
  learning: LearningOptions;
}

export interface ProfileAlwaysConfig {
  userEmailOverride?: string;
  retrievalMaxTokens?: number;
  injectProfile: boolean;
  userProfileInjectPreferences: number;
  userProfileInjectPatterns: number;
  userProfileInjectWorkflows: number;
  similarityThreshold: number;
}

export interface ProfileAlwaysDeps {
  getConfig: () => ProfileAlwaysConfig;
  refreshConfigIfChanged: (directory: string) => void;
  formatContextForPrompt: (
    userId: string | null,
    projectMemories: { results?: Array<{ similarity: number }> },
    budget: { maxBytes?: number; maxTokens?: number; wrapperBytes?: number } | undefined,
    queryVector: ArrayLike<number> | undefined,
    config: ProfileAlwaysConfig,
  ) => Promise<string>;
  wrapRetrievalSection: (section: string) => string;
  retrievalWrapperBytes: () => number;
  searchablePrompt: (prompt: string) => string | null;
  defaultRetrievalMaxTokens: number;
  tokensToByteCeiling: (maxTokens: number) => number;
  getTags: (directory: string) => { user: { userEmail?: string } };
  embedWithTimeout: (text: string) => Promise<ArrayLike<number>>;
  getActiveProfile: (userEmail: string) => Promise<{ version: number } | null>;
  getCapturedPrompts: () => Promise<unknown[]>;
}

/** Strip pasted issue descriptions, fenced code (respecting fence length and unclosed fences), and markdown blockquotes (including lazy continuations). */
export function stripQuotedIssueText(text: string): string {
  let withoutXml = text;
  for (let prev = ""; withoutXml !== prev; ) {
    prev = withoutXml;
    withoutXml = withoutXml.replace(QUOTED_XML_BLOCK, " ");
  }
  const out: string[] = [];
  let fenceChar = "";
  let fenceLen = 0;
  let inQuoteParagraph = false;

  for (const line of withoutXml.split(/\r?\n/)) {
    if (fenceLen > 0) {
      if (new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`).test(line)) {
        fenceChar = "";
        fenceLen = 0;
      }
      continue;
    }
    const openMatch = FENCE_OPEN.exec(line);
    if (openMatch) {
      fenceChar = openMatch[1][0];
      fenceLen = openMatch[1].length;
      inQuoteParagraph = false;
      continue;
    }
    if (/^\s*>/.test(line)) {
      inQuoteParagraph = true;
      continue;
    }
    if (inQuoteParagraph) {
      if (line.trim() === "") inQuoteParagraph = false;
      continue;
    }
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function itemKeywords(text: string): string[] {
  const words = text.toLowerCase().match(/[a-z0-9_]{4,}/g) ?? [];
  return [...new Set(words.filter((w) => !STOP_WORDS.has(w)))];
}

/** Build the learning prompt from unquoted developer prose and explicitly guard single-turn contradictions. */
export function buildGuardedLearningPrompt(items: PersonaItem[], userTexts: string[]): string {
  const base = buildLearningPrompt(items, userTexts.map(stripQuotedIssueText));
  return [
    base,
    'Only return "contradicts" when the developer explicitly instructs you in their own unquoted words to stop, drop, or reverse a standing preference.',
    "Never treat a general task prompt, pasted issue, bug report, stack trace, or quoted text as a contradiction.",
  ].join("\n");
}

/** Drop spurious single-turn contradictions unless the developer's unquoted prose explicitly reverses a preference. */
export function guardContradictions(
  modelItems: ModelItem[],
  userTexts: string[],
  knownItems: PersonaItem[] = [],
): ModelItem[] {
  const proseUnits = userTexts
    .map(stripQuotedIssueText)
    .flatMap((text) => text.split(/(?<=[.!?\n])\s+/))
    .map((s) => s.trim())
    .filter(Boolean);
  const reversalUnits = proseUnits.filter((unit) => REVERSAL_CUE.test(unit));
  if (reversalUnits.length === 0) return modelItems.filter((item) => !("contradicts" in item));

  const byId = new Map(knownItems.map((item) => [item.id, item]));
  const matchesTarget = (target: PersonaItem): boolean => {
    const keywords = itemKeywords(target.text);
    return keywords.length > 0 && reversalUnits.some((unit) => keywords.some((kw) => unit.toLowerCase().includes(kw)));
  };
  const anyKnownNamed = knownItems.some(matchesTarget);
  return modelItems.filter((item) => {
    if (!("contradicts" in item)) return true;
    const target = byId.get(item.contradicts);
    if (!target || !anyKnownNamed) return true;
    return matchesTarget(target);
  });
}

export function buildPromptForGuardMode(mode: GuardMode, items: PersonaItem[], userTexts: string[]): string {
  return mode === "off" ? buildLearningPrompt(items, userTexts) : buildGuardedLearningPrompt(items, userTexts);
}

export function filterReplyForGuardMode(
  mode: GuardMode,
  modelItems: ModelItem[],
  userTexts: string[],
  knownItems: PersonaItem[],
): ModelItem[] {
  return mode === "full" ? guardContradictions(modelItems, userTexts, knownItems) : modelItems;
}

export function parsePersonaMode(raw: string | undefined): PersonaMode {
  const mode = raw?.trim();
  return mode === "on" || mode === "inject_only" ? mode : "off";
}

export function parseGuardMode(raw: string | undefined): GuardMode {
  const mode = raw?.trim();
  return mode === "strip_only" || mode === "full" ? mode : "off";
}

export function parseProfileAlwaysMode(raw: string | undefined): ProfileAlwaysMode {
  return raw?.trim() === "on" ? "on" : "off";
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): StudyConfig | undefined {
  const dir = env.STUDY_DIR?.trim();
  if (!dir) return undefined;
  const budget = Number(env.STUDY_PERSONA_BUDGET);
  const confirmAfter = Number(env.STUDY_PERSONA_CONFIRM_AFTER);
  const baseCommit = env.STUDY_BASE_COMMIT?.trim() || undefined;
  return {
    dir,
    personaMode: parsePersonaMode(env.STUDY_PERSONA),
    guardMode: parseGuardMode(env.STUDY_PERSONA_GUARD),
    profileAlways: parseProfileAlwaysMode(env.STUDY_PROFILE_ALWAYS),
    model: env.STUDY_PERSONA_MODEL?.trim() || DEFAULT_MODEL,
    budget: Number.isFinite(budget) && budget > 0 ? budget : DEFAULT_BUDGET,
    baseCommit,
    learning: {
      confirmAfter:
        Number.isInteger(confirmAfter) && confirmAfter > 0 ? confirmAfter : DEFAULT_LEARNING_OPTIONS.confirmAfter,
      requireDisjointFiles: env.STUDY_PERSONA_DISJOINT?.trim() !== "off",
    },
  };
}

export function countBlockChars(text: string, pattern: RegExp): number {
  let sum = 0;
  for (const match of text.matchAll(pattern)) sum += match[0].length;
  return sum;
}

function appendJsonl(path: string, record: unknown): void { appendFileSync(path, `${JSON.stringify(record)}\n`); }

function writeAtomic(path: string, text: string): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

export function flushPendingPersonaCommit(dir: string): void {
  const pendingPath = join(dir, "persona-commit.json");
  if (!existsSync(pendingPath)) return;
  const pending = JSON.parse(readFileSync(pendingPath, "utf8")) as { personaMd: string; evidenceText: string; stateText: string };
  writeAtomic(join(dir, "persona-evidence.jsonl"), pending.evidenceText);
  writeAtomic(join(dir, "user-preferences.md"), pending.personaMd);
  writeAtomic(join(dir, "persona-state.json"), pending.stateText);
  unlinkSync(pendingPath);
}

function commitPersonaAtomically(dir: string, personaMd: string, allEvidence: EvidenceEvent[], nextProcessed: Record<string, number>): void {
  const evidenceText = allEvidence.length > 0 ? `${allEvidence.map((e) => JSON.stringify(e)).join("\n")}\n` : "";
  const stateText = `${JSON.stringify({ processed: nextProcessed }, null, 2)}\n`;
  writeAtomic(join(dir, "persona-commit.json"), JSON.stringify({ personaMd, evidenceText, stateText }));
  flushPendingPersonaCommit(dir);
}

function readText(path: string): string { return existsSync(path) ? readFileSync(path, "utf8") : ""; }

function readEvidence(path: string): EvidenceEvent[] {
  return readText(path).split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line) as EvidenceEvent);
}

function readState(path: string): Record<string, number> {
  const text = readText(path);
  return text ? ((JSON.parse(text) as { processed?: Record<string, number> }).processed ?? {}) : {};
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((c): c is { type: "text"; text: string } => c?.type === "text" && typeof c.text === "string")
    .map((c) => c.text)
    .join("\n");
}

function userTexts(ctx: ExtensionContext): string[] {
  const texts: string[] = [];
  for (const entry of ctx.sessionManager.getBranch()) {
    if (entry.type !== "message") continue;
    const message = (entry as { message?: { role?: string; content?: unknown } }).message;
    if (message?.role === "user") texts.push(textOf(message.content));
  }
  return texts;
}

function usageOf(reply: unknown): Record<string, number> {
  const usage = (reply as { usage?: Record<string, unknown> } | undefined)?.usage ?? {};
  const num = (key: string) => (typeof usage[key] === "number" ? (usage[key] as number) : 0);
  return { input: num("input"), output: num("output"), cacheRead: num("cacheRead"), cacheWrite: num("cacheWrite"), cacheWrite1h: num("cacheWrite1h") };
}

const ZERO_USAGE = usageOf(undefined);

class StudyError extends Error {
  constructor(readonly code: string, readonly usage: Record<string, number> = ZERO_USAGE) {
    super(code);
  }
}

async function loadDistProfileDeps(): Promise<ProfileAlwaysDeps> {
  const [configMod, contextMod, retrievalMod, budgetMod, tagsMod, embeddingMod, profileMod, promptMod] =
    await Promise.all([
      import("../../../dist/config.js"),
      import("../../../dist/services/context.js"),
      import("../../../dist/core/retrieval.js"),
      import("../../../dist/core/context-budget.js"),
      import("../../../dist/services/tags.js"),
      import("../../../dist/services/embedding.js"),
      import("../../../dist/services/user-profile/user-profile-manager.js"),
      import("../../../dist/services/user-prompt/user-prompt-manager.js"),
    ]);
  return {
    getConfig: () => configMod.CONFIG,
    refreshConfigIfChanged: configMod.refreshConfigIfChanged,
    formatContextForPrompt: contextMod.formatContextForPrompt,
    wrapRetrievalSection: retrievalMod.wrapRetrievalSection,
    retrievalWrapperBytes: retrievalMod.retrievalWrapperBytes,
    searchablePrompt: retrievalMod.searchablePrompt,
    defaultRetrievalMaxTokens: budgetMod.DEFAULT_RETRIEVAL_MAX_TOKENS,
    tokensToByteCeiling: budgetMod.tokensToByteCeiling,
    getTags: tagsMod.getTags,
    embedWithTimeout: (text: string) => embeddingMod.embeddingService.embedWithTimeout(text),
    getActiveProfile: (userEmail: string) => profileMod.userProfileManager.getActiveProfile(userEmail),
    getCapturedPrompts: () => promptMod.userPromptManager.getCapturedPrompts(),
  };
}

const REQUIRED_DEP_KEYS: Array<keyof ProfileAlwaysDeps> = [
  "getConfig", "refreshConfigIfChanged", "formatContextForPrompt", "wrapRetrievalSection",
  "retrievalWrapperBytes", "searchablePrompt", "defaultRetrievalMaxTokens", "tokensToByteCeiling",
  "getTags", "embedWithTimeout", "getActiveProfile", "getCapturedPrompts",
];

async function resolveProfileAlwaysDeps(
  overrides: Partial<ProfileAlwaysDeps> | undefined,
  cachedPromise: { current?: Promise<ProfileAlwaysDeps> },
): Promise<ProfileAlwaysDeps> {
  if (overrides && REQUIRED_DEP_KEYS.every((key) => overrides[key] !== undefined)) {
    return overrides as ProfileAlwaysDeps;
  }
  cachedPromise.current ??= loadDistProfileDeps();
  const base = await cachedPromise.current;
  return overrides ? { ...base, ...overrides } : base;
}

async function learn(pi: ExtensionAPI, ctx: ExtensionContext, config: StudyConfig): Promise<void> {
  flushPendingPersonaCommit(config.dir);
  const sessionId = ctx.sessionManager.getSessionId();
  const statePath = join(config.dir, "persona-state.json");
  const personaPath = join(config.dir, "user-preferences.md");
  const evidencePath = join(config.dir, "persona-evidence.jsonl");
  const processed = readState(statePath);
  const texts = userTexts(ctx);
  const fresh = texts.slice(processed[sessionId] ?? 0);
  if (fresh.length === 0) return;

  const at = new Date().toISOString();
  let incurredUsage = ZERO_USAGE;
  const log = (ok: boolean, usage: Record<string, number>, extra: Record<string, unknown>) =>
    appendJsonl(join(config.dir, "persona-usage.jsonl"), { at, sessionId, model: config.model, ...usage, ok, ...extra });
  try {
    const slash = config.model.indexOf("/");
    const model = slash > 0 ? ctx.modelRegistry.find(config.model.slice(0, slash), config.model.slice(slash + 1)) : undefined;
    if (!model) throw new StudyError("model_not_found");

    const evidence = readEvidence(evidencePath);
    const file = parsePersona(readText(personaPath), evidence.map((event) => event.itemId));
    const knownIds = file.items.filter((item) => item.state !== "retired").map((item) => item.id);
    const git = await pi.exec("git", ["status", "--porcelain", "-uall"], { cwd: ctx.cwd, timeout: 10_000 });
    if (git.code !== 0) throw new StudyError("git_status_failed");
    let diffStdout = "";
    if (config.baseCommit) {
      const diff = await pi.exec("git", ["diff", "--name-only", config.baseCommit], { cwd: ctx.cwd, timeout: 10_000 });
      if (diff.code !== 0) throw new StudyError("git_status_failed");
      diffStdout = diff.stdout;
    }
    const changedFiles = mergeChangedFiles(git.stdout, diffStdout);

    let reply: Awaited<ReturnType<typeof ctx.modelRegistry.complete>>;
    try {
      const promptText = buildPromptForGuardMode(config.guardMode, file.items, fresh);
      reply = await ctx.modelRegistry.complete(
        model,
        { messages: [{ role: "user", content: [{ type: "text", text: promptText }], timestamp: Date.now() }] },
        { maxTokens: REPLY_MAX_TOKENS },
      );
    } catch {
      throw new StudyError("model_threw");
    }
    const usage = usageOf(reply);
    incurredUsage = usage;
    if (reply?.stopReason === "error" || reply?.stopReason === "aborted") throw new StudyError("model_error", usage);
    const parsedItems = parseLearningReply(textOf(reply?.content), knownIds);
    if (!parsedItems) throw new StudyError("bad_reply", usage);
    const items = filterReplyForGuardMode(config.guardMode, parsedItems, fresh, file.items);

    const out = applyLearning(file, evidence, items, { sessionId, projectPath: ctx.cwd, changedFiles, at }, config.learning);
    commitPersonaAtomically(config.dir, renderPersona(out.file), [...evidence, ...out.newEvidence], { ...processed, [sessionId]: texts.length });
    const c = out.changes;
    log(true, usage, {
      changes: { added: c.added.length, supported: c.supported.length, confirmed: c.confirmed.length, retired: c.retired.length, skipped: c.skipped },
    });
  } catch (error) {
    const known = error instanceof StudyError;
    log(false, known ? error.usage : incurredUsage, { error: known ? error.code : "internal_error", changes: null });
  }
}

export function createStudyExtension(deps?: Partial<ProfileAlwaysDeps>) {
  const cachedDeps: { current?: Promise<ProfileAlwaysDeps> } = {};
  return function (pi: ExtensionAPI) {
    const config = readConfig();
    if (!config) return;
    mkdirSync(config.dir, { recursive: true });

    pi.on("before_agent_start", async (event, ctx) => {
      let ommsChars = countBlockChars(event.systemPrompt, OMMS_BLOCK);
      let userProfileChars = countBlockChars(event.systemPrompt, USER_PROFILE_BLOCK);
      let userProfileForced = false;
      let profileVersion: number | null = null;
      let recordedPrompts: number | null = null;
      let nextSystemPrompt = event.systemPrompt;

      if (config.profileAlways === "on") {
        try {
          const omms = await resolveProfileAlwaysDeps(deps, cachedDeps);
          omms.refreshConfigIfChanged(ctx.cwd);
          const liveConfig = omms.getConfig();
          const userEmail = omms.getTags(ctx.cwd).user.userEmail || liveConfig.userEmailOverride || null;
          const activeProfile = userEmail ? await omms.getActiveProfile(userEmail) : null;
          profileVersion = activeProfile?.version ?? null;
          try { recordedPrompts = (await omms.getCapturedPrompts()).length; } catch { recordedPrompts = null; }

          if (userProfileChars === 0 && userEmail) {
            const query = omms.searchablePrompt((event as { prompt?: string }).prompt ?? "");
            let queryVector: ArrayLike<number> | undefined;
            if (query) {
              try {
                queryVector = await omms.embedWithTimeout(query);
              } catch {
                queryVector = undefined;
              }
            }
            const budget = {
              maxBytes: omms.tokensToByteCeiling(liveConfig.retrievalMaxTokens ?? omms.defaultRetrievalMaxTokens),
              wrapperBytes: omms.retrievalWrapperBytes(),
            };
            const formatted = await omms.formatContextForPrompt(userEmail, { results: [] }, budget, queryVector, liveConfig);
            if (formatted) {
              const wrapped = omms.wrapRetrievalSection(formatted);
              nextSystemPrompt = `${nextSystemPrompt}\n\n${wrapped}`;
              userProfileForced = true;
              ommsChars = countBlockChars(nextSystemPrompt, OMMS_BLOCK);
              userProfileChars = countBlockChars(nextSystemPrompt, USER_PROFILE_BLOCK);
            }
          }
        } catch {
          // A broken profile store must not fail the agent run; the log line records no forced injection.
        }
      }

      let personaIds: string[] = [];
      let personaEstTokens = 0;
      try {
        if (config.personaMode === "on" || config.personaMode === "inject_only") {
          flushPendingPersonaCommit(config.dir);
          const selection = selectForInjection(parsePersona(readText(join(config.dir, "user-preferences.md"))), config.budget);
          personaIds = selection.ids;
          personaEstTokens = selection.estTokens;
          if (selection.text) nextSystemPrompt = `${nextSystemPrompt}\n\n${selection.text}`;
        }
      } catch {
        // A broken persona file must not fail the agent run; the log line shows no injection.
      }

      appendJsonl(join(config.dir, "injections.jsonl"), {
        at: new Date().toISOString(),
        sessionId: ctx.sessionManager.getSessionId(),
        ommsChars,
        userProfileChars,
        userProfileForced,
        profileVersion,
        recordedPrompts,
        personaIds,
        personaEstTokens,
      });
      return nextSystemPrompt !== event.systemPrompt ? { systemPrompt: nextSystemPrompt } : undefined;
    });

    pi.on("agent_settled", async (_event, ctx) => {
      if (config.personaMode !== "on") return;
      try { await learn(pi, ctx, config); } catch { /* learn() logs failures */ }
    });
  };
}

export default function (pi: ExtensionAPI) { createStudyExtension()(pi); }
