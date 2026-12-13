import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADAPTERS, parseImageModels } from "../src/adapters/index.js";
import type { Io } from "../src/commands/io.js";
import { runModelsList, runModelsTest } from "../src/commands/models.js";
import { runPrompts } from "../src/commands/prompts.js";
import { extractJson, planShotsWithModel } from "../src/generate/ai.js";
import { buildPack } from "../src/generate/pack.js";
import { renderJson, renderMarkdown } from "../src/generate/render.js";
import { planShots } from "../src/generate/shots.js";
import { resolveChannel } from "../src/presets/channels.js";
import type { Provider } from "../src/providers/types.js";
import { parseBrandYaml, type Brand } from "../src/schema/index.js";

const EXAMPLE = new URL("../examples/dune-supply/brand.yaml", import.meta.url);
const brand = (): Brand => {
  const r = parseBrandYaml(readFileSync(EXAMPLE, "utf8"));
  if (!r.ok) throw new Error("invalid example");
  return r.brand;
};
const lookbook = () => resolveChannel("lookbook")[0]!;
const examplePath = () => decodeURIComponent(EXAMPLE.pathname).replace(/^\/([A-Za-z]:)/, "$1");

const KEY = "SECRET-KEY-123";

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  const io: Io = { out: (l) => out.push(l), err: (l) => err.push(l) };
  return { io, out, err };
}

const fakeProvider = (reply: string | (() => never)): Provider => ({
  id: "gemini",
  label: "fake",
  generateText: async () => (typeof reply === "string" ? reply : reply()),
  listModels: async () => [],
});

describe("planShots (templates)", () => {
  it("plans every template by default", () => {
    const plan = planShots(brand(), lookbook(), { product: "wool coat" });
    expect(plan.shots.map((s) => s.index)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(plan.shots[0]?.scene).toBe("a model wearing the wool coat, walking through the scene, small in the frame");
    expect(plan.warnings).toEqual([]);
  });

  it("honors a smaller frame count", () => {
    expect(planShots(brand(), lookbook(), { product: "x", frames: 2 }).shots).toHaveLength(2);
  });

  it("caps at the number of templates and says so", () => {
    const plan = planShots(brand(), lookbook(), { product: "x", frames: 10 });
    expect(plan.shots).toHaveLength(6);
    expect(plan.warnings[0]).toMatch(/only 6 frame templates exist/);
  });

  it("uses the request as the setting for every frame", () => {
    const plan = planShots(brand(), lookbook(), { product: "x", frames: 2, request: "a rooftop at sunset" });
    expect(plan.shots.every((s) => s.setting === "a rooftop at sunset")).toBe(true);
  });
});

describe("extractJson", () => {
  it("reads plain JSON, fenced JSON and JSON inside chatter", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractJson('Sure!\n```json\n{"a":2}\n```\nHope that helps')).toEqual({ a: 2 });
    expect(extractJson('Here you go: {"a":3} done')).toEqual({ a: 3 });
  });

  it("throws when there is no object", () => {
    expect(() => extractJson("no json here")).toThrow(/no JSON object/);
  });
});

describe("planShotsWithModel", () => {
  const reply = JSON.stringify({
    shots: [
      { title: "Dune walk", framing: "wide", scene: "a model wearing the coat, crossing a ridge", setting: "a dune ridge" },
      { title: "Odd framing", framing: "bird's-eye", scene: "a model wearing the coat, seated" },
      { title: "Third", framing: "close", scene: "close on the collar" },
    ],
  });

  it("turns the model's reply into shots, fixing unknown framings", async () => {
    const plan = await planShotsWithModel(fakeProvider(reply), brand(), lookbook(), { product: "coat", frames: 2 });
    expect(plan.shots).toHaveLength(2);
    expect(plan.shots[0]).toMatchObject({ index: 1, title: "Dune walk", framing: "wide", setting: "a dune ridge" });
    expect(plan.shots[1]).toMatchObject({ index: 2, framing: "medium" });
    expect(plan.shots[1]?.setting).toBeUndefined();
  });

  it("warns when the model plans fewer frames than asked", async () => {
    const plan = await planShotsWithModel(fakeProvider(reply), brand(), lookbook(), { product: "coat", frames: 5 });
    expect(plan.shots).toHaveLength(3);
    expect(plan.warnings[0]).toMatch(/planned 3 frames, not 5/);
  });

  it("sends the brand facts and the user's request, but no secrets", async () => {
    let seen = "";
    const p: Provider = {
      ...fakeProvider(reply),
      generateText: async (r) => {
        seen = `${r.system}\n${r.prompt}`;
        return reply;
      },
    };
    await planShotsWithModel(p, brand(), lookbook(), { product: "coat", request: "desert at dusk" });
    expect(seen).toContain("desert at dusk");
    expect(seen).toContain("Dune Supply");
    expect(seen).toContain("smiling to camera");
  });

  it("rejects an unusable reply", async () => {
    await expect(planShotsWithModel(fakeProvider("I cannot do that"), brand(), lookbook(), { product: "x" })).rejects.toThrow();
    await expect(planShotsWithModel(fakeProvider('{"shots":[]}'), brand(), lookbook(), { product: "x" })).rejects.toThrow();
  });
});

describe("buildPack", () => {
  const base = { brand: brand(), channels: ["lookbook"], brief: { product: "coat", frames: 2 }, adapters: parseImageModels("midjourney,flux") };

  it("writes one prompt per frame and model", async () => {
    const pack = await buildPack(base);
    expect(pack.planner).toEqual({ kind: "templates" });
    expect(pack.models).toEqual(["midjourney", "flux"]);
    expect(pack.variants).toHaveLength(1);
    expect(pack.variants[0]?.prompts).toHaveLength(4);
  });

  it("builds every variant of a channel and removes duplicates", async () => {
    const pack = await buildPack({ ...base, channels: ["ecom", "ecom/packshot", "instagram"], brief: { product: "coat", frames: 1 } });
    expect(pack.variants.map((v) => v.id)).toEqual([
      "ecom/packshot", "ecom/on-model-full", "ecom/on-model-half", "instagram/post", "instagram/story",
    ]);
  });

  it("uses the planner model's frames", async () => {
    const reply = JSON.stringify({ shots: [{ title: "From model", framing: "wide", scene: "a model wearing the coat" }] });
    const pack = await buildPack({
      ...base,
      brief: { product: "coat", frames: 1 },
      planner: { provider: fakeProvider(reply), providerId: "gemini", model: "m-1" },
    });
    expect(pack.planner).toEqual({ kind: "model", provider: "gemini", model: "m-1" });
    expect(pack.variants[0]?.shots[0]?.title).toBe("From model");
  });

  it("falls back to templates with a warning when the model fails", async () => {
    const pack = await buildPack({
      ...base,
      planner: { provider: fakeProvider("not json"), providerId: "gemini", model: "m-1" },
    });
    expect(pack.warnings.join(" ")).toMatch(/planning with gemini failed.*Used the built-in templates/);
    expect(pack.variants[0]?.shots).toHaveLength(2);
  });

  it("rejects unknown channels", async () => {
    await expect(buildPack({ ...base, channels: ["nope"] })).rejects.toThrow(/Unknown channel/);
  });
});

describe("render", () => {
  it("renders Markdown with headings, prompts and notes", async () => {
    const pack = await buildPack({ brand: brand(), channels: ["lookbook"], brief: { product: "coat", frames: 1 }, adapters: parseImageModels("flux,gemini") });
    const md = renderMarkdown(pack);
    expect(md).toContain("# Dune Supply: prompt pack");
    expect(md).toContain("## Lookbook (4:5)");
    expect(md).toContain("### 01 Wide, in motion");
    expect(md).toContain("**Flux**");
    expect(md).toContain("**Gemini (Nano Banana)**");
    expect(md).toContain("Edit instruction");
    expect(md).toContain("> Flux has no negative prompt");
    expect(md).toContain("built-in templates (no model connected)");
  });

  it("renders JSON that round-trips", async () => {
    const pack = await buildPack({ brand: brand(), channels: ["banner"], brief: { product: "coat" }, adapters: [ADAPTERS.midjourney] });
    expect(JSON.parse(renderJson(pack))).toEqual(pack);
  });
});

describe("prompts command", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "lookforge-prompts-"));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  });

  it("writes Markdown and JSON next to each other and prints a summary", async () => {
    const { io, out, err } = capture();
    const code = await runPrompts(examplePath(), { channel: "lookbook", product: "wool coat", for: "midjourney,flux", frames: "2", out: dir }, {}, io);
    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(out[0]).toBe("Dune Supply: 4 prompts for 2 frames (midjourney, flux), planned by built-in templates.");

    const single = capture();
    await runPrompts(examplePath(), { channel: "banner", product: "coat", for: "flux", frames: "1", out: dir }, {}, single.io);
    expect(single.out[0]).toBe("Dune Supply: 1 prompt for 1 frame (flux), planned by built-in templates.");
    const md = join(dir, "prompts-dune-supply-lookbook.md");
    const json = join(dir, "prompts-dune-supply-lookbook.json");
    expect(existsSync(md)).toBe(true);
    expect(JSON.parse(readFileSync(json, "utf8")).variants[0].prompts).toHaveLength(4);
  });

  it("creates the output folder and can print the pack", async () => {
    const { io, out } = capture();
    const target = join(dir, "nested", "out");
    expect(await runPrompts(examplePath(), { channel: "ecom", product: "tee", frames: "1", out: target, print: true }, {}, io)).toBe(0);
    expect(existsSync(join(target, "prompts-dune-supply-ecom.md"))).toBe(true);
    expect(out.join("\n")).toContain("# Dune Supply: prompt pack");
  });

  it("reports an invalid brand file", async () => {
    const bad = join(dir, "brand.yaml");
    writeFileSync(bad, "name: Only a name\n");
    const { io, err } = capture();
    expect(await runPrompts(bad, { channel: "lookbook", product: "x", out: dir }, {}, io)).toBe(1);
    expect(err[0]).toMatch(/not valid.*lookforge validate/);
  });

  it("reports unknown channels, image models and bad numbers", async () => {
    for (const [opts, pattern] of [
      [{ channel: "tiktok", product: "x" }, /Unknown channel/],
      [{ channel: "lookbook", product: "x", for: "dalle" }, /Unknown image model/],
      [{ channel: "lookbook", product: "x", frames: "0" }, /--frames/],
      [{ channel: "lookbook", product: "x", frames: "abc" }, /--frames/],
      [{ channel: "lookbook", product: "x", creativity: "wild" }, /--creativity/],
    ] as const) {
      const { io, err } = capture();
      expect(await runPrompts(examplePath(), { ...opts, out: dir }, {}, io)).toBe(1);
      expect(err.join(" ")).toMatch(pattern);
    }
  });

  it("reports a missing file", async () => {
    const { io, err } = capture();
    expect(await runPrompts(join(dir, "nope.yaml"), { channel: "lookbook", product: "x", out: dir }, {}, io)).toBe(1);
    expect(err[0]).toMatch(/Cannot read/);
  });

  it("asks for a key before using --model", async () => {
    const { io, err } = capture();
    expect(await runPrompts(examplePath(), { channel: "lookbook", product: "x", model: "gemini:m", out: dir }, {}, io)).toBe(1);
    expect(err[0]).toBe("No key for gemini. Set GEMINI_API_KEY in your environment or in a .env file, or leave out --model.");
  });

  it("asks for a model id", async () => {
    const { io, err } = capture();
    expect(await runPrompts(examplePath(), { channel: "lookbook", product: "x", model: "gemini", out: dir }, { GEMINI_API_KEY: KEY }, io)).toBe(1);
    expect(err[0]).toMatch(/needs a model id/);
  });

  it("plans frames with the connected model through fetch", async () => {
    const reply = JSON.stringify({ shots: [{ title: "Ridge", framing: "wide", scene: "a model wearing the coat on a ridge" }] });
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] } }] }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { io, out, err } = capture();
    const code = await runPrompts(examplePath(), { channel: "lookbook", product: "coat", for: "flux", frames: "1", model: "gemini:g-1", out: dir }, { GEMINI_API_KEY: KEY }, io);
    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(out[0]).toContain("planned by gemini:g-1");
    expect(readFileSync(join(dir, "prompts-dune-supply-lookbook.md"), "utf8")).toContain("### 01 Ridge");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url).not.toContain(KEY);
    expect(init.headers["x-goog-api-key"]).toBe(KEY);
  });

  it("falls back to templates and warns when the connected model fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: `bad key ${KEY}`, status: "PERMISSION_DENIED" } }), { status: 403 })));
    const { io, out, err } = capture();
    const code = await runPrompts(examplePath(), { channel: "lookbook", product: "coat", for: "flux", frames: "1", model: "gemini:g-1", out: dir }, { GEMINI_API_KEY: KEY }, io);
    expect(code).toBe(0);
    expect(out[0]).toContain("planned by gemini:g-1");
    expect(err.join(" ")).toMatch(/warning: lookbook: planning with gemini failed/);
    expect(err.join(" ")).not.toContain(KEY);
    expect(readFileSync(join(dir, "prompts-dune-supply-lookbook.md"), "utf8")).not.toContain(KEY);
  });
});

describe("models command", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lists all five providers and never prints a key", () => {
    const { io, out } = capture();
    expect(runModelsList({ GEMINI_API_KEY: KEY, GEMINI_MODEL: "g-1", CUSTOM_BASE_URL: "http://x/v1" }, io)).toBe(0);
    const text = out.join("\n");
    expect(text).not.toContain(KEY);
    for (const id of ["gemini", "openai", "anthropic", "ollama", "custom"]) expect(text).toContain(id);
    expect(text).toMatch(/gemini\s+key set\s+g-1/);
    expect(text).toMatch(/openai\s+no key/);
    expect(text).toMatch(/ollama\s+local, not checked/);
    expect(text).toMatch(/custom\s+base URL set/);
  });

  it("refuses to test a provider without a key", async () => {
    const { io, err } = capture();
    expect(await runModelsTest("openai", {}, io)).toBe(1);
    expect(err[0]).toBe("No key for openai. Set OPENAI_API_KEY in your environment or in a .env file.");
  });

  it("rejects unknown providers", async () => {
    const { io, err } = capture();
    expect(await runModelsTest("mystery", {}, io)).toBe(1);
    expect(err[0]).toMatch(/Unknown provider/);
  });

  it("without a model it lists the models the key can use", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "m-1" }, { id: "m-2" }] }), { status: 200 })));
    const { io, out } = capture();
    expect(await runModelsTest("openai", { OPENAI_API_KEY: KEY }, io)).toBe(0);
    expect(out[0]).toBe("openai: connected, 2 models listed");
    expect(out).toContain("    openai:m-1");
  });

  it("with a model it reports text latency and vision", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      String(url).endsWith("/api/tags")
        ? new Response(JSON.stringify({ models: [{ name: "llava:7b" }] }), { status: 200 })
        : new Response(JSON.stringify({ message: { content: "OK" } }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { io, out } = capture();
    expect(await runModelsTest("ollama:llava:7b", {}, io)).toBe(0);
    expect(out[0]).toBe("ollama: connected, 1 models listed");
    expect(out.join("\n")).toMatch(/text:\s+ok, \d+ ms \(llava:7b\)/);
    expect(out.join("\n")).toContain("vision: supported");
  });

  it("fails clearly when the provider is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ECONNREFUSED"); }));
    const { io, err } = capture();
    expect(await runModelsTest("ollama", {}, io)).toBe(1);
    expect(err[0]).toBe("ollama: not connected");
    expect(err.join("\n")).toContain("could not reach localhost:11434");
  });
});
