import { describe, expect, it } from "vitest";
import { ANTHROPIC_VERSION } from "../src/providers/anthropic.js";
import { parseDotenv } from "../src/providers/dotenv.js";
import {
  PROVIDER_IDS,
  ProviderError,
  configFromEnv,
  createProvider,
  isConfigured,
  parseModelSpec,
  testConnection,
  type Provider,
  type ProviderId,
} from "../src/providers/index.js";
import { normalizeOllamaHost } from "../src/providers/ollama.js";

const KEY = "SECRET-KEY-123";
const IMAGE = { mediaType: "image/png", base64: "QUJD" };

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: any;
}

/** A fake fetch that records requests and replies from a queue (or a function). */
function fakeFetch(replies: ((call: Call) => { status?: number; json?: unknown; text?: string } | Error)[] | ((call: Call) => any)) {
  const calls: Call[] = [];
  let n = 0;
  const impl = (async (url: string, init: any) => {
    const call: Call = {
      url: String(url),
      method: init.method,
      headers: Object.fromEntries(Object.entries(init.headers as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])),
      body: init.body ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const reply = Array.isArray(replies) ? replies[Math.min(n++, replies.length - 1)]!(call) : replies(call);
    if (reply instanceof Error) throw reply;
    const status = reply.status ?? 200;
    return new Response(reply.text ?? JSON.stringify(reply.json ?? {}), { status });
  }) as unknown as typeof fetch;
  return { fetch: impl, calls };
}

const ok = (json: unknown) => () => ({ json });

describe("gemini", () => {
  it("sends the key in a header, never in the URL, and reads the text", async () => {
    const f = fakeFetch([ok({ candidates: [{ content: { parts: [{ text: "hel" }, { text: "lo" }] } }] })]);
    const p = createProvider("gemini", { apiKey: KEY, model: "models/g-1", fetch: f.fetch });
    const text = await p.generateText({ prompt: "hi", system: "be brief", temperature: 0.5, maxTokens: 50, json: true });
    expect(text).toBe("hello");
    const call = f.calls[0]!;
    expect(call.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/g-1:generateContent");
    expect(call.url).not.toContain(KEY);
    expect(call.headers["x-goog-api-key"]).toBe(KEY);
    expect(call.body.systemInstruction.parts[0].text).toBe("be brief");
    expect(call.body.generationConfig).toEqual({ temperature: 0.5, maxOutputTokens: 50, responseMimeType: "application/json" });
  });

  it("sends images as inline_data before the text", async () => {
    const f = fakeFetch([ok({ candidates: [{ content: { parts: [{ text: "x" }] } }] })]);
    const p = createProvider("gemini", { apiKey: KEY, model: "g-1", fetch: f.fetch });
    await p.analyzeImage!({ prompt: "what", images: [IMAGE] });
    expect(f.calls[0]!.body.contents[0].parts).toEqual([
      { inline_data: { mime_type: "image/png", data: "QUJD" } },
      { text: "what" },
    ]);
  });

  it("lists only models that can generate content, across pages", async () => {
    const f = fakeFetch([
      ok({ models: [{ name: "models/a", supportedGenerationMethods: ["generateContent"] }, { name: "models/emb", supportedGenerationMethods: ["embedContent"] }], nextPageToken: "T2" }),
      ok({ models: [{ name: "models/b", supportedGenerationMethods: ["generateContent", "countTokens"] }] }),
    ]);
    const p = createProvider("gemini", { apiKey: KEY, fetch: f.fetch });
    expect((await p.listModels()).map((m) => m.id)).toEqual(["a", "b"]);
    expect(f.calls[1]!.url).toContain("pageToken=T2");
    expect(f.calls.every((c) => !c.url.includes(KEY))).toBe(true);
  });

  it("explains an empty reply with a safe finish reason", async () => {
    const f = fakeFetch([ok({ candidates: [{ finishReason: "SAFETY" }] })]);
    const p = createProvider("gemini", { apiKey: KEY, model: "g", fetch: f.fetch });
    await expect(p.generateText({ prompt: "x" })).rejects.toThrow(/no text \(SAFETY\)/);
  });
});

describe("openai", () => {
  it("uses the Responses API and finds the message item wherever it is", async () => {
    const f = fakeFetch([
      ok({ output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: "done" }] }] }),
    ]);
    const p = createProvider("openai", { apiKey: KEY, model: "m", fetch: f.fetch });
    expect(await p.generateText({ prompt: "hi", system: "sys", maxTokens: 4, json: true, temperature: 0.2 })).toBe("done");
    const call = f.calls[0]!;
    expect(call.url).toBe("https://api.openai.com/v1/responses");
    expect(call.headers["authorization"]).toBe(`Bearer ${KEY}`);
    expect(call.body.instructions).toBe("sys");
    expect(call.body.max_output_tokens).toBe(16);
    expect(call.body.text).toEqual({ format: { type: "json_object" } });
    expect(call.body.temperature).toBeUndefined();
  });

  it("sends images as input_image data URLs", async () => {
    const f = fakeFetch([ok({ output: [{ type: "message", content: [{ type: "output_text", text: "x" }] }] })]);
    const p = createProvider("openai", { apiKey: KEY, model: "m", fetch: f.fetch });
    await p.analyzeImage!({ prompt: "see", images: [IMAGE] });
    expect(f.calls[0]!.body.input[0].content).toEqual([
      { type: "input_text", text: "see" },
      { type: "input_image", image_url: "data:image/png;base64,QUJD" },
    ]);
  });

  it("lists model ids", async () => {
    const f = fakeFetch([ok({ data: [{ id: "a" }, { id: "b" }, { nope: 1 }] })]);
    expect((await createProvider("openai", { apiKey: KEY, fetch: f.fetch }).listModels()).map((m) => m.id)).toEqual(["a", "b"]);
  });
});

describe("anthropic", () => {
  it("sends the version header, no temperature, and no browser header in Node", async () => {
    const f = fakeFetch([ok({ content: [{ type: "text", text: "hi" }] })]);
    const p = createProvider("anthropic", { apiKey: KEY, model: "m", fetch: f.fetch });
    expect(await p.generateText({ prompt: "x", system: "s", temperature: 0.9 })).toBe("hi");
    const call = f.calls[0]!;
    expect(call.url).toBe("https://api.anthropic.com/v1/messages");
    expect(call.headers["x-api-key"]).toBe(KEY);
    expect(call.headers["anthropic-version"]).toBe(ANTHROPIC_VERSION);
    expect(call.headers["anthropic-dangerous-direct-browser-access"]).toBeUndefined();
    expect(call.body.temperature).toBeUndefined();
    expect(call.body.max_tokens).toBe(2048);
    expect(call.body.system).toBe("s");
  });

  it("adds the browser header only when running in a browser", async () => {
    const f = fakeFetch([ok({ content: [{ type: "text", text: "hi" }] })]);
    await createProvider("anthropic", { apiKey: KEY, model: "m", browser: true, fetch: f.fetch }).generateText({ prompt: "x" });
    expect(f.calls[0]!.headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
  });

  it("sends images as base64 sources before the text", async () => {
    const f = fakeFetch([ok({ content: [{ type: "text", text: "x" }] })]);
    await createProvider("anthropic", { apiKey: KEY, model: "m", fetch: f.fetch }).analyzeImage!({ prompt: "p", images: [IMAGE] });
    expect(f.calls[0]!.body.messages[0].content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: "QUJD" } },
      { type: "text", text: "p" },
    ]);
  });

  it("lists models with vision support and follows pagination", async () => {
    const f = fakeFetch([
      ok({ data: [{ id: "a", capabilities: { image_input: { supported: true } } }], has_more: true, last_id: "a" }),
      ok({ data: [{ id: "b", capabilities: { image_input: { supported: false } } }, { id: "c" }], has_more: false }),
    ]);
    const models = await createProvider("anthropic", { apiKey: KEY, fetch: f.fetch }).listModels();
    expect(models).toEqual([{ id: "a", vision: true }, { id: "b", vision: false }, { id: "c" }]);
    expect(f.calls[1]!.url).toContain("after_id=a");
  });
});

describe("ollama", () => {
  it("chats without streaming and sends raw base64 images", async () => {
    const f = fakeFetch([ok({ message: { content: "yo" } })]);
    const p = createProvider("ollama", { model: "llava:latest", fetch: f.fetch });
    expect(await p.analyzeImage!({ prompt: "look", system: "s", images: [IMAGE], temperature: 0.1, maxTokens: 9, json: true })).toBe("yo");
    const call = f.calls[0]!;
    expect(call.url).toBe("http://localhost:11434/api/chat");
    expect(call.headers["authorization"]).toBeUndefined();
    expect(call.body).toEqual({
      model: "llava:latest",
      stream: false,
      format: "json",
      options: { temperature: 0.1, num_predict: 9 },
      messages: [
        { role: "system", content: "s" },
        { role: "user", content: "look", images: ["QUJD"] },
      ],
    });
  });

  it("lists models from /api/tags", async () => {
    const f = fakeFetch([ok({ models: [{ name: "llama3:latest" }, { name: "llava:7b" }] })]);
    expect((await createProvider("ollama", { fetch: f.fetch }).listModels()).map((m) => m.id)).toEqual(["llama3:latest", "llava:7b"]);
    expect(f.calls[0]!.url).toBe("http://localhost:11434/api/tags");
  });

  it("normalizes OLLAMA_HOST values", () => {
    expect(normalizeOllamaHost(undefined)).toBe("http://localhost:11434");
    expect(normalizeOllamaHost("127.0.0.1:11434")).toBe("http://127.0.0.1:11434");
    expect(normalizeOllamaHost("0.0.0.0")).toBe("http://localhost:11434");
    expect(normalizeOllamaHost("http://box.local:9000/")).toBe("http://box.local:9000");
    expect(normalizeOllamaHost("https://ollama.example.com")).toBe("https://ollama.example.com");
  });
});

describe("custom (OpenAI-compatible)", () => {
  it("needs a base URL", () => {
    expect(() => createProvider("custom", {})).toThrow(/no base URL/);
  });

  it("posts to chat/completions and works without a key", async () => {
    const f = fakeFetch([ok({ choices: [{ message: { content: "ok" } }] })]);
    const p = createProvider("custom", { baseUrl: "http://localhost:1234/v1/", model: "m", fetch: f.fetch });
    expect(await p.generateText({ prompt: "x", system: "s", temperature: 0.3, maxTokens: 20, json: true })).toBe("ok");
    const call = f.calls[0]!;
    expect(call.url).toBe("http://localhost:1234/v1/chat/completions");
    expect(call.headers["authorization"]).toBeUndefined();
    expect(call.body).toEqual({
      model: "m",
      temperature: 0.3,
      max_tokens: 20,
      messages: [{ role: "system", content: "s" }, { role: "user", content: "x" }],
    });
  });

  it("sends a bearer key and image_url data URLs", async () => {
    const f = fakeFetch([ok({ choices: [{ message: { content: "ok" } }] })]);
    const p = createProvider("custom", { baseUrl: "https://openrouter.ai/api/v1", apiKey: KEY, model: "m", fetch: f.fetch });
    await p.analyzeImage!({ prompt: "p", images: [IMAGE] });
    expect(f.calls[0]!.headers["authorization"]).toBe(`Bearer ${KEY}`);
    expect(f.calls[0]!.body.messages[0].content).toEqual([
      { type: "text", text: "p" },
      { type: "image_url", image_url: { url: "data:image/png;base64,QUJD" } },
    ]);
  });

  it("lists models from /models", async () => {
    const f = fakeFetch([ok({ data: [{ id: "x/y" }] })]);
    const p = createProvider("custom", { baseUrl: "https://h/v1", fetch: f.fetch });
    expect((await p.listModels()).map((m) => m.id)).toEqual(["x/y"]);
    expect(f.calls[0]!.url).toBe("https://h/v1/models");
  });
});

describe("errors never leak the key", () => {
  const providers: ProviderId[] = ["gemini", "openai", "anthropic", "custom"];

  it.each(providers)("%s: a 401 whose body echoes the key shows only status and code", async (id) => {
    const f = fakeFetch(() => ({
      status: 401,
      json: { error: { message: `Incorrect API key provided: ${KEY}`, type: "invalid_request_error", code: "invalid_api_key" } },
    }));
    const p = createProvider(id, { apiKey: KEY, model: "m", baseUrl: "https://h/v1", fetch: f.fetch });
    const error = await p.generateText({ prompt: "x" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    const e = error as ProviderError;
    expect(e.message).not.toContain(KEY);
    expect(e.message).toContain("HTTP 401");
    expect(e.message).toContain("authentication failed");
    expect(e.message).toContain("(invalid_api_key)");
    expect(e.status).toBe(401);
  });

  it("drops error codes that are free text", async () => {
    const f = fakeFetch(() => ({ status: 400, json: { error: { code: `bad key ${KEY}` } } }));
    const p = createProvider("openai", { apiKey: KEY, model: "m", fetch: f.fetch });
    const e = (await p.generateText({ prompt: "x" }).catch((x: unknown) => x)) as ProviderError;
    expect(e.message).toBe("openai: HTTP 400, the request was rejected");
  });

  it("network failures name only the host", async () => {
    const f = fakeFetch(() => new Error(`connect failed to https://h/v1?key=${KEY}`));
    const p = createProvider("custom", { baseUrl: "https://example.test/v1", apiKey: KEY, model: "m", fetch: f.fetch });
    const e = (await p.generateText({ prompt: "x" }).catch((x: unknown) => x)) as ProviderError;
    expect(e.message).toBe("custom: could not reach example.test");
    expect(e.message).not.toContain(KEY);
  });

  it("times out with a clear message", async () => {
    const slow = ((_: string, init: any) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new Error("aborted")));
      })) as unknown as typeof fetch;
    const p = createProvider("ollama", { model: "m", fetch: slow, timeoutMs: 20 });
    const e = (await p.generateText({ prompt: "x" }).catch((x: unknown) => x)) as ProviderError;
    expect(e.message).toMatch(/could not reach localhost:11434 \(no answer after/);
    expect(e.code).toBe("timeout");
  });

  it("asks for a model and a key instead of guessing", async () => {
    const p = createProvider("gemini", { apiKey: KEY, fetch: fakeFetch([ok({})]).fetch });
    await expect(p.generateText({ prompt: "x" })).rejects.toThrow(/no model set.*--model gemini:<model-id>/);
    const q = createProvider("gemini", { model: "m", fetch: fakeFetch([ok({})]).fetch });
    await expect(q.generateText({ prompt: "x" })).rejects.toThrow("gemini: no API key set");
  });

  it("rejects replies that are not JSON", async () => {
    const f = fakeFetch(() => ({ text: "<html>nope</html>" }));
    const p = createProvider("openai", { apiKey: KEY, model: "m", fetch: f.fetch });
    await expect(p.generateText({ prompt: "x" })).rejects.toThrow("not valid JSON");
  });
});

describe("testConnection", () => {
  const stub = (parts: Partial<Provider>): Provider => ({
    id: "gemini",
    label: "x",
    generateText: async () => "OK",
    analyzeImage: async () => "OK",
    listModels: async () => [{ id: "a" }, { id: "b" }],
    ...parts,
  });

  it("reports models, latency and vision when everything works", async () => {
    const r = await testConnection(stub({}), "a");
    expect(r).toMatchObject({ ok: true, modelCount: 2, vision: true, problems: [] });
    expect(r.latencyMs).toBeGreaterThanOrEqual(0);
    expect(r.modelIds).toEqual(["a", "b"]);
  });

  it("reports no vision when the image request fails, but still connects", async () => {
    const r = await testConnection(stub({ analyzeImage: async () => { throw new ProviderError("x: HTTP 400, the request was rejected"); } }), "a");
    expect(r.ok).toBe(true);
    expect(r.vision).toBe(false);
    expect(r.problems[0]).toMatch(/may not support images/);
  });

  it("says vision is off when the provider cannot read images", async () => {
    const { analyzeImage: _drop, ...noVision } = stub({});
    const r = await testConnection(noVision as Provider, "a");
    expect(r.vision).toBe(false);
  });

  it("works when listing fails but the model answers", async () => {
    const r = await testConnection(stub({ listModels: async () => { throw new ProviderError("x: HTTP 404, not found"); } }), "a");
    expect(r.ok).toBe(true);
    expect(r.modelCount).toBeUndefined();
    expect(r.problems[0]).toMatch(/Listing models failed/);
  });

  it("fails when the text request fails", async () => {
    const r = await testConnection(stub({ generateText: async () => { throw new ProviderError("x: HTTP 401, authentication failed"); } }), "a");
    expect(r.ok).toBe(false);
    expect(r.problems.join(" ")).toMatch(/Text request failed/);
  });

  it("without a model only tests the connection and says so", async () => {
    const r = await testConnection(stub({}), undefined);
    expect(r.ok).toBe(true);
    expect(r.latencyMs).toBeUndefined();
    expect(r.problems[0]).toMatch(/No model chosen/);
  });

  it("does not leak unexpected error text", async () => {
    const r = await testConnection(stub({ generateText: async () => { throw new Error(`boom ${KEY}`); } }), "a");
    expect(r.problems.join(" ")).not.toContain(KEY);
  });
});

describe("configuration", () => {
  it("splits provider:model at the first colon only", () => {
    expect(parseModelSpec("ollama:llama3:latest")).toEqual({ id: "ollama", model: "llama3:latest" });
    expect(parseModelSpec("Gemini")).toEqual({ id: "gemini" });
    expect(parseModelSpec("gemini:")).toEqual({ id: "gemini" });
  });

  it("rejects unknown providers", () => {
    expect(() => parseModelSpec("mystery:x")).toThrow(/Unknown provider "mystery"/);
  });

  it("reads settings from the environment and treats empty values as unset", () => {
    const env = { GEMINI_API_KEY: ` ${KEY} `, GEMINI_MODEL: "", OPENAI_API_KEY: "", CUSTOM_BASE_URL: "http://x/v1", OLLAMA_HOST: "10.0.0.2" };
    expect(configFromEnv("gemini", env)).toEqual({ apiKey: KEY });
    expect(configFromEnv("custom", env)).toEqual({ baseUrl: "http://x/v1" });
    expect(configFromEnv("ollama", env)).toEqual({ baseUrl: "http://10.0.0.2:11434" });
    expect(isConfigured("gemini", env)).toBe(true);
    expect(isConfigured("openai", env)).toBe(false);
    expect(isConfigured("custom", env)).toBe(true);
    expect(isConfigured("custom", {})).toBe(false);
    expect(isConfigured("ollama", {})).toBe(true);
  });

  it("knows exactly five providers", () => {
    expect(PROVIDER_IDS).toEqual(["gemini", "openai", "anthropic", "ollama", "custom"]);
  });

  it("parses .env text", () => {
    const env = parseDotenv(
      ['# comment', 'A=1', 'export B="two words"', "C='x # y'", 'D=plain # trailing', '', 'E=', 'bad line', '=nokey'].join("\n"),
    );
    expect(env).toEqual({ A: "1", B: "two words", C: "x # y", D: "plain", E: "" });
  });
});
