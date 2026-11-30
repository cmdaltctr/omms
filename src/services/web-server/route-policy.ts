import { isAuthorizedApiRequest } from "../auth-token.js";
import { isLoopbackAddress } from "../web-api-auth.js";

/** Default byte cap (2 MB) for JSON endpoints outside space-transfer imports. */
export const DEFAULT_JSON_BODY_CAP_BYTES = 2 * 1024 * 1024;
/** Maximum IDs accepted by bulk-delete routes. */
export const BULK_DELETE_MAX = 500;

/** Host-level settings that only a caller on this machine may modify. */
export const HOST_LEVEL_SETTINGS_KEYS: ReadonlySet<string> = new Set([
  "memoryApiUrl",
  "memoryApiKey",
  "rerankerApiUrl",
  "rerankerApiKey",
  "claudeConfigDir",
  "skillFolders",
  "skillLearning",
  "skillLearningRedact",
]);

export class JsonBodyError extends Error {
  constructor(
    readonly status: 400 | 413,
    readonly code: "invalid-json" | "payload-too-large",
    message: string
  ) {
    super(message);
    this.name = "JsonBodyError";
  }
}

/** True only when the peer socket is loopback and the local machine API token matches. */
export function isLocalMachineRequest(req: Request, remoteAddress: string | undefined): boolean {
  return isLoopbackAddress(remoteAddress) && isAuthorizedApiRequest(req);
}

/** Clamp an integer query parameter cleanly without NaN, Infinity, or SQLite negative-LIMIT issues. */
export function clampInt(
  raw: string | number | null | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(parsed)));
}

/**
 * Stream-read a JSON request body up to `maxBytes`, aborting chunked bodies as
 * soon as the byte budget is exceeded instead of buffering into RAM first.
 */
export async function readCappedJsonBody(
  req: Request,
  maxBytes: number = DEFAULT_JSON_BODY_CAP_BYTES,
  options: { allowEmptyObject?: boolean; tooLargeMessage?: string } = {}
): Promise<unknown> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new JsonBodyError(
      413,
      "payload-too-large",
      options.tooLargeMessage ?? `Request body exceeds ${maxBytes} bytes.`
    );
  }

  let text: string;
  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new JsonBodyError(
              413,
              "payload-too-large",
              options.tooLargeMessage ?? `Request body exceeds ${maxBytes} bytes.`
            );
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    text = new TextDecoder().decode(merged);
  } else {
    text = await req.text();
    if (Buffer.byteLength(text, "utf-8") > maxBytes) {
      throw new JsonBodyError(
        413,
        "payload-too-large",
        options.tooLargeMessage ?? `Request body exceeds ${maxBytes} bytes.`
      );
    }
  }

  if (!text.trim() && options.allowEmptyObject) {
    return {};
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new JsonBodyError(400, "invalid-json", "The request body is not valid JSON.");
  }
}

/** Read a plain-object JSON body, rejecting arrays, primitives, and `null`. */
export async function readCappedJsonObject(
  req: Request,
  maxBytes: number = DEFAULT_JSON_BODY_CAP_BYTES,
  options: { allowEmptyObject?: boolean } = {}
): Promise<Record<string, unknown>> {
  const parsed = await readCappedJsonBody(req, maxBytes, options);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new JsonBodyError(400, "invalid-json", "The request body must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

export { redactSecrets, type RedactableSecretConfig } from "../../utils/redact-secrets.js";
