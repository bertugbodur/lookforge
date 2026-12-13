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

const BASE = "https://api.anthropic.com";
/** In this version temperature, top_p and top_k are rejected, so they are never sent. */
export const ANTHROPIC_VERSION = "2026-10-21";

export const anthropicInfo: ProviderInfo = {
  id: "anthropic",
  label: "Anthropic",
  needsKey: true,
  env: { apiKey: "ANTHROPIC_API_KEY", model: "ANTHROPIC_MODEL" },
  browser: "documented",
  browserNote:
    "Browser calls work with the anthropic-dangerous-direct-browser-access header. Organizations with zero data retention or customer-managed keys are blocked.",
};

export function createAnthropic(config: ProviderConfig): Provider {
  const base = trimSlash(config.baseUrl ?? BASE);

  const headers = (): Record<string, string> => ({
    "x-api-key": requireKey("anthropic", config),
    "anthropic-version": ANTHROPIC_VERSION,
    ...(config.browser ? { "anthropic-dangerous-direct-browser-access": "true" } : {}),
  });

  const call = async (request: TextRequest, images: VisionRequest["images"]): Promise<string> => {
    const model = requireModel("anthropic", config);
    const content: unknown[] = [
      ...images.map((i) => ({
        type: "image",
        source: { type: "base64", media_type: i.mediaType, data: i.base64 },
      })),
      { type: "text", text: request.prompt },
    ];
    const body: Record<string, unknown> = {
      model,
      max_tokens: request.maxTokens ?? 2048,
      messages: [{ role: "user", content }],
    };
    if (request.system) body["system"] = request.system;

    const json = await requestJson(
      "anthropic",
      `${base}/v1/messages`,
      { method: "POST", headers: headers(), body },
      config,
    );
    const text = asArray(at(json, "content"))
      .filter((b) => at(b, "type") === "text")
      .map((b) => asString(at(b, "text")) ?? "")
      .join("");
    if (!text) throw new ProviderError("anthropic: the model returned no text");
    return text;
  };

  return {
    id: "anthropic",
    label: anthropicInfo.label,
    generateText: (request) => call(request, []),
    analyzeImage: (request) => call(request, request.images),
    async listModels(): Promise<ModelInfo[]> {
      const models: ModelInfo[] = [];
      let afterId: string | undefined;
      for (let page = 0; page < 20; page++) {
        const query = `limit=1000${afterId ? `&after_id=${encodeURIComponent(afterId)}` : ""}`;
        const json = await requestJson(
          "anthropic",
          `${base}/v1/models?${query}`,
          { method: "GET", headers: headers() },
          config,
        );
        for (const m of asArray(at(json, "data"))) {
          const id = asString(at(m, "id"));
          if (!id) continue;
          const vision = at(m, "capabilities", "image_input", "supported");
          models.push({ id, ...(typeof vision === "boolean" ? { vision } : {}) });
        }
        if (at(json, "has_more") !== true) break;
        afterId = asString(at(json, "last_id"));
        if (!afterId) break;
      }
      return models;
    },
  };
}
