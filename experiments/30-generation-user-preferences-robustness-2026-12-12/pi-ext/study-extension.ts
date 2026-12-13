/**
 * study-extension: the Pi glue for Experiment 30 (Studies A, B, and C).
 *
 * Extends Experiment 29's read-only study-extension with:
 * - STUDY_PERSONA="inject_only" for Study A Arm O_sys (injects pre-seeded
 *   user-preferences.md via the exact same <user-preferences> channel and
 *   400-token selector as Arm P, logs injections.jsonl, skips agent_settled learning).
 * - userProfileChars logging in injections.jsonl so Study A Arm U can audit
 *   actual <user_profile> prompt injections alongside <omms-retrieval> chars.
 *
 * Pure persona logic is imported directly from Experiment 29's read-only
 * persona-core.ts so Experiment 29 remains untouched.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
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
const QUOTED_XML_BLOCK = /<(issue|problem_statement|bug|error|traceback|quote)\b[^>]*>[\s\S]*?<\/\1>/gi;
const FENCE_OPEN = /^\s{0,3}(`{3,}|~{3,})/;
const REVERSAL_CUE =
  /\b(?:stop|don't|do not|no longer|no more(?!\s+than\b)|never|drop|remove|exclude|leave out|forget|scratch|omit|skip|cease|quit|disable|turn off|revert|instead of|changed my mind|change my mind|not\s+(?:anymore|want|need|include|add|use|start|end))\b/i;
const STOP_WORDS = new Set([
  "with",
  "from",
  "that",
  "this",
  "your",
  "into",
  "only",
  "each",
  "every",
  "when",
  "then",
  "than",
  "have",
  "been",
  "will",
  "should",
  "would",
  "could",
  "must",
  "make",
  "sure",
  "always",
  "include",
  "including",
  "line",
  "lines",
  "note",
  "section",
  "message",
  "messages",
  "final",
  "reply",
  "replies",
  "text",
  "code",
  "file",
  "files",
  "function",
  "method",
]);

/** Strip pasted issue descriptions, fenced code (respecting fence length and unclosed fences), and markdown blockquotes (including lazy continuations). */
export function stripQuotedIssueText(text: string): string {
  const withoutXml = text.replace(QUOTED_XML_BLOCK, " ");
  const out: string[] = [];
  let fenceChar = "";
  let fenceLen = 0;
  let inQuoteParagraph = false;

  for (const line of withoutXml.split(/\r?\n/)) {
    if (fenceLen > 0) {
      const closeRe = new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(line)) {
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
      if (line.trim() === "") {
        inQuoteParagraph = false;
      }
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
  const cleaned = userTexts.map(stripQuotedIssueText);
  const base = buildLearningPrompt(items, cleaned);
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
  if (reversalUnits.length === 0) {
    return modelItems.filter((item) => !("contradicts" in item));
  }
  const byId = new Map(knownItems.map((item) => [item.id, item]));
  const matchesTarget = (target: PersonaItem): boolean => {
    const keywords = itemKeywords(target.text);
    return (
      keywords.length > 0 &&
      reversalUnits.some((unit) => {
        const low = unit.toLowerCase();
        return keywords.some((kw) => low.includes(kw));
      })
    );
  };
  const anyKnownNamed = knownItems.some(matchesTarget);
  return modelItems.filter((item) => {
    if (!("contradicts" in item)) return true;
    const target = byId.get(item.contradicts);
    if (!target || !anyKnownNamed) return true;
    return matchesTarget(target);
  });
}

export type PersonaMode = "off" | "on" | "inject_only";

export interface StudyConfig {
  dir: string;
  personaMode: PersonaMode;
  model: string;
  budget: number;
  baseCommit?: string;
  learning: LearningOptions;
}

export function parsePersonaMode(raw: string | undefined): PersonaMode {
  const mode = raw?.trim();
  if (mode === "on" || mode === "inject_only") return mode;
  return "off";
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

function appendJsonl(path: string, record: unknown): void {
  appendFileSync(path, `${JSON.stringify(record)}\n`);
}

function writeAtomic(path: string, text: string): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

function readText(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

function readEvidence(path: string): EvidenceEvent[] {
  return readText(path)
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as EvidenceEvent);
}

function readState(path: string): Record<string, number> {
  const text = readText(path);
  if (!text) return {};
  const data = JSON.parse(text) as { processed?: Record<string, number> };
  return data.processed ?? {};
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
  return {
    input: num("input"),
    output: num("output"),
    cacheRead: num("cacheRead"),
    cacheWrite: num("cacheWrite"),
    cacheWrite1h: num("cacheWrite1h"),
  };
}

const ZERO_USAGE = usageOf(undefined);

class StudyError extends Error {
  constructor(
    readonly code: string,
    readonly usage: Record<string, number> = ZERO_USAGE,
  ) {
    super(code);
  }
}

async function learn(pi: ExtensionAPI, ctx: ExtensionContext, config: StudyConfig): Promise<void> {
  const sessionId = ctx.sessionManager.getSessionId();
  const statePath = join(config.dir, "persona-state.json");
  const personaPath = join(config.dir, "user-preferences.md");
  const evidencePath = join(config.dir, "persona-evidence.jsonl");
  const processed = readState(statePath);
  const texts = userTexts(ctx);
  const fresh = texts.slice(processed[sessionId] ?? 0);
  if (fresh.length === 0) return;

  const at = new Date().toISOString();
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
      reply = await ctx.modelRegistry.complete(
        model,
        {
          messages: [
            {
              role: "user",
              content: [{ type: "text", text: buildGuardedLearningPrompt(file.items, fresh) }],
              timestamp: Date.now(),
            },
          ],
        },
        { maxTokens: REPLY_MAX_TOKENS },
      );
    } catch {
      throw new StudyError("model_threw");
    }
    const usage = usageOf(reply);
    if (reply?.stopReason === "error" || reply?.stopReason === "aborted") throw new StudyError("model_error", usage);
    const parsedItems = parseLearningReply(textOf(reply?.content), knownIds);
    if (!parsedItems) throw new StudyError("bad_reply", usage);
    const items = guardContradictions(parsedItems, fresh, file.items);

    const session = { sessionId, projectPath: ctx.cwd, changedFiles, at };
    const out = applyLearning(file, evidence, items, session, config.learning);
    writeAtomic(personaPath, renderPersona(out.file));
    for (const event of out.newEvidence) appendJsonl(evidencePath, event);
    writeAtomic(statePath, `${JSON.stringify({ processed: { ...processed, [sessionId]: texts.length } }, null, 2)}\n`);
    const c = out.changes;
    log(true, usage, {
      changes: {
        added: c.added.length,
        supported: c.supported.length,
        confirmed: c.confirmed.length,
        retired: c.retired.length,
        skipped: c.skipped,
      },
    });
  } catch (error) {
    const known = error instanceof StudyError;
    log(false, known ? error.usage : ZERO_USAGE, { error: known ? error.code : "internal_error", changes: null });
  }
}

export default function (pi: ExtensionAPI) {
  const config = readConfig();
  if (!config) return;
  mkdirSync(config.dir, { recursive: true });

  pi.on("before_agent_start", async (event, ctx) => {
    const ommsChars = countBlockChars(event.systemPrompt, OMMS_BLOCK);
    const userProfileChars = countBlockChars(event.systemPrompt, USER_PROFILE_BLOCK);
    let ids: string[] = [];
    let estTokens = 0;
    let block = "";
    try {
      if (config.personaMode === "on" || config.personaMode === "inject_only") {
        const selection = selectForInjection(parsePersona(readText(join(config.dir, "user-preferences.md"))), config.budget);
        block = selection.text;
        ids = selection.ids;
        estTokens = selection.estTokens;
      }
    } catch {
      // A broken persona file must not fail the agent run; the log line shows no injection.
    }
    appendJsonl(join(config.dir, "injections.jsonl"), {
      at: new Date().toISOString(),
      sessionId: ctx.sessionManager.getSessionId(),
      ommsChars,
      userProfileChars,
      personaIds: ids,
      personaEstTokens: estTokens,
    });
    return block ? { systemPrompt: `${event.systemPrompt}\n\n${block}` } : undefined;
  });

  pi.on("agent_settled", async (_event, ctx) => {
    if (config.personaMode !== "on") return;
    try {
      await learn(pi, ctx, config);
    } catch {
      // learn() logs its own failures; a failed log write must still not fail the run.
    }
  });
}
