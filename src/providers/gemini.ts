import {
  ProviderError,
  asArray,
  asString,
  at,
  requestJson,
  requireKey,
  requireModel,
  trimSlash,
} from "./http.js";
import type { ModelInfo, Provider, ProviderConfig, ProviderInfo, TextRequest, VisionRequest } from "./types.js";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

export const geminiInfo: ProviderInfo = {
  id: "gemini",
  label: "Google Gemini",
  needsKey: true,
  env: { apiKey: "GEMINI_API_KEY", model: "GEMINI_MODEL" },
  browser: "unconfirmed",
  browserNote:
    "Google's docs do not say whether browser calls are allowed and advise keeping keys out of web apps. Test with your own key.",
};

/** Google Gemini API, generateContent. The key goes in a header, never in the URL. */
export function createGemini(config: ProviderConfig): Provider {
  const base = trimSlash(config.baseUrl ?? BASE);

  const call = async (request: TextRequest, images: VisionRequest["images"]): Promise<string> => {
    const key = requireKey("gemini", config);
    const model = requireModel("gemini", config).replace(/^models\//, "");
    const parts: unknown[] = [
      ...images.map((i) => ({ inline_data: { mime_type: i.mediaType, data: i.base64 } })),
      { text: request.prompt },
    ];
    const generationConfig: Record<string, unknown> = {};
    if (request.temperature !== undefined) generationConfig["temperature"] = request.temperature;
    if (request.maxTokens !== undefined) generationConfig["maxOutputTokens"] = request.maxTokens;
    if (request.json) generationConfig["responseMimeType"] = "application/json";

    const body: Record<string, unknown> = { contents: [{ role: "user", parts }] };
    if (request.system) body["systemInstruction"] = { parts: [{ text: request.system }] };
    if (Object.keys(generationConfig).length) body["generationConfig"] = generationConfig;

    const json = await requestJson(
      "gemini",
      `${base}/models/${encodeURIComponent(model)}:generateContent`,
      { method: "POST", headers: { "x-goog-api-key": key }, body },
      config,
    );
    const text = asArray(at(json, "candidates", 0, "content", "parts"))
      .map((p) => asString(at(p, "text")) ?? "")
      .join("");
    if (!text) {
      const reason = asString(at(json, "candidates", 0, "finishReason"));
      throw new ProviderError(
        `gemini: the model returned no text${reason && /^[A-Z_]{1,40}$/.test(reason) ? ` (${reason})` : ""}`,
      );
    }
    return text;
  };

  return {
    id: "gemini",
    label: geminiInfo.label,
    generateText: (request) => call(request, []),
    analyzeImage: (request) => call(request, request.images),
    async listModels(): Promise<ModelInfo[]> {
      const key = requireKey("gemini", config);
      const models: ModelInfo[] = [];
      let pageToken: string | undefined;
      for (let page = 0; page < 20; page++) {
        const query = `pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
        const json = await requestJson(
          "gemini",
          `${base}/models?${query}`,
          { method: "GET", headers: { "x-goog-api-key": key } },
          config,
        );
        for (const m of asArray(at(json, "models"))) {
          const methods = asArray(at(m, "supportedGenerationMethods"));
          const name = asString(at(m, "name"));
          if (name && methods.includes("generateContent")) {
            models.push({ id: name.replace(/^models\//, "") });
          }
        }
        pageToken = asString(at(json, "nextPageToken"));
        if (!pageToken) break;
      }
      return models;
    },
  };
}
