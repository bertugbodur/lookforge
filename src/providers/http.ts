import type { ProviderConfig } from "./types.js";

/**
 * A provider failure that is safe to show. The message never contains the API
 * key and never repeats the provider's own error text (some providers echo a
 * masked key there); only the HTTP status and a short error code are kept.
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export interface RequestInit2 {
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: unknown;
}

const HINTS: [number, string][] = [
  [401, "authentication failed, check the API key"],
  [403, "access denied, check the key's permissions or region"],
  [404, "not found, check the model name and base URL"],
  [402, "payment or credits required on the account"],
  [413, "request too large"],
  [429, "rate limit or quota reached"],
];

function hintFor(status: number): string {
  const hit = HINTS.find(([s]) => s === status);
  if (hit) return hit[1];
  if (status >= 500) return "the provider had a server error, try again later";
  return "the request was rejected";
}

/** Only short identifier-like codes are allowed through, never free text. */
function safeCode(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const b = body as Record<string, unknown>;
  const err = (typeof b["error"] === "object" && b["error"] !== null ? b["error"] : {}) as Record<string, unknown>;
  for (const candidate of [err["code"], err["type"], err["status"], b["status"]]) {
    if (typeof candidate === "string" && /^[A-Za-z0-9_.-]{1,60}$/.test(candidate)) return candidate;
  }
  return undefined;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "the server";
  }
}

/** Sends a request and returns parsed JSON, or throws a safe ProviderError. */
export async function requestJson(
  provider: string,
  url: string,
  init: RequestInit2,
  config: ProviderConfig,
): Promise<unknown> {
  const doFetch = config.fetch ?? fetch;
  const controller = new AbortController();
  const timeoutMs = config.timeoutMs ?? 60_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await doFetch(url, {
      method: init.method,
      headers: { "content-type": "application/json", ...init.headers },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: controller.signal,
    });
  } catch (error) {
    const timedOut = controller.signal.aborted;
    throw new ProviderError(
      `${provider}: could not reach ${hostOf(url)}${timedOut ? ` (no answer after ${Math.round(timeoutMs / 1000)}s)` : ""}`,
      undefined,
      timedOut ? "timeout" : "network",
    );
  } finally {
    clearTimeout(timer);
  }

  let parsed: unknown;
  const raw = await response.text();
  try {
    parsed = raw ? JSON.parse(raw) : undefined;
  } catch {
    parsed = undefined;
  }

  if (!response.ok) {
    const code = safeCode(parsed);
    throw new ProviderError(
      `${provider}: HTTP ${response.status}, ${hintFor(response.status)}${code ? ` (${code})` : ""}`,
      response.status,
      code,
    );
  }
  if (parsed === undefined) {
    throw new ProviderError(`${provider}: the response was not valid JSON`, response.status);
  }
  return parsed;
}

export function requireModel(provider: string, config: ProviderConfig): string {
  const model = config.model?.trim();
  if (!model) {
    throw new ProviderError(
      `${provider}: no model set. Pass --model ${provider}:<model-id> (run "lookforge models test ${provider}" to list the ones your key can use).`,
    );
  }
  return model;
}

export function requireKey(provider: string, config: ProviderConfig): string {
  const key = config.apiKey?.trim();
  if (!key) throw new ProviderError(`${provider}: no API key set`);
  return key;
}

export function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/** Safe access into untyped JSON. */
export function at(value: unknown, ...path: (string | number)[]): unknown {
  let current: unknown = value;
  for (const key of path) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string | number, unknown>)[key];
  }
  return current;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
