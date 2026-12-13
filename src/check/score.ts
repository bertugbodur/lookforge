import type { ChannelVariant } from "../presets/channels.js";
import type { Brand } from "../schema/index.js";
import { dominantColors, type Pixels } from "./color.js";
import {
  FORBIDDEN_SCORE_CAP,
  scoreExposure,
  scoreFraming,
  scorePalette,
  scoreResolution,
  type CriterionId,
  type ExposureCheck,
  type ForbiddenHit,
  type FramingCheck,
  type PaletteCheck,
  type ResolutionCheck,
} from "./criteria.js";

/** Pure: no Node APIs, so the web app can import it unchanged. */

export type Status = "on brand" | "fix" | "off";

export interface Criterion {
  id: CriterionId;
  label: string;
  /** 0 to 100. */
  score: number;
  reason: string;
  /** "local" ran on this machine with no AI; "model" came from the connected model. */
  source: "local" | "model";
}

export interface Scoring {
  weights: Record<CriterionId, number>;
  onBrand: number;
  fix: number;
}

/** The brand's own weights and thresholds, with the defaults from the brand file schema. */
export function scoringOf(brand: Brand): Scoring {
  const s = brand.scoring;
  return {
    weights: {
      palette: s?.weights.palette ?? 1,
      light: s?.weights.light ?? 1,
      framing: s?.weights.framing ?? 1,
      resolution: s?.weights.resolution ?? 1,
      exposure: s?.weights.exposure ?? 1,
    },
    onBrand: s?.thresholds.onBrand ?? 85,
    fix: s?.thresholds.fix ?? 60,
  };
}

/**
 * Weighted average of the criteria that were scored, 0 to 100. A criterion that
 * could not be scored (light, without a model) leaves the others to share its weight.
 */
export function combine(criteria: Criterion[], scoring: Scoring): number {
  let weight = 0;
  let sum = 0;
  for (const c of criteria) {
    const w = scoring.weights[c.id];
    weight += w;
    sum += w * c.score;
  }
  return weight === 0 ? 0 : Math.round(sum / weight);
}

export function statusOf(score: number, scoring: Scoring): Status {
  if (score >= scoring.onBrand) return "on brand";
  if (score >= scoring.fix) return "fix";
  return "off";
}

export interface LocalResult {
  palette: PaletteCheck;
  exposure: ExposureCheck;
  framing: FramingCheck;
  resolution: ResolutionCheck;
  criteria: Criterion[];
}

/** The checks that need no model, in the order the report lists them. */
export function runLocalChecks(pixels: Pixels, brand: Brand, variants: ChannelVariant[]): LocalResult {
  const palette = scorePalette(dominantColors(pixels, 5), brand, pixels);
  const framing = scoreFraming(pixels.width, pixels.height, variants);
  const resolution = scoreResolution(framing);
  const exposure = scoreExposure(pixels, brand);
  return {
    palette,
    framing,
    resolution,
    exposure,
    criteria: [
      { id: "palette", label: "Palette match", score: palette.score, reason: palette.reason, source: "local" },
      { id: "framing", label: `Framing ${framing.ratio}`, score: framing.score, reason: framing.reason, source: "local" },
      { id: "resolution", label: "Resolution", score: resolution.score, reason: resolution.reason, source: "local" },
      { id: "exposure", label: "Exposure", score: exposure.score, reason: exposure.reason, source: "local" },
    ],
  };
}

export interface Verdict {
  score: number;
  status: Status;
  criteria: Criterion[];
  /** Set when a broken brand rule held the image back from "on brand". */
  held?: string;
}

/**
 * Puts local and model criteria together. Two things hold an image back from "on brand",
 * whatever the average says: a forbidden color over the share limit (always "fix", score
 * at most 60) and a brand rule the model says is broken (held at "fix").
 */
export function assess(
  brand: Brand,
  criteria: Criterion[],
  brokenRules: string[] = [],
  forbiddenHits: ForbiddenHit[] = [],
): Verdict {
  const scoring = scoringOf(brand);
  const order: CriterionId[] = ["palette", "light", "framing", "resolution", "exposure"];
  const sorted = [...criteria].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  let score = combine(sorted, scoring);
  let status = statusOf(score, scoring);
  let held: string | undefined;
  if (forbiddenHits.length > 0) {
    score = Math.min(score, FORBIDDEN_SCORE_CAP);
    status = "fix";
    const worst = forbiddenHits.reduce((a, b) => (b.share > a.share ? b : a));
    held = `Held at "fix": forbidden color "${worst.name}" covers ${Math.round(worst.share * 100)}% of the picture.`;
  } else if (status === "on brand" && brokenRules.length > 0) {
    status = "fix";
    held = `Held at "fix": the model says ${brokenRules.length === 1 ? "a brand rule is" : `${brokenRules.length} brand rules are`} broken.`;
  }
  return { score, status, criteria: sorted, ...(held ? { held } : {}) };
}
