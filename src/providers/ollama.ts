import { ProviderError, asArray, asString, at, requestJson, requireModel, trimSlash } from "./http.js";
import type { ModelInfo, Provider, ProviderConfig, ProviderInfo, TextRequest, VisionRequest } from "./types.js";

export const OLLAMA_DEFAULT_URL = "http://localhost:11434";

export const ollamaInfo: ProviderInfo = {
  id: "ollama",
  label: "Ollama (local)",
  needsKey: false,
  env: { model: "OLLAMA_MODEL", baseUrl: "OLLAMA_HOST" },
  browser: "needs-setup",
  browserNote:
    "Ollama allows browser calls from 127.0.0.1 and 0.0.0.0 by default. A hosted page needs OLLAMA_ORIGINS set to its address, then restart Ollama.",
};

/** Accepts "127.0.0.1:11434", "0.0.0.0", "http://host:11434" and similar. */
export function normalizeOllamaHost(value: string | undefined): string {
  const v = value?.trim();
  if (!v) return OLLAMA_DEFAULT_URL;
  const withScheme = /^https?:\/\//i.test(v) ? v : `http://${v}`;
  const url = new URL(withScheme);
  if (url.hostname === "0.0.0.0") url.hostname = "localhost";
  if (!url.port && !/^https:/i.test(withScheme)) url.port = "11434";
  return trimSlash(url.origin);
}

export function createOllama(config: ProviderConfig): Provider {
  const base = trimSlash(config.baseUrl ?? OLLAMA_DEFAULT_URL);

  const call = async (request: TextRequest, images: VisionRequest["images"]): Promise<string> => {
    const model = requireModel("ollama", config);
    const options: Record<string, unknown> = {};
    if (request.temperature !== undefined) options["temperature"] = request.temperature;
    if (request.maxTokens !== undefined) options["num_predict"] = request.maxTokens;

    const messages: unknown[] = [];
    if (request.system) messages.push({ role: "system", content: request.system });
    messages.push({
      role: "user",
      content: request.prompt,
      ...(images.length ? { images: images.map((i) => i.base64) } : {}),
    });

    const body: Record<string, unknown> = { model, messages, stream: false };
    if (Object.keys(options).length) body["options"] = options;
    if (request.json) body["format"] = "json";

    const json = await requestJson("ollama", `${base}/api/chat`, { method: "POST", headers: {}, body }, config);
    const text = asString(at(json, "message", "content"));
    if (!text) throw new ProviderError("ollama: the model returned no text");
    return text;
  };

  return {
    id: "ollama",
    label: ollamaInfo.label,
    generateText: (request) => call(request, []),
    analyzeImage: (request) => call(request, request.images),
    async listModels(): Promise<ModelInfo[]> {
      const json = await requestJson("ollama", `${base}/api/tags`, { method: "GET", headers: {} }, config);
      return asArray(at(json, "models"))
        .map((m) => asString(at(m, "name")))
        .filter((id): id is string => Boolean(id))
        .map((id) => ({ id }));
    },
  };
}
