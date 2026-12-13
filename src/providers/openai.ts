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

const BASE = "https://api.openai.com/v1";

export const openaiInfo: ProviderInfo = {
  id: "openai",
  label: "OpenAI",
  needsKey: true,
  env: { apiKey: "OPENAI_API_KEY", model: "OPENAI_MODEL" },
  browser: "unconfirmed",
  browserNote:
    "OpenAI's docs do not say whether browser calls are allowed and advise keeping keys out of client code. Test with your own key.",
};

/** OpenAI Responses API (the one OpenAI recommends for new text apps). */
export function createOpenAI(config: ProviderConfig): Provider {
  const base = trimSlash(config.baseUrl ?? BASE);

  const call = async (request: TextRequest, images: VisionRequest["images"]): Promise<string> => {
    const key = requireKey("openai", config);
    const model = requireModel("openai", config);
    const content: unknown[] = [
      { type: "input_text", text: request.prompt },
      ...images.map((i) => ({
        type: "input_image",
        image_url: `data:${i.mediaType};base64,${i.base64}`,
      })),
    ];
    const body: Record<string, unknown> = {
      model,
      input: [{ role: "user", content }],
    };
    if (request.system) body["instructions"] = request.system;
    // OpenAI's reasoning models may reject a temperature, so it is not sent.
    if (request.maxTokens !== undefined) body["max_output_tokens"] = Math.max(16, request.maxTokens);
    if (request.json) body["text"] = { format: { type: "json_object" } };

    const json = await requestJson(
      "openai",
      `${base}/responses`,
      { method: "POST", headers: { authorization: `Bearer ${key}` }, body },
      config,
    );

    // Find the message item; its position is not guaranteed.
    const text = asArray(at(json, "output"))
      .filter((item) => at(item, "type") === "message")
      .flatMap((item) => asArray(at(item, "content")))
      .filter((c) => at(c, "type") === "output_text")
      .map((c) => asString(at(c, "text")) ?? "")
      .join("");
    if (!text) throw new ProviderError("openai: the model returned no text");
    return text;
  };

  return {
    id: "openai",
    label: openaiInfo.label,
    generateText: (request) => call(request, []),
    analyzeImage: (request) => call(request, request.images),
    async listModels(): Promise<ModelInfo[]> {
      const key = requireKey("openai", config);
      const json = await requestJson(
        "openai",
        `${base}/models`,
        { method: "GET", headers: { authorization: `Bearer ${key}` } },
        config,
      );
      return asArray(at(json, "data"))
        .map((m) => asString(at(m, "id")))
        .filter((id): id is string => Boolean(id))
        .map((id) => ({ id }));
    },
  };
}
