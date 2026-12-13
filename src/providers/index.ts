import { anthropicInfo, createAnthropic } from "./anthropic.js";
import { createCustom, customInfo } from "./custom.js";
import { createGemini, geminiInfo } from "./gemini.js";
import { ProviderError } from "./http.js";
import { createOllama, normalizeOllamaHost, ollamaInfo } from "./ollama.js";
import { createOpenAI, openaiInfo } from "./openai.js";
import {
  PROVIDER_IDS,
  type Provider,
  type ProviderConfig,
  type ProviderId,
  type ProviderInfo,
} from "./types.js";

export * from "./types.js";
export { ProviderError } from "./http.js";
export { testConnection } from "./connection.js";

type Env = Record<string, string | undefined>;

export const PROVIDER_INFO: Record<ProviderId, ProviderInfo> = {
  gemini: geminiInfo,
  openai: openaiInfo,
  anthropic: anthropicInfo,
  ollama: ollamaInfo,
  custom: customInfo,
};

export function isProviderId(value: string): value is ProviderId {
  return (PROVIDER_IDS as readonly string[]).includes(value);
}

export function createProvider(id: ProviderId, config: ProviderConfig): Provider {
  switch (id) {
    case "gemini":
      return createGemini(config);
    case "openai":
      return createOpenAI(config);
    case "anthropic":
      return createAnthropic(config);
    case "ollama":
      return createOllama(config);
    case "custom":
      return createCustom(config);
  }
}

/** Reads one provider's settings from environment variables. Empty values count as unset. */
export function configFromEnv(id: ProviderId, env: Env): ProviderConfig {
  const info = PROVIDER_INFO[id];
  const read = (name: string | undefined) => {
    const v = name ? env[name]?.trim() : undefined;
    return v ? v : undefined;
  };
  const apiKey = read(info.env.apiKey);
  const model = read(info.env.model);
  const baseUrl = read(info.env.baseUrl);
  return {
    ...(apiKey ? { apiKey } : {}),
    ...(model ? { model } : {}),
    ...(id === "ollama" ? { baseUrl: normalizeOllamaHost(baseUrl) } : baseUrl ? { baseUrl } : {}),
  };
}

/** True when the CLI has what it needs to call this provider. */
export function isConfigured(id: ProviderId, env: Env): boolean {
  const c = configFromEnv(id, env);
  if (id === "ollama") return true; // local, no key; reachability is checked by "models test"
  if (id === "custom") return Boolean(c.baseUrl);
  return Boolean(c.apiKey);
}

/** Splits "gemini:model-id" or "ollama:llama3:latest" at the first colon. */
export function parseModelSpec(spec: string): { id: ProviderId; model?: string } {
  const trimmed = spec.trim();
  const cut = trimmed.indexOf(":");
  const name = (cut === -1 ? trimmed : trimmed.slice(0, cut)).toLowerCase();
  const model = cut === -1 ? undefined : trimmed.slice(cut + 1).trim();
  if (!isProviderId(name)) {
    throw new ProviderError(
      `Unknown provider "${name}". Choose one of: ${PROVIDER_IDS.join(", ")}. Use the form provider:model-id.`,
    );
  }
  return { id: name, ...(model ? { model } : {}) };
}

/** Builds a provider from a "--model provider:model-id" value plus environment settings. */
export function providerFromSpec(
  spec: string,
  env: Env,
  extra: Partial<ProviderConfig> = {},
): { provider: Provider; id: ProviderId; model: string | undefined } {
  const { id, model } = parseModelSpec(spec);
  const base = configFromEnv(id, env);
  const config: ProviderConfig = { ...base, ...extra, ...(model ? { model } : {}) };
  return { provider: createProvider(id, config), id, model: config.model };
}
