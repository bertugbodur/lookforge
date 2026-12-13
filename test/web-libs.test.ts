import { describe, expect, it } from "vitest";
import { parseBrief } from "../web/src/lib/brief.js";
import { cardColors, contrast, contrastLabel, luminance } from "../web/src/lib/colors.js";
import { dateDots, initials, slugify, stem, titleCase } from "../web/src/lib/format.js";
import { forBrand, scoreSummary, upsertBatch, type BatchRecord } from "../web/src/lib/history.js";

const rec = (over: Partial<BatchRecord>): BatchRecord => ({
  id: "b1",
  brand: "Sample",
  channel: "lookbook",
  at: 1,
  total: 2,
  average: 70,
  onBrand: 1,
  fix: 1,
  off: 0,
  ...over,
});

describe("parseBrief", () => {
  it("reads product, frames, channel and setting from one line", () => {
    const b = parseBrief("Lookbook for the oversized hoodie, 6 frames, desert at dusk");
    expect(b.channel).toBe("lookbook");
    expect(b.product).toBe("oversized hoodie");
    expect(b.frames).toBe(6);
    expect(b.request).toBe("desert at dusk");
  });

  it("returns nothing for empty text", () => {
    expect(parseBrief("   ")).toEqual({});
  });

  it("treats a bare phrase as the product", () => {
    expect(parseBrief("wool coat").product).toBe("wool coat");
  });
});

describe("colors", () => {
  it("computes WCAG luminance and contrast", () => {
    expect(luminance("#FFFFFF")).toBeCloseTo(1, 5);
    expect(luminance("#000000")).toBeCloseTo(0, 5);
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 3);
  });

  it("labels contrast ratios", () => {
    expect(contrastLabel(8)).toBe("AAA");
    expect(contrastLabel(5)).toBe("AA");
    expect(contrastLabel(3.2)).toBe("AA large");
    expect(contrastLabel(2)).toBe("Low");
  });

  it("picks readable text for a card color", () => {
    expect(cardColors("#101010").lightText).toBe(true);
    expect(cardColors("#F0E6D2").lightText).toBe(false);
    expect(cardColors("#B5541C").background).toContain("gradient");
  });
});

describe("format", () => {
  it("handles names", () => {
    expect(stem("C:\\shots\\look-01.final.png")).toBe("look-01.final");
    expect(slugify("Maison Örnek, SS26")).toBe("maison-ornek-ss26");
    expect(initials("Dune Supply")).toBe("DS");
    expect(initials("atelier")).toBe("AT");
    expect(titleCase("ecom/on-model-half")).toBe("Ecom on model half");
    expect(dateDots(new Date(2026, 11, 3))).toBe("03.12.2026");
  });
});

describe("history", () => {
  it("adds a batch and replaces one with the same id", () => {
    const one = upsertBatch([], rec({}));
    const two = upsertBatch(one, rec({ id: "b2", at: 2 }));
    expect(two).toHaveLength(2);
    const replaced = upsertBatch(two, rec({ average: 90 }));
    expect(replaced).toHaveLength(2);
    expect(replaced[0]?.average).toBe(90);
  });

  it("keeps only the newest 60 records", () => {
    let list: BatchRecord[] = [];
    for (let i = 0; i < 70; i++) list = upsertBatch(list, rec({ id: `b${i}`, at: i }));
    expect(list).toHaveLength(60);
    expect(list[0]?.id).toBe("b10");
  });

  it("filters by brand in time order and summarises the latest score", () => {
    const list = [rec({ id: "x", at: 5, average: 80 }), rec({ id: "y", brand: "Other" }), rec({ id: "z", at: 2, average: 60 })];
    const mine = forBrand(list, "Sample");
    expect(mine.map((r) => r.id)).toEqual(["z", "x"]);
    expect(scoreSummary(mine)).toEqual({ score: 80, delta: 20, renders: 2 });
    expect(scoreSummary([])).toBeUndefined();
  });
});
