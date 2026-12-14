/**
 * In-process bridge between Study E (run.py) and OMMS's built dist/ Claude Code
 * hook API plus Experiment 29's persona-core.ts.
 *
 * Exports pure helpers (findTranscriptPath, extractUserPromptTexts, runRetrieve,
 * runCapture) and a single-shot JSON CLI entrypoint when executed directly.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as configModule from "../../../dist/config.js";
import { parseClaudeTranscript, type ClaudeTranscriptEntry } from "../../../dist/core/claude-conversation.js";
import { stripRetrievalSections } from "../../../dist/core/retrieval.js";
import { selectImportModel } from "../../../dist/importer/model-selection.js";
import { claudeProjectsRoot } from "../../../dist/services/claude-folder.js";
import { memoryClient } from "../../../dist/services/client.js";
import {
  handleClaudeCapture,
  handleClaudeRetrieve,
  startClaudeCodeWorker,
  whenClaudeCaptureIdle,
  type ClaudeHookDeps,
} from "../../../dist/services/hooks/claude-hook-api.js";
import { registerHookRuntime, type HookConfigModule } from "../../../dist/services/hooks/hook-runtime.js";
import {
  applyLearning,
  buildLearningPrompt,
  mergeChangedFiles,
  parseLearningReply,
  parsePersona,
  renderPersona,
  selectForInjection,
  type EvidenceEvent,
} from "../../29-generation-user-persona-2026-12-08/pi-ext/persona-core.js";

/** Explicit Study E rule: confirm after 2 disjoint sessions (not DEFAULT_LEARNING_OPTIONS.confirmAfter = 3). */
export const EXPLICIT_CC_LEARNING_OPTIONS = { confirmAfter: 2, requireDisjointFiles: true } as const;

const DEFAULT_BUDGET_TOKENS = 400;
const DEFAULT_PERSONA_MODEL = "deepseek/deepseek-v4.1-flash-1017";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const REPLY_MAX_TOKENS = 1024;
const GIT_TIMEOUT_MS = 10_000;
const PERSONA_TIMEOUT_MS = 60_000;
const NOISE_PREFIXES = ["<local-command-", "<command-name>", "<command-message>", "<bash-", "<task-notification>"];

export interface RetrieveArgs {
  sessionId: string;
  cwd: string;
  prompt: string;
  studyDir: string;
  transcriptPath?: string;
  budgetTokens?: number;
}

export interface RetrieveResult {
  systemPromptAppend: string;
  ommsChars: number;
  userProfileChars: number;
  personaIds: string[];
  personaEstTokens: number;
}

export interface CaptureArgs {
  sessionId: string;
  cwd: string;
  studyDir: string;
  transcriptPath?: string;
  lastAssistantMessage?: string;
  baseCommit?: string;
  confirmAfter?: number;
  requireDisjointFiles?: boolean;
  personaModel?: string;
  skipPersona?: boolean;
}

export interface LearningChangesSummary {
  added: number;
  supported: number;
  confirmed: number;
  retired: number;
  skipped: number;
}

export interface CaptureResult {
  ok: true;
  transcriptPath: string;
  personaCalled: boolean;
  personaOk: boolean;
  changes: LearningChangesSummary | null;
}

export interface PersonaCompletionResult {
  text: string;
  usage?: Record<string, unknown>;
}

export interface HelperDeps {
  hookDeps?: ClaudeHookDeps;
  completePersona?: (input: { model: string; prompt: string }) => Promise<PersonaCompletionResult>;
}

function ensureHookRuntime(cwd: string): void {
  configModule.initConfig(cwd);
  registerHookRuntime({
    getConfig: () => configModule.CONFIG,
    refreshConfigIfChanged: configModule.refreshConfigIfChanged,
    configModule: configModule as unknown as HookConfigModule,
    selectExternalModels: async () => selectImportModel({}),
  });
}

function appendJsonl(path: string, record: unknown): void {
  appendFileSync(path, `${JSON.stringify(record)}\n`);
}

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
  return (JSON.parse(text) as { processed?: Record<string, number> }).processed ?? {};
}

/** Recursively search `claudeProjectsRoot(claudeConfigDir)` for `<sessionId>.jsonl`. */
export function findTranscriptPath(sessionId: string, claudeConfigDir?: string): string | null {
  const root = claudeProjectsRoot(claudeConfigDir);
  if (!existsSync(root)) return null;
  const target = `${sessionId}.jsonl`;
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.name === target) {
        try {
          if (entry.isFile() || statSync(full).isFile()) return full;
        } catch {
          // Skip unreadable files.
        }
      }
    }
  }
  return null;
}

function rawUserEntryText(entry: ClaudeTranscriptEntry): string | null {
  if (entry.type !== "user" || entry.isMeta === true || entry.isSidechain === true) return null;
  const content = entry.message?.content;
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return null;
  const blocks = content.filter((b) => b && typeof b === "object");
  if (blocks.some((b) => b.type === "tool_result")) return null;
  return blocks
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("\n")
    .trim();
}

/** Extract user prompt texts from a Claude Code JSONL transcript. */
export function extractUserPromptTexts(transcriptText: string): string[] {
  const texts: string[] = [];
  for (const entry of parseClaudeTranscript(transcriptText).entries) {
    const raw = rawUserEntryText(entry);
    if (!raw || NOISE_PREFIXES.some((prefix) => raw.startsWith(prefix))) continue;
    const cleaned = stripRetrievalSections(raw).trim();
    if (cleaned) texts.push(cleaned);
  }
  return texts;
}

function normaliseUsage(raw: Record<string, unknown> | undefined): Record<string, number> {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const details = (raw?.prompt_tokens_details as Record<string, unknown> | undefined) ?? undefined;
  return {
    input: num(raw?.input ?? raw?.prompt_tokens),
    output: num(raw?.output ?? raw?.completion_tokens),
    cacheRead: num(raw?.cacheRead ?? details?.cached_tokens),
    cacheWrite: num(raw?.cacheWrite),
    cacheWrite1h: num(raw?.cacheWrite1h),
  };
}

const ZERO_USAGE = normaliseUsage(undefined);

class PersonaStepError extends Error {
  constructor(
    readonly code: string,
    readonly usage: Record<string, number> = ZERO_USAGE,
  ) {
    super(code);
  }
}

function runGit(cwd: string, args: string[]): string {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", timeout: GIT_TIMEOUT_MS });
  } catch {
    throw new PersonaStepError("git_status_failed");
  }
}

async function callOpenRouter(model: string, prompt: string): Promise<PersonaCompletionResult> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) throw new PersonaStepError("missing_api_key");
  const apiModel = model.replace(/^openrouter\//, "");
  let response: Response;
  try {
    response = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: apiModel,
        messages: [{ role: "user", content: prompt }],
        max_tokens: REPLY_MAX_TOKENS,
        temperature: 0,
        reasoning: { effort: "none" },
      }),
      signal: AbortSignal.timeout(PERSONA_TIMEOUT_MS),
    });
  } catch {
    throw new PersonaStepError("model_threw");
  }
  if (!response.ok) throw new PersonaStepError("model_error");

  let payload: { choices?: Array<{ message?: { content?: unknown } }>; usage?: Record<string, unknown> };
  try {
    payload = (await response.json()) as typeof payload;
  } catch {
    throw new PersonaStepError("bad_reply");
  }
  const usage = normaliseUsage(payload.usage);
  const text = payload.choices?.[0]?.message?.content;
  if (typeof text !== "string") throw new PersonaStepError("bad_reply", usage);
  return { text, usage: payload.usage };
}

export async function runRetrieve(args: RetrieveArgs, deps: HelperDeps = {}): Promise<RetrieveResult> {
  const budgetTokens = args.budgetTokens ?? DEFAULT_BUDGET_TOKENS;
  ensureHookRuntime(args.cwd);
  mkdirSync(args.studyDir, { recursive: true });

  const slug = args.cwd.replace(/[^a-zA-Z0-9]/g, "-") || "workspace";
  const transcriptPath =
    args.transcriptPath ??
    findTranscriptPath(args.sessionId, configModule.CONFIG.claudeConfigDir) ??
    join(claudeProjectsRoot(configModule.CONFIG.claudeConfigDir), slug, `${args.sessionId}.jsonl`);

  const retrieved = await handleClaudeRetrieve(
    {
      event: "user-prompt-submit",
      session_id: args.sessionId,
      cwd: args.cwd,
      prompt: args.prompt,
      transcript_path: transcriptPath,
      notices: false,
    },
    deps.hookDeps,
  );
  const ommsText = retrieved.additionalContext;

  let selection = { ids: [] as string[], text: "", estTokens: 0 };
  try {
    flushPendingPersonaCommit(args.studyDir);
    selection = selectForInjection(parsePersona(readText(join(args.studyDir, "user-preferences.md"))), budgetTokens);
  } catch {
    // A broken persona file never blocks retrieval; injections.jsonl logs zero profile chars.
  }

  const systemPromptAppend = [ommsText, selection.text].filter(Boolean).join("\n\n");
  const ommsChars = ommsText.length;
  const userProfileChars = selection.text.length;

  appendJsonl(join(args.studyDir, "injections.jsonl"), {
    at: new Date().toISOString(),
    sessionId: args.sessionId,
    ommsChars,
    userProfileChars,
    personaIds: selection.ids,
    personaEstTokens: selection.estTokens,
  });

  return {
    systemPromptAppend,
    ommsChars,
    userProfileChars,
    personaIds: selection.ids,
    personaEstTokens: selection.estTokens,
  };
}

async function runPersonaStep(
  args: CaptureArgs,
  resolvedTranscript: string,
  deps: HelperDeps,
): Promise<{ personaCalled: boolean; personaOk: boolean; changes: LearningChangesSummary | null }> {
  mkdirSync(args.studyDir, { recursive: true });
  flushPendingPersonaCommit(args.studyDir);
  const statePath = join(args.studyDir, "persona-state.json");
  const personaPath = join(args.studyDir, "user-preferences.md");
  const evidencePath = join(args.studyDir, "persona-evidence.jsonl");
  const usagePath = join(args.studyDir, "persona-usage.jsonl");

  if (!existsSync(resolvedTranscript)) {
    throw new Error(`Transcript file does not exist: ${resolvedTranscript}`);
  }
  const texts = extractUserPromptTexts(readFileSync(resolvedTranscript, "utf8"));
  const processed = readState(statePath);
  const fresh = texts.slice(processed[args.sessionId] ?? 0);
  if (fresh.length === 0) return { personaCalled: false, personaOk: true, changes: null };

  const personaModel = args.personaModel ?? DEFAULT_PERSONA_MODEL;
  const confirmAfter = args.confirmAfter ?? EXPLICIT_CC_LEARNING_OPTIONS.confirmAfter;
  const requireDisjointFiles = args.requireDisjointFiles ?? EXPLICIT_CC_LEARNING_OPTIONS.requireDisjointFiles;
  const at = new Date().toISOString();
  let incurredUsage = ZERO_USAGE;
  const logUsage = (ok: boolean, usage: Record<string, number>, extra: Record<string, unknown>) =>
    appendJsonl(usagePath, { at, sessionId: args.sessionId, model: personaModel, ...usage, ok, ...extra });

  try {
    const gitStatus = runGit(args.cwd, ["status", "--porcelain", "-uall"]);
    const gitDiff = args.baseCommit ? runGit(args.cwd, ["diff", "--name-only", args.baseCommit]) : "";
    const changedFiles = mergeChangedFiles(gitStatus, gitDiff);

    const evidence = readEvidence(evidencePath);
    const file = parsePersona(readText(personaPath), evidence.map((e) => e.itemId));
    const knownIds = file.items.filter((i) => i.state !== "retired").map((i) => i.id);
    const prompt = buildLearningPrompt(file.items, fresh);

    let reply: PersonaCompletionResult;
    try {
      reply = deps.completePersona
        ? await deps.completePersona({ model: personaModel, prompt })
        : await callOpenRouter(personaModel, prompt);
    } catch (err) {
      if (err instanceof PersonaStepError) throw err;
      throw new PersonaStepError("model_threw");
    }

    const usage = normaliseUsage(reply.usage);
    incurredUsage = usage;
    const items = parseLearningReply(reply.text, knownIds);
    if (!items) throw new PersonaStepError("bad_reply", usage);

    const out = applyLearning(
      file,
      evidence,
      items,
      { sessionId: args.sessionId, projectPath: args.cwd, changedFiles, at },
      { confirmAfter, requireDisjointFiles },
    );
    commitPersonaAtomically(args.studyDir, renderPersona(out.file), [...evidence, ...out.newEvidence], {
      ...processed,
      [args.sessionId]: texts.length,
    });

    const changes: LearningChangesSummary = {
      added: out.changes.added.length,
      supported: out.changes.supported.length,
      confirmed: out.changes.confirmed.length,
      retired: out.changes.retired.length,
      skipped: out.changes.skipped,
    };
    logUsage(true, usage, { changes });
    return { personaCalled: true, personaOk: true, changes };
  } catch (err) {
    const known = err instanceof PersonaStepError;
    logUsage(false, known ? err.usage : incurredUsage, { error: known ? err.code : "internal_error", changes: null });
    return { personaCalled: true, personaOk: false, changes: null };
  }
}

export async function runCapture(args: CaptureArgs, deps: HelperDeps = {}): Promise<CaptureResult> {
  ensureHookRuntime(args.cwd);
  const resolvedTranscript =
    args.transcriptPath ?? findTranscriptPath(args.sessionId, configModule.CONFIG.claudeConfigDir);
  if (!resolvedTranscript) {
    throw new Error(
      `Claude transcript not found for session ${args.sessionId} under ${claudeProjectsRoot(configModule.CONFIG.claudeConfigDir)}`,
    );
  }

  startClaudeCodeWorker();
  handleClaudeCapture(
    {
      session_id: args.sessionId,
      cwd: args.cwd,
      transcript_path: resolvedTranscript,
      last_assistant_message: args.lastAssistantMessage,
      stop_hook_active: false,
    },
    deps.hookDeps,
  );
  await whenClaudeCaptureIdle();

  if (args.skipPersona) {
    return { ok: true, transcriptPath: resolvedTranscript, personaCalled: false, personaOk: true, changes: null };
  }
  const persona = await runPersonaStep(args, resolvedTranscript, deps);
  return { ok: true, transcriptPath: resolvedTranscript, ...persona };
}

function readCliPayload(argv: string[]): Record<string, unknown> {
  let rawJson: string | undefined;
  let actionFlag: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--json" && i + 1 < argv.length) rawJson = argv[++i];
    else if (argv[i] === "--json-file" && i + 1 < argv.length) rawJson = readFileSync(argv[++i]!, "utf8");
    else if (argv[i] === "--action" && i + 1 < argv.length) actionFlag = argv[++i];
  }
  const parsed = JSON.parse(rawJson ?? readFileSync(0, "utf8")) as Record<string, unknown>;
  if (actionFlag && !parsed.action) parsed.action = actionFlag;
  return parsed;
}

async function runCli(): Promise<void> {
  const originalConsoleLog = console.log;
  console.log = (...args: unknown[]) => console.error(...args);
  let exitCode = 0;
  try {
    const payload = readCliPayload(process.argv.slice(2));
    const action = payload.action ?? payload.command;
    let result: unknown;
    if (action === "retrieve") result = await runRetrieve(payload as unknown as RetrieveArgs);
    else if (action === "capture") result = await runCapture(payload as unknown as CaptureArgs);
    else throw new Error(`Unsupported action: ${String(action)}`);
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (err) {
    exitCode = 1;
    const message = err instanceof Error ? err.message : String(err);
    const name = err instanceof Error ? err.name : "Error";
    process.stdout.write(`${JSON.stringify({ ok: false, error: message, name })}\n`);
  } finally {
    console.log = originalConsoleLog;
    try {
      await memoryClient.close();
    } catch {
      // Ignore close errors during shutdown.
    }
  }
  process.exit(exitCode);
}

if (import.meta.main) {
  await runCli();
}
