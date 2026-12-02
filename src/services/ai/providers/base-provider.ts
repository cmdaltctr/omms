import type { CaptureTokenUsage } from "../../../core/host.js";
import { redactSecrets } from "../../../utils/redact-secrets.js";

export interface ToolCallResult {
  success: boolean;
  data?: any;
  error?: string;
  iterations?: number;
  /** The provider's last reported stop reason, e.g. a length limit. */
  stopReason?: string;
  /** The HTTP status of a failed reply, so capture can tell whether a retry may help. */
  httpStatus?: number;
  /** The wait a failed reply asked for in its `Retry-After` header. */
  retryAfterMs?: number;
  /** True when the request got no reply at all: a timeout or a network failure. */
  transportError?: boolean;
  /** Token usage reported by the provider, summed over all calls in the attempt. */
  usage?: CaptureTokenUsage;
}

export interface ProviderConfig {
  model: string;
  apiUrl: string;
  apiKey?: string;
  maxIterations?: number;
  iterationTimeout?: number;
  maxTokens?: number;
  memoryTemperature?: number | false;
  extraParams?: Record<string, unknown>;
}

/**
 * True for a request that never got a reply: an abort by timeout, or the
 * `TypeError` that `fetch` throws for a network failure.
 */
export function isTransportError(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || error instanceof TypeError);
}

/**
 * The capture reason code for a failed tool call. Only an HTTP error or a
 * request with no reply is a call error; any other failure means the model
 * answered with something unusable, which a retry does not fix.
 */
export function toolCallFailureReason(
  result: ToolCallResult,
  lengthStop: boolean
): "truncated" | "call-error" | "schema-mismatch" {
  if (lengthStop) return "truncated";
  if (result.httpStatus !== undefined || result.transportError) return "call-error";
  return "schema-mismatch";
}

/**
 * A validation error message that is safe to log and return. A JSON
 * `SyntaxError` message quotes the start of the model's reply, which can carry
 * conversation content, so it is replaced; validator messages name fields only.
 */
export function describeValidationError(error: unknown): string {
  if (error instanceof SyntaxError) return "tool arguments are not valid JSON";
  if (error instanceof Error) return error.message;
  return "unknown validation error";
}

/**
 * Where a JSON `SyntaxError` stopped, from Node's "at position N" text, or
 * undefined when the runtime gives none. A position near the end of the
 * arguments means a cut-off reply; one far before it means bad escaping.
 */
export function jsonErrorPosition(error: unknown): number | undefined {
  if (!(error instanceof SyntaxError)) return undefined;
  const match = /at position (\d+)/.exec(error.message);
  return match ? Number(match[1]) : undefined;
}

/** Log fields for a failed tool reply: no reply text, only codes and a position. */
export function validationLogFields(error: unknown, stopReason: string | undefined) {
  return {
    error: describeValidationError(error),
    errorType: error instanceof Error ? error.constructor.name : typeof error,
    // "length" means the reply hit the output limit and was cut off.
    stopReason: stopReason ?? null,
    jsonErrorAt: jsonErrorPosition(error) ?? null,
  };
}

export function validationFailureMessage(error: unknown, stopReason: string | undefined): string {
  const cutOff = stopReason === "length" ? " (the reply was cut off)" : "";
  return `Validation failed: ${describeValidationError(error)}${cutOff}`;
}

/** An error body from the API with the configured key removed, so it is safe to log and return. */
export function redactApiKey(text: string, apiKey: string | undefined): string {
  return redactSecrets(text, undefined, [apiKey]);
}

const PROTECTED_KEYS = new Set([
  "model",
  "messages",
  "tools",
  "tool_choice",
  "temperature",
  "input",
  "instructions",
  "conversation",
  "stream",
]);

export function applySafeExtraParams(
  requestBody: Record<string, any>,
  extraParams: Record<string, unknown>
): void {
  for (const [key, value] of Object.entries(extraParams)) {
    if (!PROTECTED_KEYS.has(key)) {
      requestBody[key] = value;
    }
  }
}

export abstract class BaseAIProvider {
  protected config: ProviderConfig;

  constructor(config: ProviderConfig) {
    this.config = config;
  }

  abstract executeToolCall(
    systemPrompt: string,
    userPrompt: string,
    toolSchema: any,
    sessionId: string
  ): Promise<ToolCallResult>;

  abstract getProviderName(): string;

  abstract supportsSession(): boolean;
}
