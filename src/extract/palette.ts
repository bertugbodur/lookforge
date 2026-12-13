import { deltaE, dominantColors, hexToLab, hexToRgb, rgbToHex, type Pixels } from "../check/color.js";
import type { PaletteColor } from "../schema/index.js";

/**
 * Brand palette from reference images. Always local: no model sees the pixels
 * to pick colors. Pure, so the web app can reuse it.
 */

/** Plain color names, used to give each extracted color a readable name. */
const NAMES: [string, string][] = [
  ["Black", "#111111"], ["Charcoal", "#36393D"], ["Graphite", "#55595C"], ["Slate", "#708090"],
  ["Grey", "#8A8D8F"], ["Silver", "#C0C2C4"], ["White", "#F5F5F2"], ["Ivory", "#F4EFE0"],
  ["Cream", "#F2E8D0"], ["Bone", "#E3DAC9"], ["Sand", "#D8B48A"], ["Camel", "#C19A6B"],
  ["Tan", "#B08A5E"], ["Khaki", "#A89A6C"], ["Olive", "#6B6B3A"], ["Forest", "#2F4F3A"],
  ["Sage", "#9CAF88"], ["Mint", "#B7D3C0"], ["Teal", "#2E6F73"], ["Navy", "#1F2A44"],
  ["Denim", "#3E5C8A"], ["Sky", "#9DBFE0"], ["Ice", "#D5E4EC"], ["Lavender", "#B7A9D1"],
  ["Plum", "#5B2A4E"], ["Burgundy", "#6D1F2F"], ["Wine", "#7A2E3A"], ["Rust", "#B5541C"],
  ["Terracotta", "#C0643F"], ["Orange", "#E0632A"], ["Amber", "#D9962B"], ["Mustard", "#C9A227"],
  ["Gold", "#BFA14B"], ["Butter", "#F0DFA0"], ["Blush", "#E9C4BE"], ["Rose", "#C97B84"],
  ["Red", "#B3202A"], ["Brown", "#5A3A29"], ["Chocolate", "#3B2A20"], ["Espresso", "#2B1D17"],
];
const NAME_LABS = NAMES.map(([name, hex]) => ({ name, lab: hexToLab(hex) }));

export function colorName(hex: string): string {
  const lab = hexToLab(hex);
  let best = NAME_LABS[0]!;
  let bestDelta = Number.POSITIVE_INFINITY;
  for (const n of NAME_LABS) {
    const d = deltaE(lab, n.lab);
    if (d < bestDelta) {
      best = n;
      bestDelta = d;
    }
  }
  return best.name;
}

interface Pooled {
  weight: number;
  r: number;
  g: number;
  b: number;
  lab: [number, number, number];
}

/**
 * The colors that keep coming back across the references, biggest first.
 * `usage` is each color's average share of a picture, in whole percent, so the
 * list can never add up to more than 100.
 */
export function extractPalette(images: Pixels[], max = 5): PaletteColor[] {
  if (images.length === 0) return [];
  const pool: Pooled[] = [];
  for (const image of images) {
    for (const d of dominantColors(image, 6)) {
      const weight = d.share / images.length;
      const [r, g, b] = hexToRgb(d.hex);
      const lab = hexToLab(d.hex);
      const home = pool.find((p) => deltaE(p.lab, lab) < 10);
      if (home) {
        home.r += r * weight;
        home.g += g * weight;
        home.b += b * weight;
        home.weight += weight;
        home.lab = hexToLab(rgbToHex([home.r / home.weight, home.g / home.weight, home.b / home.weight]));
      } else pool.push({ weight, r: r * weight, g: g * weight, b: b * weight, lab });
    }
  }

  const top = pool.sort((a, b) => b.weight - a.weight).slice(0, max);
  const used = new Map<string, number>();
  return top.map((p, i) => {
    const hex = rgbToHex([p.r / p.weight, p.g / p.weight, p.b / p.weight]);
    const base = colorName(hex);
    const seen = (used.get(base) ?? 0) + 1;
    used.set(base, seen);
    return {
      name: seen === 1 ? base : `${base} ${seen}`,
      hex,
      role: i === 0 ? "primary" : i <= 2 ? "secondary" : "accent",
      usage: Math.floor(p.weight * 100),
    };
  });
}
