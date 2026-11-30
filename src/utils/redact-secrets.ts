export interface RedactableSecretConfig {
  memoryApiKey?: string;
  embeddingApiKey?: string;
  rerankerApiKey?: string;
  webServerApiToken?: string;
  webServerAuthPassword?: string;
}

const INLINE_SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/([?&](?:key|api_key|token)=)[^&\s"'`]+/gi, "$1[redacted]"],
  [/(\bBearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[redacted]"],
];

/** Collect all configured secret strings and inline auth parameters and redact them from `text`. */
export function redactSecrets(
  text: string,
  config?: RedactableSecretConfig,
  extraSecrets: readonly (string | undefined)[] = []
): string {
  let out = text;
  const secrets = [
    config?.memoryApiKey,
    config?.embeddingApiKey,
    config?.rerankerApiKey,
    config?.webServerApiToken,
    config?.webServerAuthPassword,
    ...extraSecrets,
  ];
  for (const secret of secrets) {
    if (secret && secret.length > 0) {
      out = out.split(secret).join("[redacted]");
    }
  }
  for (const [pattern, replacement] of INLINE_SECRET_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}
