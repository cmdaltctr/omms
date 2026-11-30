import {
  getEmbeddingApiKey,
  getEmbeddingApiUrl,
  getEmbeddingCacheDir,
  getEmbeddingModel,
  getEmbeddingUseTaskPrefixes,
} from "./storage/active-space-access.js";
import { log } from "./logger.js";
import {
  formatOnnxruntimeInitError,
  prepareOnnxruntimeForTransformers,
} from "./onnxruntime-resolve.js";
import { createRuntimeRequire } from "./runtime-require.js";

const requireFromHere = createRuntimeRequire(import.meta);

const TIMEOUT_MS = 30000;
const GLOBAL_EMBEDDING_KEY = Symbol.for("omms.embedding.instance");
const MAX_CACHE_SIZE = 100;

export type EmbeddingTask = "document" | "query";

export type EmbedOptions = {
  task?: EmbeddingTask;
};

const TASK_PREFIXES: Record<EmbeddingTask, string> = {
  document: "search_document: ",
  query: "search_query: ",
};

/**
 * Apply Nomic-style task prefixes when enabled.
 * Cache keys and API/local inputs should use the returned string.
 */
export function applyEmbeddingTaskPrefix(
  text: string,
  options?: EmbedOptions,
  useTaskPrefixes: boolean = getEmbeddingUseTaskPrefixes()
): string {
  if (!useTaskPrefixes || !options?.task) return text;
  const prefix = TASK_PREFIXES[options.task];
  if (text.startsWith(prefix)) return text;
  return `${prefix}${text}`;
}

type HfTransformers = typeof import("@huggingface/transformers");

let _transformers: {
  pipeline: HfTransformers["pipeline"];
  env: HfTransformers["env"];
} | null = null;

function getTransformersPackageSpecifier(): string {
  // Keep this non-literal so OpenCode/Bun plugin-loader bundling does not eagerly
  // traverse @huggingface/transformers internals during plugin startup. The package
  // is only needed for the local embedding backend, and should stay lazy.
  return ["@huggingface", "transformers"].join("/");
}

async function ensureTransformersLoaded(): Promise<NonNullable<typeof _transformers>> {
  if (_transformers !== null) return _transformers;
  // Pin onnxruntime-node (+ common) to our direct 1.20.1 stack before transformers
  // resolves them (#184 / #210 / #225). Load the CJS export so Module._resolveFilename
  // shim applies — the ESM entry's static import bypasses it under OpenCode nested installs.
  //
  // Critical ordering for OpenCode's Bun --compile host (#210 follow-up):
  // resolve the transformers absolute path BEFORE installOnnxruntimeResolveShim().
  // After the shim is installed, non-onnx Module._resolveFilename fallbacks fail with
  // `Cannot find module '@huggingface/transformers' from ''` even though the package
  // exists. Loading via the pre-resolved absolute path keeps the onnx pin shim active
  // for transformers' nested requires without needing a post-shim package resolve.
  const transformersSpecifier = getTransformersPackageSpecifier();
  let transformersEntry: string;
  try {
    transformersEntry = requireFromHere.resolve(transformersSpecifier);
  } catch (error) {
    throw new Error(
      `Cannot resolve ${transformersSpecifier} before installing the onnxruntime pin shim. ` +
        `Original error: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }

  prepareOnnxruntimeForTransformers();
  const mod = requireFromHere(transformersEntry) as HfTransformers;
  mod.env.allowLocalModels = true;
  mod.env.allowRemoteModels = true;
  // The model cache is shared by every memory space, so it stays in the global path (ADR-041).
  mod.env.cacheDir = getEmbeddingCacheDir();
  // Keep ONNX WASM single-threaded for Bun/Node runtimes without SharedArrayBuffer.
  try {
    (mod.env as any).backends.onnx.wasm.numThreads = 1;
  } catch (e) {
    log("Failed to set wasm.numThreads", { error: String(e) }, "warn");
  }
  _transformers = mod;
  return _transformers!;
}

/**
 * Production transformers load path used by nested OpenCode install fixtures (#210).
 * Prefer this over a separately anchored createRequire() so empty-referrer hosts are covered.
 */
export async function loadLocalTransformersBackend(): Promise<NonNullable<typeof _transformers>> {
  return ensureTransformersLoaded();
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** The settings that choose an embedder; `CONFIG` satisfies it. */
export interface EmbedderSettings {
  embeddingApiUrl?: string;
  embeddingApiKey?: string;
  embeddingModel: string;
  embeddingUseTaskPrefixes?: boolean;
}

/**
 * The server request for an OpenAI-compatible embedder, or null for the
 * built-in model. The URL alone selects the server; the key is optional.
 */
export function embeddingServerRequest(
  settings: EmbedderSettings
): { url: string; headers: Record<string, string> } | null {
  if (!settings.embeddingApiUrl) return null;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (settings.embeddingApiKey) headers.Authorization = `Bearer ${settings.embeddingApiKey}`;
  return { url: `${settings.embeddingApiUrl}/embeddings`, headers };
}

/** Changes whenever the embedder or its input text would change. */
export function embeddingSettingsSignature(settings: EmbedderSettings): string {
  return JSON.stringify([
    settings.embeddingApiUrl ?? "",
    settings.embeddingModel,
    settings.embeddingApiKey ?? "",
    settings.embeddingUseTaskPrefixes ?? false,
  ]);
}

/** The live embedder settings from the store settings reader, built fresh on each call. */
function liveEmbedderSettings(): EmbedderSettings {
  return {
    embeddingApiUrl: getEmbeddingApiUrl(),
    embeddingApiKey: getEmbeddingApiKey(),
    embeddingModel: getEmbeddingModel(),
    embeddingUseTaskPrefixes: getEmbeddingUseTaskPrefixes(),
  };
}

export class EmbeddingService {
  private pipe: any = null;
  private initPromise: Promise<void> | null = null;
  public isWarmedUp: boolean = false;
  /** Set when warmup fails permanently; prevents "initializing forever" (#184). */
  public initError: string | null = null;
  private cache: Map<string, Float32Array> = new Map();
  private signature: string | null = null;
  private settingsGeneration = 0;

  /** `settings` is read on every call, so a config reload reaches the next embed. */
  constructor(private readonly settings: () => EmbedderSettings = liveEmbedderSettings) {}

  /** Drop the loaded model, warm state, and cache when the embedder settings change. */
  private resetIfSettingsChanged(): void {
    const signature = embeddingSettingsSignature(this.settings());
    if (this.signature === signature) return;
    if (this.signature !== null) {
      this.settingsGeneration += 1;
      this.pipe = null;
      this.initPromise = null;
      this.isWarmedUp = false;
      this.initError = null;
    }
    this.clearCache();
    this.signature = signature;
  }

  static getInstance(): EmbeddingService {
    if (!(globalThis as any)[GLOBAL_EMBEDDING_KEY]) {
      (globalThis as any)[GLOBAL_EMBEDDING_KEY] = new EmbeddingService();
    }
    return (globalThis as any)[GLOBAL_EMBEDDING_KEY];
  }

  async warmup(progressCallback?: (progress: any) => void): Promise<void> {
    this.resetIfSettingsChanged();
    if (this.isWarmedUp) return;
    if (this.initError) throw new Error(this.initError);
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.initializeModel(progressCallback);
    return this.initPromise;
  }

  private async initializeModel(progressCallback?: (progress: any) => void): Promise<void> {
    const settings = this.settings();
    const gen = this.settingsGeneration;
    try {
      const server = embeddingServerRequest(settings);
      if (server) {
        // Send a probe request to verify the API endpoint is actually reachable
        // Uses a minimal embedding of "ping" to test the full request pipeline
        const probeResponse = await withTimeout(
          fetch(server.url, {
            method: "POST",
            headers: server.headers,
            body: JSON.stringify({
              input: "ping",
              model: settings.embeddingModel,
            }),
          }),
          TIMEOUT_MS
        );

        if (!probeResponse.ok) {
          throw new Error(
            `Embedding API health check failed: ${probeResponse.status} ${probeResponse.statusText}`
          );
        }

        if (this.settingsGeneration !== gen) {
          throw new Error("Embedding settings changed during warmup");
        }
        this.isWarmedUp = true;
        this.initError = null;
        return;
      }

      // Local model path
      const { pipeline } = await ensureTransformersLoaded();
      const loadedPipe = await pipeline("feature-extraction", settings.embeddingModel, {
        progress_callback: progressCallback,
      });
      if (this.settingsGeneration !== gen) {
        throw new Error("Embedding settings changed during warmup");
      }
      this.pipe = loadedPipe;
      this.isWarmedUp = true;
      this.initError = null;
      log("Embedding model warmed up", { model: settings.embeddingModel });
    } catch (error) {
      const rewritten = formatOnnxruntimeInitError(error);
      if (this.settingsGeneration === gen) {
        this.initPromise = null;
        this.initError = rewritten.message;
      }
      log("Failed to initialize embedding model", { error: rewritten.message }, "error");
      throw rewritten;
    }
  }

  async embed(text: string, options?: EmbedOptions): Promise<Float32Array> {
    this.resetIfSettingsChanged();
    const settings = this.settings();
    const input = applyEmbeddingTaskPrefix(
      text,
      options,
      settings.embeddingUseTaskPrefixes ?? false
    );

    const cached = this.cache.get(input);
    if (cached) return cached;

    if (!this.isWarmedUp && !this.initPromise) {
      await this.warmup();
    }
    if (this.initPromise) {
      await this.initPromise;
    }

    let result: Float32Array;

    const server = embeddingServerRequest(settings);
    if (server) {
      const response = await fetch(server.url, {
        method: "POST",
        headers: server.headers,
        body: JSON.stringify({
          input,
          model: settings.embeddingModel,
        }),
      });

      if (!response.ok) {
        throw new Error(`API embedding failed: ${response.status} ${response.statusText}`);
      }

      const data: any = await response.json();
      result = new Float32Array(data.data[0].embedding);
    } else {
      const output = await this.pipe(input, { pooling: "mean", normalize: true });
      result = new Float32Array(output.data);
    }

    if (this.cache.size >= MAX_CACHE_SIZE) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) this.cache.delete(firstKey);
    }
    this.cache.set(input, result);

    return result;
  }

  async embedWithTimeout(text: string, options?: EmbedOptions): Promise<Float32Array> {
    return withTimeout(this.embed(text, options), TIMEOUT_MS);
  }

  clearCache(): void {
    this.cache.clear();
  }
}

export const embeddingService = EmbeddingService.getInstance();
