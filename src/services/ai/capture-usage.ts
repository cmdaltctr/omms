import type { CaptureTokenUsage } from "../../core/host.js";

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function tokenCount(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value === 0 ? 0 : value;
}

function normaliseUsage(
  input: unknown,
  output: unknown,
  cacheRead: unknown,
  cacheWrite: unknown
): CaptureTokenUsage | undefined {
  const usage: CaptureTokenUsage = {
    inputTokens: tokenCount(input),
    outputTokens: tokenCount(output),
    cacheReadTokens: tokenCount(cacheRead),
    cacheWriteTokens: tokenCount(cacheWrite),
  };
  if (
    usage.inputTokens === null &&
    usage.outputTokens === null &&
    usage.cacheReadTokens === null &&
    usage.cacheWriteTokens === null
  ) {
    return undefined;
  }
  return usage;
}

function sumField(leftValue: unknown, rightValue: unknown): number | null {
  const left = tokenCount(leftValue);
  const right = tokenCount(rightValue);
  if (left === null && right === null) return null;
  return (left ?? 0) + (right ?? 0);
}

/**
 * Normalise a capture token usage object so every field is a non-negative
 * finite number or null, regardless of what the caller or provider attached.
 */
export function sanitiseCaptureUsage(usage: unknown): CaptureTokenUsage {
  const record = asRecord(usage);
  return {
    inputTokens: tokenCount(record?.inputTokens),
    outputTokens: tokenCount(record?.outputTokens),
    cacheReadTokens: tokenCount(record?.cacheReadTokens),
    cacheWriteTokens: tokenCount(record?.cacheWriteTokens),
  };
}

/**
 * Sum two capture token usage records across iterations of a tool-call loop.
 * A field remains null only when both sides are null or absent.
 */
export function addCaptureUsage(
  a: CaptureTokenUsage | undefined,
  b: CaptureTokenUsage | undefined
): CaptureTokenUsage | undefined {
  if (!a) return b;
  if (!b) return a;
  return normaliseUsage(
    sumField(a.inputTokens, b.inputTokens),
    sumField(a.outputTokens, b.outputTokens),
    sumField(a.cacheReadTokens, b.cacheReadTokens),
    sumField(a.cacheWriteTokens, b.cacheWriteTokens)
  );
}

/** Extract capture token usage from an Anthropic Messages API `usage` payload. */
export function usageFromAnthropic(raw: unknown): CaptureTokenUsage | undefined {
  const record = asRecord(raw);
  if (!record) return undefined;
  return normaliseUsage(
    record.input_tokens,
    record.output_tokens,
    record.cache_read_input_tokens,
    record.cache_creation_input_tokens
  );
}

/** Extract capture token usage from an OpenAI Chat Completions API `usage` payload. */
export function usageFromOpenAIChat(raw: unknown): CaptureTokenUsage | undefined {
  const record = asRecord(raw);
  if (!record) return undefined;
  const details = asRecord(record.prompt_tokens_details);
  return normaliseUsage(
    record.prompt_tokens,
    record.completion_tokens,
    details?.cached_tokens,
    null
  );
}

/** Extract capture token usage from an OpenAI Responses API `usage` payload. */
export function usageFromOpenAIResponses(raw: unknown): CaptureTokenUsage | undefined {
  const record = asRecord(raw);
  if (!record) return undefined;
  const details = asRecord(record.input_tokens_details);
  return normaliseUsage(record.input_tokens, record.output_tokens, details?.cached_tokens, null);
}

/** Extract capture token usage from a Gemini `usageMetadata` payload. */
export function usageFromGemini(raw: unknown): CaptureTokenUsage | undefined {
  const record = asRecord(raw);
  if (!record) return undefined;
  return normaliseUsage(
    record.promptTokenCount,
    sumField(record.candidatesTokenCount, record.thoughtsTokenCount),
    record.cachedContentTokenCount,
    null
  );
}

/** Extract capture token usage from a Pi assistant reply `usage` payload. */
export function usageFromPi(raw: unknown): CaptureTokenUsage | undefined {
  const record = asRecord(raw);
  if (!record) return undefined;
  return normaliseUsage(record.input, record.output, record.cacheRead, record.cacheWrite);
}
