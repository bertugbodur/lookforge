import { hexToRgb, rgbToHex } from "@core/check/color.js";

/** Small color helpers for the cards. Pure, so they can be tested without a browser. */

const lin = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio between two colors, 1 to 21. */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

export type ContrastLabel = "AAA" | "AA" | "AA large" | "Low";

export function contrastLabel(ratio: number): ContrastLabel {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return "AA";
  if (ratio >= 3) return "AA large";
  return "Low";
}

type Hsl = [number, number, number];

function toHsl(hex: string): Hsl {
  const [r8, g8, b8] = hexToRgb(hex);
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

function fromHsl([h, s, l]: Hsl): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return rgbToHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

export interface CardColors {
  /** CSS background for a card built from one brand color. */
  background: string;
  /** Text color that reads on it. */
  text: string;
  /** True when the text is white. */
  lightText: boolean;
  /** Round button on the card: black on most colors, white on very dark ones. */
  button: { background: string; color: string };
  /** WCAG contrast of the text on the base color. */
  ratio: number;
}

/** A card gradient (darker, base, lighter) made from one brand color. */
export function cardColors(hex: string): CardColors {
  const [h, s, l] = toHsl(hex);
  const dark = fromHsl([h, s, l * (l < 0.2 ? 0.5 : 0.68)]);
  const light = fromHsl([h, s * 0.95, l + (1 - l) * (l < 0.2 ? 0.27 : 0.3)]);
  const lightText = contrast(hex, "#FFFFFF") >= 3;
  const text = lightText ? "#FFFFFF" : fromHsl([h, Math.min(s, 0.5), 0.1]);
  const veryDark = luminance(hex) < 0.05;
  return {
    background: `linear-gradient(140deg, ${dark} 0%, ${hex} 55%, ${light} 100%)`,
    text,
    lightText,
    button: veryDark ? { background: "#FFFFFF", color: "#0B0B0B" } : { background: "#0B0B0B", color: "#FFFFFF" },
    ratio: contrast(hex, text),
  };
}

/** Translucent version of a hex color, for borders on a colored card. */
export function alpha(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
