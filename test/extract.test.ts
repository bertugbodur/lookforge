import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hexToRgb, type Pixels } from "../src/check/color.js";
import { runExtract } from "../src/commands/extract.js";
import type { Io } from "../src/commands/io.js";
import {
  buildDraft,
  estimateHardness,
  extractPrompt,
  suggestWithModel,
  suggestionSchema,
} from "../src/extract/draft.js";
import { colorName, extractPalette } from "../src/extract/palette.js";
import type { Provider } from "../src/providers/types.js";
import { parseBrandYaml, validateBrand } from "../src/schema/index.js";

const KEY = "SECRET-KEY-123";

function image(width: number, height: number, color: (x: number, y: number) => [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = color(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}
/** Left part one color, the rest another. */
const split = (a: string, b: string, at = 0.6): Pixels => {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return image(100, 100, (x) => (x < at * 100 ? ca : cb));
};

describe("colorName", () => {
  it("names colors from a plain list", () => {
    expect(colorName("#111111")).toBe("Black");
    expect(colorName("#F5F5F2")).toBe("White");
    expect(colorName("#B5541C")).toBe("Rust");
    expect(colorName("#D8B48A")).toBe("Sand");
  });
});

describe("extractPalette", () => {
  it("gives roles, names and a usage that never passes 100", () => {
    const images = [split("#B5541C", "#1C1B19"), split("#B5541C", "#D8B48A"), split("#B5541C", "#1C1B19")];
    const palette = extractPalette(images);
    expect(palette[0]).toMatchObject({ hex: "#B5541C", role: "primary", name: "Rust" });
    expect(palette.filter((c) => c.role === "primary")).toHaveLength(1);
    expect(palette.map((c) => c.hex)).toContain("#1C1B19");
    expect(palette.reduce((sum, c) => sum + c.usage, 0)).toBeLessThanOrEqual(100);
    expect(new Set(palette.map((c) => c.hex)).size).toBe(palette.length);
  });

  it("joins the same color found in different pictures", () => {
    const palette = extractPalette([split("#B5541C", "#1C1B19"), split("#B85A22", "#1C1B19")]);
    expect(palette).toHaveLength(2);
    expect(palette[0]?.usage).toBe(60);
  });

  it("keeps at most five colors and makes names unique", () => {
    const many = image(100, 100, (x) => [(Math.floor(x / 10) * 25) % 256, (Math.floor(x / 10) * 60) % 256, 40]);
    const palette = extractPalette([many], 5);
    expect(palette.length).toBeLessThanOrEqual(5);
    expect(new Set(palette.map((c) => c.name)).size).toBe(palette.length);
  });

  it("returns nothing for no images", () => {
    expect(extractPalette([])).toEqual([]);
  });
});

describe("estimateHardness", () => {
  const ramp = (lo: number, hi: number) =>
    image(100, 100, (_x, y) => {
      const g = Math.round(lo + (hi - lo) * (y / 99));
      return [g, g, g];
    });

  it("reads flat pictures as soft and contrasty ones as hard", () => {
    expect(estimateHardness([ramp(90, 170)])).toBe("soft");
    expect(estimateHardness([ramp(0, 255)])).toBe("hard");
    expect(estimateHardness([ramp(40, 220)])).toBe("medium");
    expect(estimateHardness([])).toBe("soft");
  });
});

describe("buildDraft", () => {
  const palette = extractPalette([split("#B5541C", "#1C1B19")]);
  const base = { name: "Test Brand", palette, hardness: "medium" as const };

  it("always passes the brand schema, even with no model", () => {
    const draft = buildDraft(base);
    expect(validateBrand(draft.brand).ok).toBe(true);
    const parsed = parseBrandYaml(draft.yaml);
    expect(parsed.ok).toBe(true);
    expect(draft.yaml.startsWith("# Draft brand.yaml made by `lookforge extract`.")).toBe(true);
    expect([...draft.todos].sort()).toEqual(["backgrounds", "mood", "segment", "tagline"]);
    expect(draft.yaml).toContain("TODO");
    expect(draft.brand["palette"]).toMatchObject({ colors: palette });
  });

  it("makes `validate` warn about every TODO left in the draft", () => {
    const parsed = parseBrandYaml(buildDraft(base).yaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const paths = parsed.conflicts.filter((c) => c.code === "unfinished-placeholder").flatMap((c) => c.paths);
    expect(paths.sort()).toEqual(["backgrounds[0]", "mood[0]", "mood[1]", "mood[2]", "segment", "tagline"]);
    expect(parsed.conflicts.every((c) => c.severity === "warning")).toBe(true);
  });

  it("uses the measured hardness and keeps references", () => {
    const draft = buildDraft({ ...base, references: ["refs/a.jpg", "refs/b.jpg"] });
    expect(draft.brand["lighting"]).toMatchObject({ hardness: "medium" });
    expect(draft.brand["references"]).toEqual(["refs/a.jpg", "refs/b.jpg"]);
  });

  it("applies a model's suggestion and clears the TODOs it fills", () => {
    const draft = buildDraft({
      ...base,
      suggestion: suggestionSchema.parse({
        tagline: "Built for the long road",
        segment: "streetwear",
        lighting: { direction: "low-side", hardness: "hard", temperatureK: 3400 },
        camera: { focalLengthMm: 35, aperture: 2.8, angle: "low", look: "film" },
        backgrounds: ["desert at dusk"],
        mood: ["raw", "warm", "quiet"],
        do: ["shoot at golden hour"],
      }),
    });
    expect(draft.todos).toEqual([]);
    expect(draft.brand["tagline"]).toBe("Built for the long road");
    expect(draft.brand["lighting"]).toMatchObject({ direction: "low-side", temperatureK: 3400 });
    expect(draft.yaml).not.toContain("TODO:");
    expect(draft.notes.join("\n")).toContain("lighting: suggested by your model.");
    expect(validateBrand(draft.brand).ok).toBe(true);
  });

  it("drops a suggestion that breaks the format or contradicts itself, and says so", () => {
    const draft = buildDraft({
      ...base,
      suggestion: suggestionSchema.parse({
        mood: ["only", "two"],
        camera: { focalLengthMm: 2, aperture: 2.8, angle: "low", look: "film" },
        lighting: { direction: "side", hardness: "soft", temperatureK: 7000, goldenHourOnly: true },
        tagline: "Fine",
      }),
    });
    expect(draft.brand["tagline"]).toBe("Fine");
    expect(draft.brand["mood"]).toEqual(["TODO", "TODO", "TODO"]);
    expect(draft.brand["camera"]).toMatchObject({ focalLengthMm: 50 });
    expect(draft.brand["lighting"]).toMatchObject({ temperatureK: 5200, goldenHourOnly: false });
    const notes = draft.notes.join("\n");
    expect(notes).toContain("mood: the model's suggestion did not fit");
    expect(notes).toContain("camera: the model's suggestion did not fit");
    expect(notes).toContain("lighting: the model's suggestion did not fit");
    expect(validateBrand(draft.brand).ok).toBe(true);
  });

  it("drops duplicate palette colors", () => {
    const dup = [...palette, { ...palette[0]!, name: "Again", role: "accent" as const }];
    expect(validateBrand(buildDraft({ ...base, palette: dup }).brand).ok).toBe(true);
  });
});

describe("suggestion schema and prompt", () => {
  it("tolerates a partly wrong reply", () => {
    const s = suggestionSchema.parse({ tagline: 5, lighting: { direction: "sideways" }, mood: "calm", do: ["a", ""] });
    expect(s.tagline).toBeUndefined();
    expect(s.lighting).toBeUndefined();
  });

  it("keeps the measured palette out of the model's hands and avoids describing people", () => {
    const prompt = extractPrompt(extractPalette([split("#B5541C", "#1C1B19")]), 4);
    expect(prompt).toContain("#B5541C");
    expect(prompt).toContain("Do not change it");
    expect(prompt).toContain("Do not describe or identify any person");
    expect(prompt).toContain("4 photos");
  });

  it("asks a model that can see, and refuses one that cannot", async () => {
    const seen: unknown[] = [];
    const provider: Provider = {
      id: "custom",
      label: "Fake",
      generateText: async () => "",
      listModels: async () => [],
      analyzeImage: async (request) => {
        seen.push(request);
        return '```json\n{"tagline":"Hello"}\n```';
      },
    };
    const palette = extractPalette([split("#B5541C", "#1C1B19")]);
    const out = await suggestWithModel(provider, [{ mediaType: "image/jpeg", base64: "AAAA" }], palette);
    expect(out.tagline).toBe("Hello");
    expect((seen[0] as { images: unknown[] }).images).toHaveLength(1);
    const blind: Provider = { id: "custom", label: "Blind", generateText: async () => "", listModels: async () => [] };
    await expect(suggestWithModel(blind, [], palette)).rejects.toThrow(/cannot read images/);
  });
});

describe("extract command", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "lookforge-extract-"));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  });

  const capture = () => {
    const out: string[] = [];
    const err: string[] = [];
    const io: Io = { out: (l) => out.push(l), err: (l) => err.push(l) };
    return { io, out, err };
  };

  async function makeRefs(count = 5): Promise<string> {
    const folder = join(dir, "refs");
    mkdirSync(folder);
    for (let i = 1; i <= count; i++) {
      const raw = split("#B5541C", i % 2 ? "#1C1B19" : "#D8B48A");
      await sharp(Buffer.from(raw.data as Uint8ClampedArray), { raw: { width: 100, height: 100, channels: 4 } })
        .png()
        .toFile(join(folder, `ref-${i}.png`));
    }
    return folder;
  }

  it("writes a draft brand.yaml that validates, with no model", async () => {
    const folder = await makeRefs();
    const out = join(dir, "brand.yaml");
    const { io, out: lines } = capture();
    expect(await runExtract(folder, { out, name: "Draft Co" }, {}, io)).toBe(0);
    const parsed = parseBrandYaml(readFileSync(out, "utf8"));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.brand.name).toBe("Draft Co");
      expect(parsed.brand.palette.colors[0]?.hex).toBe("#B5541C");
      expect(parsed.brand.references).toHaveLength(5);
    }
    expect(lines[0]).toContain("from 5 references");
    expect(lines.join("\n")).toContain("No model was used");
    expect(lines.join("\n")).toContain("Fill in:");
  });

  it("refuses to overwrite without --force", async () => {
    const folder = await makeRefs();
    const out = join(dir, "brand.yaml");
    writeFileSync(out, "keep me");
    const { io, err } = capture();
    expect(await runExtract(folder, { out }, {}, io)).toBe(1);
    expect(err[0]).toContain("already exists");
    expect(readFileSync(out, "utf8")).toBe("keep me");
    expect(await runExtract(folder, { out, force: true }, {}, capture().io)).toBe(0);
    expect(readFileSync(out, "utf8")).not.toBe("keep me");
  });

  it("uses the connected model's suggestions and keeps its key out of the file", async () => {
    const folder = await makeRefs(3);
    const bodies: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      bodies.push(init.body);
      const content = JSON.stringify({
        tagline: "Dust and denim",
        segment: "streetwear",
        mood: ["raw", "dry", "warm"],
        backgrounds: ["salt flats"],
      });
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const env = { CUSTOM_BASE_URL: "http://localhost:1234/v1", CUSTOM_API_KEY: KEY };
    const out = join(dir, "nested", "brand.yaml");
    const { io, out: lines, err } = capture();
    expect(await runExtract(folder, { out, model: "custom:vision-test" }, env, io)).toBe(0);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.match(/data:image\/jpeg;base64,/g)).toHaveLength(3);
    const text = readFileSync(out, "utf8");
    expect(text).toContain("Dust and denim");
    expect(parseBrandYaml(text).ok).toBe(true);
    expect(lines.join("\n")).toContain("suggested by custom:vision-test");
    expect([text, ...lines, ...err].join("\n")).not.toContain(KEY);
  });

  it("falls back to the palette alone when the model fails", async () => {
    const folder = await makeRefs(3);
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    const out = join(dir, "brand.yaml");
    const { io, out: lines, err } = capture();
    expect(await runExtract(folder, { out, model: "custom:vision-test" }, { CUSTOM_BASE_URL: "http://localhost:1234/v1" }, io)).toBe(0);
    expect(parseBrandYaml(readFileSync(out, "utf8")).ok).toBe(true);
    expect(err.join("\n")).toContain("did not give a usable suggestion");
    expect(lines.join("\n")).toContain("No model was used");
  });

  it("reports bad input", async () => {
    const folder = await makeRefs();
    const empty = join(dir, "empty");
    mkdirSync(empty);
    const broken = join(dir, "broken");
    mkdirSync(broken);
    writeFileSync(join(broken, "x.png"), "not an image");
    const out = join(dir, "o.yaml");
    const cases: [string, { model?: string }, RegExp][] = [
      [join(dir, "missing"), {}, /Cannot read/],
      [empty, {}, /No images found/],
      [broken, {}, /None of the files could be read/],
      [folder, { model: "gemini:x" }, /No key for gemini/],
    ];
    for (const [target, options, pattern] of cases) {
      const { io, err } = capture();
      expect(await runExtract(target, { out, ...options }, {}, io)).toBe(1);
      expect(err.join(" ")).toMatch(pattern);
    }
    expect(existsSync(out)).toBe(false);
  });
});
