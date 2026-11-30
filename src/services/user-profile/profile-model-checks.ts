import type { CONFIG } from "../../config.js";
import type { ModelPort } from "../../core/profile-analysis.js";
import { redactSecrets, type RedactableSecretConfig } from "../../utils/redact-secrets.js";
import type { AIProviderType } from "../ai/session/session-types.js";
import { log } from "../logger.js";
import { completeStructured, resolveHostProfileModel } from "./profile-model.js";

/** The external API settings the model checks read. Callers pass CONFIG. */
export type ModelCheckConfig = Pick<
  typeof CONFIG,
  "memoryModel" | "memoryApiUrl" | "memoryApiKey"
> &
  Partial<Pick<typeof CONFIG, "memoryTemperature" | "memoryExtraParams">> &
  Partial<RedactableSecretConfig> & {
    memoryProvider?: AIProviderType;
  };

async function withHostModelTimeout<T>(
  task: Promise<T>,
  label: string,
  timeoutMs: number
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function usesCustomProvider(config: ModelCheckConfig): boolean {
  return Boolean(config.memoryProvider && config.memoryProvider !== "openai-chat");
}

function hasExternalModelConfig(config: ModelCheckConfig): boolean {
  return Boolean(config.memoryModel && (config.memoryApiUrl || usesCustomProvider(config)));
}

async function callProviderTool<T>(
  config: ModelCheckConfig,
  systemPrompt: string,
  userPrompt: string,
  toolName: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
  timeoutMs: number
): Promise<T | null> {
  const [{ AIProviderFactory }, { buildMemoryProviderConfig }] = await Promise.all([
    import("../ai/ai-provider-factory.js"),
    import("../ai/provider-config.js"),
  ]);
  const provider = AIProviderFactory.createProvider(
    config.memoryProvider!,
    buildMemoryProviderConfig(config, {
      maxIterations: 1,
      iterationTimeout: timeoutMs,
      keylessForLocalUrl: true,
    })
  );
  const result = await provider.executeToolCall(
    systemPrompt,
    userPrompt,
    {
      type: "function",
      function: {
        name: toolName,
        description,
        parameters: { type: "object", properties, required },
      },
    },
    `profile_check_${crypto.randomUUID()}`
  );
  if (!result.success) {
    throw new Error(redactSecrets(result.error ?? "Provider call failed", config));
  }
  return (result.data as T | undefined) ?? null;
}

export async function checkSemanticDuplicate(
  descA: string,
  descB: string,
  config: ModelCheckConfig
): Promise<boolean> {
  const prompt = `Do these two descriptions refer to the same user behavior, preference, or pattern? Answer only whether they are semantically equivalent (same meaning, different wording).

A: "${descA}"
B: "${descB}"

Answer JSON only: { "duplicate": true|false, "reason": "one sentence explanation" }`;

  const hostModel = await resolveHostProfileModel();
  if (hostModel) {
    try {
      const { z } = await import("zod");
      const result: any = await withHostModelTimeout(
        completeStructured(
          hostModel,
          "You are a semantic duplicate detector. Output valid JSON.",
          prompt,
          z.object({ duplicate: z.boolean(), reason: z.string() })
        ),
        "dedup check timeout",
        30000
      );
      return result.duplicate || false;
    } catch (e) {
      log(
        "profile dedup check: native provider failed",
        { error: redactSecrets(String(e), config) },
        "warn"
      );
    }
  }

  if (hasExternalModelConfig(config)) {
    try {
      if (usesCustomProvider(config)) {
        const data = await callProviderTool<{ duplicate?: boolean }>(
          config,
          "You are a semantic duplicate detector. Output valid JSON.",
          prompt,
          "report_duplicate",
          "Report whether the two descriptions are semantic duplicates",
          { duplicate: { type: "boolean" }, reason: { type: "string" } },
          ["duplicate", "reason"],
          30000
        );
        return Boolean(data?.duplicate);
      }
      const response = await fetch(`${config.memoryApiUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.memoryApiKey || ""}`,
        },
        body: JSON.stringify({
          model: config.memoryModel,
          messages: [
            {
              role: "system",
              content: "You are a semantic duplicate detector. Output valid JSON.",
            },
            { role: "user", content: prompt },
          ],
          temperature: 0,
          response_format: { type: "json_object" },
        }),
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) return false;
      const data: any = await response.json();
      const content = data.choices?.[0]?.message?.content;
      if (!content) return false;
      const parsed = JSON.parse(content);
      return parsed.duplicate || false;
    } catch (e) {
      log(
        "profile dedup check: external API failed",
        { error: redactSecrets(String(e), config) },
        "error"
      );
    }
  }

  return false;
}

export async function checkConflict(
  descA: string,
  descB: string,
  config: ModelCheckConfig
): Promise<boolean> {
  const prompt = `Are these two user preferences contradictory (opposing, incompatible)?

A: "${descA}"
B: "${descB}"

Answer JSON only: { "conflict": true|false, "reason": "one sentence explanation" }`;

  const hostModel = await resolveHostProfileModel();
  if (hostModel) {
    try {
      const { z } = await import("zod");
      const result: any = await withHostModelTimeout(
        completeStructured(
          hostModel,
          "You are a preference contradiction detector. Output valid JSON.",
          prompt,
          z.object({ conflict: z.boolean(), reason: z.string() })
        ),
        "conflict check timeout",
        30000
      );
      return result.conflict || false;
    } catch (e) {
      log(
        "profile conflict check: native provider failed",
        { error: redactSecrets(String(e), config) },
        "warn"
      );
    }
  }

  if (hasExternalModelConfig(config)) {
    try {
      if (usesCustomProvider(config)) {
        const data = await callProviderTool<{ conflict?: boolean }>(
          config,
          "You are a preference contradiction detector. Output valid JSON.",
          prompt,
          "report_conflict",
          "Report whether the two descriptions contradict each other",
          { conflict: { type: "boolean" }, reason: { type: "string" } },
          ["conflict", "reason"],
          30000
        );
        return Boolean(data?.conflict);
      }
      const response = await fetch(`${config.memoryApiUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.memoryApiKey || ""}`,
        },
        body: JSON.stringify({
          model: config.memoryModel,
          messages: [
            {
              role: "system",
              content: "You are a preference contradiction detector. Output valid JSON.",
            },
            { role: "user", content: prompt },
          ],
          temperature: 0,
          response_format: { type: "json_object" },
        }),
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) return false;
      const data: any = await response.json();
      const content = data.choices?.[0]?.message?.content;
      if (!content) return false;
      const parsed = (() => {
        try {
          return JSON.parse(content);
        } catch {
          const repaired = content
            .replace(
              /([\u4e00-\u9fff\u3000-\u303f\uff00-\uffef])"([\u4e00-\u9fff\u3000-\u303f\uff00-\uffef])/g,
              '$1\\"$2'
            )
            .replace(/([\u4e00-\u9fff\u3000-\u303f\uff00-\uffef])"(?=\s*[,}\]])/g, '$1\\"');
          return JSON.parse(repaired);
        }
      })();
      return parsed.conflict || false;
    } catch (e) {
      log(
        "profile conflict check: external API failed",
        { error: redactSecrets(String(e), config) },
        "error"
      );
    }
  }

  return false;
}

export async function callHostModel(
  model: ModelPort,
  systemPrompt: string,
  userPrompt: string
): Promise<string | null> {
  const { z } = await import("zod");
  const schema = z.object({ description: z.string() });

  const result: any = await withHostModelTimeout(
    completeStructured(model, systemPrompt, userPrompt, schema),
    "evolve description timeout",
    120000
  );

  return result.description || null;
}

export async function callExternalAPI(
  systemPrompt: string,
  userPrompt: string,
  config: ModelCheckConfig
): Promise<string | null> {
  if (usesCustomProvider(config)) {
    const data = await callProviderTool<{ description?: string }>(
      config,
      systemPrompt,
      userPrompt,
      "save_description",
      "Return the evolved description",
      { description: { type: "string" } },
      ["description"],
      60000
    );
    return data?.description || null;
  }

  const t0 = Date.now();
  const response = await fetch(`${config.memoryApiUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.memoryApiKey || ""}`,
    },
    body: JSON.stringify({
      model: config.memoryModel,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.3,
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(60000),
  });

  log("profile description evolution: external API http done", {
    httpMs: Date.now() - t0,
    status: response.status,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`External API error: ${response.status} ${redactSecrets(text, config)}`);
  }

  const data: any = await response.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("No content in API response");

  const parsed = JSON.parse(content);
  return parsed.description || null;
}
