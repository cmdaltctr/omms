import { randomUUID } from "node:crypto";
import { OPENCODE_EMPTY_REPLY, OPENCODE_NO_JSON_REPLY } from "./opencode-errors.js";
import { CONFIG } from "../../config.js";
import { resolveOpencodeHostModel } from "../../services/ai/live-model-choice.js";
import { buildBoundedSummaryPrompt } from "../../core/capture-context.js";
import { errorHttpStatus, errorRetryAfterMs } from "../../core/capture-retry-policy.js";
import {
  buildCaptureSystemPrompt,
  buildCaptureTool,
  classifyCaptureReply,
  normalizeStopReason,
  parseCaptureSummary,
} from "../../core/extraction.js";
import type {
  AutoCaptureNotification,
  CaptureAttemptDiagnostics,
  CaptureFailureReason,
  CaptureSummary,
  CaptureSummaryRequest,
} from "../../core/host.js";
import { log } from "../../services/logger.js";
import { loadOpencodeProvider } from "./opencode-provider-loader.js";

type Notify = (notification: AutoCaptureNotification) => Promise<void> | void;

/** Reason code for an error thrown on the OpenCode host-model path. */
function hostModelFailureReason(error: unknown): CaptureFailureReason {
  if (error instanceof Error && error.name === "ZodError") return "schema-mismatch";
  if (String(error).includes(OPENCODE_EMPTY_REPLY)) return "empty-text";
  if (String(error).includes(OPENCODE_NO_JSON_REPLY)) return "invalid-json";
  return "call-error";
}

export async function generateOpenCodeAutoCaptureSummary(
  request: CaptureSummaryRequest,
  notify?: Notify
): Promise<CaptureSummary | null> {
  let opencodeProviderError: unknown;
  // Filled per path; when the host model falls back, the external API attempt
  // overwrites it, so the record describes the call that decided the outcome.
  const diagnostics: CaptureAttemptDiagnostics = request.diagnostics ?? {};

  const hostModel = resolveOpencodeHostModel(CONFIG);
  if (hostModel) {
    try {
      if (CONFIG.memoryModel && CONFIG.opencodeProvider) {
        log("opencodeProvider takes precedence over memoryModel for auto-capture");
      }

      const {
        confirmProviderConnected,
        getOpencodeHost,
        generateStructuredOutput,
        resolveOpencodeModelRef,
      } = await loadOpencodeProvider();

      // "inherit" (explicit, or no model configured at all) follows this prompt's session model.
      const { providerID, modelID } = resolveOpencodeModelRef({
        ...hostModel,
        prompt: request.prompt,
      });
      diagnostics.path = "host-model";
      diagnostics.provider = providerID;
      diagnostics.model = modelID;

      if (!(await confirmProviderConnected(providerID))) {
        throw new Error(
          `opencode provider '${providerID}' is not connected. Check your opencode provider configuration.`
        );
      }

      const host = getOpencodeHost();
      if (!host) {
        throw new Error(
          "omms: the OpenCode plugin context is not ready; cannot perform structured-output capture"
        );
      }

      const { detectLanguage, getLanguageName } =
        await import("../../services/language-detector.js");
      const targetLang =
        CONFIG.autoCaptureLanguage === "auto" || !CONFIG.autoCaptureLanguage
          ? detectLanguage(request.userPrompt)
          : CONFIG.autoCaptureLanguage;
      const systemPrompt = buildCaptureSystemPrompt(getLanguageName(targetLang));

      const { z } = await import("zod");
      const schema = z.object({
        summary: z.string(),
        type: z.string(),
        tags: z.array(z.string()),
      });
      const aiPrompt = buildBoundedSummaryPrompt(
        request.context,
        systemPrompt,
        z.toJSONSchema(schema),
        CONFIG.autoCaptureMaxContextBytes
      );
      diagnostics.systemPrompt = systemPrompt;
      diagnostics.userPrompt = aiPrompt;

      const result = await generateStructuredOutput({
        host,
        providerID,
        modelID,
        systemPrompt,
        userPrompt: aiPrompt,
        schema,
        onReply: (reply) => {
          diagnostics.stopReason = normalizeStopReason(reply.finish);
          diagnostics.blockTypes = reply.partTypes;
          diagnostics.rawReply =
            reply.structuredOutput === undefined ? "" : JSON.stringify(reply.structuredOutput);
        },
      });

      return {
        summary: result.summary,
        type: result.type,
        tags: (result.tags || []).map((tag: string) => tag.toLowerCase().trim()),
      };
    } catch (error) {
      opencodeProviderError = error;
      diagnostics.failureReason = hostModelFailureReason(error);
      diagnostics.httpStatus = errorHttpStatus(error);
      diagnostics.retryAfterMs = errorRetryAfterMs(error);
      log(
        "auto-capture: opencode provider failed, falling back to external API",
        {
          error: String(error),
        },
        "warn"
      );
    }
  }

  if (!CONFIG.memoryModel || !CONFIG.memoryApiUrl) {
    if (opencodeProviderError) throw opencodeProviderError;
    throw new Error("External API not configured for auto-capture");
  }

  if (opencodeProviderError && CONFIG.showErrorToasts && notify) {
    const errMsg =
      opencodeProviderError instanceof Error
        ? opencodeProviderError.message
        : String(opencodeProviderError);
    const shortReason = errMsg.length > 100 ? errMsg.substring(0, 100) + "..." : errMsg;
    await Promise.resolve(
      notify({
        title: "Using fallback provider",
        message: `OpenCode provider failed (${shortReason}); using configured fallback.`,
        variant: "warning",
        duration: 5000,
      })
    ).catch(() => {});
  }

  const { AIProviderFactory } = await import("../../services/ai/ai-provider-factory.js");
  const { buildMemoryProviderConfig } = await import("../../services/ai/provider-config.js");
  const { toolCallFailureReason } = await import("../../services/ai/providers/base-provider.js");
  const { detectLanguage, getLanguageName } = await import("../../services/language-detector.js");

  const providerConfig = buildMemoryProviderConfig(CONFIG);
  const provider = AIProviderFactory.createProvider(CONFIG.memoryProvider, providerConfig);
  const targetLang =
    CONFIG.autoCaptureLanguage === "auto" || !CONFIG.autoCaptureLanguage
      ? detectLanguage(request.userPrompt)
      : CONFIG.autoCaptureLanguage;
  const systemPrompt = buildCaptureSystemPrompt(getLanguageName(targetLang));

  const toolSchema = buildCaptureTool("Save the conversation summary as a memory");

  const aiPrompt = buildBoundedSummaryPrompt(
    request.context,
    systemPrompt,
    toolSchema,
    CONFIG.autoCaptureMaxContextBytes
  );
  const captureSessionID = `auto-capture-${request.prompt?.id ?? request.sessionId}-${randomUUID()}`;

  // Replace whatever the failed host-model attempt recorded.
  Object.assign(diagnostics, {
    path: "external-api",
    provider: CONFIG.memoryProvider,
    model: CONFIG.memoryModel,
    systemPrompt,
    userPrompt: aiPrompt,
    stopReason: undefined,
    blockTypes: undefined,
    rawReply: undefined,
    failureReason: undefined,
    httpStatus: undefined,
    retryAfterMs: undefined,
    usage: undefined,
  } satisfies CaptureAttemptDiagnostics);

  let result;
  try {
    result = await provider.executeToolCall(systemPrompt, aiPrompt, toolSchema, captureSessionID);
  } catch (error) {
    diagnostics.failureReason = "call-error";
    throw error;
  }
  diagnostics.stopReason = normalizeStopReason(result.stopReason);
  diagnostics.httpStatus = result.httpStatus;
  diagnostics.retryAfterMs = result.retryAfterMs;
  diagnostics.usage = result.usage;

  if (!result.success || !result.data) {
    diagnostics.failureReason = toolCallFailureReason(result, diagnostics.stopReason === "length");
    throw new Error(result.error || "Failed to generate summary");
  }

  const rawReply = JSON.stringify(result.data);
  diagnostics.rawReply = rawReply;
  const summary = parseCaptureSummary(rawReply);
  if (!summary) {
    // The capture pipeline logs the attempt's metadata; never the reply.
    diagnostics.failureReason =
      classifyCaptureReply({ text: rawReply, stopReason: result.stopReason }) ?? "schema-mismatch";
    throw new Error("omms: OpenCode extraction returned an invalid summary payload");
  }
  return summary;
}
