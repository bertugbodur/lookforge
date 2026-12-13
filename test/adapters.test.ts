import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ADAPTERS,
  FLUX,
  GEMINI_IMAGE,
  IMAGE_MODEL_IDS,
  parseImageModels,
} from "../src/adapters/index.js";
import { imageSizeFor } from "../src/adapters/gemini.js";
import { sizeFor } from "../src/adapters/gpt-image.js";
import { planShots } from "../src/generate/shots.js";
import type { ImageModelId, Shot } from "../src/generate/types.js";
import { ALL_VARIANTS, ratioValue, resolveChannel } from "../src/presets/channels.js";
import { parseBrandYaml, type Brand } from "../src/schema/index.js";

const EXAMPLES = ["dune-supply", "maison-ornek", "atelier-kadran"] as const;

const brandOf = (name: string): Brand => {
  const text = readFileSync(new URL(`../examples/${name}/brand.yaml`, import.meta.url), "utf8");
  const result = parseBrandYaml(text);
  if (!result.ok) throw new Error("example brand is invalid");
  return result.brand;
};

const variantOf = (id: string) => {
  const [v] = resolveChannel(id);
  if (!v) throw new Error(`no variant ${id}`);
  return v;
};

const shotOf = (brand: Brand, variantId: string, index = 1): Shot => {
  const plan = planShots(brand, variantOf(variantId), { product: "wool coat" });
  const shot = plan.shots[index - 1];
  if (!shot) throw new Error("no shot");
  return shot;
};

const write = (model: ImageModelId, example: string, variantId: string, index = 1) => {
  const brand = brandOf(example);
  return ADAPTERS[model].write({
    brand,
    variant: variantOf(variantId),
    shot: shotOf(brand, variantId, index),
  });
};

describe("channel presets", () => {
  it("resolves a channel to all its variants", () => {
    expect(resolveChannel("ecom").map((v) => v.id)).toEqual([
      "ecom/packshot",
      "ecom/on-model-full",
      "ecom/on-model-half",
    ]);
    expect(resolveChannel("instagram").map((v) => v.ratio)).toEqual(["4:5", "9:16"]);
  });

  it("resolves a single variant and is case-insensitive", () => {
    expect(resolveChannel("Instagram/Story").map((v) => v.id)).toEqual(["instagram/story"]);
  });

  it("rejects unknown channels and lists the valid ones", () => {
    expect(() => resolveChannel("tiktok")).toThrow(/Unknown channel "tiktok".*lookbook/);
  });

  it("matches the ratios in the handoff", () => {
    expect(variantOf("lookbook").ratio).toBe("4:5");
    expect(variantOf("instagram/post").ratio).toBe("4:5");
    expect(variantOf("instagram/story").ratio).toBe("9:16");
  });

  it("every variant has frames and a sane ratio", () => {
    for (const v of ALL_VARIANTS) {
      expect(v.shots.length).toBeGreaterThanOrEqual(3);
      expect(ratioValue(v.ratio)).toBeGreaterThan(0);
    }
  });
});

describe("midjourney adapter", () => {
  it("puts parameters at the end, with --no last", () => {
    const out = write("midjourney", "dune-supply", "lookbook");
    expect(out.prompt).toMatch(/ --ar 4:5 --v 9 --raw --no .+$/);
    expect(out.params).toMatchObject({ ar: "4:5", v: "9" });
  });

  it("builds the negative from forbidden colors then dont rules", () => {
    const out = write("midjourney", "dune-supply", "lookbook");
    expect(out.negative).toBe(
      "neon green, magenta, electric blue, neon colors, clean studio sweep, smiling to camera, retouched-smooth skin",
    );
    expect(out.prompt.endsWith(`--no ${out.negative}`)).toBe(true);
  });

  it("uses color names, not hex codes", () => {
    const out = write("midjourney", "dune-supply", "lookbook");
    expect(out.prompt).toContain("color palette of rust, charcoal, sand, bone, ember");
    expect(out.prompt).not.toMatch(/#[0-9A-F]{6}/);
  });

  it("uses whole-number ratios", () => {
    expect(write("midjourney", "dune-supply", "banner").prompt).toContain("--ar 21:9");
    expect(write("midjourney", "dune-supply", "instagram/story").prompt).toContain("--ar 9:16");
  });

  it("omits --no when the brand has no avoid rules", () => {
    const full = brandOf("dune-supply");
    const brand: Brand = { ...full, dont: [], palette: { ...full.palette, forbidden: [] } };
    const out = ADAPTERS.midjourney.write({
      brand,
      variant: variantOf("lookbook"),
      shot: shotOf(brand, "lookbook"),
    });
    expect(out.prompt).not.toContain("--no");
    expect(out.negative).toBeUndefined();
  });
});

describe("flux adapter", () => {
  it("writes sentences with hex colors bound to color names", () => {
    const out = write("flux", "dune-supply", "lookbook");
    expect(out.prompt).toMatch(/^Editorial fashion photograph, wide shot: /);
    expect(out.prompt).toContain("Rust #B5541C (about 40%)");
    expect(out.prompt).not.toContain("--ar");
  });

  it("has no negative field and says the avoid list is inline", () => {
    const out = write("flux", "dune-supply", "lookbook");
    expect(out.negative).toBeUndefined();
    expect(out.prompt).toContain("Keep these out of the image: neon green");
    expect(out.notes.join(" ")).toMatch(/no negative prompt/);
  });

  it("only uses aspect ratios Flux accepts", () => {
    for (const v of ALL_VARIANTS) {
      const out = write("flux", "dune-supply", v.id);
      expect(FLUX.aspectRatios).toContain(out.params["aspect_ratio"]);
    }
  });
});

describe("gemini adapter", () => {
  it("returns a generation prompt and an edit instruction", () => {
    const out = write("gemini", "dune-supply", "lookbook");
    expect(out.prompt).toMatch(/^Editorial fashion photograph/);
    expect(out.edit).toMatch(/^Using the provided image, change only the lighting/);
    expect(out.edit).toContain("Keep the subject, pose, composition and framing exactly the same.");
    expect(out.edit).toContain("Rust #B5541C");
  });

  it("only asks for aspect ratios every Gemini image model supports", () => {
    for (const v of ALL_VARIANTS) {
      expect(GEMINI_IMAGE.aspectRatios).toContain(write("gemini", "dune-supply", v.id).params["aspectRatio"]);
    }
  });

  it("maps the long edge to 1K, 2K or 4K with an upper-case K", () => {
    expect(imageSizeFor(1024)).toBe("1K");
    expect(imageSizeFor(1350)).toBe("2K");
    expect(imageSizeFor(2000)).toBe("2K");
    expect(imageSizeFor(2400)).toBe("4K");
    for (const v of ALL_VARIANTS) {
      expect(GEMINI_IMAGE.imageSizes).toContain(write("gemini", "dune-supply", v.id).params["imageSize"]);
    }
  });
});

describe("gpt-image adapter", () => {
  it("gives sizes that follow the documented limits and the channel ratio", () => {
    for (const v of ALL_VARIANTS) {
      const size = String(write("gpt-image", "dune-supply", v.id).params["size"]);
      const [w, h] = size.split("x").map(Number) as [number, number];
      expect(w % 16).toBe(0);
      expect(h % 16).toBe(0);
      expect(Math.max(w, h)).toBeLessThanOrEqual(3840);
      expect(w * h).toBeGreaterThanOrEqual(655_360);
      expect(w * h).toBeLessThanOrEqual(8_294_400);
      expect(Math.max(w, h) / Math.min(w, h)).toBeLessThanOrEqual(3);
      expect(Math.abs(w / h - ratioValue(v.ratio)) / ratioValue(v.ratio)).toBeLessThan(0.03);
    }
  });

  it("orients the size like the ratio", () => {
    expect(sizeFor("4:5", 2000)).toBe("1600x2000");
    const [w, h] = sizeFor("16:9", 2400).split("x").map(Number) as [number, number];
    expect(w).toBeGreaterThan(h);
  });

  it("has no negative field", () => {
    const out = write("gpt-image", "dune-supply", "lookbook");
    expect(out.negative).toBeUndefined();
    expect(out.prompt).toContain("Keep these out of the image:");
  });
});

describe("brand-aware behavior", () => {
  it("packshots use a plain backdrop and drop rules that forbid it", () => {
    const out = write("midjourney", "dune-supply", "ecom/packshot");
    expect(out.prompt).toContain("a plain seamless backdrop in bone");
    expect(out.negative).not.toContain("clean studio sweep");
    expect(out.notes.join(" ")).toMatch(/Left out "clean studio sweep"/);
    expect(out.prompt).not.toContain("a model wearing");
  });

  it("keeps the person out for brands without casting and poses", () => {
    const brand = brandOf("atelier-kadran");
    const plan = planShots(brand, variantOf("lookbook"), { product: "chronograph watch" });
    expect(plan.warnings.join(" ")).toMatch(/no casting or poses/);
    expect(plan.shots[0]?.scene).toBe("the chronograph watch, set in the scene as the clear subject");
    const out = write("flux", "atelier-kadran", "lookbook");
    expect(out.prompt).toMatch(/^Editorial product photograph/);
    expect(out.prompt).not.toContain("The model:");
  });

  it("rotates the brand's locations across frames", () => {
    const first = write("flux", "dune-supply", "lookbook", 1).prompt;
    const second = write("flux", "dune-supply", "lookbook", 2).prompt;
    expect(first).toContain("Setting: desert dunes at dusk");
    expect(second).toContain("Setting: salt flats at blue hour");
  });

  it("copy space shows up for banners and stories", () => {
    expect(write("flux", "dune-supply", "banner").prompt).toContain("Keep space for text:");
    expect(write("flux", "dune-supply", "instagram/story").prompt).toContain("Keep space for text:");
    expect(write("flux", "dune-supply", "lookbook").prompt).not.toContain("Keep space for text:");
  });

  it("every adapter, example and variant produces a clean prompt", () => {
    for (const example of EXAMPLES) {
      for (const v of ALL_VARIANTS) {
        for (const id of IMAGE_MODEL_IDS) {
          const out = write(id, example, v.id);
          expect(out.prompt.length).toBeGreaterThan(80);
          expect(out.prompt).not.toMatch(/undefined|\[object|NaN/);
          expect(out.model).toBe(id);
        }
      }
    }
  });
});

describe("parseImageModels", () => {
  it("defaults to all four", () => {
    expect(parseImageModels(undefined).map((a) => a.id)).toEqual(IMAGE_MODEL_IDS);
    expect(IMAGE_MODEL_IDS).toEqual(["midjourney", "flux", "gemini", "gpt-image"]);
  });

  it("parses lists, ignores case and duplicates", () => {
    expect(parseImageModels("Flux, midjourney,flux").map((a) => a.id)).toEqual(["flux", "midjourney"]);
  });

  it("rejects unknown names", () => {
    expect(() => parseImageModels("dalle")).toThrow(/Unknown image model "dalle"/);
  });
});
