import { ProviderError, asArray, asString, at, requestJson, requireModel, trimSlash } from "./http.js";
import type { ModelInfo, Provider, ProviderConfig, ProviderInfo, TextRequest, VisionRequest } from "./types.js";

export const customInfo: ProviderInfo = {
  id: "custom",
  label: "Custom endpoint",
  needsKey: false,
  env: { apiKey: "CUSTOM_API_KEY", model: "CUSTOM_MODEL", baseUrl: "CUSTOM_BASE_URL" },
  browser: "unconfirmed",
  browserNote:
    "Depends on the service. Local servers such as LM Studio need CORS switched on; hosted ones (OpenRouter, Groq) are not documented for browser use.",
};

/**
 * Any OpenAI-compatible chat/completions endpoint (OpenRouter, Groq, LM Studio, ...).
 * The key is optional because local servers do not need one.
 */
export function createCustom(config: ProviderConfig): Provider {
  const baseUrl = config.baseUrl?.trim();
  if (!baseUrl) {
    throw new ProviderError("custom: no base URL set (for example https://openrouter.ai/api/v1)");
  }
  const base = trimSlash(baseUrl);
  const auth = (): Record<string, string> =>
    config.apiKey?.trim() ? { authorization: `Bearer ${config.apiKey.trim()}` } : {};

  const call = async (request: TextRequest, images: VisionRequest["images"]): Promise<string> => {
    const model = requireModel("custom", config);
    const messages: unknown[] = [];
    if (request.system) messages.push({ role: "system", content: request.system });
    messages.push({
      role: "user",
      content: images.length
        ? [
            { type: "text", text: request.prompt },
            ...images.map((i) => ({
              type: "image_url",
              image_url: { url: `data:${i.mediaType};base64,${i.base64}` },
            })),
          ]
        : request.prompt,
    });

    // response_format is not sent: servers differ on it, so JSON is asked for in the prompt.
    const body: Record<string, unknown> = { model, messages };
    if (request.temperature !== undefined) body["temperature"] = request.temperature;
    if (request.maxTokens !== undefined) body["max_tokens"] = request.maxTokens;

    const json = await requestJson(
      "custom",
      `${base}/chat/completions`,
      { method: "POST", headers: auth(), body },
      config,
    );
    const text = asString(at(json, "choices", 0, "message", "content"));
    if (!text) throw new ProviderError("custom: the model returned no text");
    return text;
  };

  return {
    id: "custom",
    label: customInfo.label,
    generateText: (request) => call(request, []),
    analyzeImage: (request) => call(request, request.images),
    async listModels(): Promise<ModelInfo[]> {
      const json = await requestJson("custom", `${base}/models`, { method: "GET", headers: auth() }, config);
      return asArray(at(json, "data"))
        .map((m) => asString(at(m, "id")))
        .filter((id): id is string => Boolean(id))
        .map((id) => ({ id }));
    },
  };
}
