import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assess,
  checkImage,
  combine,
  countBatch,
  deltaE,
  dominantColors,
  hexToLab,
  hexToRgb,
  measureExposure,
  renderImageJson,
  renderImageMarkdown,
  renderSummaryJson,
  renderSummaryMarkdown,
  rgbToHex,
  rgbToLab,
  runLocalChecks,
  scoreExposure,
  scoreFraming,
  scorePalette,
  scoreResolution,
  scoringOf,
  statusOf,
  visionCheck,
  visionPrompt,
  visionRules,
  type Criterion,
  type ImageReport,
  type Pixels,
} from "../src/check/index.js";
import { listImages, loadPixels, prepareForModel } from "../src/check/image.js";
import type { Io } from "../src/commands/io.js";
import { runCheck } from "../src/commands/check.js";
import { resolveChannel } from "../src/presets/channels.js";
import type { Provider } from "../src/providers/types.js";
import { parseBrandYaml, type Brand } from "../src/schema/index.js";

const exampleUrl = (name: string) => new URL(`../examples/${name}/brand.yaml`, import.meta.url);
const examplePath = (name: string) => decodeURIComponent(exampleUrl(name).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const brandOf = (name: string): Brand => {
  const r = parseBrandYaml(readFileSync(exampleUrl(name), "utf8"));
  if (!r.ok) throw new Error("invalid example");
  return r.brand;
};

const KEY = "SECRET-KEY-123";

/** Pixels from a function of position. */
function image(width: number, height: number, color: (x: number, y: number) => [number, number, number, number?]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = color(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a ?? 255;
    }
  }
  return { data, width, height };
}
const solid = (hex: string, w = 100, h = 100) => {
  const [r, g, b] = hexToRgb(hex);
  return image(w, h, () => [r, g, b]);
};

describe("color math", () => {
  it("matches the published CIEDE2000 reference pairs", () => {
    expect(deltaE([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3);
    expect(deltaE([50, 3.1571, -77.2803], [50, 0, -82.7485])).toBeCloseTo(2.8615, 3);
    expect(deltaE([50, 2.8361, -74.02], [50, 0, -82.7485])).toBeCloseTo(3.4412, 3);
    expect(deltaE([50, 2.5, 0], [50, 0, -2.5])).toBeCloseTo(4.3065, 3);
  });

  it("is zero for the same color and symmetric", () => {
    const a = hexToLab("#B5541C");
    const b = hexToLab("#1C1B19");
    expect(deltaE(a, a)).toBe(0);
    expect(deltaE(a, b)).toBeCloseTo(deltaE(b, a), 6);
  });

  it("converts sRGB to Lab", () => {
    const [l, a, b] = rgbToLab([255, 255, 255]);
    expect(l).toBeCloseTo(100, 1);
    expect(Math.abs(a)).toBeLessThan(0.1);
    expect(Math.abs(b)).toBeLessThan(0.1);
    expect(rgbToLab([0, 0, 0])[0]).toBeCloseTo(0, 5);
    expect(rgbToLab([255, 0, 0])[0]).toBeCloseTo(53.24, 1);
  });

  it("round-trips hex", () => {
    expect(rgbToHex(hexToRgb("#b5541c"))).toBe("#B5541C");
    expect(hexToRgb("#abc")).toEqual([170, 187, 204]);
  });
});

describe("dominantColors", () => {
  it("finds two colors with their shares", () => {
    const px = image(100, 100, (x) => (x < 70 ? [181, 84, 28] : [28, 27, 25]));
    const [a, b] = dominantColors(px, 5);
    expect(a?.hex).toBe("#B5541C");
    expect(a?.share).toBeCloseTo(0.7, 2);
    expect(b?.hex).toBe("#1C1B19");
    expect(b?.share).toBeCloseTo(0.3, 2);
  });

  it("merges near-identical shades", () => {
    const px = image(100, 100, (x) => [200 + (x % 3), 100, 50]);
    expect(dominantColors(px, 5)).toHaveLength(1);
  });

  it("ignores transparent pixels, and returns nothing for an empty picture", () => {
    expect(dominantColors(image(10, 10, () => [10, 20, 30, 0]))).toEqual([]);
    const half = image(10, 10, (x) => (x < 5 ? [255, 0, 0, 0] : [0, 0, 255, 255]));
    const out = dominantColors(half);
    expect(out).toHaveLength(1);
    expect(out[0]?.hex).toBe("#0000FF");
  });

  it("is deterministic and samples big pictures on a grid", () => {
    const px = image(900, 700, (x, y) => [(x * 7) % 256, (y * 5) % 256, 90]);
    expect(dominantColors(px)).toEqual(dominantColors(px));
  });
});

describe("palette score", () => {
  const brand = brandOf("dune-supply");
  const top = (hex: string, share = 1) => [{ hex, share }];

  it("is 100 for colors straight from the palette", () => {
    const c = scorePalette(
      brand.palette.colors.map((p) => ({ hex: p.hex, share: 0.2 })),
      brand,
    );
    expect(c.score).toBe(100);
    expect(c.meanDeltaE).toBe(0);
    expect(c.dominant[0]?.nearestName).toBeTruthy();
  });

  it("drops one point per delta E", () => {
    const c = scorePalette(top("#B85A22"), brand);
    expect(c.meanDeltaE).toBeGreaterThan(0.5);
    expect(c.score).toBe(Math.round(100 - c.meanDeltaE));
  });

  it("scores far-off colors low", () => {
    expect(scorePalette(top("#3060F0"), brand).score).toBeLessThan(60);
  });

  it("warns about a forbidden color and takes points off", () => {
    const c = scorePalette(top("#39FF14", 0.4), brand);
    expect(c.forbiddenHits.map((h) => h.name)).toEqual(["neon green"]);
    expect(c.reason).toContain('Forbidden color "neon green"');
    const without = scorePalette(top("#39FF14", 0.4), { ...brand, palette: { ...brand.palette, forbidden: [] } });
    expect(c.score).toBe(Math.max(0, without.score - 15));
  });

  it("ignores a forbidden color that covers almost nothing", () => {
    expect(scorePalette([{ hex: "#B5541C", share: 0.985 }, { hex: "#39FF14", share: 0.015 }], brand).forbiddenHits).toEqual([]);
  });

  it("flags a forbidden color above 2% of the picture", () => {
    expect(scorePalette([{ hex: "#B5541C", share: 0.97 }, { hex: "#39FF14", share: 0.03 }], brand).forbiddenHits).toHaveLength(1);
  });

  it("lists forbidden colors given by name only as unchecked", () => {
    const named = { ...brand, palette: { ...brand.palette, forbidden: [{ name: "any neon" }] } };
    expect(scorePalette(top("#B5541C"), named).unchecked).toEqual(["any neon"]);
  });
});

describe("exposure score", () => {
  const dune = brandOf("dune-supply"); // hard light
  const soft = { ...dune, lighting: { ...dune.lighting, hardness: "soft" as const } };

  it("measures brightness, spread and clipping", () => {
    const m = measureExposure(image(100, 100, (x) => (x < 50 ? [0, 0, 0] : [255, 255, 255])));
    expect(m.meanLuma).toBeCloseTo(0.5, 2);
    expect(m.crushed).toBeCloseTo(0.5, 2);
    expect(m.blown).toBeCloseTo(0.5, 2);
    expect(m.spread).toBeCloseTo(1, 2);
  });

  it("passes a healthy gradient", () => {
    const px = image(100, 100, (_x, y) => {
      const g = Math.round(40 + (y / 100) * 180);
      return [g, g, g];
    });
    const c = scoreExposure(px, dune);
    expect(c.score).toBe(100);
    expect(c.reason).toContain("hard light");
  });

  it("fails a black picture and a white picture", () => {
    const dark = scoreExposure(solid("#050505"), dune);
    expect(dark.score).toBeLessThan(30);
    expect(dark.findings.join(" ")).toMatch(/Too dark/);
    const bright = scoreExposure(solid("#FCFCFC"), dune);
    expect(bright.score).toBeLessThan(30);
    expect(bright.findings.join(" ")).toMatch(/Too bright|Blown/);
  });

  it("lets hard light carry deeper shadows than soft light", () => {
    // 8% pure black, the rest a wide mid-range ramp.
    const px = image(100, 100, (x, y) => {
      if (y < 8) return [0, 0, 0];
      const g = Math.round(60 + (x / 100) * 170);
      return [g, g, g];
    });
    const hard = scoreExposure(px, dune);
    const gentle = scoreExposure(px, soft);
    expect(hard.findings.join(" ")).not.toMatch(/Crushed/);
    expect(gentle.findings.join(" ")).toMatch(/Crushed/);
    expect(hard.score).toBeGreaterThan(gentle.score);
  });

  it("calls a flat grey too flat for hard light", () => {
    const c = scoreExposure(solid("#808080"), dune);
    expect(c.findings.join(" ")).toMatch(/Flatter than hard light/);
  });

  it("handles a picture with no opaque pixels", () => {
    expect(() => scoreExposure(image(4, 4, () => [0, 0, 0, 0]), dune)).not.toThrow();
  });
});

describe("framing score", () => {
  const [packshot] = resolveChannel("ecom/packshot");
  const ecom = resolveChannel("ecom");

  it("is 100 for the right shape at full size", () => {
    const n = packshot!.minLongEdge;
    const f = scoreFraming(n, n, [packshot!]);
    expect(f.score).toBe(100);
    expect(f.reason).toContain("fits 1:1");
  });

  it("leaves size to the resolution check: a small picture of the right shape still frames fine", () => {
    const n = packshot!.minLongEdge;
    const f = scoreFraming(n / 2, n / 2, [packshot!]);
    expect(f.score).toBe(100);
    expect(f.findings).toEqual([]);
  });

  it("fails the wrong shape", () => {
    const n = packshot!.minLongEdge;
    const f = scoreFraming(n * 2, n, [packshot!]);
    expect(f.score).toBe(0);
    expect(f.findings.join(" ")).toContain("away from 1:1");
  });

  it("picks the closest deliverable when a channel has several", () => {
    expect(scoreFraming(2400, 3600, ecom).ratio).toBe("2:3");
    expect(scoreFraming(2000, 2500, ecom).ratio).toBe("4:5");
    expect(scoreFraming(3000, 3000, ecom).ratio).toBe("1:1");
    expect(scoreFraming(2000, 2500, ecom).variantId).toBe("ecom/on-model-half");
  });

  it("tolerates a one percent difference", () => {
    const f = scoreFraming(2000, 2515, resolveChannel("ecom/on-model-half"));
    expect(f.findings.join(" ")).not.toContain("away from");
  });
});

describe("resolution score", () => {
  const [packshot] = resolveChannel("ecom/packshot");

  it("is 100 at the minimum size and scales down below it", () => {
    const n = packshot!.minLongEdge;
    expect(scoreResolution(scoreFraming(n, n, [packshot!])).score).toBe(100);
    const small = scoreResolution(scoreFraming(n / 2, n / 2, [packshot!]));
    expect(small.score).toBe(50);
    expect(small.findings.join(" ")).toContain(`needs at least ${n}px`);
  });

  it("does not punish a picture for being larger than needed", () => {
    const n = packshot!.minLongEdge;
    expect(scoreResolution(scoreFraming(n * 2, n * 2, [packshot!])).score).toBe(100);
  });
});

describe("scoring", () => {
  const criteria = (p: number, f: number, e: number): Criterion[] => [
    { id: "palette", label: "Palette match", score: p, reason: "", source: "local" },
    { id: "framing", label: "Framing", score: f, reason: "", source: "local" },
    { id: "exposure", label: "Exposure", score: e, reason: "", source: "local" },
  ];

  it("uses the brand's defaults", () => {
    expect(scoringOf(brandOf("dune-supply"))).toMatchObject({ onBrand: 85, fix: 60 });
  });

  it("averages with equal weights, matching the design's 96/92/100/88 = 94", () => {
    const all: Criterion[] = [...criteria(96, 100, 88), { id: "light", label: "Light", score: 92, reason: "", source: "model" }];
    expect(combine(all, scoringOf(brandOf("dune-supply")))).toBe(94);
  });

  it("lets the remaining criteria share the weight of one that was not scored", () => {
    expect(combine(criteria(90, 60, 60), scoringOf(brandOf("dune-supply")))).toBe(70);
  });

  it("honors the weights and thresholds in brand.yaml", () => {
    const base = brandOf("dune-supply");
    const brand: Brand = {
      ...base,
      scoring: {
        weights: { palette: 3, light: 1, framing: 1, resolution: 1, exposure: 1 },
        thresholds: { onBrand: 95, fix: 50 },
        forbiddenDeltaE: 20,
      },
    };
    const scoring = scoringOf(brand);
    expect(combine(criteria(100, 50, 50), scoring)).toBe(80);
    expect(statusOf(94, scoring)).toBe("fix");
    expect(statusOf(95, scoring)).toBe("on brand");
    expect(statusOf(49, scoring)).toBe("off");
  });

  it("uses 85 and 60 as the default edges", () => {
    const s = scoringOf(brandOf("dune-supply"));
    expect([statusOf(85, s), statusOf(84, s), statusOf(60, s), statusOf(59, s)]).toEqual(["on brand", "fix", "fix", "off"]);
  });

  it("holds an image at fix when a brand rule is broken", () => {
    const brand = brandOf("dune-supply");
    const clean = assess(brand, criteria(95, 95, 95));
    expect(clean.status).toBe("on brand");
    const held = assess(brand, criteria(95, 95, 95), ["Avoids this: studio backdrops"]);
    expect(held.status).toBe("fix");
    expect(held.score).toBe(clean.score);
    expect(held.held).toContain("a brand rule is broken");
  });
});

/** A provider that can see, answering with a canned reply. */
function fakeProvider(reply: string | (() => string), calls: unknown[] = []): Provider {
  return {
    id: "custom",
    label: "Fake",
    generateText: async () => "",
    listModels: async () => [],
    analyzeImage: async (request) => {
      calls.push(request);
      return typeof reply === "function" ? reply() : reply;
    },
  };
}
const IMG = { mediaType: "image/jpeg", base64: "AAAA" };

describe("vision check", () => {
  const brand = brandOf("dune-supply");

  it("turns the brand's rules into numbered statements", () => {
    const rules = visionRules(brand);
    expect(rules.length).toBeGreaterThan(5);
    expect(rules.some((r) => r.kind === "forbidden-color" && r.statement.includes("neon green"))).toBe(true);
    expect(rules.filter((r) => r.kind === "dont").every((r) => r.statement.startsWith("Avoids this: "))).toBe(true);
  });

  it("puts the brand facts and every rule into the prompt", () => {
    const rules = visionRules(brand);
    const prompt = visionPrompt(brand, rules);
    expect(prompt).toContain(`"hardness":"hard"`);
    expect(prompt).toContain(`1. ${rules[0]!.statement}`);
    expect(prompt).toContain("JSON only");
  });

  it("reads the model's scores and matches verdicts by number", async () => {
    const rules = visionRules(brand);
    const calls: unknown[] = [];
    const reply = JSON.stringify({
      light: { score: "91", reason: "Low hard side light at dusk." },
      rules: [
        { i: 1, verdict: "pass", reason: "yes" },
        { i: 2, verdict: "fail", reason: "A studio backdrop is visible." },
        { i: 3, verdict: "maybe", reason: "?" },
      ],
      summary: "Close to the brand.",
    });
    const out = await visionCheck(fakeProvider(`Here you go:\n\`\`\`json\n${reply}\n\`\`\``, calls), brand, IMG);
    expect(out.light).toEqual({ score: 91, reason: "Low hard side light at dusk." });
    expect(out.rules).toHaveLength(rules.length);
    expect(out.rules[0]?.verdict).toBe("pass");
    expect(out.rules[1]).toMatchObject({ verdict: "fail", reason: "A studio backdrop is visible." });
    expect(out.rules[2]?.verdict).toBe("unclear");
    expect(out.rules[3]?.verdict).toBe("unclear");
    expect(out.summary).toBe("Close to the brand.");
    expect(calls).toHaveLength(1);
    expect((calls[0] as { images: unknown[] }).images).toEqual([IMG]);
  });

  it("clamps scores to 0..100", async () => {
    const out = await visionCheck(fakeProvider('{"light":{"score":240,"reason":"x"}}'), brand, IMG);
    expect(out.light.score).toBe(100);
  });

  it("throws when the reply is not JSON or the provider cannot see", async () => {
    await expect(visionCheck(fakeProvider("I like it"), brand, IMG)).rejects.toThrow();
    const blind: Provider = { id: "custom", label: "Blind", generateText: async () => "", listModels: async () => [] };
    await expect(visionCheck(blind, brand, IMG)).rejects.toThrow(/cannot read images/);
  });
});

describe("checkImage", () => {
  const brand = brandOf("dune-supply");
  const variants = resolveChannel("ecom/on-model-half");
  const px = image(200, 250, (_x, y) => {
    const g = Math.round(40 + (y / 250) * 180);
    return [g, Math.round(g * 0.8), Math.round(g * 0.6)];
  });

  it("runs local checks only without a model", async () => {
    const r = await checkImage({ brand, file: "a.png", pixels: px, variants });
    expect(r.criteria.map((c) => c.id)).toEqual(["palette", "framing", "resolution", "exposure"]);
    expect(r.vision).toBeUndefined();
    expect(r.width).toBe(200);
  });

  it("adds the model's light score and rule verdicts", async () => {
    const reply = JSON.stringify({ light: { score: 90, reason: "good" }, rules: [{ i: 1, verdict: "fail", reason: "nope" }] });
    const r = await checkImage({ brand, file: "a.png", pixels: px, variants, model: { provider: fakeProvider(reply), image: IMG } });
    expect(r.criteria.map((c) => c.id)).toEqual(["palette", "light", "framing", "resolution", "exposure"]);
    expect(r.criteria[1]).toMatchObject({ source: "model", score: 90 });
    expect(r.fixes.some((f) => f.includes("nope"))).toBe(true);
  });

  it("keeps the local result and notes the problem when the model fails", async () => {
    const r = await checkImage({
      brand,
      file: "a.png",
      pixels: px,
      variants,
      model: { provider: fakeProvider(() => { throw new Error("custom: HTTP 500"); }), image: IMG },
    });
    expect(r.visionError).toBe("custom: HTTP 500");
    expect(r.criteria).toHaveLength(4);
    expect(renderImageMarkdown("Dune Supply", "ecom", r)).toContain("The model did not answer: custom: HTTP 500");
  });

  it("gives the same local result on every run", () => {
    const a = runLocalChecks(px, brand, variants);
    const b = runLocalChecks(px, brand, variants);
    expect(a).toEqual(b);
  });
});

describe("reports", () => {
  const brand = brandOf("dune-supply");
  const mk = async (file: string, hex: string): Promise<ImageReport> =>
    checkImage({ brand, file, pixels: solid(hex, 80, 100), variants: resolveChannel("ecom/on-model-half") });

  it("writes a readable Markdown report", async () => {
    const r = await mk("render|01.png", "#B5541C");
    const md = renderImageMarkdown("Dune Supply", "ecom/on-model-half", r);
    expect(md).toContain("# render|01.png");
    expect(md).toContain("| Criterion | Score | Why | Checked by |");
    expect(md).toContain("## Dominant colors");
    expect(md).toContain("## To fix");
    expect(md).toContain("Needs a connected model");
  });

  it("writes JSON that parses back", async () => {
    const r = await mk("a.png", "#B5541C");
    const json = JSON.parse(renderImageJson("Dune Supply", "ecom", r)) as ImageReport & { tool: string };
    expect(json.tool).toBe("lookforge");
    expect(json.score).toBe(r.score);
    expect(json.criteria).toHaveLength(4);
  });

  it("counts a batch and lists it in a summary table", async () => {
    const images = [await mk("a.png", "#B5541C"), await mk("b.png", "#3060F0"), await mk("c.png", "#050505")];
    const c = countBatch(images);
    expect(c.total).toBe(3);
    expect(c.onBrand + c.fix + c.off).toBe(3);
    const md = renderSummaryMarkdown({ brand: "Dune Supply", channel: "ecom", images });
    expect(md).toContain("# Check: Dune Supply · ecom");
    expect(md).toContain("3 images");
    expect(md).toContain("local checks only");
    expect(md).toContain("| a.png |");
    const json = JSON.parse(renderSummaryJson({ brand: "Dune Supply", channel: "ecom", model: "custom:x", images })) as {
      counts: { total: number };
      model: string;
    };
    expect(json.counts.total).toBe(3);
    expect(json.model).toBe("custom:x");
  });
});

describe("image files", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "lookforge-check-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const png = (name: string, w: number, h: number, hex: string) =>
    sharp({ create: { width: w, height: h, channels: 3, background: hex } })
      .png()
      .toFile(join(dir, name));

  it("lists images in natural order and skips other files", async () => {
    await png("render-10.png", 8, 8, "#ffffff");
    await png("render-2.png", 8, 8, "#ffffff");
    writeFileSync(join(dir, "notes.txt"), "x");
    mkdirSync(join(dir, "sub"));
    expect(listImages(dir).map((p) => p.split(/[\\/]/).pop())).toEqual(["render-2.png", "render-10.png"]);
    expect(listImages(join(dir, "render-2.png"))).toHaveLength(1);
  });

  it("decodes to RGBA pixels with the right size and color", async () => {
    await png("a.png", 12, 7, "#B5541C");
    const px = await loadPixels(join(dir, "a.png"));
    expect([px.width, px.height]).toEqual([12, 7]);
    expect(px.data.length).toBe(12 * 7 * 4);
    expect(rgbToHex([px.data[0]!, px.data[1]!, px.data[2]!])).toBe("#B5541C");
    expect(px.data[3]).toBe(255);
  });

  it("shrinks big pictures to a JPEG for the model", async () => {
    await png("big.png", 3000, 2000, "#808080");
    const out = await prepareForModel(join(dir, "big.png"), 1000);
    expect(out.mediaType).toBe("image/jpeg");
    const meta = await sharp(Buffer.from(out.base64, "base64")).metadata();
    expect([meta.width, meta.height]).toEqual([1000, 667]);
  });
});

describe("check command", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "lookforge-check-cmd-"));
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

  async function makeRenders(): Promise<string> {
    const folder = join(dir, "renders");
    mkdirSync(folder);
    const make = (name: string, w: number, h: number, hex: string) =>
      sharp({ create: { width: w, height: h, channels: 3, background: hex } }).png().toFile(join(folder, name));
    await make("render-01.png", 2000, 2500, "#B5541C");
    await make("render-02.png", 2000, 2500, "#3060F0");
    await make("render-03.png", 600, 600, "#1C1B19");
    writeFileSync(join(folder, "readme.txt"), "not an image");
    return folder;
  }

  it("checks a folder and writes a summary and a report per image", async () => {
    const folder = await makeRenders();
    const out = join(dir, "out");
    const { io, out: lines } = capture();
    const code = await runCheck(examplePath("dune-supply"), folder, { channel: "ecom", out }, {}, io);
    expect(code).toBe(0);
    expect(lines[0]).toMatch(/^Dune Supply · ecom: 3 images, \d+ on brand, \d+ fix, \d+ off \(average \d+\)\.$/);
    const report = join(out, "check-dune-supply-ecom");
    for (const f of ["summary.md", "summary.json", "render-01.md", "render-01.json", "render-03.md", "render-03.json"]) {
      expect(existsSync(join(report, f)), f).toBe(true);
    }
    const summary = JSON.parse(readFileSync(join(report, "summary.json"), "utf8")) as { counts: { total: number } };
    expect(summary.counts.total).toBe(3);
    expect(lines.join("\n")).toContain("Local checks only");
    // The small, off-palette renders do worse than the good one.
    const score = (n: string) => (JSON.parse(readFileSync(join(report, `${n}.json`), "utf8")) as { score: number }).score;
    expect(score("render-01")).toBeGreaterThan(score("render-02"));
    expect(score("render-01")).toBeGreaterThan(score("render-03"));
  });

  it("checks a single image file", async () => {
    const folder = await makeRenders();
    const { io, out: lines } = capture();
    expect(await runCheck(examplePath("dune-supply"), join(folder, "render-01.png"), { channel: "ecom/on-model-half", out: join(dir, "o") }, {}, io)).toBe(0);
    expect(lines[0]).toContain("1 image,");
  });

  it("sends the image to the connected model and keeps the key out of every report", async () => {
    const folder = await makeRenders();
    const bodies: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      bodies.push(init.body);
      const content = JSON.stringify({
        light: { score: 93, reason: "Low side light." },
        rules: [{ i: 1, verdict: "pass", reason: "ok" }],
        summary: "On the money.",
      });
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const env = { CUSTOM_BASE_URL: "http://localhost:1234/v1", CUSTOM_API_KEY: KEY };
    const out = join(dir, "out");
    const { io, out: lines, err } = capture();
    expect(await runCheck(examplePath("dune-supply"), folder, { channel: "ecom/on-model-half", model: "custom:vision-test", out }, env, io)).toBe(0);

    expect(bodies).toHaveLength(3);
    expect(bodies[0]).toContain("data:image/jpeg;base64,");
    expect(bodies[0]).toContain("vision-test");
    const report = join(out, "check-dune-supply-ecom-on-model-half");
    const md = readFileSync(join(report, "render-01.md"), "utf8");
    expect(md).toContain("| Light | 93 | Low side light. | model |");
    expect(md).toContain("## Model notes");
    const everything = [...lines, ...err, md, readFileSync(join(report, "summary.md"), "utf8"), readFileSync(join(report, "render-01.json"), "utf8")].join("\n");
    expect(everything).not.toContain(KEY);
    expect(lines.join("\n")).not.toContain("Local checks only");
  });

  it("carries on with local results when the model fails, and says so", async () => {
    const folder = await makeRenders();
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    const env = { CUSTOM_BASE_URL: "http://localhost:1234/v1", CUSTOM_API_KEY: KEY };
    const { io, out: lines, err } = capture();
    expect(await runCheck(examplePath("dune-supply"), folder, { channel: "ecom", model: "custom:vision-test", out: join(dir, "o") }, env, io)).toBe(0);
    expect(lines[0]).toContain("3 images");
    expect(err.filter((l) => l.includes("the model did not answer"))).toHaveLength(3);
    expect([...lines, ...err].join("\n")).not.toContain(KEY);
  });

  it("skips files that are not really images", async () => {
    const folder = await makeRenders();
    writeFileSync(join(folder, "broken.png"), "not a png at all");
    const { io, out: lines, err } = capture();
    expect(await runCheck(examplePath("dune-supply"), folder, { channel: "ecom", out: join(dir, "o") }, {}, io)).toBe(0);
    expect(lines[0]).toContain("3 images");
    expect(err.join("\n")).toContain("skipped broken.png");
  });

  it("reports bad input", async () => {
    const folder = await makeRenders();
    const empty = join(dir, "empty");
    mkdirSync(empty);
    const cases: [string, string, { channel: string; model?: string }, RegExp][] = [
      [join(dir, "nope.yaml"), folder, { channel: "ecom" }, /Cannot read/],
      [examplePath("dune-supply"), join(dir, "missing"), { channel: "ecom" }, /Cannot read/],
      [examplePath("dune-supply"), empty, { channel: "ecom" }, /No images found/],
      [examplePath("dune-supply"), folder, { channel: "tiktok" }, /Unknown channel/],
      [examplePath("dune-supply"), folder, { channel: "ecom", model: "gemini:x" }, /No key for gemini/],
      [examplePath("dune-supply"), folder, { channel: "ecom", model: "nobody:x" }, /./],
    ];
    for (const [brand, target, options, pattern] of cases) {
      const { io, err } = capture();
      expect(await runCheck(brand, target, { ...options, out: join(dir, "o") }, {}, io), `${options.channel} ${options.model ?? ""}`).toBe(1);
      expect(err.join(" ")).toMatch(pattern);
    }
    const bad = join(dir, "bad.yaml");
    writeFileSync(bad, "name: x\n");
    const { io, err } = capture();
    expect(await runCheck(bad, folder, { channel: "ecom", out: join(dir, "o") }, {}, io)).toBe(1);
    expect(err[0]).toMatch(/not valid.*lookforge validate/);
  });
});

describe("forbidden colors on the whole picture", () => {
  const brand = brandOf("dune-supply"); // forbids neon green, magenta, electric blue (#0A5CFF)
  const variants = resolveChannel("ecom/on-model-half");
  const W = 200;
  const H = 250;
  const rust = hexToRgb("#B5541C");

  /** A brand-colored picture with `share` of it covered by `hex`. */
  const withPatch = (hex: string, share: number): Pixels => {
    const [r, g, b] = hexToRgb(hex);
    return image(W, H, (_x, y) => (y < H * share ? [r, g, b] : rust));
  };

  it("measures ΔE2000 coverage, and a lighter blue still counts as electric blue", () => {
    const hits = scorePalette(dominantColors(solid("#3B7BFF"), 5), brand, solid("#3B7BFF")).forbiddenHits;
    expect(hits.map((h) => h.name)).toEqual(["electric blue"]);
    expect(hits[0]!.share).toBeGreaterThan(0.95);
    expect(deltaE(hexToLab("#3B7BFF"), hexToLab("#0A5CFF"))).toBeGreaterThan(10);
    expect(deltaE(hexToLab("#3B7BFF"), hexToLab("#0A5CFF"))).toBeLessThan(20);
  });

  it("marks an image dominated by #3B7BFF as electric blue and holds it at fix", async () => {
    const r = await checkImage({ brand, file: "blue.png", pixels: image(W, H, () => [0x3b, 0x7b, 0xff]), variants });
    expect(r.palette.forbiddenHits.map((h) => h.name)).toEqual(["electric blue"]);
    expect(r.fixes[0]).toContain("electric blue");
    expect(r.status).toBe("fix");
    expect(r.score).toBeLessThanOrEqual(60);
  });

  it("holds a picture with 25% magenta at fix, with a score of at most 60", async () => {
    const r = await checkImage({ brand, file: "magenta.png", pixels: withPatch("#FF00FF", 0.25), variants });
    expect(r.palette.forbiddenHits.map((h) => h.name)).toEqual(["magenta"]);
    expect(r.palette.forbiddenHits[0]!.share).toBeCloseTo(0.25, 1);
    expect(r.status).toBe("fix");
    expect(r.score).toBeLessThanOrEqual(60);
    expect(r.held).toContain("magenta");
  });

  it("keeps the cap for a good score: without the patch the same picture is on brand", async () => {
    const clean = await checkImage({ brand, file: "ok.png", pixels: image(W, H, () => rust), variants });
    expect(clean.palette.forbiddenHits).toEqual([]);
    expect(clean.score).toBeGreaterThan(60);
  });

  it("ignores a forbidden color at or under 2% and flags it just above", async () => {
    const small = await checkImage({ brand, file: "a.png", pixels: withPatch("#FF00FF", 0.015), variants });
    expect(small.palette.forbiddenHits).toEqual([]);
    const larger = await checkImage({ brand, file: "b.png", pixels: withPatch("#FF00FF", 0.04), variants });
    expect(larger.palette.forbiddenHits.map((h) => h.name)).toEqual(["magenta"]);
    expect(larger.status).toBe("fix");
  });

  it("reads the tolerance from brand.yaml (scoring.forbiddenDeltaE)", () => {
    const px = solid("#3B7BFF");
    const strict: Brand = { ...brand, scoring: { ...scoringShape(), forbiddenDeltaE: 10 } };
    const loose: Brand = { ...brand, scoring: { ...scoringShape(), forbiddenDeltaE: 20 } };
    expect(scorePalette(dominantColors(px, 5), strict, px).forbiddenHits).toEqual([]);
    expect(scorePalette(dominantColors(px, 5), loose, px).forbiddenHits).toHaveLength(1);
  });

  it("does not read a brand color as forbidden", () => {
    const px = image(W, H, () => hexToRgb("#E0632A"));
    expect(scorePalette(dominantColors(px, 5), brand, px).forbiddenHits).toEqual([]);
  });

  it("orders the fixes: forbidden color, ratio, palette, exposure, resolution", async () => {
    // Magenta patch, wrong shape, tiny, flat: every kind of problem at once.
    const [mr, mg, mb] = hexToRgb("#FF00FF");
    const px = image(160, 100, (_x, y) => (y < 30 ? [mr, mg, mb] : [128, 128, 128]));
    const r = await checkImage({ brand, file: "all.png", pixels: px, variants });
    const at = (needle: RegExp) => r.fixes.findIndex((f) => needle.test(f));
    const order = [/Forbidden color/, /Shape is/, /Colors drift/, /(Flatter|Harsher|Too dark|Too bright|Crushed|Blown)/, /Long edge is/].map(at);
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("lists resolution as its own criterion", async () => {
    const r = await checkImage({ brand, file: "r.png", pixels: image(200, 250, () => rust), variants });
    const row = r.criteria.find((c) => c.id === "resolution");
    expect(row?.label).toBe("Resolution");
    expect(row?.score).toBeLessThan(100);
    expect(r.criteria.find((c) => c.id === "framing")?.score).toBe(100);
  });
});

function scoringShape(): NonNullable<Brand["scoring"]> {
  return {
    weights: { palette: 1, light: 1, framing: 1, resolution: 1, exposure: 1 },
    thresholds: { onBrand: 85, fix: 60 },
    forbiddenDeltaE: 20,
  };
}
