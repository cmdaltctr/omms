/**
 * study-extension: the Pi glue for experiment 29 (design D4 to D6).
 *
 * Environment only:
 *   STUDY_DIR             folder for every file below; unset means the extension does nothing
 *   STUDY_PERSONA         "on" or "off" (default off)
 *   STUDY_PERSONA_MODEL   provider/id of the persona model (default openrouter/deepseek/deepseek-v4.1-flash-1017)
 *   STUDY_PERSONA_BUDGET  injection budget in estimated tokens (default 400)
 *   STUDY_PERSONA_CONFIRM_AFTER  sessions of support that confirm an item (default 3)
 *   STUDY_PERSONA_DISJOINT       "off" drops the non-overlapping-files rule (default on)
 *   STUDY_BASE_COMMIT     optional starting commit SHA so agent commits still populate changedFiles
 *
 * Files in STUDY_DIR: injections.jsonl (every arm), and with learned preferences on
 * user-preferences.md, persona-evidence.jsonl, persona-state.json, persona-usage.jsonl.
 * Logs hold sizes, ids, counts and short error codes only, never user text or
 * model replies. Evidence lines do hold the preference sentence: the persona file
 * is the user's own data, and the evidence is its audit trail beside it.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  applyLearning,
  DEFAULT_LEARNING_OPTIONS,
  type LearningOptions,
  buildLearningPrompt,
  type EvidenceEvent,
  mergeChangedFiles,
  parseLearningReply,
  parsePersona,
  renderPersona,
  selectForInjection,
} from "./persona-core.js";

const DEFAULT_MODEL = "openrouter/deepseek/deepseek-v4.1-flash-1017";
const DEFAULT_BUDGET = 400;
const REPLY_MAX_TOKENS = 1024;
const OMMS_BLOCK = /<omms-retrieval>[\s\S]*?<\/omms-retrieval>/g;

interface Config {
  dir: string;
  personaOn: boolean;
  model: string;
  budget: number;
  baseCommit?: string;
  learning: LearningOptions;
}

function readConfig(): Config | undefined {
  const dir = process.env.STUDY_DIR?.trim();
  if (!dir) return undefined;
  const budget = Number(process.env.STUDY_PERSONA_BUDGET);
  const confirmAfter = Number(process.env.STUDY_PERSONA_CONFIRM_AFTER);
  const baseCommit = process.env.STUDY_BASE_COMMIT?.trim() || undefined;
  return {
    dir,
    personaOn: process.env.STUDY_PERSONA?.trim() === "on",
    model: process.env.STUDY_PERSONA_MODEL?.trim() || DEFAULT_MODEL,
    budget: Number.isFinite(budget) && budget > 0 ? budget : DEFAULT_BUDGET,
    baseCommit,
    learning: {
      confirmAfter:
        Number.isInteger(confirmAfter) && confirmAfter > 0 ? confirmAfter : DEFAULT_LEARNING_OPTIONS.confirmAfter,
      requireDisjointFiles: process.env.STUDY_PERSONA_DISJOINT?.trim() !== "off",
    },
  };
}

function appendJsonl(path: string, record: unknown): void {
  appendFileSync(path, `${JSON.stringify(record)}\n`);
}

/** Temp file then rename, so a crash never leaves a half-written file for the next session. */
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

/** Usage figures from a reply whose shape the spike never saw on success, so every field is read defensively. */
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

async function learn(pi: ExtensionAPI, ctx: ExtensionContext, config: Config): Promise<void> {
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
    // An empty list would count as disjoint from every session and switch the rule off.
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
              content: [{ type: "text", text: buildLearningPrompt(file.items, fresh) }],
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
    // A failed request resolves with stopReason "error" rather than throwing.
    if (reply?.stopReason === "error" || reply?.stopReason === "aborted") throw new StudyError("model_error", usage);
    const items = parseLearningReply(textOf(reply?.content), knownIds);
    if (!items) throw new StudyError("bad_reply", usage);

    const session = { sessionId, projectPath: ctx.cwd, changedFiles, at };
    const out = applyLearning(file, evidence, items, session, config.learning);
    writeAtomic(personaPath, renderPersona(out.file));
    for (const event of out.newEvidence) appendJsonl(evidencePath, event);
    // Mark the messages done only after a valid reply, so a failed call changes nothing.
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
    const ommsChars = [...event.systemPrompt.matchAll(OMMS_BLOCK)].reduce((sum, m) => sum + m[0].length, 0);
    let ids: string[] = [];
    let estTokens = 0;
    let block = "";
    try {
      if (config.personaOn) {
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
      personaIds: ids,
      personaEstTokens: estTokens,
    });
    // Return the whole prompt, as OMMS does. Pi ignores every prompt section once an
    // earlier handler has returned a whole prompt, so a section set here would be lost
    // on each prompt where OMMS recalled a memory. event.systemPrompt already holds
    // what the earlier handlers returned.
    return block ? { systemPrompt: `${event.systemPrompt}\n\n${block}` } : undefined;
  });

  pi.on("agent_settled", async (_event, ctx) => {
    if (!config.personaOn) return;
    try {
      await learn(pi, ctx, config);
    } catch {
      // learn() logs its own failures; a failed log write must still not fail the run.
    }
  });
}
