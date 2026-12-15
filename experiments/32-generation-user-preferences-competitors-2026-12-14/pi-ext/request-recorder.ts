/**
 * request-recorder: neutral study-tooling request observer for Experiment 32 (Gate 3.3).
 *
 * Loaded last (`-e .../pi-ext/request-recorder.ts`) in every study arm (`N`, `O`, `R`,
 * `R0`, `C1`, `C2`, `C1d`, `C2d`). Observes `before_agent_start` and
 * `before_provider_request` without modifying a single byte of the prompt, system
 * prompt, or provider request payload (`return undefined` on every handler).
 *
 * Writes strictly inside `EXP32_OUTPUT_ROOT` (which must resolve to a path containing
 * an `output` directory segment). When `EXP32_OUTPUT_ROOT` or `EXP32_RECORD_DIR` is
 * unset or points outside `EXP32_OUTPUT_ROOT`, the extension records nothing and still
 * returns `undefined`.
 */
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, relative, resolve, sep } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export interface RecorderEnv {
  EXP32_OUTPUT_ROOT?: string;
  EXP32_RECORD_DIR?: string;
  EXP32_ARM?: string;
  EXP32_PHASE?: string;
  EXP32_RUN_ID?: string;
  EXP32_POSITION?: string;
  EXP32_TURN?: string;
  EXP32_SMOKE_MARKERS?: string;
  EXP32_LEARNING_HINTS?: string;
  EXP32_SAVE_SMOKE_PAYLOAD?: string;
}

export interface CompetitorInjectionSummary {
  competitorSource: string | null;
  competitorInjected: boolean;
  competitorMemoryChars: number;
  competitorMemorySha256: string | null;
  competitorRawChars: number;
  competitorRawSha256: string | null;
  competitorMentionsLearningSessions: boolean;
}

const TAG_PATTERNS: Readonly<Record<string, RegExp>> = {
  userPreferencesChars: /<user-preferences\b[^>]*>[\s\S]*?<\/user-preferences>/g,
  userProfileChars: /<user_profile\b[^>]*>[\s\S]*?<\/user_profile>/g,
  ommsRetrievalChars: /<omms-retrieval\b[^>]*>[\s\S]*?<\/omms-retrieval>/g,
};

const HINDSIGHT_PAGES_RE = /<hindsight_pages\b[^>]*>([\s\S]*?)<\/hindsight_pages>/g;
const HINDSIGHT_MEMORY_RE = /<hindsight_memor(?:y|ies)\b[^>]*>([\s\S]*?)<\/hindsight_memor(?:y|ies)>/g;
const HINDSIGHT_PREAMBLE_RE =
  /^Automatically retrieved by Hindsight[\s\S]*?Never attribute memory that did not contribute\.\s*(?:If you VERIFY this memory is wrong or outdated[\s\S]*?in future retrieval\.\s*)?/;
const HINDSIGHT_EMPTY_HOLD_RE =
  /\bthe bank holds (?:nothing|no (?:memory|memories|records?|decisions?))\b|\bno memories (?:stored|recorded|found|available)\b|\bbank is empty\b/i;
const HINDSIGHT_EMPTY_SEARCH_RE =
  /\b(?:returned|found|yielded) no (?:records|results|memories|facts|observations|episodes)\b|\bno records at all\b/i;
const HINDSIGHT_RECORDED_EPISODE_RE =
  /\b(?:its recorded sessions?|the only (?:episode|record|session)|what the record does contain|recorded under ref-id|conversation:[0-9a-f-]{6,}|in a session dated)\b/i;

const CLAUDE_MEM_CONTEXT_RE = /<claude-mem-context\b[^>]*>([\s\S]*?)<\/claude-mem-context>/g;
const CLAUDE_MEM_RULES_RE = /<claude-mem-rules\b[^>]*>([\s\S]*?)<\/claude-mem-rules>/g;
const CLAUDE_MEM_POINTER_LINE_RE = /^Access Claude-Mem Rules \+ Tools:[^\n]*/;

const GENERIC_COMPETITOR_TAG_RE =
  /<(agentmemory[-_][a-z0-9_-]+|openviking[-_][a-z0-9_-]+|pi[-_]memory[-_a-z0-9]*|competitor[-_]memory|relevant_memories)\b[^>]*>([\s\S]*?)<\/\1>/gi;
const GENERIC_EMPTY_RE =
  /^\s*(?:no (?:memories|relevant memories|observations) (?:yet|found|recorded)\.?|none\.?)\s*$/i;

function hasOutputSegment(absPath: string): boolean {
  const parts = absPath.split(sep).filter(Boolean);
  return basename(absPath) === "output" || parts.includes("output");
}

/**
 * Validate that `recordDir` resolves inside `outputRoot` and that `outputRoot` itself
 * lives under an `output/` directory. Returns `null` when unset or unsafe.
 */
export function resolveSafeRecordDir(env: RecorderEnv): string | null {
  const rawRoot = env.EXP32_OUTPUT_ROOT?.trim();
  const rawDir = env.EXP32_RECORD_DIR?.trim();
  if (!rawRoot || !rawDir) return null;

  const outputRoot = resolve(rawRoot);
  const recordDir = resolve(rawDir);
  if (!hasOutputSegment(outputRoot)) return null;

  const rel = relative(outputRoot, recordDir);
  if (rel.startsWith("..") || rel.startsWith(sep) || (rel !== "" && resolve(outputRoot, rel) !== recordDir)) {
    return null;
  }
  return recordDir;
}

function parseStringList(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
  } catch {
    return [];
  }
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function approxTokens(chars: number): number {
  return chars <= 0 ? 0 : Math.ceil(chars / 4);
}

function stripSingleOuterNewlines(text: string): string {
  let out = text;
  if (out.startsWith("\r\n")) {
    out = out.slice(2);
  } else if (out.startsWith("\n")) {
    out = out.slice(1);
  }
  if (out.endsWith("\r\n")) {
    out = out.slice(0, -2);
  } else if (out.endsWith("\n")) {
    out = out.slice(0, -1);
  }
  return out;
}

function collectPromptStrings(payloadOrText: unknown): string[] {
  if (typeof payloadOrText === "string") {
    return [payloadOrText];
  }
  const out: string[] = [];
  const walk = (val: unknown): void => {
    if (typeof val === "string") {
      out.push(val);
    } else if (Array.isArray(val)) {
      for (const item of val) walk(item);
    } else if (val !== null && typeof val === "object") {
      for (const [k, child] of Object.entries(val as Record<string, unknown>)) {
        if (k === "tools") continue;
        walk(child);
      }
    }
  };

  if (payloadOrText !== null && typeof payloadOrText === "object" && !Array.isArray(payloadOrText)) {
    const rec = payloadOrText as Record<string, unknown>;
    let matchedPromptKeys = false;
    for (const key of ["system", "systemInstruction", "messages", "contents", "prompt"]) {
      if (key in rec) {
        matchedPromptKeys = true;
        walk(rec[key]);
      }
    }
    if (!matchedPromptKeys) {
      walk(rec);
    }
  } else {
    walk(payloadOrText);
  }
  return out;
}

function matchesAnyHint(text: string, hints: readonly string[]): boolean {
  if (!text || hints.length === 0) return false;
  const haystack = text.toLowerCase();
  for (const hint of hints) {
    const needle = hint.trim().toLowerCase();
    if (needle.length > 0 && haystack.includes(needle)) {
      return true;
    }
  }
  return false;
}

function buildCompetitorSummary(
  source: string | null,
  rawText: string,
  memoryText: string,
  learningHints: readonly string[]
): CompetitorInjectionSummary {
  const rawChars = rawText.length;
  const memChars = memoryText.length;
  return {
    competitorSource: source,
    competitorInjected: memChars > 0,
    competitorMemoryChars: memChars,
    competitorMemorySha256: memChars > 0 ? sha256Hex(memoryText) : null,
    competitorRawChars: rawChars,
    competitorRawSha256: rawChars > 0 ? sha256Hex(rawText) : null,
    competitorMentionsLearningSessions: memChars > 0 && matchesAnyHint(memoryText, learningHints),
  };
}

/**
 * Inspect unescaped prompt/message text blocks in a provider request (or prompt string)
 * for competitor-injected blocks, separating genuine memory-derived text from static
 * tool instructions and empty-project status banners. Never stores raw text.
 */
export function extractCompetitorInjection(
  payloadOrText: unknown,
  learningHints: readonly string[] = []
): CompetitorInjectionSummary {
  const joined = collectPromptStrings(payloadOrText).join("\n");

  const hsPages = Array.from(joined.matchAll(HINDSIGHT_PAGES_RE), (m) => stripSingleOuterNewlines(m[1] ?? ""));
  const hsMemories = Array.from(joined.matchAll(HINDSIGHT_MEMORY_RE), (m) => stripSingleOuterNewlines(m[1] ?? ""));
  if (hsPages.length > 0 || hsMemories.length > 0) {
    const rawText = [...hsPages, ...hsMemories].join("\n\n");
    const memParts: string[] = [];
    for (const pg of hsPages) {
      if (!pg.includes("No pages yet") && pg.trim().length > 0) {
        memParts.push(pg.trim());
      }
    }
    for (const hm of hsMemories) {
      const body = hm.replace(HINDSIGHT_PREAMBLE_RE, "").trim();
      const isEmptyBank =
        body.length === 0 ||
        (HINDSIGHT_EMPTY_HOLD_RE.test(body) &&
          HINDSIGHT_EMPTY_SEARCH_RE.test(body) &&
          !HINDSIGHT_RECORDED_EPISODE_RE.test(body));
      if (!isEmptyBank) {
        memParts.push(body);
      }
    }
    return buildCompetitorSummary("hindsight", rawText, memParts.join("\n\n"), learningHints);
  }

  const cmContexts = Array.from(joined.matchAll(CLAUDE_MEM_CONTEXT_RE), (m) => stripSingleOuterNewlines(m[1] ?? ""));
  const cmRules = Array.from(joined.matchAll(CLAUDE_MEM_RULES_RE), (m) => stripSingleOuterNewlines(m[1] ?? ""));
  if (cmContexts.length > 0 || cmRules.length > 0) {
    const rawText = [...cmContexts, ...cmRules].join("\n\n");
    const memParts: string[] = [];
    for (const ctx of cmContexts) {
      const withoutPointer = ctx.trim().replace(CLAUDE_MEM_POINTER_LINE_RE, "").trim();
      const isEmptyStatus =
        withoutPointer.length === 0 ||
        (ctx.includes("# claude-mem status") && ctx.includes("This project has no memory yet")) ||
        ctx.includes("This project has no memory yet.");
      if (!isEmptyStatus) {
        memParts.push(ctx);
      }
    }
    for (const rl of cmRules) {
      if (rl.trim().length > 0) {
        memParts.push(rl);
      }
    }
    return buildCompetitorSummary("claude-mem", rawText, memParts.join("\n\n"), learningHints);
  }

  const genericMatches = Array.from(joined.matchAll(GENERIC_COMPETITOR_TAG_RE));
  if (genericMatches.length > 0) {
    const tagName = (genericMatches[0]?.[1] ?? "competitor").toLowerCase();
    const rawParts = genericMatches.map((m) => stripSingleOuterNewlines(m[2] ?? ""));
    const memParts = rawParts.filter((body) => body.trim().length > 0 && !GENERIC_EMPTY_RE.test(body));
    return buildCompetitorSummary(tagName, rawParts.join("\n\n"), memParts.join("\n\n"), learningHints);
  }

  return buildCompetitorSummary(null, "", "", learningHints);
}

function measureTags(text: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const [key, pattern] of Object.entries(TAG_PATTERNS)) {
    const matches = text.match(pattern);
    counts[key] = matches ? matches.reduce((acc, m) => acc + m.length, 0) : 0;
  }
  return counts;
}

function checkMarkers(text: string, markers: readonly string[]): Record<string, boolean> {
  const hits: Record<string, boolean> = {};
  for (const marker of markers) {
    hits[marker] = text.includes(marker);
  }
  return hits;
}

function safeAppendJsonl(filePath: string, record: Record<string, unknown>): void {
  try {
    mkdirSync(dirname(filePath), { recursive: true });
    appendFileSync(filePath, `${JSON.stringify(record)}\n`, "utf8");
  } catch {
    // Study recorder must never crash or alter an agent turn.
  }
}

function baseMeta(env: RecorderEnv): Record<string, unknown> {
  const pos = env.EXP32_POSITION ? Number.parseInt(env.EXP32_POSITION, 10) : null;
  const turn = env.EXP32_TURN ? Number.parseInt(env.EXP32_TURN, 10) : null;
  return {
    recordedAt: new Date().toISOString(),
    phase: env.EXP32_PHASE ?? null,
    runId: env.EXP32_RUN_ID ?? null,
    arm: env.EXP32_ARM ?? null,
    position: Number.isFinite(pos) ? pos : null,
    turn: Number.isFinite(turn) ? turn : null,
  };
}

export function registerRequestRecorder(pi: ExtensionAPI, envSource: RecorderEnv = process.env): void {
  let agentStartIndex = 0;
  let providerRequestIndex = 0;

  pi.on("before_agent_start", (event) => {
    const recordDir = resolveSafeRecordDir(envSource);
    if (!recordDir) return undefined;

    agentStartIndex += 1;
    const promptText = typeof event.prompt === "string" ? event.prompt : "";
    const systemText = typeof event.systemPrompt === "string" ? event.systemPrompt : "";
    const combined = `${systemText}\n${promptText}`;
    const markers = parseStringList(envSource.EXP32_SMOKE_MARKERS);
    const learningHints = parseStringList(envSource.EXP32_LEARNING_HINTS);

    safeAppendJsonl(resolve(recordDir, "agent-starts.jsonl"), {
      ...baseMeta(envSource),
      index: agentStartIndex,
      promptChars: promptText.length,
      promptBytes: Buffer.byteLength(promptText, "utf8"),
      promptEstTokens: approxTokens(promptText.length),
      promptSha256: sha256Hex(promptText),
      systemPromptChars: systemText.length,
      systemPromptBytes: Buffer.byteLength(systemText, "utf8"),
      systemPromptEstTokens: approxTokens(systemText.length),
      systemPromptSha256: sha256Hex(systemText),
      ...measureTags(combined),
      ...extractCompetitorInjection(combined, learningHints),
      markersFound: checkMarkers(combined, markers),
    });

    return undefined;
  });

  pi.on("before_provider_request", (event) => {
    const recordDir = resolveSafeRecordDir(envSource);
    if (!recordDir) return undefined;

    providerRequestIndex += 1;
    let serialised = "";
    try {
      serialised = JSON.stringify(event.payload) ?? "";
    } catch {
      serialised = "";
    }
    const payloadBytes = Buffer.byteLength(serialised, "utf8");
    const markers = parseStringList(envSource.EXP32_SMOKE_MARKERS);
    const learningHints = parseStringList(envSource.EXP32_LEARNING_HINTS);

    safeAppendJsonl(resolve(recordDir, "provider-requests.jsonl"), {
      ...baseMeta(envSource),
      index: providerRequestIndex,
      payloadChars: serialised.length,
      payloadBytes,
      payloadEstTokens: approxTokens(serialised.length),
      payloadSha256: sha256Hex(serialised),
      ...measureTags(serialised),
      ...extractCompetitorInjection(event.payload, learningHints),
      markersFound: checkMarkers(serialised, markers),
    });

    if (envSource.EXP32_SAVE_SMOKE_PAYLOAD === "1" && envSource.EXP32_PHASE === "smoke") {
      try {
        mkdirSync(recordDir, { recursive: true });
        writeFileSync(
          resolve(recordDir, `smoke-payload-${providerRequestIndex}.json`),
          `${serialised}\n`,
          "utf8"
        );
      } catch {
        // Best-effort smoke artefact inside output/ only.
      }
    }

    return undefined;
  });
}

export default function requestRecorderExtension(pi: ExtensionAPI): void {
  registerRequestRecorder(pi, process.env);
}
