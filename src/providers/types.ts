/**
 * The one interface every AI provider implements (LOOKFORGE-DEVIR.md section 8).
 * Only `fetch` is used, so providers run in Node 20+ and in a browser.
 */

export const PROVIDER_IDS = ["gemini", "openai", "anthropic", "ollama", "custom"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export interface ProviderConfig {
  /** The user's own key. Never logged, never put in an error message. */
  apiKey?: string;
  /** Overrides the default endpoint. Required for "custom". */
  baseUrl?: string;
  /** Model id to call. lookforge never picks a default for you. */
  model?: string;
  /** Set when running in a browser (adds headers some providers require). */
  browser?: boolean;
  /** Inject fetch, for tests. */
  fetch?: typeof fetch;
  /** Request timeout in milliseconds. */
  timeoutMs?: number;
}

export interface ImageInput {
  /** For example "image/png" or "image/jpeg". */
  mediaType: string;
  /** Raw base64, without a "data:" prefix. */
  base64: string;
}

export interface TextRequest {
  prompt: string;
  system?: string;
  /** 0 to 1. Providers that no longer accept a temperature ignore it. */
  temperature?: number;
  maxTokens?: number;
  /** Ask for JSON output where the provider has a simple switch. */
  json?: boolean;
}

export interface VisionRequest extends TextRequest {
  images: ImageInput[];
}

export interface ModelInfo {
  id: string;
  /** True or false when the provider says; undefined when it does not. */
  vision?: boolean;
}

export interface ConnectionResult {
  ok: boolean;
  /** How many models the provider listed, if listing worked. */
  modelCount?: number;
  /** The listed model ids, if listing worked. */
  modelIds?: string[];
  /** Latency of one short text request, in milliseconds. */
  latencyMs?: number;
  /** True when a tiny image request succeeded. */
  vision?: boolean;
  /** Safe, human-readable problems (never contain keys). */
  problems: string[];
}

export interface Provider {
  readonly id: ProviderId;
  readonly label: string;
  generateText(request: TextRequest): Promise<string>;
  /** Present when the provider can read images. */
  analyzeImage?(request: VisionRequest): Promise<string>;
  /** Reserved. No provider generates images in v0.1.0. */
  generateImage?(request: TextRequest): Promise<ImageInput>;
  listModels(): Promise<ModelInfo[]>;
}

/** What the "Creativity" control means for providers that take a temperature. */
export type Creativity = "strict" | "balanced" | "loose";

export const TEMPERATURE: Record<Creativity, number> = {
  strict: 0.2,
  balanced: 0.7,
  loose: 1,
};

/** Static facts shown in `models list` and in the web app. */
export interface ProviderInfo {
  id: ProviderId;
  label: string;
  needsKey: boolean;
  /** Environment variable names the CLI reads. */
  env: { apiKey?: string; model?: string; baseUrl?: string };
  /**
   * Whether the official docs say the API can be called straight from a browser.
   * "unconfirmed" means the docs are silent; test with a real request.
   */
  browser: "documented" | "needs-setup" | "unconfirmed";
  browserNote: string;
}
