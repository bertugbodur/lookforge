import type { ChannelVariant } from "../presets/channels.js";
import { ratioValue } from "../presets/channels.js";
import type { Brand } from "../schema/index.js";
import {
  colorCoverage,
  deltaE,
  hexToLab,
  samplePixels,
  type DominantColor,
  type Lab,
  type Pixels,
} from "./color.js";

/**
 * The checks that need no AI. Pure functions of pixels and brand data, so the
 * web app can run them unchanged. The numbers below are lookforge's own heuristics:
 * they are tuned for "obviously fine" versus "obviously off", not for fine judgement.
 */

export type CriterionId = "palette" | "light" | "framing" | "resolution" | "exposure";

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const pct = (x: number) => `${Math.round(x * 100)}%`;
const one = (x: number) => (Math.round(x * 10) / 10).toString();

/* ---------------------------------------------------------------- palette */

export interface PaletteMatch {
  hex: string;
  share: number;
  nearestName: string;
  nearestHex: string;
  deltaE: number;
}

export interface ForbiddenHit {
  name: string;
  hex: string;
  /** The dominant color that looks like the forbidden one. */
  found: string;
  share: number;
  deltaE: number;
}

export interface PaletteCheck {
  score: number;
  reason: string;
  dominant: PaletteMatch[];
  /** Share-weighted average distance to the nearest brand color. */
  meanDeltaE: number;
  forbiddenHits: ForbiddenHit[];
  /** Forbidden colors given by name only, which only a model can look for. */
  unchecked: string[];
}

/** Default for `scoring.forbiddenDeltaE`: a pixel this close (CIEDE2000) to a forbidden color counts as it. */
export const DEFAULT_FORBIDDEN_DELTA = 20;
/** A forbidden color covering more than this share of the picture holds the image at "fix". */
export const FORBIDDEN_MIN_SHARE = 0.02;
/** The overall score of such an image is capped here. */
export const FORBIDDEN_SCORE_CAP = 60;
const FORBIDDEN_PENALTY = 15;

/** How close counts as forbidden, from `scoring.forbiddenDeltaE` in brand.yaml. */
export const forbiddenDeltaOf = (brand: Brand): number => brand.scoring?.forbiddenDeltaE ?? DEFAULT_FORBIDDEN_DELTA;

/**
 * Score is 100 minus the average distance: one point per delta E, minus 15 per forbidden color.
 * With `pixels` the forbidden colors are measured on the whole picture; without them
 * (unit tests, callers that only have the dominant colors) on the dominant colors alone.
 */
export function scorePalette(dominant: DominantColor[], brand: Brand, pixels?: Pixels): PaletteCheck {
  const colors = brand.palette.colors.map((c) => ({ name: c.name, hex: c.hex, lab: hexToLab(c.hex) }));
  const matches: PaletteMatch[] = dominant.map((d) => {
    const lab = hexToLab(d.hex);
    let best = colors[0]!;
    let bestDelta = Number.POSITIVE_INFINITY;
    for (const c of colors) {
      const delta = deltaE(lab, c.lab);
      if (delta < bestDelta) {
        best = c;
        bestDelta = delta;
      }
    }
    return { hex: d.hex, share: d.share, nearestName: best.name, nearestHex: best.hex, deltaE: bestDelta };
  });

  const weight = matches.reduce((sum, m) => sum + m.share, 0);
  const meanDeltaE = weight === 0 ? 0 : matches.reduce((sum, m) => sum + m.deltaE * m.share, 0) / weight;

  const threshold = forbiddenDeltaOf(brand);
  const keep: Lab[] = colors.map((c) => c.lab);
  const forbiddenHits: ForbiddenHit[] = [];
  const unchecked: string[] = [];
  const withHex = brand.palette.forbidden.flatMap((f) => (f.hex ? [{ name: f.name, hex: f.hex, lab: hexToLab(f.hex) }] : []));
  for (const f of brand.palette.forbidden) if (!f.hex) unchecked.push(f.name);

  const covered = pixels
    ? colorCoverage(pixels, withHex.map((f) => f.lab), threshold, keep)
    : withHex.map((f) => {
        // Only the dominant colors are known: count the ones that sit close to the forbidden color.
        let share = 0;
        let found: { hex: string; share: number } | undefined;
        for (const m of matches) {
          const delta = deltaE(hexToLab(m.hex), f.lab);
          if (delta < threshold && delta < m.deltaE) {
            share += m.share;
            if (!found || m.share > found.share) found = { hex: m.hex, share: m.share };
          }
        }
        return { share, ...(found ? { mean: found.hex } : {}) };
      });
  withHex.forEach((f, i) => {
    const c = covered[i];
    if (!c || c.share <= FORBIDDEN_MIN_SHARE) return;
    const found = c.mean ?? f.hex;
    forbiddenHits.push({ name: f.name, hex: f.hex, found, share: c.share, deltaE: deltaE(hexToLab(found), f.lab) });
  });
  forbiddenHits.sort((a, b) => b.share - a.share);

  const score = Math.round(clamp(100 - meanDeltaE - FORBIDDEN_PENALTY * forbiddenHits.length));
  const parts = [`Dominant colors sit ΔE ${one(meanDeltaE)} from the palette on average.`];
  for (const h of forbiddenHits) {
    parts.push(`Forbidden color "${h.name}" (${h.hex}) covers ${pct(h.share)} of the picture (seen as ${h.found}).`);
  }
  return { score, reason: parts.join(" "), dominant: matches, meanDeltaE, forbiddenHits, unchecked };
}

/* ---------------------------------------------------------------- exposure */

export interface ExposureCheck {
  score: number;
  reason: string;
  /** Average brightness, 0 (black) to 1 (white). */
  meanLuma: number;
  /** Brightness spread between the 5th and 95th percentile, 0 to 1. */
  spread: number;
  /** Share of near-black pixels. */
  crushed: number;
  /** Share of near-white pixels. */
  blown: number;
  findings: string[];
}

type Hardness = Brand["lighting"]["hardness"];

/** How much near-black a look can carry before it counts as crushed shadows. */
const CRUSHED_ALLOWED: Record<Hardness, number> = { soft: 0.03, medium: 0.05, hard: 0.1 };
const BLOWN_ALLOWED = 0.02;
/** The contrast spread (p95 minus p5) each kind of light normally produces. */
const SPREAD_RANGE: Record<Hardness, [number, number]> = {
  soft: [0.3, 0.7],
  medium: [0.4, 0.8],
  hard: [0.5, 0.92],
};

/** Brightness uses Rec. 709 weights on the sRGB values as stored, which is how a screen shows them. */
export function measureExposure(pixels: Pixels): Omit<ExposureCheck, "score" | "reason" | "findings"> {
  const histogram = new Array<number>(256).fill(0);
  const total = samplePixels(pixels, (r, g, b) => {
    const luma = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    histogram[luma] = (histogram[luma] ?? 0) + 1;
  });
  if (total === 0) return { meanLuma: 0, spread: 0, crushed: 0, blown: 0 };

  let sum = 0;
  let crushed = 0;
  let blown = 0;
  histogram.forEach((n, v) => {
    sum += v * n;
    if (v <= 5) crushed += n;
    if (v >= 250) blown += n;
  });
  const percentile = (p: number) => {
    let seen = 0;
    for (let v = 0; v < 256; v++) {
      seen += histogram[v] ?? 0;
      if (seen >= p * total) return v;
    }
    return 255;
  };
  return {
    meanLuma: sum / total / 255,
    spread: (percentile(0.95) - percentile(0.05)) / 255,
    crushed: crushed / total,
    blown: blown / total,
  };
}

export function scoreExposure(pixels: Pixels, brand: Brand): ExposureCheck {
  const m = measureExposure(pixels);
  const { hardness } = brand.lighting;
  const findings: string[] = [];
  let penalty = 0;

  if (m.meanLuma < 0.2) {
    penalty += (0.2 - m.meanLuma) * 300;
    findings.push(`Too dark: average brightness is ${pct(m.meanLuma)}.`);
  } else if (m.meanLuma > 0.8) {
    penalty += (m.meanLuma - 0.8) * 300;
    findings.push(`Too bright: average brightness is ${pct(m.meanLuma)}.`);
  }
  if (m.crushed > CRUSHED_ALLOWED[hardness]) {
    penalty += Math.min(40, (m.crushed - CRUSHED_ALLOWED[hardness]) * 250);
    findings.push(`Crushed shadows: ${pct(m.crushed)} of the picture is near black, more than ${hardness} light usually gives.`);
  }
  if (m.blown > BLOWN_ALLOWED) {
    penalty += Math.min(40, (m.blown - BLOWN_ALLOWED) * 250);
    findings.push(`Blown highlights: ${pct(m.blown)} of the picture is near white.`);
  }
  const [low, high] = SPREAD_RANGE[hardness];
  if (m.spread < low) {
    penalty += Math.min(30, (low - m.spread) * 150);
    findings.push(`Flatter than ${hardness} light: contrast spread is ${pct(m.spread)}, expected ${pct(low)} to ${pct(high)}.`);
  } else if (m.spread > high) {
    penalty += Math.min(30, (m.spread - high) * 150);
    findings.push(`Harsher than ${hardness} light: contrast spread is ${pct(m.spread)}, expected ${pct(low)} to ${pct(high)}.`);
  }

  return {
    ...m,
    score: Math.round(clamp(100 - penalty)),
    reason: findings.length > 0 ? findings.join(" ") : `Brightness and contrast fit ${hardness} light.`,
    findings,
  };
}

/* ----------------------------------------------------------------- framing */

export interface FramingCheck {
  score: number;
  reason: string;
  /** The deliverable the image was measured against. */
  variantId: string;
  variantLabel: string;
  ratio: string;
  width: number;
  height: number;
  /** Actual width divided by height. */
  actualRatio: number;
  /** How far the shape is from the target, as a share of the target. */
  ratioOff: number;
  longEdge: number;
  minLongEdge: number;
  findings: string[];
}

/**
 * Compares the image shape and size to the channel. When a channel has several
 * deliverables (ecom has three), the one with the closest ratio is used, so a
 * folder of mixed renders can be checked in one go.
 */
export function scoreFraming(width: number, height: number, variants: ChannelVariant[]): FramingCheck {
  const actual = width / height;
  let best = variants[0]!;
  let bestOff = Number.POSITIVE_INFINITY;
  for (const v of variants) {
    const off = Math.abs(actual / ratioValue(v.ratio) - 1);
    if (off < bestOff) {
      best = v;
      bestOff = off;
    }
  }

  const longEdge = Math.max(width, height);
  const findings: string[] = [];
  if (bestOff > 0.01) {
    findings.push(`Shape is ${width}×${height} (${one(actual)}:1), ${pct(bestOff)} away from ${best.ratio}.`);
  }
  return {
    score: Math.round(clamp(100 - bestOff * 500)),
    reason: findings.length > 0 ? findings.join(" ") : `${width}×${height} fits ${best.ratio} for ${best.label}.`,
    variantId: best.id,
    variantLabel: best.label,
    ratio: best.ratio,
    width,
    height,
    actualRatio: actual,
    ratioOff: bestOff,
    longEdge,
    minLongEdge: best.minLongEdge,
    findings,
  };
}

/* -------------------------------------------------------------- resolution */

export interface ResolutionCheck {
  score: number;
  reason: string;
  variantLabel: string;
  width: number;
  height: number;
  longEdge: number;
  minLongEdge: number;
  findings: string[];
}

/** Long edge against the minimum size of the deliverable that framing picked. */
export function scoreResolution(framing: FramingCheck): ResolutionCheck {
  const { longEdge, minLongEdge, variantLabel, width, height } = framing;
  const findings: string[] = [];
  if (longEdge < minLongEdge) {
    findings.push(`Long edge is ${longEdge}px, the ${variantLabel} deliverable needs at least ${minLongEdge}px.`);
  }
  return {
    score: Math.round(clamp((100 * longEdge) / minLongEdge)),
    reason: findings.length > 0 ? findings.join(" ") : `${longEdge}px on the long edge, ${variantLabel} needs at least ${minLongEdge}px.`,
    variantLabel,
    width,
    height,
    longEdge,
    minLongEdge,
    findings,
  };
}
