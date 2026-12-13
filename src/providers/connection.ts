import { ProviderError } from "./http.js";
import type { ConnectionResult, Provider } from "./types.js";

/** A 1x1 PNG, used to find out whether a model accepts images. */
const TINY_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const safe = (error: unknown): string =>
  error instanceof ProviderError ? error.message : "unexpected error";

/**
 * "Test connection": can we list models, does a short text request work and how
 * long does it take, and does a tiny image request work (vision)?
 * Without a model only listing is tested. Messages never contain keys.
 */
export async function testConnection(
  provider: Provider,
  model: string | undefined,
): Promise<ConnectionResult> {
  const problems: string[] = [];
  const result: ConnectionResult = { ok: false, problems };

  let listed = false;
  try {
    const models = await provider.listModels();
    result.modelCount = models.length;
    result.modelIds = models.map((m) => m.id);
    listed = true;
  } catch (error) {
    problems.push(`Listing models failed. ${safe(error)}`);
  }

  if (!model) {
    if (listed) problems.push("No model chosen, so only the connection was tested. Add :<model-id> to test a model.");
    result.ok = listed;
    return result;
  }

  try {
    const started = performance.now();
    await provider.generateText({ prompt: "Reply with the single word OK.", maxTokens: 32 });
    result.latencyMs = Math.round(performance.now() - started);
  } catch (error) {
    problems.push(`Text request failed. ${safe(error)}`);
    return result;
  }
  result.ok = true;

  if (!provider.analyzeImage) {
    result.vision = false;
    return result;
  }
  try {
    await provider.analyzeImage({
      prompt: "Reply with the single word OK.",
      maxTokens: 32,
      images: [{ mediaType: "image/png", base64: TINY_PNG }],
    });
    result.vision = true;
  } catch (error) {
    result.vision = false;
    problems.push(`Image request failed, so this model may not support images. ${safe(error)}`);
  }
  return result;
}
